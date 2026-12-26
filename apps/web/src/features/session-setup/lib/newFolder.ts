import type { DirList } from "@/shared/api";

export const joinPath = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`);

export function folderNameProblem(name: string): string | null {
  if (name.includes("/")) return "A name can’t contain “/”.";
  if (name === "." || name === "..") return "Choose another name.";
  return null;
}

export const namesNothing = (path: string, looked: DirList | undefined) => looked?.path === path && !!looked.missing;

export function folderToCreate(typed: { query: string; expanded: string; browsing: boolean; workspace: string }, listing: DirList | undefined): string | null {
  if (!listing || listing.error || listing.file) return null;
  const path = typed.browsing ? typed.expanded.replace(/(.)\/+$/, "$1") : joinPath(typed.workspace, typed.query.trim());
  if (!typed.browsing && (!typed.workspace || !typed.query.trim() || folderNameProblem(typed.query.trim()))) return null;
  if (!path.startsWith("/") || path.split("/").some((part) => part === "." || part === "..")) return null;
  if (listing.missing) return path;
  if (path === listing.path || (listing.dirs ?? []).some((d) => joinPath(listing.path, d.name) === path)) return null;
  return path;
}
