export type Theme = "day" | "night";

export function initialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === "day" || stored === "night") return stored;
  return prefersDark ? "night" : "day";
}
