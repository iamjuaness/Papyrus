import { expect, test } from "vitest";
import { initialTheme } from "./theme";

test("a stored theme wins over the system preference", () => {
  expect(initialTheme("day", true)).toBe("day");
  expect(initialTheme("night", false)).toBe("night");
});

test("without a valid stored theme the system preference decides", () => {
  expect(initialTheme(null, true)).toBe("night");
  expect(initialTheme("sepia", false)).toBe("day");
});
