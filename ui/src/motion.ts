// Things that open are animated by CSS (the motion tokens in styles.css). React
// removes what closes at once, so its way out plays on a copy that nothing can
// reach: no focus, no clicks, not read out.

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fades out a copy of `el`, which must still be in the page. Returns how to drop it early. */
export function leave(el: HTMLElement): (() => void) | undefined {
  if (calm() || !el.parentNode || !el.animate) return;
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-anchored-panel");
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.dataset.leaving = "";
  el.parentNode.append(copy);
  copy.scrollTop = el.scrollTop;
  const drop = () => copy.remove();
  // The CSS animation of [data-leaving] ends it; the timer is for a page whose
  // animations never run (a hidden tab).
  copy.addEventListener("animationend", (e) => e.target === copy && drop());
  setTimeout(drop, 400);
  return drop;
}
