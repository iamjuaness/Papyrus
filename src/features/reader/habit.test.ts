import { describe, expect, it } from "vitest";
import type { Book } from "../library/api";
import { nextInSeries } from "../library/search";
import { findAll } from "./find";
import { lastDays, streak } from "./habit";
import { zoomStep } from "./prefs";

describe("habit", () => {
  const today = new Date(2026, 10, 28, 12);
  const read = (...days: string[]) => days.map((day) => ({ day, seconds: 900 }));

  it("lists days across a month edge", () => {
    expect(lastDays(3, new Date(2026, 11, 1, 12))).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
    ]);
  });

  it("keeps yesterday's run while today is still open", () => {
    const days = read("2026-11-25", "2026-11-26", "2026-11-27");
    expect(streak(days, 600, today)).toBe(3);
    expect(streak([...days, ...read("2026-11-28")], 600, today)).toBe(4);
  });

  it("breaks the run on a day short of the goal", () => {
    expect(streak(read("2026-11-25", "2026-11-27"), 600, today)).toBe(1);
    expect(streak(read("2026-11-27"), 1200, today)).toBe(0);
  });
});

describe("finding text", () => {
  it("ignores case and accents and keeps the original letters", () => {
    const hits = findAll("El camión pasó. CAMION viejo.", "camion");
    expect(hits.map((h) => h.match)).toEqual(["camión", "CAMION"]);
    expect(hits[0].pre).toBe("El ");
    expect(hits[0].post.startsWith(" pasó")).toBe(true);
    expect(findAll("nada", "")).toEqual([]);
  });
});

describe("series and zoom", () => {
  const volume = (id: number, seriesIndex: number | null, available = true) =>
    ({ id, series: "Dune", seriesIndex, available }) as Book;

  it("offers the next volume the library can open", () => {
    const books = [volume(3, 4), volume(1, 1), volume(2, 2, false)];
    expect(nextInSeries(books, books[1])?.id).toBe(3);
    expect(nextInSeries(books, books[0])).toBeNull();
    expect(nextInSeries(books, volume(9, null))).toBeNull();
  });

  it("steps through the zoom levels and stops at the ends", () => {
    expect(zoomStep(1, 1)).toBe(1.25);
    expect(zoomStep(1, -1)).toBe(1);
    expect(zoomStep(3, 1)).toBe(3);
    expect(zoomStep(2, -1)).toBe(1.5);
  });
});
