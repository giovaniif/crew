import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(join(import.meta.dirname, "../../tools/verify/package.json"))("playwright");
const [setup, shots] = process.argv.slice(2);
const local = process.env.LOCALAPPDATA!;
const DEBUG_PORT = 9333;
const TRAY_MESSAGE = 6002;
const RIGHT_BUTTON_UP = 0x0205;
const INSTALL_WITHIN_MS = 5 * 60_000;

mkdirSync(shots, { recursive: true });

const installed = spawnSync(setup, ["/S"], { stdio: "inherit" });
if (installed.status !== 0) throw new Error(`the installer ended with ${installed.status}`);

const policy = "HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments";
spawnSync("reg", ["add", policy, "/v", "crew.exe", "/t", "REG_SZ", "/d", `--remote-debugging-port=${DEBUG_PORT}`, "/f"], { stdio: "inherit" });

const open = () =>
  spawn(join(local, "Crew", "crew.exe"), [], { stdio: "inherit" });

function photograph(name: string) {
  const file = join(shots, name).replaceAll("'", "''");
  const script = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save('${file}')`;
  spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { stdio: "inherit" });
}

function chooseFromTheTray() {
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace Smoke -Name Win -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
[DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr window);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
'@
$none = [IntPtr]::Zero
$main = (Get-Process crew | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
if (-not $main) { throw 'the window was not found' }
if ([Smoke.Win]::GetMenu($main) -ne $none) { throw 'the window has a menu bar' }
$tray = [Smoke.Win]::FindWindowEx($none, $none, 'tray_icon_app', [NullString]::Value)
if ($tray -eq $none) { throw 'there is no tray icon' }
[void][Smoke.Win]::PostMessage($tray, ${TRAY_MESSAGE}, $none, [IntPtr]${RIGHT_BUTTON_UP})
Start-Sleep 2
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
Add-Type -AssemblyName System.Drawing
$i = New-Object Drawing.Bitmap $b.Width, $b.Height
[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
$i.Save('${join(shots, "tray-menu.png").replaceAll("'", "''")}')
[Windows.Forms.SendKeys]::SendWait('{DOWN}{ENTER}')
`;
  const chosen = spawnSync("powershell.exe", ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'\n${script}`], { stdio: "inherit" });
  if (chosen.status !== 0) throw new Error("could not choose from the tray icon's menu");
}

async function pageOf() {
  let last: unknown;
  for (let tries = 0; tries < 60; tries += 1) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
      const page = browser.contexts()[0]?.pages()[0];
      if (page) return { browser, page };
      await browser.close();
    } catch (error) {
      last = error;
    }
    await sleep(1000);
  }
  photograph("no-window.png");
  throw new Error(`the app's window did not open: ${last}`);
}

async function close(app: ChildProcess) {
  spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
  await sleep(3000);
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
  photograph("choose-window.png");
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

  chooseFromTheTray();
  await page.getByRole("button", { name: "Use this PC" }).waitFor({ timeout: 30_000 });
  await page.screenshot({ path: join(shots, "choose-again.png") });
  keep.kill();
  console.log("The app ran Crew on this PC and connected to a server, and its tray icon changed the choice.");
} finally {
  await close(app);
}
process.exit(0);
