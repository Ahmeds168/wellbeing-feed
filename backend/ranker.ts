/**
 * Wellbeing-first feed ranker.
 *
 * Core rule: watch time is never part of the score. Videos are ranked by how
 * likely they are to improve someone's day, balanced with relevance,
 * credibility, freshness and creator quality, then re-ordered for diversity.
 */

// ---------- Types ----------

export type Tone = "calm" | "neutral" | "intense";

export interface Video {
  id: string;
  topic: string;
  creatorId: string;
  embedding: number[];      // content embedding (same space as user interests)
  wellbeingAvg: number;     // avg "Did this improve your day?" rating, 0..1
  ratingCount: number;
  credibility: number;      // 0..1, lowered by misinformation flags / no sources
  creatorQuality: number;   // 0..1, creator's long-run wellbeing average
  tone: Tone;
  publishedAt: Date;
}

export interface UserProfile {
  id: string;
  interestEmbedding: number[];
  adjacentTopics: string[];  // topics one step away from their interests
  recentMoods: number[];     // last mood ratings, 1..5, oldest first
  seenIds: Set<string>;
  videosThisSession: number;
}

export interface RankerConfig {
  weights: {
    wellbeing: number;
    relevance: number;
    credibility: number;
    freshness: number;
    creatorQuality: number;
  };
  poolSize: number;
  poolMix: { interest: number; adjacent: number; wildcard: number };
  batchSize: number;
  maxSameInARow: number;     // max consecutive videos from one topic or creator
  minTopicsPerBatch: number;
  stopAfter: number;         // offer a natural stopping point after N videos
  wellbeingPrior: number;    // prior for videos with few ratings
  priorStrength: number;     // how many "virtual ratings" the prior counts as
  freshnessHalfLifeDays: number;
  minCredibility: number;    // below this, a video is never shown
}

export const DEFAULT_CONFIG: RankerConfig = {
  weights: {
    wellbeing: 0.4,
    relevance: 0.25,
    credibility: 0.15,
    freshness: 0.1,
    creatorQuality: 0.1,
  },
  poolSize: 200,
  poolMix: { interest: 0.7, adjacent: 0.2, wildcard: 0.1 },
  batchSize: 10,
  maxSameInARow: 2,
  minTopicsPerBatch: 4,
  stopAfter: 20,
  wellbeingPrior: 0.6,
  priorStrength: 10,
  freshnessHalfLifeDays: 14,
  minCredibility: 0.3,
};

export interface ScoredVideo {
  video: Video;
  score: number;
  source: "interest" | "adjacent" | "wildcard" | "rewatch"; // rewatch: favourites, only when nothing new is left
}

export interface FeedResult {
  items: ScoredVideo[];
  showStoppingPoint: boolean;
  moodDeclining: boolean;
}

// ---------- Helpers ----------

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/** Shrinks scores of barely-rated videos toward a prior, so 1 lucky rating can't dominate. */
export function smoothedWellbeing(v: Video, cfg: RankerConfig): number {
  const k = cfg.priorStrength;
  return (v.wellbeingAvg * v.ratingCount + cfg.wellbeingPrior * k) / (v.ratingCount + k);
}

export function freshness(v: Video, now: Date, cfg: RankerConfig): number {
  const ageDays = (now.getTime() - v.publishedAt.getTime()) / 86_400_000;
  return Math.pow(0.5, Math.max(0, ageDays) / cfg.freshnessHalfLifeDays);
}

/** True when the user's recent mood ratings are trending down. */
export function isMoodDeclining(moods: number[], window = 5): boolean {
  const recent = moods.slice(-window);
  if (recent.length < 3) return false;
  // simple least-squares slope
  const n = recent.length;
  const xMean = (n - 1) / 2;
  const yMean = recent.reduce((s, y) => s + y, 0) / n;
  let num = 0, den = 0;
  recent.forEach((y, x) => {
    num += (x - xMean) * (y - yMean);
    den += (x - xMean) ** 2;
  });
  const slope = num / den;
  return slope < -0.25 || yMean < 2.5;
}

// ---------- 1. Candidate pool ----------

export function buildCandidatePool(
  user: UserProfile,
  videos: Video[],
  cfg: RankerConfig = DEFAULT_CONFIG,
): { video: Video; source: ScoredVideo["source"]; relevance: number }[] {
  const eligible = videos.filter(
    (v) => !user.seenIds.has(v.id) && v.credibility >= cfg.minCredibility,
  );

  const withRel = eligible.map((v) => ({
    video: v,
    relevance: Math.max(0, cosine(user.interestEmbedding, v.embedding)),
  }));

  const nInterest = Math.round(cfg.poolSize * cfg.poolMix.interest);
  const nAdjacent = Math.round(cfg.poolSize * cfg.poolMix.adjacent);
  const nWildcard = cfg.poolSize - nInterest - nAdjacent;

  const taken = new Set<string>();
  const pool: { video: Video; source: ScoredVideo["source"]; relevance: number }[] = [];
  const take = (
    list: typeof withRel,
    n: number,
    source: ScoredVideo["source"],
  ) => {
    for (const item of list) {
      if (pool.filter((p) => p.source === source).length >= n) break;
      if (taken.has(item.video.id)) continue;
      taken.add(item.video.id);
      pool.push({ ...item, source });
    }
  };

  // Interest: closest matches to the user's taste
  take([...withRel].sort((a, b) => b.relevance - a.relevance), nInterest, "interest");

  // Adjacent: topics one step away, best-rated first
  const adjacent = new Set(user.adjacentTopics);
  take(
    withRel
      .filter((x) => adjacent.has(x.video.topic))
      .sort((a, b) => smoothedWellbeing(b.video, cfg) - smoothedWellbeing(a.video, cfg)),
    nAdjacent,
    "adjacent",
  );

  // Wildcard: highly rated videos from anywhere, shuffled for serendipity
  const wild = withRel
    .filter((x) => smoothedWellbeing(x.video, cfg) >= 0.7)
    .sort(() => Math.random() - 0.5);
  take(wild, nWildcard, "wildcard");

  return pool;
}

