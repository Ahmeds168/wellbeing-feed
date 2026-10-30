import { Linking, Pressable, StyleSheet, Text } from "react-native";
import type { Credit } from "@/lib/api";

/** "Original by <name>" — opens the original post when a link was given. */
export function CreditLine({ credit, color = "#E8E8E8" }: { credit: Credit; color?: string }) {
  const label = `Original by ${credit.name}`;
  if (!credit.url) return <Text style={[styles.text, { color }]}>{label}</Text>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${label}, open original`}
      onPress={() => Linking.openURL(credit.url!).catch(() => {})}
      hitSlop={6}
    >
      <Text style={[styles.text, styles.link, { color }]}>{label} ↗</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 13 },
  link: { textDecorationLine: "underline" },
});
