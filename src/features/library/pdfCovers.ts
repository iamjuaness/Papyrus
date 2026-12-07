import { useEffect, useRef } from "react";
import { openPdf } from "../reader/foliate";
import { openBook, setCover, type Book } from "./api";

/** Width of a drawn cover, enough for the largest place a cover is shown. */
const WIDTH = 420;

/** The first page of a PDF as a JPEG. */
async function firstPage(data: ArrayBuffer): Promise<Uint8Array> {
  const pdf = await openPdf(new File([data], "book.pdf"));
  try {
    const page = await createImageBitmap(await pdf.getCover(), {
      resizeWidth: WIDTH,
      resizeQuality: "high",
    });
    const canvas = new OffscreenCanvas(page.width, page.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    // A page without a background is white paper.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, page.width, page.height);
    context.drawImage(page, 0, 0);
    page.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    await pdf.destroy();
  }
}

/**
 * PDF files carry no cover, so the first page of each one is drawn here, one book at a
 * time, and kept by the library. A file that cannot be drawn keeps its generated binding.
 */
export function useDrawnCovers(books: Book[] | undefined, reload: () => Promise<void>) {
  const tried = useRef(new Set<number>());
  const busy = useRef(false);

  useEffect(() => {
    if (!books || busy.current) return;
    const pending = () =>
      books.filter(
        (b) =>
          b.format === "pdf" && !b.coverPath && b.available && !tried.current.has(b.id),
      );
    if (pending().length === 0) return;
    busy.current = true;
    void (async () => {
      let drawn = 0;
      for (const book of pending()) {
        tried.current.add(book.id);
        try {
          await setCover(book.id, await firstPage(await openBook(book.id)));
          drawn++;
          // Covers appear a few at a time, without reloading the library for each one.
          if (drawn % 5 === 0) await reload();
        } catch (error) {
          console.warn(`Sin portada para «${book.title}»:`, error);
        }
      }
      busy.current = false;
      if (drawn % 5 !== 0) await reload();
    })();
  }, [books, reload]);
}
