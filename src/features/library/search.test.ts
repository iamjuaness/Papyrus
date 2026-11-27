import { expect, test } from "vitest";
import type { Book } from "./api";
import { searchBooks } from "./search";

const book = (title: string, author: string, series: string | null = null): Book => ({
  id: title.length,
  title,
  authors: [author],
  series,
  seriesIndex: null,
  coverPath: null,
  available: true,
  copies: 1,
});

const books = [
  book("Rayuela", "Julio Cortázar"),
  book("Álbum", "Ana Ruiz", "Fundación"),
  book("Zama", "Antonio Di Benedetto"),
];
const titles = (query: string) => searchBooks(books, query).map((b) => b.title);

test("an empty query returns everything sorted by title, accents included", () => {
  expect(titles("  ")).toEqual(["Álbum", "Rayuela", "Zama"]);
});

test("matches title, author and series ignoring case and accents", () => {
  expect(titles("CORTAZAR rayu")).toEqual(["Rayuela"]);
  expect(titles("fundacion")).toEqual(["Álbum"]);
  expect(titles("cortázar zama")).toEqual([]);
});
