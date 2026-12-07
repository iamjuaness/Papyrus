// The only module that talks to foliate-js, whose API is not stable.
import "../../../vendor/foliate-js/view.js";
// @ts-expect-error foliate-js ships no types
import { FootnoteHandler as Footnotes } from "../../../vendor/foliate-js/footnotes.js";
// @ts-expect-error foliate-js ships no types
import { collapse, compare } from "../../../vendor/foliate-js/epubcfi.js";
// @ts-expect-error foliate-js ships no types
import { Overlayer } from "../../../vendor/foliate-js/overlayer.js";

export type TocItem = { label: string; href: string; subitems?: TocItem[] };

export type Location = {
  cfi: string;
  /** Fraction of the whole book already read, from 0 to 1. */
  fraction: number;
  tocItem?: { label?: string; href?: string };
  /** Reading left, in foliate's units of about one minute for an average reader. */
  time?: { section: number; total: number };
  /** The text on screen. */
  range?: Range;
};

/** Book CSS: defaults the book may override, then rules that win over the book. */
type Renderer = HTMLElement & {
  setStyles?: (css: [string, string]) => void;
  getContents(): { doc: Document; index: number }[];
  /** Only reflowable books have these two. */
  nextSection?(): Promise<unknown>;
  scrollToAnchor?(range: Range): Promise<unknown>;
};

export type Book = {
  dir?: string;
  metadata?: { language?: string | string[] };
  toc?: TocItem[];
  rendition?: { layout?: string; spread?: string };
};

export type Excerpt = { pre: string; match: string; post: string };
export type Match = { cfi: string; excerpt: Excerpt };
type SearchResult = "done" | { progress: number } | { label: string; subitems: Match[] };

export interface FoliateView extends HTMLElement {
  book: Book;
  renderer: Renderer;
  lastLocation: Location | null;
  history: { back(): void; canGoBack: boolean };
  open(file: File | Book): Promise<void>;
  init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
  goTo(target: string | number): Promise<unknown>;
  goToFraction(fraction: number): Promise<void>;
  getSectionFractions(): number[];
  getCFI(index: number, range?: Range): string;
  addAnnotation(annotation: { value: string; color?: string }): Promise<unknown>;
  deleteAnnotation(annotation: { value: string }): Promise<unknown>;
  search(options: { query: string }): AsyncGenerator<SearchResult>;
  clearSearch(): void;
  deselect(): void;
  next(): Promise<void>;
  prev(): Promise<void>;
  close(): void;
}

export const createView = () => document.createElement("foliate-view") as FoliateView;

/** The first point of a place or range. */
export const pageStart = (cfi: string) => (collapse as (cfi: string) => string)(cfi);

/** Whether the point `mark` falls on the page that spans `page`. */
export function onPage(mark: string, page: string) {
  const order = compare as (a: string, b: string) => number;
  const end = (collapse as (cfi: string, toEnd: boolean) => string)(page, true);
  const fromStart = order(mark, pageStart(page));
  return fromStart === 0 || (fromStart > 0 && order(mark, end) < 0);
}

/** Draws a highlight over the text; `draw` comes with the `draw-annotation` event. */
export const drawHighlight = (
  draw: (shape: unknown, options: { color: string }) => void,
  color: string,
) => draw((Overlayer as { highlight: unknown }).highlight, { color });

/**
 * Shows footnotes in a window of their own instead of jumping to them. `mount` receives
 * the small view that renders the note.
 */
export function footnotes(
  mount: (note: FoliateView) => void,
  fail: (error: unknown) => void,
) {
  const handler = new (
    Footnotes as new () => EventTarget & {
      handle(book: Book, event: Event): Promise<void> | undefined;
    }
  )();
  handler.addEventListener("before-render", (event) =>
    mount((event as CustomEvent<{ view: FoliateView }>).detail.view),
  );
  return (book: Book, event: Event) => handler.handle(book, event)?.catch(fail);
}

type PdfPage = { getTextContent(): Promise<{ items: { str?: string }[] }> };
type PdfDocument = { numPages: number; getPage(n: number): Promise<PdfPage> };
type Pdf = Book & {
  rendition: { layout: string; spread?: string };
  getCover(): Promise<Blob>;
  destroy(): Promise<void>;
};

/** Opens a PDF. PDF.js is large, so it loads on first use. */
export async function openPdf(file: File): Promise<Pdf> {
  // @ts-expect-error foliate-js ships no types
  const { makePDF } = await import("../../../vendor/foliate-js/pdf.js");
  return (makePDF as (file: File) => Promise<Pdf>)(file);
}

/** The text of each page of a PDF, for searching: foliate-js cannot search PDF files. */
export async function* pdfText(data: ArrayBuffer) {
  // @ts-expect-error foliate-js ships no types
  await import("../../../vendor/foliate-js/pdf.js");
  const { getDocument } = (
    globalThis as unknown as {
      pdfjsLib: {
        getDocument(source: object): {
          promise: Promise<PdfDocument>;
          destroy(): Promise<void>;
        };
      };
    }
  ).pdfjsLib;
  const task = getDocument({ data: data.slice(0), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    for (let page = 1; page <= pdf.numPages; page++) {
      const { items } = await (await pdf.getPage(page)).getTextContent();
      const text = items.map((item) => item.str ?? "").join(" ");
      yield { index: page - 1, pages: pdf.numPages, text };
    }
  } finally {
    await task.destroy();
  }
}
