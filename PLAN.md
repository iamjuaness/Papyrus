# Papyrus — Plan del producto

App de escritorio para Windows para leer y organizar tu biblioteca personal. El nombre viene del papiro, el soporte de los rollos de la Biblioteca de Alejandría.

## 1. Visión

Tres promesas, en orden de prioridad:

1. **Leer cómodo**: papel cálido, buena tipografía y nada que distraiga.
2. **Biblioteca viva**: eliges una carpeta y los libros aparecen solos, ordenados por autor y saga.
3. **Sentirse en una biblioteca real**: madera, estanterías, lomos y luz cálida.

Principios: funciona sin internet, nunca borra tus archivos, solo los modifica cuando tú editas sus metadatos, no envía datos a ningún servidor y no abre libros con DRM.

## 2. Referentes y qué tomamos de cada uno

| Referente | Fortaleza | Qué tomamos |
|---|---|---|
| Calibre | Gestión de bibliotecas grandes y metadatos | Series, autores, edición de metadatos, lectura de `metadata.opf` |
| Thorium Reader | EPUB 3 y accesibilidad | Teclado, lector de pantalla, estándares |
| Readest (Tauri) | Funciones modernas de lectura | Regla de lectura, vista dividida, TTS, OPDS |
| Kindle / Kobo / Apple Books | Hábito de lectura | Tiempo restante, metas, estadísticas, siguiente de la saga |

**Readest ya existe**, usa Tauri y cubre muchas funciones. Su licencia es AGPL-3.0, así que copiar su código obligaría a publicar Papyrus bajo la misma licencia. Papyrus se construye desde cero sobre `foliate-js` (MIT) y se diferencia por la experiencia de biblioteca física, las sagas, la sincronización de carpetas y el español como idioma principal.

## 3. Funcionalidades

### 3.1 Biblioteca y sincronización

- Una o varias carpetas de libros, con subcarpetas.
- Detección en tiempo real y reescaneo al abrir la app.
- Espera a que un archivo termine de copiarse antes de importarlo.
- Identidad por huella del texto del libro, sin contar sus metadatos: mover, renombrar o editar metadatos (aquí o en otra app) conserva progreso y notas.
- Un archivo borrado queda como "no disponible"; sus datos se conservan.
- Si la carpeta entera no está disponible (disco desconectado), no se marca nada como borrado.
- Detección de duplicados.
- Importar arrastrando archivos (copia a la carpeta elegida).
- Los archivos corruptos o protegidos se listan con el motivo, sin frenar el escaneo.

### 3.2 Organización

- Vistas por autor, título, saga, género, etiqueta, colección, estado (por leer, leyendo, leído, abandonado), fecha de adición, última lectura y valoración.
- **Sagas**: orden numérico (admite 2.5), huecos visibles ("te falta el tomo 3") y progreso total.
- Origen de la saga, por prioridad: edición manual, `metadata.opf`, metadatos del libro (`calibre:series`, `belongs-to-collection`), estructura de carpetas (`Autor/Saga/01 - Título`).
- Nombre de autor ordenable ("García Márquez, Gabriel") y fusión de variantes.
- Favoritos con un clic.
- Colecciones manuales y estanterías inteligentes (por reglas).
- Búsqueda instantánea y filtros combinables.
- Edición de metadatos y portada, individual o en lote, **guardada dentro del archivo del libro** para que otras apps vean los cambios.

#### Edición de metadatos

Campos: título, autor y nombre ordenable, género, saga y número, descripción, idioma, editorial, fecha, ISBN, etiquetas y portada.

| Formato | Dónde se escribe | Fase |
|---|---|---|
| EPUB | OPF interno (la saga en formato Calibre y EPUB 3) | 0.5 |
| PDF | Info y XMP; la saga no tiene campo estándar, otras apps pueden ignorarla | 0.7 |
| CBZ | `ComicInfo.xml` | 0.7 |
| FB2 | `title-info` | 0.7 |
| MOBI, AZW3, TXT, Markdown | Solo en Papyrus; la app lo avisa antes de guardar | — |

