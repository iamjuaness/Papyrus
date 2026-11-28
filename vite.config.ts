import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
// @ts-expect-error type error without @types/node package
import { cpSync } from "node:fs";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
/**
 * foliate-js finds the PDF.js worker, character maps and fonts next to its own module, by a
 * URL Vite cannot follow; they are copied there, without the source maps.
 */
const pdfjsFiles = () => ({
  name: "pdfjs-files",
  enforce: "pre" as const,
  // Vite turns a template URL into `import.meta.glob`, which breaks at run time; plain
  // concatenation is left alone and resolves next to the module.
  transform(code: string, id: string) {
    if (!id.replace(/\\/g, "/").endsWith("vendor/foliate-js/pdf.js")) return null;
    return code.replace(
      "new URL(`vendor/pdfjs/${path}`, import.meta.url)",
      "new URL('vendor/pdfjs/' + path, import.meta.url)",
    );
  },
  writeBundle() {
    cpSync("vendor/foliate-js/vendor/pdfjs", "dist/assets/vendor/pdfjs", {
      recursive: true,
      filter: (path: string) => !path.endsWith(".map"),
    });
  },
});

export default defineConfig(() => ({
  plugins: [react(), pdfjsFiles()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
