// Scrollbars that take room (Windows, Linux, a Mac set to always show them) are
// drawn slim and given their room from the start, so nothing shifts when a
// list grows past its box. Ones that float over the page (phones, most Macs)
// take none and stay the system's own.
export function reserveScrollbars(root = document.documentElement) {
  const box = document.createElement("div");
  box.className = "scrollbar-probe";
  root.append(box);
  const width = () => box.offsetWidth - box.clientWidth;
  if (width() > 0) {
    root.classList.add("classic-scrollbars");
    // Read again: the slim style changed it. What sits above or below a
    // scrolling area gives up as much, to keep one edge with it.
    root.style.setProperty("--scrollbar-w", `${width()}px`);
  }
  box.remove();
}
