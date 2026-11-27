# Papyrus

Lector de libros electrónicos y biblioteca personal para Windows. En desarrollo; la hoja de ruta está en [PLAN.md](PLAN.md).

## Requisitos

- Windows 10 u 11 con WebView2
- Node.js 24 y pnpm 10
- Rust estable y las [herramientas que pide Tauri](https://v2.tauri.app/start/prerequisites/)

## Desarrollo

```powershell
pnpm install
pnpm tauri dev
```

## Comprobaciones

```powershell
pnpm lint
pnpm format:check
pnpm test
pnpm tauri build
```

El instalador queda en `src-tauri/target/release/bundle/nsis/`.

## Licencia

[MIT](LICENSE)
