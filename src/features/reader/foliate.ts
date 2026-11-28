// The only module that talks to foliate-js, whose API is not stable.
import "../../../vendor/foliate-js/view.js";

export type TocItem = { label: string; href: string; subitems?: TocItem[] };

export type Location = {
  cfi: string;
  /** Fraction of the whole book already read, from 0 to 1. */
  fraction: number;
  tocItem?: { label?: string; href?: string };
  /** Reading left, in foliate's units of about one minute for an average reader. */
  time?: { section: number; total: number };
};

/** Book CSS: defaults the book may override, then rules that win over the book. */
type Renderer = HTMLElement & { setStyles?: (css: [string, string]) => void };

export interface FoliateView extends HTMLElement {
  book: { dir?: string; toc?: TocItem[] };
  renderer: Renderer;
  open(file: File): Promise<void>;
  init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
  goTo(target: string): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  close(): void;
}

export const createView = () => document.createElement("foliate-view") as FoliateView;
