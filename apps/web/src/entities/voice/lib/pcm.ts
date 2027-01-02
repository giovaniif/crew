export const HEARD_RATE = 16_000;

export class Downsampler {
  private kept = new Float32Array(0);
  private at = 0;

  constructor(
    private from: number,
    private to = HEARD_RATE,
  ) {}

  push(samples: Float32Array): Float32Array {
    const all = new Float32Array(this.kept.length + samples.length);
    all.set(this.kept);
    all.set(samples, this.kept.length);
    const step = this.from / this.to;
    const out: number[] = [];
    while (this.at + Math.max(1, step) <= all.length) {
      const first = Math.floor(this.at);
      const last = Math.max(first + 1, Math.floor(this.at + step));
      let sum = 0;
      for (let i = first; i < last; i++) sum += all[i] ?? 0;
      out.push(sum / (last - first));
      this.at += step;
    }
    const used = Math.min(all.length, Math.floor(this.at));
    this.kept = all.slice(used);
    this.at -= used;
    return Float32Array.from(out);
  }
}

export function pcmToBase64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, samples[i] ?? 0)) * 32_767), true);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function base64ToPcm(data: string): Float32Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32_768;
  return samples;
}
