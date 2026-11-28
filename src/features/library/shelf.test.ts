import { describe, expect, it } from "vitest";
import type { Book } from "./api";
import { binding, luminance, nearest, pack, spine, windowRange } from "./shelf";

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
  ...extra,
});

describe("shelf", () => {
  it("makes longer books thicker and keeps each size stable", () => {
    const thin = spine(book(1, { size: 50_000 }));
    const thick = spine(book(1, { size: 5_000_000 }));
    expect(thick.width).toBeGreaterThan(thin.width);
    expect(thick.width).toBeLessThanOrEqual(46);
    expect(spine(book(7))).toEqual(spine(book(7)));
  });

  it("fills shelves without overflowing and keeps the order", () => {
    const books = Array.from({ length: 200 }, (_, i) => book(i + 1));
    const shelves = pack(books, 600);
    expect(shelves.length).toBeGreaterThan(1);
    const order: number[] = [];
    for (const shelf of shelves) {
      for (const item of shelf) {
        if (item.kind !== "book") continue;
        expect(item.x + item.width).toBeLessThanOrEqual(600);
        order.push(item.book.id);
      }
    }
    expect(order).toEqual(books.map((b) => b.id));
  });

  it("leans the last book of a shelf with room to spare", () => {
    const shelves = pack([book(1), book(2), book(3)], 200);
    const [last] = shelves[0].slice(-1);
    expect(last.kind === "book" && last.lean).toBeGreaterThan(0);
  });

  it("puts a plate before each author and keeps it with the book", () => {
    const books = [book(1), book(3), book(2)];
    const items = pack(books, 2000, (b) => b.authors[0]).flat();
    expect(items.map((i) => (i.kind === "plate" ? i.label : i.book.id))).toEqual([
      "Ana Ruiz",
      1,
      3,
      "Julio Cortázar",
      2,
    ]);
  });

  it("renders only the rows on screen", () => {
    expect(windowRange(0, 500, 100, 1000, 2)).toEqual({ first: 0, last: 7 });
    expect(windowRange(10_000, 500, 100, 1000, 2)).toEqual({ first: 98, last: 107 });
    expect(windowRange(0, 500, 100, 3, 2)).toEqual({ first: 0, last: 3 });
  });

  it("finds the book above or below by position", () => {
    const [shelf] = pack([book(1), book(2), book(3)], 2000);
    const third = shelf[2];
    expect(nearest(shelf, third.x + 1)?.id).toBe(3);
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
