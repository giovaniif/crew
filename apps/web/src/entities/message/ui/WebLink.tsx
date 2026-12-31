import { type ReactNode, useContext } from "react";
import { previewHref } from "@/shared/lib";
import { PreviewUrl } from "../model/previewUrl";

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const preview = previewHref(useContext(PreviewUrl), href);
  return (
    <a href={preview ?? href} title={preview ? "Runs on the Crew server; opens here" : undefined} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function CodeSpan({ text }: { text: string }) {
  const preview = previewHref(useContext(PreviewUrl), text);
  if (!preview) return <code>{text}</code>;
  return (
    <WebLink href={text}>
      <code>{text}</code>
    </WebLink>
  );
}
