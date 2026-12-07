/** Turns the text of a book page into sentences to read aloud. */

/** Longer utterances are cut, so pausing and resuming never repeats a whole paragraph. */
const MAX_LENGTH = 280;
/** A period after these does not end a sentence. */
const ABBREVIATION =
  /(?:^|[\s(«¿¡—"“])(?:Sr|Sra|Srta|Dr|Dra|Lic|Ing|Prof|D|Mr|Mrs|Ms|St)\.\s*$/;

export type Span = { start: number; end: number };

/** Where each sentence of `text` begins and ends, without the surrounding spaces. */
export function splitSentences(text: string, lang: string): Span[] {
  let segmenter: Intl.Segmenter;
  try {
    segmenter = new Intl.Segmenter(lang || undefined, { granularity: "sentence" });
  } catch {
    // Books may declare a language that is not a valid tag.
    segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  }
  const spans: Span[] = [];
  const add = (start: number, end: number) => {
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    // Separators such as "* * *" have nothing to say.
    if (/[\p{L}\p{N}]/u.test(text.slice(start, end))) spans.push({ start, end });
  };
  let from = 0;
  for (const { index, segment } of segmenter.segment(text)) {
    const end = index + segment.length;
    if (end < text.length && ABBREVIATION.test(text.slice(from, end))) continue;
    while (end - from > MAX_LENGTH) {
      const head = text.slice(from, from + MAX_LENGTH);
      const pause = Math.max(...[",", ";", ":", "—"].map((c) => head.lastIndexOf(c)));
      const cut = pause > 60 ? pause + 1 : head.lastIndexOf(" ") + 1 || MAX_LENGTH;
      add(from, from + cut);
      from += cut;
    }
    add(from, end);
    from = end;
  }
  return spans;
}

export type Sentence = { text: string; range: Range };

const BLOCKS =
  "address, article, aside, blockquote, body, caption, dd, div, dl, dt, figcaption, figure, footer, h1, h2, h3, h4, h5, h6, header, li, main, nav, ol, p, pre, section, table, td, th, tr, ul";
/** Not read: code, ruby glosses and the little numbers that point to footnotes. */
const SKIPPED =
  'script, style, rt, rp, [hidden], [aria-hidden="true"], [role="doc-noteref"], [role="doc-pagebreak"], [epub\\:type~="noteref"], [epub\\:type~="pagebreak"], sup a, a sup';

/** The sentences of a book page, each with the range it covers. */
export function readSentences(doc: Document, lang: string): Sentence[] {
  // A PDF page is a layer of positioned lines; zooming appends a second copy after the
  // first end marker.
  const layer = doc.querySelector(".textLayer");
  const root = layer ?? doc.body;
  if (!root) return [];
  const end = layer?.querySelector(".endOfContent");
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const sentences: Sentence[] = [];
  let parts: { node: Node; at: number }[] = [];
  let text = "";
  let block: Element | null = null;

  const point = (offset: number) => {
    let i = parts.length - 1;
    while (i > 0 && parts[i].at > offset) i--;
    return { node: parts[i].node, offset: offset - parts[i].at };
  };
  const flush = () => {
    // Line breaks in the source are plain spaces.
    for (const span of splitSentences(text.replace(/\s/g, " "), lang)) {
      const first = point(span.start);
      const last = point(span.end - 1);
      const range = doc.createRange();
      range.setStart(first.node, first.offset);
      range.setEnd(last.node, last.offset + 1);
      const said = text.slice(span.start, span.end).replace(/­/g, "");
      sentences.push({ text: said.replace(/\s+/g, " "), range });
    }
    parts = [];
    text = "";
  };

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (end && end.compareDocumentPosition(node) & 4 /* following */) break;
    const parent = node.parentElement;
    if (!parent || !node.nodeValue || parent.closest(SKIPPED)) continue;
    const owner = layer ?? parent.closest(BLOCKS);
    if (owner !== block) flush();
    block = owner;
    const broken =
      node.previousSibling?.nodeName.toLowerCase() === "br" ||
      (layer && text && !/[\s-]$/.test(text));
    if (broken) text += " ";
    parts.push({ node, at: text.length });
    text += node.nodeValue;
  }
  flush();
  return sentences;
}

/** Installed voices only: online ones would send the text of the book away. */
export const localVoices = () =>
  speechSynthesis.getVoices().filter((voice) => voice.localService);

export const prefix = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];

/** The natural voice that Papyrus runs itself; it speaks Spanish. */
export const NATURAL = "piper";

/** The voice for a language: the one picked before, else the closest installed. */
export function pickVoice<V extends { name: string; lang: string; default?: boolean }>(
  voices: V[],
  lang: string,
  picked: string | undefined,
): V | undefined {
  const same = voices.filter((v) => prefix(v.lang) === prefix(lang));
  return (
    voices.find((v) => v.name === picked) ??
    same.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
    same.find((v) => v.default) ??
    same[0] ??
    voices.find((v) => v.default) ??
    voices[0]
  );
}
