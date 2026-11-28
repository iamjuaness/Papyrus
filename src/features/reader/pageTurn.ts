export type Animation = "leaf" | "slide" | "fade" | "none";

export const ANIMATIONS: { value: Animation; label: string }[] = [
  { value: "leaf", label: "Hoja real" },
  { value: "slide", label: "Deslizar" },
  { value: "fade", label: "Fundido" },
  { value: "none", label: "Ninguna" },
];

export type Point = { x: number; y: number };

/** Keeps the part of a convex polygon where `inside` is zero or more (Sutherland–Hodgman). */
function clip(polygon: Point[], inside: (p: Point) => number) {
  const out: Point[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const da = inside(a);
    const db = inside(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  });
  return out;
}

/**
 * Folds a `width` x `height` page by bringing `corner` to `hand`. The fold is the line halfway
 * between them. Returns, in page pixels, the part still lying flat (`front`), the part lifted
 * off the page (`lifted`) and where that part lands, seen from behind (`back`).
 */
export function fold(width: number, height: number, corner: Point, hand: Point) {
  const page = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const dx = corner.x - hand.x;
  const dy = corner.y - hand.y;
  const distance = Math.hypot(dx, dy);
  const mid = { x: (corner.x + hand.x) / 2, y: (corner.y + hand.y) / 2 };
  const normal = distance ? { x: dx / distance, y: dy / distance } : { x: 1, y: 0 };
  if (distance < 0.5) return { front: page, lifted: [], back: [], mid, normal, depth: 0 };

  const side = (p: Point) => (p.x - mid.x) * normal.x + (p.y - mid.y) * normal.y;
  const lifted = clip(page, side);
  const back = lifted.map((p) => {
    const d = side(p);
    return { x: p.x - 2 * d * normal.x, y: p.y - 2 * d * normal.y };
  });
  return {
    front: clip(page, (p) => -side(p)),
    lifted,
    back,
    mid,
    normal,
    depth: distance / 2,
  };
}

function within(p: Point, centre: Point, radius: number): Point {
  const d = Math.hypot(p.x - centre.x, p.y - centre.y);
  if (d <= radius) return p;
  return {
    x: centre.x + ((p.x - centre.x) * radius) / d,
    y: centre.y + ((p.y - centre.y) * radius) / d,
  };
}

/** Paper does not stretch: the corner stays within reach of both ends of the spine (x = 0). */
export function reach(width: number, height: number, corner: Point, hand: Point) {
  const near = within(hand, { x: 0, y: corner.y }, width);
  return within(near, { x: 0, y: height - corner.y }, Math.hypot(width, height));
}

const SVG = "http://www.w3.org/2000/svg";
const BASE_MS = 650;

const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
) => {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes))
    element.setAttribute(name, value);
  return element;
};

const points = (polygon: Point[]) => polygon.map(({ x, y }) => `${x},${y}`).join(" ");

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * "Hoja real": the page folds along a line that follows the corner, shows its blank back and
 * casts a shadow on the paper beneath. Book text lives in an iframe that cannot be bent, so
 * the flat part is the real page clipped to shape and the back is drawn on top in SVG.
 * Under the page there is plain paper until the next page appears.
 */
