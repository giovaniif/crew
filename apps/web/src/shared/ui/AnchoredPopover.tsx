import { createContext, type ReactNode, type RefObject, useContext, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { leave } from "@/shared/lib";

const Depth = createContext(0);
const SCROLL_SLACK = 4;
const PHONE = 700;
let lastClosed: { label: string; at: number; drop?: () => void } | null = null;
const SWAP_MS = 60;
const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex='0']";

export function AnchoredPopover({
  anchor,
  label,
  children,
  onClose,
  onEscape,
  variant = "",
}: {
  anchor: RefObject<HTMLElement | null>;
  label: string;
  children: ReactNode;
  onClose(): void;
  onEscape?(): void;
  variant?: string;
}) {
  const depth = useContext(Depth);
  const layer = (variant === "archived-popover" ? 36 : 60) + depth * 2;
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const rowMenu = variant === "row-menu";
  const scrim = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panel.current;
    const behind = scrim.current;
    if (lastClosed && lastClosed.label === label && performance.now() - lastClosed.at < SWAP_MS) {
      lastClosed.drop?.();
      if (el) el.dataset.swapped = "";
      if (behind) behind.dataset.swapped = "";
    }
    return () => {
      const drops = [behind, el].map((node) => node && leave(node));
      lastClosed = { label, at: performance.now(), drop: () => drops.forEach((drop) => drop?.()) };
    };
  }, []);
  const usage = variant === "usage-popover";
  useLayoutEffect(() => {
    const el = panel.current;
    const trigger = anchor.current;
    if (!el || !trigger) return;
    const viewport = window.visualViewport;
    const opened = trigger.getBoundingClientRect();
    const position = () => {
      const width = viewport?.width ?? innerWidth;
      const height = viewport?.height ?? innerHeight;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const phone = width <= PHONE;
      const r = trigger.getBoundingClientRect();
      const above = r.top - topEdge - 14;
      const below = topEdge + height - r.bottom - 14;
      const usageBelow = below >= 400 || below >= above;
      const room = Math.max(above, below);
      el.style.maxHeight = `${phone ? Math.max(0, Math.min(height - 16, height * 0.88)) : usage ? Math.min(480, Math.max(0, usageBelow ? below : above)) : room >= 96 ? room : height - 16}px`;
      el.style.maxWidth = `${Math.max(0, width - (phone ? 0 : 16))}px`;
      el.style.width = phone ? `${width}px` : "";
      const laidOut = getComputedStyle(el);
      const box = { width: parseFloat(laidOut.width), height: parseFloat(laidOut.height) };
      if (phone) {
        el.style.left = `${leftEdge}px`;
        el.style.top = `${topEdge + height - box.height}px`;
        return;
      }
      const left = rowMenu || (usage && (r.left + r.right) / 2 > leftEdge + width / 2) ? r.right - box.width : r.left;
      const opensAbove = rowMenu ? below < box.height && above > below : above >= box.height + 2 || above > below;
      const top = usage ? (usageBelow ? r.bottom + 6 : r.top - box.height - 6) : opensAbove ? r.top - box.height - 8 : r.bottom + 8;
      el.style.left = `${Math.max(leftEdge + 8, Math.min(left, leftEdge + width - box.width - 8))}px`;
      el.style.top = `${Math.max(topEdge + 8, Math.min(top, topEdge + height - box.height - 8))}px`;
      const upward = usage ? !usageBelow : opensAbove;
      el.style.transformOrigin = `${left === r.left ? "left" : "right"} ${upward ? "bottom" : "top"}`;
    };
    position();
    const chosen = el.querySelectorAll<HTMLElement>("[aria-checked=true], [aria-current=true]");
    const selected = chosen[chosen.length - 1];
    const first = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].find((item) => item.getClientRects().length);
    (first instanceof HTMLInputElement ? first : (selected ?? first ?? el)).focus({ preventScroll: true });
    for (const item of chosen) item.scrollIntoView({ block: "nearest" });
    const resize = new ResizeObserver(position);
    resize.observe(el);
    window.addEventListener("resize", position);
    const onScroll = (event: Event) => {
      const sheet = (viewport?.width ?? innerWidth) <= PHONE;
      const outside = !(event.target instanceof Node) || !el.contains(event.target);
      const now = trigger.getBoundingClientRect();
      const moved = Math.abs(now.top - opened.top) + Math.abs(now.left - opened.left) > SCROLL_SLACK;
      if (rowMenu && !sheet && outside && moved) close.current();
      else position();
    };
    window.addEventListener("scroll", onScroll, true);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    const key = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll("[data-anchored-panel]");
      if (dialogs[dialogs.length - 1] !== el) return;
      if (variant === "archived-popover" && document.querySelector(".row-menu, .modal-backdrop")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        (escapeRef.current ?? close.current)();
        return;
      }
      const active = document.activeElement;
      const focusable = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.getClientRects().length);
      if (event.key === "Tab") {
        const first = focusable[0],
          last = focusable[focusable.length - 1];
        if (event.shiftKey ? active === first || active === el : active === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (active instanceof HTMLInputElement || !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      const options = focusable.filter((item) => item.matches("[role=menuitem], [role=menuitemradio], .picker-item, .picker-fold, .setup-options button"));
      if (!options.length) return;
      const index = options.indexOf(active);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? options.length - 1
            : event.key === "ArrowUp"
              ? index < 1
                ? options.length - 1
                : index - 1
              : (index + 1) % options.length;
      event.preventDefault();
      options[next].focus();
    };
    document.addEventListener("keydown", key, true);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", onScroll, true);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
      document.removeEventListener("keydown", key, true);
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [anchor, usage, rowMenu, variant]);
  return createPortal(
    <>
      <div ref={scrim} className="anchored-scrim" style={{ zIndex: layer }} onPointerDown={onClose} />
      <div
        ref={panel}
        data-anchored-panel=""
        className={`anchored-popover ${variant}`}
        role={rowMenu ? "menu" : "dialog"}
        aria-modal={rowMenu ? undefined : true}
        aria-label={label}
        tabIndex={-1}
        style={{ zIndex: layer + 1 }}
      >
        <Depth.Provider value={depth + 1}>{children}</Depth.Provider>
      </div>
    </>,
    anchor.current?.closest("dialog[open]") ?? document.body,
  );
}
