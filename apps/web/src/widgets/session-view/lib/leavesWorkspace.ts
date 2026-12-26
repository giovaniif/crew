const TAKES_ESCAPE = "input, textarea, select, [contenteditable=true], .xterm, .computer-screen";
const IN_FRONT = "dialog[open], .modal-backdrop, [data-anchored-panel], [role=dialog][aria-modal=true]";

export function leavesWorkspace(event: Pick<KeyboardEvent, "defaultPrevented" | "target">, page: Pick<Document, "querySelector"> = document): boolean {
  if (event.defaultPrevented || page.querySelector(IN_FRONT)) return false;
  const target = event.target as Partial<Element> | null;
  return !target?.closest?.(TAKES_ESCAPE);
}
