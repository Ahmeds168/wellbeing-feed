# Wellbeing Feed

A short-video app that shows people videos that make their day: matched to their
interests, but not so tightly that the feed narrows into a bubble. Videos are ranked by
**"did this improve your day?"**, never by watch time.

```
app/       Expo (React Native) app: sign-in, onboarding, feed, upload, profile
backend/   Supabase: database migrations, Edge Functions, the ranking logic
```

The backend is already deployed to the Supabase project `wellbeing-feed`
(`axvvflwuhyicwdgvhday`), and `app/.env` points at it.

## Run the app

```bash
cd app
npm install
npx expo start
```

Scan the QR code with **Expo Go** (Android) or the Camera app (iOS).
If your phone can't connect, use `npx expo start --tunnel`.

## Get the latest changes

```bash
git pull
cd app && npm install   # only needed when package.json changed
```

If `npx expo start` is already running, the app reloads by itself after the pull.

## How the feed works

- **Candidates:** ~200 unseen videos, 70% close to your interests, 20% from nearby
  topics, 10% well-loved surprises.
- **Score:** 40% wellbeing rating, 25% relevance, 15% credibility, 10% freshness,
  10% creator quality. No watch time.
- **Diversity:** no more than two in a row from one topic or creator; each batch of 10
  covers at least four topics.
- **Guardrails:** calmer videos when your mood ratings are falling, and a break card
  after 20 videos.
- **No repeats, with favourites:** each video is shown once; when nothing new is left,
  videos you liked return (at most every 6 hours). Saved videos are always on the You tab.
- **Misinformation:** news without sources starts with lower credibility; reports lower
  it further.

See `app/README.md` and `backend/README.md` for details.
