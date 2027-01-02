import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { type Asset, VERSION } from "./manifest";

export interface Progress {
  received: number;
  total: number;
}

export const marker = (dir: string) => join(dir, "ready");

export function untar(archive: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const text = (from: number, length: number) =>
    Buffer.from(archive.subarray(from, from + length))
      .toString("latin1")
      .replace(/\0.*$/s, "")
      .trim();
  for (let at = 0; at + 512 <= archive.length; ) {
    const name = text(at, 100);
    if (!name) break;
    const size = Number.parseInt(text(at + 124, 12) || "0", 8);
    const kind = text(at + 156, 1);
    if (kind === "" || kind === "0") files.set(basename(name), archive.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

async function verified(path: string, hash: string): Promise<boolean> {
  if (!existsSync(path)) return false;
  return (await digest(path, hash)) === hash;
}

async function digest(path: string, like: string): Promise<string> {
  const algorithm = like.slice(0, like.indexOf("-"));
  const sum = createHash(algorithm);
  for await (const chunk of Bun.file(path).stream()) sum.update(chunk);
  return `${algorithm}-${sum.digest("base64")}`;
}

async function fetchTo(asset: Asset, part: string, heard: (bytes: number) => void, mirror: string | undefined) {
  const url = mirror ? `${mirror.replace(/\/$/, "")}/${asset.path}` : asset.url;
  const reply = await fetch(url);
  if (!reply.ok || !reply.body) throw new Error(`${basename(asset.path)}: the download answered ${reply.status}.`);
  const file = await open(part, "w");
  try {
    for await (const chunk of reply.body) {
      await file.write(chunk);
      heard(chunk.length);
    }
  } finally {
    await file.close();
  }
  if ((await digest(part, asset.hash)) !== asset.hash) {
    await rm(part, { force: true });
    throw new Error(`${basename(asset.path)}: the download is damaged. Try again.`);
  }
}

export async function install(dir: string, list: Asset[], progress: (p: Progress) => void, mirror?: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await rm(marker(dir), { force: true });
  const total = list.reduce((sum, asset) => sum + asset.size, 0);
  let settled = 0;
  for (const asset of list) {
    const target = join(dir, asset.path);
    const part = `${target}.part`;
    await mkdir(dirname(target), { recursive: true });
    if (asset.unpack || !(await verified(target, asset.hash))) {
      let received = 0;
      await fetchTo(
        asset,
        part,
        (bytes) => {
          received += bytes;
          progress({ received: settled + Math.min(received, asset.size), total });
        },
        mirror,
      );
      if (asset.unpack) await unpack(part, target);
      else await rename(part, target);
    }
    settled += asset.size;
    progress({ received: settled, total });
  }
  await writeFile(marker(dir), VERSION);
}

async function unpack(archive: string, target: string) {
  const fresh = `${target}.new`;
  await rm(fresh, { recursive: true, force: true });
  await mkdir(fresh, { recursive: true });
  for (const [name, bytes] of untar(gunzipSync(await readFile(archive)))) await writeFile(join(fresh, name), bytes, { mode: 0o755 });
  await rm(target, { recursive: true, force: true });
  await rename(fresh, target);
  await rm(archive, { force: true });
}
