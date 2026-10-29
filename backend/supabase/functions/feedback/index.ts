/**
 * POST /functions/v1/feedback
 *
 * Body is one of:
 *   { "type": "rating",   "videoId": "...", "improvedDay": 0..1 }
 *   { "type": "mood",     "mood": 1..5 }
 *   { "type": "notForMe", "videoId": "..." }
 *   { "type": "flag",     "videoId": "..." }   // possible misinformation
 *
 * Database triggers update video wellbeing, creator quality and credibility.
 * This function also nudges the user's interest embedding.
 */
import { corsHeaders, json, parseVector, toVectorLiteral, userClient } from "../_shared/http.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const LEARNING_RATE = 0.05;

type Body =
  | { type: "rating"; videoId: string; improvedDay: number }
  | { type: "mood"; mood: number }
  | { type: "notForMe"; videoId: string }
  | { type: "flag"; videoId: string };

const isUuid = (s: unknown) =>
  typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

function validate(b: any): Body | string {
  switch (b?.type) {
    case "rating":
      if (!isUuid(b.videoId)) return "videoId must be a uuid";
      if (typeof b.improvedDay !== "number" || b.improvedDay < 0 || b.improvedDay > 1)
        return "improvedDay must be a number from 0 to 1";
      return b;
    case "mood":
      if (!Number.isInteger(b.mood) || b.mood < 1 || b.mood > 5)
        return "mood must be an integer from 1 to 5";
      return b;
    case "notForMe":
    case "flag":
      if (!isUuid(b.videoId)) return "videoId must be a uuid";
      return b;
    default:
      return "type must be rating, mood, notForMe or flag";
  }
}

/**
 * Moves the user's interest embedding toward (direction > 0) or away from
 * (direction < 0) a video. A user with no interests yet starts from the first
 * video they rate positively.
 */
async function nudgeInterests(
  supabase: SupabaseClient,
  userId: string,
  videoId: string,
  direction: number,
) {
  const [{ data: profile }, { data: video }] = await Promise.all([
    supabase.from("profiles").select("interest_embedding").eq("id", userId).single(),
    supabase.from("videos").select("embedding").eq("id", videoId).single(),
  ]);
  const target = parseVector(video?.embedding);
  if (!target) return;

  const current = parseVector(profile?.interest_embedding);
  let next: number[];
  if (!current) {
    if (direction <= 0) return; // nothing to move away from yet
    next = target;
  } else {
    next = current.map((x, i) => x + LEARNING_RATE * direction * (target[i] - x));
  }

  await supabase
    .from("profiles")
    .update({ interest_embedding: toVectorLiteral(next) })
    .eq("id", userId);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const auth = await userClient(req);
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const { supabase, user } = auth;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const body = validate(raw);
  if (typeof body === "string") return json({ error: body }, 400);

  switch (body.type) {
    case "rating": {
      const { error } = await supabase
        .from("ratings")
        .upsert({ user_id: user.id, video_id: body.videoId, improved_day: body.improvedDay });
      if (error) return json({ error: error.message }, 400);
      // 1 = great day-improver -> pull toward; 0 -> push away
      await nudgeInterests(supabase, user.id, body.videoId, body.improvedDay - 0.5);
      break;
    }
    case "mood": {
      const { error } = await supabase
        .from("mood_checks")
        .insert({ user_id: user.id, mood: body.mood });
      if (error) return json({ error: error.message }, 400);
      break;
    }
    case "notForMe":
      await nudgeInterests(supabase, user.id, body.videoId, -1);
      break;
    case "flag": {
      const { error } = await supabase
        .from("flags")
        .upsert({ user_id: user.id, video_id: body.videoId }, { ignoreDuplicates: true });
      if (error) return json({ error: error.message }, 400);
      break;
    }
  }

  return json({ ok: true });
});
