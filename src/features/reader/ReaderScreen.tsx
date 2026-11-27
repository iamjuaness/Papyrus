import { useCallback, useEffect, useRef, useState } from "react";
import { getProgress, openBook, saveProgress, type Book } from "../library/api";
import {
  bookStyles,
  createView,
  type FoliateView,
  type Location,
  type TocItem,
} from "./foliate";
import { ANIMATIONS, turnLeaf, type Animation } from "./pageTurn";
import styles from "./ReaderScreen.module.css";

type Flow = "paginated" | "scrolled";

/** How long the position must stay still before it is written to disk. */
const SAVE_DELAY_MS = 800;

const stored = <T extends string>(key: string, allowed: T[], fallback: T): T => {
  const value = localStorage.getItem(key) as T | null;
  return value && allowed.includes(value) ? value : fallback;
};

type Props = { book: Book; onClose: () => void };

export function ReaderScreen({ book, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<FoliateView | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [tocOpen, setTocOpen] = useState(false);
  const [location, setLocation] = useState<Location | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow>(() =>
    stored("reader.flow", ["paginated", "scrolled"], "paginated"),
  );
  const [animation, setAnimation] = useState<Animation>(() =>
    stored("reader.animation", ["leaf", "slide", "none"], "leaf"),
  );
  const settings = useRef({ flow, animation });
  const turning = useRef(false);

  const turn = useCallback(async (forward: boolean) => {
    const current = view.current;
    if (!current || turning.current) return;
    const move = () => (forward ? current.next() : current.prev());
    const { flow, animation } = settings.current;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    turning.current = true;
    try {
      if (animation === "leaf" && flow === "paginated" && !calm) {
        await turnLeaf(current, forward, move);
      } else {
        await move();
      }
    } finally {
      turning.current = false;
    }
  }, []);

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      const rtl = view.current?.book.dir === "rtl";
      const key = event.key;
      if (key === "Escape") {
        setTocOpen((open) => {
          if (!open) onClose();
          return false;
        });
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
    const flush = () => {
      window.clearTimeout(timer);
      if (pending) {
        const { cfi, fraction } = pending;
        pending = null;
        saveProgress(book.id, { location: cfi, fraction }).catch(() => {});
      }
    };

    const current = createView();
    view.current = current;
    current.addEventListener("relocate", (event) => {
      const detail = (event as CustomEvent<Location>).detail;
      setLocation(detail);
      pending = detail;
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, SAVE_DELAY_MS);
    });
    // Keys pressed while the book page has focus never reach the window.
    current.addEventListener("load", (event) => {
      const { doc } = (event as CustomEvent<{ doc: Document }>).detail;
      doc.addEventListener("keydown", onKey);
    });
    // Links to the web stay closed: the reader never leaves the app.
    current.addEventListener("external-link", (event) => event.preventDefault());
    host.current?.append(current);

    (async () => {
      const [bytes, saved] = await Promise.all([openBook(book.id), getProgress(book.id)]);
      if (cancelled) return;
      await current.open(
        new File([bytes], "libro.epub", { type: "application/epub+zip" }),
      );
      if (cancelled) return;
      const room = getComputedStyle(document.documentElement);
      const color = (name: string) => room.getPropertyValue(name).trim();
      current.renderer.setStyles?.(
        bookStyles(color("--color-ink"), color("--color-surface")),
      );
      applyFlow(current, settings.current.flow, settings.current.animation);
      setToc(current.book.toc ?? []);
      await current.init(
        saved ? { lastLocation: saved.location } : { showTextStart: true },
      );
    })().catch((e: unknown) => {
      if (!cancelled) setError(`No se pudo abrir el libro: ${String(e)}`);
    });

    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      flush();
      current.close();
      current.remove();
      view.current = null;
    };
  }, [book.id, onKey]);

  useEffect(() => {
    settings.current = { flow, animation };
    if (view.current?.renderer) applyFlow(view.current, flow, animation);
  }, [flow, animation]);

  const percent = Math.round((location?.fraction ?? 0) * 100);

  return (
    <div className={styles.reader}>
      <header className={styles.toolbar}>
        <button type="button" onClick={onClose}>
          ← Biblioteca
        </button>
        <button
          type="button"
          aria-expanded={tocOpen}
          disabled={toc.length === 0}
          onClick={() => setTocOpen(!tocOpen)}
        >
          Índice
        </button>
        <h1 className={styles.title} title={book.title}>
          {book.title}
        </h1>
        <label>
          Lectura{" "}
          <select
            value={flow}
            onChange={(event) => {
              const next = event.target.value as Flow;
              localStorage.setItem("reader.flow", next);
              setFlow(next);
            }}
          >
            <option value="paginated">Paginado</option>
            <option value="scrolled">Desplazamiento</option>
          </select>
        </label>
        <label>
          Pasar página{" "}
          <select
            value={animation}
            disabled={flow === "scrolled"}
            onChange={(event) => {
              const next = event.target.value as Animation;
              localStorage.setItem("reader.animation", next);
              setAnimation(next);
            }}
          >
            {ANIMATIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className={styles.body}>
        {tocOpen && (
          <nav className={styles.toc} aria-label="Índice">
            <TocList
              items={toc}
              current={location?.tocItem?.href}
              onPick={(href) => {
                setTocOpen(false);
                void view.current?.goTo(href);
              }}
            />
          </nav>
        )}
        <button
          type="button"
          className={styles.edge}
          aria-label="Página anterior"
          onClick={() => void turn(false)}
        >
          ‹
        </button>
        <div className={styles.page} ref={host} />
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
        <progress max={100} value={percent} aria-label="Progreso del libro" />
        <span>{percent} %</span>
      </footer>
    </div>
  );
}

function applyFlow(view: FoliateView, flow: Flow, animation: Animation) {
  view.renderer.setAttribute("flow", flow);
  view.renderer.toggleAttribute("animated", animation === "slide");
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
