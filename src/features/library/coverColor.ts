import { useEffect, useState } from "react";
import { coverUrl } from "./api";
import type { Rgb } from "./shelf";

/** Average color of each cover, or null when it cannot be read. */
const colors = new Map<string, Rgb | null>();

/** The average color of a cover, read once per session. */
export function useCoverColor(path: string | null): Rgb | null {
  const [color, setColor] = useState(() => (path ? (colors.get(path) ?? null) : null));
  useEffect(() => {
    if (!path || colors.has(path)) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      let average: Rgb | null = null;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 4;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(image, 0, 0, 4, 4);
          const data = context.getImageData(0, 0, 4, 4).data;
          const sum: Rgb = [0, 0, 0];
          for (let i = 0; i < data.length; i += 4)
            for (let c = 0; c < 3; c++) sum[c] += data[i + c];
          average = sum.map((s) => Math.round(s / 16)) as Rgb;
        }
      } catch {
        // A cover the canvas may not read keeps the generated color.
      }
      colors.set(path, average);
      setColor(average);
    };
    image.onerror = () => colors.set(path, null);
    image.src = coverUrl(path);
  }, [path]);
  return color;
}
