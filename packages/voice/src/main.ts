import { install } from "./install";
import { tell } from "./lines";
import { listen } from "./listen";
import { assets } from "./manifest";
import { speak } from "./speak";

export async function runVoice([mode, dir]: string[]): Promise<void> {
  if (!dir) throw new Error("usage: voice listen|speak|install <folder>");
  if (mode === "listen") return listen(dir);
  if (mode === "speak") return speak(dir);
  if (mode !== "install") throw new Error(`Unknown voice mode ${mode}.`);
  let told = 0;
  try {
    await install(
      dir,
      assets(),
      (progress) => {
        if (progress.received < progress.total && Date.now() - told < 250) return;
        told = Date.now();
        tell({ kind: "progress", ...progress });
      },
      process.env.YARD_VOICE_URL || undefined,
    );
    tell({ kind: "installed" });
  } catch (error) {
    tell({ kind: "error", message: String((error as Error)?.message ?? error) });
    process.exitCode = 1;
  }
}
