import { useEffect, useRef, useState, type RefObject } from "react";
import { openBook, type Book } from "../library/api";
import { findAll } from "./find";
import { pdfText, type Excerpt, type FoliateView } from "./foliate";
import styles from "./ReaderScreen.module.css";

/** A search stops here: past this, a longer query is what helps. */
const LIMIT = 300;

type Hit = { target: string | number; excerpt: Excerpt };
type Group = { label: string; hits: Hit[] };

type Props = {
  book: Book;
  view: RefObject<FoliateView | null>;
  onGo: (target: string | number) => void;
};

/** Search inside the open book. */
export function SearchPanel({ book, view, onGo }: Props) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  /** Each search takes a number; an older one stops when it sees a newer. */
  const run = useRef({ n: 0 });

  useEffect(() => {
    const reader = view.current;
    const searches = run.current;
    return () => {
      searches.n++;
      reader?.clearSearch();
    };
  }, [view]);

  const search = async () => {
    const reader = view.current;
    const wanted = query.trim();
    if (!reader || wanted.length < 2) return;
    const mine = ++run.current.n;
    let count = 0;
    setGroups([]);
    setDone(false);
    setProgress(0);
    const add = (group: Group) => {
      count += group.hits.length;
      setGroups((all) => [...all, group]);
    };
    try {
      if (book.format === "pdf") {
        for await (const page of pdfText(await openBook(book.id))) {
          if (run.current.n !== mine || count >= LIMIT) break;
          setProgress((page.index + 1) / page.pages);
          const hits = findAll(page.text, wanted).map((excerpt) => ({
            target: page.index,
            excerpt,
          }));
          if (hits.length) add({ label: `Página ${page.index + 1}`, hits });
        }
      } else {
        for await (const result of reader.search({ query: wanted })) {
          if (run.current.n !== mine || count >= LIMIT) break;
          if (result === "done") break;
          if ("progress" in result) setProgress(result.progress);
          else
            add({
              label: result.label,
              hits: result.subitems.map(({ cfi, excerpt }) => ({
                target: cfi,
                excerpt,
              })),
            });
        }
      }
    } catch (error) {
      console.warn("La búsqueda falló:", error);
    }
    if (run.current.n === mine) {
      setProgress(null);
      setDone(true);
    }
  };

  const total = groups.reduce((sum, g) => sum + g.hits.length, 0);

  return (
    <aside className={styles.side} aria-label="Buscar en el libro">
      <form
        className={styles.row}
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <input
          type="search"
          autoFocus
          aria-label="Texto que buscar"
          placeholder="Buscar en el libro"
          maxLength={100}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" disabled={query.trim().length < 2}>
          Buscar
        </button>
      </form>
      {progress !== null && <progress max={1} value={progress} aria-label="Buscando" />}
      <p role="status" className={styles.hint}>
        {done && total === 0 && "No aparece en el libro."}
        {total > 0 &&
          `${total >= LIMIT ? `Primeros ${total}` : total} ${total === 1 ? "resultado" : "resultados"}`}
      </p>
      {groups.map((group, g) => (
        <section key={g}>
          {group.label && <h2 className={styles.chapter}>{group.label}</h2>}
          <ul className={styles.entries}>
            {group.hits.map((hit, i) => (
              <li key={i}>
                <button type="button" onClick={() => onGo(hit.target)}>
                  {hit.excerpt.pre}
                  <mark>{hit.excerpt.match}</mark>
                  {hit.excerpt.post}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}
