import { useEffect, useRef, useState } from "react";
import { LANGUAGES, loadReading, modelsFor, type ReadingChoice, saveReading, type VoiceLike, voicesFor } from "@/entities/voice";
import { type Actions, hostName, hostOnline, type State, type VoiceChange } from "@/entities/yard";
import { HostPicker } from "@/features/session-setup";
import type { VoiceInfo } from "@/shared/api";
import { Group, Row, SelectPicker } from "@/shared/ui";

const SUGGESTED = ["Base", "Small", "Large v3 Turbo"];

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
  const [allModels, setAllModels] = useState(false);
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
    if (!saveReading(next)) setProblem("Could not save the reading voice in this browser.");
  };
  const language = voice?.language ?? "en";
  const changeLanguage = (next: string) => {
    const keep = reading.voice && voicesFor(voices, next).some((v) => v.voiceURI === reading.voice);
    changeReading({ lang: next, ...(keep ? { voice: reading.voice } : {}) });
    void load(host, { language: next });
  };

  const knowsSettings = !!voice && Array.isArray(voice.models);
  const languages = LANGUAGES.some((l) => l.value === language) ? LANGUAGES : [...LANGUAGES, { value: language, label: language }];
  const models = knowsSettings ? modelsFor(voice.models, language) : [];
  const hidden = knowsSettings ? voice.models.length - models.length : 0;
  const inUse = voice?.available ? voice.model : null;
  const matters = (file: string) => file === inUse || file === voice?.download?.file || file === voice?.downloadError?.file;
  const short = models.filter((m) => m.installed || matters(m.file) || SUGGESTED.includes(m.name));
  const shown = allModels || !short.length ? models : short;
  const speaking = voicesFor(voices, language);
  const voiceOptions = [
    { value: "", label: "Browser default" },
    ...speaking.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})${v.localService === false ? " · online" : ""}` })),
  ];
  const missing = voice && !voice.available ? voice.missing.filter((m) => m !== "a whisper model") : [];

  const note = !voice
    ? problem
      ? ""
      : `Asking ${hostName(state, host)}…`
    : !knowsSettings
      ? `${hostName(state, host)} runs an older Crew. Update it to choose its voice model and language.`
      : missing.length > 0
        ? `${hostName(state, host)} is missing ${missing.join(" and ")}. Run scripts/install-whisper.sh on it.`
        : "";

  return (
    <>
      <Group title="Dictation" hint="Whisper turns your speech into text on the host you choose.">
        <Row title="Runs on">
          <HostPicker state={state} value={host} onChange={changeHost} onAddHost={() => actions.go({ page: "hosts" })} />
        </Row>
        {knowsSettings && (
          <Row title="You speak" detail={voice.fixed.language ? "Set by YARD_VOICE_LANGUAGE on this host." : undefined}>
            {voice.fixed.language ? (
              <span>{languages.find((l) => l.value === language)?.label}</span>
            ) : (
              <SelectPicker label="Spoken language" value={language} options={languages} onChange={changeLanguage} />
            )}
          </Row>
        )}
        {note && (
          <p className="page-row muted" role="status">
            {note}
          </p>
        )}
      </Group>
      {knowsSettings && models.length > 0 && (
        <Group
          title="Model"
          action={
            short.length > 0 &&
            short.length < models.length && (
              <button type="button" className="btn-text" aria-expanded={allModels} onClick={() => setAllModels(!allModels)}>
                {allModels ? "Show fewer" : `Show all ${models.length}`}
              </button>
            )
          }
          hint={voice.fixed.model ? "Set by YARD_WHISPER_MODEL on this host." : undefined}
          footer={allModels && hidden > 0 ? "English-only models are hidden while you speak another language." : undefined}
        >
          {shown.map((m) => {
            const active = m.file === inUse;
            const fetching = voice.download?.file === m.file ? voice.download : null;
            const failed = voice.downloadError?.file === m.file ? voice.downloadError.error : "";
            return (
              <Row
                key={m.file}
                label={m.name}
                title={m.name}
                detail={[size(m.sizeMb), m.hint, m.englishOnly ? "English only" : null].filter(Boolean).join(" · ")}
                below={
                  failed && (
                    <span className="bad small" role="alert">
                      Download failed: {failed}
                    </span>
                  )
                }
              >
                {fetching ? (
                  <Progress name={m.name} percent={fetching.total ? Math.floor((fetching.received / fetching.total) * 100) : null} />
                ) : active ? (
                  <span className="page-status-ok">In use</span>
                ) : m.installed ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={voice.fixed.model}
                    aria-label={`Use ${m.name}`}
                    onClick={() => void load(host, { model: m.file })}
                  >
                    Use
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={!!voice.download}
                    aria-label={`Download ${m.name}`}
                    onClick={() => void load(host, { download: m.file })}
                  >
                    Download
                  </button>
                )}
              </Row>
            );
          })}
        </Group>
      )}
      <Group title="Reading aloud">
        <Row
          title="Voice"
          detail={speaking.length ? "Reads answers to you in voice mode." : "This browser has no voices for this language, so it reads with its default."}
        >
          <SelectPicker
            label="Reading voice"
            value={reading.voice && speaking.some((v) => v.voiceURI === reading.voice) ? reading.voice : ""}
            options={voiceOptions}
            onChange={(uri) => changeReading({ ...(reading.lang ? { lang: reading.lang } : {}), ...(uri ? { voice: uri } : {}) })}
          />
        </Row>
      </Group>
      {problem && (
        <p className="page-error" role="status">
          {problem}
        </p>
      )}
    </>
  );
}

function Progress({ name, percent }: { name: string; percent: number | null }) {
  return (
    <span
      className="voice-progress"
      role="progressbar"
      aria-label={`Downloading ${name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      <span className="voice-progress-bar" style={{ width: `${percent ?? 0}%` }} />
      <span className="muted small">{percent === null ? "Starting…" : `${percent}%`}</span>
    </span>
  );
}
