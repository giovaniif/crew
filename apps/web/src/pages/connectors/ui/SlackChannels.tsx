import { useEffect, useState } from "react";
import type { Actions } from "@/entities/yard";
import type { SlackChannel, SlackSync } from "@/shared/api";
import { Dialog, Group, Row, Switch } from "@/shared/ui";

export function SlackChannels({ actions, sync, autoImport, onClose }: { actions: Actions; sync: SlackSync | null; autoImport: boolean; onClose(): void }) {
  const [list, setList] = useState<SlackChannel[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    const r = await actions.slackChannels();
    if (r.error) setError(r.error);
    else setList(r.channels ?? []);
  };
  const flip = async (c: SlackChannel) => {
    setBusy(c.id);
    const r = await actions.slackImport(c.id, !c.imported);
    setBusy(null);
    if (r.error) setError(r.error);
    else setList((l) => l?.map((x) => (x.id === c.id ? { ...x, imported: !c.imported } : x)) ?? null);
  };
  const [importing, setImporting] = useState(false);
  const importAll = async () => {
    if (importing || !list) return;
    setImporting(true);
    setError(null);
    for (const c of list.filter((x) => !x.imported)) {
      const r = await actions.slackImport(c.id, true);
      if (r.error) {
        setError(r.error);
        break;
      }
      setList((l) => l?.map((x) => (x.id === c.id ? { ...x, imported: true } : x)) ?? null);
    }
    setImporting(false);
  };
  const [auto, setAuto] = useState(autoImport);
  const [autoBusy, setAutoBusy] = useState(false);
  useEffect(() => setAuto(autoImport), [autoImport]);
  const flipAuto = async () => {
    setAutoBusy(true);
    setError(null);
    const r = await actions.slackAutoImport(!auto);
    setAutoBusy(false);
    if (r.error) setError(r.error);
    else setAuto(!auto);
  };
  const words = query.toLowerCase().trim();
  const shown = (list ?? []).filter((c) => !words || c.name.toLowerCase().includes(words));
  const imported = (list ?? []).filter((c) => c.imported).length;
  useEffect(() => {
    void load();
  }, []);
  return (
    <Dialog
      title="Slack channels"
      detail={list ? `${imported} of ${list.length} imported` : undefined}
      onClose={onClose}
      footer={
        <>
          {list?.some((c) => !c.imported) && (
            <button type="button" className="btn-text" disabled={importing} onClick={() => void importAll()}>
              {importing ? "Importing…" : "Import all"}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <Group>
        <Row title="Import new channels" detail="Channels you join from now on come in by themselves">
          <Switch label="Import new channels automatically" on={auto} disabled={autoBusy} onChange={() => void flipAuto()} />
        </Row>
      </Group>
      {error && (
        <p className="page-error" role="alert">
          {error}
        </p>
      )}
      {!list && !error && <p className="muted">Loading your channels…</p>}
      {list && !list.length && <p className="muted">You are in no channels.</p>}
      {list && list.length > 8 && (
        <input
          className="field"
          type="search"
          aria-label="Search channels"
          placeholder="Search channels"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {shown.length > 0 && (
        <Group>
          {shown.map((c) => (
            <Row
              key={c.id}
              title={c.name}
              detail={[c.private && "Private", c.imported && sync?.channels.includes(c.id) && "Importing its last 60 days"].filter(Boolean).join(" · ")}
            >
              <Switch label={`Import ${c.name}`} on={c.imported} disabled={importing || busy === c.id} onChange={() => void flip(c)} />
            </Row>
          ))}
        </Group>
      )}
      {list && list.length > 0 && !shown.length && <p className="muted">No channel matches.</p>}
    </Dialog>
  );
}
