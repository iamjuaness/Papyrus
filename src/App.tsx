import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import styles from "./App.module.css";
import type { Book } from "./features/library/api";
import { LibraryScreen } from "./features/library/LibraryScreen";
import type { Filter } from "./features/library/search";
import { ReaderScreen } from "./features/reader/ReaderScreen";
import { useLibrary } from "./features/library/useLibrary";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { initialTheme, resolveTheme } from "./themes/theme";

export default function App() {
  const [settings, setSettings] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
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

  /** Author and collection links in the settings show their books on the shelf. */
  const showBooks = (next: Filter) => {
    setFilter(next);
    setSettings(false);
  };

  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.menuButton}
          aria-label="Filtros"
          aria-expanded={filtersOpen}
          disabled={settings}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          ☰
        </button>
        <h1 className={styles.heading}>{settings ? "Ajustes" : "Mi biblioteca"}</h1>
        <div className={styles.end}>
          <input
            type="search"
            className={styles.search}
            placeholder="Buscar"
            aria-label="Buscar libros"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSettings(false);
            }}
          />
          <button
            type="button"
            className={styles.settingsButton}
            aria-pressed={settings}
            onClick={() => setSettings(!settings)}
          >
            {settings ? "← Biblioteca" : "Ajustes"}
          </button>
        </div>
      </header>
      <main className={styles.main}>
        {error && <p role="alert">{error}</p>}
        {library && !settings && (
          <LibraryScreen
            library={library}
            query={query}
            filter={filter}
            filtersOpen={filtersOpen}
            onFilter={setFilter}
            onAddFolder={addFolder}
            onOpen={setReading}
            act={act}
          />
        )}
        {settings && (
          <SettingsScreen
            theme={themeChoice}
            library={library}
            act={act}
            onFilter={showBooks}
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
  );
}
