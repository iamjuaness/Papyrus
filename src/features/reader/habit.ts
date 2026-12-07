import { useCallback, useEffect, useRef } from "react";
import { addReadingTime } from "../library/api";

/** Without a sign of life for this long, the reader is considered away. */
export const IDLE_MS = 3 * 60_000;
const TICK_SECONDS = 10;
/** The 20-20-20 rule: every 20 minutes, look far away for 20 seconds. */
const BREAK_SECONDS = 20 * 60;

/** A date as the local `YYYY-MM-DD`. */
export function localDay(date = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The `count` days that end today, oldest first. */
export function lastDays(count: number, today = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (count - 1 - i));
    return localDay(date);
  });
}

/**
 * Days in a row that reached the goal, ending today; a today still short of it does not
 * break yesterday's run.
 */
export function streak(
  days: { day: string; seconds: number }[],
  goalSeconds: number,
  today = new Date(),
) {
  const met = new Set(days.filter((d) => d.seconds >= goalSeconds).map((d) => d.day));
  const date = new Date(today);
  if (!met.has(localDay(date))) date.setDate(date.getDate() - 1);
  let run = 0;
  while (met.has(localDay(date))) {
    run++;
    date.setDate(date.getDate() - 1);
  }
  return run;
}

/**
 * Counts the time actually spent reading a book: only with the window in sight and a
 * recent sign of life. Returns the function that reports one.
 */
export function useReadingTime(book: number, onBreak: () => void) {
  const alive = useRef(0);
  const touch = useCallback(() => {
    alive.current = performance.now();
  }, []);
  const rest = useRef(onBreak);

  useEffect(() => {
    rest.current = onBreak;
  }, [onBreak]);

  useEffect(() => {
    let pending = 0;
    let unbroken = 0;
    alive.current = performance.now();
    const flush = () => {
      if (pending === 0) return;
      addReadingTime(book, localDay(), pending).catch(() => {});
      pending = 0;
    };
    const timer = window.setInterval(() => {
      const away = performance.now() - alive.current >= IDLE_MS;
      if (away || document.visibilityState !== "visible") {
        unbroken = 0;
        return;
      }
      pending += TICK_SECONDS;
      unbroken += TICK_SECONDS;
      if (pending >= 60) flush();
      if (unbroken >= BREAK_SECONDS) {
        unbroken = 0;
        rest.current();
      }
    }, TICK_SECONDS * 1000);
    return () => {
      window.clearInterval(timer);
      flush();
    };
  }, [book]);

  return touch;
}
