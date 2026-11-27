// The only module that talks to foliate-js, whose API is not stable.
import "../../../vendor/foliate-js/view.js";

export type TocItem = { label: string; href: string; subitems?: TocItem[] };

export type Location = {
  cfi: string;
  /** Fraction of the whole book already read, from 0 to 1. */
  fraction: number;
  tocItem?: { label?: string; href?: string };
};

type Renderer = HTMLElement & { setStyles?: (css: string) => void };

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

/** Book typography, using the app's paper and ink so the page matches the room. */
export function bookStyles(ink: string, paper: string) {
  return `
    html { color: ${ink}; background: ${paper}; }
    p, li, blockquote, dd {
      line-height: 1.5;
      text-align: justify;
      hyphens: auto;
      widows: 2;
      orphans: 2;
    }
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    a:link { color: inherit; }
  `;
}