export class Leaf {
  #page: HTMLElement;
  #sheet: () => HTMLElement | null;
  #layer = svg("svg", { class: "leaf", "aria-hidden": "true" });
  #shadow = svg("polygon", { fill: "url(#leaf-shadow)" });
  #back = svg("polygon", { class: "leaf-back" });
  #light = svg("polygon", { fill: "url(#leaf-light)" });
  #shadowGradient = svg("linearGradient", {
    id: "leaf-shadow",
    gradientUnits: "userSpaceOnUse",
  });
  #lightGradient = svg("linearGradient", {
    id: "leaf-light",
    gradientUnits: "userSpaceOnUse",
  });
  #hurry = false;
  speed = 1;

  constructor(page: HTMLElement, sheet: () => HTMLElement | null) {
    this.#page = page;
    this.#sheet = sheet;
    const stops = (gradient: SVGElement, list: [string, string][]) => {
      for (const [offset, color] of list) {
        gradient.append(svg("stop", { offset, "stop-color": color }));
      }
    };
    stops(this.#shadowGradient, [
      ["0", "rgb(0 0 0 / 40%)"],
      ["1", "rgb(0 0 0 / 0%)"],
    ]);
    stops(this.#lightGradient, [
      ["0", "rgb(0 0 0 / 22%)"],
      ["0.18", "rgb(255 255 255 / 20%)"],
      ["1", "rgb(0 0 0 / 10%)"],
    ]);
    const drop = svg("filter", {
      id: "leaf-drop",
      x: "-50%",
      y: "-50%",
      width: "200%",
      height: "200%",
    });
    drop.append(
      svg("feDropShadow", {
        dx: "0",
        dy: "0",
        stdDeviation: "6",
        "flood-opacity": "0.35",
      }),
    );
    const defs = svg("defs");
    defs.append(this.#shadowGradient, this.#lightGradient, drop);
    const flap = svg("g", { filter: "url(#leaf-drop)" });
    flap.append(this.#back, this.#light);
    this.#layer.append(defs, this.#shadow, flap);
    this.#layer.style.display = "none";
    page.append(this.#layer);
  }

  get #size() {
    const { width, height } = this.#page.getBoundingClientRect();
    return { width, height };
  }

  /** Finishes the running animation at once, so a new turn never waits. */
  hurry() {
    this.#hurry = true;
  }

  draw(corner: Point, hand: Point) {
    const { width, height } = this.#size;
    const f = fold(width, height, corner, reach(width, height, corner, hand));
    const sheet = this.#sheet();
    if (sheet) {
      sheet.style.clipPath = f.front.length
        ? `polygon(${f.front.map(({ x, y }) => `${x}px ${y}px`).join(",")})`
        : "polygon(0 0, 0 0, 0 0)";
    }
    this.#shadow.setAttribute("points", points(f.lifted));
    this.#back.setAttribute("points", points(f.back));
    this.#light.setAttribute("points", points(f.back));
    const line = (gradient: SVGElement, length: number) => {
      gradient.setAttribute("x1", `${f.mid.x}`);
      gradient.setAttribute("y1", `${f.mid.y}`);
      gradient.setAttribute("x2", `${f.mid.x + f.normal.x * length}`);
      gradient.setAttribute("y2", `${f.mid.y + f.normal.y * length}`);
    };
    line(this.#shadowGradient, Math.min(f.depth, 90) + 1);
    line(this.#lightGradient, -f.depth - 1);
    this.#layer.style.display = "";
  }

  reset() {
    const sheet = this.#sheet();
    if (sheet) sheet.style.clipPath = "";
    this.#layer.style.display = "none";
  }

  #animate(corner: Point, from: Point, to: Point, share = 1) {
    const { height } = this.#size;
    const lift = (corner.y > height / 2 ? -1 : 1) * height * 0.12 * share;
    const duration = BASE_MS * this.speed * share;
    const start = performance.now();
    return new Promise<void>((resolve) => {
      const frame = (now: number) => {
        const t =
          this.#hurry || duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
        const e = ease(t);
        this.draw(corner, {
          x: from.x + (to.x - from.x) * e,
          y: from.y + (to.y - from.y) * e + lift * Math.sin(Math.PI * e),
        });
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  /** The page is fully lifted: show the next one under it. */
  async #uncover(move: () => Promise<void>) {
    await move();
    this.reset();
    if (this.#hurry) return;
    await this.#sheet()?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 140 * this.speed,
      easing: "ease-out",
    }).finished;
  }

  /** A whole turn, as from a key press or a click. */
  async turn(forward: boolean, move: () => Promise<void>) {
    this.#hurry = false;
    const { width, height } = this.#size;
    const corner = { x: width, y: height };
    const gone = { x: -width, y: height };
    if (forward) {
      await this.#animate(corner, corner, gone);
      await this.#uncover(move);
    } else {
      this.draw(corner, gone);
      await move();
      await this.#animate(corner, gone, corner);
      this.reset();
    }
  }

  /**
   * Follows a pointer that grabbed the page near an edge. Going forward the corner stays
   * under the pointer; going back the fold does. Releasing past the middle, or with a flick,
   * completes the turn; otherwise the page falls back. A click without dragging turns.
   */
  async drag(
    target: HTMLElement,
    start: PointerEvent,
    forward: boolean,
    move: (forward: boolean) => Promise<void>,
  ) {
    this.#hurry = false;
    const box = this.#page.getBoundingClientRect();
    const { width, height } = box;
    const local = (event: PointerEvent) => ({
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    });
    const first = local(start);
    const corner = { x: width, y: first.y < height / 2 ? 0 : height };
    const gone = { x: -width, y: corner.y };
    const handAt = (p: Point) => (forward ? p : { x: 2 * p.x - width, y: p.y });

    let pointer = first;
    let speed = 0;
    let travelled = 0;
    let time = start.timeStamp;
    let back: Promise<void> | undefined;
    if (!forward) {
      this.draw(corner, gone);
      back = move(false);
    }
    target.setPointerCapture(start.pointerId);
    await new Promise<void>((resolve) => {
      const onMove = (event: PointerEvent) => {
        const next = local(event);
        const dt = Math.max(1, event.timeStamp - time);
        speed = (next.x - pointer.x) / dt;
        travelled += Math.hypot(next.x - pointer.x, next.y - pointer.y);
        pointer = next;
        time = event.timeStamp;
        this.draw(corner, handAt(pointer));
      };
      const onUp = () => {
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("pointercancel", onUp);
        resolve();
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
      target.addEventListener("pointercancel", onUp);
    });
    await back;

    const hand = handAt(pointer);
    const tap = travelled < 6;
    if (forward) {
      if (tap || pointer.x < width / 2 || speed < -0.6) {
        await this.#animate(corner, tap ? corner : hand, gone, tap ? 1 : 0.6);
        await this.#uncover(() => move(true));
      } else {
        await this.#animate(corner, hand, corner, 0.4);
        this.reset();
      }
    } else if (tap || pointer.x > width / 2 || speed > 0.6) {
      await this.#animate(corner, hand, corner, 0.6);
      this.reset();
    } else {
      await this.#animate(corner, hand, gone, 0.4);
      await move(true);
      this.reset();
    }
  }

  destroy() {
    this.#layer.remove();
  }
}

/** "Fundido": the page fades out and the next one fades in. */
export async function fade(page: HTMLElement, move: () => Promise<void>, speed: number) {
  await page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 * speed })
    .finished;
  await move();
  await page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 * speed })
    .finished;
}
