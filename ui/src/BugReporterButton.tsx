// A floating button that turns "this is wrong" into a report for the Fixer
// agent: a screenshot of the page as it is, more images by drag and drop, and
// a line of words. Dragging moves it; it can be hidden here or in Settings.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { AnchoredPopover } from "./AnchoredPopover";
import { tooLarge, tooMany } from "./attach";
import { BUG_REPORTER_SIZE, clampReporter, fixerAgent, reportMessage, useBugReporterSetting } from "./bugReporter";
import { routeHash, type Actions, type State } from "./store";

const BUG = "M8 2l1.88 1.88M14.12 3.88 16 2M9 7.13v-1a3 3 0 1 1 6 0v1M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6ZM12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M3 21c0-2.1 1.7-3.9 3.8-4M20.97 5c0 2.1-1.6 3.8-3.5 4M22 13h-4M17.2 17c2.1.1 3.8 1.9 3.8 4";
const CLOSE = "M18 6 6 18M6 6l12 12";

/** One image waiting to go: its bytes and the URL the preview shows. */
interface Shot {
  file: File;
  url: string;
  /** The screen as it was when the button was pressed. */
  screen?: boolean;
}

const isImage = (file: File) => file.type.startsWith("image/");

/** The page as the owner sees it, painted into a PNG. html2canvas re-renders
 *  the DOM, scroll offsets included, into an iframe: canvas contents, fonts
 *  and CSS come out as the browser drew them. */
