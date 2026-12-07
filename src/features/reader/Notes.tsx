import { useState } from "react";
import type { Annotation, Color } from "../library/api";
import styles from "./ReaderScreen.module.css";

export const COLORS: Record<Color, { label: string; hex: string }> = {
  yellow: { label: "Amarillo", hex: "#f2c811" },
  green: { label: "Verde", hex: "#4cbb4c" },
  blue: { label: "Azul", hex: "#3f9fe8" },
  pink: { label: "Rosa", hex: "#ee6aa7" },
};

type MenuProps = {
  /** Screen position of the middle of the top edge of the text. */
  at: { x: number; y: number };
  annotation: Annotation;
  onSave: (annotation: Annotation) => void;
  onDelete: (annotation: Annotation) => void;
  onClose: () => void;
  /** Reads aloud from this text; absent where there is no voice. */
  onListen?: () => void;
};

/** Floats over selected or highlighted text: colors, a note, copy and delete. */
export function HighlightMenu({
  at,
  annotation,
  onSave,
  onDelete,
  onClose,
  onListen,
}: MenuProps) {
  const [writing, setWriting] = useState(annotation.note !== "");
  const [note, setNote] = useState(annotation.note);
  const color = annotation.color || "yellow";
  // Above the text, or below it near the top of the window.
  const below = at.y < 230;
  return (
    <div
      className={styles.menu}
      role="dialog"
      aria-label="Resaltado"
      data-below={below || undefined}
      style={{
        left: Math.min(Math.max(at.x, 170), window.innerWidth - 170),
        top: below ? at.y + 34 : at.y - 8,
      }}
    >
      <div className={styles.row}>
        {(Object.keys(COLORS) as Color[]).map((id) => (
          <button
            key={id}
            type="button"
            className={styles.swatch}
            style={{ background: COLORS[id].hex }}
            aria-label={`Resaltar en ${COLORS[id].label.toLowerCase()}`}
            aria-pressed={annotation.id !== 0 && annotation.color === id}
            onClick={() => onSave({ ...annotation, color: id, note })}
          />
        ))}
        <button type="button" onClick={() => setWriting(true)}>
          Nota
        </button>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(annotation.quote);
            onClose();
          }}
        >
          Copiar
        </button>
        {onListen && (
          <button type="button" onClick={onListen}>
            Escuchar desde aquí
          </button>
        )}
        {annotation.id !== 0 && (
          <button type="button" onClick={() => onDelete(annotation)}>
            Borrar
          </button>
        )}
      </div>
      {writing && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSave({ ...annotation, color, note });
          }}
        >
          <textarea
            autoFocus
            rows={3}
            aria-label="Nota"
            maxLength={10_000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <button type="submit" className="primary">
            Guardar nota
          </button>
        </form>
      )}
    </div>
  );
}

type PanelProps = {
  annotations: Annotation[];
  onGo: (cfi: string) => void;
  onSave: (annotation: Annotation) => void;
  onDelete: (annotation: Annotation) => void;
  onExport: () => void;
};

/** Every bookmark and highlight of the book, in reading order. */
export function NotesPanel({
  annotations,
  onGo,
  onSave,
  onDelete,
  onExport,
}: PanelProps) {
  const [editing, setEditing] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <aside className={styles.side} aria-label="Notas y marcadores">
      {annotations.length === 0 ? (
        <p className={styles.hint}>
          Todavía no hay nada. Selecciona texto para resaltarlo, o usa «Marcar» (Ctrl+D)
          para guardar la página.
        </p>
      ) : (
        <button type="button" onClick={onExport}>
          Exportar a Markdown
        </button>
      )}
      <ul className={styles.entries}>
        {annotations.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onGo(a.cfi)}>
              <small>
                {a.kind === "bookmark" ? "🔖 " : ""}
                {a.chapter || "Sin capítulo"} · {Math.round(a.fraction * 100)} %
              </small>
              {a.kind === "highlight" ? (
                <q style={{ borderColor: COLORS[a.color || "yellow"].hex }}>{a.quote}</q>
              ) : (
                a.quote && <span className={styles.note}>{a.quote}…</span>
              )}
              {a.note && <span className={styles.note}>{a.note}</span>}
            </button>
            {editing === a.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  onSave({ ...a, note });
                  setEditing(null);
                }}
              >
                <textarea
                  autoFocus
                  rows={3}
                  aria-label="Nota"
                  maxLength={10_000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <button type="submit">Guardar nota</button>
              </form>
            ) : (
              <div className={styles.row}>
                <button
                  type="button"
                  onClick={() => {
                    setNote(a.note);
                    setEditing(a.id);
                  }}
                >
                  {a.note ? "Editar nota" : "Añadir nota"}
                </button>
                <button type="button" onClick={() => onDelete(a)}>
                  Borrar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}
