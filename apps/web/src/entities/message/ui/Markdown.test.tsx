import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "./Markdown";

const html = (text: string, names: Record<string, string> = { U1: "Ana" }) => renderToStaticMarkup(<Markdown text={text} names={names} />);

describe("Slack's own syntax in an answer", () => {
  test("a link with a label shows the label and goes to its address", () => {
    const shown = html("see <https://x.dev/a?b=1&amp;c=2|the docs>, then <https://x.dev/z>");
    expect(shown).toContain('href="https://x.dev/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">the docs</a>, then');
    expect(shown).toContain('href="https://x.dev/z" target="_blank" rel="noopener noreferrer">https://x.dev/z</a>');
    expect(shown).not.toContain("&lt;");
    expect(shown).not.toContain("|");
  });

  test("a pull request keeps the label it was given", () => {
    const shown = html("in <https://github.com/o/r/pull/1021|#1021>.");
    expect(shown).toMatch(/<a [^>]*href="https:\/\/github\.com\/o\/r\/pull\/1021"[^>]*>#1021<\/a>/);
    expect(shown).not.toContain("&lt;");
    expect(shown).not.toContain("|");
  });

  test("a mail address is a link too", () => {
    expect(html("<mailto:ana@x.dev|Ana>")).toMatch(/<a href="mailto:ana@x\.dev"[^>]*>Ana<\/a>/);
    expect(html("<mailto:ana@x.dev>")).toMatch(/<a href="mailto:ana@x\.dev"[^>]*>ana@x\.dev<\/a>/);
  });

  test("only web and mail addresses become links", () => {
    expect(html("<javascript:alert(1)|x>")).not.toContain("<a ");
    expect(html("`<https://x.dev|docs>`")).toContain("<code>&lt;https://x.dev|docs&gt;</code>");
  });

  test("a member is named in a table too", () => {
    const shown = html("| Who |\n|---|\n| <@U1> |");
    expect(shown).toContain(">@Ana<");
    expect(shown).not.toContain("U1");
  });
});
