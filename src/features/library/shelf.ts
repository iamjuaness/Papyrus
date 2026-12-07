import type { Book } from "./api";

/** Height of one shelf, board included, in pixels. */
export const SHELF_HEIGHT = 236;
/** Room left before a new group; its label sits on the board below. */
export const PLATE_WIDTH = 10;
const GAP = 1;
/** The last book of a shelf leans on its neighbor when this much room is left. */
const LEAN_GAP = 12;
const MAX_LEAN = 18;
/** Room kept between a pile of books lying flat and the books still standing. */
const PILE_GAP = 14;
const PILE_MAX = 3;
/** A pile needs a row of books beside it; a lone book lying flat looks lost. */
const PILE_MIN = 6;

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
  [214, 200, 172],
  [180, 52, 40],
];

const linear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance, as WCAG defines it. */
export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** Leather with a dark title label, cloth with a paper label, or a printed paperback. */
export type Finish = "leather" | "cloth" | "paperback";

/**
 * Binding of a book: the cover color, darkened like leather unless it is a paperback, with
 * lettering that keeps a 3:1 contrast on it.
 */
export function binding(id: number, cover: Rgb | null) {
  const pick = noise(id, 3);
  const finish: Finish = pick < 0.3 ? "cloth" : pick < 0.62 ? "paperback" : "leather";
  const raw = cover ?? LEATHERS[Math.floor(noise(id, 2) * LEATHERS.length)];
  const base =
    finish === "paperback" ? raw : (raw.map((c) => Math.round(c * 0.62)) as Rgb);
  return {
    color: `rgb(${base.join(" ")})`,
    // Gold lettering below this luminance, dark ink above it.
    ink: luminance(base) > 0.15 ? "#24180f" : "#e9c96f",
    finish,
  };
}

/** Spine size in pixels. */
export function spine(book: Pick<Book, "id" | "size">) {
  // shortcut: file size stands for length, so books full of images look thicker;
  // use the text length once the scan stores it.
  const kb = Math.max(book.size / 1024, 60);
  return {
    width: Math.round(Math.min(48, 19 + 6.5 * Math.log2(kb / 60))),
    height: Math.round(152 + noise(book.id, 1) * 50),
  };
}

/** Width of an average letter and height of a line, in ems of the spine lettering. */
const GLYPH = 0.56;
const LINE = 1.1;

/** Lines `title` takes when words wrap every `chars` letters; Infinity if a word is longer. */
function wrapped(title: string, chars: number): number {
  let lines = 1;
  let used = 0;
  for (const word of title.split(/\s+/)) {
    if (word.length > chars) return Infinity;
    if (used > 0 && used + 1 + word.length > chars) {
      lines++;
      used = word.length;
    } else used += (used > 0 ? 1 : 0) + word.length;
  }
  return lines;
}

/**
 * Lettering of a spine: the largest size at which the whole title fits, on up to three
 * lines. The author gives up their place before the title is cut, and a long subtitle is
 * left for the cover.
 */
export function fitTitle(
  title: string,
  author: string,
  /** Length of the spine, and its thickness, in pixels. */
  length: number,
  thickness: number,
  finish: Finish,
) {
  const room = length - 40 - (finish === "paperback" ? 4 : 14);
  const authorRoom = Math.min(0.34 * length, author.length * 6.8) + 8;
  const short = title.split(/\s*[:(]/)[0] || title;
  const attempt = (text: string, withAuthor: boolean, smallest: number) => {
    const space = room - (withAuthor ? authorRoom : 0);
    for (let size = 15; size >= smallest; size -= 0.5) {
      const most = Math.min(3, Math.max(1, Math.floor((thickness - 5) / (size * LINE))));
      const lines = wrapped(text, Math.floor(space / (size * GLYPH)));
      if (lines <= most && size <= thickness * 0.7)
        return { text, size, lines, withAuthor };
    }
    return null;
  };
  const named = thickness >= 26 && author !== "";
  return (
    (named ? attempt(title, true, 10) : null) ??
    attempt(title, false, 9) ??
    (named ? attempt(short, true, 10) : null) ??
    attempt(short, false, 8.5) ?? {
      text: short,
      size: 9,
      lines: Math.min(3, Math.max(1, Math.floor((thickness - 5) / (9 * LINE)))),
      withAuthor: false,
    }
  );
}

/** A volume of a series that the library does not hold. */
export type Missing = { kind: "missing"; series: string; index: number };
export type Entry = Book | Missing;

const isMissing = (entry: Entry): entry is Missing => "kind" in entry;

export type ShelfItem =
  | {
      kind: "book";
      book: Book;
      x: number;
      width: number;
      height: number;
      /** Degrees the book leans to the left, resting on its neighbor; 0 when it stands. */
      lean: number;
    }
  | {
      /** Lying flat on a pile; `width` is the book's height and `bottom` its place in the pile. */
      kind: "lying";
      book: Book;
      x: number;
      width: number;
      height: number;
      bottom: number;
    }
  | {
      kind: "missing";
      series: string;
      index: number;
      x: number;
      width: number;
      height: number;
    }
  | { kind: "plate"; label: string; x: number; width: number };

const MISSING_SIZE = { width: 24, height: 170 };

/** Height of an item where a leaning book could rest on it. */
const heightOf = (item: ShelfItem) =>
  item.kind === "plate" || item.kind === "lying" ? Infinity : item.height;

/**
 * Tilts the last standing book until it rests on its left neighbor (or the wall) with its
 * foot inside `limit`. It pivots on its bottom left corner, as a real book does.
 */
function lean(row: ShelfItem[], limit: number) {
  let index = row.length - 1;
  while (index >= 0 && row[index].kind !== "book") index--;
  const book = row[index];
  if (book?.kind !== "book" || row.slice(index + 1).some((i) => i.kind !== "lying"))
    return;
  if (limit - (book.x + book.width) < LEAN_GAP) return;
  // A label on the board holds nothing up; the book rests on the one before it.
  let before = index - 1;
  while (before >= 0 && row[before].kind === "plate") before--;
  const neighbor = row[before];
  // Without a neighbor the book rests on the side of the case.
  const support = neighbor && neighbor.kind !== "lying" ? neighbor.x + neighbor.width : 0;
  const tall = neighbor && neighbor.kind !== "lying" ? heightOf(neighbor) : Infinity;
  const { width: w, height: h } = book;
  const foot = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    // The top corner touches a taller neighbor; otherwise the side touches its top edge.
    const x = support + (tall >= h * Math.cos(a) ? h * Math.sin(a) : tall * Math.tan(a));
    return { x, right: x + w * Math.cos(a) };
  };
  let [low, high] = [0, MAX_LEAN];
  if (foot(high).right > limit) {
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      if (foot(mid).right > limit) high = mid;
      else low = mid;
    }
    high = low;
  }
  if (high < 2) return;
  book.lean = high;
  book.x = foot(high).x;
}

