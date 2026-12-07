import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import type { Theme } from "../../themes/theme";
import {
  exportNotes,
  getProgress,
  openBook,
  saveProgress,
  setRating,
  type Annotation,
  type Book,
} from "../library/api";
import { Stars } from "../library/Stars";
import {
  createView,
  drawHighlight,
  footnotes,
  onPage,
  openPdf,
  pageStart,
  type FoliateView,
  type Location,
  type TocItem,
} from "./foliate";
import { useReadingTime } from "./habit";
import { HighlightMenu, NotesPanel } from "./Notes";
import { formatMinutes, learn, loadPace, minutesPerUnit, savePace } from "./pace";
import { fade, Leaf } from "./pageTurn";
import {
  bookStyles,
  colors,
  isDarkPaper,
  layout,
  loadPrefs,
  savePrefs,
  SPEEDS,
  zoomStep,
  type Prefs,
} from "./prefs";
import { ReaderSettings } from "./ReaderSettings";
import styles from "./ReaderScreen.module.css";
import { SearchPanel } from "./SearchPanel";
import { playPage, startAmbient } from "./sound";
import { useAnnotations } from "./useAnnotations";
import { useVoice, voicePlace } from "./useVoice";
import { VoiceBar } from "./VoiceBar";

/** How long the position must stay still before it is written to disk. */
const SAVE_DELAY_MS = 800;
/** Wheel travel that turns a page, and the shortest time between two turns. */
const WHEEL_STEP = 50;
const WHEEL_PAUSE_MS = 250;

type Panel = "toc" | "settings" | "notes" | "search" | null;

/** The menu floating over selected or highlighted text. */
type Menu = { at: { x: number; y: number }; annotation: Annotation; range: Range };

/** foliate-js tells formats apart by name; text and Markdown arrive converted to FB2. */
const fileName = (format: string) =>
  format === "txt" || format === "md" ? "libro.fb2" : `libro.${format}`;

/** Page edges on each side of the open book: read pages on the left, the rest on the right. */
function stacks(fraction: number) {
  const edge = (side: -1 | 1, share: number) => {
    const count = Math.round(2 + share * 7);
    return Array.from({ length: count }, (_, i) => {
      const k = i + 1;
      const color = k % 2 ? "#e9e1cf" : "#c7bca4";
      return `${side * k * 1.3}px ${k * 0.6}px 0 ${color}`;
    }).concat(`${side * (count * 1.3 + 4)}px ${count * 0.6 + 2}px 0 #1d4842`);
  };
  return [
    ...edge(-1, fraction),
    ...edge(1, 1 - fraction),
    "0 16px 32px rgb(0 0 0 / 35%)",
  ].join(",");
}

async function fullscreen(on: boolean) {
  try {
    await getCurrentWindow().setFullscreen(on);
  } catch {
    // Outside the app window (tests, a plain browser) there is nothing to resize.
  }
}

function applyPrefs(view: FoliateView, prefs: Prefs, theme: Theme) {
  const { renderer } = view;
  renderer.setStyles?.(bookStyles(prefs, theme));
  renderer.setAttribute("flow", prefs.flow);
  renderer.toggleAttribute("animated", prefs.animation === "slide");
  for (const [name, value] of Object.entries(layout(prefs)))
    renderer.setAttribute(name, value);
}

/** Where a point inside a book page falls in the window. */
function onScreen(doc: Document, x: number, y: number) {
  const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined;
  if (!frame) return { x, y };
  const box = frame.getBoundingClientRect();
  const scale = frame.offsetWidth ? box.width / frame.offsetWidth : 1;
  return { x: box.left + x * scale, y: box.top + y * scale };
}

/** Keys typed into a field, or Space on a button, are not for turning pages. */
function typing(event: KeyboardEvent) {
  const target = event.target as Element | null;
  if (!target?.closest) return false;
  if (target.closest("input, textarea, select")) return true;
  return (event.key === " " || event.key === "Enter") && !!target.closest("button");
}

