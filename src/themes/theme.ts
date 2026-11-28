export type Theme = "day" | "night";

/** What the user picked: a fixed room, or the room that matches the time of day. */
export type ThemeChoice = Theme | "auto";

export function initialTheme(stored: string | null, prefersDark: boolean): ThemeChoice {
  if (stored === "day" || stored === "night" || stored === "auto") return stored;
  return prefersDark ? "night" : "day";
}

/** The day room from 07:00 to 19:59, the night room the rest of the time. */
export function resolveTheme(choice: ThemeChoice, hour: number): Theme {
  if (choice !== "auto") return choice;
  return hour >= 7 && hour < 20 ? "day" : "night";
}
