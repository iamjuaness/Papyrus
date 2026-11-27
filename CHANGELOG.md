# Changelog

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
