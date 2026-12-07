import type { ThemeChoice } from "../../themes/theme";
import type { Library } from "../library/api";
import { AuthorsScreen, CollectionsScreen } from "../library/Organize";
import type { Filter } from "../library/search";
import { DataSettings } from "./DataSettings";
import { SiteSettings } from "./SiteSettings";
import styles from "./SettingsScreen.module.css";
import { Stats } from "./Stats";

const THEMES: Record<ThemeChoice, string> = {
  day: "Sala de día",
  night: "Sala nocturna",
  auto: "Según la hora",
};

type Props = {
  theme: ThemeChoice;
  library: Library | null;
  act: (action: () => Promise<void>) => Promise<boolean>;
  onFilter: (filter: Filter) => void;
  onThemeChange: (theme: ThemeChoice) => void;
  onAddFolder: () => void;
  onRemoveFolder: (id: number) => void;
  onRescan: () => void;
};

export function SettingsScreen({
  theme,
  library,
  act,
  onFilter,
  onThemeChange,
  onAddFolder,
  onRemoveFolder,
  onRescan,
}: Props) {
  const folders = library?.folders ?? [];
  return (
    <section className={styles.settings}>
      <h3>Tu lectura</h3>
      <Stats />
      <fieldset>
        <legend>Tema</legend>
        {(Object.keys(THEMES) as ThemeChoice[]).map((id) => (
          <label key={id}>
            <input
              type="radio"
              name="theme"
              checked={theme === id}
              onChange={() => onThemeChange(id)}
            />{" "}
            {THEMES[id]}{" "}
          </label>
        ))}
      </fieldset>
      <h3>Carpetas de libros</h3>
      <p>Quitar una carpeta de la biblioteca no borra ningún archivo.</p>
      <ul>
        {folders.map((folder) => (
          <li key={folder.id}>
            {folder.path}
            {!folder.available && " (no disponible)"}{" "}
            <button
              type="button"
              aria-label={`Quitar ${folder.path}`}
              onClick={() => onRemoveFolder(folder.id)}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="primary" onClick={onAddFolder}>
        Añadir carpeta
      </button>{" "}
      <button type="button" onClick={onRescan}>
        Volver a escanear
      </button>
      <SiteSettings act={act} />
      {library && (
        <>
          <h3>Colecciones</h3>
          <CollectionsScreen library={library} act={act} onFilter={onFilter} />
          <h3>Autores</h3>
          <AuthorsScreen authors={library.authors} act={act} onFilter={onFilter} />
        </>
      )}
      <DataSettings act={act} />
    </section>
  );
}
