import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { coverUrl, type Book } from "./api";
import styles from "./Bookcase.module.css";
import { useCoverColor } from "./coverColor";
import {
  binding,
  fitTitle,
  nearest,
  pack,
  SHELF_HEIGHT,
  windowRange,
  type Entry,
  type ShelfItem,
} from "./shelf";
import { useScroller } from "./useScroller";

/** Side padding inside each shelf, in pixels. */
const INSET = 14;
/** Room the name floating over a book needs. */
const LABEL_HEIGHT = 76;
/** Thickness of the board the books stand on. */
const BOARD = 18;

type Props = {
  entries: Entry[];
  /** Names the group of an entry; a brass plate starts each group. */
  plateOf?: (entry: Entry) => string | null;
  /** Whether the last books may lie flat on a pile. */
  piled: boolean;
  /** How many books the case holds, engraved on a plate at the top. */
  count: string;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpen: (book: Book) => void;
};

const authorsOf = (book: Book) => book.authors.join(", ") || "Autor desconocido";

/** "Gabriel García Márquez" shows as "García Márquez" on a narrow spine. */
const surname = (book: Book) => {
  const name = book.authors[0];
  if (!name) return "";
  return name.includes(",") ? name.split(",")[0] : name.split(" ").slice(-1)[0];
};

