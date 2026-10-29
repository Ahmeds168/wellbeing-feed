/**
 * GET /functions/v1/feed            -> next batch of videos for the signed-in user
 * GET /functions/v1/feed?continue=1 -> keep going after the stopping point
 *
 * Response: { items, showStoppingPoint, moodDeclining }
 * When the session passes the stopping point and `continue` isn't set,
 * items is empty so the app can show a "take a break" card instead.
 */
import { corsHeaders, json, userClient } from "../_shared/http.ts";
import {
  DEFAULT_CONFIG,
  diversify,
  isMoodDeclining,
  scoreVideo,
  ScoredVideo,
  Tone,
  UserProfile,
  Video,
} from "../_shared/ranker.ts";

const SESSION_GAP_MINUTES = 30; // inactivity that starts a new session

interface CandidateRow {
  id: string;
  creator_id: string;
  title: string;
  url: string;
  topic: string;
  tone: Tone;
  wellbeing_avg: number;
  rating_count: number;
  credibility: number;
  published_at: string;
  creator_quality: number;
  relevance: number;
  source: ScoredVideo["source"];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const auth = await userClient(req);
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const { supabase, user } = auth;
  const keepGoing = new URL(req.url).searchParams.get("continue") === "1";
  const cfg = DEFAULT_CONFIG;
  const now = new Date();

  // Profile + session state
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("adjacent_topics, videos_this_session, last_active_at")
    .eq("id", user.id)
    .single();
  if (profileErr || !profile) return json({ error: "Profile not found" }, 404);

  const gapMinutes = (now.getTime() - new Date(profile.last_active_at).getTime()) / 60_000;
  let videosThisSession = gapMinutes > SESSION_GAP_MINUTES ? 0 : profile.videos_this_session;

  // Recent moods, oldest first
  const { data: moods } = await supabase
    .from("mood_checks")
    .select("mood")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(5);
  const recentMoods = (moods ?? []).map((m) => m.mood as number).reverse();
  const moodDeclining = isMoodDeclining(recentMoods);

  // Natural stopping point
  if (videosThisSession >= cfg.stopAfter && !keepGoing) {
    return json({ items: [], showStoppingPoint: true, moodDeclining });
  }
  if (keepGoing && videosThisSession >= cfg.stopAfter) videosThisSession = 0;

  // Candidate pool (interest / adjacent / wildcard) comes from SQL
  const { data: rows, error: rpcErr } = await supabase.rpc("feed_candidates", {
    p_interest: Math.round(cfg.poolSize * cfg.poolMix.interest),
    p_adjacent: Math.round(cfg.poolSize * cfg.poolMix.adjacent),
    p_wildcard: Math.round(cfg.poolSize * cfg.poolMix.wildcard),
    p_min_credibility: cfg.minCredibility,
  });
  if (rpcErr) return json({ error: rpcErr.message }, 500);

  // The ranker only reads these fields of the user during scoring
  const rankerUser: UserProfile = {
    id: user.id,
    interestEmbedding: [],
    adjacentTopics: profile.adjacent_topics ?? [],
    recentMoods,
    seenIds: new Set(),
    videosThisSession,
  };

  const scored: ScoredVideo[] = (rows as CandidateRow[]).map((r) => {
    const video: Video = {
      id: r.id,
      topic: r.topic,
      creatorId: r.creator_id,
      embedding: [], // relevance is already computed in SQL
      wellbeingAvg: r.wellbeing_avg,
      ratingCount: r.rating_count,
      credibility: r.credibility,
      creatorQuality: r.creator_quality,
      tone: r.tone,
      publishedAt: new Date(r.published_at),
    };
    return {
      video,
      source: r.source,
      score: scoreVideo(video, r.relevance, rankerUser, now, cfg, moodDeclining),
    };
  });

  const batch = diversify(scored, cfg);
  const byId = new Map((rows as CandidateRow[]).map((r) => [r.id, r]));

  // Remember what was served so it doesn't repeat. Re-serving a favourite updates
  // seen_at, which restarts its rewatch cooldown.
  if (batch.length) {
    await supabase
      .from("views")
      .upsert(batch.map((s) => ({ user_id: user.id, video_id: s.video.id, seen_at: now.toISOString() })));
  }
  await supabase
    .from("profiles")
    .update({
      videos_this_session: videosThisSession + batch.length,
      last_active_at: now.toISOString(),
    })
    .eq("id", user.id);

  return json({
    items: batch.map((s) => {
      const r = byId.get(s.video.id)!;
      return {
        id: r.id,
        title: r.title,
        url: r.url,
        topic: r.topic,
        tone: r.tone,
        creatorId: r.creator_id,
        source: s.source,
        score: Number(s.score.toFixed(4)),
      };
    }),
    showStoppingPoint: false,
    moodDeclining,
  });
});
