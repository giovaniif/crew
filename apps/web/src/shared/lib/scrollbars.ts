export function reserveScrollbars(root = document.documentElement) {
  const box = document.createElement("div");
  box.className = "scrollbar-probe";
  root.append(box);
  const width = () => box.offsetWidth - box.clientWidth;
  if (width() > 0) {
    root.classList.add("classic-scrollbars");
    root.style.setProperty("--scrollbar-w", `${width()}px`);
  }
  box.remove();
}
