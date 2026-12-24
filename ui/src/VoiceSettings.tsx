// Settings, Voice: per host, the language you speak and the whisper model
// that turns it into words (yardd's voice.rs keeps both in voice.json); per
// browser, the voice that reads answers aloud (readingVoice.ts).

import { useEffect, useRef, useState } from "react";
import type { VoiceInfo, VoiceModel } from "./protocol";
import { hostName, hostOnline, type Actions, type State, type VoiceChange } from "./store";
import { HostPicker } from "./App";
import { SelectPicker } from "./SelectPicker";
import { loadReading, saveReading, voicesFor, type ReadingChoice, type VoiceLike } from "./readingVoice";

/** whisper's codes, Auto first, then the languages most asked for. */
export const LANGUAGES: readonly { value: string; label: string }[] = [
  { value: "auto", label: "Detect automatically (slower)" },
  { value: "en", label: "English" },
  { value: "pt", label: "Português" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" },
  { value: "de", label: "Deutsch" },
  { value: "it", label: "Italiano" },
  { value: "nl", label: "Nederlands" },
  { value: "pl", label: "Polski" },
  { value: "ru", label: "Русский" },
  { value: "uk", label: "Українська" },
  { value: "tr", label: "Türkçe" },
  { value: "ar", label: "العربية" },
  { value: "hi", label: "हिन्दी" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
  { value: "zh", label: "中文" },
];

/** What there is to choose: how carefully speech is heard. Whisper has a dozen
 *  models, and their names say nothing to someone who only wants to dictate. */
const QUALITIES = [
  { id: "fast", name: "Fast", hint: "Quickest, for short and clear dictation", family: "base" },
  { id: "balanced", name: "Balanced", hint: "Good for most speech", family: "small" },
  { id: "accurate", name: "Accurate", hint: "Best with accents and mixed languages, slower", family: "large-v3-turbo" },
] as const;

export interface Quality {
  id: string;
  name: string;
  hint: string;
  /** The model behind it: the one in use, else one already there, else the one to fetch. */
  model: VoiceModel;
}

/** The qualities a host can offer for a language. English gets the
 *  English-only model where there is one: the same size hears it better. */
export function qualitiesFor(models: readonly VoiceModel[], language: string, inUse: string | null): Quality[] {
  return QUALITIES.flatMap(({ family, ...q }) => {
    const of = models
      .filter((m) => (!m.englishOnly || language === "en") && new RegExp(`^ggml-${family}(\\.en)?(-q\\d_\\d)?\\.bin$`).test(m.file))
      .sort((a, b) => Number(b.englishOnly) - Number(a.englishOnly) || a.sizeMb - b.sizeMb);
    const model = of.find((m) => m.file === inUse) ?? of.find((m) => m.installed) ?? of[0];
    return model ? [{ ...q, model }] : [];
  });
}

function size(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
}

/** The browser's voices, kept up to date: most browsers fill the list late. */
function useBrowserVoices(): VoiceLike[] {
  const synth = (window as any).speechSynthesis as SpeechSynthesis | undefined;
  const read = (): VoiceLike[] => {
    try {
      return synth?.getVoices?.() ?? [];
    } catch {
      return [];
    }
  };
  const [voices, setVoices] = useState(read);
  useEffect(() => {
    if (!synth?.addEventListener) return;
    const changed = () => setVoices(read());
    synth.addEventListener("voiceschanged", changed);
    return () => synth.removeEventListener("voiceschanged", changed);
  }, [synth]);
  return voices;
}

export function VoiceSettings({ state, actions }: { state: State; actions: Actions }) {
  const [host, setHost] = useState("local");
  const [voice, setVoice] = useState<VoiceInfo | null>(null);
  const [problem, setProblem] = useState("");
  const [reading, setReading] = useState<ReadingChoice>(loadReading);
  const voices = useBrowserVoices();
  const chosenHost = useRef(false);
  const asked = useRef(0);

  const load = async (target: string, change?: VoiceChange) => {
    const n = ++asked.current;
    try {
      const reply = await actions.voiceSettings(target, change);
      if (n !== asked.current) return;
      setVoice(reply.voice);
      setProblem(reply.error ?? "");
    } catch (e) {
      if (n !== asked.current) return;
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  // The first host that can transcribe, so a Mac whose own yardd has no
  // whisper opens on the server that does the work.
  useEffect(() => {
    if (!state.connected || chosenHost.current) return;
    chosenHost.current = true;
    const first = ++asked.current;
    void (async () => {
      const hosts = ["local", ...state.hosts.filter((h) => hostOnline(state, h.id)).map((h) => h.id)];
      for (const id of hosts) {
        try {
          const reply = await actions.voiceSettings(id);
          if (first !== asked.current) return;
          if (reply.voice.available) {
            setHost(id);
            setVoice(reply.voice);
            return;
          }
        } catch {
          // Try the next host.
        }
      }
      if (first === asked.current) void load("local");
    })();
  }, [state.connected]);

  // A download reports its progress through the status.
  const downloading = voice?.download?.file;
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => void load(host), 1000);
    return () => clearInterval(timer);
  }, [downloading, host]);

  const changeHost = (next: string) => {
    setHost(next);
    setVoice(null);
    setProblem("");
    void load(next);
  };
  const changeReading = (next: ReadingChoice) => {
    setReading(next);
    if (!saveReading(next)) setProblem("Could not save the reading voice in this browser.");
  };
  const language = voice?.language ?? "en";
  const changeLanguage = (next: string) => {
    // The reading voice follows the language you speak.
    const keep = reading.voice && voicesFor(voices, next).some((v) => v.voiceURI === reading.voice);
    changeReading({ lang: next, ...(keep ? { voice: reading.voice } : {}) });
    void load(host, { language: next });
  };

  // An older Crew on that host answers without the lists.
  const knowsSettings = !!voice && Array.isArray(voice.models);
  const languages = LANGUAGES.some((l) => l.value === language) ? LANGUAGES : [...LANGUAGES, { value: language, label: language }];
  const inUse = voice?.available ? (voice.model ?? null) : null;
  const qualities = knowsSettings ? qualitiesFor(voice.models, language, inUse) : [];
  const current = qualities.find((q) => q.model.file === inUse);
  const fetching = voice?.download;
  const pct = fetching?.total ? Math.floor((fetching.received / fetching.total) * 100) : null;
  // A model put there by hand, or an older choice: said, not offered.
  const other = inUse && !current ? (voice?.models?.find((m) => m.file === inUse)?.name ?? inUse) : "";
  const speaking = voicesFor(voices, language);
  const voiceOptions = [
    { value: "", label: "Browser default" },
    ...speaking.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})${v.localService === false ? " · online" : ""}` })),
  ];
  const missing = voice && !voice.available ? voice.missing.filter((m) => m !== "a whisper model") : [];

  const canListen = knowsSettings && !missing.length;
  const choose = (q: Quality) => {
    if (q.model.file === inUse) return;
    void load(host, q.model.installed ? { model: q.model.file } : { download: q.model.file });
  };

  return (
    <>
      <section className="host-card voice-settings" aria-labelledby="settings-voice">
        <div className="settings-row">
          <span className="settings-text">
            <h2 id="settings-voice">Speaking to Crew</h2>
            <span className="muted small">{canListen ? `${hostName(state, host)} turns your speech into text itself; no recording leaves it.` : "Dictate messages and use voice mode."}</span>
          </span>
          {state.hosts.length > 0 && <HostPicker state={state} value={host} onChange={changeHost} onAddHost={() => actions.go({ page: "hosts" })} />}
        </div>
        {!voice && !problem && <span className="muted small">Asking {hostName(state, host)}…</span>}
        {voice && !knowsSettings && (
          <span className="muted small">{hostName(state, host)} runs an older Crew: update it to choose its voice settings.</span>
        )}
        {missing.length > 0 && (
          <p className="voice-off small">
            {hostName(state, host)} can’t turn speech into text yet. Until it can, Crew uses this browser’s own speech recognition where there is one.
            <span className="muted">To set it up, run scripts/install-whisper.sh there. Missing: {missing.join(" and ")}.</span>
          </p>
        )}
        {canListen && (
          <>
            <div className="settings-row settings-host">
              <span className="settings-text">
                <strong>Language</strong>
                <span className="muted small">{voice.fixed.language ? "YARD_VOICE_LANGUAGE sets the language on this host." : "The language you speak"}</span>
              </span>
              {voice.fixed.language ? (
                <span>{languages.find((l) => l.value === language)?.label}</span>
              ) : (
                <SelectPicker label="Spoken language" value={language} options={languages} onChange={changeLanguage} />
              )}
            </div>
            <div className="voice-quality" role="radiogroup" aria-label="Transcription quality">
              {qualities.map((q) => {
                const here = fetching?.file === q.model.file;
                const failed = voice.downloadError?.file === q.model.file;
                return (
                  <button
                    key={q.id}
                    className="voice-quality-option"
                    role="radio"
                    aria-checked={q.model.file === inUse}
                    aria-label={q.name}
                    disabled={!!voice.fixed.model || (!!fetching && !here)}
                    onClick={() => !here && choose(q)}
                  >
                    <strong>{q.name}</strong>
                    <span className="muted small">{q.hint}</span>
                    <span className={`small ${failed ? "bad" : "muted"}`} role={failed ? "alert" : undefined}>
                      {here ? (pct === null ? "Downloading…" : `Downloading… ${pct}%`) : failed ? "Download failed. Click to try again" : q.model.file === inUse ? "In use" : q.model.installed ? "Ready" : `${size(q.model.sizeMb)} download`}
                    </span>
                    {here && <span className="voice-progress-bar" role="progressbar" aria-label={`Downloading ${q.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} style={{ width: `${pct ?? 0}%` }} />}
                  </button>
                );
              })}
            </div>
            {voice.downloadError && <span className="muted small">{voice.downloadError.error}</span>}
            {voice.fixed.model ? (
              <span className="muted small">YARD_WHISPER_MODEL sets the model on this host.</span>
            ) : (
              other && <span className="muted small">Using {other}, another model on this host. Choosing one above replaces it.</span>
            )}
          </>
        )}
      </section>
      <section className="host-card voice-settings" aria-labelledby="settings-reading">
        <div className="settings-row">
          <span className="settings-text">
            <h2 id="settings-reading">Crew reading to you</h2>
            <span className="muted small">
              {speaking.length ? "The voice that reads answers in voice mode, in this browser." : "This browser has no voices for this language; it reads with its default."}
            </span>
          </span>
          <SelectPicker
            label="Reading voice"
            value={reading.voice && speaking.some((v) => v.voiceURI === reading.voice) ? reading.voice : ""}
            options={voiceOptions}
            onChange={(uri) => changeReading({ ...(reading.lang ? { lang: reading.lang } : {}), ...(uri ? { voice: uri } : {}) })}
          />
        </div>
        {problem && <span className="muted small" role="status">{problem}</span>}
      </section>
    </>
  );
}
