import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVideoPlayer, VideoView } from "expo-video";
import { fetchVideo } from "@/lib/api";
import { useSaved } from "@/lib/saved";
import { CreditLine } from "@/components/CreditLine";

type Video = Awaited<ReturnType<typeof fetchVideo>>;

/** Rewatch a saved video, with normal playback controls. */
export default function Watch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [video, setVideo] = useState<Video | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchVideo(id)
      .then(setVideo)
      .catch(() => setError("This video is no longer available."));
  }, [id]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.text}>{error}</Text>
      </View>
    );
  }
  if (!video) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }
  return <Player video={video} />;
}

function Player({ video }: { video: Video }) {
  const insets = useSafeAreaInsets();
  const { isSaved, toggle } = useSaved();
  const saved = isSaved(video.id);
  const player = useVideoPlayer(video.url, (p) => {
    p.loop = true;
    p.play();
  });

  return (
    <View style={styles.flex}>
      <VideoView
        player={player}
        style={styles.flex}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: true }}
      />
      <View style={[styles.info, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.flex}>
          <Text style={styles.topic}>{video.topic.charAt(0).toUpperCase() + video.topic.slice(1)}</Text>
          <Text style={styles.title} numberOfLines={2}>
            {video.title}
          </Text>
          {video.credit && <CreditLine credit={video.credit} color="#BBB" />}
          {!!video.description && (
            <Text style={styles.desc} numberOfLines={3}>
              {video.description}
            </Text>
          )}
        </View>
        <Pressable
          onPress={() => toggle(video.id)}
          accessibilityRole="button"
          accessibilityState={{ selected: saved }}
          style={[styles.save, saved && styles.saveOn]}
        >
          <Text style={styles.saveText}>{saved ? "Saved" : "Save"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#000", padding: 24 },
  text: { color: "#fff", fontSize: 16, textAlign: "center" },
  info: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
    backgroundColor: "#111",
  },
  topic: { color: "#9FE1CB", fontSize: 13, fontWeight: "600" },
  title: { color: "#fff", fontSize: 17, fontWeight: "600", marginTop: 2 },
  desc: { color: "#BBB", fontSize: 14, marginTop: 4, lineHeight: 20 },
  save: { backgroundColor: "rgba(255,255,255,0.15)", paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999 },
  saveOn: { backgroundColor: "rgba(29,138,114,0.9)" },
  saveText: { color: "#fff", fontWeight: "600" },
});