Escritura segura:

1. Copia de seguridad del original en la carpeta de datos de la app.
2. Escritura en un archivo temporal.
3. Validación: el temporal se abre de nuevo y su texto no ha cambiado.
4. Reemplazo atómico del original.
5. El vigilante de carpetas reconoce el cambio como propio.

Si el archivo está en uso, es de solo lectura, está cifrado o firmado, no se toca y se explica el motivo. Desde la app se puede restaurar el original.

### 3.3 Lector

- Modo paginado (una o dos páginas) y modo desplazamiento continuo.
- Animación al pasar página, a elegir: **Hoja real**, Deslizar, Fundido o Ninguna.
- Hoja real: la hoja se curva, muestra su reverso y proyecta sombra; se puede arrastrar desde la esquina y soltar para completar o cancelar. Velocidad y sonido de papel ajustables.
- Las animaciones solo aplican al modo paginado y respetan "reducir movimiento" de Windows, salvo que las actives a mano.
- Reanuda en la posición exacta.
- Índice, barra de progreso con marcas de capítulo y botón "volver donde estaba".
- Notas al pie en ventana emergente.
- Zoom de imágenes.
- Teclado, rueda, clic en los márgenes y control de presentaciones.
- Búsqueda dentro del libro.
- Marcadores, resaltados en varios colores y notas.
- Exportación de notas a Markdown (compatible con Obsidian).
- Diccionario sin conexión.
- Varias ventanas o vista dividida (posterior a 1.0).

### 3.4 Confort visual: efecto papel

Un monitor no puede reproducir la tinta electrónica. El objetivo es reducir brillo, contraste agresivo y luz azul. No se promete ningún efecto médico.

- Papeles: Blanco hueso, Crema, Sepia, Gris, Noche cálida y Negro OLED.
- Grano de papel como textura estática en mosaico, con intensidad de 0 a 100 %.
- Tinta gris muy oscura en lugar de negro puro.
- Controles propios de calidez y atenuación.
- Cambio automático de tema según la hora.
- Sombra de lomo central en modo de dos páginas.
- Tipografías libres (OFL): Literata, EB Garamond, Crimson Pro, Atkinson Hyperlegible y OpenDyslexic.
- Ajustes de tamaño, interlineado, márgenes, ancho de línea (60 a 75 caracteres por defecto), justificación y guionado por idioma.
- Perfiles de lectura guardados.
- Regla de lectura y modo párrafo.
- Descanso visual 20-20-20, opcional y discreto.
- Se respeta la opción de Windows "reducir movimiento".

Se descarta la "lectura biónica": la prueba que encontramos no muestra mejora de velocidad.

### 3.5 Ganas de seguir leyendo

- Pantalla completa sin interfaz; los controles aparecen solo al pedirlos.
- Paso de página inmediato, con capítulos precargados.
- Una animación nunca bloquea: otra pulsación pasa de inmediato a la página siguiente.
- "Tiempo para terminar el capítulo / el libro", calculado con tu velocidad.
- "Continuar leyendo" como primera cosa al abrir la app.
- Al terminar un libro: valorar y abrir el siguiente de la saga.
- Meta diaria, rachas y estadísticas, todo opcional y sin castigos.
- Sonido ambiente opcional: lluvia, chimenea, sala de lectura.

### 3.6 Estilo "biblioteca real"

Diseño de referencia:

![Referencia visual de la biblioteca](docs/diseno/referencia-biblioteca.webp)

La imagen marca la dirección visual; no es una plantilla exacta.

#### Escena

- Mueble de madera clara (roble) con estantes, centrado y apoyado sobre una mesa de madera.
- Fondo de sala acogedora, desenfocado: ventana con luz natural, planta, sillón con manta y taza.
- Tema "sala de día" como en la imagen; "sala nocturna" es la misma sala a la luz de una lámpara.
- Fondo y texturas son imágenes estáticas, con licencia CC0 o propias.
- Acento naranja para la sección activa y las barras de progreso.

