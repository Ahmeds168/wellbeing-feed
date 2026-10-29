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
  source: "interest" | "adjacent" | "wildcard";
  score: number;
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

export async function fetchFeed(keepGoing = false): Promise<FeedResponse> {
  const { data, error } = await supabase.functions.invoke<FeedResponse>(
    keepGoing ? "feed?continue=1" : "feed",
    { method: "GET" },
  );
  if (error) throw await functionError(error);
  return data!;
}

export type Feedback =
  | { type: "rating"; videoId: string; improvedDay: number }
  | { type: "mood"; mood: number }
  | { type: "notForMe"; videoId: string }
  | { type: "flag"; videoId: string };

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
    },
  });
  if (error) {
    // Don't leave an orphaned file behind if publishing failed
    await supabase.storage.from("videos").remove([path]);
    throw await functionError(error);
  }
  return data;
}
