import { useState } from "react";
import { backUpLibrary, restoreLibrary } from "../library/api";
import styles from "./SettingsScreen.module.css";

const SHORTCUTS: [string, string][] = [
  ["← →, AvPág, Espacio, rueda", "Pasar página"],
  ["Ctrl + F", "Buscar (en la biblioteca o en el libro)"],
  ["Ctrl + D", "Marcar la página"],
  ["Ctrl + rueda, Ctrl + / −", "Tamaño de letra o zoom"],
  ["F11", "Pantalla completa"],
  ["Esc", "Cerrar, devolver el libro al estante o volver"],
];

/** Backups of the library, and the keys worth knowing. */
export function DataSettings({
  act,
}: {
  act: (action: () => Promise<void>) => Promise<boolean>;
}) {
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const run = (action: () => Promise<boolean>, done: string) =>
    void act(async () => {
      setMessage("");
      if (await action()) setMessage(done);
    });

  return (
    <>
      <h3>Copia de seguridad</h3>
      <p>
        Guarda progreso, notas, marcadores, colecciones, valoraciones y estadísticas. Tus
        libros no se copian.
      </p>
      <button type="button" onClick={() => run(backUpLibrary, "Copia guardada.")}>
        Guardar una copia…
      </button>{" "}
      {confirming ? (
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            void act(async () => {
              // A fresh start shows everything the backup brought.
              if (await restoreLibrary()) window.location.reload();
            });
          }}
        >
          Sí, reemplazar la biblioteca actual…
        </button>
      ) : (
        <button type="button" onClick={() => setConfirming(true)}>
          Restaurar una copia…
        </button>
      )}
      <p role="status">{message}</p>
      <h3>Atajos de teclado</h3>
      <table className={styles.shortcuts}>
        <tbody>
          {SHORTCUTS.map(([keys, action]) => (
            <tr key={keys}>
              <th scope="row">
                <kbd>{keys}</kbd>
              </th>
              <td>{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
