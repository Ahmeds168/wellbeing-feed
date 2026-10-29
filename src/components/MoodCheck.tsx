import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

const MOODS = [
  { value: 1, label: "Rough" },
  { value: 2, label: "Low" },
  { value: 3, label: "Okay" },
  { value: 4, label: "Good" },
  { value: 5, label: "Great" },
];

interface Props {
  visible: boolean;
  onAnswer: (mood: number) => void;
  onSkip: () => void;
}

export function MoodCheck({ visible, onAnswer, onSkip }: Props) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onSkip}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: t.card }]}>
          <Text style={[styles.title, { color: t.text }]}>How are you feeling right now?</Text>
          <Text style={[styles.sub, { color: t.muted }]}>
            This helps the feed lean calmer when you’re having a hard day.
          </Text>
          <View style={styles.row}>
            {MOODS.map((m) => (
              <Pressable
                key={m.value}
                accessibilityRole="button"
                accessibilityLabel={`Mood ${m.label}`}
                onPress={() => onAnswer(m.value)}
                style={({ pressed }) => [
                  styles.mood,
                  { borderColor: t.border, backgroundColor: pressed ? t.accentSoft : t.bg },
                ]}
              >
                <Text style={[styles.num, { color: t.accent }]}>{m.value}</Text>
                <Text style={{ color: t.text, fontSize: 12 }}>{m.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onSkip} accessibilityRole="button" style={styles.skip}>
            <Text style={{ color: t.muted }}>Skip</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { padding: 24, paddingBottom: 36, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 8 },
  title: { fontSize: 20, fontWeight: "600" },
  sub: { fontSize: 14, marginBottom: 12 },
  row: { flexDirection: "row", gap: 8 },
  mood: { flex: 1, alignItems: "center", paddingVertical: 12, borderRadius: 12, borderWidth: 1, gap: 2 },
  num: { fontSize: 20, fontWeight: "700" },
  skip: { alignSelf: "center", padding: 12, marginTop: 4 },
});
