import { useCallback, useMemo, useState, type CSSProperties } from "react";
import {
  coverUrl,
  markReadBefore,
  openSite,
  setFavorite,
  STATUSES,
  type Book,
  type Library,
  type Status,
} from "./api";
import { Bookcase, Room } from "./Bookcase";
import { savedSites } from "./sites";
import { BookEditor } from "./BookEditor";
import styles from "./LibraryScreen.module.css";
import {
  genres,
  groupSeries,
  ORDERS,
  searchBooks,
  type Filter,
  type Order,
} from "./search";
import { binding, noise, windowRange, withMissing, type Entry } from "./shelf";
import { useScroller } from "./useScroller";

type View = "shelf" | "covers" | "catalog";

const VIEWS: Record<View, string> = {
  shelf: "Estantería",
  covers: "Portadas",
  catalog: "Catálogo",
};

const savedView = (): View => {
  const view = localStorage.getItem("library.view");
  return view === "covers" || view === "catalog" ? view : "shelf";
};

type Props = {
  library: Library;
  query: string;
  filter: Filter;
  filtersOpen: boolean;
  onFilter: (filter: Filter) => void;
  onAddFolder: () => void;
  onOpen: (book: Book) => void;
  act: (action: () => Promise<void>) => Promise<boolean>;
};

/** "5.000": Spanish leaves four-digit numbers ungrouped; German groups them with dots. */
const amount = new Intl.NumberFormat("de");

const savedOrder = (): Order => {
  const order = localStorage.getItem("library.order");
  return order && order in ORDERS ? (order as Order) : "title";
};

