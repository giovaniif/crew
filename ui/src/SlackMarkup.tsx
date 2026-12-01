// Slack's markup drawn as React elements, never HTML: the words are other
// people's. The Slack page draws its messages with it, and so does a watched
// channel's notice in an agent's conversation.
import { Fragment, type ReactNode } from "react";
import { mentionName, parseSlack, unflattenMentions, type SlackNode } from "./slackText";

/** Slack's markup as elements. `names`: names by user id, for mentions.
 *  `flat`: the words came through yardd's flattening (a watched message), so a
 *  person is `@U0123` there and is read back. */
export function SlackBody({ text, names, flat }: { text: string; names: Record<string, string>; flat?: boolean }) {
  const nodes = parseSlack(text);
  return <>{render(flat ? unflattenMentions(nodes) : nodes, names)}</>;
}

/** One line, for previews: code and quotes stay inline. */
export function SlackPreview({ text, names }: { text: string; names: Record<string, string> }) {
  return <>{render(parseSlack(text), names, true)}</>;
}

/** The parsed text as React elements: never HTML. */
export function render(nodes: SlackNode[], names: Record<string, string>, inline = false): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <Fragment key={i}>{n.text}</Fragment>;
      case "bold":
        return <strong key={i}>{render(n.children, names, inline)}</strong>;
      case "italic":
        return <em key={i}>{render(n.children, names, inline)}</em>;
      case "strike":
        return <s key={i}>{render(n.children, names, inline)}</s>;
      case "code":
        return <code key={i}>{n.text}</code>;
      case "pre":
        return inline ? <span key={i} className="slack-pre">{n.text}</span> : <pre key={i} className="slack-pre">{n.text}</pre>;
      case "quote":
        return inline ? <span key={i} className="slack-quote">{render(n.children, names, true)}</span> : <blockquote key={i} className="slack-quote">{render(n.children, names)}</blockquote>;
      case "link":
        return inline ? (
          <span key={i} className="slack-preview-link">{render(n.children, names, true)}</span>
        ) : (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer">
            {render(n.children, names)}
          </a>
        );
      case "mention": {
        // A candidate read out of flattened words that Slack does not name is
        // the word itself (`@WIP`), never "someone".
        if (n.flat && !names[n.id]) return <Fragment key={i}>{`@${n.id}`}</Fragment>;
        return (
          <span key={i} className="slack-mention" title={n.kind === "user" && !names[n.id] ? `A Slack member (${n.id})` : undefined}>
            {n.kind === "user" ? `@${mentionName(n.id, n.label, names)}` : n.label}
          </span>
        );
      }
      case "emoji":
        return <span key={i} title={`:${n.name}:`}>{n.char ?? `:${n.name}:`}</span>;
    }
  });
}
