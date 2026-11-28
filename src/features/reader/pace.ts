/**
 * Reading speed learned from the user's own page turns. foliate-js estimates the time left
 * in its own units (about one minute of an average reader); the pace scales them.
 */
export type Pace = { minutes: number; units: number };

export const NEW_PACE: Pace = { minutes: 0, units: 0 };

/** Below this much reading the estimate stays at foliate's average reader. */
const MIN_UNITS = 5;
/** A page read in longer than this counts as this: the reader was away. */
const MAX_MINUTES_PER_PAGE = 3;
/** More than this between two places is a jump, not a page read. */
const MAX_UNITS_PER_PAGE = 3;
/** Faster than this (about six times the average reader) is leafing through, not reading. */
const MIN_MINUTES_PER_UNIT = 0.15;

export function learn(pace: Pace, units: number, minutes: number): Pace {
  if (units <= 0 || units > MAX_UNITS_PER_PAGE) return pace;
  if (minutes < units * MIN_MINUTES_PER_UNIT) return pace;
  return {
    minutes: pace.minutes + Math.min(minutes, MAX_MINUTES_PER_PAGE),
    units: pace.units + units,
  };
}

export const minutesPerUnit = (pace: Pace) =>
  pace.units >= MIN_UNITS ? pace.minutes / pace.units : 1;

export function formatMinutes(minutes: number) {
  const rounded = Math.round(minutes);
  if (rounded < 1) return "menos de 1 min";
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const KEY = "reader.pace";

export function loadPace(): Pace {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as Pace | null;
    if (value && Number.isFinite(value.minutes) && Number.isFinite(value.units))
      return value;
  } catch {
    // Start again.
  }
  return NEW_PACE;
}

export const savePace = (pace: Pace) => localStorage.setItem(KEY, JSON.stringify(pace));
