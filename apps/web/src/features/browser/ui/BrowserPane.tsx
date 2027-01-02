import { useEffect, useMemo, useRef, useState } from "react";
import type { Actions, State } from "@/entities/yard";
import type { Engine, GrabbedElement } from "@/shared/api";
import { Icon, REFRESH, SelectPicker } from "@/shared/ui";
import { localAddress, parseTarget, tunnelOrigin } from "../lib/address";
import { canCapture, captureArea } from "../lib/capture";
import { dataUrlToFile, elementSourceLabel, formatReviewPrompt, type ReviewItem } from "../lib/reviewFormat";

type TargetKind = "session" | "mate" | "new";

export function BrowserPane({ sessionId, visible, state, actions }: { sessionId: string; visible: boolean; state: State; actions: Actions }) {
  const template = state.previews?.url ?? "";
  const running = (state.previews?.ports ?? []).filter((p) => p.running);
  const own = running.filter((p) => p.sessions.includes(sessionId));
  const frame = useRef<HTMLIFrameElement>(null);
  const [opened, setOpened] = useState<{ port: number; src: string; nonce: number } | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [currentUrl, setCurrentUrl] = useState("");
  const [status, setStatus] = useState("");
  const [grabbing, setGrabbing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [sending, setSending] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  const [draftNote, setDraftNote] = useState("");
  const [draftElement, setDraftElement] = useState<GrabbedElement | undefined>();
  const [draftShot, setDraftShot] = useState<string | undefined>();
  const [items, setItems] = useState<ReviewItem[]>([]);

  const [targetKind, setTargetKind] = useState<TargetKind>("session");
  const [targetId, setTargetId] = useState(sessionId);
  const [newCwd, setNewCwd] = useState("");

  const liveSessions = useMemo(
    () =>
      Object.values(state.sessions)
        .filter((s) => !s.archived && !s.agent && !s.automation)
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    [state.sessions],
  );
  const mates = useMemo(
    () =>
      Object.values(state.sessions)
        .filter((s) => !s.archived && s.agent)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [state.sessions],
  );

  const origin = opened ? tunnelOrigin(template, opened.port) : "";
  const say = (op: "grab" | "cancel" | "back" | "forward" | "reload") => frame.current?.contentWindow?.postMessage({ crew: "inspect", op }, origin);

  const open = async (port: number, path: string) => {
    setStatus("");
    setGrabbing(false);
    const res = await actions.openPreview(port, path, true);
    if (res.error || !res.url) return setStatus(res.error ?? "It could not be opened.");
    setOpened({ port, src: res.url, nonce: Date.now() });
    setUrlInput(`localhost:${port}${path}`);
  };

  const only = own.length ? own[0].port : null;
  useEffect(() => {
    if (!opened && only) open(only, "/");
  }, [only]);

  useEffect(() => {
    if (!opened) return;
    const hear = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || e.data?.crew !== "inspect") return;
      if (e.data.op === "at") {
        setCurrentUrl(String(e.data.url));
        setUrlInput(localAddress(String(e.data.url), opened.port));
        return;
      }
      setGrabbing(false);
      setStatus("");
      if (e.data.op === "grabbed") {
        setDraftElement(e.data.element as GrabbedElement);
        setPanelOpen(true);
      }
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [opened, origin]);

  useEffect(() => {
    if (targetKind === "session" && !liveSessions.some((s) => s.id === targetId)) {
      setTargetId(liveSessions[0]?.id ?? "");
    }
    if (targetKind === "mate" && !mates.some((s) => s.id === targetId)) {
      setTargetId(mates[0]?.id ?? "");
    }
    if (!newCwd && liveSessions[0]?.cwd) {
      setNewCwd(liveSessions[0].cwd);
    }
  }, [targetKind, liveSessions, mates, targetId, newCwd]);

  const go = () => {
    const target = parseTarget(urlInput, template);
    if (!target) return setStatus("Type a port or a localhost address, such as 5173 or localhost:5173/page.");
    open(target.port, target.path);
  };

  const grab = () => {
    say(grabbing ? "cancel" : "grab");
    setStatus(grabbing ? "" : "Click an element in the page (Esc to cancel)…");
    setGrabbing(!grabbing);
    frame.current?.focus();
  };

  const takeScreenshot = async () => {
    if (!frame.current || capturing) return;
    setCapturing(true);
    setStatus("");
    try {
      setDraftShot(await captureArea(frame.current));
      setPanelOpen(true);
    } catch {
      setStatus("The screenshot was not allowed.");
    } finally {
      setCapturing(false);
    }
  };

  const addComment = () => {
    if (!draftNote.trim() && !draftElement && !draftShot) return;
    setItems((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        note: draftNote.trim(),
        url: currentUrl || undefined,
        element: draftElement,
        screenshot: draftShot,
      },
    ]);
    setDraftNote("");
    setDraftElement(undefined);
    setDraftShot(undefined);
  };

  const sendReview = async () => {
    const all =
      draftNote.trim() || draftElement || draftShot
        ? [...items, { id: "draft", note: draftNote.trim(), url: currentUrl || undefined, element: draftElement, screenshot: draftShot }]
        : items;
    if (!all.length || sending) return;
    setSending(true);
    setStatus("");
    try {
      const prompt = formatReviewPrompt(all, currentUrl || undefined);
      const shots = all.map((it, idx) => (it.screenshot ? { idx, shot: it.screenshot } : null)).filter(Boolean) as { idx: number; shot: string }[];
      if (targetKind === "new") {
        const host = "local";
        const uploaded = await Promise.all(shots.map(({ idx, shot }) => actions.upload(dataUrlToFile(shot, `browser-${idx + 1}.jpg`), { host })));
        const engine = (state.defaults.engine ?? "claude") as Engine;
        const model = state.defaults.model ?? "";
        const effort = state.defaults.effort ?? "medium";
        const cwd = newCwd.trim() || state.hosts[host]?.home || "/";
        actions.create({
          engine,
          model,
          effort,
          cwd,
          text: prompt,
          worktree: false,
          attachments: uploaded.map((a) => a.id),
        });
      } else {
        if (!targetId) {
          setStatus(`Pick a ${targetKind === "mate" ? "mate" : "session"} first.`);
          setSending(false);
          return;
        }
        const uploaded = await Promise.all(
          shots.map(({ idx, shot }) => actions.upload(dataUrlToFile(shot, `browser-${idx + 1}.jpg`), { sessionId: targetId })),
        );
        actions.send(
          targetId,
          prompt,
          uploaded.map((a) => a.id),
        );
        if (targetId !== sessionId) actions.go({ page: "session", id: targetId });
      }
      setItems([]);
      setDraftNote("");
      setDraftElement(undefined);
      setDraftShot(undefined);
    } catch (e) {
      setStatus(String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Browser"
      className="pane-body"
      hidden={!visible}
      style={visible ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: 0, overflow: "hidden" } : undefined}
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 8 }}>
        <button type="button" className="btn" onClick={() => say("back")} title="Back">
          ←
        </button>
        <button type="button" className="btn" onClick={() => say("forward")} title="Forward">
          →
        </button>
        <button type="button" className="btn" onClick={() => say("reload")} title="Reload">
          <Icon d={REFRESH} size={14} />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
          style={{ flex: 1, minWidth: 180, display: "flex" }}
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="localhost:5173"
            aria-label="Address"
            style={{ width: "100%" }}
          />
        </form>
        <button type="button" className={grabbing ? "btn-primary" : "btn"} onClick={grab} disabled={!opened}>
          {grabbing ? "Cancel grab" : "Grab element"}
        </button>
        {canCapture() && (
          <button type="button" className="btn" onClick={takeScreenshot} disabled={!opened || capturing}>
            {capturing ? "Capturing…" : "Screenshot"}
          </button>
        )}
        <button type="button" className={panelOpen ? "btn-primary" : "btn"} onClick={() => setPanelOpen((v) => !v)}>
          Review{items.length ? ` (${items.length})` : ""}
        </button>
      </div>
      {status && (
        <p className="muted small" style={{ margin: "4px 16px" }}>
          {status}
        </p>
      )}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, minHeight: 240, display: "flex", flexDirection: "column" }}>
          {opened ? (
            <iframe
              key={opened.nonce}
              ref={frame}
              src={opened.src}
              title={`Port ${opened.port}`}
              referrerPolicy="origin"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
              style={{ flex: 1, border: 0, background: "#fff" }}
            />
          ) : (
            <div className="workspace-empty">
              <p>Type the port of a dev server to open it here.</p>
              {running.map((p) => (
                <button type="button" className="btn" key={p.port} onClick={() => open(p.port, "/")}>
                  localhost:{p.port}
                </button>
              ))}
            </div>
          )}
        </div>
        {panelOpen && (
          <aside
            style={{
              maxHeight: "55%",
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              padding: 12,
              gap: 10,
              overflowY: "auto",
            }}
          >
            <strong>Review comments</strong>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, border: "1px solid var(--border)", borderRadius: 8 }}>
              {draftElement && (
                <div className="small" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                  <code style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {elementSourceLabel(draftElement) ?? draftElement.selector ?? draftElement.tag}
                  </code>
                  <button type="button" className="btn" onClick={() => setDraftElement(undefined)}>
                    ×
                  </button>
                </div>
              )}
              {draftShot && (
                <div style={{ position: "relative" }}>
                  <img src={draftShot} alt="Browser screenshot" style={{ width: "100%", borderRadius: 6, display: "block" }} />
                  <button type="button" className="btn" onClick={() => setDraftShot(undefined)} style={{ position: "absolute", top: 4, right: 4 }}>
                    ×
                  </button>
                </div>
              )}
              <textarea
                rows={3}
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Add a review comment…"
                style={{ width: "100%", resize: "vertical" }}
              />
              <button type="button" className="btn" onClick={addComment} disabled={!draftNote.trim() && !draftElement && !draftShot}>
                Add comment
              </button>
            </div>
            {items.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, display: "flex", flexDirection: "column", gap: 4 }}
                  >
                    <div className="small" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>#{idx + 1}</strong>
                      <button type="button" className="btn" onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}>
                        Remove
                      </button>
                    </div>
                    {item.element && (
                      <code className="small" style={{ wordBreak: "break-all" }}>
                        {elementSourceLabel(item.element) ?? item.element.selector}
                      </code>
                    )}
                    {item.screenshot && <img src={item.screenshot} alt={`Comment ${idx + 1}`} style={{ width: "100%", borderRadius: 4 }} />}
                    {item.note && (
                      <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                        {item.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
              <SelectPicker
                label="Send to"
                value={targetKind}
                onChange={(v) => setTargetKind(v as TargetKind)}
                options={[
                  { value: "session", label: "Live session" },
                  { value: "mate", label: "Mate" },
                  { value: "new", label: "New session" },
                ]}
              />
              {targetKind === "session" && (
                <SelectPicker
                  label="Session"
                  value={targetId}
                  onChange={setTargetId}
                  options={liveSessions.map((s) => ({ value: s.id, label: s.title || s.id }))}
                />
              )}
              {targetKind === "mate" && (
                <SelectPicker label="Mate" value={targetId} onChange={setTargetId} options={mates.map((s) => ({ value: s.id, label: s.title || s.id }))} />
              )}
              {targetKind === "new" && (
                <input type="text" value={newCwd} onChange={(e) => setNewCwd(e.target.value)} placeholder="Project folder path" style={{ width: "100%" }} />
              )}
              <button
                type="button"
                className="btn-primary"
                onClick={sendReview}
                disabled={sending || (!items.length && !draftNote.trim() && !draftElement && !draftShot)}
              >
                {sending ? "Sending…" : "Send review"}
              </button>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
