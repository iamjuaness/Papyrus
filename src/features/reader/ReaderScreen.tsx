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
import { getProgress, openBook, saveProgress, type Book } from "../library/api";
import { createView, type FoliateView, type Location, type TocItem } from "./foliate";
import { formatMinutes, learn, loadPace, minutesPerUnit, savePace } from "./pace";
import { fade, Leaf } from "./pageTurn";
import {
  bookStyles,
  colors,
  layout,
  loadPrefs,
  savePrefs,
  SPEEDS,
  type Prefs,
} from "./prefs";
import { ReaderSettings } from "./ReaderSettings";
import styles from "./ReaderScreen.module.css";

/** How long the position must stay still before it is written to disk. */
const SAVE_DELAY_MS = 800;

type Panel = "toc" | "settings" | null;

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
    }).concat(`${side * (count * 1.3 + 4)}px ${count * 0.6 + 2}px 0 #4a2c1c`);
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

type Props = { book: Book; theme: Theme; onClose: () => void };

export function ReaderScreen({ book, theme, onClose }: Props) {
  const page = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const view = useRef<FoliateView | null>(null);
  const leaf = useRef<Leaf | null>(null);
  const busy = useRef<Promise<void> | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [pace, setPace] = useState(loadPace);
  const [immersive, setImmersive] = useState(false);
  const [spine, setSpine] = useState<number | null>(null);
  const current = useRef({ prefs, theme, panel, immersive });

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
      const move = () => (forward ? reader.next() : reader.prev());
      // A press during an animation finishes it and turns again at once.
      if (busy.current) {
        leaf.current?.hurry();
        return queue(move);
      }
      const { flow, animation, speed } = current.current.prefs;
      const factor = SPEEDS[speed].factor;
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
    [queue],
  );

  const grab = (event: PointerEvent<HTMLDivElement>, forward: boolean) => {
    const reader = view.current;
    const sheetTurner = leaf.current;
    const { animation, speed } = current.current.prefs;
    if (!reader || !sheetTurner || animation !== "leaf" || event.button !== 0) return;
    event.preventDefault();
    if (busy.current) return sheetTurner.hurry();
    sheetTurner.speed = SPEEDS[speed].factor;
    const target = event.currentTarget;
    const start = event.nativeEvent;
    void queue(() =>
      sheetTurner.drag(target, start, forward, (next) =>
        next ? reader.next() : reader.prev(),
      ),
    );
  };

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      const rtl = view.current?.book.dir === "rtl";
      const key = event.key;
      if (key === "Escape") {
        if (current.current.panel) setPanel(null);
        else if (current.current.immersive) setImmersive(false);
        else onClose();
      } else if (key === "F11") {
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
    [onClose, turn],
  );

  useEffect(() => {
    let cancelled = false;
    let pending: Location | null = null;
    let timer: number | undefined;
    let last: { total: number; at: number } | null = null;
    const flush = () => {
      window.clearTimeout(timer);
      if (pending) {
        const { cfi, fraction } = pending;
        pending = null;
        saveProgress(book.id, { location: cfi, fraction }).catch(() => {});
      }
    };

    const reader = createView();
    view.current = reader;
    const turner = page.current ? new Leaf(page.current, () => view.current) : null;
    leaf.current = turner;
    reader.addEventListener("relocate", (event) => {
      const detail = (event as CustomEvent<Location>).detail;
      setLocation(detail);
      turner?.prepare();
      setSpine(turner?.spine() ?? null);
      pending = detail;
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, SAVE_DELAY_MS);
      // Learn the reading speed from the text left before and after each page.
      const now = performance.now();
      const total = detail.time?.total;
      if (total !== undefined) {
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
    // Keys pressed while the book page has focus never reach the window.
    reader.addEventListener("load", (event) => {
      const { doc } = (event as CustomEvent<{ doc: Document }>).detail;
      doc.addEventListener("keydown", onKey);
      turner?.prepare();
    });
    // Links to the web stay closed: the reader never leaves the app.
    reader.addEventListener("external-link", (event) => event.preventDefault());
    sheet.current?.append(reader);

    (async () => {
      const [bytes, saved] = await Promise.all([openBook(book.id), getProgress(book.id)]);
      if (cancelled) return;
      await reader.open(new File([bytes], fileName(book.format)));
      if (cancelled) return;
      applyPrefs(reader, current.current.prefs, current.current.theme);
      setToc(reader.book.toc ?? []);
      await reader.init(
        saved ? { lastLocation: saved.location } : { showTextStart: true },
      );
    })().catch((e: unknown) => {
      if (!cancelled) setError(`No se pudo abrir el libro: ${String(e)}`);
    });

    window.addEventListener("keydown", onKey);
    // A new size lays the chapter out again, so the copies used to turn pages are stale.
    const resized = new ResizeObserver(() => {
      turner?.invalidate();
      setSpine(turner?.spine() ?? null);
    });
    if (page.current) resized.observe(page.current);
    return () => {
      resized.disconnect();
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      flush();
      reader.close();
      reader.remove();
      leaf.current?.destroy();
      leaf.current = null;
      view.current = null;
    };
  }, [book.id, book.format, onKey]);

  useEffect(() => {
    current.current = { prefs, theme, panel, immersive };
  }, [prefs, theme, panel, immersive]);

  useEffect(() => {
    savePrefs(prefs);
    if (view.current?.renderer) applyPrefs(view.current, prefs, theme);
    leaf.current?.invalidate();
  }, [prefs, theme]);

  useEffect(() => {
    void fullscreen(immersive);
  }, [immersive]);
  useEffect(() => () => void fullscreen(false), []);

  const percent = Math.round((location?.fraction ?? 0) * 100);
  const { paper, ink } = colors(prefs, theme);
  const pageStyle = {
    "--paper": paper,
    "--ink": ink,
    "--grain": prefs.grain / 100,
    "--warmth": prefs.warmth / 100,
    "--dim": prefs.dim / 100,
    "--spine": spine === null ? undefined : `${spine}px`,
    boxShadow: stacks(location?.fraction ?? 0),
  } as CSSProperties;
  // Scanned pages and comics are images: dark papers turn them negative, light ones tint them.
  const fixed = book.format === "pdf" || book.format === "cbz";
  const dark = paper === "#000000" || paper === "#29231e";
  const left = location?.time;
  const perUnit = minutesPerUnit(pace);
  const paginated = prefs.flow === "paginated";

  return (
    <div className={styles.reader} data-immersive={immersive || undefined}>
      <header className={styles.toolbar}>
        <button type="button" onClick={onClose}>
          ← Biblioteca
        </button>
        <button
          type="button"
          aria-expanded={panel === "toc"}
          disabled={toc.length === 0}
          onClick={() => setPanel(panel === "toc" ? null : "toc")}
        >
          Índice
        </button>
        <h1 className={styles.title} title={book.title}>
          {book.title}
        </h1>
        <button
          type="button"
          aria-expanded={panel === "settings"}
          aria-label="Ajustes de lectura"
          onClick={() => setPanel(panel === "settings" ? null : "settings")}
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
                void view.current?.goTo(href);
              }}
            />
          </nav>
        )}
        {panel === "settings" && <ReaderSettings prefs={prefs} onChange={setPrefs} />}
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
          data-tint={book.format === "pdf" ? (dark ? "dark" : "light") : undefined}
          data-fixed={fixed || undefined}
        >
          <div className={styles.sheet} ref={sheet} />
          <div className={styles.comfort} aria-hidden="true">
            <div className={styles.gutter} />
            <div className={styles.tint} />
            <div className={styles.grain} />
            <div className={styles.warmth} />
            <div className={styles.dim} />
          </div>
          {paginated && (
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
      </div>
      <footer className={styles.footer}>
        {error ? <p role="alert">{error}</p> : <span>{location?.tocItem?.label}</span>}
        {left && (
          <span>
            Capítulo: {formatMinutes(left.section * perUnit)} · Libro:{" "}
            {formatMinutes(left.total * perUnit)}
          </span>
        )}
        <progress max={100} value={percent} aria-label="Progreso del libro" />
        <span>{percent} %</span>
      </footer>
    </div>
  );
}

type TocProps = { items: TocItem[]; current?: string; onPick: (href: string) => void };

function TocList({ items, current, onPick }: TocProps) {
  return (
    <ol>
      {items.map((item) => (
        <li key={item.href + item.label}>
          <button
            type="button"
            aria-current={item.href === current ? "location" : undefined}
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
