# Wellbeing feed backend

A video feed that ranks by "did this improve your day?" instead of watch time.

```
ranker.ts                         ranking logic (also copied into functions/_shared)
demo.ts                           runs the ranker on 1,000 fake videos: npx tsx demo.ts
supabase/
  migrations/20261030000000_wellbeing_feed.sql   tables, triggers, candidate RPC, RLS
  functions/
    _shared/ranker.ts, http.ts
    feed/index.ts                 GET  next batch for the signed-in user
    feedback/index.ts             POST ratings, mood checks, "not for me", flags
    upload/index.ts               POST publish a video already uploaded to Storage
```

## Deploy

```bash
supabase link --project-ref axvvflwuhyicwdgvhday   # wellbeing-feed, already deployed
supabase db push
supabase functions deploy feed
supabase functions deploy feedback
supabase functions deploy upload
```

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are provided to functions automatically.

## API

Call both with the user's session token in `Authorization: Bearer <token>`.

**GET /functions/v1/feed** → `{ items, showStoppingPoint, moodDeclining }`

After 20 videos in a session, `items` comes back empty with `showStoppingPoint: true`.
Show a "take a break" card; if the user chooses to keep watching, call `/feed?continue=1`.
A session resets after 30 minutes of inactivity.

**POST /functions/v1/feedback**

```json
{ "type": "rating",   "videoId": "<uuid>", "improvedDay": 1 }
{ "type": "mood",     "mood": 4 }
{ "type": "notForMe", "videoId": "<uuid>" }
{ "type": "flag",     "videoId": "<uuid>" }
{ "type": "view",     "videoId": "<uuid>" }
```

The app sends `view` when a video is actually on screen. That marks it seen and counts
it toward the 20-video break. The feed itself never marks anything seen; pass
`?exclude=<id>,<id>` with videos already loaded so they aren't sent twice.

**POST /functions/v1/upload**

Upload the file to the `videos` bucket at `<user id>/<file>` first, then:

```json
{ "storagePath": "<user id>/<file>", "title": "...", "description": "...",
  "topic": "cooking", "tone": "calm", "sources": ["https://..."],
  "credit": { "name": "@creator", "url": "https://..." }, "hasPermission": true }
```

`credit` is optional and only for videos made by someone else; it requires
`hasPermission: true`. The feed returns it as `credit` on each item.

The function checks the file is in your folder, embeds the text with gte-small,
creates your creator profile on first upload, and inserts the video
(max 10 uploads per day; news without sources starts at lower credibility).

**Onboarding:** `supabase.rpc("set_interests", { p_topics: ["fitness", "coding"] })`
sets a starting interest profile and picks two adjacent topics.

**Saved videos:** the app reads and writes `saved_videos` directly (row level security
limits each user to their own rows).

## How it fits together

- `feed_candidates()` (SQL, pgvector) picks ~200 unseen videos: 70% closest to the
  user's interests, 20% from adjacent topics, 10% high-wellbeing wildcards.
  New users with no interests get top-rated videos instead.
  When nothing unseen is left, it returns `rewatch` candidates: videos the user rated
  "A little" or "Yes" (or well-loved ones they didn't rate), never ones they reported or
  rated "Not really", and only if last shown more than 6 hours ago.
- The feed function scores them with `scoreVideo` (watch time is never an input),
  re-orders with `diversify`, and returns 10.
- Ratings and flags fire triggers that update a video's wellbeing average, its
  creator's quality, and its credibility. Users in `trusted_reporters` lower
  credibility 10x faster; manage that table with the service role.
- Videos and creators are written with the service role (e.g. an upload pipeline
  that also computes the 384-dim embedding, such as gte-small).

## Notes

- Catalog writes (videos, creators, trusted_reporters) have no user policies on purpose.
- The wildcard pool uses `order by random()`; replace it with `TABLESAMPLE` or a
  precomputed pool once the catalog is large.
