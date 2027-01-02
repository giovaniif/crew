import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { install, marker, type Progress } from "./install";
import { type Asset, assets, VERSION } from "./manifest";

const sha = (bytes: Uint8Array) => `sha256-${createHash("sha256").update(bytes).digest("base64")}`;

function tar(files: Record<string, string>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, body]) => {
    const head = Buffer.alloc(512);
    head.write(`package/${name}`, 0);
    head.write(Buffer.byteLength(body).toString(8).padStart(11, "0"), 124);
    head.write("0", 156);
    const data = Buffer.alloc(Math.ceil(Buffer.byteLength(body) / 512) * 512);
    data.write(body);
    return [head, data];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

const archive = gzipSync(tar({ "sherpa-onnx.node": "addon", "lib.so": "library".repeat(200) }));
const model = Buffer.from("model".repeat(50_000));
const served: Record<string, Uint8Array> = { "/runtime": archive, "/listen/model.onnx": model };
let asked: string[] = [];
let server: ReturnType<typeof Bun.serve>;
const dir = mkdtempSync(join(tmpdir(), "crew-voice-"));
beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      asked.push(path);
      const body = served[path];
      return body ? new Response(body) : new Response("gone", { status: 404 });
    },
  });
});
afterAll(() => {
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

const list: Asset[] = [
  { path: "runtime", url: "", size: archive.length, hash: sha(archive), unpack: true },
  { path: "listen/model.onnx", url: "", size: model.length, hash: sha(model) },
];

test("everything is fetched, checked, unpacked and only then marked ready", async () => {
  const progress: Progress[] = [];
  await install(dir, list, (p) => progress.push(p), server.url.href);
  expect(readFileSync(join(dir, "runtime/sherpa-onnx.node"), "utf8")).toBe("addon");
  expect(readFileSync(join(dir, "runtime/lib.so"), "utf8")).toBe("library".repeat(200));
  expect(readFileSync(join(dir, "listen/model.onnx")).equals(model)).toBe(true);
  expect(readFileSync(marker(dir), "utf8")).toBe(VERSION);
  expect(progress.at(-1)).toEqual({ received: archive.length + model.length, total: archive.length + model.length });
});

test("a model that is already there is not fetched again", async () => {
  asked = [];
  await install(dir, list, () => {}, server.url.href);
  expect(asked).toEqual(["/runtime"]);
});

test("a damaged download is refused and leaves the host not ready", async () => {
  writeFileSync(join(dir, "listen/model.onnx"), "broken");
  served["/listen/model.onnx"] = Buffer.from("tampered");
  await expect(install(dir, list, () => {}, server.url.href)).rejects.toThrow("damaged");
  expect(existsSync(marker(dir))).toBe(false);
  expect(existsSync(join(dir, "listen/model.onnx.part"))).toBe(false);
});

test("every platform Crew ships for has a pinned runtime and others say so", () => {
  for (const platform of ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64", "win32-x64"]) {
    const all = assets(platform);
    expect(all.every((a) => a.url.startsWith("https://") && /^sha(256|512)-.{43,}=$/.test(a.hash))).toBe(true);
  }
  expect(() => assets("freebsd-x64")).toThrow("does not run on freebsd-x64");
});
