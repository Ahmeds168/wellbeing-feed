import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";

interface Option {
  value: string;
  label: string;
}

interface Props {
  options: Option[];
  selected: string[];
  onToggle: (value: string) => void;
}

/** A wrap of tappable pills. Works for single or multi select; the parent decides. */
export function Chips({ options, selected, onToggle }: Props) {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <Pressable
            key={o.value}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(o.value)}
            style={[
              styles.chip,
              { borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accentSoft : t.card },
            ]}
          >
            <Text style={{ color: on ? t.accent : t.text, fontWeight: on ? "600" : "400" }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
});
