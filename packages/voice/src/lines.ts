import { createInterface } from "node:readline";

export const tell = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

export function onLines(heard: (message: any) => void) {
  const lines = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  lines.on("line", (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    heard(message);
  });
  lines.on("close", () => process.exit(0));
}

export function fromPcm(data: string): Float32Array {
  const bytes = Buffer.from(data, "base64");
  const samples = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2) / 32_768;
  return samples;
}

export function toPcm(samples: Float32Array): string {
  const bytes = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32_767), i * 2);
  return bytes.toString("base64");
}
