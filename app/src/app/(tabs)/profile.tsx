import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { TopicEditor } from "@/components/TopicEditor";
import { deleteMyUpload, fetchMyUploads, fetchSaved, MyUpload, SavedVideo } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSaved } from "@/lib/saved";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

export default function Profile() {
  const t = useTheme();
  const { session, profile, refreshProfile } = useAuth();
  const [editing, setEditing] = useState(false);
  const { toggle, version } = useSaved();
  const [saved, setSaved] = useState<SavedVideo[] | null>(null);

  const loadSaved = useCallback(() => {
    fetchSaved()
      .then(setSaved)
      .catch(() => setSaved([]));
  }, []);

  // Reload when the tab opens, and whenever something is saved or removed
  useFocusEffect(loadSaved);
  useEffect(loadSaved, [version, loadSaved]);

  const userId = session?.user.id;
  const [uploads, setUploads] = useState<MyUpload[] | null>(null);
  const loadUploads = useCallback(() => {
    if (!userId) return;
    fetchMyUploads(userId)
      .then(setUploads)
      .catch(() => setUploads([]));
  }, [userId]);
  useFocusEffect(loadUploads); // picks up new uploads when you come back to this tab

  const confirmDelete = (v: MyUpload) =>
    Alert.alert(
      "Delete this video?",
      `“${v.title}” will be removed for everyone, along with its ratings. This can’t be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteMyUpload(v);
              setUploads((list) => list?.filter((x) => x.id !== v.id) ?? null);
              loadSaved(); // it may have been in your saved list too
            } catch (e: any) {
              Alert.alert("Couldn’t delete", e.message);
            }
          },
        },
      ],
    );

  const signOut = () =>
    Alert.alert("Sign out?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => supabase.auth.signOut() },
    ]);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={[styles.h1, { color: t.text }]}>You</Text>
        <Text style={{ color: t.muted }}>{session?.user.email}</Text>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>Your topics</Text>
          {editing ? (
            <TopicEditor
              initial={profile?.chosen_topics ?? []}
              buttonLabel="Save topics"
              onSaved={async () => {
                await refreshProfile();
                setEditing(false);
              }}
            />
          ) : (
            <>
              <Text style={{ color: t.muted, lineHeight: 21 }}>
                {profile?.chosen_topics.length ? profile.chosen_topics.join(", ") : "None yet"}
              </Text>
              <Button title="Change topics" variant="secondary" onPress={() => setEditing(true)} />
            </>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>Saved videos</Text>
          {saved === null ? (
            <Text style={{ color: t.muted }}>Loading…</Text>
          ) : saved.length === 0 ? (
            <Text style={{ color: t.muted, lineHeight: 21 }}>
              Tap Save on any video in your feed to keep it here and watch it again whenever you like.
            </Text>
          ) : (
            saved.map((v) => (
              <View key={v.id} style={[styles.row, { borderTopColor: t.border }]}>
                <Pressable
                  style={styles.rowMain}
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${v.title}`}
                  onPress={() => router.push({ pathname: "/watch/[id]", params: { id: v.id } })}
                >
                  <Text style={{ color: t.text, fontWeight: "600" }} numberOfLines={1}>
                    {v.title}
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>
                    {v.topic.charAt(0).toUpperCase() + v.topic.slice(1)}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${v.title} from saved`}
                  onPress={() => toggle(v.id)}
                  style={styles.remove}
                >
                  <Text style={{ color: t.muted, fontSize: 13 }}>Remove</Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>Your uploads</Text>
          {uploads === null ? (
            <Text style={{ color: t.muted }}>Loading…</Text>
          ) : uploads.length === 0 ? (
            <Text style={{ color: t.muted, lineHeight: 21 }}>Videos you publish will appear here.</Text>
          ) : (
            uploads.map((v) => (
              <View key={v.id} style={[styles.row, { borderTopColor: t.border }]}>
                <Pressable
                  style={styles.rowMain}
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${v.title}`}
                  onPress={() => router.push({ pathname: "/watch/[id]", params: { id: v.id } })}
                >
                  <Text style={{ color: t.text, fontWeight: "600" }} numberOfLines={1}>
                    {v.title}
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>
                    {v.topic.charAt(0).toUpperCase() + v.topic.slice(1)} ·{" "}
                    {v.wellbeing === null
                      ? "No ratings yet"
                      : `${v.ratingCount} ${v.ratingCount === 1 ? "rating" : "ratings"} · wellbeing score ${Math.round(
                          v.wellbeing * 100,
                        )}%`}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${v.title}`}
                  onPress={() => confirmDelete(v)}
                  style={styles.remove}
                >
                  <Text style={{ color: t.danger, fontSize: 13 }}>Delete</Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>How your feed works</Text>
          <Text style={{ color: t.muted, lineHeight: 21 }}>
            Most videos match your topics, some come from nearby topics, and a few are well-loved surprises.
            Videos rise when people say they improved their day. Watch time never counts. Each video is
            shown once; when nothing new is left, videos you liked come back. After 20 videos, the feed
            suggests a break.
          </Text>
        </View>

        <Button title="Sign out" variant="ghost" onPress={signOut} />

        <Text style={[styles.version, { color: t.muted }]}>{versionLabel()}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** e.g. "Version 1.0.0 · updated 30 Oct, 20:40" — the update part only in installed builds. */
function versionLabel(): string {
  const version = `Version ${Constants.expoConfig?.version ?? "?"}`;
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return version;
  const when = Updates.createdAt.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${version} · updated ${when}`;
}

const styles = StyleSheet.create({
  wrap: { padding: 20, gap: 16 },
  h1: { fontSize: 26, fontWeight: "700" },
  h2: { fontSize: 17, fontWeight: "600" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  version: { textAlign: "center", fontSize: 12, marginBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  rowMain: { flex: 1, gap: 2 },
  remove: { paddingHorizontal: 8, paddingVertical: 6 },
});
