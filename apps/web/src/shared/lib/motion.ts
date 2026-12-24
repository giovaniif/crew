const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  let left: HTMLElement | null = copy;
  const drop = () => {
    left?.remove();
    left = null;
  };
  copy.addEventListener("animationend", (e) => e.target === e.currentTarget && drop());
  setTimeout(drop, 400);
  return drop;
}
