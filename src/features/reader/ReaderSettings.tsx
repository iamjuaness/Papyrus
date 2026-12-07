import { useState } from "react";
import { ANIMATIONS, type Animation } from "./pageTurn";
import {
  DEFAULTS,
  FONT_LABELS,
  loadProfiles,
  PAPERS,
  saveProfiles,
  SPEEDS,
  ZOOMS,
  type Font,
  type Paper,
  type Prefs,
  type Speed,
} from "./prefs";
import { AMBIENTS, type Ambient } from "./sound";
import styles from "./ReaderScreen.module.css";

type Props = {
  prefs: Prefs;
  /** PDF files and comics are fixed pages: text settings do not apply to them. */
  fixed: boolean;
  pdf: boolean;
  onChange: (prefs: Prefs) => void;
};

export function ReaderSettings({ prefs, fixed, pdf, onChange }: Props) {
  const [profiles, setProfiles] = useState(loadProfiles);
  const [name, setName] = useState("");
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) =>
    onChange({ ...prefs, [key]: value });
  const storeProfiles = (next: Record<string, Prefs>) => {
    saveProfiles(next);
    setProfiles(next);
  };

  const range = (
    key:
      | "grain"
      | "warmth"
      | "dim"
      | "size"
      | "lineHeight"
      | "margin"
      | "lineLength"
      | "volume",
    label: string,
    min: number,
    max: number,
    step: number,
    shown: string,
  ) => (
    <label>
      <span>
        {label} <output>{shown}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={prefs[key]}
        onChange={(event) => set(key, Number(event.target.value))}
      />
    </label>
  );

  const check = (
    key:
      "justify" | "hyphenate" | "pageSound" | "ruler" | "breaks" | "onePage" | "invert",
    label: string,
  ) => (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={prefs[key]}
        onChange={(event) => set(key, event.target.checked)}
      />{" "}
      {label}
    </label>
  );

  return (
    <aside className={styles.settings} aria-label="Ajustes de lectura">
      <fieldset>
        <legend>Perfil</legend>
        <select
          aria-label="Aplicar perfil"
          value=""
          disabled={Object.keys(profiles).length === 0}
          onChange={(event) => {
            const picked = profiles[event.target.value];
            if (picked) {
              setName(event.target.value);
              onChange(picked);
            }
          }}
        >
          <option value="">Aplicar un perfil…</option>
          {Object.keys(profiles).map((profile) => (
            <option key={profile} value={profile}>
              {profile}
            </option>
          ))}
        </select>
        <div className={styles.row}>
          <input
            aria-label="Nombre del perfil"
            placeholder="Nombre"
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => storeProfiles({ ...profiles, [name.trim()]: prefs })}
          >
            Guardar
          </button>
          <button
            type="button"
            disabled={!(name.trim() in profiles)}
            onClick={() => {
              const next = { ...profiles };
              delete next[name.trim()];
              storeProfiles(next);
            }}
          >
            Borrar
          </button>
        </div>
      </fieldset>

      <fieldset>
        <legend>Papel</legend>
        <select
          aria-label="Papel"
          value={prefs.paper}
          onChange={(event) => set("paper", event.target.value as Paper)}
        >
          {Object.entries(PAPERS).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {range("grain", "Grano", 0, 100, 5, `${prefs.grain} %`)}
        {range("warmth", "Calidez", 0, 100, 5, `${prefs.warmth} %`)}
        {range("dim", "Atenuación", 0, 100, 5, `${prefs.dim} %`)}
      </fieldset>

      {fixed ? (
        <fieldset>
          <legend>Página</legend>
          <label>
            <span>Zoom</span>
            <select
              value={prefs.zoom}
              onChange={(event) => set("zoom", Number(event.target.value))}
            >
              {ZOOMS.map((zoom) => (
                <option key={zoom} value={zoom}>
                  {zoom === 1 ? "Ajustar a la ventana" : `${zoom * 100} %`}
                </option>
              ))}
            </select>
          </label>
          {pdf && check("onePage", "Una página a la vez")}
          {check("invert", "Negativo con papel oscuro")}
        </fieldset>
      ) : (
        <>
          <fieldset>
            <legend>Texto</legend>
            <select
              aria-label="Tipografía"
              value={prefs.font}
              onChange={(event) => set("font", event.target.value as Font)}
            >
              {FONT_LABELS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {range("size", "Tamaño", 70, 200, 5, `${prefs.size} %`)}
            {range(
              "lineHeight",
              "Interlineado",
              1.1,
              2.2,
              0.05,
              prefs.lineHeight.toFixed(2),
            )}
            {range("margin", "Márgenes", 0, 120, 4, `${prefs.margin} px`)}
            {range(
              "lineLength",
              "Ancho de línea",
              40,
              100,
              1,
              `${prefs.lineLength} letras`,
            )}
            {check("justify", "Justificar")}
            {check("hyphenate", "Guionado según el idioma")}
          </fieldset>
        </>
      )}

      <fieldset>
        <legend>Páginas</legend>
        <label>
          <span>Lectura</span>
          <select
            value={prefs.flow}
            onChange={(event) => set("flow", event.target.value as Prefs["flow"])}
          >
            <option value="paginated">Paginado</option>
            <option value="scrolled">Desplazamiento</option>
          </select>
        </label>
        <label>
          <span>Pasar página</span>
          <select
            value={prefs.animation}
            disabled={prefs.flow === "scrolled"}
            onChange={(event) => set("animation", event.target.value as Animation)}
          >
            {ANIMATIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Velocidad</span>
          <select
            value={prefs.speed}
            disabled={
              prefs.flow === "scrolled" || !["leaf", "fade"].includes(prefs.animation)
            }
            onChange={(event) => set("speed", event.target.value as Speed)}
          >
            {Object.entries(SPEEDS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Sonido y ayudas</legend>
        <label>
          <span>Ambiente</span>
          <select
            value={prefs.ambient}
            onChange={(event) => set("ambient", event.target.value as Ambient)}
          >
            {Object.entries(AMBIENTS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {check("pageSound", "Sonido al pasar página")}
        {(prefs.pageSound || prefs.ambient !== "off") &&
          range("volume", "Volumen", 0, 100, 5, `${prefs.volume} %`)}
        {check("ruler", "Regla de lectura")}
        {check("breaks", "Descanso visual cada 20 minutos")}
      </fieldset>

      <button type="button" onClick={() => onChange(DEFAULTS)}>
        Restablecer
      </button>
    </aside>
  );
}
