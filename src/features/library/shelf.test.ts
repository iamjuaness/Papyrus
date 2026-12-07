import { describe, expect, it } from "vitest";
import type { Book } from "./api";
import {
  binding,
  fitTitle,
  luminance,
  nearest,
  pack,
  spine,
  windowRange,
  withMissing,
  type ShelfItem,
} from "./shelf";

const book = (id: number, extra: Partial<Book> = {}): Book => ({
  id,
  title: `Libro ${id}`,
  authors: [id % 2 ? "Ana Ruiz" : "Julio Cortázar"],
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
  addedAt: id,
  size: 300_000,
  format: "epub",
  rating: 0,
  ...extra,
});

/** Right end of an item; a leaning book reaches as far as its bottom corner. */
const right = (item: ShelfItem) =>
  item.x +
  item.width * (item.kind === "book" ? Math.cos((item.lean * Math.PI) / 180) : 1);

describe("shelf", () => {
  it("makes longer books thicker and keeps each size stable", () => {
    const thin = spine(book(1, { size: 50_000 }));
    const thick = spine(book(1, { size: 5_000_000 }));
    expect(thick.width).toBeGreaterThan(thin.width);
    expect(thick.width).toBeLessThanOrEqual(48);
    expect(spine(book(7))).toEqual(spine(book(7)));
  });

  it("fills shelves without overflowing and keeps the order", () => {
    const books = Array.from({ length: 200 }, (_, i) => book(i + 1));
    const shelves = pack(books, 600);
    expect(shelves.length).toBeGreaterThan(1);
    const order: number[] = [];
    for (const shelf of shelves) {
      for (const item of shelf) {
        if (item.kind !== "book" && item.kind !== "lying") continue;
        expect(right(item)).toBeLessThanOrEqual(600.01);
        expect(item.x).toBeGreaterThanOrEqual(0);
        order.push(item.book.id);
      }
    }
    expect(order.sort((a, b) => a - b)).toEqual(books.map((b) => b.id));
  });

  it("leans the last book on its neighbor, never into the air", () => {
    const shelves = pack([book(1), book(2), book(3)], 200);
    const row = shelves[0];
    const last = row[row.length - 1];
    const neighbor = row[row.length - 2];
    if (last.kind !== "book" || neighbor.kind !== "book") throw new Error("layout");
    expect(last.lean).toBeGreaterThan(0);
    // Its foot moved right of the neighbor, and the top corner reaches back to it.
    const a = (last.lean * Math.PI) / 180;
    expect(last.x).toBeGreaterThan(neighbor.x + neighbor.width);
    const top = Math.min(last.height, neighbor.height / Math.cos(a));
    expect(last.x - top * Math.sin(a)).toBeCloseTo(neighbor.x + neighbor.width, 0);
    expect(right(last)).toBeLessThanOrEqual(200.01);
  });

  it("lays the last books flat on a roomy last shelf", () => {
    const books = Array.from({ length: 8 }, (_, i) => book(i + 1));
    const items = pack(books, 900)[0];
    expect(pack(books, 900, undefined, false)[0].some((i) => i.kind === "lying")).toBe(
      false,
    );
    const lying = items.filter((i) => i.kind === "lying");
    expect(lying.length).toBeGreaterThan(0);
    // Stacked from the bottom, the longest underneath.
    expect(lying[0].kind === "lying" && lying[0].bottom).toBe(0);
    for (const item of lying) expect(right(item)).toBeLessThanOrEqual(900);
  });

  it("shows the volumes a series lacks", () => {
    const saga = (id: number, index: number) =>
      book(id, { series: "Dune", seriesIndex: index });
    const entries = withMissing([saga(1, 1), saga(2, 2), saga(3, 5), book(4)]);
    expect(entries.map((e) => ("kind" in e ? `falta ${e.index}` : e.id))).toEqual([
      1,
      2,
      "falta 3",
      "falta 4",
      3,
      4,
    ]);
  });
  it("puts a plate before each author and keeps it with the book", () => {
    const books = [book(1), book(3), book(2)];
    const items = pack(books, 2000, (b) => ("kind" in b ? null : b.authors[0])).flat();
    expect(
      items.map((i) => (i.kind === "plate" ? i.label : "book" in i ? i.book.id : 0)),
    ).toEqual(["Ana Ruiz", 1, 3, "Julio Cortázar", 2]);
  });

  it("renders only the rows on screen", () => {
    expect(windowRange(0, 500, 100, 1000, 2)).toEqual({ first: 0, last: 7 });
    expect(windowRange(10_000, 500, 100, 1000, 2)).toEqual({ first: 98, last: 107 });
    expect(windowRange(0, 500, 100, 3, 2)).toEqual({ first: 0, last: 3 });
  });

  it("finds the book above or below by position", () => {
    const [shelf] = pack([book(1), book(2), book(3)], 2000);
    const third = shelf.find((i) => "book" in i && i.book.id === 3)!;
    expect(nearest(shelf, third.x + third.width / 2)?.id).toBe(3);
  });

  it("keeps spine lettering readable on light and dark covers", () => {
    for (const cover of [[250, 250, 250], [10, 10, 10], [200, 40, 40], null] as const) {
      const look = binding(5, cover ? [...cover] : null);
      const base = look.color.match(/\d+/g)!.map(Number) as [number, number, number];
      const ink =
        look.ink === "#e9c96f" ? luminance([233, 201, 111]) : luminance([36, 24, 15]);
      const [hi, lo] = [Math.max(ink, luminance(base)), Math.min(ink, luminance(base))];
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(3);
    }
  });
});

it("a spine keeps the whole title, giving up the author first", () => {
  const long = "Harry Potter y las Reliquias de la Muerte";
  const thick = fitTitle(long, "Rowling", 190, 42, "leather");
  expect(thick.text).toBe(long);
  expect(thick.lines).toBeGreaterThan(1);
  const thin = fitTitle(long, "Rowling", 160, 30, "cloth");
  expect(thin.text).toBe(long);
  expect(thin.withAuthor).toBe(false);
  // Only a subtitle is ever left out.
  const book = "Memoriza como Sherlock Holmes: aprende y domina la técnica del palacio";
  expect(fitTitle(book, "Allen", 170, 28, "cloth").text).toBe(
    "Memoriza como Sherlock Holmes",
  );
});
