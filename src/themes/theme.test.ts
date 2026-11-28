import { expect, test } from "vitest";
import { initialTheme, resolveTheme } from "./theme";

test("a stored theme wins over the system preference", () => {
  expect(initialTheme("day", true)).toBe("day");
  expect(initialTheme("night", false)).toBe("night");
  expect(initialTheme("auto", true)).toBe("auto");
});

test("without a valid stored theme the system preference decides", () => {
  expect(initialTheme(null, true)).toBe("night");
  expect(initialTheme("sepia", false)).toBe("day");
});

test("the automatic theme follows the hour", () => {
  expect(resolveTheme("auto", 6)).toBe("night");
  expect(resolveTheme("auto", 7)).toBe("day");
  expect(resolveTheme("auto", 19)).toBe("day");
  expect(resolveTheme("auto", 20)).toBe("night");
  expect(resolveTheme("night", 12)).toBe("night");
});
