import { useEffect, useMemo, useState } from "react";
import { type Actions, hostName, type State } from "@/entities/yard";
import { ComputerSetup, ComputerView, computerPlace } from "@/features/computer";
import type { Engine, GrabbedElement } from "@/shared/api";
import { MenuButton, SelectPicker } from "@/shared/ui";
import { dataUrlToFile, elementSourceLabel, formatReviewPrompt, type ReviewItem } from "../lib/reviewFormat";

type TargetKind = "session" | "mate" | "new";

export function BrowserPage({ state, actions }: { state: State; actions: Actions }) {
  const [shown, setShown] = useState<string | null>(null);
  const place = computerPlace(state, shown);
  const ready = place.kind === "ready" ? place.host : null;
  useEffect(() => {
    if (ready) setShown(ready);
  }, [ready]);

  const [urlInput, setUrlInput] = useState("");
  const [currentUrl, setCurrentUrl] = useState("");
  const [status, setStatus] = useState("");
  const [grabbing, setGrabbing] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [sending, setSending] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);

  const [draftNote, setDraftNote] = useState("");
  const [draftElement, setDraftElement] = useState<GrabbedElement | undefined>();
  const [draftShot, setDraftShot] = useState<string | undefined>();
  const [items, setItems] = useState<ReviewItem[]>([]);

  const [targetKind, setTargetKind] = useState<TargetKind>("session");
  const [targetId, setTargetId] = useState("");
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

  useEffect(() => {
    if (!ready) return;
    actions.browserOpen(ready).then((res) => {
      if (res.url) {
        setCurrentUrl(res.url);
        setUrlInput(res.url);
      }
    });
  }, [ready]);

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

  const navigate = async (action: "goto" | "back" | "forward" | "reload", nextUrl?: string) => {
    if (!ready) return;
    let target = nextUrl?.trim();
    if (action === "goto" && target && !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(target)) {
      target = `http://${target}`;
    }
    setStatus("");
    const res = await actions.browserNavigate(ready, action, target);
    if (res.error) return setStatus(res.error);
    if (res.url) {
      setCurrentUrl(res.url);
      setUrlInput(res.url);
    }
  };

  const grab = async () => {
    if (!ready || grabbing) return;
    setGrabbing(true);
    setStatus("Click an element in the browser (Esc to cancel)…");
    const res = await actions.browserGrab(ready);
    setGrabbing(false);
    if (res.error) return setStatus(res.error);
    if (res.cancelled) return setStatus("");
    setStatus("");
    setDraftElement(res);
    if (res.url) {
      setCurrentUrl(res.url);
      setUrlInput(res.url);
    }
    setPanelOpen(true);
  };

  const takeScreenshot = async () => {
    if (!ready || capturing) return;
    setCapturing(true);
    setStatus("");
    const res = await actions.browserScreenshot(ready);
    setCapturing(false);
    if (res.error) return setStatus(res.error);
    if (res.dataUrl) {
      setDraftShot(res.dataUrl);
      setPanelOpen(true);
    }
    if (res.url) {
      setCurrentUrl(res.url);
      setUrlInput(res.url);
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
        const host = ready ?? "local";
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
          host: host === "local" ? undefined : host,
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
        actions.send(targetId, prompt, uploaded.map((a) => a.id));
        actions.go({ page: "session", id: targetId });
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

  const title = (
    <>
      <MenuButton />
      <h1>Browser</h1>
      {place.kind === "ready" && place.hosts.length > 1 && (
        <SelectPicker
          label="Browser host"
          value={place.host}
          onChange={setShown}
          options={place.hosts.map((host) => ({ value: host, label: hostName(state, host) }))}
        />
      )}
    </>
  );

  if (place.kind !== "ready") {
    return (
      <div className="computer-page">
        <header className="bar">{title}</header>
        <div className="computer-setups">
          {place.kind === "looking" && <p className="muted">Looking for a browser host…</p>}
          {place.kind === "setup" && place.hosts.map((host) => <ComputerSetup key={host} host={host} state={state} actions={actions} />)}
          {place.kind === "needs-linux" && (
            <section className="computer-setup">
              <h2>{place.offline.length ? "No browser host is connected" : "The in-app browser runs on Linux"}</h2>
              <p className="muted">
                {place.offline.length
                  ? `It runs on a Linux host, and ${place.offline.map((host) => hostName(state, host)).join(", ")} can't be reached right now.`
                  : `${hostName(state, "local")} can't run it. Add a Linux server with Computer set up.`}
              </p>
              <button type="button" className="btn-primary" onClick={() => actions.go({ page: "hosts" })}>
                {place.offline.length ? "Open hosts" : "Add a server"}
              </button>
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="computer-page" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <header className="bar" style={{ gap: 8, flexWrap: "wrap" }}>
        {title}
        <button type="button" className="btn" onClick={() => navigate("back")} title="Back">
          ←
        </button>
        <button type="button" className="btn" onClick={() => navigate("forward")} title="Forward">
          →
        </button>
        <button type="button" className="btn" onClick={() => navigate("reload")} title="Reload">
          ↻
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate("goto", urlInput);
          }}
          style={{ flex: 1, minWidth: 180, display: "flex" }}
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="http://localhost:5173 or https://…"
            style={{ width: "100%" }}
          />
        </form>
        <button type="button" className={grabbing ? "btn-primary" : "btn"} onClick={grab} disabled={grabbing}>
          {grabbing ? "Click element…" : "Grab element"}
        </button>
        <button type="button" className="btn" onClick={takeScreenshot} disabled={capturing}>
          {capturing ? "Capturing…" : "Screenshot"}
        </button>
        <button type="button" className={panelOpen ? "btn-primary" : "btn"} onClick={() => setPanelOpen((v) => !v)}>
          Review{items.length ? ` (${items.length})` : ""}
        </button>
      </header>
      {status && <p className="muted small" style={{ margin: "4px 16px" }}>{status}</p>}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <ComputerView key={place.host} state={state} host={place.host} />
        </div>
        {panelOpen && (
          <aside
            style={{
              width: 340,
              borderLeft: "1px solid var(--border)",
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
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setDraftShot(undefined)}
                    style={{ position: "absolute", top: 4, right: 4 }}
                  >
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
              <button
                type="button"
                className="btn"
                onClick={addComment}
                disabled={!draftNote.trim() && !draftElement && !draftShot}
              >
                Add comment
              </button>
            </div>
            {items.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {items.map((item, idx) => (
                  <div key={item.id} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, display: "flex", flexDirection: "column", gap: 4 }}>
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
                    {item.note && <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{item.note}</p>}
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
                <SelectPicker
                  label="Mate"
                  value={targetId}
                  onChange={setTargetId}
                  options={mates.map((s) => ({ value: s.id, label: s.title || s.id }))}
                />
              )}
              {targetKind === "new" && (
                <input
                  type="text"
                  value={newCwd}
                  onChange={(e) => setNewCwd(e.target.value)}
                  placeholder="Project folder path"
                  style={{ width: "100%" }}
                />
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
    </div>
  );
}
