import { useState } from "react";
import { openSite } from "../library/api";
import { savedSites, saveSites, toSite } from "../library/sites";

/** The websites the user downloads books from. */
export function SiteSettings({
  act,
}: {
  act: (action: () => Promise<void>) => Promise<boolean>;
}) {
  const [sites, setSites] = useState(savedSites);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const keep = (next: string[]) => {
    saveSites(next);
    setSites(next);
  };

  return (
    <>
      <h3>Sitios para descargar libros</h3>
      <p>
        Se abren en tu navegador. Guarda la descarga en una carpeta de libros, o
        arrástrala a la ventana, y aparecerá en la biblioteca.
      </p>
      <ul>
        {sites.map((url) => (
          <li key={url}>
            {url}{" "}
            <button
              type="button"
              aria-label={`Abrir ${url}`}
              onClick={() => void act(() => openSite(url))}
            >
              Abrir
            </button>{" "}
            <button
              type="button"
              aria-label={`Quitar ${url}`}
              onClick={() => keep(sites.filter((s) => s !== url))}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const url = toSite(text);
          setInvalid(!url);
          if (!url) return;
          if (!sites.includes(url)) keep([...sites, url]);
          setText("");
        }}
      >
        <input
          aria-label="Dirección del sitio web"
          aria-invalid={invalid}
          placeholder="https://…"
          maxLength={2000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />{" "}
        <button type="submit" disabled={!text.trim()}>
          Añadir sitio
        </button>
      </form>
      {invalid && <p role="alert">Escribe una dirección web válida.</p>}
    </>
  );
}
