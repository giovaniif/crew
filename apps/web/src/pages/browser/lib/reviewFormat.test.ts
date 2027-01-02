import { describe, expect, test } from "bun:test";
import { elementSourceLabel, formatReviewPrompt } from "./reviewFormat";

describe("browser review formatting", () => {
  test("prefers sourceFile and sourceLine over componentName", () => {
    expect(elementSourceLabel({ sourceFile: "src/App.tsx", sourceLine: 42, componentName: "App" })).toBe("src/App.tsx:42");
    expect(elementSourceLabel({ sourceFile: null, sourceLine: null, componentName: "Button" })).toBe("Button");
    expect(elementSourceLabel({ tag: "div" })).toBeNull();
  });

  test("formats multiple comments with element references and notes", () => {
    const out = formatReviewPrompt(
      [
        {
          id: "1",
          note: "Make this button primary",
          element: {
            sourceFile: "src/Header.tsx",
            sourceLine: 18,
            componentName: "Header",
            selector: "header > button.save",
            text: "Save",
            html: '<button class="save">Save</button>',
          },
        },
        {
          id: "2",
          note: "Spacing looks tight here",
          url: "http://localhost:5173/settings",
        },
      ],
      "http://localhost:5173/",
    );
    expect(out).toContain("Browser review for http://localhost:5173/");
    expect(out).toContain("### Comment 1");
    expect(out).toContain("Source: `src/Header.tsx:18`");
    expect(out).toContain("Component: `Header`");
    expect(out).toContain("Element: `header > button.save`");
    expect(out).toContain("Make this button primary");
    expect(out).toContain("### Comment 2");
    expect(out).toContain("URL: http://localhost:5173/settings");
    expect(out).toContain("Spacing looks tight here");
  });
});
