import { useEffect, useRef, useState } from "react";
import { LANGUAGES, loadReading, type Quality, qualitiesFor, type ReadingChoice, saveReading, type VoiceLike, voicesFor } from "@/entities/voice";
import { type Actions, hostName, hostOnline, type State, type VoiceChange } from "@/entities/yard";
import { HostPicker } from "@/features/session-setup";
import type { VoiceInfo } from "@/shared/api";
import { SelectPicker } from "@/shared/ui";

function size(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
}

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
  const [unsaved, setUnsaved] = useState(false);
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
        } catch {}
      }
      if (first === asked.current) void load("local");
    })();
  }, [state.connected]);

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
    setUnsaved(!saveReading(next));
  };
  const language = voice?.language ?? "en";
  const changeLanguage = (next: string) => {
    const keep = reading.voice && voicesFor(voices, next).some((v) => v.voiceURI === reading.voice);
    changeReading({ lang: next, ...(keep ? { voice: reading.voice } : {}) });
    void load(host, { language: next });
  };

  const knowsSettings = !!voice && Array.isArray(voice.models);
  const languages = LANGUAGES.some((l) => l.value === language) ? LANGUAGES : [...LANGUAGES, { value: language, label: language }];
  const inUse = voice?.available ? (voice.model ?? null) : null;
  const qualities = knowsSettings ? qualitiesFor(voice.models, language, inUse) : [];
  const current = qualities.find((q) => q.model.file === inUse);
  const fetching = voice?.download;
  const pct = fetching?.total ? Math.floor((fetching.received / fetching.total) * 100) : null;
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
            <span className="muted small">
              {canListen ? `${hostName(state, host)} turns your speech into text itself; no recording leaves it.` : "Dictate messages and use voice mode."}
            </span>
          </span>
          {state.hosts.length > 0 && <HostPicker state={state} value={host} onChange={changeHost} onAddHost={() => actions.go({ page: "hosts" })} />}
        </div>
        {problem && (
          <span className="muted small" role="status">
            {problem}
          </span>
        )}
        {!voice && !problem && <span className="muted small">Asking {hostName(state, host)}…</span>}
        {voice && !knowsSettings && <span className="muted small">{hostName(state, host)} runs an older Crew: update it to choose its voice settings.</span>}
        {missing.length > 0 && (
          <p className="voice-off small">
            {hostName(state, host)} can’t turn speech into text yet. Until it can, Crew uses this browser’s own speech recognition where there is one.
            <span className="muted">To set it up, run scripts/install-whisper.sh there. Missing: {missing.join(" and ")}.</span>
          </p>
        )}
        {knowsSettings && (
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
        )}
        {canListen && (
          <>
            <div className="voice-quality" role="group" aria-label="Transcription quality">
              {qualities.map((q) => {
                const here = fetching?.file === q.model.file;
                const failed = voice.downloadError?.file === q.model.file;
                return (
                  <button
                    type="button"
                    key={q.id}
                    className="voice-quality-option"
                    aria-pressed={q.model.file === inUse}
                    aria-label={q.name}
                    disabled={!!voice.fixed.model || (!!fetching && !here)}
                    onClick={() => !here && choose(q)}
                  >
                    <strong>{q.name}</strong>
                    <span className="muted small">{q.hint}</span>
                    <span className={`small ${failed ? "bad" : "muted"}`} role={failed ? "alert" : undefined}>
                      {here
                        ? pct === null
                          ? "Downloading…"
                          : `Downloading… ${pct}%`
                        : failed
                          ? "Download failed. Click to try again"
                          : q.model.file === inUse
                            ? "In use"
                            : q.model.installed
                              ? "Ready"
                              : `${size(q.model.sizeMb)} download`}
                    </span>
                    {here && (
                      <span
                        className="voice-progress-bar"
                        role="progressbar"
                        aria-label={`Downloading ${q.name}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct ?? undefined}
                        style={{ width: `${pct ?? 0}%` }}
                      />
                    )}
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
              {speaking.length
                ? "The voice that reads answers in voice mode, in this browser."
                : "This browser has no voices for this language; it reads with its default."}
            </span>
          </span>
          <SelectPicker
            label="Reading voice"
            value={reading.voice && speaking.some((v) => v.voiceURI === reading.voice) ? reading.voice : ""}
            options={voiceOptions}
            onChange={(uri) => changeReading({ ...(reading.lang ? { lang: reading.lang } : {}), ...(uri ? { voice: uri } : {}) })}
          />
        </div>
        {unsaved && (
          <span className="muted small" role="status">
            Could not save the reading voice in this browser.
          </span>
        )}
      </section>
    </>
  );
}
