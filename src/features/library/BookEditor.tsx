import { useEffect, useRef, useState } from "react";
import {
  bookDetails,
  chooseCover,
  coverUrl,
  editBook,
  markReadBefore,
  resetCover,
  restoreOriginal,
  setFavorite,
  setInCollection,
  setRating,
  setStatus,
  STATUSES,
  type Book,
  type Collection,
  type Metadata,
  type Status,
} from "./api";
import styles from "./LibraryScreen.module.css";
import { Stars } from "./Stars";

type Form = Record<
  | "title"
  | "authors"
  | "subjects"
  | "series"
  | "seriesIndex"
  | "description"
  | "language"
  | "publisher"
  | "published"
  | "isbn",
  string
>;

const toForm = (meta: Metadata): Form => ({
  title: meta.title,
  authors: meta.authors.map((a) => a.name).join("\n"),
  subjects: meta.subjects.join(", "),
  series: meta.series ?? "",
  seriesIndex: meta.seriesIndex?.toString() ?? "",
  description: meta.description ?? "",
  language: meta.language ?? "",
  publisher: meta.publisher ?? "",
  published: meta.published ?? "",
  isbn: meta.isbn ?? "",
});

export function toMeta(form: Form): Metadata {
  const text = (value: string) => value.trim() || null;
  const index = form.seriesIndex.trim().replace(",", ".");
  const seriesIndex = index ? Number(index) : null;
  if (seriesIndex !== null && !Number.isFinite(seriesIndex)) {
    throw new Error("El número en la saga no es válido.");
  }
  return {
    title: form.title,
    authors: form.authors
      .split("\n")
      .map((name) => ({ name: name.trim(), fileAs: null }))
      .filter((a) => a.name),
    subjects: form.subjects
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean),
    series: text(form.series),
    seriesIndex,
    description: text(form.description),
    language: text(form.language),
    publisher: text(form.publisher),
    published: text(form.published),
    isbn: text(form.isbn),
  };
}

type Props = {
  book: Book;
  collections: Collection[];
  /** Runs a change to the library and reloads it. */
  act: (action: () => Promise<void>) => Promise<boolean>;
  onClose: () => void;
};

export function BookEditor({ book, collections, act, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  const [writable, setWritable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    bookDetails(book.id).then(
      (details) => {
        setForm(toForm(details.meta));
        setHasBackup(details.hasBackup);
        setWritable(details.writable);
      },
      (reason: unknown) => setError(String(reason)),
    );
  }, [book.id]);

  const write = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof Form, label: string, long = false) =>
    form && (
      <label className={styles.field}>
        {label}
        {long ? (
          <textarea
            rows={key === "description" ? 5 : 3}
            value={form[key]}
            onChange={(event) => setForm({ ...form, [key]: event.target.value })}
          />
        ) : (
          <input
            value={form[key]}
            onChange={(event) => setForm({ ...form, [key]: event.target.value })}
          />
        )}
      </label>
    );

  return (
    <dialog
      ref={dialog}
      className={styles.editor}
      onClose={onClose}
      aria-label="Editar libro"
    >
      <h2>{book.title}</h2>

      <fieldset>
        <legend>Tu lectura</legend>
        <p className={styles.hint}>Solo en Papyrus; no cambia el archivo.</p>
        <label className={styles.field}>
          Estado
          <select
            value={book.status}
            onChange={(event) =>
              void act(() => setStatus(book.id, event.target.value as Status))
            }
          >
            {Object.entries(STATUSES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void act(() => markReadBefore(book.id))}>
          Ya lo leí antes
        </button>
        <p className={styles.hint}>
          Lo marca como leído sin contarlo en los libros terminados este año.
        </p>
        <label>
          <input
            type="checkbox"
            checked={book.favorite}
            onChange={(event) =>
              void act(() => setFavorite(book.id, event.target.checked))
            }
          />{" "}
          Favorito
        </label>
        <Stars
          value={book.rating}
          onChange={(rating) => void act(() => setRating(book.id, rating))}
        />
        {collections.map((collection) => (
          <label key={collection.id}>
            <input
              type="checkbox"
              checked={book.collections.includes(collection.id)}
              onChange={(event) =>
                void act(() =>
                  setInCollection(collection.id, book.id, event.target.checked),
                )
              }
            />{" "}
            {collection.name}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>Portada</legend>
        <p className={styles.hint}>Solo en Papyrus; no cambia el archivo.</p>
        <div className={styles.coverRow}>
          {book.coverPath && <img src={coverUrl(book.coverPath)} alt="Portada actual" />}
          <button type="button" onClick={() => void act(() => chooseCover(book.id))}>
            Cambiar portada…
          </button>
          <button type="button" onClick={() => void act(() => resetCover(book.id))}>
            Usar la del archivo
          </button>
        </div>
      </fieldset>

      {form ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void write(() => editBook(book.id, toMeta(form)));
          }}
        >
          <fieldset disabled={busy}>
            <legend>Datos del libro</legend>
            {writable && (
              <p className={styles.hint}>
                Se guardan dentro del archivo {book.format.toUpperCase()}, para que otras
                apps los vean. La primera vez se guarda una copia del original.
              </p>
            )}
            {field("title", "Título")}
            {field("authors", "Autores (uno por línea)", true)}
            {field("subjects", "Géneros y etiquetas (separados por comas)")}
            <div className={styles.pair}>
              {field("series", "Saga")}
              {field("seriesIndex", "Número")}
            </div>
            {field("description", "Descripción", true)}
            <div className={styles.pair}>
              {field("language", "Idioma")}
              {field("published", "Fecha")}
            </div>
            <div className={styles.pair}>
              {field("publisher", "Editorial")}
              {field("isbn", "ISBN")}
            </div>
          </fieldset>
          {!writable && (
            <p className={styles.hint} role="note">
              Este formato ({book.format.toUpperCase()}) no guarda datos dentro del
              archivo: los cambios se quedan en Papyrus y otras apps no los verán.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={styles.actions}>
            {hasBackup &&
              (confirmRestore ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void write(() => restoreOriginal(book.id))}
                >
                  Sí, volver al original
                </button>
              ) : (
                <button type="button" onClick={() => setConfirmRestore(true)}>
                  Restaurar original…
                </button>
              ))}
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancelar
            </button>
            <button type="submit" className="primary" disabled={busy || !book.available}>
              {busy
                ? "Guardando…"
                : writable
                  ? "Guardar en el archivo"
                  : "Guardar en Papyrus"}
            </button>
          </div>
          {!book.available && <p>El archivo no está disponible; no se puede cambiar.</p>}
        </form>
      ) : (
        error && <p role="alert">{error}</p>
      )}
    </dialog>
  );
}