/** The bookcase of the reference: books on their spines, one click takes one out. */
export function Bookcase({
  entries,
  plateOf,
  piled,
  count,
  selected,
  onSelect,
  onOpen,
}: Props) {
  const {
    ref,
    scrollTop,
    width: viewWidth,
    height,
    reveal,
  } = useScroller(SHELF_HEIGHT / 4, "shelf");
  const width = viewWidth - INSET * 2;
  const shelves = useMemo(
    () => (width > 0 ? pack(entries, width, plateOf, piled) : []),
    [entries, width, plateOf, piled],
  );
  const books = useMemo(
    () => entries.filter((e): e is Book => !("kind" in e)),
    [entries],
  );
  /** Shelf and place of each book, for the arrow keys and the label. */
  const places = useMemo(() => {
    const map = new Map<
      number,
      { shelf: number; item: Extract<ShelfItem, { kind: "book" | "lying" }> }
    >();
    shelves.forEach((items, shelf) => {
      for (const item of items)
        if (item.kind === "book" || item.kind === "lying")
          map.set(item.book.id, { shelf, item });
    });
    return map;
  }, [shelves]);

  const [active, setActive] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const current =
    [active, selected].find((id) => id !== null && places.has(id)) ?? books[0]?.id;
  const focusNext = useRef<number | null>(null);

  // The book taken out goes back on a press anywhere but on a book or on the bar that
  // acts on it (`data-keeps-book`).
  useEffect(() => {
    if (selected === null) return;
    const putBack = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!target.closest("[data-book], [data-keeps-book], dialog")) onSelect(null);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        onSelect(null);
    };
    document.addEventListener("pointerdown", putBack);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", putBack);
      document.removeEventListener("keydown", onEscape);
    };
  }, [selected, onSelect]);

  // The book to focus may render only after the scroll that reveals it.
  useEffect(() => {
    if (focusNext.current === null) return;
    const button = ref.current?.querySelector<HTMLElement>(
      `[data-book="${focusNext.current}"]`,
    );
    if (button) {
      button.focus();
      focusNext.current = null;
    }
  });

  const move = (id: number | undefined) => {
    const place = id === undefined ? undefined : places.get(id);
    if (id === undefined || !place) return;
    setActive(id);
    focusNext.current = id;
    reveal(place.shelf * SHELF_HEIGHT, (place.shelf + 1) * SHELF_HEIGHT);
  };

  const pick = useCallback(
    (book: Book) => {
      setActive(book.id);
      if (book.id !== selected) onSelect(book.id);
      else if (book.available) onOpen(book);
    },
    [selected, onSelect, onOpen],
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if (current === undefined) return;
    const index = books.findIndex((b) => b.id === current);
    const place = places.get(current);
    const across = (step: number) =>
      place && shelves[place.shelf + step]
        ? nearest(shelves[place.shelf + step], place.item.x + place.item.width / 2)?.id
        : undefined;
    const target: Record<string, number | undefined> = {
      ArrowLeft: books[index - 1]?.id,
      ArrowRight: books[index + 1]?.id,
      ArrowUp: across(-1),
      ArrowDown: across(1),
      Home: books[0]?.id,
      End: books[books.length - 1]?.id,
    };
    if (event.key in target) {
      event.preventDefault();
      move(target[event.key]);
    }
  };

  const { first, last } = windowRange(scrollTop, height, SHELF_HEIGHT, shelves.length, 1);
  const shelfOfCurrent = current === undefined ? undefined : places.get(current)?.shelf;
  const currentShown =
    shelfOfCurrent !== undefined && shelfOfCurrent >= first && shelfOfCurrent < last;

  // The name of the book under the pointer, or focused, floats above it.
  const named = hovered ?? focused;
  const label = named !== null && named !== selected ? places.get(named) : undefined;
  const labelTop = label
    ? label.shelf * SHELF_HEIGHT +
      SHELF_HEIGHT -
      BOARD -
      (label.item.kind === "lying"
        ? label.item.bottom + label.item.height
        : label.item.height) -
      14
    : 0;
  // With no room above, at the top edge of the case, the name goes over the book.
  const cramped = labelTop - LABEL_HEIGHT < scrollTop;

  return (
    <div className={styles.case}>
      <p className={styles.count} role="status">
        {count}
      </p>
      <div
        ref={ref}
        className={styles.scroller}
        role="group"
        aria-label="Estantería"
        // Reachable with Tab while the book to focus is scrolled out of the rendered rows.
        tabIndex={currentShown ? undefined : 0}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const id = Number((event.target as HTMLElement).dataset.book);
          setFocused(id || null);
        }}
        onBlur={() => setFocused(null)}
      >
        <div style={{ height: first * SHELF_HEIGHT }} />
        {shelves.slice(first, last).map((items, i) => {
          const shelf = first + i;
          return (
            <ul key={shelf} className={styles.shelf} aria-label={`Estante ${shelf + 1}`}>
              {items.map((item) =>
                item.kind === "plate" ? (
                  <li
                    key={`plate-${item.x}`}
                    className={styles.plate}
                    style={{ left: INSET + item.x }}
                  >
                    <span>{item.label}</span>
                  </li>
                ) : item.kind === "missing" ? (
                  <li
                    key={`missing-${item.series}-${item.index}`}
                    className={styles.missing}
                    style={{
                      left: INSET + item.x,
                      width: item.width,
                      height: item.height,
                    }}
                  >
                    <span>Falta el {item.index}</span>
                  </li>
                ) : (
                  <ShelfBook
                    key={item.book.id}
                    item={item}
                    middle={width / 2}
                    focusable={item.book.id === current}
                    selected={item.book.id === selected}
                    onPick={pick}
                    onHover={setHovered}
                  />
                ),
              )}
            </ul>
          );
        })}
        <div style={{ height: (shelves.length - last) * SHELF_HEIGHT }} />
        {label && (
          <div
            className={styles.label}
            data-below={cramped || undefined}
            aria-hidden="true"
            style={{
              // Half the widest label stays clear of both sides.
              left: Math.min(
                Math.max(INSET + label.item.x + label.item.width / 2, 140),
                viewWidth - 140,
              ),
              top: cramped ? labelTop + 24 : labelTop,
            }}
          >
            <strong>{label.item.book.title}</strong>
            <span>{authorsOf(label.item.book)}</span>
            {label.item.book.series && (
              <small>
                {label.item.book.series}
                {label.item.book.seriesIndex !== null &&
                  ` · ${label.item.book.seriesIndex}`}
              </small>
            )}
          </div>
        )}
      </div>
      <div className={styles.light} aria-hidden="true" />
    </div>
  );
}

type BookProps = {
  item: Extract<ShelfItem, { kind: "book" | "lying" }>;
  /** Middle of the shelf, where the eye is. */
  middle: number;
  focusable: boolean;
  selected: boolean;
  onPick: (book: Book) => void;
  onHover: (id: number | null) => void;
};