#### Libros

- **Libros en 3D**: portada, lomo, canto de páginas y sombra sobre el estante. Se hacen con transformaciones CSS 3D, sin motor 3D.
- Vistos de lomo: alturas variadas, grosor según extensión, algunos inclinados.
- Encuadernaciones de cuero y tela, con bandas, letras doradas y título vertical. El color sale de la portada.
- Al pasar el ratón el libro asoma. Al elegirlo sale del estante, se inclina y muestra la portada; un segundo clic lo abre.
- Libro sin portada: encuadernación generada con título y autor.

#### Distribución de la pantalla

| Zona | Contenido |
|---|---|
| Barra superior | Menú, título "Mi biblioteca" y buscador redondeado |
| Panel izquierdo translúcido | Vista, orden y filtros: saga, autor, categoría, colección, estado y favoritos (desde 0.7; Ajustes pasa a la barra superior) |
| Centro | Estantería |
| Bajo la estantería | Barra de progreso del libro seleccionado ("Progreso: 65 %") |
| Esquina inferior derecha | Botón "Modo lector" con miniatura: continúa el último libro |

Cambios respecto a la imagen:

- Sin barra inferior: repite la navegación del panel izquierdo y ocupa altura en un monitor.
- Sin avatar de perfil: Papyrus no tiene cuentas.
- Todos los textos en español.

#### Vistas

- **Estantería** (principal, la de la referencia), **Portadas** (libros 3D girados, portada visible) y **Catálogo** (tabla densa).
- Placas discretas en el estante para separar autores y sagas.
- La decoración nunca reduce contraste ni legibilidad; Catálogo sirve como vista sin adornos.
- Sonidos con licencia CC0 o propios.

## 4. Formatos

| Formato | Motor | Fase |
|---|---|---|
| EPUB 2 y 3 | foliate-js | 0.2 y 0.3 |
| PDF | PDF.js | 0.7 |
| MOBI, AZW3, FB2, CBZ | foliate-js | 0.7 |
| TXT, Markdown | Conversión interna | 0.7 |

Fuera de alcance: libros con DRM. CBR y DJVU quedan sin fecha (CBR requiere revisar la licencia de UnRAR).

## 5. Arquitectura

| Capa | Elección |
|---|---|
| Escritorio | Tauri 2 (WebView2) |
| Interfaz | React, TypeScript, Vite |
| Estado | Zustand |
| Estilos | CSS Modules y variables CSS para temas |
| Lista grande | Virtualización con TanStack Virtual |
| Núcleo | Rust |
| Base de datos | SQLite con `rusqlite` y FTS5, solo accesible desde Rust |
| Vigilancia de carpetas | `notify` con `notify-debouncer-full` |
| Escritura de metadatos | Rust: `zip` y `quick-xml` (EPUB, CBZ, FB2), `lopdf` (PDF) |
| Pruebas | `cargo test`, Vitest |
| Distribución | Instalador NSIS, GitHub Releases, `tauri-plugin-updater` |

```text
Papyrus/
├─ src/                  interfaz React
│  ├─ features/          library, reader, annotations, stats, settings
│  ├─ components/
│  └─ themes/
├─ src-tauri/
│  ├─ src/               library (scan, watch), metadata, db, commands
│  ├─ migrations/
│  └─ capabilities/
├─ vendor/foliate-js     submódulo git fijado a un commit
├─ tests/fixtures/       libros de dominio público
└─ .github/workflows/
```

Flujo de sincronización: carpeta → vigilante en Rust → cola con espera de estabilidad → hash y metadatos → SQLite → evento a la interfaz.

### Modelo de datos

`library_folders`, `books`, `book_files`, `authors`, `book_authors`, `series`, `collections`, `collection_books`, `tags`, `book_tags`, `progress`, `annotations`, `bookmarks`, `reading_sessions`, `settings`.