// ---------- 2. Scoring ----------

export function scoreVideo(
  v: Video,
  relevance: number,
  user: UserProfile,
  now: Date,
  cfg: RankerConfig = DEFAULT_CONFIG,
  moodDeclining = false,
): number {
  const w = cfg.weights;
  let score =
    w.wellbeing * smoothedWellbeing(v, cfg) +
    w.relevance * relevance +
    w.credibility * v.credibility +
    w.freshness * freshness(v, now, cfg) +
    w.creatorQuality * v.creatorQuality;

  // Guardrail: if mood is dropping, lean toward calm content
  if (moodDeclining) {
    if (v.tone === "calm") score *= 1.25;
    if (v.tone === "intense") score *= 0.6;
  }
  return score;
}

// ---------- 3. Diversity re-rank ----------

export function diversify(
  scored: ScoredVideo[],
  cfg: RankerConfig = DEFAULT_CONFIG,
): ScoredVideo[] {
  const remaining = [...scored].sort((a, b) => b.score - a.score);
  const out: ScoredVideo[] = [];

  const runLength = (key: (s: ScoredVideo) => string, value: string) => {
    let n = 0;
    for (let i = out.length - 1; i >= 0 && key(out[i]) === value; i--) n++;
    return n;
  };

  while (remaining.length && out.length < cfg.batchSize) {
    const batchTopics = new Set(out.map((s) => s.video.topic));
    const slotsLeft = cfg.batchSize - out.length;
    const topicsNeeded = cfg.minTopicsPerBatch - batchTopics.size;
    const mustBeNewTopic = topicsNeeded > 0 && topicsNeeded >= slotsLeft;

    const idx = remaining.findIndex((s) => {
      if (runLength((x) => x.video.topic, s.video.topic) >= cfg.maxSameInARow) return false;
      if (runLength((x) => x.video.creatorId, s.video.creatorId) >= cfg.maxSameInARow) return false;
      if (mustBeNewTopic && batchTopics.has(s.video.topic)) return false;
      return true;
    });

    // If no candidate satisfies the rules, relax them rather than return a short feed
    const pick = idx === -1 ? 0 : idx;
    out.push(remaining.splice(pick, 1)[0]);
  }
  return out;
}

// ---------- 4. Feed entry point ----------

export function getFeed(
  user: UserProfile,
  videos: Video[],
  cfg: RankerConfig = DEFAULT_CONFIG,
  now: Date = new Date(),
): FeedResult {
  const moodDeclining = isMoodDeclining(user.recentMoods);
  const showStoppingPoint = user.videosThisSession >= cfg.stopAfter;

  const pool = buildCandidatePool(user, videos, cfg);
  const scored: ScoredVideo[] = pool.map(({ video, source, relevance }) => ({
    video,
    source,
    score: scoreVideo(video, relevance, user, now, cfg, moodDeclining),
  }));

  return { items: diversify(scored, cfg), showStoppingPoint, moodDeclining };
}

// ---------- 5. Learning from feedback ----------

export type Feedback =
  | { kind: "rating"; improvedDay: number }   // 0..1 from "Did this improve your day?"
  | { kind: "mood"; mood: number }            // 1..5 session mood check
  | { kind: "notForMe" }
  | { kind: "misinfoFlag"; trustedReporter: boolean };

export function applyFeedback(
  user: UserProfile,
  video: Video,
  fb: Feedback,
  learningRate = 0.05,
): void {
  user.seenIds.add(video.id);

  switch (fb.kind) {
    case "rating": {
      video.wellbeingAvg =
        (video.wellbeingAvg * video.ratingCount + fb.improvedDay) / (video.ratingCount + 1);
      video.ratingCount++;
      // Nudge interests toward content that genuinely helped, away from what didn't
      const dir = fb.improvedDay - 0.5;
      user.interestEmbedding = user.interestEmbedding.map(
        (x, i) => x + learningRate * dir * (video.embedding[i] - x),
      );
      break;
    }
    case "mood":
      user.recentMoods.push(fb.mood);
      if (user.recentMoods.length > 20) user.recentMoods.shift();
      break;
    case "notForMe":
      user.interestEmbedding = user.interestEmbedding.map(
        (x, i) => x - learningRate * (video.embedding[i] - x),
      );
      break;
    case "misinfoFlag":
      video.credibility = Math.max(0, video.credibility - (fb.trustedReporter ? 0.2 : 0.02));
      break;
  }
}
