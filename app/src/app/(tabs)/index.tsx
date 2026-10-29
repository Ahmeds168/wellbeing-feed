import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, ListViewToken, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Button } from "@/components/Button";
import { MoodCheck } from "@/components/MoodCheck";
import { StoppingPoint } from "@/components/StoppingPoint";
import { VideoCard, VideoPlaceholder } from "@/components/VideoCard";
import { FeedItem, fetchFeed, sendFeedback } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type Row = { kind: "video"; item: FeedItem } | { kind: "stop"; key: string };

const PREFETCH_WHEN_LEFT = 3; // load the next batch when this many screens remain

export default function Feed() {
  const t = useTheme();
  const list = useRef<FlatList<Row>>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(true);
  const [loading, setLoading] = useState(false);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moodVisible, setMoodVisible] = useState(true); // ask once when the session starts
  const [refreshing, setRefreshing] = useState(false);
  const loadingRef = useRef(false);
  const rowsRef = useRef<Row[]>([]);
  const viewed = useRef(new Set<string>()); // videos already counted as watched
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  /**
   * append:   next batch after the current videos
   * continue: move past the stopping card
   * replace:  pull-to-refresh, start a fresh list
   */
  const load = useCallback(async (mode: "append" | "continue" | "replace" = "append") => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      // Skip videos already in the list; a fresh list (pull to refresh) starts over
      const loaded =
        mode === "replace"
          ? []
          : rowsRef.current.flatMap((r) => (r.kind === "video" ? [r.item.id] : []));
      const res = await fetchFeed(mode === "continue", loaded);
      setError(null);
      if (mode === "replace") setActive(0);
      setRows((prev) => {
        const base =
          mode === "replace" ? [] : mode === "continue" ? prev.filter((r) => r.kind !== "stop") : prev;
        if (res.showStoppingPoint) return [...base, { kind: "stop", key: `stop-${Date.now()}` }];
        const seen = new Set(base.flatMap((r) => (r.kind === "video" ? [r.item.id] : [])));
        const fresh = res.items.filter((i) => !seen.has(i.id)).map((item) => ({ kind: "video" as const, item }));
        return [...base, ...fresh];
      });
      setExhausted(!res.showStoppingPoint && res.items.length === 0);
    } catch (e: any) {
      setError(e.message ?? "Couldn't load your feed.");
    } finally {
      loadingRef.current = false;
      setFirstLoadDone(true);
    }
  }, []);

  // Fetch the first batch on mount. State only changes after the request returns.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Latest "nothing to watch" state, readable from the focus handler without re-running it
  const needsRefresh = useRef(false);
  useEffect(() => {
    needsRefresh.current = rows.length === 0 || exhausted;
  }, [rows.length, exhausted]);

  // On returning to this tab: resume playback, and re-check if there was nothing to watch
  // (e.g. you just published a video). Leaving the tab pauses playback.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      if (needsRefresh.current) load();
      return () => setFocused(false);
    }, [load]),
  );

  // A video counts as watched once it's actually playing on screen
  useEffect(() => {
    const row = rows[active];
    if (!focused || moodVisible || row?.kind !== "video" || viewed.current.has(row.item.id)) return;
    viewed.current.add(row.item.id);
    sendFeedback({ type: "view", videoId: row.item.id }).catch((e) => {
      viewed.current.delete(row.item.id); // try again next time it's on screen
      console.warn("view failed", e.message);
    });
  }, [active, focused, moodVisible, rows]);

  const refresh = async () => {
    setRefreshing(true);
    await load("replace");
    setRefreshing(false);
  };

  // Must stay the same function for the FlatList's lifetime
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setActive(first.index);
  }, []);

  // Prefetch when a few screens from the end (not past a stopping card)
  const onEndReached = () => {
    if (!exhausted && rows[rows.length - 1]?.kind === "video") load();
  };

  const keepGoing = async () => {
    setLoading(true);
    await load("continue");
    setLoading(false);
  };

  const next = (index: number) => {
    if (index + 1 < rows.length) list.current?.scrollToIndex({ index: index + 1, animated: true });
  };

  const send = (body: Parameters<typeof sendFeedback>[0]) =>
    sendFeedback(body).catch((e) => console.warn("feedback failed", e.message));

  const renderItem = ({ item: row, index }: { item: Row; index: number }) => {
    if (row.kind === "stop") {
      return <StoppingPoint height={height} onKeepGoing={keepGoing} keepGoingLoading={loading} />;
    }
    // Only videos next to the visible one get a player
    if (Math.abs(index - active) > 1) return <VideoPlaceholder height={height} />;
    return (
      <VideoCard
        item={row.item}
        height={height}
        active={focused && index === active && !moodVisible}
        onRate={(value) => send({ type: "rating", videoId: row.item.id, improvedDay: value })}
        onNotForMe={() => {
          send({ type: "notForMe", videoId: row.item.id });
          next(index);
        }}
        onFlag={() => {
          send({ type: "flag", videoId: row.item.id });
          next(index);
        }}
      />
    );
  };

  const empty = firstLoadDone && rows.length === 0;

  return (
    <View style={[styles.flex, { backgroundColor: empty || error ? t.bg : "#000" }]} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && rows.length > 0 && (
        <FlatList
          ref={list}
          data={rows}
          keyExtractor={(r) => (r.kind === "video" ? r.item.id : r.key)}
          renderItem={renderItem}
          pagingEnabled
          snapToInterval={height}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
          onViewableItemsChanged={onViewable}
          onEndReached={onEndReached}
          onEndReachedThreshold={PREFETCH_WHEN_LEFT}
          refreshing={refreshing}
          onRefresh={refresh}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          extraData={{ active, focused, moodVisible, loading }}
        />
      )}

      {!firstLoadDone && (
        <View style={styles.center}>
          <ActivityIndicator color={t.accent} />
        </View>
      )}

      {error && rows.length === 0 && (
        <View style={styles.center}>
          <Text style={[styles.msg, { color: t.text }]}>{error}</Text>
          <Button title="Try again" onPress={() => load()} />
        </View>
      )}

      {empty && !error && (
        <View style={styles.center}>
          <Text style={[styles.msgTitle, { color: t.text }]}>You’re all caught up</Text>
          <Text style={[styles.msg, { color: t.muted }]}>
            There’s nothing new right now. Videos you liked come back after a few hours, and your saved
            videos are always on the You tab.
          </Text>
          <Button title="Upload a video" onPress={() => router.navigate("/upload")} />
          <Button title="Refresh" variant="ghost" onPress={refresh} loading={refreshing} />
        </View>
      )}

      <MoodCheck
        visible={moodVisible && firstLoadDone && rows.length > 0}
        onAnswer={(mood) => {
          setMoodVisible(false);
          send({ type: "mood", mood });
        }}
        onSkip={() => setMoodVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 },
  msgTitle: { fontSize: 22, fontWeight: "700" },
  msg: { fontSize: 16, textAlign: "center", lineHeight: 23 },
});
