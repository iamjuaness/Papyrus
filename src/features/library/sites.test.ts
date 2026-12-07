import { expect, test } from "vitest";
import { toSite } from "./sites";

test("only web addresses become download sites", () => {
  expect(toSite(" gutenberg.org ")).toBe("https://gutenberg.org/");
  expect(toSite("http://example.com/libros")).toBe("http://example.com/libros");
  for (const bad of ["", "hola", "file:///C:/x", "javascript:alert(1)", "a b.com"]) {
    expect(toSite(bad)).toBeNull();
  }
});
