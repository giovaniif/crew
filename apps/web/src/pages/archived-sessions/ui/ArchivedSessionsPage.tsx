import type { useSeen } from "@/entities/session";
import type { Actions, State } from "@/entities/yard";
import type { SessionMeta } from "@/shared/api";
import { Page } from "@/shared/ui";
import { SessionRow, sessionTrees } from "@/widgets/sidebar";

export function ArchivedSessionsPage({
  state,
  actions,
  seen,
  sessions,
}: {
  state: State;
  actions: Actions;
  seen: ReturnType<typeof useSeen>;
  sessions: SessionMeta[];
}) {
  const { roots, tree } = sessionTrees(sessions, (session) => (
    <SessionRow
      key={session.id}
      state={state}
      actions={actions}
      session={session}
      groups={[]}
      active={false}
      seenAt={seen.seenAt(session.id)}
      unread={seen.isUnread(session.id)}
      onUnread={() => seen.markUnread(session.id)}
      onRead={() => seen.markRead(session.id)}
    />
  ));
  return (
    <Page title="Archived sessions">
      {sessions.length ? (
        <div className="archived-session-list">{roots(sessions).map(tree)}</div>
      ) : (
        <p className="page-empty" role="status">
          No archived sessions.
        </p>
      )}
    </Page>
  );
}
