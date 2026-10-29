import { StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { useTheme } from "@/lib/theme";

interface Props {
  height: number;
  onKeepGoing: () => void;
  keepGoingLoading: boolean;
}

export function StoppingPoint({ height, onKeepGoing, keepGoingLoading }: Props) {
  const t = useTheme();
  return (
    <View style={[styles.wrap, { height, backgroundColor: t.bg }]}>
      <Text style={[styles.title, { color: t.text }]}>That’s a good place to pause</Text>
      <Text style={[styles.body, { color: t.muted }]}>
        You’ve watched 20 videos this session. Maybe stretch, drink some water, or message someone you like.
      </Text>
      <Text style={[styles.body, { color: t.muted }]}>Your feed will be here when you come back.</Text>
      <Button
        title="Keep watching"
        variant="secondary"
        onPress={onKeepGoing}
        loading={keepGoingLoading}
        style={{ marginTop: 16, alignSelf: "stretch" }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", padding: 32, justifyContent: "center", gap: 12 },
  title: { fontSize: 26, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 23 },
});
