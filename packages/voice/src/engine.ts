import { availableParallelism } from "node:os";
import { join } from "node:path";

export const RATE = 16_000;
export const SPOKEN_RATE = 24_000;

export interface Hearing {
  decode(samples: Float32Array): Promise<string>;
}

export interface Gate {
  voiced(frame: Float32Array): boolean;
  reset(): void;
}

export interface Voice {
  say(text: string, options: { language: string; voice: number; speed: number }): Promise<Float32Array>;
}

type Addon = Record<string, (...args: any[]) => any>;

function runtime(dir: string): Addon {
  const module = { exports: {} };
  process.dlopen(module, join(dir, "runtime", "sherpa-onnx.node"));
  return module.exports as Addon;
}

const threads = () => Number(process.env.YARD_VOICE_THREADS) || Math.min(8, Math.max(2, Math.floor(availableParallelism() / 2)));

export function openHearing(dir: string): Hearing {
  const addon = runtime(dir);
  const at = (name: string) => join(dir, "listen", name);
  const recognizer = addon.createOfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: at("encoder.int8.onnx"), decoder: at("decoder.int8.onnx"), joiner: at("joiner.int8.onnx") },
      tokens: at("tokens.txt"),
      numThreads: threads(),
      provider: "cpu",
      modelType: "nemo_transducer",
    },
  });
  return {
    async decode(samples) {
      const stream = addon.createOfflineStream(recognizer);
      addon.acceptWaveformOffline(stream, { samples, sampleRate: RATE });
      await addon.decodeOfflineStreamAsync(recognizer, stream);
      return String(JSON.parse(addon.getOfflineStreamResultAsJson(stream)).text ?? "").trim();
    },
  };
}

export function openGate(dir: string): Gate {
  const addon = runtime(dir);
  const detector = addon.createVoiceActivityDetector(
    {
      sileroVad: {
        model: join(dir, "listen", "vad.onnx"),
        threshold: 0.5,
        minSpeechDuration: 0.1,
        minSilenceDuration: 0.1,
        maxSpeechDuration: 60,
        windowSize: 512,
      },
      sampleRate: RATE,
      numThreads: 1,
      provider: "cpu",
    },
    30,
  );
  return {
    voiced(frame) {
      addon.voiceActivityDetectorAcceptWaveform(detector, frame);
      while (!addon.voiceActivityDetectorIsEmpty(detector)) addon.voiceActivityDetectorPop(detector);
      return addon.voiceActivityDetectorIsDetected(detector);
    },
    reset() {
      addon.voiceActivityDetectorReset(detector);
    },
  };
}

export function openVoice(dir: string): Voice {
  const addon = runtime(dir);
  const at = (name: string) => join(dir, "speak", name);
  const speaker = addon.createOfflineTts({
    model: {
      supertonic: {
        durationPredictor: at("duration_predictor.int8.onnx"),
        textEncoder: at("text_encoder.int8.onnx"),
        vectorEstimator: at("vector_estimator.int8.onnx"),
        vocoder: at("vocoder.int8.onnx"),
        ttsJson: at("tts.json"),
        unicodeIndexer: at("unicode_indexer.bin"),
        voiceStyle: at("voice.bin"),
      },
      numThreads: threads(),
      provider: "cpu",
    },
  });
  const voices = addon.getOfflineTtsNumSpeakers(speaker);
  return {
    async say(text, { language, voice, speed }) {
      const spoken = await addon.offlineTtsGenerateAsyncWithConfig(speaker, {
        text,
        enableExternalBuffer: false,
        generationConfig: { sid: Math.min(Math.max(0, voice), voices - 1), numSteps: 5, speed, extra: { lang: language } },
      });
      const resampler = addon.createLinearResampler(spoken.sampleRate, SPOKEN_RATE);
      return addon.resampleLinear(resampler, spoken.samples, 1);
    },
  };
}