async function captureScreen(): Promise<File> {
  const { default: html2canvas } = await import("html2canvas-pro");
  const body = document.body;
  const computed = getComputedStyle(body);
  const root = getComputedStyle(document.documentElement);
  // What a transparent background looks like as a computed colour: rgb(a)
  // with a zero alpha. No token spells that.
  const transparent = (color: string) => {
    if (!color || color === "transparent") return true;
    const parts = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(",");
    return !!parts && parts.length === 4 && Number(parts[3]) === 0;
  };
  // The page's own background token, for when neither body nor root paints one.
  const token = root.getPropertyValue("--bg").trim();
  const canvas = await html2canvas(body, {
    width: window.innerWidth,
    height: window.innerHeight,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    scale: Math.min(2, window.devicePixelRatio || 1),
    backgroundColor: transparent(computed.backgroundColor) ? (transparent(root.backgroundColor) ? (token || null) : root.backgroundColor) : computed.backgroundColor,
    useCORS: true,
    logging: false,
    // The reporter itself is never part of the screen it reports.
    ignoreElements: (el) => el.closest("[data-bug-reporter]") !== null,
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The screenshot came back empty.");
  return new File([blob], `bug-report-${Date.now()}.png`, { type: "image/png" });
}

export function BugReporter({ state, actions }: { state: State; actions: Actions }) {
  const { place, update } = useBugReporterSetting();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [shots, setShots] = useState<Shot[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [sending, setSending] = useState(false);
  const [drop, setDrop] = useState(false);
  const [live, setLive] = useState<{ x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const fab = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drag = useRef<{ pointer: number; left: number; top: number; x: number; y: number; moved: boolean; at: { x: number; y: number } | null } | null>(null);
  const fixer = fixerAgent(state.agents);
  const where = routeHash(state.route);

  // Release the previews when they leave, and when the reporter does.
  const shotsRef = useRef<Shot[]>([]);
  shotsRef.current = shots;
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  const addFiles = (files: File[]) => {
    const images = files.filter(isImage);
    if (!images.length) {
      setError("Only images can be added.");
      return;
    }
    setShots((current) => {
      const room = tooMany(current.length + images.length);
      if (room) {
        setError(room);
        return current;
      }
      const good: Shot[] = [];
      for (const file of images) {
        const big = tooLarge(file.size);
        if (big) {
          setError(big);
          continue;
        }
        good.push({ file, url: URL.createObjectURL(file) });
      }
      return [...current, ...good];
    });
    setError(null);
  };

  const remove = (url: string) => {
    setShots((current) => current.filter((s) => s.url !== url));
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setShots((current) => {
      current.forEach((s) => URL.revokeObjectURL(s.url));
      return [];
    });
    setText("");
    setError(null);
  };

  const press = async () => {
    if (capturing) return;
    setMenu(false);
    setCapturing(true);
    setError(null);
    let shot: Shot | null = null;
    try {
      const file = await captureScreen();
      shot = { file, url: URL.createObjectURL(file), screen: true };
    } catch {
      // The report is still useful with a dragged image and words.
    }
    setCapturing(false);
    setOpen(true);
    setShots((current) => {
      if (!shot) return current;
      // Another capture while one was in flight keeps both, newest first.
      return [shot, ...current];
    });
  };

  const send = async () => {
    if (sending) return;
    const files = shots.map((s) => s.file);
    const over = tooMany(files.length);
    if (over) return setError(over);
    for (const file of files) {
      const big = tooLarge(file.size);
      if (big) return setError(big);
    }
    if (!text.trim() && !files.length) return setError("Say what went wrong, or add an image.");
    if (!fixer) return setError("The Fixer agent isn't on this server yet. Create an agent called Fixer to receive reports.");
    setSending(true);
    setError(null);
    try {
      const ids: string[] = [];
      for (const file of files) {
        const attachment = await actions.upload(file, { host: fixer.host ?? "local" });
        ids.push(attachment.id);
      }
      const reply = await actions.askAgent(fixer.id, reportMessage(text, where, new Date()), ids);
      if (reply.error) throw new Error(reply.error);
      setOpen(false);
      reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  // The button, moved by dragging. A press that does not move opens it.
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { pointer: e.pointerId, left: rect.left, top: rect.top, x: e.clientX, y: e.clientY, moved: false, at: null };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const next = clampReporter(d.left + dx, d.top + dy);
    d.at = next;
    setLive(next);
  };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.pointer !== e.pointerId) return;
    if (d.moved) {
      const at = d.at ?? live;
      if (at) update({ x: at.x, y: at.y });
      setLive(null);
      return;
    }
    void press();
  };

  // Keep a dragged button on screen when the window changes.
  useEffect(() => {
    if (place.x === null || place.y === null) return;
    const keep = () => {
      const next = clampReporter(place.x!, place.y!);
      if (next.x !== place.x || next.y !== place.y) update(next);
    };
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, [place.x, place.y, update]);

  // A menu closes on a press anywhere else, or on Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  const position = live ?? (place.x !== null && place.y !== null ? { x: place.x, y: place.y } : null);
  const style = position ? ({ left: `${position.x}px`, top: `${position.y}px` } as const) : undefined;
  const fromScreen = useMemo(() => shots.filter((s) => s.screen).length, [shots]);

  if (!place.on) return null;
  return createPortal(
    <div className="bug-reporter" data-bug-reporter ref={root} style={style}>
      <button
        ref={fab}
        type="button"
        className={`btn-icon bug-fab ${capturing ? "capturing" : ""}`}
        aria-label="Report a bug"
        title="Report a bug · drag to move · right-click to hide"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null;
          setLive(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void press();
          }
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={BUG} />
        </svg>
      </button>
      {menu && (
        <div className="bug-menu" role="menu" aria-label="Bug reporter">
          <button type="button" className="btn-text" role="menuitem" onClick={() => { setMenu(false); update({ on: false }); }}>
            Hide bug reporter
          </button>
          <button type="button" className="btn-text" role="menuitem" disabled={place.x === null} onClick={() => { setMenu(false); update({ x: null, y: null }); }}>
            Reset position
          </button>
        </div>
      )}
      {open && (
        <AnchoredPopover anchor={fab} label="Bug report" variant="bug-report" onClose={() => setOpen(false)}>
          <div className="bug-report" data-bug-reporter>
            <div className="bug-report-head">
              <strong>Report a bug</strong>
              <button type="button" className="btn-icon" aria-label="Close bug report" onClick={() => setOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={CLOSE} /></svg>
              </button>
            </div>
            {shots.length > 0 && (
              <div className="bug-shots">
                {shots.map((shot) => (
                  <figure key={shot.url} className="bug-shot">
                    <img src={shot.url} alt={shot.screen ? "Screenshot of this page" : shot.file.name} />
                    <button type="button" className="btn-icon" aria-label={shot.screen ? "Remove screenshot" : `Remove ${shot.file.name}`} onClick={() => remove(shot.url)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={CLOSE} /></svg>
                    </button>
                  </figure>
                ))}
              </div>
            )}
            <div
              className={`bug-drop ${drop ? "over" : ""}`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  setDrop(true);
                }
              }}
              onDragLeave={() => setDrop(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrop(false);
                addFiles([...e.dataTransfer.files]);
              }}
            >
              <span className="muted small">{fromScreen ? "Drop more images here" : "Drop an image here"}</span>
              <button type="button" className="btn" onClick={() => picker.current?.click()}>Add images</button>
              <input
                ref={picker}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  addFiles([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
            </div>
            <textarea
              className="bug-text"
              aria-label="What went wrong?"
              placeholder="What went wrong?"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
              }}
            />
            {error && <div className="bug-error" role="alert">{error}</div>}
            <div className="bug-report-foot">
              <span className="muted small">
                {fixer ? <>Sent to <strong>@{fixer.handle ?? fixer.name}</strong></> : "No Fixer agent here yet"}
              </span>
              <button type="button" className="btn-primary" disabled={sending || capturing || !fixer} onClick={() => void send()}>
                {sending ? "Sending…" : "Send report"}
              </button>
            </div>
          </div>
        </AnchoredPopover>
      )}
    </div>,
    document.body,
  );
}
