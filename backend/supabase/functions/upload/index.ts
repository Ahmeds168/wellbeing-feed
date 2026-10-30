/**
 * POST /functions/v1/upload
 *
 * Step 1 (app): upload the file to Storage at  videos/<user id>/<file name>
 * Step 2 (app): call this function with the metadata:
 *   {
 *     "storagePath": "<user id>/<file name>",
 *     "title": "...",
 *     "description": "...",        // optional
 *     "topic": "cooking",          // one of the topics table
 *     "tone": "calm",              // calm | neutral | intense, default neutral
 *     "sources": ["https://..."],  // optional; expected for news
 *     "credit": { "name": "...", "url": "https://..." },  // optional: original creator
 *     "hasPermission": true        // required with credit: you may repost this
 *   }
 *
 * The function checks the file exists in the caller's folder, computes a
 * 384-dim embedding with gte-small, creates the caller's creator profile on
 * first upload, and inserts the video.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, toVectorLiteral, userClient } from "../_shared/http.ts";

// Provided by the Supabase Edge Runtime
declare const Supabase: {
  ai: { Session: new (model: string) => { run(input: string, opts: object): Promise<number[]> } };
};

const TONES = ["calm", "neutral", "intense"] as const;
const MAX_UPLOADS_PER_DAY = 10;
const embedder = new Supabase.ai.Session("gte-small");

interface UploadBody {
  storagePath: string;
  title: string;
  description: string;
  topic: string;
  tone: (typeof TONES)[number];
  sources: string[];
  credit: { name: string; url: string | null } | null;
}

function validate(b: any, userId: string): UploadBody | string {
  if (!b || typeof b !== "object") return "Body must be a JSON object";
  const path = b.storagePath;
  if (typeof path !== "string" || !path.startsWith(`${userId}/`) || path.includes(".."))
    return "storagePath must be inside your own folder: <your user id>/<file>";

  const title = typeof b.title === "string" ? b.title.trim() : "";
  if (title.length < 3 || title.length > 120) return "title must be 3-120 characters";

  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length > 2000) return "description must be at most 2000 characters";

  if (typeof b.topic !== "string") return "topic is required";

  const tone = b.tone ?? "neutral";
  if (!TONES.includes(tone)) return "tone must be calm, neutral or intense";

  const sources = b.sources ?? [];
  if (!Array.isArray(sources) || sources.length > 5) return "sources must be a list of up to 5 links";
  for (const s of sources) {
    try {
      const u = new URL(s);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw 0;
    } catch {
      return `not a valid link: ${s}`;
    }
  }

  let credit: UploadBody["credit"] = null;
  if (b.credit != null) {
    const name = typeof b.credit.name === "string" ? b.credit.name.trim() : "";
    if (name.length < 1 || name.length > 80) return "credit name must be 1-80 characters";
    let url: string | null = null;
    if (b.credit.url) {
      try {
        const u = new URL(b.credit.url);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw 0;
        url = u.toString();
      } catch {
        return "credit link must be a full https:// link";
      }
    }
    if (b.hasPermission !== true) return "confirm you have the original creator's permission";
    credit = { name, url };
  }

  return { storagePath: path, title, description, topic: b.topic, tone, sources, credit };
}

/** Unverified factual content starts lower; ratings and flags move it from there. */
function initialCredibility(topic: string, sources: string[]): number {
  if (topic === "news") return sources.length ? 0.8 : 0.5;
  return 0.8;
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
  const body = validate(raw, user.id);
  if (typeof body === "string") return json({ error: body }, 400);

  // Topic must be one of the known topics
  const { data: topic } = await supabase.from("topics").select("slug").eq("slug", body.topic).maybeSingle();
  if (!topic) return json({ error: `unknown topic: ${body.topic}` }, 400);

  // The file must already be in the caller's folder (checked as the user, under Storage RLS)
  const fileName = body.storagePath.slice(user.id.length + 1);
  const { data: files, error: listErr } = await supabase.storage
    .from("videos")
    .list(user.id, { search: fileName, limit: 100 });
  if (listErr) return json({ error: listErr.message }, 500);
  if (!files?.some((f) => f.name === fileName))
    return json({ error: "file not found in storage; upload it first" }, 404);

  // Catalog writes use the service role (users can't write videos directly)
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Creator profile, created on first upload
  let { data: creator } = await admin.from("creators").select("id").eq("user_id", user.id).maybeSingle();
  if (!creator) {
    const base = (user.email?.split("@")[0] ?? "creator").replace(/[^a-z0-9_]/gi, "").slice(0, 20) || "creator";
    const handle = `${base}_${user.id.slice(0, 6)}`;
    const { data, error } = await admin
      .from("creators")
      .upsert({ user_id: user.id, handle }, { onConflict: "user_id" })
      .select("id")
      .single();
    if (error) return json({ error: error.message }, 500);
    creator = data;
  }

  // Simple spam guard
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await admin
    .from("videos")
    .select("id", { count: "exact", head: true })
    .eq("creator_id", creator!.id)
    .gte("published_at", since);
  if ((count ?? 0) >= MAX_UPLOADS_PER_DAY)
    return json({ error: `limit of ${MAX_UPLOADS_PER_DAY} uploads per day reached` }, 429);

  // Embedding from the text that describes the video
  const text = `${body.topic}. ${body.title}. ${body.description}`.slice(0, 2000);
  const embedding = await embedder.run(text, { mean_pool: true, normalize: true });

  const url = admin.storage.from("videos").getPublicUrl(body.storagePath).data.publicUrl;
  const { data: video, error: insertErr } = await admin
    .from("videos")
    .insert({
      creator_id: creator!.id,
      title: body.title,
      description: body.description,
      url,
      topic: body.topic,
      tone: body.tone,
      sources: body.sources,
      credit_name: body.credit?.name ?? null,
      credit_url: body.credit?.url ?? null,
      storage_path: body.storagePath,
      embedding: toVectorLiteral(embedding),
      credibility: initialCredibility(body.topic, body.sources),
    })
    .select("id, title, url, topic, tone, credibility, published_at")
    .single();

  if (insertErr) {
    const status = insertErr.code === "23505" ? 409 : 500; // unique storage_path
    return json({ error: status === 409 ? "this file was already published" : insertErr.message }, status);
  }

  return json({ video }, 201);
});
