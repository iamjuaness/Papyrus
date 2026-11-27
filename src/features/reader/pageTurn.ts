export type Animation = "leaf" | "slide" | "none";

export const ANIMATIONS: { value: Animation; label: string }[] = [
  { value: "leaf", label: "Hoja real" },
  { value: "slide", label: "Deslizar" },
  { value: "none", label: "Ninguna" },
];

const LIFTED = "perspective(3200px) rotateY(-80deg)";
const FLAT = "perspective(3200px) rotateY(0deg)";

/**
 * Prototype of "Hoja real": the book text lives in an iframe that cannot be curved, so the
 * page turns on its spine in 3D and darkens as it lifts. Going forward, the page lifts away
 * and the next one is uncovered from under its shadow; going back, the page is laid down.
 */
export async function turnLeaf(
  page: HTMLElement,
  forward: boolean,
  move: () => Promise<void>,
) {
  page.style.transformOrigin = "left center";
  if (forward) {
    const lift = page.animate(
      [
        { transform: FLAT, filter: "brightness(1)" },
        { transform: LIFTED, filter: "brightness(0.55)" },
      ],
      { duration: 260, easing: "cubic-bezier(.4,0,.9,.6)", fill: "forwards" },
    );
    await lift.finished;
    await move();
    lift.cancel();
    await page.animate([{ filter: "brightness(0.7)" }, { filter: "brightness(1)" }], {
      duration: 220,
      easing: "ease-out",
    }).finished;
  } else {
    await move();
    await page.animate(
      [
        { transform: LIFTED, filter: "brightness(0.55)" },
        { transform: FLAT, filter: "brightness(1)" },
      ],
      { duration: 320, easing: "cubic-bezier(.2,.6,.4,1)" },
    ).finished;
  }
}
