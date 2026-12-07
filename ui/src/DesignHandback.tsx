// Hand back (docs/VISUAL_TOOLS.md, W1 D5): the owner picks a direction in
// the design's review; the design session writes a short spec, and the
// session that asked gets the frames, the spec and his comments, as this card
// and as its next turn.
import { useEffect, useState } from "react";
import { EngineIcon } from "./EngineIcon";
import { ENGINE_NAME } from "./engines";
import { frameLabel } from "./DesignCard";
import type { DesignHandback, DesignState, SessionMeta } from "./protocol";
import type { Actions } from "./store";

/** The design session's row once a direction is picked: "done · picked B". */
export function pickedLabel(d: DesignState): string | null {
  const p = d.picked;
  if (!p) return null;
  if (p.status === "done") return `done · picked ${p.direction}`;
  if (p.status === "writing") return `writing spec for ${p.direction}`;
  return null;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Added to Codex's context · 2 frames, 1 spec, 1 comment". */
export function handbackLine(h: Pick<DesignHandback, "frames" | "comments">, engine: string): string {
  const parts = [plural(h.frames.length, "frame"), "1 spec"];
  if (h.comments) parts.push(plural(h.comments, "comment"));
  return `Added to ${engine}'s context · ${parts.join(", ")}`;
}

/** A picked frame, small: its HTML in an opaque sandbox with no scripts. */
function PickedFrame({ h, name, actions }: { h: DesignHandback; name: string; actions: Actions }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void actions.designFrame(h.session, h.round, name).then((r) => live && setHtml("html" in r ? r.html : null));
    return () => {
      live = false;
    };
  }, [h.session, h.round, name]);
  const label = frameLabel(name);
  return (
    <figure className={`design-thumb ${name.includes("iphone") ? "phone" : ""} ready`}>
      <div className="design-thumb-box">
        {html != null && <iframe title={label} sandbox="" referrerPolicy="no-referrer" srcDoc={html} tabIndex={-1} aria-hidden="true" />}
      </div>
      <figcaption className="muted small">{label}</figcaption>
    </figure>
  );
}

const SECTIONS: { key: keyof DesignHandback["spec"]; label: string }[] = [
  { key: "tokens", label: "Tokens" },
  { key: "components", label: "Components" },
  { key: "states", label: "States" },
  { key: "build", label: "What to build" },
];

export function HandbackCard({ h, meta, actions }: { h: DesignHandback; meta: SessionMeta; actions: Actions }) {
  const sections = SECTIONS.filter((s) => h.spec?.[s.key]);
  return (
    <section className="connect design-handback" aria-label={`Design handed back: ${h.title}`}>
      <div className="design-live-head">
        <EngineIcon engine="claude" size={16} />
        <strong>Design handed back</strong>
        <span className="design-picked">picked {h.direction} · R{h.round}</span>
        <span className="spacer" />
        {h.url && /^https:\/\/claude\.ai\//.test(h.url) && (
          <a className="small design-out" href={h.url} target="_blank" rel="noopener noreferrer">Open in Claude Design ↗</a>
        )}
      </div>
      {h.frames.length > 0 && (
        <div className="design-thumbs">
          {h.frames.map((name) => <PickedFrame key={name} h={h} name={name} actions={actions} />)}
        </div>
      )}
      {sections.length > 0 && (
        <dl className="design-spec">
          {sections.map((s) => (
            <div key={s.key}>
              <dt className="muted small">{s.label}</dt>
              <dd>{h.spec[s.key]}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="design-live-foot">
        <span className="muted small">{handbackLine(h, ENGINE_NAME[meta.engine] ?? "the agent")}</span>
        <span className="spacer" />
        <button type="button" className="btn-text btn-small" onClick={() => actions.go({ page: "session", id: h.session })}>Open design</button>
      </div>
    </section>
  );
}