/** On the last shelf, the last few books lie flat in a pile when there is room for it. */
function pile(row: ShelfItem[], width: number): number {
  const standing = row.filter((i) => i.kind === "book");
  if (standing.length < PILE_MIN) return width;
  for (let take = Math.min(PILE_MAX, standing.length - 1); take > 0; take--) {
    const moved = row.slice(-take);
    if (moved.some((i) => i.kind !== "book")) continue;
    const start = moved[0].x;
    const longest = Math.max(...moved.map((i) => (i.kind === "book" ? i.height : 0)));
    if (start + PILE_GAP + longest > width) continue;
    row.splice(-take);
    // Beside the standing books: on a nearly empty shelf the far end looks lost.
    const right = Math.min(width, start + PILE_GAP + longest + 40);
    // The longest book at the bottom, each one a little out of line.
    const sorted = [...moved].sort((a, b) =>
      a.kind === "book" && b.kind === "book" ? b.height - a.height : 0,
    );
    let bottom = 0;
    for (const item of sorted) {
      if (item.kind !== "book") continue;
      const shift = Math.round(noise(item.book.id, 5) * 10);
      row.push({
        kind: "lying",
        book: item.book,
        x: right - item.height - shift,
        width: item.height,
        height: item.width,
        bottom,
      });
      bottom += item.width;
    }
    return right - longest - 10;
  }
  return width;
}

/**
 * Lays books on shelves of `width` pixels in the given order. `plateOf` names the group an
 * entry belongs to; a plate goes before the first entry of each group.
 */
export function pack(
  entries: Entry[],
  width: number,
  plateOf?: (entry: Entry) => string | null,
  /** Whether the last books may lie flat, which breaks the reading order. */
  piled = true,
): ShelfItem[][] {
  const shelves: ShelfItem[][] = [];
  let row: ShelfItem[] = [];
  let x = 0;
  let group: string | null = null;

  const close = (last: boolean) => {
    lean(row, last && piled ? pile(row, width) : width);
    shelves.push(row);
    row = [];
    x = 0;
  };

  for (const entry of entries) {
    const size = isMissing(entry) ? MISSING_SIZE : spine(entry);
    const name = plateOf?.(entry) ?? null;
    const plate = name !== null && name !== group;
    group = name ?? group;
    const needed = (plate ? PLATE_WIDTH + GAP : 0) + size.width;
    if (row.length > 0 && x + needed > width) close(false);
    if (plate && name !== null) {
      row.push({ kind: "plate", label: name, x, width: PLATE_WIDTH });
      x += PLATE_WIDTH + GAP;
    }
    row.push(
      isMissing(entry)
        ? { ...entry, x, ...size }
        : { kind: "book", book: entry, x, ...size, lean: 0 },
    );
    x += size.width + GAP;
  }
  if (row.length > 0) close(true);
  return shelves;
}

/**
 * Books in reading order with the volumes a series lacks between them. `books` must already
 * be sorted by series and volume.
 */
export function withMissing(books: Book[]): Entry[] {
  const out: Entry[] = [];
  let run: Book[] = [];
  const flush = () => {
    const series = run[0]?.series;
    if (series) {
      const held = new Set(run.map((b) => b.seriesIndex));
      const last = Math.floor(Math.max(0, ...run.map((b) => b.seriesIndex ?? 0)));
      const gaps: Missing[] = [];
      for (let index = 1; index < last; index++)
        if (!held.has(index)) gaps.push({ kind: "missing", series, index });
      const merged: Entry[] = [...run, ...gaps].sort(
        (a, b) =>
          ((isMissing(a) ? a.index : a.seriesIndex) ?? Infinity) -
          ((isMissing(b) ? b.index : b.seriesIndex) ?? Infinity),
      );
      out.push(...merged);
    } else out.push(...run);
    run = [];
  };
  for (const book of books) {
    if (run.length > 0 && run[0].series !== book.series) flush();
    run.push(book);
  }
  flush();
  return out;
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
    if (item.kind !== "book" && item.kind !== "lying") continue;
    const d = Math.abs(item.x + item.width / 2 - x);
    if (d < distance) [best, distance] = [item.book, d];
  }
  return best;
}
