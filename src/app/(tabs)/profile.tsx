import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { TopicEditor } from "@/components/TopicEditor";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

export default function Profile() {
  const t = useTheme();
  const { session, profile, refreshProfile } = useAuth();
  const [editing, setEditing] = useState(false);

  const signOut = () =>
    Alert.alert("Sign out?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => supabase.auth.signOut() },
    ]);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={[styles.h1, { color: t.text }]}>You</Text>
        <Text style={{ color: t.muted }}>{session?.user.email}</Text>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>Your topics</Text>
          {editing ? (
            <TopicEditor
              initial={profile?.chosen_topics ?? []}
              buttonLabel="Save topics"
              onSaved={async () => {
                await refreshProfile();
                setEditing(false);
              }}
            />
          ) : (
            <>
              <Text style={{ color: t.muted, lineHeight: 21 }}>
                {profile?.chosen_topics.length ? profile.chosen_topics.join(", ") : "None yet"}
              </Text>
              <Button title="Change topics" variant="secondary" onPress={() => setEditing(true)} />
            </>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.h2, { color: t.text }]}>How your feed works</Text>
          <Text style={{ color: t.muted, lineHeight: 21 }}>
            Most videos match your topics, some come from nearby topics, and a few are well-loved surprises.
            Videos rise when people say they improved their day. Watch time never counts. After 20 videos,
            the feed suggests a break.
          </Text>
        </View>

        <Button title="Sign out" variant="ghost" onPress={signOut} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 20, gap: 16 },
  h1: { fontSize: 26, fontWeight: "700" },
  h2: { fontSize: 17, fontWeight: "600" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
});
