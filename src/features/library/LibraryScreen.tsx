import { useMemo, useState } from "react";
import {
  coverUrl,
  setFavorite,
  STATUSES,
  type Book,
  type Library,
  type Status,
} from "./api";
import { Bookcase, Room } from "./Bookcase";
import { BookEditor } from "./BookEditor";
import styles from "./LibraryScreen.module.css";
import { genres, ORDERS, searchBooks, type Filter, type Order } from "./search";
import { windowRange } from "./shelf";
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
  onFilter: (filter: Filter) => void;
  onAddFolder: () => void;
  onOpen: (book: Book) => void;
  act: (action: () => Promise<void>) => Promise<boolean>;
};

export function LibraryScreen({
  library,
  query,
  filter,
  onFilter,
  onAddFolder,
  onOpen,
  act,
}: Props) {
  const { books, folders, errors, authors, collections } = library;
  const [order, setOrder] = useState<Order>("title");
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
  const edited = books.find((b) => b.id === editing);
  const chosen = found.find((b) => b.id === selected);
  const last = books
    .filter((b) => b.available && b.lastRead !== null)
    .sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0))[0];

  if (folders.length === 0) {
    return (
      <section className={styles.empty}>
        <h2>Tus estanterías están vacías</h2>
        <p>Elige la carpeta donde guardas tus libros. Papyrus no borrará nada.</p>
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

  return (
    <section
      aria-label="Libros"
      className={`${styles.library} ${view === "shelf" ? styles.scene : ""}`}
    >
      {view === "shelf" && (
        <>
          <Room />
          <div className={styles.table} aria-hidden="true" />
        </>
      )}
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

      <div className={styles.filters} role="group" aria-label="Filtros">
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
        {filter.author && (
          <button type="button" onClick={() => pick("author", undefined)}>
            Autor: {filter.author} ✕
          </button>
        )}
        <select
          aria-label="Estado"
          value={filter.status ?? ""}
          onChange={(e) =>
            pick("status", (e.target.value || undefined) as Status | undefined)
          }
        >
          <option value="">Todos los estados</option>
          {Object.entries(STATUSES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Género"
          value={filter.genre ?? ""}
          onChange={(e) => pick("genre", e.target.value || undefined)}
        >
          <option value="">Todos los géneros</option>
          {genres(books).map(([genre, count]) => (
            <option key={genre} value={genre}>
              {genre} ({count})
            </option>
          ))}
        </select>
        <select
          aria-label="Colección"
          value={filter.collection ?? ""}
          onChange={(e) =>
            pick("collection", e.target.value ? Number(e.target.value) : undefined)
          }
        >
          <option value="">Todas las colecciones</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={!!filter.favorites}
            onChange={(e) => pick("favorites", e.target.checked || undefined)}
          />{" "}
          Favoritos
        </label>
        <select
          aria-label="Ordenar por"
          value={order}
          onChange={(e) => setOrder(e.target.value as Order)}
        >
          {Object.entries(ORDERS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {books.length === 0 && (
        <p className={styles.notice}>Todavía no hay libros EPUB en tus carpetas.</p>
      )}
      {books.length > 0 && found.length === 0 && (
        <p className={styles.notice}>Ningún libro coincide.</p>
      )}
      {view === "shelf" && (
        <Bookcase
          books={found}
          order={order}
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
        <div className={styles.chosen} role="status">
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
            aria-label={`Modo lector: seguir con ${last.title}`}
            onClick={() => onOpen(last)}
          >
            {last.coverPath && <img src={coverUrl(last.coverPath)} alt="" />}
            Modo lector
          </button>
        )}
      </footer>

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
  const { ref, scrollTop, width, height } = useScroller(COVER_ROW / 4);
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
  const { ref, scrollTop, height } = useScroller(CATALOG_ROW);
  const { first, last } = windowRange(scrollTop, height, CATALOG_ROW, books.length, 6);
  return (
    <div ref={ref} className={styles.scroll}>
      <table className={styles.catalog} aria-rowcount={books.length + 1}>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col">Título</th>
            <th scope="col">Autor</th>
            <th scope="col">Saga</th>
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
        {book.coverPath ? (
          <img
            className={styles.cover}
            src={coverUrl(book.coverPath)}
            alt=""
            loading="lazy"
          />
        ) : (
          // Generated binding; the hue is stable for each book.
          <div
            className={`${styles.cover} ${styles.binding}`}
            style={{ backgroundColor: `hsl(${(book.id * 47) % 360} 35% 24%)` }}
            aria-hidden="true"
          >
            <span>{book.title}</span>
            <small>{authors}</small>
          </div>
        )}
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
      {book.status === "reading" && <p className={styles.badge}>Leyendo · {percent} %</p>}
      {(book.status === "read" || book.status === "abandoned") && (
        <p className={styles.badge}>{STATUSES[book.status]}</p>
      )}
      {!book.available && <p className={styles.badge}>No disponible</p>}
      {book.copies > 1 && <p className={styles.badge}>{book.copies} copias</p>}
    </li>
  );
}
