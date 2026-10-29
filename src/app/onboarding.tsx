import { ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TopicEditor } from "@/components/TopicEditor";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

export default function Onboarding() {
  const t = useTheme();
  const { refreshProfile } = useAuth();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={[styles.title, { color: t.text }]}>What do you enjoy?</Text>
        <Text style={[styles.body, { color: t.muted }]}>
          Pick a few topics to start. Your feed will mostly follow them, with some nearby topics and a few
          surprises mixed in, so it never narrows into a bubble.
        </Text>
        {/* Saving updates the profile, and the root layout moves on to the feed */}
        <TopicEditor initial={[]} buttonLabel="Start watching" onSaved={refreshProfile} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: "700", marginTop: 16 },
  body: { fontSize: 16, lineHeight: 23, marginBottom: 12 },
});