export function LibraryScreen({
  library,
  query,
  filter,
  filtersOpen,
  onFilter,
  onAddFolder,
  onOpen,
  act,
}: Props) {
  const { books, folders, errors, authors, collections } = library;
  const [chosenOrder, setOrder] = useState<Order>(savedOrder);
  // One series reads in volume order, with the gaps on the shelf.
  const order = filter.series ? "series" : chosenOrder;
  const [view, setView] = useState<View>(savedView);
  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Memoized so the shelf keeps its layout while a book is selected.
  const found = useMemo(
    () =>
      searchBooks(
        books,
        query,
        filter,
        order,
        new Map(authors.map((a) => [a.name, a.sortName])),
      ),
    [books, query, filter, order, authors],
  );
  const entries = useMemo<Entry[]>(
    () => (order === "series" ? withMissing(found) : found),
    [found, order],
  );
  const plateOf = useCallback(
    (entry: Entry) => {
      if (order === "author" && !("kind" in entry))
        return entry.authors[0] ?? "Autor desconocido";
      if (order === "series" && !filter.series) return entry.series ?? "Sin saga";
      return null;
    },
    [order, filter.series],
  );
  const series = useMemo(() => groupSeries(books), [books]);
  const saga = series.find((s) => s.name === filter.series);
  const edited = books.find((b) => b.id === editing);
  const chosen = found.find((b) => b.id === selected);
  const last = books
    .filter((b) => b.available && b.lastRead !== null)
    .sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0))[0];

  if (folders.length === 0) {
    return (
      <section className={styles.empty}>
        <p className={styles.emptyMark} aria-hidden="true">
          ❦
        </p>
        <h2>Tus estanterías están vacías</h2>
        <p>
          Elige la carpeta donde guardas tus libros: aparecerán solos, con sus portadas, y
          se mantendrán al día. Papyrus no borrará nada.
        </p>
        <p>Después podrás arrastrar libros a la ventana para copiarlos en ella.</p>
        <button type="button" className="primary" onClick={onAddFolder}>
          Elegir carpeta
        </button>
      </section>
    );
  }

  const pick = <K extends keyof Filter>(key: K, value: Filter[K]) =>
    onFilter({ ...filter, [key]: value });
  const favorite = (book: Book) => void act(() => setFavorite(book.id, !book.favorite));
  const choose = (next: View) => {
    localStorage.setItem("library.view", next);
    setView(next);
  };
  const sites = savedSites();
  const filtered = Object.values(filter).some((v) => v !== undefined);
  const plural = (n: number) => `${amount.format(n)} ${n === 1 ? "libro" : "libros"}`;
  const count =
    found.length === books.length
      ? plural(books.length)
      : `${amount.format(found.length)} de ${plural(books.length)}`;

  return (
    <section
      aria-label="Libros"
      className={`${styles.library} ${view === "shelf" ? styles.scene : ""}`}
    >
      {view === "shelf" && (
        <>
          <Room className={styles.room} />
          <div className={styles.desk} aria-hidden="true" />
        </>
      )}
      {filtersOpen && (
        <aside className={styles.panel} aria-label="Filtros">
          <div className={styles.views} role="group" aria-label="Vista">
            {Object.entries(VIEWS).map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => choose(id as View)}
              >
                {name}
              </button>
            ))}
          </div>
          <label className={styles.filter}>
            Ordenar por
            <select
              value={order}
              disabled={!!filter.series}
              onChange={(e) => {
                localStorage.setItem("library.order", e.target.value);
                setOrder(e.target.value as Order);
              }}
            >
              {Object.entries(ORDERS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filter}>
            Saga
            <select
              value={filter.series ?? ""}
              onChange={(e) => pick("series", e.target.value || undefined)}
            >
              <option value="">Todas</option>
              {series.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.books.length})
                </option>
              ))}
            </select>
          </label>
          {saga && (
            <div className={styles.saga} role="note">
              <span>
                Leído {Math.round(saga.progress * 100)} % de {saga.books.length}{" "}
                {saga.books.length === 1 ? "libro" : "libros"}
              </span>
              <progress max={1} value={saga.progress} aria-label="Progreso de la saga" />
              {saga.missing.length > 0 && (
                <strong>
                  Te {saga.missing.length === 1 ? "falta el tomo" : "faltan los tomos"}{" "}
                  {saga.missing.join(", ")}
                </strong>
              )}
            </div>
          )}
          <label className={styles.filter}>
            Autor
            <select
              value={filter.author ?? ""}
              onChange={(e) => pick("author", e.target.value || undefined)}
            >
              <option value="">Todos</option>
              {authors.map((a) => (
                <option key={a.id} value={a.name}>
                  {a.sortName} ({a.books})
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filter}>
            Categoría
            <select
              value={filter.genre ?? ""}
              onChange={(e) => pick("genre", e.target.value || undefined)}
            >
              <option value="">Todas</option>
              {genres(books).map(([genre, count]) => (
                <option key={genre} value={genre}>
                  {genre} ({count})
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filter}>
            Colección
            <select
              value={filter.collection ?? ""}
              onChange={(e) =>
                pick("collection", e.target.value ? Number(e.target.value) : undefined)
              }
            >
              <option value="">Todas</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filter}>
            Estado
            <select
              value={filter.status ?? ""}
              onChange={(e) =>
                pick("status", (e.target.value || undefined) as Status | undefined)
              }
            >
              <option value="">Todos</option>
              {Object.entries(STATUSES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={!!filter.favorites}
              onChange={(e) => pick("favorites", e.target.checked || undefined)}
            />
            Favoritos
          </label>
          {filtered && (
            <button type="button" onClick={() => onFilter({})}>
              Quitar filtros
            </button>
          )}
          {sites.length > 0 && (
            <div className={styles.filter} role="group" aria-label="Descargar libros">
              Descargar libros
              {sites.map((url) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => void act(() => openSite(url))}
                >
                  {new URL(url).hostname}
                </button>
              ))}
            </div>
          )}
        </aside>
      )}
      <div className={styles.content}>
        {folders.some((folder) => !folder.available) && (
          <p role="status" className={styles.notice}>
            Hay carpetas que no están disponibles. Sus libros reaparecerán al conectarlas.
          </p>
        )}
        {errors.length > 0 && (
          <details className={`${styles.errors} ${styles.notice}`}>
            <summary>Archivos que no se pudieron leer: {errors.length}</summary>
            <ul>
              {errors.map((error) => (
                <li key={error.path}>
                  <strong>{error.reason}</strong>
                  <br />
                  {error.path}
                </li>
              ))}
            </ul>
          </details>
        )}

        {books.length === 0 && (
          <p className={styles.notice}>Todavía no hay libros en tus carpetas.</p>
        )}
        {books.length > 0 && found.length === 0 && (
          <p className={styles.notice}>Ningún libro coincide.</p>
        )}
        {view === "shelf" && (
          <Bookcase
            entries={entries}
            plateOf={plateOf}
            piled={order !== "series"}
            count={count}
            selected={chosen?.id ?? null}
            onSelect={setSelected}
            onOpen={onOpen}
          />
        )}
        {view === "covers" && (
          <CoverGrid
            books={found}
            onOpen={onOpen}
            onEdit={(b) => setEditing(b.id)}
            onFavorite={favorite}
          />
        )}
        {view === "catalog" && (
          <Catalog
            books={found}
            onOpen={onOpen}
            onEdit={(b) => setEditing(b.id)}
            onFavorite={favorite}
          />
        )}

        <footer className={styles.bar}>
          <div className={styles.chosen} role="status" data-keeps-book>
            {view === "shelf" && chosen && (
              <>
                <span className={styles.chosenTitle}>
                  {chosen.title}
                  {!chosen.available && " · No disponible"}
                </span>
                <span>Progreso: {Math.round((chosen.progress ?? 0) * 100)} %</span>
                <progress
                  className={styles.progress}
                  value={chosen.progress ?? 0}
                  aria-label={`Progreso de ${chosen.title}`}
                />
                <button
                  type="button"
                  className="primary"
                  disabled={!chosen.available}
                  onClick={() => onOpen(chosen)}
                >
                  Leer
                </button>
                <button
                  type="button"
                  aria-pressed={chosen.favorite}
                  aria-label={`Favorito: ${chosen.title}`}
                  onClick={() => favorite(chosen)}
                >
                  {chosen.favorite ? "★" : "☆"}
                </button>
                {chosen.status !== "read" && (
                  <button
                    type="button"
                    onClick={() => void act(() => markReadBefore(chosen.id))}
                  >
                    Ya lo leí
                  </button>
                )}
                <button type="button" onClick={() => setEditing(chosen.id)}>
                  Editar
                </button>
              </>
            )}
          </div>
          {last && (
            <button
              type="button"
              className={styles.readerMode}
              aria-label={`Seguir leyendo ${last.title}`}
              onClick={() => onOpen(last)}
            >
              {last.coverPath && <img src={coverUrl(last.coverPath)} alt="" />}
              <span className={styles.resume}>
                <small>Seguir leyendo</small>
                <span>{last.title}</span>
                <span
                  className={styles.resumeBar}
                  style={{ "--done": last.progress ?? 0 } as CSSProperties}
                />
              </span>
            </button>
          )}
        </footer>
      </div>

      {edited && (
        <BookEditor
          book={edited}
          collections={collections}
          act={act}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

type ListProps = {
  books: Book[];
  onOpen: (book: Book) => void;
  onEdit: (book: Book) => void;
  onFavorite: (book: Book) => void;
};

const CELL = 144;
const CELL_GAP = 16;
const COVER_ROW = 352;

/** Covers turned slightly, like books standing face out. */
function CoverGrid({ books, onOpen, onEdit, onFavorite }: ListProps) {
  const { ref, scrollTop, width, height } = useScroller(COVER_ROW / 4, "covers");
  const columns = Math.max(1, Math.floor((width + CELL_GAP) / (CELL + CELL_GAP)));
  const rows = Math.ceil(books.length / columns);
  const { first, last } = windowRange(scrollTop, height, COVER_ROW, rows);
  return (
    <div ref={ref} className={styles.scroll}>
      <ul
        className={styles.grid}
        style={{
          gridTemplateColumns: `repeat(${columns}, ${CELL}px)`,
          gridAutoRows: COVER_ROW,
          paddingTop: first * COVER_ROW,
          paddingBottom: (rows - last) * COVER_ROW,
        }}
      >
        {books.slice(first * columns, last * columns).map((book) => (
          <BookCard
            key={book.id}
            book={book}
            onOpen={() => onOpen(book)}
            onEdit={() => onEdit(book)}
            onFavorite={() => onFavorite(book)}
          />
        ))}
      </ul>
    </div>
  );
}

const CATALOG_ROW = 40;
const date = new Intl.DateTimeFormat("es", { dateStyle: "medium" });

/** A dense table without decoration. */
function Catalog({ books, onOpen, onEdit, onFavorite }: ListProps) {
  const { ref, scrollTop, height } = useScroller(CATALOG_ROW, "catalog");
  const { first, last } = windowRange(scrollTop, height, CATALOG_ROW, books.length, 6);
  return (
    <div ref={ref} className={styles.scroll}>
      <table className={styles.catalog} aria-rowcount={books.length + 1}>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col">Título</th>
            <th scope="col">Autor</th>
            <th scope="col">Saga</th>
            <th scope="col">Formato</th>
            <th scope="col">Estado</th>
            <th scope="col">Progreso</th>
            <th scope="col">Añadido</th>
            <th scope="col">
              <span className={styles.hidden}>Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr style={{ height: first * CATALOG_ROW }} aria-hidden="true" />
          {books.slice(first, last).map((book, i) => (
            <tr
              key={book.id}
              aria-rowindex={first + i + 2}
              style={{ height: CATALOG_ROW }}
            >
              <th scope="row">
                <button
                  type="button"
                  className={styles.link}
                  disabled={!book.available}
                  onClick={() => onOpen(book)}
                >
                  {book.title}
                </button>
              </th>
              <td>{book.authors.join(", ")}</td>
              <td>
                {book.series}
                {book.series && book.seriesIndex !== null && ` · ${book.seriesIndex}`}
              </td>
              <td>{book.format.toUpperCase()}</td>
              <td>{book.available ? STATUSES[book.status] : "No disponible"}</td>
              <td>
                {book.progress === null ? "" : `${Math.round(book.progress * 100)} %`}
              </td>
              <td>{date.format(book.addedAt * 1000)}</td>
              <td className={styles.rowActions}>
                <button
                  type="button"
                  className={styles.star}
                  aria-pressed={book.favorite}
                  aria-label={`Favorito: ${book.title}`}
                  onClick={() => onFavorite(book)}
                >
                  {book.favorite ? "★" : "☆"}
                </button>
                <button
                  type="button"
                  aria-label={`Editar ${book.title}`}
                  onClick={() => onEdit(book)}
                >
                  Editar
                </button>
              </td>
            </tr>
          ))}
          <tr
            style={{ height: (books.length - last) * CATALOG_ROW }}
            aria-hidden="true"
          />
        </tbody>
      </table>
    </div>
  );
}

type CardProps = {
  book: Book;
  onOpen: () => void;
  onEdit: () => void;
  onFavorite: () => void;
};

export function BookCard({ book, onOpen, onEdit, onFavorite }: CardProps) {
  const authors = book.authors.join(", ") || "Autor desconocido";
  const percent = Math.round((book.progress ?? 0) * 100);
  return (
    <li className={styles.card}>
      <button
        type="button"
        className={styles.open}
        disabled={!book.available}
        aria-label={`Leer ${book.title}`}
        onClick={onOpen}
      >
        {/* A real volume: cover, the page edges on its right and the shadow it casts. */}
        <span
          className={styles.volume}
          style={
            {
              "--binding": binding(book.id, null).color,
              "--thick": `${10 + Math.round(noise(book.id, 4) * 14)}px`,
            } as CSSProperties
          }
        >
          {book.coverPath ? (
            <img
              className={styles.cover}
              src={coverUrl(book.coverPath)}
              alt=""
              loading="lazy"
            />
          ) : (
            <span className={`${styles.cover} ${styles.binding}`} aria-hidden="true">
              <span>{book.title}</span>
              <small>{authors}</small>
            </span>
          )}
          <span className={styles.edges} />
        </span>
      </button>
      <div className={styles.cardActions}>
        <button
          type="button"
          className={styles.star}
          aria-pressed={book.favorite}
          aria-label={`Favorito: ${book.title}`}
          onClick={onFavorite}
        >
          {book.favorite ? "★" : "☆"}
        </button>
        <button type="button" onClick={onEdit} aria-label={`Editar ${book.title}`}>
          Editar
        </button>
      </div>
      <h3 className={styles.title} title={book.title}>
        {book.title}
      </h3>
      <p className={styles.detail}>{authors}</p>
      {book.series && (
        <p className={styles.detail}>
          {book.series}
          {book.seriesIndex !== null && ` · ${book.seriesIndex}`}
        </p>
      )}
      {book.rating > 0 && (
        <p className={styles.detail} aria-label={`${book.rating} de 5 estrellas`}>
          {"★".repeat(book.rating)}
        </p>
      )}
      {book.status === "reading" && <p className={styles.badge}>Leyendo · {percent} %</p>}
      {(book.status === "read" || book.status === "abandoned") && (
        <p className={styles.badge}>{STATUSES[book.status]}</p>
      )}
      {!book.available && <p className={styles.badge}>No disponible</p>}
      {book.copies > 1 && <p className={styles.badge}>{book.copies} copias</p>}
    </li>
  );
}
