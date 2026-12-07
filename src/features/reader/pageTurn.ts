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

/**
 * The transform that shows the next page on the back of a turning leaf: the page is mirrored
 * across the spine at `spine`, then across the fold. Two mirrors make a rotation, so the text
 * on the back reads the right way round. Returns the CSS `matrix()` values.
 */
export function backTransform(spine: number, mid: Point, normal: Point) {
  const { x: nx, y: ny } = normal;
  // Mirror across the fold: A = I - 2nnᵀ, t = 2(m·n)n.
  const a = [1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny];
  const k = 2 * (mid.x * nx + mid.y * ny);
  // Mirror across the spine first: x → 2s − x.
  return [
    -a[0],
    -a[2],
    a[1],
    a[3],
    a[0] * 2 * spine + k * nx,
    a[2] * 2 * spine + k * ny,
  ] as const;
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

const div = (className: string) => {
  const element = document.createElement("div");
  element.className = className;
  return element;
};

const points = (polygon: Point[]) => polygon.map(({ x, y }) => `${x},${y}`).join(" ");
const path = (...polygons: Point[][]) =>
  polygons
    .filter((p) => p.length > 2)
    .map((p) => `M${p.map(({ x, y }) => `${x} ${y}`).join("L")}Z`)
    .join("");

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A paginated chapter on screen: the iframe foliate-js draws it in and its scroll window. */
type Frame = { doc: Document; iframe: HTMLIFrameElement; container: HTMLElement };

type Renderer = HTMLElement & { getContents?: () => { doc: Document }[] };

/** Where the page that turns lies, in page pixels, and how it maps to its own coordinates. */
type LeafPlace = {
  /** Width of the leaf, from the spine (local x = 0) to its free edge. */
  width: number;
  height: number;
  toPage: (p: Point) => Point;
  toLocal: (p: Point) => Point;
  /** The half of the spread the leaf does not cover, or nothing for a single page. */
  rest: Point[];
};

/**
 * "Hoja real". The book lies open; the page lifts at its corner, curls over the spine and
 * shows the next page on its back, as paper does. Book text lives in an iframe that cannot
 * be bent, so the turn uses copies of the chapter: the reader moves to the next page at once,
 * a copy of the old page stays on top, clipped to the part not yet lifted, and a second copy
 * shows the new page on the back of the leaf. Fixed layouts (PDF, comics) have no copy; their
 * page folds over plain paper.
 */
export class Leaf {
  #page: HTMLElement;
  #view: () => (HTMLElement & { renderer?: Renderer }) | null;
  // The old page on top, and the back of the leaf.
  #old = div("leaf-old");
  #oldBox = div("leaf-box");
  #oldFrame = document.createElement("iframe");
  #backOuter = div("leaf-back-layer");
  #back = div("leaf-back-page");
  #backBox = div("leaf-box");
  #backFrame = document.createElement("iframe");
  #under = svg("svg", { class: "leaf leaf-under", "aria-hidden": "true" });
  #over = svg("svg", { class: "leaf", "aria-hidden": "true" });
  #shadow = svg("polygon", { fill: "url(#leaf-shadow)" });
  #curl = svg("polygon", { fill: "url(#leaf-curl)" });
  #paper = svg("polygon", { class: "leaf-back" });
  #light = svg("polygon", { fill: "url(#leaf-light)" });
  #gradients: Record<"shadow" | "curl" | "light", SVGLinearGradientElement>;
  /** What the copies hold: the chapter document, as it was laid out. */
  #copy: { key: string; doc: Document } | null = null;
  #backDoc: Document | null = null;
  #version = 0;
  #timer = 0;
  #hurry = false;
  speed = 1;

  constructor(
    page: HTMLElement,
    view: () => (HTMLElement & { renderer?: Renderer }) | null,
  ) {
    this.#page = page;
    this.#view = view;
    for (const frame of [this.#oldFrame, this.#backFrame]) {
      // A copy never runs scripts; the CSP blocks them as well.
      frame.setAttribute("sandbox", "allow-same-origin");
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
    }
    this.#oldBox.append(this.#oldFrame);
    this.#old.append(this.#oldBox);
    this.#backBox.append(this.#backFrame);
    this.#back.append(this.#backBox);
    this.#backOuter.append(this.#back);

    const gradient = (id: string, stops: [string, string][]) => {
      const element = svg("linearGradient", { id, gradientUnits: "userSpaceOnUse" });
      for (const [offset, color] of stops)
        element.append(svg("stop", { offset, "stop-color": color }));
      return element;
    };
    this.#gradients = {
      shadow: gradient("leaf-shadow", [
        ["0", "rgb(0 0 0 / 42%)"],
        ["1", "rgb(0 0 0 / 0%)"],
      ]),
      // The flat page darkens where it starts to curl up.
      curl: gradient("leaf-curl", [
        ["0", "rgb(0 0 0 / 16%)"],
        ["1", "rgb(0 0 0 / 0%)"],
      ]),
      // The back of the leaf: dark in the fold, a bright ridge, then evenly lit.
      light: gradient("leaf-light", [
        ["0", "rgb(0 0 0 / 30%)"],
        ["0.1", "rgb(255 255 255 / 24%)"],
        ["0.35", "rgb(255 255 255 / 6%)"],
        ["1", "rgb(0 0 0 / 10%)"],
      ]),
    };
    const defs = svg("defs");
    defs.append(...Object.values(this.#gradients));
    this.#under.append(defs, this.#shadow, this.#curl);
    this.#over.append(this.#paper, this.#light);
    page.append(this.#old, this.#under, this.#backOuter, this.#over);
    this.#hide();
  }

  /** The layout or the styles changed: the copies must be taken again. */
  invalidate() {
    this.#version++;
    this.prepare();
  }

  /** Takes copies of the chapter on screen once the reader stops turning. */
  prepare() {
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => void this.#takeCopies(), 250);
  }

  /** Where the spine of an open spread lies across the page, or `null` for one page. */
  spine(): number | null {
    const frame = this.#frame();
    if (!frame) return null;
    const { spread, spine } = this.#geometry(frame);
    return spread ? spine : null;
  }

  /** Finishes the running animation at once, so a new turn never waits. */
  hurry() {
    this.#hurry = true;
  }

  #frame(): Frame | null {
    const renderer = this.#view()?.renderer;
    if (renderer?.localName !== "foliate-paginator") return null;
    if (renderer.getAttribute("flow") === "scrolled") return null;
    const doc = renderer.getContents?.()[0]?.doc;
    const iframe = doc?.defaultView?.frameElement;
    const container = iframe?.parentElement?.parentElement;
    if (!doc || !(iframe instanceof HTMLIFrameElement) || !container) return null;
    return { doc, iframe, container };
  }

  #key({ doc, iframe, container }: Frame) {
    const { width, height } = iframe.getBoundingClientRect();
    return `${doc.URL}|${width}|${height}|${container.clientWidth}|${this.#version}`;
  }

  async #load(frame: HTMLIFrameElement, doc: Document) {
    const loaded = new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 2000);
      frame.addEventListener(
        "load",
        () => {
          window.clearTimeout(timer);
          resolve(true);
        },
        { once: true },
      );
    });
    frame.srcdoc = `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
    if (!(await loaded)) return false;
    await frame.contentDocument?.fonts.ready;
    return true;
  }

  async #takeCopies() {
    const frame = this.#frame();
    if (!frame || this.#busy) return;
    const key = this.#key(frame);
    if (this.#copy?.key === key) return;
    this.#copy = null;
    const [a, b] = await Promise.all([
      this.#load(this.#oldFrame, frame.doc),
      this.#load(this.#backFrame, frame.doc),
    ]);
    // The reader may have moved on while the copies loaded.
    if (a && b && this.#frame()?.doc === frame.doc && this.#key(frame) === key) {
      this.#copy = { key, doc: frame.doc };
      this.#backDoc = frame.doc;
    }
  }

  #busy = false;

  /** Page, scroll window and spine, in page pixels. */
  #geometry(frame: Frame) {
    const page = this.#page.getBoundingClientRect();
    const box = frame.container.getBoundingClientRect();
    const columns = parseFloat(
      frame.doc.documentElement.style.getPropertyValue("column-width"),
    );
    const spread = columns > 0 && box.width > columns * 1.5;
    return {
      page,
      box,
      spread,
      spine: spread ? box.left + box.width / 2 - page.left : 0,
    };
  }

  /** Puts a copy where the real chapter is, showing the same page. */
  #place(box: HTMLElement, copy: HTMLIFrameElement, frame: Frame) {
    const page = this.#page.getBoundingClientRect();
    const window_ = frame.container.getBoundingClientRect();
    const text = frame.iframe.getBoundingClientRect();
    Object.assign(box.style, {
      left: `${window_.left - page.left}px`,
      top: `${window_.top - page.top}px`,
      width: `${window_.width}px`,
      height: `${window_.height}px`,
    });
    Object.assign(copy.style, {
      left: `${text.left - window_.left}px`,
      top: `${text.top - window_.top}px`,
      width: `${text.width}px`,
      height: `${text.height}px`,
    });
    // Highlights are drawn over the chapter, outside it: they travel with the copy.
    box.querySelector(":scope > svg")?.remove();
    const marks = frame.iframe.parentElement?.querySelector<SVGElement>(":scope > svg");
    if (!marks) return;
    const drawn = marks.getBoundingClientRect();
    const clone = marks.cloneNode(true) as SVGElement;
    Object.assign(clone.style, {
      position: "absolute",
      margin: "0",
      left: `${drawn.left - window_.left}px`,
      top: `${drawn.top - window_.top}px`,
      width: `${drawn.width}px`,
      height: `${drawn.height}px`,
    });
    box.append(clone);
  }

  #leaf(width: number, height: number, spine: number, spread: boolean, forward: boolean) {
    if (spread && !forward) {
      // The left page, mirrored so its spine is at local x = 0.
      const mirror = (p: Point) => ({ x: spine - p.x, y: p.y });
      return {
        width: spine,
        height,
        toPage: mirror,
        toLocal: mirror,
        rest: [
          { x: spine, y: 0 },
          { x: width, y: 0 },
          { x: width, y: height },
          { x: spine, y: height },
        ],
      } satisfies LeafPlace;
    }
    return {
      width: width - spine,
      height,
      toPage: (p: Point) => ({ x: p.x + spine, y: p.y }),
      toLocal: (p: Point) => ({ x: p.x - spine, y: p.y }),
      rest: spread
        ? [
            { x: 0, y: 0 },
            { x: spine, y: 0 },
            { x: spine, y: height },
            { x: 0, y: height },
          ]
        : [],
    } satisfies LeafPlace;
  }

  #hide() {
    for (const layer of [this.#old, this.#under, this.#backOuter, this.#over])
      layer.style.display = "none";
    const sheet = this.#view();
    if (sheet) sheet.style.clipPath = "";
  }

  /**
   * Draws the leaf with its `corner` (in leaf coordinates) brought to `hand`. `returning`
   * is a single page coming back from the left, flat where it has landed.
   */
  #draw(
    place: LeafPlace,
    spine: number,
    corner: Point,
    hand: Point,
    mode: "copies" | "paper",
    returning = false,
  ) {
    const { width, height, toPage } = place;
    const f = fold(width, height, corner, reach(width, height, corner, hand));
    const front = f.front.map(toPage);
    const lifted = f.lifted.map(toPage);
    const back = f.back.map(toPage);
    const mid = toPage(f.mid);
    const ahead = toPage({ x: f.mid.x + f.normal.x, y: f.mid.y + f.normal.y });
    const normal = { x: ahead.x - mid.x, y: ahead.y - mid.y };

    if (mode === "copies") {
      const visible = returning ? [lifted] : [place.rest, front];
      this.#old.style.clipPath = `path("${path(...visible) || "M0 0Z"}")`;
      this.#old.style.display = "";
    } else {
      const sheet = this.#view();
      if (sheet) sheet.style.clipPath = `path("${path(front) || "M0 0Z"}")`;
    }

    // The back of the leaf shows the next page when there is a copy of it.
    const showBack = mode === "copies" && place.rest.length > 0 && this.#backReady;
    if (showBack && back.length > 2) {
      const [a, b, c, d, e, g] = backTransform(spine, mid, normal);
      this.#back.style.transform = `matrix(${a},${b},${c},${d},${e},${g})`;
      const mirrored = lifted.map((p) => ({ x: 2 * spine - p.x, y: p.y }));
      this.#back.style.clipPath = `path("${path(mirrored)}")`;
      this.#backOuter.style.display = "";
      this.#paper.setAttribute("points", "");
    } else {
      this.#backOuter.style.display = "none";
      this.#paper.setAttribute("points", points(back));
    }

    this.#shadow.setAttribute("points", points(returning ? [] : lifted));
    this.#curl.setAttribute("points", points(returning ? [] : front));
    this.#light.setAttribute("points", points(back));
    const line = (gradient: SVGElement, length: number) => {
      gradient.setAttribute("x1", `${mid.x}`);
      gradient.setAttribute("y1", `${mid.y}`);
      gradient.setAttribute("x2", `${mid.x + normal.x * length}`);
      gradient.setAttribute("y2", `${mid.y + normal.y * length}`);
    };
    line(this.#gradients.shadow, Math.min(f.depth, 90) + 1);
    line(this.#gradients.curl, -Math.min(f.depth * 0.6, 50) - 1);
    line(this.#gradients.light, -f.depth - 1);
    this.#under.style.display = "";
    this.#over.style.display = "";
  }

  #backReady = false;

  /** Shows the page the reader moved to on the back copy, taking a new copy if needed. */
  async #prepareBack() {
    const frame = this.#frame();
    this.#backReady = false;
    if (!frame) return;
    if (this.#backDoc !== frame.doc) {
      // A new chapter: copy it while the leaf already turns.
      const doc = frame.doc;
      void this.#load(this.#backFrame, doc).then((ok) => {
        if (!ok || this.#frame()?.doc !== doc) return;
        this.#backDoc = doc;
        this.#place(this.#backBox, this.#backFrame, frame);
        this.#backReady = true;
      });
      return;
    }
    this.#place(this.#backBox, this.#backFrame, frame);
    this.#backReady = true;
  }

  #animate(
    draw: (hand: Point) => void,
    corner: Point,
    from: Point,
    to: Point,
    height: number,
    share = 1,
  ) {
    const lift = (corner.y > height / 2 ? -1 : 1) * height * 0.12 * share;
    const duration = BASE_MS * this.speed * share;
    const start = performance.now();
    return new Promise<void>((resolve) => {
      const frame = (now: number) => {
        const t =
          this.#hurry || duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
        const e = ease(t);
        draw({
          x: from.x + (to.x - from.x) * e,
          y: from.y + (to.y - from.y) * e + lift * Math.sin(Math.PI * e),
        });
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  /**
   * Sets a turn up: with copies, the old page covers the reader, which moves at once.
   * Returns how to draw the leaf, or `null` when there is nothing to animate.
   */
  async #begin(forward: boolean, move: () => Promise<void>) {
    this.#busy = true;
    this.#hurry = false;
    const frame = this.#frame();
    const { width, height } = this.#page.getBoundingClientRect();
    const ready =
      frame !== null &&
      this.#copy?.doc === frame.doc &&
      this.#copy.key === this.#key(frame);
    if (frame && ready) {
      const { spread, spine } = this.#geometry(frame);
      const place = this.#leaf(width, height, spine, spread, forward);
      const returning = !spread && !forward;
      this.#place(this.#oldBox, this.#oldFrame, frame);
      this.#old.style.clipPath = "";
      this.#old.style.display = "";
      await move();
      await this.#prepareBack();
      return {
        place,
        returning,
        moved: true,
        draw: (corner: Point, hand: Point) =>
          this.#draw(place, spine, corner, hand, "copies", returning),
      };
    }
    // No copy: the real page folds and plain paper shows under it.
    const place = this.#leaf(width, height, 0, false, true);
    return {
      place,
      returning: !forward,
      moved: false,
      draw: (corner: Point, hand: Point) =>
        this.#draw(place, 0, corner, hand, "paper", !forward),
    };
  }

  async #end(fadeIn: boolean) {
    this.#hide();
    this.#busy = false;
    if (fadeIn && !this.#hurry)
      await this.#view()?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 140 * this.speed,
        easing: "ease-out",
      }).finished;
    this.prepare();
  }

  /** A whole turn, as from a key press or a click. */
  async turn(forward: boolean, move: () => Promise<void>) {
    const turn = await this.#begin(forward, move);
    const { width, height } = turn.place;
    const corner = { x: width, y: height };
    const gone = { x: -width, y: height };
    const draw = (hand: Point) => turn.draw(corner, hand);
    if (turn.returning) {
      draw(gone);
      if (!turn.moved) await move();
      await this.#animate(draw, corner, gone, corner, height);
      return this.#end(false);
    }
    await this.#animate(draw, corner, corner, gone, height);
    if (!turn.moved) await move();
    return this.#end(!turn.moved);
  }

  /**
   * Follows a pointer that grabbed the page near an edge. Going forward the corner stays
   * under the pointer; a single page coming back follows with its fold. Releasing past the
   * middle, or with a flick, completes the turn; otherwise the page falls back. A click
   * without dragging turns.
   */
  async drag(
    target: HTMLElement,
    start: PointerEvent,
    forward: boolean,
    move: (forward: boolean) => Promise<void>,
  ) {
    const turn = await this.#begin(forward, () => move(forward));
    const { place, returning } = turn;
    const { width, height } = place;
    const box = this.#page.getBoundingClientRect();
    const local = (event: PointerEvent) =>
      place.toLocal({ x: event.clientX - box.left, y: event.clientY - box.top });
    const first = local(start);
    const corner = { x: width, y: first.y < height / 2 ? 0 : height };
    const gone = { x: -width, y: corner.y };
    const handAt = (p: Point) => (returning ? { x: 2 * p.x - width, y: p.y } : p);
    const draw = (hand: Point) => turn.draw(corner, hand);

    let pointer = first;
    let speed = 0;
    let travelled = 0;
    let time = start.timeStamp;
    let back: Promise<void> | undefined;
    if (returning) {
      draw(gone);
      if (!turn.moved) back = move(false);
    } else draw(corner);
    target.setPointerCapture(start.pointerId);
    await new Promise<void>((resolve) => {
      const onMove = (event: PointerEvent) => {
        const next = local(event);
        const dt = Math.max(1, event.timeStamp - time);
        speed = (next.x - pointer.x) / dt;
        travelled += Math.hypot(next.x - pointer.x, next.y - pointer.y);
        pointer = next;
        time = event.timeStamp;
        draw(handAt(pointer));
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
    if (!returning) {
      if (tap || pointer.x < width / 2 || speed < -0.6) {
        await this.#animate(
          draw,
          corner,
          tap ? corner : hand,
          gone,
          height,
          tap ? 1 : 0.6,
        );
        if (!turn.moved) await move(forward);
        return this.#end(!turn.moved);
      }
      await this.#animate(draw, corner, hand, corner, height, 0.4);
      // Cancelled: the copy of the old page still covers the reader while it goes back.
      if (turn.moved) await move(!forward);
      return this.#end(false);
    }
    if (tap || pointer.x > width / 2 || speed > 0.6) {
      await this.#animate(draw, corner, hand, corner, height, 0.6);
      return this.#end(false);
    }
    await this.#animate(draw, corner, hand, gone, height, 0.4);
    await move(true);
    return this.#end(false);
  }

  destroy() {
    window.clearTimeout(this.#timer);
    for (const layer of [this.#old, this.#under, this.#backOuter, this.#over])
      layer.remove();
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
