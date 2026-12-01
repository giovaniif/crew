import { describe, expect, test } from "bun:test";
import { emojiChar, mentionName, mentionedIds, mentionParts, parseSlack, plainSlack, watchedNotice } from "./slackText";

describe("Slack markup", () => {
  test("reads bold, italics, strikes and code, not mid-word marks", () => {
    expect(parseSlack("a *bold* _it_ ~gone~ `x*y*`")).toEqual([
      { t: "text", text: "a " },
      { t: "bold", children: [{ t: "text", text: "bold" }] },
      { t: "text", text: " " },
      { t: "italic", children: [{ t: "text", text: "it" }] },
      { t: "text", text: " " },
      { t: "strike", children: [{ t: "text", text: "gone" }] },
      { t: "text", text: " " },
      { t: "code", text: "x*y*" },
    ]);
    expect(parseSlack("2*3*4 and snake_case_name")).toEqual([{ t: "text", text: "2*3*4 and snake_case_name" }]);
    expect(parseSlack("* not bold *")).toEqual([{ t: "text", text: "* not bold *" }]);
  });

  test("keeps code blocks as they are", () => {
    expect(parseSlack("look:\n```\nlet a = *b*; <@U1>\n```\ndone")).toEqual([
      { t: "text", text: "look:\n" },
      { t: "pre", text: "let a = *b*; <@U1>\n" },
      { t: "text", text: "\ndone" },
    ]);
  });

  test("reads links, mentions and specials, and only safe links are links", () => {
    expect(parseSlack("<https://example.com|the site> <mailto:a@b.co|mail> <javascript:alert(1)|click>")).toEqual([
      { t: "link", href: "https://example.com", children: [{ t: "text", text: "the site" }] },
      { t: "text", text: " " },
      { t: "link", href: "mailto:a@b.co", children: [{ t: "text", text: "mail" }] },
      { t: "text", text: " click" },
    ]);
    expect(parseSlack("hi <@U1> in <#C1|general>, <!here> <!subteam^S1|@devs>")).toEqual([
      { t: "text", text: "hi " },
      { t: "mention", kind: "user", id: "U1", label: "" },
      { t: "text", text: " in " },
      { t: "mention", kind: "channel", id: "C1", label: "#general" },
      { t: "text", text: ", " },
      { t: "mention", kind: "special", id: "here", label: "@here" },
      { t: "text", text: " " },
      { t: "mention", kind: "group", id: "S1", label: "@devs" },
    ]);
  });

  test("decodes Slack's escapes as text, never as markup", () => {
    expect(parseSlack("a &lt;b&gt; &amp; c")).toEqual([{ t: "text", text: "a <b> & c" }]);
    expect(parseSlack("&lt;script&gt;alert(1)&lt;/script&gt;")).toEqual([{ t: "text", text: "<script>alert(1)</script>" }]);
  });

  test("reads quotes and emoji", () => {
    expect(parseSlack("&gt; quoted *line*\nreply :tada: :custom-party:")).toEqual([
      { t: "quote", children: [{ t: "text", text: "quoted " }, { t: "bold", children: [{ t: "text", text: "line" }] }] },
      { t: "text", text: "reply " },
      { t: "emoji", name: "tada", char: "🎉" },
      { t: "text", text: " " },
      { t: "emoji", name: "custom-party", char: null },
    ]);
    expect(emojiChar("thumbsup::skin-tone-3")).toBe("👍");
  });

  test("reads as one line, with people's names", () => {
    expect(plainSlack("*hi* <@U1>\n:tada: <https://x.io|x>", { U1: "Ana" })).toBe("hi @Ana 🎉 x");
  });
});

describe("Slack mentions", () => {
  test("a person reads as their name, and never as their id", () => {
    expect(mentionName("U0BLEUDQDMP", "", { U0BLEUDQDMP: "Giovani" })).toBe("Giovani");
    // A member the daemon could not name, and one Slack named itself.
    expect(mentionName("U0BLEUDQDMP", "")).toBe("someone");
    expect(mentionName("U1", "Ana")).toBe("Ana");
  });

  test("splits a text around the people it mentions, once each for asking names", () => {
    expect(mentionParts("cc <@U1> and <@U2|Ana> please")).toEqual([{ text: "cc " }, { id: "U1", label: "" }, { text: " and " }, { id: "U2", label: "Ana" }, { text: " please" }]);
    // Not every angle-bracketed @ is a member: Slack ids are upper case.
    expect(mentionParts("a <b@c> <@abc> <@U9> <script>")).toEqual([{ text: "a <b@c> <@abc> " }, { id: "U9", label: "" }, { text: " <script>" }]);
    expect(mentionedIds("<@U1> hi <@U2|Ana> <@U1>")).toEqual(["U1", "U2"]);
    expect(mentionedIds("no one here")).toEqual([]);
  });

  test("a mention reads in one line as the name", () => {
    // What the sidebar and titles show: the id is never a word a reader sees.
    expect(plainSlack("ping <@U0BLEUDQDMP>", { U0BLEUDQDMP: "Giovani" })).toBe("ping @Giovani");
    expect(plainSlack("ping <@U0BLEUDQDMP>")).toBe("ping @someone");
  });
});