La base de datos y las portadas viven en la carpeta de datos de la app, nunca en tu carpeta de libros.

### Seguridad

Un libro es contenido no confiable. `foliate-js` exige una Content Security Policy que bloquee los scripts del libro.

- CSP con `script-src 'self'`; sin scripts ni recursos remotos desde el libro.
- El contenido del libro no accede a los comandos de Tauri.
- Permisos mínimos en `capabilities`; acceso a archivos limitado a las carpetas elegidas.
- Límites de tamaño al descomprimir y rechazo de rutas con `..`.
- Descripciones HTML de metadatos saneadas.
- Prueba obligatoria en la fase 0.3 con un EPUB malicioso.

### Riesgos

| Riesgo | Mitigación |
|---|---|
| `foliate-js` declara que su API no es estable | Submódulo fijado y un único adaptador propio |
| Búsqueda dentro del libro lenta en `foliate-js` | Medir en 0.8; indexar con FTS5 si hace falta |
| Soporte PDF experimental en `foliate-js` | Usar PDF.js directamente |
| Windows SmartScreen avisa con instaladores sin firma | Documentarlo; valorar certificado en 1.0 |
| Efectos visuales lentos | Texturas estáticas, 3D solo en libros visibles y medición en cada fase |
| La referencia es fotorrealista; CSS 3D no la iguala por completo | Texturas de calidad, luces y sombras prediseñadas; prototipo de la estantería antes de completar la 0.6 |
| Hoja real: `foliate-js` pinta el texto en un `iframe`, que no se puede curvar directamente | Prototipo en 0.3; si no queda fluido, giro 3D de la hoja con sombra en lugar de curvatura |
| Escribir metadatos puede dañar un libro | Copia de seguridad, validación, reemplazo atómico y pruebas con libros de varios orígenes |

### Objetivos de rendimiento (a medir)

Arranque en menos de 2 s, 5.000 libros con desplazamiento fluido, abrir un EPUB en menos de 1 s y pasar página en menos de 100 ms.

## 6. Fases y versiones

Cada fase termina con la app funcionando, un tag y un GitHub Release.

- Rama única: `master`.
- Los commits, tags y subidas los hace el propietario del repositorio; el asistente solo entrega el mensaje de cada commit.
- Commits: Conventional Commits.
- Cada release actualiza `CHANGELOG.md`.

### v0.1.0 — Cimientos
- [x] Repositorio, `.gitignore`, `README.md`, `LICENSE`, `CHANGELOG.md`
- [x] Proyecto Tauri 2 con React y TypeScript
- [x] Variables de diseño y estructura de pantallas
- [x] Lint, formato, pruebas y CI en `windows-latest`

**Listo cuando:** la ventana abre y la CI genera un instalador.

### v0.2.0 — La biblioteca se llena
- [x] Elegir carpetas
- [x] Base de datos y migraciones
- [x] Escaneo, vigilancia, hash y estados "no disponible"
- [x] Metadatos y portadas de EPUB
- [x] Cuadrícula de portadas
- [x] Distribución y colores del diseño de referencia (barra superior, panel izquierdo, roble y naranja)

**Listo cuando:** un EPUB copiado a la carpeta aparece solo, y moverlo no lo duplica.

### v0.3.0 — Primer lector
- [x] Integración de `foliate-js`
- [x] Paginado y desplazamiento, índice, teclado
- [x] Guardado de progreso
- [x] CSP y pruebas de seguridad
- [x] Prototipo de la animación Hoja real

Resultado del prototipo: la hoja gira sobre el lomo en 3D y se oscurece al levantarse; se ve fluida. La curvatura real y el arrastre desde la esquina quedan para la 0.4.

**Listo cuando:** se lee un libro completo, se reanuda en el mismo punto y el EPUB malicioso no ejecuta nada.

