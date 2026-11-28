import type { ThemeChoice } from "../../themes/theme";
import type { Folder } from "../library/api";

const THEMES: Record<ThemeChoice, string> = {
  day: "Sala de día",
  night: "Sala nocturna",
  auto: "Según la hora",
};

type Props = {
  theme: ThemeChoice;
  folders: Folder[];
  onThemeChange: (theme: ThemeChoice) => void;
  onAddFolder: () => void;
  onRemoveFolder: (id: number) => void;
  onRescan: () => void;
};

export function SettingsScreen({
  theme,
  folders,
  onThemeChange,
  onAddFolder,
  onRemoveFolder,
  onRescan,
}: Props) {
  return (
    <section>
      <h2>Ajustes</h2>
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
    </section>
  );
}
