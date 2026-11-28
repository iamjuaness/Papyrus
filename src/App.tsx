import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import styles from "./App.module.css";
import type { Book } from "./features/library/api";
import { LibraryScreen } from "./features/library/LibraryScreen";
import {
  AuthorsScreen,
  CollectionsScreen,
  GenresScreen,
  SeriesScreen,
} from "./features/library/Organize";
import type { Filter } from "./features/library/search";
import { ReaderScreen } from "./features/reader/ReaderScreen";
import { useLibrary } from "./features/library/useLibrary";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { initialTheme, resolveTheme } from "./themes/theme";

type Screen =
  "library" | "favorites" | "series" | "authors" | "genres" | "collections" | "settings";

const SECTIONS: [Screen, string][] = [
  ["library", "Biblioteca"],
  ["series", "Sagas"],
  ["authors", "Autores"],
  ["genres", "Categorías"],
  ["collections", "Colecciones"],
  ["favorites", "Favoritos"],
];

export default function App() {
  const [screen, setScreen] = useState<Screen>("library");
  const [menuOpen, setMenuOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>({});
  const { library, error, act, addFolder, removeFolder, rescan } = useLibrary();
  const [themeChoice, setThemeChoice] = useState(() =>
    initialTheme(
      localStorage.getItem("theme"),
      matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );
  const [hour, setHour] = useState(() => new Date().getHours());
  const theme = resolveTheme(themeChoice, hour);

  const [reading, setReading] = useState<Book | null>(null);
  const closeBook = useCallback(() => setReading(null), []);

  useEffect(() => {
    const timer = window.setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (reading) return <ReaderScreen book={reading} theme={theme} onClose={closeBook} />;

  /** Sections that list books show them through the library with a filter. */
  const showBooks = (next: Filter) => {
    setFilter(next);
    setScreen(next.favorites ? "favorites" : "library");
  };
  const go = (next: Screen) => {
    if (next === "library" || next === "favorites")
      showBooks({ favorites: next === "favorites" || undefined });
    else setScreen(next);
  };

  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.menuButton}
          aria-label="Menú"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          ☰
        </button>
        <h1 className={styles.heading}>Mi biblioteca</h1>
        <input
          type="search"
          className={styles.search}
          placeholder="Buscar"
          aria-label="Buscar libros"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (screen !== "library" && screen !== "favorites") setScreen("library");
          }}
        />
      </header>
      <div className={styles.body}>
        {menuOpen && (
          <nav className={styles.nav} aria-label="Secciones">
            {SECTIONS.map(([id, name]) => (
              <button
                key={id}
                type="button"
                className={styles.navButton}
                aria-current={screen === id ? "page" : undefined}
                onClick={() => go(id)}
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              className={`${styles.navButton} ${styles.navEnd}`}
              aria-current={screen === "settings" ? "page" : undefined}
              onClick={() => setScreen("settings")}
            >
              Ajustes
            </button>
          </nav>
        )}
        <main className={styles.main}>
          {error && <p role="alert">{error}</p>}
          {library && (screen === "library" || screen === "favorites") && (
            <LibraryScreen
              library={library}
              query={query}
              filter={filter}
              onFilter={showBooks}
              onAddFolder={addFolder}
              onOpen={setReading}
              act={act}
            />
          )}
          {library && screen === "series" && (
            <SeriesScreen books={library.books} onOpen={setReading} />
          )}
          {library && screen === "authors" && (
            <AuthorsScreen authors={library.authors} act={act} onFilter={showBooks} />
          )}
          {library && screen === "genres" && (
            <GenresScreen books={library.books} onFilter={showBooks} />
          )}
          {library && screen === "collections" && (
            <CollectionsScreen library={library} act={act} onFilter={showBooks} />
          )}
          {screen === "settings" && (
            <SettingsScreen
              theme={themeChoice}
              folders={library?.folders ?? []}
              onThemeChange={(next) => {
                localStorage.setItem("theme", next);
                setThemeChoice(next);
              }}
              onAddFolder={addFolder}
              onRemoveFolder={removeFolder}
              onRescan={rescan}
            />
          )}
        </main>
      </div>
    </div>
  );
}
