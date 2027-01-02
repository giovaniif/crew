import { useEffect, useRef, useState } from "react";
import {
  CREW_VOICES,
  crewVoice,
  HostReader,
  LANGUAGES,
  loadReading,
  phrasesFor,
  type Quality,
  qualitiesFor,
  type ReadingChoice,
  resumeShared,
  saveReading,
  spokenLanguage,
  type VoiceLike,
  voicesFor,
} from "@/entities/voice";
import { type Actions, hearsLive, hostName, hostOnline, type State, type VoiceChange } from "@/entities/yard";
import { HostPicker } from "@/features/session-setup";
import type { VoiceInfo } from "@/shared/api";
import { Group, Row, SelectPicker } from "@/shared/ui";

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
          if (reply.voice.available || hearsLive(reply.voice)) {
            setHost(id);
            setVoice(reply.voice);
            return;
          }
        } catch {}
      }
      if (first === asked.current) void load("local");
    })();
  }, [state.connected]);

  const live = voice?.live;
  const downloading = voice?.download?.file ?? (live?.download ? "live" : undefined);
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
    const keep = reading.voice?.startsWith("crew:") || voicesFor(voices, next).some((v) => v.voiceURI === reading.voice);
    changeReading({ lang: next, ...(keep ? { voice: reading.voice } : {}), ...(reading.browser ? { browser: true } : {}) });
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

  const speaksLive = hearsLive(voice);
  const covered = language === "auto" || !!live?.languages.includes(language);
  const canListen = speaksLive || (knowsSettings && !missing.length);
  const whisper = knowsSettings && !missing.length && !speaksLive && qualities.length > 0;
  const crew = crewVoice(reading);
  const sample = useRef<HostReader | null>(null);
  useEffect(() => () => sample.current?.hush(), [host, language]);
  const hear = (chosen: number) => {
    sample.current?.hush();
    resumeShared();
    const spoken = spokenLanguage(language);
    sample.current = new HostReader(
      actions.voiceLink(host, language),
      chosen,
      spoken,
      () => {},
      () => setProblem(`${hostName(state, host)} could not play that voice.`),
    );
    sample.current.add(phrasesFor(spoken).sample);
  };
  const pickVoice = (value: string) => {
    const lang = reading.lang ? { lang: reading.lang } : {};
    const own = value.startsWith("crew:");
    changeReading({ ...lang, ...(value ? { voice: value } : {}), ...(speaksLive && !own ? { browser: true } : {}) });
    if (own) hear(Number(value.slice(5)));
  };
  const choose = (q: Quality) => {
    void load(host, q.model.installed ? { model: q.model.file } : { download: q.model.file });
  };

  const note = !voice
    ? problem
      ? ""
      : `Asking ${hostName(state, host)}…`
    : !knowsSettings
      ? `${hostName(state, host)} runs an older Crew. Update it to choose its voice settings.`
      : "";

  return (
    <>
      <Group
        title="Speaking to Crew"
        hint={canListen ? `${hostName(state, host)} turns your speech into text itself. No recording leaves it.` : "Dictate messages and use voice mode."}
      >
        {state.hosts.length > 0 && (
          <Row title="Runs on">
            <HostPicker state={state} value={host} onChange={changeHost} onAddHost={() => actions.go({ page: "hosts" })} />
          </Row>
        )}
        {knowsSettings && (
          <Row title="Language" detail={voice.fixed.language ? "YARD_VOICE_LANGUAGE sets the language on this host." : undefined}>
            {voice.fixed.language ? (
              <span>{languages.find((l) => l.value === language)?.label}</span>
            ) : (
              <SelectPicker label="Spoken language" value={language} options={languages} onChange={changeLanguage} />
            )}
          </Row>
        )}
        {missing.length > 0 && !live?.installed && (
          <p className="page-row muted">
            {hostName(state, host)} can’t turn speech into text yet, so Crew uses this browser’s own speech recognition where there is one.
            {live ? " Download live voice below." : ` To set it up, run scripts/install-whisper.sh there. Missing: ${missing.join(" and ")}.`}
          </p>
        )}
        {(note || problem) && (
          <p className={problem ? "page-row bad" : "page-row muted"} role="status">
            {problem || note}
          </p>
        )}
        {live && (
          <Row
            label="Live voice"
            title="Live voice"
            detail={
              !covered
                ? "Doesn’t know this language yet."
                : live.installed
                  ? "Words appear as you speak, and answers are read as they are written."
                  : `Words appear as you speak, and answers are read in a natural voice. ${size(live.sizeMb)} download`
            }
            below={
              live.error && (
                <span className="bad small" role="alert">
                  Download failed: {live.error}
                </span>
              )
            }
          >
            {live.download ? (
              <Progress name="Live voice" percent={live.download.total ? Math.floor((live.download.received / live.download.total) * 100) : null} />
            ) : live.installed ? (
              covered && <span className="page-status-ok">In use</span>
            ) : (
              <button type="button" className="btn" aria-label="Download Live voice" onClick={() => void load(host, { download: "live" })}>
                Download
              </button>
            )}
          </Row>
        )}
      </Group>
      {whisper && voice && (
        <Group
          title="Transcription quality"
          footer={
            voice.fixed.model
              ? "YARD_WHISPER_MODEL sets the model on this host."
              : other
                ? `Using ${other}, another model on this host. Choosing one above replaces it.`
                : undefined
          }
        >
          {qualities.map((q) => {
            const here = fetching?.file === q.model.file;
            const failed = voice.downloadError?.file === q.model.file ? voice.downloadError.error : "";
            const on = q.model.file === inUse;
            return (
              <Row
                key={q.id}
                label={q.name}
                title={q.name}
                detail={on || q.model.installed ? q.hint : `${q.hint} · ${size(q.model.sizeMb)} download`}
                below={
                  failed && (
                    <span className="bad small" role="alert">
                      Download failed: {failed}
                    </span>
                  )
                }
              >
                {here ? (
                  <Progress name={q.name} percent={pct} />
                ) : on ? (
                  <span className="page-status-ok">In use</span>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={!!voice.fixed.model || !!fetching}
                    aria-label={`${q.model.installed ? "Use" : "Download"} ${q.name}`}
                    onClick={() => choose(q)}
                  >
                    {q.model.installed ? "Use" : "Download"}
                  </button>
                )}
              </Row>
            );
          })}
        </Group>
      )}
      <Group title="Crew reading to you">
        <Row
          title="Voice"
          detail={
            speaksLive && crew !== null
              ? "Reads answers in voice mode. Crew’s voices are made on the host."
              : speaking.length
                ? "Reads answers in voice mode, in this browser."
                : "This browser has no voices for this language, so it reads with its default."
          }
          below={
            unsaved && (
              <span className="bad small" role="status">
                Could not save the reading voice in this browser.
              </span>
            )
          }
        >
          {speaksLive && crew !== null && (
            <button type="button" className="btn" onClick={() => hear(crew)}>
              Listen
            </button>
          )}
          <SelectPicker
            label="Reading voice"
            value={speaksLive && crew !== null ? `crew:${crew}` : reading.voice && speaking.some((v) => v.voiceURI === reading.voice) ? reading.voice : ""}
            options={speaksLive ? [...CREW_VOICES, ...voiceOptions] : voiceOptions}
            onChange={pickVoice}
          />
        </Row>
      </Group>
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