/** One book; memoized so scrolling renders only the shelves that come into view. */
const ShelfBook = memo(function ShelfBook({
  item,
  middle,
  focusable,
  selected,
  onPick,
  onHover,
}: BookProps) {
  const { book, x, width, height } = item;
  const lying = item.kind === "lying";
  const cover = useCoverColor(book.coverPath);
  const look = binding(book.id, cover);
  const authors = authorsOf(book);
  // A lying book shows its spine across; a standing one, along its height.
  const length = lying ? width : height;
  const thickness = lying ? height : width;
  const style = {
    left: INSET + x,
    width,
    height,
    bottom: BOARD + (lying ? item.bottom : 0),
    "--d": `${Math.round(length * 0.68)}px`,
    "--len": `${length}px`,
    "--lean": selected || lying ? "0deg" : `${-item.lean}deg`,
    // Page edges lean toward the eye: up to 40° at the ends of the shelf.
    "--skew": `${(((x + width / 2 - middle) / middle) * 40).toFixed(1)}deg`,
    // Books pushed a little deeper catch less light.
    "--depth": (0.12 * Math.round(4 * Math.abs(Math.sin(book.id * 12.9898)))) / 4,
    "--binding": look.color,
    "--ink": look.ink,
  } as CSSProperties;
  const fit = fitTitle(book.title, surname(book), length, thickness, look.finish);
  const title = (
    <span
      className={`${styles.spineTitle} ${fit.lines > 1 ? styles.wrapped : ""}`}
      style={{ fontSize: fit.size, "--lines": fit.lines } as CSSProperties}
    >
      {fit.text}
    </span>
  );

  return (
    <li
      className={`${styles.slot} ${lying ? styles.lyingSlot : ""}`}
      style={style}
      data-selected={selected || undefined}
      onPointerEnter={() => onHover(book.id)}
      onPointerLeave={() => onHover(null)}
    >
      <button
        type="button"
        data-book={book.id}
        tabIndex={focusable ? 0 : -1}
        className={`${styles.book} ${styles[look.finish]} ${lying ? styles.lying : ""}`}
        aria-current={selected || undefined}
        aria-label={`${book.title}, ${authors}${book.available ? "" : ", no disponible"}`}
        onClick={() => onPick(book)}
      >
        <span className={styles.spine}>
          <span className={styles.titleBox}>{title}</span>
          {fit.withAuthor && <span className={styles.spineAuthor}>{surname(book)}</span>}
        </span>
        <span className={styles.front}>
          {selected &&
            (book.coverPath ? (
              <img src={coverUrl(book.coverPath)} alt="" />
            ) : (
              <span className={styles.made}>
                <strong>{book.title}</strong>
                <small>{authors}</small>
              </span>
            ))}
        </span>
        <span className={styles.top} />
        <span className={styles.lid} />
      </button>
    </li>
  );
});

/** The blurred room behind the bookcase: window, plant, armchair and lamp. */
export function Room({ className }: { className?: string }) {
  return (
    <svg
      className={`${styles.room} ${className ?? ""}`}
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <filter id="room-blur">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <radialGradient id="room-lamp">
          <stop offset="0" className={styles.glowStop} />
          <stop offset="1" className={styles.glowStop} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect className={styles.wall} width="1600" height="1000" />
      <rect className={styles.wainscot} y="700" width="1600" height="300" />
      <g filter="url(#room-blur)">
        <rect className={styles.window} x="40" y="30" width="400" height="620" />
        <circle className={styles.moon} cx="330" cy="150" r="46" />
        <path className={styles.frame} d="M40 30h400v620H40zM236 30v620M40 330h400" />
        <polygon className={styles.beam} points="440,60 760,1000 260,1000 40,650" />
        <rect className={styles.sill} x="20" y="640" width="440" height="26" />
        <path
          className={styles.leaf}
          d="M210 600c-60-80-120-90-150-160 60 20 110 60 150 140zm20 0c10-110 50-170 110-220-10 90-50 160-110 220zm-10-10c-40-120-20-200 10-260 30 90 20 180-10 260z"
        />
        <rect className={styles.pot} x="160" y="590" width="120" height="110" rx="10" />
        <rect
          className={styles.chair}
          x="1150"
          y="420"
          width="380"
          height="300"
          rx="40"
        />
        <rect
          className={styles.chair}
          x="1100"
          y="600"
          width="480"
          height="150"
          rx="30"
        />
        <path
          className={styles.blanket}
          d="M1320 410c90 10 160 40 190 120l-30 250c-80-60-130-180-160-370z"
        />
        <rect className={styles.sideTable} x="1180" y="650" width="230" height="16" />
        <rect className={styles.mug} x="1260" y="606" width="46" height="46" rx="8" />
        <path className={styles.lampPole} d="M1540 210v560" />
        <path className={styles.lampShade} d="M1480 120h120l30 110h-180z" />
      </g>
      <circle className={styles.glow} cx="1540" cy="230" r="420" fill="url(#room-lamp)" />
    </svg>
  );
}
