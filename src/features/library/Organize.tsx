import { useState } from "react";
import {
  createCollection,
  deleteCollection,
  mergeAuthors,
  setAuthorSort,
  type Author,
  type Library,
} from "./api";
import styles from "./LibraryScreen.module.css";
import type { Filter } from "./search";

type Act = (action: () => Promise<void>) => Promise<boolean>;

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
        (Â«J. CortÃ¡zarÂ» y Â«Julio CortÃ¡zarÂ»); se recuerda al volver a escanear.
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
          <option value="">â€”</option>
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
            Unir en Â«{target.name}Â»
          </button>
        )}
      </td>
    </tr>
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
          aria-label="Nombre de la colecciÃ³n"
          placeholder="Nueva colecciÃ³n"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.trim()}>
          Crear
        </button>
      </form>
      <p className={styles.hint}>
        AÃ±ade libros a una colecciÃ³n desde Â«EditarÂ» en cada libro.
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
                SÃ­, borrar la colecciÃ³n (los libros se quedan)
              </button>
            ) : (
              <button type="button" onClick={() => setDeleting(collection.id)}>
                Borrarâ€¦
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
