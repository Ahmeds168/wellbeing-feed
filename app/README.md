# Wellbeing Feed (Expo app)

A video feed ranked by "did this improve your day?", not watch time.
Built with Expo SDK 58 and Expo Router, on the `wellbeing-feed` Supabase project.

## Run it on your phone

1. Install **Expo Go** from the Play Store or App Store.
2. On your computer (Node 20+):

   ```bash
   npm install
   npx expo start
   ```

3. Scan the QR code with Expo Go (Android) or the Camera app (iOS).
   Phone and computer must be on the same Wi-Fi; if they can't see each other, use `npx expo start --tunnel`.

`.env` already points at the Supabase project. The publishable key in it is safe to ship in an app.

## Sign-up and email confirmation

New Supabase projects require email confirmation. The confirmation link opens
`localhost:3000`, which won't load on a phone, but the account is confirmed anyway.
Go back to the app and sign in.

For faster testing you can turn confirmation off:
Supabase dashboard → Authentication → Sign In / Providers → Email → **Confirm email** off.

## What's in it

```
src/app/
  _layout.tsx         routes to sign-in, onboarding or the app
  sign-in.tsx         email + password, sign in or create account
  onboarding.tsx      pick topics -> starting interest profile
  (tabs)/index.tsx    the feed: full-screen swipe, rating, mood check, stopping point
  (tabs)/upload.tsx   pick a video, add title/topic/tone/sources, publish
  (tabs)/profile.tsx  saved videos, your uploads (with ratings, delete), topics, sign out
  watch/[id].tsx      rewatch a saved video with normal playback controls
src/components/       VideoCard, MoodCheck, StoppingPoint, TopicEditor, Chips, Button
src/lib/              Supabase client, API calls, auth state, colours
```

- Only the video on screen plays; only it and its neighbours hold a player, so memory stays low.
- The next batch loads when you're 3 videos from the end.
- After 20 videos the feed shows a break card; "Keep watching" continues.
- "Not for me" and "Report" skip to the next video and teach the feed.
- "Save" keeps a video on the You tab to rewatch any time.
- Each video is shown once. When nothing new is left, videos you liked (or well-loved ones you
  didn't rate) come back, at most once every 6 hours, marked "From your favourites".
- Pull down on the feed to refresh.
- Uploads go straight to Storage, then the `upload` function publishes them.
  If publishing fails, the uploaded file is removed again.

## Checks

```bash
npx tsc --noEmit   # types
npx expo lint      # lint
```

## Building a real app

Expo Go is for development. To install it like a normal app or publish to the stores:

```bash
npx eas-cli@latest build --platform android --profile preview
```
