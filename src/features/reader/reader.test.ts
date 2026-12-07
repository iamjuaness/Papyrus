import { expect, test } from "vitest";
import { formatMinutes, learn, minutesPerUnit, NEW_PACE } from "./pace";
import { fold, reach, type Point } from "./pageTurn";
import { DEFAULTS, isDarkPaper, layout, PAPERS, parsePrefs } from "./prefs";

const area = (polygon: Point[]) =>
  Math.abs(
    polygon.reduce((sum, a, i) => {
      const b = polygon[(i + 1) % polygon.length];
      return sum + a.x * b.y - b.x * a.y;
    }, 0) / 2,
  );

test("an untouched page is not folded", () => {
  const f = fold(100, 200, { x: 100, y: 200 }, { x: 100, y: 200 });
  expect(area(f.front)).toBe(100 * 200);
  expect(f.back).toEqual([]);
});

test("the lifted part lands mirrored over the fold, with the corner under the hand", () => {
  const f = fold(100, 100, { x: 100, y: 100 }, { x: 0, y: 100 });
  expect(area(f.front)).toBeCloseTo(5000);
  expect(area(f.lifted)).toBeCloseTo(5000);
  expect(area(f.back)).toBeCloseTo(5000);
  expect(Math.max(...f.back.map((p) => p.x))).toBeCloseTo(50);
  expect(f.back).toContainEqual({ x: 0, y: 100 });
});

test("a diagonal fold keeps the paper's area", () => {
  const f = fold(300, 400, { x: 300, y: 400 }, { x: 180, y: 250 });
  expect(area(f.front) + area(f.lifted)).toBeCloseTo(300 * 400);
  expect(area(f.back)).toBeCloseTo(area(f.lifted));
});

test("the corner cannot be pulled farther than the paper reaches", () => {
  expect(reach(100, 100, { x: 100, y: 100 }, { x: -300, y: 100 })).toEqual({
    x: -100,
    y: 100,
  });
  const free = { x: 40, y: 80 };
  expect(reach(100, 100, { x: 100, y: 100 }, free)).toBe(free);
});

test("the reading pace starts at the average reader and learns from page turns", () => {
  expect(minutesPerUnit(NEW_PACE)).toBe(1);
  let pace = NEW_PACE;
  for (let page = 0; page < 10; page++) pace = learn(pace, 1, 2);
  expect(minutesPerUnit(pace)).toBe(2);
  // Jumps, leafing through and long pauses do not count as reading.
  expect(learn(pace, 40, 1)).toBe(pace);
  expect(learn(pace, 1, 0.02)).toBe(pace);
  expect(learn(pace, 1, 90).minutes).toBe(pace.minutes + 3);
});

test("times read like a person would say them", () => {
  expect(formatMinutes(0.2)).toBe("menos de 1 min");
  expect(formatMinutes(12.4)).toBe("12 min");
  expect(formatMinutes(125)).toBe("2 h 5 min");
  expect(formatMinutes(120)).toBe("2 h");
});

test("damaged saved settings fall back to the defaults", () => {
  expect(parsePrefs("not json")).toEqual(DEFAULTS);
  const prefs = parsePrefs(
    JSON.stringify({ size: 140, font: 3, paper: "pink", flow: "scrolled", extra: true }),
  );
  expect(prefs.size).toBe(140);
  expect(prefs.flow).toBe("scrolled");
  expect(prefs.font).toBe(DEFAULTS.font);
  expect(prefs.paper).toBe(DEFAULTS.paper);
  expect(prefs).not.toHaveProperty("extra");
});

test("the line length grows with the text size", () => {
  const normal = parseInt(layout({ ...DEFAULTS, size: 100 })["max-inline-size"]);
  const large = parseInt(layout({ ...DEFAULTS, size: 150 })["max-inline-size"]);
  expect(large).toBeGreaterThan(normal);
});

test("night papers are dark and day papers are light", () => {
  expect(isDarkPaper(PAPERS.oled.paper)).toBe(true);
  expect(isDarkPaper(PAPERS.warmNight.paper)).toBe(true);
  expect(isDarkPaper(PAPERS.inkNight.paper)).toBe(true);
  expect(isDarkPaper(PAPERS.cream.paper)).toBe(false);
  expect(isDarkPaper(PAPERS.sage.paper)).toBe(false);
  expect(isDarkPaper(PAPERS.gray.paper)).toBe(false);
});
