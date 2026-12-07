import type { Book, Status } from "./api";

/** Lower case without accents, so "cortazar" finds "Cortázar". */
export const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

const byText = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

/** "¿Cómo pensar…?" files under C: opening marks do not count. */
const sortTitle = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, "");

export type Filter = {
  author?: string;
  series?: string;
  genre?: string;
  collection?: number;
  status?: Status;
  favorites?: boolean;
};

export type Order = "title" | "author" | "series" | "added" | "read" | "rating";

export const ORDERS: Record<Order, string> = {
  title: "Título",
  author: "Autor",
  series: "Saga",
  added: "Añadido recientemente",
  read: "Leído recientemente",
  rating: "Valoración",
};

/**
 * Books matching every word of the query in title, authors, series or genres, and every
 * filter set. `sortNames` maps an author to the name it sorts by.
 */
export function searchBooks(
  books: Book[],
  query: string,
  filter: Filter = {},
  order: Order = "title",
  sortNames: Map<string, string> = new Map(),
): Book[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const sortName = (book: Book) =>
    book.authors.map((a) => sortNames.get(a) ?? a).join(" ") || "￿";
  const compare: Record<Order, (a: Book, b: Book) => number> = {
    title: (a, b) => byText(sortTitle(a.title), sortTitle(b.title)),
    author: (a, b) =>
      byText(sortName(a), sortName(b)) ||
      byText(a.series ?? "", b.series ?? "") ||
      (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0) ||
      byText(a.title, b.title),
    // Books outside a series go after every series.
    series: (a, b) =>
      Number(!a.series) - Number(!b.series) ||
      byText(a.series ?? "", b.series ?? "") ||
      (a.seriesIndex ?? Infinity) - (b.seriesIndex ?? Infinity) ||
      byText(a.title, b.title),
    added: (a, b) => b.addedAt - a.addedAt || byText(a.title, b.title),
    read: (a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0) || byText(a.title, b.title),
    rating: (a, b) => b.rating - a.rating || byText(a.title, b.title),
  };
  return books
    .filter((book) => {
      const { author, series, genre, collection, status, favorites } = filter;
      if (author !== undefined && !book.authors.includes(author)) return false;
      if (series !== undefined && book.series !== series) return false;
      if (genre !== undefined && !book.subjects.includes(genre)) return false;
      if (collection !== undefined && !book.collections.includes(collection))
        return false;
      if (status !== undefined && book.status !== status) return false;
      if (favorites && !book.favorite) return false;
      const text = fold(
        [book.title, ...book.authors, book.series ?? "", ...book.subjects].join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .sort(compare[order]);
}

export type Series = {
  name: string;
  books: Book[];
  /** Whole volume numbers below the highest one that no book holds. */
  missing: number[];
  /** Share of the series read, from 0 to 1. */
  progress: number;
};

/** Books grouped by series, in reading order, with the gaps a reader would notice. */
export function groupSeries(books: Book[]): Series[] {
  const groups = new Map<string, Book[]>();
  for (const book of books) {
    if (book.series) groups.set(book.series, [...(groups.get(book.series) ?? []), book]);
  }
  return [...groups]
    .map(([name, members]) => {
      const sorted = [...members].sort(
        (a, b) =>
          (a.seriesIndex ?? Infinity) - (b.seriesIndex ?? Infinity) ||
          byText(a.title, b.title),
      );
      const held = new Set(
        sorted.map((b) => b.seriesIndex).filter((i): i is number => i !== null),
      );
      const last = Math.floor(Math.max(0, ...held));
      const missing = Array.from({ length: last }, (_, i) => i + 1).filter(
        (i) => !held.has(i),
      );
      const read = sorted.map((b) => (b.status === "read" ? 1 : (b.progress ?? 0)));
      return {
        name,
        books: sorted,
        missing,
        progress: read.reduce((sum, r) => sum + r, 0) / sorted.length,
      };
    })
    .sort((a, b) => byText(a.name, b.name));
}

/** Every genre or tag with how many books carry it. */
export function genres(books: Book[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const book of books) {
    for (const subject of book.subjects)
      counts.set(subject, (counts.get(subject) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => byText(a, b));
}

/** The volume that follows `book` in its series, if the library holds it. */
export function nextInSeries(books: Book[], book: Book): Book | null {
  if (!book.series || book.seriesIndex === null) return null;
  const after = books.filter(
    (b) =>
      b.available &&
      b.series === book.series &&
      b.seriesIndex !== null &&
      b.seriesIndex > book.seriesIndex!,
  );
  return after.sort((a, b) => a.seriesIndex! - b.seriesIndex!)[0] ?? null;
}
