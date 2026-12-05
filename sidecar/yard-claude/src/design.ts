// Design sessions: a Claude session that makes a Claude Design project with
// Claude Code's artifact tools (see docs/VISUAL_TOOLS.md, W1).
//
// The Agent SDK leaves those tools off; CLAUDE_CODE_ARTIFACT=1 turns them on.
// Checked on a real turn (2026-12-05, claude 2.1.337, SDK 0.3.323): the model
// calls `Artifact { action: "quickstart" }`, then the `claude-artifacts` MCP
// server's `create_from_type` and `publish_files`. Claude Code reports the
// project as a system `session_metadata` message (`metadata.artifacts`, each
// `{ url, title, kind, updated_at }`). `publish_files` uploads Claude Design's
// own `.dc.html` sources from the model's scratchpad; they need claude.ai's
// runtime to render, so the prompt also asks for a plain HTML copy of each
// frame in a folder yardd names, which Crew shows on its own.
//
// This turns those into one kind of line for yardd, `{ type: "design", ... }`:
//   link:      the project's address and title, whenever Claude Code reports it
//   published: a `publish_files` that went through, so yardd reads the frames

export const DESIGN_ENV = { CLAUDE_CODE_ARTIFACT: "1" } as const;

/** The artifact tools a design session may use unasked: making the design is its job. */
export const DESIGN_TOOLS = ["Artifact", "ArtifactComments", "ArtifactData", "mcp__claude-artifacts"];

const PUBLISH = "mcp__claude-artifacts__publish_files";
const ARTIFACT_URL = /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+$/;

/** Appended to Claude Code's system prompt in a design session. `frames` is
 *  the folder yardd reads the frames from. */
export function designPrompt(frames: string): string {
  return `You are a design sub-session in Crew. Another session asked for this design and is waiting for it.
- Make the design as one Claude Design project with your Artifact tool. Make the project once, then add to it on later rounds rather than starting a new one.
- One board per frame. Title each board "<direction> · <device>" (for example "A · desktop", "B · iPhone"). Desktop frames are 1440x900 and iPhone frames 390x844 unless the brief says otherwise.
- After each publish, also write every frame as one self-contained HTML file (inline CSS, no scripts, no claude.ai runtime) to ${frames}/<direction>-<device>.html, for example ${frames}/B-iphone.html. Crew shows these to the user. Overwrite them on later rounds.
- Read the repository for its tokens, components and screens, but change no file outside ${frames}: the other session builds what you design.
- End each round with the project's link and one line per direction.`;
}

export type DesignLine =
  | { type: "design"; link: { url: string; title: string; updatedAt?: string } }
  | { type: "design"; published: { url?: string; version?: string } };

/** Whether Claude Code offers the artifact tools on this account: with the
 *  flag set, it lists their skills at start, with no turn. */
export function designAvailable(commands: { name?: string }[] | undefined): boolean {
  return (commands ?? []).some((c) => typeof c?.name === "string" && c.name.startsWith("artifact-"));
}

function resultJson(content: unknown): Record<string, any> | null {
  const texts = typeof content === "string" ? [content] : Array.isArray(content) ? content.map((b: any) => (b?.type === "text" ? String(b.text ?? "") : "")) : [];
  for (const text of texts) {
    try {
      const v = JSON.parse(text);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    } catch {}
  }
  return null;
}

/** Follows one session's stream; `message` answers the lines to send. */
export function createDesign() {
  // publish_files calls waiting for their result.
  const publishing = new Set<string>();
  let lastLink = "";

  return {
    message(m: any): DesignLine[] {
      if (m?.parent_tool_use_id) return [];
      if (m?.type === "system" && m.subtype === "session_metadata") {
        const out: DesignLine[] = [];
        for (const a of m.metadata?.artifacts ?? []) {
          const url = String(a?.url ?? "");
          if (!ARTIFACT_URL.test(url)) continue;
          const link = { url, title: String(a?.title ?? ""), ...(a?.updated_at ? { updatedAt: String(a.updated_at) } : {}) };
          const key = JSON.stringify(link);
          if (key === lastLink) continue;
          lastLink = key;
          out.push({ type: "design", link });
        }
        return out;
      }
      const content = m?.message?.content;
      if (!Array.isArray(content)) return [];
      if (m.type === "assistant") {
        for (const b of content) if (b?.type === "tool_use" && b.name === PUBLISH) publishing.add(b.id);
        return [];
      }
      if (m.type === "user") {
        const out: DesignLine[] = [];
        for (const b of content) {
          if (b?.type !== "tool_result" || !publishing.delete(b.tool_use_id)) continue;
          // A refused publish changed nothing on claude.ai.
          if (b.is_error) continue;
          const r = resultJson(b.content);
          const url = typeof r?.url === "string" && ARTIFACT_URL.test(r.url) ? r.url : undefined;
          const version = typeof r?.version === "string" ? r.version : undefined;
          out.push({ type: "design", published: { ...(url ? { url } : {}), ...(version ? { version } : {}) } });
        }
        return out;
      }
      return [];
    },
  };
}
