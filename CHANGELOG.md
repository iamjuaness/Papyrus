# Changelog

## [1.1.0] - 2026-12-06

Papyrus se viste para leer: nueva paleta «Tinta y latón», tipografía de libro en la interfaz y la lectura siempre a un clic.

### Añadido
- Tarjeta «Seguir leyendo» en la biblioteca, con la portada, el título y el progreso del último libro abierto.
- Papeles «Salvia» y «Noche azul».
- Sala nocturna con luna en la ventana y zócalo en la pared.
- El libro se abre en la última frase escuchada y la deja subrayada.
- Voz natural opcional en español (Piper, Daniela de Argentina): se descarga desde los controles de voz (137 MB) y funciona sin conexión.
- Lectura en voz alta con las voces instaladas en Windows: sigue y subraya cada frase, pasa las páginas, continúa donde se quedó, «Escuchar desde aquí», voz por idioma, velocidad y apagado programado. En EPUB, MOBI, AZW3, FB2, TXT, MD y PDF con texto.
- «Ya lo leí antes»: marca como leído un libro leído fuera de Papyrus, sin contarlo en los terminados del año.
- Sitios web para descargar libros: se añaden en Ajustes y se abren en el navegador desde los filtros.

### Cambiado
- Nueva paleta «Tinta y latón»: paredes de salvia de día y verde azulado de noche, cuero verde de biblioteca, latón y bermellón. Sustituye a la paleta marrón.
- Títulos en EB Garamond; barra superior con la marca Papyrus en versalitas de latón.
- Botones, filtros, catálogo, editor de libros y Ajustes rediseñados: bordes suaves, tarjetas y secciones con regla de latón.
- El lector deja la página en primer plano: barra discreta, título en cursiva y una mesa iluminada por una lámpara alrededor del libro.
- Ajustes muestra la lectura en tarjetas con cifras grandes.

### Corregido
- Los papeles oscuros se detectan por su luminancia: los PDF y cómics se atenúan con cualquier papel oscuro, no solo con «Negro OLED» y «Noche cálida».

## [1.0.0] - 2026-11-28

### Añadido
- Marcadores, resaltados en cuatro colores y notas; panel «Notas» y exportación a Markdown.
- Búsqueda dentro del libro, también en PDF.
- Notas al pie en una ventana, imágenes ampliables, marcas de capítulo en la barra de progreso y «Volver donde estaba» tras un salto.
- PDF y cómics: zoom, una página a la vez (automático en páginas apaisadas) y negativo opcional con papel oscuro.
- Pasar página con la rueda; Ctrl + rueda cambia la letra o el zoom.
- Estadísticas, meta diaria y racha; el tiempo sin actividad no cuenta.
- Al terminar un libro: valoración y el siguiente de la saga. Orden por valoración.
- Sonidos generados (lluvia, chimenea, sala y paso de página), regla de lectura y descanso 20-20-20.
- Portada de los PDF a partir de su primera página, y portada propia para cualquier libro.
- Copia de seguridad y restauración de la biblioteca.
- Arrastrar libros a la ventana los copia a la primera carpeta.

### Cambiado
- El libro sacado del estante vuelve al pulsar en cualquier otro sitio o con Escape.
- Los títulos caben enteros en el lomo, hasta en tres líneas.
- Los PDF con papel oscuro se atenúan en lugar de verse en negativo.
- La biblioteca recuerda por dónde iba al volver de un libro.
- El orden por título ignora los signos iniciales; el catálogo cabe en la ventana.

### Corregido
- Libros con portada que salían sin ella: se busca en más lugares del EPUB.
- Autores duplicados («King, Stephen» y «Stephen King»), sagas vacías y títulos que eran nombres de archivo.
- Textos de Ajustes con tildes y comillas ilegibles.
- El progreso de la biblioteca se actualiza al cerrar un libro.
- Ya se puede seleccionar el texto junto a los márgenes.
- La barra inferior ya no se solapa en ventanas pequeñas.

## [0.7.0] - 2026-11-27

### Añadido
- PDF, MOBI, AZW3, FB2 (también en ZIP), CBZ, TXT y Markdown, con progreso guardado. Los PDF toman el color del papel; con papeles oscuros se ven en negativo.
- Edición de metadatos dentro de PDF, FB2 y CBZ, que Calibre lee. En MOBI, AZW3, TXT y Markdown la edición se queda en Papyrus, y la app lo avisa.
- Filtros por saga y autor, y orden por saga: los tomos que faltan se ven como huecos en el estante.
- Al pasar el ratón por un libro aparece su título, autor y saga.
- Placa de latón en lo alto de la estantería con el número de libros ("12 de 5.000 libros" al filtrar).
- Columna Formato en el Catálogo.

