import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

export default function SignIn() {
  const t = useTheme();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const submit = async () => {
    setMessage(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMessage({ text: "Enter a valid email.", error: true });
    if (password.length < 6) return setMessage({ text: "Password must be at least 6 characters.", error: true });

    setBusy(true);
    try {
      if (mode === "signIn") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (!data.session) {
          setMode("signIn");
          setMessage({ text: "Check your email and tap the confirmation link, then sign in.", error: false });
        }
      }
    } catch (e: any) {
      setMessage({ text: e.message ?? "Something went wrong.", error: true });
    } finally {
      setBusy(false);
    }
  };

  const input = [styles.input, { backgroundColor: t.card, borderColor: t.border, color: t.text }];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.wrap}>
        <Text style={[styles.brand, { color: t.accent }]}>Wellbeing Feed</Text>
        <Text style={[styles.tagline, { color: t.text }]}>Videos that make your day, not take it.</Text>

        <View style={styles.form}>
          <TextInput
            style={input}
            placeholder="Email"
            placeholderTextColor={t.muted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setMessage(null);
            }}
          />
          <TextInput
            style={input}
            placeholder="Password"
            placeholderTextColor={t.muted}
            secureTextEntry
            autoComplete={mode === "signIn" ? "password" : "new-password"}
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setMessage(null);
            }}
            onSubmitEditing={submit}
          />
          {message && (
            <Text style={{ color: message.error ? t.danger : t.accent, fontSize: 14 }}>{message.text}</Text>
          )}
          <Button title={mode === "signIn" ? "Sign in" : "Create account"} onPress={submit} loading={busy} />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setMode(mode === "signIn" ? "signUp" : "signIn");
              setMessage(null);
            }}
            style={styles.switch}
          >
            <Text style={{ color: t.muted }}>
              {mode === "signIn" ? "New here? Create an account" : "Already have an account? Sign in"}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, justifyContent: "center" },
  brand: { fontSize: 32, fontWeight: "800" },
  tagline: { fontSize: 17, marginTop: 6, marginBottom: 32 },
  form: { gap: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16 },
  switch: { alignSelf: "center", padding: 12 },
});
