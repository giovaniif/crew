// Slack's message markup (mrkdwn) read into a small tree the page renders as
// React elements, never HTML: the text is other people's, untrusted. Bold
// (*x*), italics (_x_), strikes (~x~), inline code, code blocks, quotes (> at
// a line's start), links (<url|label>, only http, https and mailto), mentions
// of people, channels and groups, @here, and emoji shortcodes (a common few
// drawn, the rest kept as :name:).

export type SlackNode =
  | { t: "text"; text: string }
  | { t: "bold" | "italic" | "strike"; children: SlackNode[] }
  | { t: "code"; text: string }
  | { t: "pre"; text: string }
  | { t: "quote"; children: SlackNode[] }
  | { t: "link"; href: string; children: SlackNode[] }
  /** `user`: id, a name to show when the map has none; `channel`, `group`, `special`: label only.
   *  `flat`: read out of the words a watched message carries (`@U0123`), not Slack's
   *  own markup: a word that is no member's (`@WIP`) stays the word it was. */
  | { t: "mention"; kind: "user" | "channel" | "group" | "special"; id: string; label: string; flat?: boolean }
  | { t: "emoji"; name: string; char: string | null };

const EMOJI: Record<string, string> = {
  "+1": "👍", thumbsup: "👍", "-1": "👎", thumbsdown: "👎", tada: "🎉", heart: "❤️", smile: "😄", smiley: "😃", grinning: "😀",
  joy: "😂", laughing: "😆", wink: "😉", blush: "😊", slightly_smiling_face: "🙂", upside_down_face: "🙃", thinking_face: "🤔",
  eyes: "👀", white_check_mark: "✅", heavy_check_mark: "✔️", x: "❌", warning: "⚠️", pray: "🙏", fire: "🔥", rocket: "🚀",
  raised_hands: "🙌", clap: "👏", ok_hand: "👌", wave: "👋", "100": "💯", sob: "😭", cry: "😢", sweat_smile: "😅",
  muscle: "💪", star: "⭐", sparkles: "✨", bulb: "💡", memo: "📝", point_up: "☝️", point_right: "👉", sunglasses: "😎",
  partying_face: "🥳", heart_eyes: "😍", see_no_evil: "🙈", facepalm: "🤦", shrug: "🤷", coffee: "☕", bug: "🐛", zap: "⚡",
};

