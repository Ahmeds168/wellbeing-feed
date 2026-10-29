import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { Chips } from "./Chips";
import { Button } from "./Button";
import { fetchTopics, setInterests, Topic } from "@/lib/api";
import { useTheme } from "@/lib/theme";

interface Props {
  initial: string[];
  buttonLabel: string;
  onSaved: () => void;
}

/** Pick topics -> sets the starting interest profile on the server. */
export function TopicEditor({ initial, buttonLabel, onSaved }: Props) {
  const t = useTheme();
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [selected, setSelected] = useState<string[]>(initial);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchTopics()
      .then(setTopics)
      .catch((e) => Alert.alert("Couldn't load topics", e.message));
  }, []);

  const toggle = (slug: string) =>
    setSelected((s) => (s.includes(slug) ? s.filter((x) => x !== slug) : [...s, slug]));

  const save = async () => {
    setSaving(true);
    try {
      await setInterests(selected);
      onSaved();
    } catch (e: any) {
      Alert.alert("Couldn't save", e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!topics) return <ActivityIndicator color={t.accent} style={{ marginVertical: 24 }} />;

  return (
    <View style={styles.wrap}>
      <Chips
        options={topics.map((x) => ({ value: x.slug, label: x.label }))}
        selected={selected}
        onToggle={toggle}
      />
      <Text style={{ color: t.muted, fontSize: 13 }}>
        {selected.length === 0 ? "Pick at least one." : `${selected.length} selected`}
      </Text>
      <Button title={buttonLabel} onPress={save} loading={saving} disabled={selected.length === 0} />
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: 16 } });
