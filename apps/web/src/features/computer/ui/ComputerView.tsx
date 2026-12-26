import { type ReactNode, useEffect, useRef, useState } from "react";
import type { State } from "@/entities/yard";
import { screenUrl } from "@/shared/api";
import { isPaste, keysyms, MODIFIERS } from "@/shared/lib";
import { offText } from "../lib/offText";

export function ComputerView({ state, title }: { state: State; title?: ReactNode }) {
  const [control, setControl] = useState(false);
  const [phase, setPhase] = useState<"connecting" | "on" | "off">("connecting");
  const [reason, setReason] = useState("");
  const [hadControl, setHadControl] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const screen = useRef<HTMLDivElement>(null);
  const link = useRef<any>(null);
  const pasted = useRef<HTMLTextAreaElement>(null);
  const missing = state.engines.local?.computer?.missing ?? [];
  const inControl = control && phase === "on";

  useEffect(() => {
    const box = screen.current;
    if (!box) return;
    setPhase("connecting");
    let left = false;
    let took = false;
    let rfb: any = null;
    let socket: WebSocket | null = null;
    const show = (RFB: any) => {
      if (left) return;
      socket = new WebSocket(screenUrl(control));
      socket.addEventListener("close", (e) => !left && setReason(e.reason));
      rfb = new RFB(box, socket, { shared: true });
      link.current = rfb;
      rfb.viewOnly = !control;
      rfb.scaleViewport = true;
      rfb.background = "transparent";
      rfb.addEventListener("connect", () => {
        setPhase("on");
        took = control;
        if (control) rfb.focus();
      });
      rfb.addEventListener("securityfailure", (e: any) => !left && setReason(e.detail?.reason ?? ""));
      rfb.addEventListener("disconnect", () => {
        rfb = null;
        link.current = null;
        if (left) return;
        setHadControl(took);
        setPhase("off");
      });
    };
    import("@novnc/novnc")
      .then((module) => show(module.default))
      .catch((e) => {
        if (left) return;
        setReason(String(e));
        setPhase("off");
      });
    return () => {
      left = true;
      link.current = null;
      rfb?.disconnect();
      socket?.close();
    };
  }, [control, attempt]);

  const type = (words: string) => {
    for (const key of keysyms(words)) link.current?.sendKey(key, null);
    link.current?.focus();
  };
  useEffect(() => {
    const box = screen.current;
    if (!control || !box) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isPaste(e, /Mac|iPhone|iPad/.test(navigator.platform))) return;
      e.stopPropagation();
      if (e.repeat) return e.preventDefault();
      for (const [key, code] of MODIFIERS) link.current?.sendKey(key, code, false);
      pasted.current?.focus();
    };
    box.addEventListener("keydown", onKey, true);
    return () => box.removeEventListener("keydown", onKey, true);
  }, [control]);

  const toggleControl = () => {
    setReason("");
    setPhase("connecting");
    setControl(!control);
  };
  const retry = () => {
    setReason("");
    setHadControl(false);
    setControl(false);
    setAttempt((n) => n + 1);
  };
  return (
    <div className="computer-page">
      <header className={title ? "bar" : "computer-strip"}>
        {title}
        <span className="muted small computer-about">
          {inControl
            ? "You're in control. Agents can't see or use it until you give it back."
            : "Your agents' computer. Take control to sign in to a site for them."}
        </span>
        <span className="spacer" />
        {phase === "on" && (
          <button type="button" className={control ? "btn" : "btn-primary"} onClick={toggleControl}>
            {control ? "Give back" : "Take control"}
          </button>
        )}
      </header>
      {phase === "off" && (
        <div className="computer-problem">
          <p>{offText(reason, hadControl)}</p>
          {missing.length > 0 && <p className="muted small">Missing on the machine that runs Crew: {missing.join(", ")}. The Docker image has them all.</p>}
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {phase === "connecting" && <p className="muted computer-starting">Starting the computer…</p>}
      <div ref={screen} className={`computer-screen ${control ? "in-control" : ""}`} hidden={phase === "off"} />
      {inControl && (
        <form
          className="computer-type"
          onSubmit={(e) => {
            e.preventDefault();
            type(text);
            setText("");
          }}
        >
          <textarea
            ref={pasted}
            className="computer-paste"
            aria-hidden="true"
            tabIndex={-1}
            onPaste={(e) => {
              e.preventDefault();
              type(e.clipboardData.getData("text/plain"));
            }}
          />
          <input
            aria-label="Text to type on the computer"
            placeholder="Or paste text here to type it there"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="submit" className="btn" disabled={!text}>
            Type it
          </button>
        </form>
      )}
    </div>
  );
}