/** An emoji shortcode's character, skin tone aside; null when not one of ours. */
export function emojiChar(name: string): string | null {
  return EMOJI[name.replace(/::skin-tone-\d$/, "")] ?? null;
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Slack markup as nodes. */
export function parseSlack(text: string): SlackNode[] {
  const out: SlackNode[] = [];
  // Code blocks first: nothing inside them is markup.
  const parts = text.split("```");
  parts.forEach((part, i) => {
    if (i % 2 === 1 && i < parts.length - 1) {
      out.push({ t: "pre", text: decode(part.replace(/^\n/, "")) });
    } else {
      const piece = i % 2 === 1 ? "```" + part : part;
      out.push(...blocks(piece));
    }
  });
  return merge(out);
}

/** Lines starting with `>` (or `&gt;`) become quotes. */
function blocks(text: string): SlackNode[] {
  const out: SlackNode[] = [];
  const lines = text.split("\n");
  let quote: string[] = [];
  let plain: string[] = [];
  const flushPlain = () => {
    if (plain.length) out.push(...inline(plain.join("\n")));
    plain = [];
  };
  const flushQuote = () => {
    if (quote.length) out.push({ t: "quote", children: inline(quote.join("\n")) });
    quote = [];
  };
  lines.forEach((line, i) => {
    const m = /^(?:&gt;|>) ?(.*)$/.exec(line);
    if (m) {
      flushPlain();
      quote.push(m[1]);
    } else {
      flushQuote();
      plain.push(i < lines.length - 1 ? line : line);
    }
  });
  flushPlain();
  flushQuote();
  return out;
}

const MARKS: Record<string, "bold" | "italic" | "strike"> = { "*": "bold", _: "italic", "~": "strike" };
const BOUNDARY = /[\s.,;:!?()[\]{}'"/\-]/;

function inline(s: string): SlackNode[] {
  const out: SlackNode[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", text: decode(text) });
    text = "";
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "<") {
      const end = s.indexOf(">", i + 1);
      if (end > i + 1 && !s.slice(i + 1, end).includes("\n")) {
        flush();
        out.push(angle(s.slice(i + 1, end)));
        i = end + 1;
        continue;
      }
    }
    if (c === "`") {
      const end = s.indexOf("`", i + 1);
      if (end > i + 1 && !s.slice(i + 1, end).includes("\n")) {
        flush();
        out.push({ t: "code", text: decode(s.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    const mark = MARKS[c];
    if (mark && (i === 0 || BOUNDARY.test(s[i - 1])) && s[i + 1] && !/\s/.test(s[i + 1])) {
      let end = s.indexOf(c, i + 1);
      while (end > 0 && (/\s/.test(s[end - 1]) || (end + 1 < s.length && !BOUNDARY.test(s[end + 1])))) end = s.indexOf(c, end + 1);
      if (end > i + 1 && !s.slice(i + 1, end).includes("\n")) {
        flush();
        out.push({ t: mark, children: inline(s.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (c === ":") {
      const m = /^:([a-z0-9_+'-]+(?:::skin-tone-\d)?):/.exec(s.slice(i));
      if (m) {
        flush();
        out.push({ t: "emoji", name: m[1], char: emojiChar(m[1]) });
        i += m[0].length;
        continue;
      }
    }
    text += c;
    i++;
  }
  flush();
  return out;
}

/** What is between `<` and `>`: a mention, a special, or a link. */
function angle(inner: string): SlackNode {
  const bar = inner.indexOf("|");
  const target = bar < 0 ? inner : inner.slice(0, bar);
  const label = bar < 0 ? "" : decode(inner.slice(bar + 1));
  if (target.startsWith("@")) return { t: "mention", kind: "user", id: target.slice(1), label };
  if (target.startsWith("#")) return { t: "mention", kind: "channel", id: target.slice(1), label: `#${label || target.slice(1)}` };
  if (target.startsWith("!subteam^")) return { t: "mention", kind: "group", id: target.slice(9), label: label || "@group" };
  if (target.startsWith("!date^")) return { t: "text", text: label || "a date" };
  if (target.startsWith("!")) return { t: "mention", kind: "special", id: target.slice(1), label: `@${target.slice(1)}` };
  const href = decode(target);
  if (/^(https?:\/\/|mailto:)/i.test(href)) return { t: "link", href, children: [{ t: "text", text: label || href.replace(/^mailto:/i, "") }] };
  return { t: "text", text: label || href };
}

/** Neighbouring text nodes as one. */
function merge(nodes: SlackNode[]): SlackNode[] {
  const out: SlackNode[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (n.t === "text" && last?.t === "text") last.text += n.text;
    else out.push(n);
  }
  return out;
}

/** One message in a watched channel's notice, as yardd framed it for the
 *  agent (`slack.rs` `watched_text`): the tags are its, the words are
 *  Slack's. */
export interface WatchedMessage {
  /** Who wrote it: a person's name, or an integration's. */
  from: string;
  /** When, on his clock (`2026-12-01 15:34`), empty when unidentified. */
  at: string;
  /** The Slack message's ts: the thread's key, and a stable React key. */
  ts: string;
  /** A link Slack gave it (an alert's, say), when it has one. */
  link: string;
  /** The same words came again this many times inside the window. */
  repeated: number;
  /** Slack's markup. */
  text: string;
}

/** A watched channel's notice read back into its messages, and the line
 *  counting the ones too many to list; null when the text is not one (an
 *  owner's message, or a form this build does not know). */
export function watchedNotice(text: string): { messages: WatchedMessage[]; more: string | null } | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const messages: WatchedMessage[] = [];
  let more: string | null = null;
  let i = 0;
  while (i < lines.length) {
    const open = /^<watched ((?:[a-z_]+="[^"]*")(?: [a-z_]+="[^"]*")*)>$/.exec(lines[i]);
    if (!open) {
      // Only the counting line, and blank space, may sit outside the tags: a
      // message of his own that happens to start with a word we know is not
      // one of these.
      if (/^\(\d+ more messages in .* were not listed\.\)$/.test(lines[i])) more = lines[i];
      else if (lines[i].trim()) return null;
      i++;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const m of open[1].matchAll(/([a-z_]+)="([^"]*)"/g)) attrs[m[1]] = m[2];
    const body: string[] = [];
    let closed = false;
    for (i++; i < lines.length; i++) {
      if (lines[i] === "</watched>") {
        closed = true;
        i++;
        break;
      }
      body.push(lines[i]);
    }
    if (!closed) return null;
    messages.push({
      from: attrs.from ?? "",
      at: attrs.at ?? "",
      ts: attrs.thread_ts ?? "",
      link: attrs.link ?? "",
      repeated: Number(attrs.repeated) || 0,
      text: decode(body.join("\n")),
    });
  }
  return messages.length ? { messages, more } : null;
}

/** A mention of a person by id, with the name we know for them: Slack shows
 *  `@Ana`, never `@U0123ABCD`, which is what the id reads as to anyone. */
export function mentionName(id: string, label: string, names: Record<string, string> = {}): string {
  return names[id] || label || "someone";
}

/** A text split around the people it mentions: what he reads as it is, then
 *  each `<@U0123>` (`label`: Slack's own name for them, when it gave one). */
export type MentionPart = { text: string } | { id: string; label: string };

export function mentionParts(text: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let at = 0;
  for (const m of text.matchAll(/<@([A-Z0-9]{2,})(?:\|([^>]*))?>/g)) {
    if (m.index! > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ id: m[1], label: m[2] ?? "" });
    at = m.index! + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** Slack's member id, as it survives yardd's flattening of a watched
 *  message: `@U0123ABCD`. A word that starts with U or W and goes on in
 *  capitals (`@WIP`, `@UTC`) is a candidate too: the page names one only
 *  when Slack does. */
const FLAT_MEMBER = /(^|[\s(\[{])@([UW][A-Z0-9]{2,})(?![A-Za-z0-9_-])/g;

/** A watched message's words with the people yardd flattened back as
 *  mentions (`flat`, so an unknown one stays the word it was). Code, links and
 *  quotes' words are as they are: a member's id inside them is text. */
export function unflattenMentions(nodes: SlackNode[]): SlackNode[] {
  return nodes.flatMap((n) => {
    if (n.t !== "text") return "children" in n ? [{ ...n, children: unflattenMentions(n.children) }] : [n];
    const out: SlackNode[] = [];
    let at = 0;
    for (const m of n.text.matchAll(FLAT_MEMBER)) {
      const start = m.index! + m[1].length;
      if (start > at) out.push({ t: "text", text: n.text.slice(at, start) });
      out.push({ t: "mention", kind: "user", id: m[2], label: "", flat: true });
      at = m.index! + m[0].length;
    }
    if (!out.length) return [n];
    if (at < n.text.length) out.push({ t: "text", text: n.text.slice(at) });
    return out;
  });
}

/** The members a text mentions, each once: the ids the thread asks yardd for
 *  names of (`slack.people`). `flat`: the text is a watched message's words,
 *  where yardd flattened Slack's own markup (`from_slack`). */
export function mentionedIds(text: string, flat = false): string[] {
  const ids: string[] = [];
  for (const part of mentionParts(text)) if ("id" in part && !ids.includes(part.id)) ids.push(part.id);
  if (flat) for (const m of text.matchAll(FLAT_MEMBER)) if (!ids.includes(m[2])) ids.push(m[2]);
  return ids;
}

/** The text a message reads as in one line (previews, titles). */
export function plainSlack(text: string, names: Record<string, string> = {}): string {
  const walk = (nodes: SlackNode[]): string =>
    nodes
      .map((n) => {
        switch (n.t) {
          case "text":
          case "code":
          case "pre":
            return n.text;
          case "emoji":
            return n.char ?? `:${n.name}:`;
          case "mention":
            return n.kind === "user" ? `@${mentionName(n.id, n.label, names)}` : n.label;
          default:
            return walk(n.children);
        }
      })
      .join("");
  return walk(parseSlack(text)).replace(/\s+/g, " ").trim();
}
