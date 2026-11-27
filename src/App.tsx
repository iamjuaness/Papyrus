import { useLayoutEffect, useState } from "react";
import styles from "./App.module.css";
import { LibraryScreen } from "./features/library/LibraryScreen";
import { ReaderScreen } from "./features/reader/ReaderScreen";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { initialTheme } from "./themes/theme";

const SCREENS = {
  library: "Biblioteca",
  reader: "Lectura",
  settings: "Ajustes",
} as const;

type Screen = keyof typeof SCREENS;

export default function App() {
  const [screen, setScreen] = useState<Screen>("library");
  const [theme, setTheme] = useState(() =>
    initialTheme(
      localStorage.getItem("theme"),
      matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className={styles.shell}>
      <nav className={styles.nav} aria-label="Secciones">
        <span className={styles.brand}>Papyrus</span>
        {(Object.keys(SCREENS) as Screen[]).map((id) => (
          <button
            key={id}
            type="button"
            className={styles.navButton}
            aria-current={screen === id ? "page" : undefined}
            onClick={() => setScreen(id)}
          >
            {SCREENS[id]}
          </button>
        ))}
      </nav>
      <main className={styles.main}>
        {screen === "library" && <LibraryScreen />}
        {screen === "reader" && <ReaderScreen />}
        {screen === "settings" && (
          <SettingsScreen
            theme={theme}
            onThemeChange={(next) => {
              localStorage.setItem("theme", next);
              setTheme(next);
            }}
          />
        )}
      </main>
    </div>
  );
}
