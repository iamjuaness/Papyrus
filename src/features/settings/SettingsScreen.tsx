import type { Theme } from "../../themes/theme";

const THEMES: Record<Theme, string> = {
  day: "Sala de día",
  night: "Sala nocturna",
};

type Props = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
};

export function SettingsScreen({ theme, onThemeChange }: Props) {
  return (
    <section>
      <h1>Ajustes</h1>
      <fieldset>
        <legend>Tema</legend>
        {(Object.keys(THEMES) as Theme[]).map((id) => (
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
    </section>
  );
}