### v0.4.0 — Papel y confort
- [x] Papeles, grano, calidez, atenuación y tema automático
- [x] Tipografías, ajustes y perfiles
- [x] Modo inmersivo y tiempo restante
- [x] Animaciones de página: Hoja real, Deslizar, Fundido y Ninguna

Resultado: la hoja se dobla siguiendo la esquina, muestra el reverso y proyecta sombra; se arrastra desde los bordes y se completa o cancela al soltar. El pliegue es recto con sombreado (el texto vive en un iframe que no se puede curvar). Pendiente: sonido de papel, sombra de lomo en dos páginas y la hoja real en libros de derecha a izquierda.

**Listo cuando:** todos los ajustes se aplican sin perder la posición y la hoja se puede arrastrar con fluidez.

### v0.5.0 — Orden en las estanterías
- [x] Autores, sagas, colecciones, etiquetas, estados y favoritos
- [x] Búsqueda y filtros
- [x] Edición de metadatos y fusión de autores
- [x] Escritura segura en EPUB, con copia de seguridad y restauración

Resultado: Calibre (`ebook-meta`) lee los autores con su orden, géneros, saga y número, ISBN y descripción editados en Papyrus. Géneros y etiquetas son el mismo campo (`dc:subject`), como en Calibre. Las ediciones manuales se guardan en el libro, así que mandan sobre `metadata.opf` y la estructura de carpetas. Pendiente: portada y edición en lote, estanterías inteligentes y valoración.

**Listo cuando:** las sagas salen en orden con huecos señalados, y un autor o género editado se ve al importar el EPUB en Calibre.

### v0.6.0 — La gran sala
- [x] Vistas Estantería, Portadas y Catálogo
- [x] Escena de la referencia: mueble, mesa y fondo de sala, de día y de noche
- [x] Libros en 3D con portada, lomo, canto y sombra
- [x] Texturas, luz, animaciones y encuadernaciones generadas
- [x] Selección que saca el libro del estante, barra de progreso y botón "Modo lector"
- [x] Virtualización y accesibilidad

Resultado: con 5.000 libros, la estantería se recorre a 45 de 48 fotogramas por segundo desplazándose a 600 px/s (37 a 2.000 px/s) en una gráfica integrada Intel UHD 620, y cambiar de vista tarda menos de 100 ms. Para lograrlo, los libros en reposo son planos y solo el libro bajo el ratón, con el foco o elegido pasa a 3D; el canto de las páginas es un trazo inclinado hacia el centro, y cada estante es una capa que se pinta una vez. La sala, la madera y las encuadernaciones se dibujan en el propio código (SVG y CSS), sin imágenes externas. El color del lomo sale de la portada; el grosor, del tamaño del archivo. Pendiente: sonidos, placas de saga (solo hay de autor) y punto de vista que cambie al desplazarse.

**Listo cuando:** la estantería se reconoce en la referencia, 5.000 libros se recorren con fluidez y todo funciona con teclado.

### v0.7.0 — Todos los formatos
- [x] PDF, MOBI, AZW3, FB2, CBZ, TXT y Markdown
- [x] Tinte de papel en PDF
- [x] Escritura de metadatos en PDF, CBZ y FB2
- [x] Ajustes pedidos tras la 0.6: lomos legibles, libros apoyados o tumbados, filtros en lugar del panel de secciones, sagas con sus huecos en el estante, selección que no tapa, Portadas en 3D y Hoja real como en un libro encuadernado

Resultado: cada formato se importa, se abre y guarda el progreso. PDF y cómics usan el visor de foliate-js (PDF.js para PDF); texto y Markdown se convierten a FB2 al abrirlos. Calibre (`ebook-meta`) lee los metadatos escritos en PDF (Info y XMP, con la saga en el formato de Calibre e ISBN), FB2 y CBZ; en CBZ van en `ComicInfo.xml` y, para Calibre, en el comentario del ZIP (ComicBookInfo). El PDF cambia con una actualización incremental: los bytes originales quedan delante, intactos. MOBI, AZW3, TXT y Markdown guardan la edición solo en Papyrus, que lo avisa; volver al original toma otra vez los datos del archivo.

