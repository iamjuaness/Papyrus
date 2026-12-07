import { fold } from "../library/search";
import type { Excerpt } from "./foliate";

const CONTEXT = 50;

/** Every place `query` appears in `text`, ignoring case and accents. */
export function findAll(text: string, query: string, limit = 100): Excerpt[] {
  // Folded letter by letter, so positions stay the same as in the original.
  const plain = (s: string) => Array.from(s, (c) => fold(c)[0] ?? c).join("");
  const letters = Array.from(text.normalize("NFC"));
  const haystack = plain(letters.join(""));
  const needle = plain(query.normalize("NFC"));
  const found: Excerpt[] = [];
  const cut = (from: number, to: number) => letters.slice(from, to).join("");
  let at = needle ? haystack.indexOf(needle) : -1;
  while (at >= 0 && found.length < limit) {
    const end = at + needle.length;
    found.push({
      pre: cut(Math.max(0, at - CONTEXT), at),
      match: cut(at, end),
      post: cut(end, end + CONTEXT),
    });
    at = haystack.indexOf(needle, end);
  }
  return found;
}
