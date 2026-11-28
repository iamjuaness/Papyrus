import { useState } from "react";
import {
  coverUrl,
  setFavorite,
  STATUSES,
  type Book,
  type Library,
  type Status,
} from "./api";
import { BookEditor } from "./BookEditor";
import styles from "./LibraryScreen.module.css";
import { genres, ORDERS, searchBooks, type Filter, type Order } from "./search";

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
  const [editing, setEditing] = useState<number | null>(null);
  const sortNames = new Map(authors.map((a) => [a.name, a.sortName]));
  const found = searchBooks(books, query, filter, order, sortNames);
  const edited = books.find((b) => b.id === editing);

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

  return (
    <section aria-label="Libros">
      {folders.some((folder) => !folder.available) && (
        <p role="status">
          Hay carpetas que no están disponibles. Sus libros reaparecerán al conectarlas.
        </p>
      )}
      {errors.length > 0 && (
        <details className={styles.errors}>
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

      {books.length === 0 && <p>Todavía no hay libros EPUB en tus carpetas.</p>}
      {books.length > 0 && found.length === 0 && <p>Ningún libro coincide.</p>}
      <ul className={styles.grid}>
        {found.map((book) => (
          <BookCard
            key={book.id}
            book={book}
            onOpen={() => onOpen(book)}
            onEdit={() => setEditing(book.id)}
            onFavorite={() => void act(() => setFavorite(book.id, !book.favorite))}
          />
        ))}
      </ul>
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
