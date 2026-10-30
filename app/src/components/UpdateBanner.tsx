import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Updates from "expo-updates";
import { useTheme } from "@/lib/theme";

/**
 * Checks for a new version (published with `eas update`) when the app opens or
 * returns to the foreground, downloads it, and offers a one-tap restart.
 * Does nothing in Expo Go or development, where updates are disabled.
 */
export function UpdateBanner() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (__DEV__ || !Updates.isEnabled || checking.current) return;
    checking.current = true;
    try {
      const result = await Updates.checkForUpdateAsync();
      if (result.isAvailable) {
        const fetched = await Updates.fetchUpdateAsync();
        if (fetched.isNew) setReady(true);
      }
    } catch {
      // Offline or server unreachable: try again next time the app is opened
    } finally {
      checking.current = false;
    }
  }, []);

  useEffect(() => {
    // State only changes after the network check resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => sub.remove();
  }, [check]);

  if (!ready) return null;

  return (
    <View style={[styles.wrap, { top: insets.top + 8 }]} pointerEvents="box-none">
      <View style={[styles.banner, { backgroundColor: t.card, borderColor: t.border }]}>
        <Text style={[styles.text, { color: t.text }]}>A new version is ready</Text>
        <Pressable onPress={() => setReady(false)} accessibilityRole="button" style={styles.btn}>
          <Text style={{ color: t.muted }}>Later</Text>
        </Pressable>
        <Pressable
          onPress={() => Updates.reloadAsync()}
          accessibilityRole="button"
          style={[styles.btn, { backgroundColor: t.accent, borderRadius: 999 }]}
        >
          <Text style={{ color: t.accentText, fontWeight: "600" }}>Restart</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 12, right: 12, zIndex: 10 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  text: { flex: 1, fontSize: 14, fontWeight: "500" },
  btn: { paddingHorizontal: 14, paddingVertical: 8 },
});
