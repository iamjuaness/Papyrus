import { useCallback, useLayoutEffect, useRef, useState } from "react";

/**
 * Tracks the scroll position and inner size of a scroller, so long lists render only the
 * rows on screen (see `windowRange`). The position moves in steps of `step` pixels, so
 * scrolling within a step renders nothing.
 */
export function useScroller(step = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const onScroll = () => setScrollTop(Math.floor(scroller.scrollTop / step) * step);
    const observer = new ResizeObserver(() =>
      setSize({ width: scroller.clientWidth, height: scroller.clientHeight }),
    );
    observer.observe(scroller);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [step]);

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