### Cambiado
- El panel de secciones se sustituye por filtros sobre un cristal translúcido junto a la estantería. Autores y colecciones se gestionan en Ajustes.
- Lomos de cuero con tejuelo, de tela con etiqueta de papel o de bolsillo; el título se ajusta al lomo.
- El último libro de una fila se apoya en su vecino, y al final de la biblioteca los últimos se tumban en una pila.
- Las placas de autor y saga son etiquetas de latón en el canto del estante.
- Portadas muestra libros con volumen, con el canto de las páginas.
- Hoja real: el libro se ve abierto, con lomo y cantos de páginas, y la hoja que pasa muestra en su reverso la página siguiente.

### Corregido
- Un libro sacado del estante ya no impide elegir los que quedan detrás.
- La calidez y el grano se mezclaban solo entre sí y no con la página.

## [0.6.0] - 2026-11-27

### Añadido
- Vista Estantería: un mueble de roble con los libros de lomo, en una sala con ventana, planta y sillón; de noche, a la luz de una lámpara.
- Lomos de cuero o tela con bandas doradas y título vertical. El color sale de la portada y el grosor de la extensión; el último libro de cada estante se inclina si le sobra sitio.
- Al pasar el ratón el libro asoma; al elegirlo sale del estante y gira para mostrar la portada, y un segundo clic lo abre.
- Barra con el progreso del libro elegido y botón "Modo lector" para seguir con el último libro abierto.
- Placas en el estante al ordenar por autor.
- Vista Portadas, con los libros algo girados, y vista Catálogo, una tabla sin adornos.
- La estantería se recorre con el teclado: flechas, Inicio, Fin, Intro para elegir y abrir y Escape para devolver el libro.

### Cambiado
- Las tres vistas muestran solo lo que está en pantalla, así que 5.000 libros se recorren con fluidez.

## [0.5.0] - 2026-11-27

### Añadido
- Secciones Sagas, Autores, Categorías, Colecciones y Favoritos.
- Sagas en orden de lectura, con los tomos que faltan y el progreso total. La saga también sale de un `metadata.opf` de Calibre o de carpetas `Autor/Saga/01 - Título`.
- Autores con nombre ordenable y fusión de variantes, que se mantiene al volver a escanear.
- Estados (por leer, leyendo, leído, abandonado), que avanzan solos al leer; favoritos y colecciones.
- Filtros combinables y orden por título, autor, fecha de adición y última lectura.
- Edición de título, autores, géneros, saga, descripción, idioma, fecha, editorial e ISBN, escrita dentro del EPUB en formato Calibre y EPUB 3.

### Seguridad
- Antes de cambiar un libro se guarda una copia del original, que se puede restaurar.
- El archivo nuevo se comprueba antes de sustituir al original de una vez; un libro firmado, de solo lectura o abierto en otro programa no se toca.

## [0.4.0] - 2026-11-27

### Añadido
- Panel de lectura "Aa": papeles (blanco hueso, crema, sepia, gris, noche cálida, negro OLED), grano, calidez y atenuación.
- Tipografías libres: Literata, EB Garamond, Crimson Pro, Atkinson Hyperlegible y OpenDyslexic.
- Tamaño, interlineado, márgenes, ancho de línea, justificación y guionado; los cambios no pierden la posición.
- Perfiles de lectura guardados.
- Modo inmersivo a pantalla completa (F11).
- Tiempo para terminar el capítulo y el libro, aprendido de tu velocidad.
- Tema "Según la hora": sala de día de 7:00 a 20:00.
- Hoja real que se dobla y se puede arrastrar desde el borde; animación Fundido y velocidad ajustable.

### Cambiado
- Pulsar durante una animación termina la animación y pasa de página al momento.
- Con "reducir movimiento" de Windows las animaciones empiezan desactivadas.

## [0.3.0] - 2026-11-27

### Añadido
- Lector de EPUB con foliate-js: modo paginado y de desplazamiento, índice y teclado.
- El progreso se guarda solo y el libro se reanuda en el mismo punto.
- Prototipo de la animación "Hoja real" y opción Deslizar.

### Seguridad
- Política de contenido que impide ejecutar scripts de los libros, comprobada con un EPUB malicioso.
- Los enlaces de los libros a la web no se abren.

### Cambiado
- La CI publica la release al crear un tag, sin borrador.

## [0.2.0] - 2026-11-27

### Añadido
- Carpetas de libros EPUB con sincronización automática.
- Metadatos, portadas y encuadernación generada para libros sin portada.
- Detección de libros movidos, duplicados, no disponibles, dañados o con DRM.
- Búsqueda por título, autor y saga.

### Cambiado
- Nueva distribución con barra superior y panel lateral, en roble y naranja.

## [0.1.0] - 2026-11-27

### Añadido
- Proyecto Tauri 2 con React y TypeScript.
- Pantallas Biblioteca, Lectura y Ajustes.
- Temas "Sala de día" y "Sala nocturna".
- Lint, formato, pruebas e integración continua en Windows.
