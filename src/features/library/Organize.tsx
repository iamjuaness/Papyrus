import { useState } from "react";
import {
  createCollection,
  deleteCollection,
  mergeAuthors,
  setAuthorSort,
  STATUSES,
  type Author,
  type Book,
  type Library,
} from "./api";
import styles from "./LibraryScreen.module.css";
import { genres, groupSeries, type Filter } from "./search";

type Act = (action: () => Promise<void>) => Promise<boolean>;

export function SeriesScreen({
  books,
  onOpen,
}: {
  books: Book[];
  onOpen: (b: Book) => void;
}) {
  const series = groupSeries(books);
  if (series.length === 0) {
    return <p>Ningún libro tiene saga todavía. Puedes indicarla al editar un libro.</p>;
  }
  return (
    <section aria-label="Sagas" className={styles.list}>
      {series.map((saga) => (
        <article key={saga.name} className={styles.saga}>
          <h2>{saga.name}</h2>
          <p className={styles.detail}>
            {saga.books.length} {saga.books.length === 1 ? "libro" : "libros"} · leído{" "}
            {Math.round(saga.progress * 100)} %
          </p>
          <progress
            max={1}
            value={saga.progress}
            aria-label={`Progreso de ${saga.name}`}
          />
          {saga.missing.length > 0 && (
            <p className={styles.gap} role="note">
              Te {saga.missing.length === 1 ? "falta el tomo" : "faltan los tomos"}{" "}
              {saga.missing.join(", ")}
            </p>
          )}
          <ol>
            {saga.books.map((book) => (
              <li key={book.id}>
                <span className={styles.index}>{book.seriesIndex ?? "–"}</span>
                <button
                  type="button"
                  className={styles.link}
                  disabled={!book.available}
                  onClick={() => onOpen(book)}
                >
                  {book.title}
                </button>
                {book.status !== "unread" && (
                  <small className={styles.detail}> · {STATUSES[book.status]}</small>
                )}
              </li>
            ))}
          </ol>
        </article>
      ))}
    </section>
  );
}

export function AuthorsScreen({
  authors,
  act,
  onFilter,
}: {
  authors: Author[];
  act: Act;
  onFilter: (filter: Filter) => void;
}) {
  return (
    <section aria-label="Autores">
      <p className={styles.hint}>
        El nombre ordenable decide el orden por autor. Fusionar une variantes de un nombre
        («J. Cortázar» y «Julio Cortázar»); se recuerda al volver a escanear.
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Autor</th>
            <th>Ordenar como</th>
            <th>Libros</th>
            <th>Fusionar con</th>
          </tr>
        </thead>
        <tbody>
          {authors.map((author) => (
            <AuthorRow
              key={author.id}
              author={author}
              others={authors.filter((a) => a.id !== author.id)}
              act={act}
              onFilter={onFilter}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function AuthorRow({
  author,
  others,
  act,
  onFilter,
}: {
  author: Author;
  others: Author[];
  act: Act;
  onFilter: (filter: Filter) => void;
}) {
  const [sortName, setSortName] = useState(author.sortName);
  const [into, setInto] = useState("");
  const saveSort = () => {
    if (sortName.trim() && sortName !== author.sortName) {
      void act(() => setAuthorSort(author.id, sortName));
    }
  };
  const target = others.find((a) => a.id === Number(into));
  return (
    <tr>
      <td>
        <button
          type="button"
          className={styles.link}
          onClick={() => onFilter({ author: author.name })}
        >
          {author.name}
        </button>
      </td>
      <td>
        <input
          aria-label={`Nombre ordenable de ${author.name}`}
          value={sortName}
          onChange={(e) => setSortName(e.target.value)}
          onBlur={saveSort}
          onKeyDown={(e) => e.key === "Enter" && saveSort()}
        />
      </td>
      <td>{author.books}</td>
      <td>
        <select
          aria-label={`Fusionar ${author.name} con`}
          value={into}
          onChange={(e) => setInto(e.target.value)}
        >
          <option value="">—</option>
          {others.map((other) => (
            <option key={other.id} value={other.id}>
              {other.name}
            </option>
          ))}
        </select>{" "}
        {target && (
          <button
            type="button"
            onClick={() => void act(() => mergeAuthors(author.id, target.id))}
          >
            Unir en «{target.name}»
          </button>
        )}
      </td>
    </tr>
  );
}

export function GenresScreen({
  books,
  onFilter,
}: {
  books: Book[];
  onFilter: (filter: Filter) => void;
}) {
  const list = genres(books);
  if (list.length === 0) {
    return (
      <p>Ningún libro tiene géneros o etiquetas. Puedes añadirlos al editar un libro.</p>
    );
  }
  return (
    <ul aria-label="Categorías" className={styles.chips}>
      {list.map(([genre, count]) => (
        <li key={genre}>
          <button type="button" onClick={() => onFilter({ genre })}>
            {genre} <small>{count}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CollectionsScreen({
  library,
  act,
  onFilter,
}: {
  library: Library;
  act: Act;
  onFilter: (filter: Filter) => void;
}) {
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<number | null>(null);
  return (
    <section aria-label="Colecciones">
      <form
        className={styles.filters}
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => createCollection(name)).then((ok) => ok && setName(""));
        }}
      >
        <input
          aria-label="Nombre de la colección"
          placeholder="Nueva colección"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.trim()}>
          Crear
        </button>
      </form>
      <p className={styles.hint}>
        Añade libros a una colección desde «Editar» en cada libro.
      </p>
      <ul className={styles.list}>
        {library.collections.map((collection) => (
          <li key={collection.id}>
            <button
              type="button"
              className={styles.link}
              onClick={() => onFilter({ collection: collection.id })}
            >
              {collection.name}
            </button>{" "}
            <small className={styles.detail}>{collection.books} libros</small>{" "}
            {deleting === collection.id ? (
              <button
                type="button"
                onClick={() => void act(() => deleteCollection(collection.id))}
              >
                Sí, borrar la colección (los libros se quedan)
              </button>
            ) : (
              <button type="button" onClick={() => setDeleting(collection.id)}>
                Borrar…
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
