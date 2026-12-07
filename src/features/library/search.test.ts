import { expect, test } from "vitest";
import type { Book } from "./api";
import { genres, groupSeries, searchBooks, type Filter, type Order } from "./search";

let next = 0;
const book = (title: string, author: string, extra: Partial<Book> = {}): Book => ({
  id: ++next,
  title,
  authors: [author],
  subjects: [],
  series: null,
  seriesIndex: null,
  coverPath: null,
  available: true,
  copies: 1,
  status: "unread",
  favorite: false,
  collections: [],
  progress: null,
  lastRead: null,
  addedAt: next,
  size: 300_000,
  format: "epub",
  rating: 0,
  ...extra,
});

const books = [
  book("Rayuela", "Julio Cortázar", { subjects: ["Novela"], favorite: true }),
  book("Álbum", "Ana Ruiz", { series: "Fundación", collections: [7] }),
  book("Zama", "Antonio Di Benedetto", { status: "read", lastRead: 50 }),
];
const titles = (
  query: string,
  filter?: Filter,
  order?: Order,
  sortNames?: Map<string, string>,
) => searchBooks(books, query, filter, order, sortNames).map((b) => b.title);

test("an empty query returns everything sorted by title, accents included", () => {
  expect(titles("  ")).toEqual(["Álbum", "Rayuela", "Zama"]);
});

test("matches title, author, series and genre ignoring case and accents", () => {
  expect(titles("CORTAZAR rayu")).toEqual(["Rayuela"]);
  expect(titles("fundacion")).toEqual(["Álbum"]);
  expect(titles("novela")).toEqual(["Rayuela"]);
  expect(titles("cortázar zama")).toEqual([]);
});

test("filters combine with each other and with the query", () => {
  expect(titles("", { favorites: true })).toEqual(["Rayuela"]);
  expect(titles("", { collection: 7 })).toEqual(["Álbum"]);
  expect(titles("", { status: "read" })).toEqual(["Zama"]);
  expect(titles("", { author: "Ana Ruiz", genre: "Novela" })).toEqual([]);
  expect(titles("ray", { genre: "Novela" })).toEqual(["Rayuela"]);
});

test("orders by sort name, by date added and by last read", () => {
  const sortNames = new Map([
    ["Julio Cortázar", "Cortázar, Julio"],
    ["Antonio Di Benedetto", "Di Benedetto, Antonio"],
    ["Ana Ruiz", "Ruiz, Ana"],
  ]);
  expect(titles("", {}, "author", sortNames)).toEqual(["Rayuela", "Zama", "Álbum"]);
  expect(titles("", {}, "added")).toEqual(["Zama", "Álbum", "Rayuela"]);
  expect(titles("", {}, "read")[0]).toBe("Zama");
});

test("series come in reading order with their gaps and total progress", () => {
  const saga = (title: string, seriesIndex: number | null, extra: Partial<Book> = {}) =>
    book(title, "Isaac Asimov", { series: "Fundación", seriesIndex, ...extra });
  const [fundacion] = groupSeries([
    saga("Segunda", 4, { progress: 0.5 }),
    saga("Primera", 1, { status: "read" }),
    saga("Media", 2.5),
    saga("Suelto", null),
  ]);
  expect(fundacion.books.map((b) => b.title)).toEqual([
    "Primera",
    "Media",
    "Segunda",
    "Suelto",
  ]);
  expect(fundacion.missing).toEqual([2, 3]);
  expect(fundacion.progress).toBeCloseTo(1.5 / 4);
});

test("genres are counted across books", () => {
  expect(
    genres([...books, book("Otra", "X", { subjects: ["Novela", "Ensayo"] })]),
  ).toEqual([
    ["Ensayo", 1],
    ["Novela", 2],
  ]);
});
