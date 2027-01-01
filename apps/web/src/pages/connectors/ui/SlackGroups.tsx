import { useEffect, useState } from "react";
import { AgentAvatar } from "@/entities/agent";
import { allowedSummary, SyncBar, slackImportConversations, slackStatus, withoutMateDms } from "@/entities/slack";
import { type Actions, hostName, type State } from "@/entities/yard";
import { SlackSetup, slackConnection } from "@/features/slack-setup";
import type { SlackView } from "@/shared/api";
import { ConfirmButton, Group, HeaderMenu, Icon, MenuAction, Row, SLACK_MARK } from "@/shared/ui";
import { ConnectSlack } from "./ConnectSlack";
import { SlackChannels } from "./SlackChannels";
import { SlackFiles } from "./SlackFiles";

const STATUS_CLASS = { ok: "page-status-ok", bad: "bad", warn: "warn", muted: "muted" };

export function SlackGroups({ state, actions }: { state: State; actions: Actions }) {
  if (!state.slack) return null;
  return (
    <>
      {state.slack.personalInbox && <YourSlack state={state} actions={actions} view={state.slack} />}
      <MatesInSlack state={state} actions={actions} view={state.slack} />
    </>
  );
}

function YourSlack({ state, actions, view }: { state: State; actions: Actions; view: SlackView }) {
  const [connecting, setConnecting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const sync = state.slackSync;
  const from = state.slackFrom;
  const me = from ? (view.hosts?.[from]?.me ?? null) : view.me;
  const status = slackStatus(from ? { ...view, me } : view);
  const ready = me?.step === "ready";
  useEffect(() => {
    if (ready) setConnecting(false);
  }, [ready]);
  const conversations = withoutMateDms(slackImportConversations(state.slackInbox), state.agents, view.agentApps).length;
  const running = !!sync?.running;
  return (
    <Group title="Your Slack" footer={from && `Connected on ${hostName(state, from)}. Disconnect it there.`}>
      <Row
        label="Slack"
        icon={<Icon d={SLACK_MARK} size={16} />}
        title={ready ? "Slack" : "Read and answer Slack here"}
        detail={<span className={status.tone === "bad" ? "bad" : undefined}>{status.line}</span>}
      >
        <span className={`small ${STATUS_CLASS[status.tone]}`} role="status">
          {status.label}
        </span>
        {!ready && !from && (
          <button type="button" className="btn" onClick={() => setConnecting(true)}>
            {me ? "Continue" : "Connect"}
          </button>
        )}
        {!from && me?.state === "error" && (
          <button type="button" className="btn" onClick={() => actions.slack("slack.me.retry")}>
            Retry
          </button>
        )}
        {me && !from && (
          <HeaderMenu label="More for your Slack">
            {(close) => (
              <MenuAction
                confirm="Forget it and delete its app"
                onPick={() => {
                  close();
                  void actions.slackApp("slack.me.remove", {});
                }}
              >
                Disconnect
              </MenuAction>
            )}
          </HeaderMenu>
        )}
      </Row>
      {ready && (
        <>
          <Row
            title="Direct messages"
            detail={
              !running && sync?.error ? (
                <span className="bad" role="alert">
                  The import stopped: {sync.error}
                </span>
              ) : !running && sync?.first && !sync.seen ? (
                <span role="status">
                  {conversations} {conversations === 1 ? "conversation" : "conversations"} synced from the last 60 days
                </span>
              ) : (
                "All of them, new ones too"
              )
            }
          >
            {running && sync && (
              <span className="muted small slack-sync-status" role="status">
                {sync.first ? (sync.total ? `Importing ${sync.done} of ${sync.total}` : "Finding your conversations") : "Catching up"}
                {sync.first && <SyncBar done={sync.done} total={sync.total} />}
              </span>
            )}
            {!running && sync?.error && (
              <button type="button" className="btn" onClick={actions.slackSyncRetry}>
                Try again
              </button>
            )}
            {!running && !sync?.error && sync?.first && !sync.seen && (
              <button type="button" className="btn-text" aria-label="Dismiss import summary" onClick={actions.slackSyncSeen}>
                Dismiss
              </button>
            )}
          </Row>
          <Row title="Channels" detail="Only the ones you choose">
            <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
              Choose channels
            </button>
          </Row>
          <SlackFiles me={me} actions={actions} on={from ? hostName(state, from) : null} />
        </>
      )}
      {connecting && !ready && <ConnectSlack view={view} actions={actions} onClose={() => setConnecting(false)} />}
      {choosing && <SlackChannels actions={actions} sync={sync} autoImport={!!me?.autoImport} onClose={() => setChoosing(false)} />}
    </Group>
  );
}

function MatesInSlack({ state, actions, view }: { state: State; actions: Actions; view: SlackView }) {
  const [editing, setEditing] = useState("");
  const selected = state.agents.find((a) => a.id === editing);
  const mates = state.agents.filter((a) => view.agentApps?.[a.id]?.step === "ready");
  const posting = [
    { key: "here", on: "this Crew", post: view.ownerPost, error: view.ownerPostError },
    ...Object.entries(view.hosts ?? {}).map(([id, h]) => ({ key: id, on: hostName(state, id), post: h.ownerPost, error: h.ownerPostError })),
  ].filter((row) => row.post || row.error);
  return (
    <Group
      title="Mates in Slack"
      action={
        <button type="button" className="btn-text" onClick={() => actions.go({ page: "agents" })}>
          All mates
        </button>
      }
    >
      {mates.map((a) => (
        <Row key={a.id} icon={<AgentAvatar agent={a} size="sm" still />} title={a.name} detail={slackConnection(view.agentApps?.[a.id])}>
          <button type="button" className="btn" aria-label={`Manage access for ${a.name}`} onClick={() => setEditing(a.id)}>
            Manage
          </button>
        </Row>
      ))}
      {!mates.length && <Row title="No mate is in Slack yet" detail="Add one from its own page. People can then @mention it" />}
      {view.allowed.map((p) => (
        <Row key={p.id} title={p.name} detail={`${p.id} · Can request tool use from every mate on this host`}>
          <ConfirmButton confirm="Confirm" label={`Remove ${p.name}`} onConfirm={() => actions.slack("slack.disallow", { user: p.id })}>
            Remove
          </ConfirmButton>
        </Row>
      ))}
      {!view.allowed.length && mates.length > 0 && <Row title="Who can request tool use" detail={allowedSummary(view)} />}
      {posting.map((row) => (
        <Row key={row.key} title={`Prompts to mates on ${row.on}`} detail={row.post ? "Post in Slack as you" : `Post from the mate's app. ${row.error}`} />
      ))}
      {selected && <SlackSetup state={state} actions={actions} agent={selected} onClose={() => setEditing("")} />}
    </Group>
  );
}
