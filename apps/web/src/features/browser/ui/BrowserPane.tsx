import { useEffect, useMemo, useRef, useState } from "react";
import type { Actions, State } from "@/entities/yard";
import type { Engine, GrabbedElement } from "@/shared/api";
import { SelectPicker } from "@/shared/ui";
import { localAddress, localTarget, parseTarget, tunnelOrigin, webAddress } from "../lib/address";
import { canCapture, captureArea } from "../lib/capture";
import { hasNativeBrowser, hearNative, tellNative } from "../lib/native";
import { dataUrlToFile, elementSourceLabel, formatReviewPrompt, type ReviewItem } from "../lib/reviewFormat";
import { BrowserToolbar } from "./BrowserToolbar";
import { DrawOnShot } from "./DrawOnShot";
import { leftAt, useNativePlace } from "./useNativePlace";

type TargetKind = "session" | "mate" | "new";

export function BrowserPane({ sessionId, visible, state, actions }: { sessionId: string; visible: boolean; state: State; actions: Actions }) {
  const native = hasNativeBrowser();
  const template = state.previews?.url ?? "";
  const running = (state.previews?.ports ?? []).filter((p) => p.running);
  const own = running.filter((p) => p.sessions.includes(sessionId));
  const frame = useRef<HTMLIFrameElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<{ port: number; src: string; nonce: number } | null>(null);
  const [urlInput, setUrlInput] = useState(() => (native ? leftAt(sessionId) : ""));
  const [currentUrl, setCurrentUrl] = useState(() => (native ? leftAt(sessionId) : ""));
  const [drawing, setDrawing] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState(0);
  const pageUrl = native ? currentUrl : (opened?.src ?? "");
  useNativePlace(slot, sessionId, native ? currentUrl : "", visible && !drawing);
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
  const say = (op: "grab" | "cancel" | "back" | "forward" | "reload") => {
    if (native) tellNative(op);
    else frame.current?.contentWindow?.postMessage({ crew: "inspect", op }, origin);
  };

  const shownAs = (url: string) => {
    const port = template ? parseTarget(url, template)?.port : undefined;
    return port && url.startsWith(tunnelOrigin(template, port)) ? localAddress(url, port) : url;
  };

  const open = async (port: number, path: string) => {
    setStatus("");
    setGrabbing(false);
    const res = await actions.openPreview(port, path, true);
    if (res.error || !res.url) return setStatus(res.error ?? "It could not be opened.");
    if (native) {
      setCurrentUrl(res.url);
      tellNative("go", { url: res.url });
    } else setOpened({ port, src: res.url, nonce: Date.now() });
    setUrlInput(`localhost:${port}${path}`);
  };

  const visit = (url: string) => {
    setStatus("");
    setCurrentUrl(url);
    setUrlInput(url);
    tellNative("go", { url });
  };

  const only = own.length ? own[0].port : null;
  useEffect(() => {
    if (!native && !opened && only) open(only, "/");
  }, [only]);

  const picked = (element: GrabbedElement) => {
    setDraftElement(element);
    setPanelOpen(true);
  };

  useEffect(() => {
    if (!native || !visible) return;
    return hearNative((news) => {
      if (news.type === "at") {
        setCurrentUrl(news.url);
        setUrlInput(shownAs(news.url));
        return;
      }
      setCapturing(false);
      setGrabbing(false);
      setStatus("");
      if (news.type === "grabbed") picked(news.element);
      else if (news.type === "shot") setDrawing(news.dataUrl);
      else if (news.type === "imported") setStatus(`Imported ${news.count} cookies.`);
      else if (news.type === "error") setStatus(news.message);
    });
  }, [visible, template]);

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
      if (e.data.op === "grabbed") picked(e.data.element as GrabbedElement);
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
    if (!urlInput.trim()) return;
    if (native) {
      const url = webAddress(urlInput);
      const local = localTarget(url);
      const remote = !["localhost", "127.0.0.1"].includes(location.hostname);
      if (local && remote && template) open(local.port, local.path);
      else visit(url);
      return;
    }
    const target = parseTarget(urlInput, template);
    if (!target) return setStatus("The web version opens dev servers, such as localhost:5173. Other sites open in the desktop app.");
    open(target.port, target.path);
  };

  const grab = () => {
    say(grabbing ? "cancel" : "grab");
    setStatus(grabbing ? "" : "Click an element in the page (Esc to cancel)…");
    setGrabbing(!grabbing);
    frame.current?.focus();
  };

  const draw = async () => {
    if (capturing) return;
    setCapturing(true);
    setStatus("");
    if (native) return tellNative("capture");
    try {
      if (frame.current) setDrawing(await captureArea(frame.current));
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
    <section aria-label="Browser" className="pane-body browser-pane" hidden={!visible}>
      <BrowserToolbar
        native={native}
        open={!!pageUrl}
        address={urlInput}
        onAddress={setUrlInput}
        onGo={go}
        onBack={() => say("back")}
        onForward={() => say("forward")}
        onReload={() => say("reload")}
        grabbing={grabbing}
        onGrab={grab}
        comments={items.length}
        commenting={panelOpen}
        onComments={() => setPanelOpen((v) => !v)}
        onDraw={native || canCapture() ? draw : undefined}
        onDevtools={() => tellNative("devtools")}
        onExternal={() => (native ? tellNative("external") : window.open(opened?.src, "_blank", "noopener"))}
        onImport={() => tellNative("import")}
        zoom={zoom}
        onZoom={(next) => {
          const factor = Math.min(3, Math.max(0.5, Math.round(next * 10) / 10));
          setZoom(factor);
          tellNative("zoom", { factor });
        }}
        viewport={viewport}
        onViewport={setViewport}
        onClear={() => tellNative("clear")}
      />
      {status && (
        <p className="muted small" style={{ margin: "4px 16px" }}>
          {status}
        </p>
      )}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, minHeight: 240, display: "flex", flexDirection: "column" }}>
          {drawing ? (
            <DrawOnShot
              shot={drawing}
              onCancel={() => setDrawing(null)}
              onDone={(drawn) => {
                setDraftShot(drawn);
                setDrawing(null);
                setPanelOpen(true);
              }}
            />
          ) : native && currentUrl ? (
            <div ref={slot} className="browser-page" style={{ width: viewport || "100%" }} />
          ) : opened ? (
            <iframe
              key={opened.nonce}
              ref={frame}
              src={opened.src}
              title={`Port ${opened.port}`}
              referrerPolicy="origin"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
              className="browser-page"
              style={{ width: viewport || "100%" }}
            />
          ) : (
            <div className="workspace-empty">
              <p>{native ? "Search or type an address above." : "Type the port of a dev server to open it here."}</p>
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