En la estantería, el último libro de cada fila se apoya en su vecino (gira sobre su esquina inferior izquierda) y, al final de la biblioteca, los últimos libros se tumban en una pila con el título legible. Las placas de autor y saga son etiquetas de latón en el canto del estante. Con 5.000 libros, 58 fps a 600 px/s y 39 fps a 2.000 px/s (pantalla de 60 Hz). En el lector, la doble página tiene lomo y cantos que crecen con lo leído; al pasar, el reverso de la hoja muestra la página siguiente. Pendiente: portada de los PDF (hoy encuadernación generada), Hoja real con papel liso en PDF y cómics, y MOBI sin probar con un libro real.

**Listo cuando:** cada formato importa, abre y guarda progreso, y los metadatos escritos se leen en otra app.

### v0.8.0 — Al margen
- [x] Marcadores, resaltados y notas
- [x] Búsqueda en el libro
- [ ] Diccionario sin conexión (necesita elegir un diccionario con licencia libre)
- [x] Exportación a Markdown

**Listo cuando:** las anotaciones sobreviven a reinicios y a mover el archivo.

### v0.9.0 — Hábito lector
- [x] Estadísticas, metas y rachas
- [x] Siguiente de la saga
- [x] Sonido ambiente, regla de lectura y descanso visual

**Listo cuando:** las estadísticas no cuentan el tiempo inactivo.

### v1.0.0 — Apertura de Papyrus
- [x] Copia de seguridad y restauración
- [ ] Actualizaciones automáticas firmadas (clave privada solo en GitHub Secrets)
- [x] Revisión de rendimiento, accesibilidad y seguridad
- [x] Pantalla de bienvenida, instalador e icono
- [x] Capturas (1.1.0, en `docs/capturas/`)

Resultado: 0.8, 0.9 y 1.0 salen juntas como 1.0.0, probadas con una biblioteca real de 108 EPUB y 30 PDF: los 138 abren, los 138 tienen portada, y editar y restaurar sus metadatos deja cada archivo byte a byte como estaba. Los resaltados no existen en PDF ni cómics (sí marcadores). Quedan fuera: diccionario, actualizador, estanterías inteligentes, edición en lote, modo párrafo y Hoja real en libros de derecha a izquierda.

**Listo cuando:** una instalación limpia en Windows 11 funciona y se actualiza sola.

### Después de 1.0

| Versión | Contenido |
|---|---|
| 1.1 | Lectura en voz alta (voces de Windows y voz natural Piper) y rediseño «Tinta y latón» (hecho) |
| 1.2 | Metadatos y portadas en línea (opcional), catálogos OPDS |
| 1.3 | Vista dividida, estanterías compartibles |
| 1.4 | Sincronización de progreso mediante carpeta en la nube |
| 1.5 | Fichas de personajes y glosario por libro, sin spoilers |
| 2.0 | macOS y Linux |

## 7. Decisiones pendientes

1. Repositorio público o privado.
2. Licencia (sugerida: MIT).
3. Idiomas de la interfaz en 1.0 (sugerido: español primero, textos preparados para traducir).

## Fuentes

- [foliate-js](https://github.com/johnfactotum/foliate-js): formatos, licencia, seguridad y estabilidad.
- [Readest](https://github.com/readest/readest): funciones y licencia.
- [Comparativa de lectores EPUB](https://admin365.blog/2026/08/15/best-epub-readers-for-windows-pc-in-2026-tested/): referencia orientativa.
- [¿Funciona la lectura biónica?](https://iterativeimprovements.substack.com/p/does-bionic-reading-work)
- [Estudio sobre lectores electrónicos y dislexia](https://cfa.harvard.edu/news/smithsonian-experts-find-e-readers-can-make-reading-easier-those-dyslexia): líneas cortas.
