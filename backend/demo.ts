import { getFeed, applyFeedback, Video, UserProfile, Tone } from "./ranker";

const topics = ["cooking", "fitness", "coding", "nature", "comedy", "news", "travel", "music"];
const tones: Tone[] = ["calm", "neutral", "intense"];
const DIM = 8;

// Each topic gets a rough direction in embedding space
const topicVec = (t: string) => topics.map((x) => (x === t ? 1 : 0.1));
const jitter = (v: number[]) => v.map((x) => x + (Math.random() - 0.5) * 0.3);

const videos: Video[] = Array.from({ length: 1000 }, (_, i) => {
  const topic = topics[i % topics.length];
  return {
    id: `v${i}`,
    topic,
    creatorId: `c${i % 60}`,
    embedding: jitter(topicVec(topic)).slice(0, DIM),
    wellbeingAvg: Math.random(),
    ratingCount: Math.floor(Math.random() * 200),
    credibility: topic === "news" ? 0.2 + Math.random() * 0.8 : 0.6 + Math.random() * 0.4,
    creatorQuality: Math.random(),
    tone: tones[Math.floor(Math.random() * 3)],
    publishedAt: new Date(Date.now() - Math.random() * 60 * 86_400_000),
  };
});

const user: UserProfile = {
  id: "ahmed",
  interestEmbedding: topicVec("coding").map((x, i) => (topics[i] === "fitness" ? 0.7 : x)),
  adjacentTopics: ["music", "travel"],
  recentMoods: [4, 4, 4],
  seenIds: new Set(),
  videosThisSession: 0,
};

function show(label: string) {
  const feed = getFeed(user, videos);
  console.log(`\n=== ${label} | moodDeclining=${feed.moodDeclining} stop=${feed.showStoppingPoint}`);
  for (const s of feed.items) {
    console.log(
      `${s.video.id.padEnd(5)} ${s.video.topic.padEnd(8)} ${s.video.creatorId.padEnd(4)} ` +
        `${s.video.tone.padEnd(7)} ${s.source.padEnd(8)} score=${s.score.toFixed(3)}`,
    );
  }
  const topicCount = new Set(feed.items.map((s) => s.video.topic)).size;
  console.log(`topics in batch: ${topicCount}`);
  return feed;
}

const f1 = show("Fresh session");

// Simulate watching the batch: rate each video, mood drops
for (const s of f1.items) {
  applyFeedback(user, s.video, { kind: "rating", improvedDay: Math.random() });
  user.videosThisSession++;
}
applyFeedback(user, f1.items[0].video, { kind: "mood", mood: 2 });
applyFeedback(user, f1.items[0].video, { kind: "mood", mood: 2 });

show("After mood drops");

user.videosThisSession = 20;
show("After 20 videos");
