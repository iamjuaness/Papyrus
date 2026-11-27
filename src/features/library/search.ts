import type { Book } from "./api";

/** Lower case without accents, so "cortazar" finds "Cortázar". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

/** Books matching every word of the query in title, authors or series, sorted by title. */
export function searchBooks(books: Book[], query: string): Book[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return books
    .filter((book) => {
      const text = fold([book.title, ...book.authors, book.series ?? ""].join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.title.localeCompare(b.title, "es", { numeric: true }));
}
