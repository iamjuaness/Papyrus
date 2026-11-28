# Changelog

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
