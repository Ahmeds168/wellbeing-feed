import { ActivityIndicator, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { UpdateBanner } from "@/components/UpdateBanner";
import { AuthProvider, useAuth } from "@/lib/auth";
import { SavedProvider } from "@/lib/saved";
import { useTheme } from "@/lib/theme";

function RootNavigator() {
  const { session, profile, loading } = useAuth();
  const t = useTheme();

  // Wait for the session and, when signed in, the profile, so onboarding doesn't flash
  if (loading || (session && !profile)) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
        <ActivityIndicator color={t.accent} />
      </View>
    );
  }

  const signedIn = !!session;
  const onboarded = (profile?.chosen_topics.length ?? 0) > 0;

  return (
    // Keyed by user so saved videos reload when someone else signs in
    <SavedProvider key={session?.user.id ?? "signed-out"}>
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && onboarded}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="watch/[id]"
          options={{
            headerShown: true,
            title: "",
            headerTransparent: true,
            headerTintColor: "#fff",
            contentStyle: { backgroundColor: "#000" },
          }}
        />
      </Stack.Protected>
    </Stack>
    </SavedProvider>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="auto" />
      <RootNavigator />
      <UpdateBanner />
    </AuthProvider>
  );
}
