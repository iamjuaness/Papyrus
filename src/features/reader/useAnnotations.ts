import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  deleteAnnotation,
  listAnnotations,
  saveAnnotation,
  type Annotation,
} from "../library/api";
import type { FoliateView } from "./foliate";

const drawing = (a: Annotation) => ({ value: a.cfi, color: a.color });

/**
 * The bookmarks and highlights of the open book, kept in the library and drawn over the
 * text. `ref` holds the current list for the reader's event handlers.
 */
export function useAnnotations(
  book: number,
  view: RefObject<FoliateView | null>,
  fail: (error: unknown) => void,
) {
  const [list, setList] = useState<Annotation[]>([]);
  const ref = useRef<Annotation[]>([]);

  /** Draws the highlights of the chapters on screen; again after a chapter loads. */
  const draw = useCallback(() => {
    // Before the book is open there is nothing to draw on; opening it draws them.
    if (!view.current?.book) return;
    for (const a of ref.current)
      if (a.kind === "highlight") view.current?.addAnnotation(drawing(a)).catch(() => {});
  }, [view]);

  const reload = useCallback(
    () =>
      listAnnotations(book).then((next) => {
        ref.current = next;
        setList(next);
        draw();
      }, fail),
    [book, draw, fail],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(
    (annotation: Annotation) => saveAnnotation(annotation).then(reload, fail),
    [reload, fail],
  );

  const remove = useCallback(
    (annotation: Annotation) =>
      deleteAnnotation(annotation.id).then(() => {
        if (annotation.kind === "highlight")
          view.current?.deleteAnnotation(drawing(annotation)).catch(() => {});
        return reload();
      }, fail),
    [view, reload, fail],
  );

  return { list, ref, draw, save, remove };
}
