import { File } from "expo-file-system";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type Tone = "calm" | "neutral" | "intense";

export interface FeedItem {
  id: string;
  title: string;
  url: string;
  topic: string;
  tone: Tone;
  creatorId: string;
  source: "interest" | "adjacent" | "wildcard" | "rewatch"; // rewatch: a favourite, shown when nothing new is left
  credit: Credit | null;
  score: number;
}

/** Original creator of a video posted with their permission. */
export interface Credit {
  name: string;
  url: string | null;
}

export interface FeedResponse {
  items: FeedItem[];
  showStoppingPoint: boolean;
  moodDeclining: boolean;
}

export interface Topic {
  slug: string;
  label: string;
}

/** Turns an Edge Function error into the message the function sent back. */
async function functionError(error: unknown): Promise<Error> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (body?.error) return new Error(body.error);
    } catch {
      // fall through
    }
  }
  return error instanceof Error ? error : new Error("Something went wrong");
}

/**
 * @param keepGoing continue past the stopping point
 * @param exclude   videos already loaded in the app, so the server skips them without
 *                  marking them seen (only "view" feedback does that)
 */
export async function fetchFeed(keepGoing = false, exclude: string[] = []): Promise<FeedResponse> {
  const params = new URLSearchParams();
  if (keepGoing) params.set("continue", "1");
  if (exclude.length) params.set("exclude", exclude.slice(-100).join(","));
  const query = params.toString();
  const { data, error } = await supabase.functions.invoke<FeedResponse>(query ? `feed?${query}` : "feed", {
    method: "GET",
  });
  if (error) throw await functionError(error);
  return data!;
}

export type Feedback =
  | { type: "rating"; videoId: string; improvedDay: number }
  | { type: "mood"; mood: number }
  | { type: "notForMe"; videoId: string }
  | { type: "flag"; videoId: string }
  | { type: "view"; videoId: string };

export async function sendFeedback(body: Feedback): Promise<void> {
  const { error } = await supabase.functions.invoke("feedback", { body });
  if (error) throw await functionError(error);
}

export async function fetchTopics(): Promise<Topic[]> {
  const { data, error } = await supabase.from("topics").select("slug, label").order("label");
  if (error) throw error;
  return data;
}

export async function setInterests(topics: string[]): Promise<void> {
  const { error } = await supabase.rpc("set_interests", { p_topics: topics });
  if (error) throw error;
}

export interface UploadInput {
  uri: string;
  mimeType: string;
  fileName: string;
  title: string;
  description: string;
  topic: string;
  tone: Tone;
  sources: string[];
  credit: Credit | null; // set only when posting someone else's video with their permission
}

/** Uploads the file to Storage, then asks the upload function to publish it. */
export async function uploadVideo(userId: string, input: UploadInput) {
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60) || "video.mp4";
  const path = `${userId}/${Date.now()}-${safeName}`;

  const bytes = await new File(input.uri).arrayBuffer();
  const { error: storageError } = await supabase.storage
    .from("videos")
    .upload(path, bytes, { contentType: input.mimeType, upsert: false });
  if (storageError) throw storageError;

  const { data, error } = await supabase.functions.invoke("upload", {
    body: {
      storagePath: path,
      title: input.title,
      description: input.description,
      topic: input.topic,
      tone: input.tone,
      sources: input.sources,
      credit: input.credit,
      hasPermission: input.credit != null,
    },
  });
  if (error) {
    // Don't leave an orphaned file behind if publishing failed
    await supabase.storage.from("videos").remove([path]);
    throw await functionError(error);
  }
  return data;
}

// ---------- Saved videos ----------

export interface SavedVideo {
  id: string;
  title: string;
  url: string;
  topic: string;
  savedAt: string;
}

export async function fetchSavedIds(): Promise<string[]> {
  const { data, error } = await supabase.from("saved_videos").select("video_id");
  if (error) throw error;
  return data.map((r) => r.video_id as string);
}

export async function fetchSaved(): Promise<SavedVideo[]> {
  const { data, error } = await supabase
    .from("saved_videos")
    .select("created_at, videos(id, title, url, topic)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as unknown as { created_at: string; videos: Omit<SavedVideo, "savedAt"> | null }[])
    .filter((r) => r.videos) // skip videos that were deleted
    .map((r) => ({ ...r.videos!, savedAt: r.created_at }));
}

export async function fetchVideo(
  id: string,
): Promise<Omit<SavedVideo, "savedAt"> & { description: string; credit: Credit | null }> {
  const { data, error } = await supabase
    .from("videos")
    .select("id, title, url, topic, description, credit_name, credit_url")
    .eq("id", id)
    .single();
  if (error) throw error;
  const { credit_name, credit_url, ...rest } = data;
  return { ...rest, credit: credit_name ? { name: credit_name, url: credit_url } : null };
}

export async function setSaved(videoId: string, saved: boolean): Promise<void> {
  // user_id defaults to the signed-in user on the server
  const { error } = saved
    ? await supabase.from("saved_videos").insert({ video_id: videoId })
    : await supabase.from("saved_videos").delete().eq("video_id", videoId);
  if (error && error.code !== "23505") throw error; // 23505: already saved
}

// ---------- Your uploads ----------

export interface MyUpload {
  id: string;
  title: string;
  topic: string;
  publishedAt: string;
  ratingCount: number;
  /** Average answer to "did this improve your day?" (No = 0, A little = 0.5, Yes = 1), or null with no ratings. */
  wellbeing: number | null;
  storagePath: string | null;
}

export async function fetchMyUploads(userId: string): Promise<MyUpload[]> {
  const { data, error } = await supabase
    .from("videos")
    .select("id, title, topic, published_at, rating_count, wellbeing_avg, storage_path, creators!inner(user_id)")
    .eq("creators.user_id", userId)
    .order("published_at", { ascending: false });
  if (error) throw error;
  return data.map((v) => ({
    id: v.id,
    title: v.title,
    topic: v.topic,
    publishedAt: v.published_at,
    ratingCount: v.rating_count,
    wellbeing: v.rating_count > 0 ? v.wellbeing_avg : null,
    storagePath: v.storage_path,
  }));
}

/** Deletes your video (its ratings, views and saves go with it), then its file. */
export async function deleteMyUpload(video: Pick<MyUpload, "id" | "storagePath">): Promise<void> {
  const { data, error } = await supabase.from("videos").delete().eq("id", video.id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("You can only delete your own videos.");
  // The video is already gone from the app; a leftover file is harmless if this fails
  if (video.storagePath) await supabase.storage.from("videos").remove([video.storagePath]);
}
