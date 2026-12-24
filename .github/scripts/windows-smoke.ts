import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const { chromium } = createRequire(join(import.meta.dir, "../../tools/verify/package.json"))("playwright");
const [setup, shots] = process.argv.slice(2);
const local = process.env.LOCALAPPDATA!;
const DEBUG_PORT = 9333;
const INSTALL_WITHIN_MS = 5 * 60_000;

mkdirSync(shots, { recursive: true });

const installed = spawnSync(setup, ["/S"], { stdio: "inherit" });
if (installed.status !== 0) throw new Error(`the installer ended with ${installed.status}`);

const open = () =>
  spawn(join(local, "Crew", "crew.exe"), [], {
    stdio: "inherit",
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT}` },
  });

async function pageOf() {
  for (let tries = 0; tries < 60; tries += 1) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
      const page = browser.contexts()[0]?.pages()[0];
      if (page) return { browser, page };
      await browser.close();
    } catch {}
    await Bun.sleep(1000);
  }
  throw new Error("the app's window did not open");
}

async function close(app: ChildProcess) {
  spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
  await Bun.sleep(3000);
}

async function crewIsOpen(page: any, shot: string) {
  await page.waitForURL("http://127.0.0.1:47717/**", { timeout: INSTALL_WITHIN_MS }).catch(async (error: unknown) => {
    await page.screenshot({ path: join(shots, "failed.png") });
    console.error(await page.locator("body").innerText());
    throw error;
  });
  await page.getByLabel("Message").first().waitFor({ timeout: 30_000 });
  await page.screenshot({ path: join(shots, shot) });
}

let app = open();
try {
  let { page } = await pageOf();
  await page.getByRole("button", { name: "Use this PC" }).and(page.locator(":enabled")).waitFor({ timeout: 60_000 });
  await page.screenshot({ path: join(shots, "choose.png") });
  await page.getByRole("button", { name: "Use this PC" }).click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: join(shots, "installing.png") });
  await crewIsOpen(page, "this-pc.png");

  await close(app);
  app = open();
  ({ page } = await pageOf());
  await crewIsOpen(page, "this-pc-again.png");

  const refused = await page.evaluate(() => (window as any).__TAURI__.core.invoke("use_server", { address: "https://evil.example" }).catch(String));
  if (!String(refused).includes("own page") && !String(refused).includes("not allowed")) throw new Error(`Crew's page could change the server: ${refused}`);

  await close(app);
  rmSync(join(local, "dev.crew.app", "place.json"));
  const keep = spawn("wsl.exe", ["--exec", "cat"], { stdio: ["pipe", "ignore", "ignore"] });
  app = open();
  ({ page } = await pageOf());
  await page.getByLabel("The address you open Crew at in a browser").fill("http://localhost:47717/#/new");
  await page.screenshot({ path: join(shots, "server-address.png") });
  await page.getByRole("button", { name: "Connect" }).click();
  await page.waitForURL("http://localhost:47717/**", { timeout: 30_000 });
  await page.getByLabel("Message").first().waitFor({ timeout: 30_000 });
  await page.screenshot({ path: join(shots, "server.png") });
  keep.kill();
  console.log("The app ran Crew on this PC and connected to a server.");
} finally {
  await close(app);
}
process.exit(0);
