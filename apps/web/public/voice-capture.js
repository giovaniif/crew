class Capture extends globalThis.AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(2048);
    this.filled = 0;
    this.port.onmessage = () => {
      this.port.postMessage({ last: this.block.slice(0, this.filled) });
      this.filled = 0;
    };
  }

  process([input]) {
    const samples = input?.[0];
    if (!samples) return true;
    if (this.filled + samples.length > this.block.length) {
      this.port.postMessage(this.block.slice(0, this.filled));
      this.filled = 0;
    }
    this.block.set(samples, this.filled);
    this.filled += samples.length;
    return true;
  }
}

globalThis.registerProcessor("crew-capture", Capture);
