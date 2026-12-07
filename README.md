<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="" width="112" />

# Papyrus

**Tu biblioteca, tu sillón y un buen libro. Nada más.**

Lector de libros electrónicos y biblioteca personal para Windows, pensado para disfrutar de la lectura: papel cálido, buena tipografía, una estantería de verdad y ni una distracción. Funciona sin internet y no envía datos a ningún sitio.

[![Versión](https://img.shields.io/github/v/release/iamjuaness/Papyrus?label=versi%C3%B3n&color=e2a338)](https://github.com/iamjuaness/Papyrus/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/iamjuaness/Papyrus/ci.yml?branch=master&label=CI)](https://github.com/iamjuaness/Papyrus/actions)
![Windows 10 y 11](https://img.shields.io/badge/Windows-10%20%7C%2011-173733)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-c4472b)](LICENSE)

[Descargar](https://github.com/iamjuaness/Papyrus/releases/latest) · [Novedades](CHANGELOG.md) · [Hoja de ruta](PLAN.md)

<br />

<img src="docs/capturas/biblioteca-dia.png" alt="La estantería de Papyrus de día, con una sala de paredes salvia, ventana, sillón y la tarjeta «Seguir leyendo»" width="900" />

</div>

## Por qué Papyrus

La mayoría de los lectores para escritorio son gestores de archivos con un visor pegado. Papyrus empieza por el otro lado: por las ganas de sentarse a leer.

- **Leer es lo primero.** Abres la app y tu libro está a un clic, en la tarjeta «Seguir leyendo». Dentro, solo la página.
- **Una biblioteca que se siente real.** Lomos de cuero, tela o bolsillo, placas de latón, libros que se apoyan y se apilan, y una sala que cambia del día a la noche.
- **Tuya y sin conexión.** Eliges tus carpetas, Papyrus las vigila y nunca borra nada. Sin cuentas, sin nube, sin telemetría.

## Capturas

<table>
  <tr>
    <td width="50%"><img src="docs/capturas/lector.png" alt="Página del Quijote en el lector, sobre papel crema con el libro abierto" /></td>
    <td width="50%"><img src="docs/capturas/biblioteca-noche.png" alt="La estantería por la noche, con la luz de una lámpara y la luna en la ventana" /></td>
  </tr>
  <tr>
    <td align="center"><b>Lector</b> · papel, tipografía y Hoja real</td>
    <td align="center"><b>Sala nocturna</b> · luz de lámpara</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/portadas.png" alt="Vista de portadas con los libros de pie, girados como en una librería" /></td>
    <td width="50%"><img src="docs/capturas/ajustes-lectura.png" alt="Ajustes de lectura: papel, tipografía, tamaño e interlineado" /></td>
  </tr>
  <tr>
    <td align="center"><b>Portadas</b> · libros de pie con volumen</td>
    <td align="center"><b>Ajustes de lectura</b> · papeles y tipografías</td>
  </tr>
</table>

## Funciones

| | |
|---|---|
| **Formatos** | EPUB, PDF, MOBI, AZW3, FB2, CBZ, TXT y Markdown, sin DRM. |
| **Lectura** | Ocho papeles, grano, calidez y atenuación; seis tipografías (Literata, EB Garamond, Crimson Pro, Atkinson Hyperlegible, OpenDyslexic y la del libro); modo inmersivo; tiempo restante del capítulo y del libro. |
| **Hoja real** | La página se dobla y se arrastra como el papel, con la siguiente en su reverso. |
| **Voz alta** | Con las voces de Windows o con una voz natural sin conexión ([Piper](https://github.com/rhasspy/piper), voz Daniela de [piper-voices](https://huggingface.co/rhasspy/piper-voices)). Subraya cada frase y sigue donde lo dejaste. |
| **Notas** | Marcadores, resaltados en cuatro colores y notas, exportables a Markdown. Búsqueda dentro del libro, también en PDF. |
| **Biblioteca** | Carpetas vigiladas, estantería, portadas y catálogo; autores, sagas con los tomos que faltan, colecciones, favoritos y valoraciones. |
| **Metadatos** | Edición escrita dentro de EPUB, PDF, FB2 y CBZ, compatible con Calibre, con copia y restauración. |
| **Hábito** | Tiempo leído (sin contar las pausas), meta diaria, rachas, sonidos de ambiente y descanso 20-20-20. |
| **Datos** | Copia de seguridad y restauración de toda la biblioteca. |

## Atajos

| Tecla | Acción |
|---|---|
| `←` `→` · `AvPág` · `Espacio` · rueda | Pasar página |
| `Ctrl` + `F` | Buscar en la biblioteca o en el libro |
| `Ctrl` + `D` | Marcar la página |
| `Ctrl` + rueda · `Ctrl` + `+` / `−` | Tamaño de letra o zoom |
| `F11` | Pantalla completa |
| `Esc` | Cerrar, devolver el libro al estante o volver |

La lista completa está en **Ajustes → Atajos de teclado**.

## Instalación

Descarga el instalador `.exe` de la [última versión](https://github.com/iamjuaness/Papyrus/releases/latest) y ábrelo. Necesita Windows 10 u 11 con WebView2 (ya incluido en Windows 11).

## Desarrollo

Requisitos: Node.js 24, pnpm 10, Rust estable y las [herramientas que pide Tauri](https://v2.tauri.app/start/prerequisites/).

```powershell
pnpm install
pnpm tauri dev
```

Comprobaciones, las mismas que pasa la CI:

```powershell
pnpm lint
pnpm format:check
pnpm test
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build
```

El instalador queda en `src-tauri/target/release/bundle/nsis/`.

### Estructura

```
src/
  features/library/   estantería, portadas, catálogo, filtros y edición
  features/reader/    lector (foliate-js), Hoja real, voz, notas y búsqueda
  features/settings/  ajustes, estadísticas y copia de seguridad
  themes/             paleta «Tinta y latón» (día y noche)
src-tauri/src/        Rust: SQLite, escaneo de carpetas, formatos, metadatos y Piper
docs/capturas/        imágenes de este README
```

**Tecnologías:** [Tauri 2](https://tauri.app), React 19, TypeScript, Vite, Rust, SQLite y [foliate-js](https://github.com/johnfactotum/foliate-js).

## Privacidad

Papyrus no tiene cuentas ni servidores. Solo se conecta a internet si tú lo pides: para descargar la voz natural (verificada por SHA-256) o para abrir en el navegador un sitio de libros que hayas guardado. Los libros se muestran en un entorno aislado que no puede ejecutar sus scripts ni acceder a la red.

## Créditos

Los libros de las capturas son obras de dominio público con portadas generadas para la demostración. Tipografías bajo SIL Open Font License; voz Daniela bajo CC BY-SA 4.0.

## Licencia

[MIT](LICENSE)
