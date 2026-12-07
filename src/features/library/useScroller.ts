import { useCallback, useLayoutEffect, useRef, useState } from "react";

/** Where each remembered list was left, for as long as the app is open. */
const memory = new Map<string, number>();

/**
 * Tracks the scroll position and inner size of a scroller, so long lists render only the
 * rows on screen (see `windowRange`). The position moves in steps of `step` pixels, so
 * scrolling within a step renders nothing. A scroller with a `name` comes back where it
 * was left, after reading a book or changing views.
 */
export function useScroller(step = 1, name?: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const onScroll = () => {
      setScrollTop(Math.floor(scroller.scrollTop / step) * step);
      if (name && restored) memory.set(name, scroller.scrollTop);
    };
    let restored = false;
    const observer = new ResizeObserver(() => {
      setSize({ width: scroller.clientWidth, height: scroller.clientHeight });
      // The rows have no height until the size is known: restore after they render.
      if (!restored)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const saved = name ? memory.get(name) : undefined;
            if (saved !== undefined) scroller.scrollTop = saved;
            restored = true;
            onScroll();
          }),
        );
    });
    observer.observe(scroller);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [step, name]);

  /** Scrolls the least needed for the band from `top` to `bottom` to be visible. */
  const reveal = useCallback(
    (top: number, bottom: number) => {
      const scroller = ref.current;
      if (!scroller) return;
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (bottom > scroller.scrollTop + scroller.clientHeight)
        scroller.scrollTop = bottom - scroller.clientHeight;
      setScrollTop(Math.floor(scroller.scrollTop / step) * step);
    },
    [step],
  );

  return { ref, scrollTop, ...size, reveal };
}
