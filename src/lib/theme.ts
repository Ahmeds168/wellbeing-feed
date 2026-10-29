import { useColorScheme } from "react-native";

const light = {
  bg: "#F7F4EF",
  card: "#FFFFFF",
  text: "#1F2421",
  muted: "#6B706C",
  border: "#E3DED6",
  accent: "#1D8A72",
  accentText: "#FFFFFF",
  accentSoft: "#DDF1EA",
  danger: "#B4432B",
};

const dark: typeof light = {
  bg: "#141716",
  card: "#1E2220",
  text: "#EEF0EE",
  muted: "#9AA19C",
  border: "#2E3431",
  accent: "#3FB496",
  accentText: "#0B1A15",
  accentSoft: "#173A30",
  danger: "#E0775E",
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}