type Props = {
  book: Book;
  theme: Theme;
  /** The following volume of the series, offered when this one ends. */
  next: Book | null;
  onOpen: (book: Book) => void;
  onClose: () => void;
  /** The last position is written: the library can be read again. */
  onSaved: () => void;
};

export function ReaderScreen({ book, theme, next, onOpen, onClose, onSaved }: Props) {
  const page = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const noteBox = useRef<HTMLDivElement>(null);
  const view = useRef<FoliateView | null>(null);
  const leaf = useRef<Leaf | null>(null);
  const busy = useRef<Promise<void> | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [ticks, setTicks] = useState<number[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [pace, setPace] = useState(loadPace);
  const [immersive, setImmersive] = useState(false);
  const [spine, setSpine] = useState<number | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [footnote, setFootnote] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  /** Whether there is a place to return to after a jump. */
  const [canReturn, setCanReturn] = useState(false);
  /** Position of the slider while it is being dragged. */
  const [sliding, setSliding] = useState<number | null>(null);
  const [ruler, setRuler] = useState<number | null>(null);
  const [finished, setFinished] = useState<"no" | "ask" | "done">(
    book.status === "read" ? "done" : "no",
  );
  const [stars, setStars] = useState(book.rating);
  // Scanned pages and comics are images: text settings do not apply to them.
  const fixed = book.format === "pdf" || book.format === "cbz";

  const current = useRef({ prefs, theme, panel, immersive, menu, footnote, picture });
  useEffect(() => {
    current.current = { prefs, theme, panel, immersive, menu, footnote, picture };
  }, [prefs, theme, panel, immersive, menu, footnote, picture]);

  const report = useCallback((reason: unknown) => setNotice(String(reason)), []);
  const {
    list,
    ref: annotations,
    draw,
    save,
    remove,
  } = useAnnotations(book.id, view, report);
  /** The eyes need no rest while the book is being heard. */
  const listening = useRef(false);
  const rest = useCallback(() => {
    if (current.current.prefs.breaks && !listening.current)
      setNotice("Descansa la vista: mira algo lejano durante 20 segundos.");
  }, []);
  const touch = useReadingTime(book.id, rest);
  const voice = useVoice({
    book: book.id,
    fixed,
    view,
    rate: prefs.voiceRate,
    onSentence: touch,
    onProblem: setNotice,
  });
  const { moved, show, session, stop: stopVoice, toggle: toggleVoice } = voice;
  useEffect(() => {
    listening.current = voice.state === "playing";
  }, [voice.state]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** Runs page turns one after another, never two at once. */
  const queue = useCallback((task: () => Promise<void>) => {
    const run: Promise<void> = (busy.current ?? Promise.resolve())
      .then(task)
      .catch(() => {})
      .finally(() => {
        if (busy.current === run) busy.current = null;
      });
    busy.current = run;
    return run;
  }, []);

  const turn = useCallback(
    (forward: boolean) => {
      const reader = view.current;
      if (!reader) return;
      touch();
      setMenu(null);
      moved();
      const move = () => (forward ? reader.next() : reader.prev());
      // A press during an animation finishes it and turns again at once.
      if (busy.current) {
        leaf.current?.hurry();
        return queue(move);
      }
      const { flow, animation, speed, pageSound, volume } = current.current.prefs;
      const factor = SPEEDS[speed].factor;
      if (pageSound && flow === "paginated") playPage(volume);
      return queue(() => {
        if (flow === "scrolled") return move();
        if (animation === "fade") return fade(reader, move, factor);
        if (animation === "leaf" && leaf.current) {
          leaf.current.speed = factor;
          return leaf.current.turn(forward, move);
        }
        return move();
      });
    },
    [moved, queue, touch],
  );

  const grab = (event: PointerEvent<HTMLDivElement>, forward: boolean) => {
    const reader = view.current;
    const sheetTurner = leaf.current;
    const { animation, speed, pageSound, volume } = current.current.prefs;
    if (!reader || !sheetTurner || animation !== "leaf" || event.button !== 0) return;
    event.preventDefault();
    touch();
    setMenu(null);
    moved();
    if (busy.current) return sheetTurner.hurry();
    sheetTurner.speed = SPEEDS[speed].factor;
    const target = event.currentTarget;
    const start = event.nativeEvent;
    if (pageSound) playPage(volume);
    void queue(() =>
      sheetTurner.drag(target, start, forward, (next) =>
        next ? reader.next() : reader.prev(),
      ),
    );
  };

  /** Goes somewhere far, remembering the way back. */
  const jump = useCallback(
    (target: string | number | { fraction: number }) => {
      const reader = view.current;
      if (!reader) return;
      setMenu(null);
      setCanReturn(true);
      moved();
      void (typeof target === "object"
        ? reader.goToFraction(target.fraction)
        : reader.goTo(target));
    },
    [moved],
  );

  const bookmarkHere = location
    ? list.find((a) => a.kind === "bookmark" && onPage(a.cfi, location.cfi))
    : undefined;
  const bookmark = useRef(() => {});
  useEffect(() => {
    bookmark.current = () => {
      if (!location) return;
      if (bookmarkHere) return void remove(bookmarkHere);
      void save({
        id: 0,
        bookId: book.id,
        kind: "bookmark",
        cfi: pageStart(location.cfi),
        color: "",
        quote: location.range?.toString().trim().slice(0, 120) ?? "",
        note: "",
        chapter: location.tocItem?.label?.trim() ?? "",
        fraction: location.fraction,
      });
    };
  });

  const wheelAt = useRef({ travel: 0, turned: 0 });
  const onWheel = useCallback(
    (event: WheelEvent) => {
      touch();
      const { flow, zoom, size } = current.current.prefs;
      const state = wheelAt.current;
      // Times of events inside a book page start with that page: use one clock.
      const now = performance.now();
      if (event.ctrlKey) {
        // Ctrl and wheel magnify, as everywhere else.
        event.preventDefault();
        if (now - state.turned < 80) return;
        state.turned = now;
        const direction = event.deltaY < 0 ? 1 : -1;
        setPrefs((p) =>
          fixed
            ? { ...p, zoom: zoomStep(zoom, direction) }
            : { ...p, size: Math.min(200, Math.max(70, size + 5 * direction)) },
        );
        return;
      }
      // A magnified page, or a scrolled book, scrolls on its own.
      if (fixed ? zoom > 1 : flow === "scrolled") return;
      event.preventDefault();
      if (now - state.turned < WHEEL_PAUSE_MS) return;
      const delta =
        Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      state.travel += event.deltaMode === 1 ? delta * 40 : delta;
      if (Math.abs(state.travel) < WHEEL_STEP) return;
      const forward = state.travel > 0;
      state.travel = 0;
      state.turned = now;
      void turn(forward);
    },
    [fixed, touch, turn],
  );

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      touch();
      const rtl = view.current?.book.dir === "rtl";
      const key = event.key;
      const now = current.current;
      if (key === "Escape") {
        if (now.picture) setPicture(null);
        else if (now.footnote) setFootnote(false);
        else if (now.menu) setMenu(null);
        else if (now.panel) setPanel(null);
        else if (session.current.state !== "off") stopVoice();
        else if (now.immersive) setImmersive(false);
        else onClose();
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        const letter = key.toLowerCase();
        if (letter === "f") setPanel("search");
        else if (letter === "d") bookmark.current();
        else if (["+", "=", "-", "0"].includes(key)) {
          const direction = key === "-" ? -1 : 1;
          setPrefs((p) => {
            if (fixed)
              return { ...p, zoom: key === "0" ? 1 : zoomStep(p.zoom, direction) };
            const size = key === "0" ? 100 : p.size + 5 * direction;
            return { ...p, size: Math.min(200, Math.max(70, size)) };
          });
        } else return;
        event.preventDefault();
        return;
      }
      if (typing(event)) return;
      if (key === " " && session.current.state !== "off") {
        event.preventDefault();
        toggleVoice();
        return;
      }
      if (key === "F11") {
        event.preventDefault();
        setImmersive((on) => !on);
      } else if (key === "ArrowRight" || key === "ArrowLeft") {
        void turn((key === "ArrowRight") !== rtl);
      } else if (key === "PageDown" || (key === " " && !event.shiftKey)) {
        event.preventDefault();
        void turn(true);
      } else if (key === "PageUp" || (key === " " && event.shiftKey)) {
        event.preventDefault();
        void turn(false);
      }
    },
    [fixed, onClose, session, stopVoice, toggleVoice, touch, turn],
  );

  // The book is opened once; the handlers it calls may change while it stays open.
  const handlers = useRef({ onKey, onWheel, onSaved, draw });
  useEffect(() => {
    handlers.current = { onKey, onWheel, onSaved, draw };
  });

  /** Set when a page is wider than tall: two of those side by side are unreadable. */
  const [wide, setWide] = useState(false);
  // A PDF shows one page or two from the moment it is opened.
  const onePage = book.format === "pdf" && (prefs.onePage || wide);

  useEffect(() => {
    let cancelled = false;
    let pending: Location | null = null;
    let timer: number | undefined;
    let last: { total: number; at: number } | null = null;
    let writing: Promise<unknown> = Promise.resolve();
    const flush = () => {
      window.clearTimeout(timer);
      if (pending) {
        const { cfi, fraction } = pending;
        pending = null;
        writing = saveProgress(book.id, { location: cfi, fraction }).catch((e: unknown) =>
          setNotice(`No se pudo guardar el progreso: ${String(e)}`),
        );
      }
      return writing;
    };
    const key = (event: KeyboardEvent) => handlers.current.onKey(event);
    const wheel = (event: WheelEvent) => handlers.current.onWheel(event);

    const reader = createView();
    view.current = reader;
    const turner = page.current ? new Leaf(page.current, () => view.current) : null;
    leaf.current = turner;
    reader.addEventListener("relocate", (event) => {
      const detail = (event as CustomEvent<Location>).detail;
      setLocation(detail);
      if (detail.fraction >= 0.99) setFinished((f) => (f === "no" ? "ask" : f));
      turner?.prepare();
      setSpine(turner?.spine() ?? null);
      pending = detail;
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, SAVE_DELAY_MS);
      // Learn the reading speed from the text left before and after each page.
      const now = performance.now();
      const total = detail.time?.total;
      // The pace of the voice is not the reader's.
      if (listening.current) last = null;
      else if (total !== undefined) {
        if (last) {
          const units = last.total - total;
          const minutes = (now - last.at) / 60_000;
          setPace((pace) => {
            const next = learn(pace, units, minutes);
            if (next !== pace) savePace(next);
            return next;
          });
        }
        last = { total, at: now };
      }
    });
    reader.addEventListener("load", (event) => {
      const { doc, index } = (event as CustomEvent<{ doc: Document; index: number }>)
        .detail;
      if (book.format === "pdf") {
        const size = doc.querySelector('meta[name="viewport"]')?.getAttribute("content");
        const [, width, height] = size?.match(/width=([\d.]+).*height=([\d.]+)/) ?? [];
        if (Number(width) > Number(height) * 1.15) setWide(true);
      }
      // Events inside a book page never reach the window.
      doc.addEventListener("keydown", key);
      doc.addEventListener("wheel", wheel, { passive: false });
      doc.addEventListener("pointermove", (e) => {
        touch();
        if (current.current.prefs.ruler) setRuler(onScreen(doc, 0, e.clientY).y);
      });
      doc.addEventListener("pointerdown", () => {
        setMenu(null);
        setPanel(null);
      });
      doc.addEventListener("pointerup", () => {
        // The selection settles after the event.
        window.setTimeout(() => {
          const selection = doc.getSelection();
          const quote = selection?.toString().trim();
          if (fixed || !selection || !quote || selection.rangeCount === 0) return;
          const range = selection.getRangeAt(0);
          const box = range.getBoundingClientRect();
          setMenu({
            at: onScreen(doc, box.left + box.width / 2, box.top),
            range,
            annotation: {
              id: 0,
              bookId: book.id,
              kind: "highlight",
              cfi: reader.getCFI(index, range),
              color: "",
              quote,
              note: "",
              chapter: reader.lastLocation?.tocItem?.label?.trim() ?? "",
              fraction: reader.lastLocation?.fraction ?? 0,
            },
          });
        });
      });
      // A click on a picture shows it whole.
      doc.addEventListener("click", (e) => {
        const target = e.target as Element;
        if (fixed || target.closest("a") || doc.getSelection()?.toString()) return;
        const source =
          target.localName === "img"
            ? (target as HTMLImageElement).src
            : target.localName === "image"
              ? (target.getAttribute("href") ?? target.getAttribute("xlink:href"))
              : null;
        if (source?.startsWith("blob:")) setPicture(source);
      });
      turner?.prepare();
    });
    reader.addEventListener("create-overlay", () => handlers.current.draw());
    reader.addEventListener("draw-annotation", (event) => {
      const { draw, annotation } = (
        event as CustomEvent<{
          draw: Parameters<typeof drawHighlight>[0];
          annotation: { color: Annotation["color"] };
        }>
      ).detail;
      drawHighlight(draw, annotation.color || "yellow");
    });
    reader.addEventListener("show-annotation", (event) => {
      const { value, range } = (event as CustomEvent<{ value: string; range: Range }>)
        .detail;
      const found = annotations.current.find(
        (a) => a.kind === "highlight" && a.cfi === value,
      );
      const doc = range.startContainer.ownerDocument;
      if (!found || !doc) return;
      const box = range.getBoundingClientRect();
      setMenu({
        at: onScreen(doc, box.left + box.width / 2, box.top),
        annotation: found,
        range,
      });
    });
    const note = footnotes(
      (small) => {
        noteBox.current?.replaceChildren(small);
        setFootnote(true);
        small.addEventListener("external-link", (e) => e.preventDefault());
        small.addEventListener("link", (e) => e.preventDefault());
        small.addEventListener("load", () => {
          small.renderer.setAttribute("flow", "scrolled");
          small.renderer.setStyles?.(
            bookStyles(current.current.prefs, current.current.theme),
          );
        });
      },
      (reason) => console.warn("No se pudo mostrar la nota:", reason),
    );
    // A footnote opens in place; any other link of the book is a jump.
    reader.addEventListener("link", (event) => {
      if (note(reader.book, event)) return;
      setCanReturn(true);
      moved();
    });
    // Links to the web stay closed: the reader never leaves the app.
    reader.addEventListener("external-link", (event) => {
      event.preventDefault();
      setNotice("Papyrus no abre enlaces a la web desde los libros.");
    });
    sheet.current?.append(reader);

    (async () => {
      const [bytes, saved] = await Promise.all([openBook(book.id), getProgress(book.id)]);
      if (cancelled) return;
      const file = new File([bytes], fileName(book.format));
      if (book.format === "pdf") {
        const pdf = await openPdf(file);
        if (onePage) pdf.rendition.spread = "none";
        await reader.open(pdf);
      } else await reader.open(file);
      if (cancelled) return;
      applyPrefs(reader, current.current.prefs, current.current.theme);
      setToc(reader.book.toc ?? []);
      setTicks(reader.getSectionFractions());
      // Where listening stopped is more exact than the page: its size may have changed.
      const heard = fixed ? null : voicePlace(book.id);
      const at = heard ?? saved?.location;
      await reader.init(at ? { lastLocation: at } : { showTextStart: true });
      if (!cancelled) await show();
    })().catch((e: unknown) => {
      if (!cancelled) setError(`No se pudo abrir el libro: ${String(e)}`);
    });

    window.addEventListener("keydown", key);
    const pageBox = page.current;
    pageBox?.addEventListener("wheel", wheel, { passive: false });
    // Leaving the app must not lose the last pages.
    const hidden = () => void flush();
    window.addEventListener("blur", hidden);
    window.addEventListener("beforeunload", hidden);
    // A new size lays the chapter out again, so the copies used to turn pages are stale.
    const resized = new ResizeObserver(() => {
      turner?.invalidate();
      setSpine(turner?.spine() ?? null);
    });
    if (pageBox) resized.observe(pageBox);
    return () => {
      resized.disconnect();
      cancelled = true;
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", hidden);
      window.removeEventListener("beforeunload", hidden);
      pageBox?.removeEventListener("wheel", wheel);
      void flush().finally(() => handlers.current.onSaved());
      reader.close();
      reader.remove();
      turner?.destroy();
      leaf.current = null;
      view.current = null;
    };
  }, [book.id, book.format, onePage, fixed, moved, show, touch, annotations]);

  useEffect(() => {
    savePrefs(prefs);
    if (view.current?.renderer) applyPrefs(view.current, prefs, theme);
    leaf.current?.invalidate();
  }, [prefs, theme]);

  useEffect(() => {
    if (prefs.ambient === "off") return;
    return startAmbient(prefs.ambient, prefs.volume).stop;
  }, [prefs.ambient, prefs.volume]);

  useEffect(() => {
    void fullscreen(immersive);
  }, [immersive]);
  useEffect(() => () => void fullscreen(false), []);

  // A closed footnote lets go of its view.
  useEffect(() => {
    if (footnote) return;
    const box = noteBox.current;
    (box?.firstElementChild as FoliateView | null)?.close();
    box?.replaceChildren();
  }, [footnote]);

  const toggle = (name: Panel) => {
    setMenu(null);
    setPanel(panel === name ? null : name);
  };

  const fraction = location?.fraction ?? 0;
  const percent = Math.round((sliding ?? fraction) * 100);
  const { paper, ink } = colors(prefs, theme);
  const pageStyle = {
    "--paper": paper,
    "--ink": ink,
    "--grain": prefs.grain / 100,
    "--warmth": prefs.warmth / 100,
    "--dim": prefs.dim / 100,
    "--spine": spine === null ? undefined : `${spine}px`,
    "--zoom": fixed ? prefs.zoom : 1,
    boxShadow: stacks(fraction),
  } as CSSProperties;
  // Light papers tint scanned pages; dark ones dim them, or show them in negative.
  const dark = isDarkPaper(paper);
  const tint = !fixed ? undefined : !dark ? "light" : prefs.invert ? "dark" : "dim";
  const zoomed = fixed && prefs.zoom > 1;
  const left = location?.time;
  const perUnit = minutesPerUnit(pace);
  const paginated = prefs.flow === "paginated" || fixed;
  const seek = (value: string) => {
    jump({ fraction: Number(value) });
    setSliding(null);
  };

  return (
    <div
      className={styles.reader}
      data-immersive={immersive || undefined}
      onPointerMove={(event) => {
        touch();
        if (prefs.ruler) setRuler(event.clientY);
      }}
    >
      <header className={styles.toolbar}>
        <button type="button" onClick={onClose}>
          ← Biblioteca
        </button>
        <button
          type="button"
          aria-expanded={panel === "toc"}
          disabled={toc.length === 0}
          onClick={() => toggle("toc")}
        >
          Índice
        </button>
        <button
          type="button"
          aria-expanded={panel === "search"}
          title="Buscar en el libro (Ctrl+F)"
          disabled={!location}
          onClick={() => toggle("search")}
        >
          Buscar
        </button>
        <h1 className={styles.title} title={book.title}>
          {book.title}
        </h1>
        {fixed && (
          <div className={styles.zoom} role="group" aria-label="Zoom">
            <button
              type="button"
              aria-label="Alejar"
              disabled={prefs.zoom <= 1}
              onClick={() => setPrefs({ ...prefs, zoom: zoomStep(prefs.zoom, -1) })}
            >
              −
            </button>
            <output>{Math.round(prefs.zoom * 100)} %</output>
            <button
              type="button"
              aria-label="Acercar"
              disabled={prefs.zoom >= 3}
              onClick={() => setPrefs({ ...prefs, zoom: zoomStep(prefs.zoom, 1) })}
            >
              +
            </button>
          </div>
        )}
        <button
          type="button"
          aria-pressed={!!bookmarkHere}
          title="Marcar esta página (Ctrl+D)"
          disabled={!location}
          onClick={() => bookmark.current()}
        >
          {bookmarkHere ? "🔖 Marcada" : "Marcar"}
        </button>
        {book.format !== "cbz" && (
          <button
            type="button"
            aria-pressed={voice.state !== "off"}
            title="Leer en voz alta"
            disabled={!location}
            onClick={() => (voice.state === "off" ? void voice.play() : voice.stop())}
          >
            🔊 Escuchar
          </button>
        )}
        <button
          type="button"
          aria-expanded={panel === "notes"}
          onClick={() => toggle("notes")}
        >
          Notas{list.length > 0 && ` (${list.length})`}
        </button>
        <button
          type="button"
          aria-expanded={panel === "settings"}
          aria-label="Ajustes de lectura"
          onClick={() => toggle("settings")}
        >
          Aa
        </button>
        <button
          type="button"
          aria-pressed={immersive}
          title="Pantalla completa (F11)"
          onClick={() => setImmersive(!immersive)}
        >
          {immersive ? "Salir de inmersivo" : "Inmersivo"}
        </button>
      </header>
      <div className={styles.body}>
        {panel === "toc" && (
          <nav className={styles.toc} aria-label="Índice">
            <TocList
              items={toc}
              current={location?.tocItem?.href}
              onPick={(href) => {
                setPanel(null);
                jump(href);
              }}
            />
          </nav>
        )}
        {panel === "search" && <SearchPanel book={book} view={view} onGo={jump} />}
        {panel === "notes" && (
          <NotesPanel
            annotations={list}
            onGo={jump}
            onSave={(a) => void save(a)}
            onDelete={(a) => void remove(a)}
            onExport={() =>
              void exportNotes(book.id).then(
                (saved) => saved && setNotice("Notas exportadas."),
                report,
              )
            }
          />
        )}
        {panel === "settings" && (
          <ReaderSettings
            prefs={prefs}
            fixed={fixed}
            pdf={book.format === "pdf"}
            onChange={setPrefs}
          />
        )}
        <button
          type="button"
          className={styles.edge}
          aria-label="Página anterior"
          onClick={() => void turn(false)}
        >
          ‹
        </button>
        <div
          className={styles.page}
          ref={page}
          style={pageStyle}
          data-spread={spine !== null || undefined}
          data-tint={tint}
          data-fixed={fixed || undefined}
          data-zoomed={zoomed || undefined}
        >
          <div className={styles.sheet} ref={sheet} />
          <div className={styles.comfort} aria-hidden="true">
            <div className={styles.gutter} />
            <div className={styles.tint} />
            <div className={styles.grain} />
            <div className={styles.warmth} />
            <div className={styles.dim} />
          </div>
          {!location && !error && (
            <p className={styles.loading} role="status">
              Abriendo el libro…
            </p>
          )}
          {paginated && !zoomed && (
            <>
              <div
                className={`${styles.grab} ${styles.grabPrev}`}
                aria-hidden="true"
                onPointerDown={(event) => grab(event, false)}
                onClick={() => prefs.animation !== "leaf" && void turn(false)}
              />
              <div
                className={`${styles.grab} ${styles.grabNext}`}
                aria-hidden="true"
                onPointerDown={(event) => grab(event, true)}
                onClick={() => prefs.animation !== "leaf" && void turn(true)}
              />
            </>
          )}
        </div>
        <button
          type="button"
          className={styles.edge}
          aria-label="Página siguiente"
          onClick={() => void turn(true)}
        >
          ›
        </button>
        <div className={styles.footnote} data-open={footnote || undefined}>
          <button type="button" onClick={() => setFootnote(false)}>
            Cerrar nota
          </button>
          <div ref={noteBox} />
        </div>
        {finished === "ask" && (
          <div className={styles.finished} role="dialog" aria-label="Libro terminado">
            <strong>Has terminado «{book.title}»</strong>
            <Stars
              value={stars}
              onChange={(value) => {
                setStars(value);
                setRating(book.id, value).catch(report);
              }}
            />
            <div className={styles.row}>
              {next && (
                <button type="button" className="primary" onClick={() => onOpen(next)}>
                  Seguir con «{next.title}»
                </button>
              )}
              <button type="button" onClick={onClose}>
                Volver a la biblioteca
              </button>
              <button type="button" onClick={() => setFinished("done")}>
                Seguir leyendo
              </button>
            </div>
          </div>
        )}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}{" "}
            <button type="button" onClick={() => setNotice(null)}>
              Entendido
            </button>
          </p>
        )}
      </div>
      {voice.state !== "off" && (
        <VoiceBar
          voice={voice}
          rate={prefs.voiceRate}
          onRate={(voiceRate) => setPrefs({ ...prefs, voiceRate })}
        />
      )}
      <footer className={styles.footer}>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <span className={styles.chapterName}>{location?.tocItem?.label}</span>
        )}
        {canReturn && (
          <button
            type="button"
            onClick={() => {
              setCanReturn(false);
              moved();
              view.current?.history.back();
            }}
          >
            ↩ Volver donde estaba
          </button>
        )}
        {left && (
          <span>
            Capítulo: {formatMinutes(left.section * perUnit)} · Libro:{" "}
            {formatMinutes(left.total * perUnit)}
          </span>
        )}
        <div className={styles.progress}>
          {ticks.length < 80 &&
            ticks.map((tick) => (
              <i key={tick} style={{ left: `${tick * 100}%` }} aria-hidden="true" />
            ))}
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={sliding ?? fraction}
            aria-label="Progreso del libro"
            aria-valuetext={`${percent} %`}
            disabled={!location}
            onChange={(event) => setSliding(Number(event.target.value))}
            // Jumps when the slider is let go, not at every step of the drag.
            onPointerUp={(event) => {
              seek(event.currentTarget.value);
              event.currentTarget.blur();
            }}
            onKeyUp={(event) => {
              if (sliding !== null) seek(event.currentTarget.value);
            }}
          />
        </div>
        <span>{percent} %</span>
      </footer>
      {menu && (
        <HighlightMenu
          key={`${menu.annotation.cfi}-${menu.annotation.id}`}
          at={menu.at}
          annotation={menu.annotation}
          onSave={(a) => {
            setMenu(null);
            view.current?.deselect();
            void save(a);
          }}
          onDelete={(a) => {
            setMenu(null);
            void remove(a);
          }}
          onClose={() => setMenu(null)}
          onListen={() => {
            setMenu(null);
            view.current?.deselect();
            void voice.play(menu.range);
          }}
        />
      )}
      {prefs.ruler && ruler !== null && (
        <div className={styles.ruler} style={{ top: ruler }} aria-hidden="true" />
      )}
      {picture && (
        <button
          type="button"
          className={styles.picture}
          aria-label="Cerrar la imagen"
          autoFocus
          onClick={() => setPicture(null)}
        >
          <img src={picture} alt="" />
        </button>
      )}
    </div>
  );
}

type TocProps = { items: TocItem[]; current?: string; onPick: (href: string) => void };

/** The index opens at the chapter being read, however long it is. */
const reveal = (button: HTMLButtonElement | null) =>
  button?.scrollIntoView({ block: "center" });

function TocList({ items, current, onPick }: TocProps) {
  return (
    <ol>
      {items.map((item) => (
        <li key={item.href + item.label}>
          <button
            type="button"
            aria-current={item.href === current ? "location" : undefined}
            ref={item.href === current ? reveal : undefined}
            onClick={() => onPick(item.href)}
          >
            {item.label.trim()}
          </button>
          {item.subitems?.length ? (
            <TocList items={item.subitems} current={current} onPick={onPick} />
          ) : null}
        </li>
      ))}
    </ol>
  );
}