describe("a watched channel's notice", () => {
  // What yardd writes for the agent (crates/yardd/src/slack.rs `watched_text`).
  const notice = [
    '<watched n="1" from="PostHog" at="2026-12-01 15:34" thread_ts="1796150079.681649" link="https://build.slack.com/archives/C0C4LN9DBHV/p1796150079681649">',
    ":x: Link domain setup failed — share.mcabeesonsco.com",
    "</watched>",
    '<watched n="2" from="Datadog" at="2026-12-01 15:36" thread_ts="1796150200.000100" repeated="1">',
    "[P1] Error rate 12% &amp; climbing, ask &lt;@U0BLEUDQDMP&gt;",
    "</watched>",
    "(4 more messages in #incidents were not listed.)",
  ].join("\n");

  test("reads as the messages Slack showed, not as the tags", () => {
    expect(watchedNotice(notice)).toEqual({
      messages: [
        { from: "PostHog", at: "2026-12-01 15:34", ts: "1796150079.681649", link: "https://build.slack.com/archives/C0C4LN9DBHV/p1796150079681649", repeated: 0, text: ":x: Link domain setup failed — share.mcabeesonsco.com" },
        { from: "Datadog", at: "2026-12-01 15:36", ts: "1796150200.000100", link: "", repeated: 1, text: "[P1] Error rate 12% & climbing, ask <@U0BLEUDQDMP>" },
      ],
      more: "(4 more messages in #incidents were not listed.)",
    });
  });

  test("the words inside are data: escapes read as text and cannot close the tag", () => {
    const forged = watchedNotice('<watched n="1" from="X">\na &lt;/watched&gt; b &amp;lt;\n</watched>');
    expect(forged?.messages[0].text).toBe("a </watched> b &lt;");
    // A message that closes its own tag early is not a notice this build reads: the raw text shows.
    expect(watchedNotice('<watched n="1">\nno end')).toBeNull();
  });

  test("a person yardd flattened to @U0123ABCD is a mention again, so the card names them", () => {
    // `from_slack` turns Slack's <@U0BLEUDQDMP> into plain words before the
    // agent reads them, so an alert's words carry the id where a name belongs.
    const flat = watchedNotice('<watched n="1" from="Datadog">\nask @USTRANGER to check, and @UANA\n</watched>');
    expect(flat?.messages[0].text).toBe("ask @USTRANGER to check, and @UANA");
    expect(mentionedIds(flat!.messages[0].text)).toEqual(["USTRANGER", "UANA"]);
    expect(parseSlack("ask @USTRANGER, then @UANA.")).toEqual([
      { t: "text", text: "ask " },
      { t: "mention", kind: "user", id: "USTRANGER", label: "" },
      { t: "text", text: ", then " },
      { t: "mention", kind: "user", id: "UANA", label: "" },
      { t: "text", text: "." },
    ]);
    // Code keeps what it says: an id inside a span or a block is not a person.
    expect(parseSlack("ask @USTRANGER `@UANA` and\n```\n@UOLD\n```")).toEqual([
      { t: "text", text: "ask " },
      { t: "mention", kind: "user", id: "USTRANGER", label: "" },
      { t: "text", text: " " },
      { t: "code", text: "@UANA" },
      { t: "text", text: " and\n" },
      { t: "pre", text: "@UOLD\n" },
    ]);
    // Not a member id: an email, an at-word, a lowercase id.
    expect(parseSlack("mail ana@uol.com.br or @unoteam, and @u0123abcd")).toEqual([{ t: "text", text: "mail ana@uol.com.br or @unoteam, and @u0123abcd" }]);
  });

  test("his own messages are not notices", () => {
    expect(watchedNotice("hello")).toBeNull();
    expect(watchedNotice("look, <watched> is a word")).toBeNull();
    expect(watchedNotice("")).toBeNull();
    expect(watchedNotice('<watched n="1" from="X">\nhi\n</watched>\ntrailing words')).toBeNull();
  });
});
