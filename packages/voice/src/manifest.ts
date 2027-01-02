export const VERSION = "1";

export const LISTENS = [
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "hr",
  "hu",
  "it",
  "lt",
  "lv",
  "mt",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "uk",
];

export interface Asset {
  path: string;
  url: string;
  size: number;
  hash: string;
  unpack?: boolean;
}

const HUB = "https://huggingface.co";
const NPM = "https://registry.npmjs.org";
const RUNTIME = "2.0.4";
const HEARING = `${HUB}/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0`;
const SPEAKING = `${HUB}/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4`;
const GATE = `${HUB}/csukuangfj/vad/resolve/fba88cd2e921609e7675c3aaf51e0b9b295da4bc`;

const RUNTIMES: Record<string, { name: string; size: number; hash: string }> = {
  "linux-x64": {
    name: "sherpa-onnx-linux-x64",
    size: 12_000_000,
    hash: "sha512-jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ==",
  },
  "linux-arm64": {
    name: "sherpa-onnx-linux-arm64",
    size: 15_000_000,
    hash: "sha512-iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA==",
  },
  "darwin-arm64": {
    name: "sherpa-onnx-darwin-arm64",
    size: 10_000_000,
    hash: "sha512-s4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q==",
  },
  "darwin-x64": {
    name: "sherpa-onnx-darwin-x64",
    size: 12_000_000,
    hash: "sha512-5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q==",
  },
  "win32-x64": {
    name: "sherpa-onnx-win-x64",
    size: 8_000_000,
    hash: "sha512-Lf1A2KpglbuiGpGDZYmZsmCo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g==",
  },
};

const MODELS: [string, string, number, string][] = [
  ["listen/encoder.int8.onnx", `${HEARING}/encoder.int8.onnx`, 653_312_901, "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f"],
  ["listen/decoder.int8.onnx", `${HEARING}/decoder.int8.onnx`, 11_845_274, "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5"],
  ["listen/joiner.int8.onnx", `${HEARING}/joiner.int8.onnx`, 6_355_277, "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98"],
  ["listen/tokens.txt", `${HEARING}/tokens.txt`, 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"],
  ["listen/vad.onnx", `${GATE}/silero_vad.onnx`, 1_807_522, "a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28"],
  [
    "speak/duration_predictor.int8.onnx",
    `${SPEAKING}/duration_predictor.int8.onnx`,
    3_700_147,
    "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
  ],
  ["speak/text_encoder.int8.onnx", `${SPEAKING}/text_encoder.int8.onnx`, 36_416_150, "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"],
  [
    "speak/vector_estimator.int8.onnx",
    `${SPEAKING}/vector_estimator.int8.onnx`,
    78_400_833,
    "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
  ],
  ["speak/vocoder.int8.onnx", `${SPEAKING}/vocoder.int8.onnx`, 25_991_073, "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152"],
  ["speak/unicode_indexer.bin", `${SPEAKING}/unicode_indexer.bin`, 262_144, "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30"],
  ["speak/voice.bin", `${SPEAKING}/voice.bin`, 517_168, "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8"],
  ["speak/tts.json", `${SPEAKING}/tts.json`, 8_253, "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09"],
];

export function assets(platform = `${process.platform}-${process.arch}`): Asset[] {
  const runtime = RUNTIMES[platform];
  if (!runtime) throw new Error(`Live voice does not run on ${platform}.`);
  return [
    {
      path: "runtime",
      url: `${NPM}/${runtime.name}/-/${runtime.name}-${RUNTIME}.tgz`,
      size: runtime.size,
      hash: runtime.hash,
      unpack: true,
    },
    ...MODELS.map(([path, url, size, hash]) => ({ path, url, size, hash: `sha256-${Buffer.from(hash, "hex").toString("base64")}` })),
  ];
}
