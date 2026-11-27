import { coverUrl, type Book, type Library } from "./api";
import styles from "./LibraryScreen.module.css";
import { searchBooks } from "./search";

type Props = {
  library: Library;
  query: string;
  onAddFolder: () => void;
  onOpen: (book: Book) => void;
};

export function LibraryScreen({ library, query, onAddFolder, onOpen }: Props) {
  const { books, folders, errors } = library;
  const found = searchBooks(books, query);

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
      {books.length === 0 && <p>Todavía no hay libros EPUB en tus carpetas.</p>}
      {books.length > 0 && found.length === 0 && <p>Sin resultados para «{query}».</p>}
      <ul className={styles.grid}>
        {found.map((book) => (
          <BookCard key={book.id} book={book} onOpen={() => onOpen(book)} />
        ))}
      </ul>
    </section>
  );
}

function BookCard({ book, onOpen }: { book: Book; onOpen: () => void }) {
  const authors = book.authors.join(", ") || "Autor desconocido";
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
      {!book.available && <p className={styles.badge}>No disponible</p>}
      {book.copies > 1 && <p className={styles.badge}>{book.copies} copias</p>}
    </li>
  );
}
