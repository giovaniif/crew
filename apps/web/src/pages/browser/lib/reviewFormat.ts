import type { GrabbedElement } from "@/shared/api";

export interface ReviewItem {
  id: string;
  note: string;
  url?: string;
  element?: GrabbedElement;
  screenshot?: string;
}

export function elementSourceLabel(el: GrabbedElement): string | null {
  if (el.sourceFile) {
    return el.sourceLine ? `${el.sourceFile}:${el.sourceLine}` : el.sourceFile;
  }
  return el.componentName ?? null;
}

export function formatReviewPrompt(items: ReviewItem[], pageUrl?: string): string {
  const header = pageUrl ? `Browser review for ${pageUrl}` : "Browser review";
  const blocks = items.map((item, idx) => {
    const lines: string[] = [`### Comment ${idx + 1}`];
    if (item.url && item.url !== pageUrl) lines.push(`- URL: ${item.url}`);
    if (item.element) {
      const el = item.element;
      const source = elementSourceLabel(el);
      if (source) lines.push(`- Source: \`${source}\``);
      if (el.componentName && el.sourceFile) lines.push(`- Component: \`${el.componentName}\``);
      if (el.selector) lines.push(`- Element: \`${el.selector}\``);
      if (el.text) lines.push(`- Text: "${el.text.slice(0, 120)}"`);
      if (el.html) lines.push(`\`\`\`html\n${el.html}\n\`\`\``);
    }
    if (item.note.trim()) lines.push("", item.note.trim());
    return lines.join("\n");
  });
  return `${header}\n\n${blocks.join("\n\n")}`;
}

export function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, body] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "image/jpeg";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}
