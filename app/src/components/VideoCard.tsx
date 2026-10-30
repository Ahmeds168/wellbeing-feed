import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import type { FeedItem } from "@/lib/api";
import { useSaved } from "@/lib/saved";
import { CreditLine } from "./CreditLine";

const RATINGS = [
  { value: 0, label: "Not really" },
  { value: 0.5, label: "A little" },
  { value: 1, label: "Yes" },
];

interface Props {
  item: FeedItem;
  height: number;
  active: boolean;
  onRate: (value: number) => void;
  onNotForMe: () => void;
  onFlag: () => void;
}

export function VideoCard({ item, height, active, onRate, onNotForMe, onFlag }: Props) {
  const [rated, setRated] = useState<number | null>(null);
  const { isSaved, toggle } = useSaved();
  const saved = isSaved(item.id);
  const player = useVideoPlayer(item.url, (p) => {
    p.loop = true;
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { status } = useEvent(player, "statusChange", { status: player.status });

  // Only the card on screen plays
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);

  const rate = (value: number) => {
    setRated(value);
    onRate(value);
  };

  const confirmFlag = () =>
    Alert.alert(
      "Report this video?",
      "Flag it if it may contain false or misleading information. Flagged videos are shown less.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Report", style: "destructive", onPress: onFlag },
      ],
    );

  return (
    <View style={[styles.card, { height }]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pause video" : "Play video"}
        onPress={() => (isPlaying ? player.pause() : player.play())}
      >
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
      </Pressable>

      {status === "error" && (
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.errorText}>This video couldn’t be loaded.</Text>
        </View>
      )}
      {!isPlaying && active && status === "readyToPlay" && (
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.paused}>Paused</Text>
        </View>
      )}

      <View style={styles.side}>
        <Pressable
          onPress={() => toggle(item.id)}
          accessibilityRole="button"
          accessibilityState={{ selected: saved }}
          style={[styles.sideBtn, saved && styles.sideBtnOn]}
        >
          <Text style={styles.sideText}>{saved ? "Saved" : "Save"}</Text>
        </Pressable>
        <Pressable onPress={onNotForMe} accessibilityRole="button" style={styles.sideBtn}>
          <Text style={styles.sideText}>Not for me</Text>
        </Pressable>
        <Pressable onPress={confirmFlag} accessibilityRole="button" style={styles.sideBtn}>
          <Text style={styles.sideText}>Report</Text>
        </Pressable>
      </View>

      <View style={styles.bottom}>
        <Text style={styles.topic}>
          {item.topic.charAt(0).toUpperCase() + item.topic.slice(1)}
          {item.source === "rewatch" ? "  ·  From your favourites" : ""}
        </Text>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>
        {item.credit && <CreditLine credit={item.credit} />}

        {rated === null ? (
          <>
            <Text style={styles.question}>Did this improve your day?</Text>
            <View style={styles.ratingRow}>
              {RATINGS.map((r) => (
                <Pressable
                  key={r.value}
                  accessibilityRole="button"
                  onPress={() => rate(r.value)}
                  style={({ pressed }) => [styles.rateBtn, pressed && { backgroundColor: "rgba(255,255,255,0.35)" }]}
                >
                  <Text style={styles.rateText}>{r.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <Text style={styles.question}>Thanks, noted.</Text>
        )}
      </View>
    </View>
  );
}

/** Lightweight stand-in for cards far from the screen, so only nearby videos hold a player. */
export function VideoPlaceholder({ height }: { height: number }) {
  return <View style={[styles.card, { height }]} />;
}

const styles = StyleSheet.create({
  card: { width: "100%", backgroundColor: "#000" },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  errorText: { color: "#fff", fontSize: 15 },
  paused: {
    color: "#fff",
    fontSize: 15,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  side: { position: "absolute", right: 12, bottom: 220, gap: 10 },
  sideBtn: {
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  sideBtnOn: { backgroundColor: "rgba(29,138,114,0.85)" },
  sideText: { color: "#fff", fontSize: 13, fontWeight: "500" },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    paddingBottom: 20,
    backgroundColor: "rgba(0,0,0,0.5)",
    gap: 6,
  },
  topic: { color: "#9FE1CB", fontSize: 13, fontWeight: "600" },
  title: { color: "#fff", fontSize: 17, fontWeight: "600" },
  question: { color: "#E8E8E8", fontSize: 14, marginTop: 6 },
  ratingRow: { flexDirection: "row", gap: 8 },
  rateBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  rateText: { color: "#fff", fontSize: 14, fontWeight: "600" },
});
