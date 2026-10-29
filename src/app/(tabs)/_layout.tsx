import { ColorValue, Text } from "react-native";
import { Tabs } from "expo-router";
import { useTheme } from "@/lib/theme";

// Simple text glyphs keep the tab bar dependency-free
const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
  };

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Feed", tabBarIcon: icon("▶") }} />
      <Tabs.Screen name="upload" options={{ title: "Upload", tabBarIcon: icon("＋") }} />
      <Tabs.Screen name="profile" options={{ title: "You", tabBarIcon: icon("●") }} />
    </Tabs>
  );
}
