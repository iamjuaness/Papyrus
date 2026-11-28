import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import styles from "./App.module.css";
import type { Book } from "./features/library/api";
import { LibraryScreen } from "./features/library/LibraryScreen";
import { ReaderScreen } from "./features/reader/ReaderScreen";
import { useLibrary } from "./features/library/useLibrary";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { initialTheme, resolveTheme } from "./themes/theme";

/** Sections that arrive with organization in 0.5. */
const COMING_SOON = ["Categorías", "Autores", "Favoritos"];

export default function App() {
  const [screen, setScreen] = useState<"library" | "settings">("library");
  const [menuOpen, setMenuOpen] = useState(true);
  const [query, setQuery] = useState("");
  const { library, error, addFolder, removeFolder, rescan } = useLibrary();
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
            setScreen("library");
          }}
        />
      </header>
      <div className={styles.body}>
        {menuOpen && (
          <nav className={styles.nav} aria-label="Secciones">
            <button
              type="button"
              className={styles.navButton}
              aria-current={screen === "library" ? "page" : undefined}
              onClick={() => setScreen("library")}
            >
              Biblioteca
            </button>
            {COMING_SOON.map((name) => (
              <button key={name} type="button" className={styles.navButton} disabled>
                {name} <small>pronto</small>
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
          {library && screen === "library" && (
            <LibraryScreen
              library={library}
              query={query}
              onAddFolder={addFolder}
              onOpen={setReading}
            />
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
