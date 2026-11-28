import type { Book } from "./api";

/** Height of one shelf, board included, in pixels. */
export const SHELF_HEIGHT = 236;
export const PLATE_WIDTH = 30;
const GAP = 2;
/** The last book of a shelf leans into a gap at least this wide. */
const LEAN_GAP = 18;

/** Stable value from 0 to 1 for a book, so sizes and colors never change between renders. */
export function noise(id: number, salt = 0): number {
  let x = Math.imul(id ^ (salt * 0x9e3779b9), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export type Rgb = [number, number, number];

/** Classic leathers for books whose cover color is unknown. */
const LEATHERS: Rgb[] = [
  [112, 34, 28],
  [36, 68, 50],
  [30, 44, 76],
  [94, 58, 32],
  [42, 36, 34],
  [124, 80, 40],
  [72, 30, 52],
  [140, 54, 30],
];

const linear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance, as WCAG defines it. */
export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/**
 * Binding of a book: the cover color darkened like leather, or a classic leather, with
 * lettering that keeps a 3:1 contrast on it.
 */
export function binding(id: number, cover: Rgb | null) {
  const base = cover
    ? (cover.map((c) => Math.round(c * 0.62)) as Rgb)
    : LEATHERS[Math.floor(noise(id, 2) * LEATHERS.length)];
  return {
    color: `rgb(${base.join(" ")})`,
    // Gold lettering below this luminance, dark ink above it.
    ink: luminance(base) > 0.15 ? "#24180f" : "#e9c96f",
    cloth: noise(id, 3) < 0.35,
  };
}

/** Spine size in pixels. */
export function spine(book: Pick<Book, "id" | "size">) {
  // shortcut: file size stands for length, so books full of images look thicker;
  // use the text length once the scan stores it.
  const kb = Math.max(book.size / 1024, 60);
  return {
    width: Math.round(Math.min(46, 15 + 7 * Math.log2(kb / 60))),
    height: Math.round(156 + noise(book.id, 1) * 44),
  };
}

export type ShelfItem =
  | {
      kind: "book";
      book: Book;
      x: number;
      width: number;
      height: number;
      /** Degrees the book leans to the right, 0 when it stands. */
      lean: number;
    }
  | { kind: "plate"; label: string; x: number; width: number };

/**
 * Lays books on shelves of `width` pixels in the given order. `plateOf` names the group a
 * book belongs to; a plate goes before the first book of each group.
 */
export function pack(
  books: Book[],
  width: number,
  plateOf?: (book: Book) => string | null,
): ShelfItem[][] {
  const shelves: ShelfItem[][] = [];
  let row: ShelfItem[] = [];
  let x = 0;
  let group: string | null = null;

  const close = () => {
    const last = row[row.length - 1];
    const gap = width - x;
    if (last?.kind === "book" && gap >= LEAN_GAP) {
      // Rests on its bottom right edge; the top swings into the gap.
      const reach = Math.min(1, (gap - 4) / last.height);
      last.lean = Math.min(14, (Math.asin(reach) * 180) / Math.PI);
    }
    shelves.push(row);
    row = [];
    x = 0;
  };

  for (const book of books) {
    const size = spine(book);
    const name = plateOf?.(book) ?? null;
    const plate = name !== null && name !== group;
    group = name ?? group;
    const needed = (plate ? PLATE_WIDTH + GAP : 0) + size.width;
    if (row.length > 0 && x + needed > width) close();
    if (plate && name !== null) {
      row.push({ kind: "plate", label: name, x, width: PLATE_WIDTH });
      x += PLATE_WIDTH + GAP;
    }
    row.push({ kind: "book", book, x, ...size, lean: 0 });
    x += size.width + GAP;
  }
  if (row.length > 0) close();
  return shelves;
}

/** Rows to render for a scroll position, with a few spare rows on each side. */
export function windowRange(
  scrollTop: number,
  viewHeight: number,
  rowHeight: number,
  rows: number,
  spare = 2,
) {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - spare);
  const last = Math.min(rows, Math.ceil((scrollTop + viewHeight) / rowHeight) + spare);
  return { first, last: Math.max(first, last) };
}

/** The book on `shelf` closest to horizontal position `x`. */
export function nearest(shelf: ShelfItem[], x: number): Book | null {
  let best: Book | null = null;
  let distance = Infinity;
  for (const item of shelf) {
    if (item.kind !== "book") continue;
    const d = Math.abs(item.x + item.width / 2 - x);
    if (d < distance) [best, distance] = [item.book, d];
  }
  return best;
}
