//! The owner's own Slack, kept in `yard.db`: every direct message and group
//! DM (new ones too), and the channels he imports in the sidebar, as read
//! through his user token. Live messages from other channels feed Threads.
//!
//! - **Channels** (`slack.inbox.channels`: those he is in, from
//!   `users.conversations`; `slack.inbox.import { channel, on }`): an imported
//!   channel is loaded like a DM (60 days, then live) and listed with them;
//!   one turned off leaves the sidebar unless opened from Threads. Its read
//!   mark stays here: marking a channel read in Slack takes `channels:write`,
//!   which can also make and archive channels, and his app does not ask for it.
//!
//! - **Sync** (`sync`), in the background when his connection says hello the
//!   first time in this process, and again after a connection that dropped
//!   (not after Slack's routine `disconnect` refresh, which would refetch every
//!   DM every few hours): `users.conversations` lists his DMs and group DMs;
//!   one not loaded yet gets its last 60 days (`conversations.history`,
//!   `oldest`), and its read mark from `conversations.info` when it had any;
//!   one already loaded catches up from its newest stored message. One
//!   conversation at a time: the Web API client waits out rate limits.
//! - **Live** (`on_event`): his user events. A message in a DM or group DM is
//!   stored, an unknown conversation (someone new wrote) looked up first;
//!   channel messages feed Threads even when not imported into the sidebar.
//!   An edit (`message_changed`) replaces the text, a deletion marks it
//!   deleted, a thread reply counts on its parent, reactions are kept per message.
//! - **Reading** (`handle`): `slack.inbox.list`, `slack.inbox.messages`
//!   (a page of the newest top-level messages, `before` a ts for older ones,
//!   fetched from Slack when the stored ones run out; `thread` a thread,
//!   fetched fresh), `slack.inbox.threads` and `slack.inbox.openThread`,
//!   `slack.inbox.read` (his read mark, here and in Slack:
//!   `conversations.mark`). Changes are broadcast as `slack.inbox` (the list)
//!   and `slack.inbox.message` (one message, new or changed).
//! - **Replying, as him** (`slack.inbox.send { text, thread? }`:
//!   `chat.postMessage` with his user token; `&`, `<` and `>` escaped, so
//!   what he types is never read as a mention or a link markup;
//!   `slack.inbox.react { ts, name, add }`: `reactions.add`/`remove`). The
//!   message Slack answers with is stored and broadcast at once; its event,
//!   when it comes, changes nothing.
//!
//! Texts are kept as Slack sent them (mrkdwn); the page turns them into React
//! elements, never HTML. Names of the people a message is from or mentions
//! travel with it (`users`).

use std::{
    collections::VecDeque,
    path::Path,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
    time::Duration,
};

use anyhow::{Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use super::{Me, MyApp};
use crate::state::{now_ms, App};

/// How far back a conversation is loaded the first time.
const HISTORY_DAYS: u64 = 60;
/// Messages per page in the view.
const PAGE: usize = 50;
/// How often Slack is asked for his read marks (`follow_reads`), and of how
/// many conversations at most each time.
const READ_CHECK_MS: u64 = 30_000;
const READ_CHECK_MOST: usize = 20;

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS slack_conversations (
        team TEXT NOT NULL,
        id TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        peer TEXT NOT NULL DEFAULT '',
        last_ts TEXT NOT NULL DEFAULT '',
        last_read TEXT NOT NULL DEFAULT '',
        synced INTEGER NOT NULL DEFAULT 0,
        complete INTEGER NOT NULL DEFAULT 0,
        imported INTEGER NOT NULL DEFAULT 0,
        favorite INTEGER NOT NULL DEFAULT 0,
        opened INTEGER NOT NULL DEFAULT 0,
        filed INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (team, id)
    );
    CREATE TABLE IF NOT EXISTS slack_messages (
        team TEXT NOT NULL,
        channel TEXT NOT NULL,
        ts TEXT NOT NULL,
        thread_ts TEXT NOT NULL DEFAULT '',
        user TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL DEFAULT '',
        subtype TEXT NOT NULL DEFAULT '',
        edited INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0,
        reply_count INTEGER NOT NULL DEFAULT 0,
        reactions TEXT NOT NULL DEFAULT '[]',
        files TEXT NOT NULL DEFAULT '[]',
        icon TEXT NOT NULL DEFAULT '',
        attachments TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (team, channel, ts)
    );
    CREATE INDEX IF NOT EXISTS slack_messages_thread ON slack_messages (team, channel, thread_ts, ts);
    CREATE TABLE IF NOT EXISTS slack_users (
        team TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        image TEXT,
        bot INTEGER NOT NULL DEFAULT 0,
        gone INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (team, id)
    );
";

/// How the background loading goes: what the card, the sidebar and the first
/// import's dialog show (`slack.inbox.sync`, `slackSync` in the snapshot).
#[derive(Default, Clone)]
struct Progress {
    running: bool,
    /// Most of his conversations load for the first time: the import he
    /// watches, not a catch-up after a dropped connection.
    first: bool,
    /// A window closed the first import's dialog.
    seen: bool,
    done: usize,
    total: usize,
    /// The conversation loading now, by name.
    current: String,
    error: Option<String>,
    /// Channels whose first 60 days load (`slack.inbox.import`).
    channels: Vec<String>,
}

impl Progress {
    fn view(&self) -> Value {
        json!({ "running": self.running, "first": self.first, "seen": self.seen, "done": self.done, "total": self.total, "current": self.current, "error": self.error, "channels": self.channels })
    }
}

pub struct Inbox {
    db: Mutex<Option<Connection>>,
    /// A sync runs; another waits for the next hello.
    syncing: AtomicBool,
    /// The next hello of his connection syncs (set at start and after a drop).
    pub(super) due: AtomicBool,
    /// Asks for the list to be broadcast (coalesced).
    changed: Mutex<Option<mpsc::UnboundedSender<()>>>,
    progress: Mutex<Progress>,
    /// App identities supplied by linked hosts before they post as the owner.
    publishers: Mutex<VecDeque<Publisher>>,
}

impl Inbox {
    pub fn open(dir: &Path) -> Inbox {
        let db = (|| -> Result<Connection> {
            std::fs::create_dir_all(dir)?;
            let conn = Connection::open(dir.join("yard.db"))?;
            conn.busy_timeout(Duration::from_secs(5))?;
            conn.execute_batch("PRAGMA journal_mode = WAL;")?;
            conn.execute_batch(SCHEMA)?;
            // The channels he was already in when auto-import was turned on, and
            // every one found since: only one missing here is new to him.
            conn.execute_batch("CREATE TABLE IF NOT EXISTS slack_known_channels (team TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (team, id));")?;
            // Tables made before channels could be imported.
            let _ = conn.execute_batch("ALTER TABLE slack_conversations ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;");
            // And before favorites, people's pictures and attachments.
            for sql in [
                "ALTER TABLE slack_conversations ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;",
                "ALTER TABLE slack_conversations ADD COLUMN opened INTEGER NOT NULL DEFAULT 0;",
                "ALTER TABLE slack_users ADD COLUMN image TEXT;",
                "ALTER TABLE slack_users ADD COLUMN bot INTEGER NOT NULL DEFAULT 0;",
                "ALTER TABLE slack_users ADD COLUMN gone INTEGER NOT NULL DEFAULT 0;",
                "ALTER TABLE slack_messages ADD COLUMN icon TEXT NOT NULL DEFAULT '';",
            ] {
                let _ = conn.execute_batch(sql);
            }
            // Messages kept before attachments were had them flattened into
            // their text: every conversation loads its 60 days again, once.
            if conn.execute_batch("ALTER TABLE slack_messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';").is_ok() {
                let _ = conn.execute_batch("UPDATE slack_conversations SET synced = 0;");
            }
            // And before files could be shown: the same, once, so the files
            // of messages already kept can be fetched (`filed` marks it done).
            if conn.execute_batch("ALTER TABLE slack_conversations ADD COLUMN filed INTEGER NOT NULL DEFAULT 1;").is_ok() {
                let _ = conn.execute_batch("UPDATE slack_conversations SET synced = 0;");
            }
            Ok(conn)
        })();
        let db = match db {
            Ok(c) => Some(c),
            Err(e) => {
                eprintln!("yardd: the Slack inbox cannot use yard.db: {e:#}");
                None
            }
        };
        Inbox { db: Mutex::new(db), syncing: AtomicBool::new(false), due: AtomicBool::new(true), changed: Mutex::new(None), progress: Mutex::new(Progress::default()), publishers: Mutex::default() }
    }

    fn with<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Option<T> {
        let db = self.db.lock().unwrap();
        let conn = db.as_ref()?;
        match f(conn) {
            Ok(v) => Some(v),
            Err(e) => {
                eprintln!("yardd: slack inbox: {e}");
                None
            }
        }
    }

    fn touched(&self) {
        if let Some(tx) = self.changed.lock().unwrap().as_ref() {
            let _ = tx.send(());
        }
    }

    /// Sidebar conversations with messages, plus opened (not imported)
    /// channels whose page a Threads entry reached, newest first.
    pub fn list(&self, me: &str) -> Value {
        let rows = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT team, id, kind, name, peer, last_ts, last_read,
                   (SELECT COUNT(*) FROM slack_messages m WHERE m.team = v.team AND m.channel = v.id AND m.ts > v.last_read
                      AND m.user != ?1 AND m.deleted = 0 AND (m.thread_ts = '' OR m.thread_ts = m.ts OR m.subtype = 'thread_broadcast')),
                   favorite, imported, opened, COALESCE((SELECT image FROM slack_users u WHERE u.team = v.team AND u.id = v.peer), ''),
                   (SELECT COUNT(*) FROM slack_messages m WHERE m.team = v.team AND m.channel = v.id AND m.ts > v.last_read
                      AND m.user != ?1 AND m.deleted = 0 AND (m.thread_ts = '' OR m.thread_ts = m.ts OR m.subtype = 'thread_broadcast')
                      AND (instr(m.text, '<@' || ?1 || '>') > 0 OR instr(m.text, '<@' || ?1 || '|') > 0 OR instr(m.text, '<!channel') > 0 OR instr(m.text, '<!here') > 0 OR instr(m.text, '<!everyone') > 0))
                 FROM slack_conversations v
                 WHERE (last_ts != '' OR opened = 1)
                   AND (v.kind IN ('im', 'mpim') OR v.imported = 1 OR v.opened = 1 OR v.favorite = 1)
                 ORDER BY last_ts DESC",
            )?;
            let rows = stmt.query_map([me], |r| {
                Ok(json!({
                    "team": r.get::<_, String>(0)?,
                    "id": r.get::<_, String>(1)?,
                    "kind": r.get::<_, String>(2)?,
                    "name": r.get::<_, String>(3)?,
                    "peer": r.get::<_, String>(4)?,
                    "lastTs": r.get::<_, String>(5)?,
                    "lastRead": r.get::<_, String>(6)?,
                    "unread": r.get::<_, i64>(7)?,
                    "favorite": r.get::<_, i64>(8)? != 0,
                    "imported": r.get::<_, i64>(9)? != 0,
                    "opened": r.get::<_, i64>(10)? != 0,
                    "face": r.get::<_, String>(11)?,
                    // The unread ones that mention him (or @channel, @here,
                    // @everyone): a channel's badge counts these only, as
                    // Slack's does; its other unread messages just bold it.
                    "mentions": r.get::<_, i64>(12)?,
                }))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
        });
        let mut list = rows.unwrap_or_default();
        for v in &mut list {
            let (team, id) = (v["team"].as_str().unwrap_or("").to_string(), v["id"].as_str().unwrap_or("").to_string());
            if let Some((user, text, deleted, username, attachments)) = self.with(|c| {
                c.query_row(
                    "SELECT user, text, deleted, username, attachments FROM slack_messages WHERE team = ?1 AND channel = ?2 AND (thread_ts = '' OR thread_ts = ts OR subtype = 'thread_broadcast') ORDER BY ts DESC LIMIT 1",
                    params![team, id],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? != 0, r.get::<_, String>(3)?, r.get::<_, String>(4)?)),
                )
                .optional()
            })
            .flatten()
            {
                // A message that is only an attachment (an alert, say) reads as its title.
                let text = if text.is_empty() { attachment_line(&attachments) } else { text };
                v["preview"] = json!(if deleted { String::new() } else { preview(&text) });
                v["previewFrom"] = json!(self.name_of(&team, &user).unwrap_or(if username.is_empty() { user } else { username }));
            }
        }
        Value::Array(list)
    }

    fn name_of(&self, team: &str, user: &str) -> Option<String> {
        self.with(|c| c.query_row("SELECT name FROM slack_users WHERE team = ?1 AND id = ?2", params![team, user], |r| r.get::<_, String>(0)).optional()).flatten()
    }

    fn face_of(&self, team: &str, user: &str) -> Option<String> {
        self.with(|c| c.query_row("SELECT image FROM slack_users WHERE team = ?1 AND id = ?2", params![team, user], |r| r.get::<_, String>(0)).optional()).flatten().filter(|s| !s.is_empty())
    }

    fn search(&self, team: &str, query: &str) -> Result<Vec<Value>> {
        let words: Vec<_> = query.split_whitespace().take(12).collect();
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let words = json!(words).to_string();
        self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT m.channel, v.name, COALESCE(NULLIF(m.thread_ts, ''), m.ts), m.ts,
                        m.text, m.attachments, COALESCE(NULLIF(m.username, ''), u.name, '')
                 FROM slack_messages m
                 JOIN slack_conversations v ON v.team = m.team AND v.id = m.channel
                 LEFT JOIN slack_users u ON u.team = m.team AND u.id = m.user
                 WHERE m.team = ?1 AND m.deleted = 0 AND NOT EXISTS (
                    SELECT 1 FROM json_each(?2) word
                    WHERE instr(lower(m.text || ' ' || m.attachments || ' ' || v.name || ' ' ||
                                      COALESCE(u.name, '') || ' ' || m.username), lower(word.value)) = 0
                 )
                 ORDER BY m.ts DESC, m.channel LIMIT 20",
            )?;
            let rows = stmt.query_map(params![team, words], |r| {
                let text: String = r.get(4)?;
                let text = if text.is_empty() { attachment_line(&r.get::<_, String>(5)?) } else { text };
                Ok(json!({
                    "team": team,
                    "channel": r.get::<_, String>(0)?,
                    "conversation": r.get::<_, String>(1)?,
                    "thread": r.get::<_, String>(2)?,
                    "latest": r.get::<_, String>(3)?,
                    "preview": if text.is_empty() { "Slack message".into() } else { preview(&text) },
                    "author": r.get::<_, String>(6)?,
                }))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
        }).context("Could not search Slack messages.")
    }

    /// Threads and mentions in the connected inbox, including channels that
    /// are not in the sidebar, ordered by the latest cached activity.
    fn threads(&self, team: &str, me: &str, offset: u64) -> Result<Vec<Value>> {
        let mut rows = self.with(|c| {
            let mut stmt = c.prepare(
                "WITH activity AS (
                    SELECT channel, CASE WHEN thread_ts = '' THEN ts ELSE thread_ts END AS root,
                           ts, reply_count, thread_ts,
                           CASE WHEN user != ?2 AND (instr(text, '<@' || ?2 || '>') > 0
                               OR instr(text, '<@' || ?2 || '|') > 0
                               OR instr(attachments, '<@' || ?2 || '>') > 0
                               OR instr(attachments, '<@' || ?2 || '|') > 0
                               OR instr(text, '<!channel') > 0 OR instr(text, '<!here') > 0
                               OR instr(text, '<!everyone') > 0) THEN ts END AS mention
                    FROM slack_messages WHERE team = ?1 AND deleted = 0
                ), threads AS (
                    SELECT channel, root, MAX(ts) AS latest, MAX(mention) AS mention
                    FROM activity
                    WHERE reply_count > 0 OR (thread_ts != '' AND thread_ts != ts) OR mention IS NOT NULL
                    GROUP BY channel, root
                )
                SELECT t.channel, v.name, t.root, t.latest, t.mention, m.text, m.attachments, m.reply_count, m.user, m.username, m.icon
                FROM threads t JOIN slack_conversations v ON v.team = ?1 AND v.id = t.channel
                JOIN slack_messages m ON m.team = ?1 AND m.channel = t.channel AND m.ts = COALESCE(
                    (SELECT p.ts FROM slack_messages p WHERE p.team = ?1 AND p.channel = t.channel
                        AND p.ts = t.root AND p.deleted = 0), t.latest)
                ORDER BY t.latest DESC, t.channel DESC, t.root DESC LIMIT ?3 OFFSET ?4",
            )?;
            let rows = stmt.query_map(params![team, me, PAGE as i64 + 1, offset], |r| {
                let text: String = r.get(5)?;
                let text = if text.is_empty() { attachment_line(&r.get::<_, String>(6)?) } else { text };
                Ok(json!({
                    "team": team,
                    "channel": r.get::<_, String>(0)?,
                    "conversation": r.get::<_, String>(1)?,
                    "thread": r.get::<_, String>(2)?,
                    "latest": r.get::<_, String>(3)?,
                    "mention": r.get::<_, Option<String>>(4)?,
                    "preview": preview(&text),
                    "previewRaw": super::clip_line(&text, 300),
                    "replies": r.get::<_, i64>(7)?,
                    "authorId": r.get::<_, String>(8)?,
                    "author": r.get::<_, String>(9)?,
                    "face": r.get::<_, String>(10)?,
                }))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
        }).context("Could not read Slack threads.")?;
        for entry in &mut rows {
            let id = entry["authorId"].as_str().unwrap_or("").to_string();
            let name = self.name_of(team, &id);
            if entry["author"].as_str().unwrap_or("").is_empty() {
                entry["author"] = json!(name.clone().unwrap_or_else(|| if id.is_empty() { "Someone".into() } else { id.clone() }));
            }
            if entry["face"].as_str().unwrap_or("").is_empty() {
                entry["face"] = json!(self.face_of(team, &id).unwrap_or_default());
            }
            let mut users = serde_json::Map::new();
            for user in mentions(entry["previewRaw"].as_str().unwrap_or("")) {
                if let Some(name) = self.name_of(team, &user) {
                    users.insert(user, json!(name));
                }
            }
            if let (false, Some(name)) = (id.is_empty(), name) {
                users.insert(id, json!(name));
            }
            entry["users"] = Value::Object(users);
        }
        Ok(rows)
    }

    fn conversation(&self, team: &str, id: &str) -> Option<(String, String, bool, bool)> {
        self.with(|c| {
            c.query_row("SELECT kind, last_ts, synced, complete FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? != 0, r.get::<_, i64>(3)? != 0))
            })
            .optional()
        })
        .flatten()
    }

    fn put_conversation(&self, team: &str, id: &str, kind: &str, name: &str, peer: &str) {
        self.with(|c| {
            c.execute(
                "INSERT INTO slack_conversations (team, id, kind, name, peer) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (team, id) DO UPDATE SET kind = excluded.kind,
                   name = CASE WHEN excluded.name != '' THEN excluded.name ELSE name END,
                   peer = CASE WHEN excluded.peer != '' THEN excluded.peer ELSE peer END",
                params![team, id, kind, name, peer],
            )
        });
    }

    fn imported(&self, team: &str, id: &str) -> bool {
        self.with(|c| c.query_row("SELECT imported FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, id], |r| r.get::<_, i64>(0)).optional())
            .flatten()
            .is_some_and(|v| v != 0)
    }

    fn know_channel(&self, team: &str, id: &str) {
        self.with(|c| c.execute("INSERT OR IGNORE INTO slack_known_channels (team, id) VALUES (?1, ?2)", params![team, id]));
    }

    fn known_channel(&self, team: &str, id: &str) -> bool {
        self.with(|c| c.query_row("SELECT 1 FROM slack_known_channels WHERE team = ?1 AND id = ?2", params![team, id], |_| Ok(())).optional())
            .flatten()
            .is_some()
    }

    fn opened(&self, team: &str, id: &str) -> bool {
        self.with(|c| c.query_row("SELECT opened FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, id], |r| r.get::<_, i64>(0)).optional())
            .flatten()
            .is_some_and(|v| v != 0)
    }

    /// Whether a person's picture was asked for already (some have none).
    fn face_known(&self, team: &str, user: &str) -> bool {
        self.with(|c| c.query_row("SELECT image IS NOT NULL FROM slack_users WHERE team = ?1 AND id = ?2", params![team, user], |r| r.get::<_, bool>(0)).optional())
            .flatten()
            .unwrap_or(false)
    }

    fn put_user(&self, team: &str, id: &str, name: &str, image: &str, bot: bool, gone: bool) {
        self.with(|c| {
            c.execute(
                "INSERT INTO slack_users (team, id, name, image, bot, gone) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (team, id) DO UPDATE SET name = excluded.name, image = excluded.image, bot = excluded.bot, gone = excluded.gone",
                params![team, id, name, image, bot as i64, gone as i64],
            )
        });
    }

    /// A user as Slack describes one (`users.info`, `users.list`).
    fn put_member(&self, team: &str, u: &Value) {
        let Some(id) = u["id"].as_str() else { return };
        let name = [&u["profile"]["display_name"], &u["real_name"], &u["profile"]["real_name"], &u["name"]]
            .iter()
            .find_map(|n| n.as_str().map(str::trim).filter(|n| !n.is_empty()))
            .unwrap_or(id);
        let image = face_url(u["profile"]["image_72"].as_str().or(u["profile"]["image_48"].as_str()).unwrap_or(""));
        self.put_user(team, id, name, &image, u["is_bot"] == true || u["is_app_user"] == true || id == "USLACKBOT", u["deleted"] == true);
    }

    /// The people he can mention: everyone in the workspace Slack listed,
    /// apps and people who left aside.
    fn people(&self, team: &str, me: &str) -> Vec<Value> {
        self.with(|c| {
            let mut stmt = c.prepare("SELECT id, name, COALESCE(image, '') FROM slack_users WHERE team = ?1 AND bot = 0 AND gone = 0 AND id != ?2 ORDER BY name COLLATE NOCASE LIMIT 5000")?;
            let rows = stmt.query_map(params![team, me], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "face": r.get::<_, String>(2)? })))?.collect::<rusqlite::Result<Vec<_>>>();
            rows
        })
        .unwrap_or_default()
    }

    /// The conversations with something unread here, newest first.
    fn unread(&self, team: &str, me: &str) -> Vec<(String, String)> {
        self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT id, last_read FROM slack_conversations v WHERE team = ?1
                   AND (v.kind IN ('im', 'mpim') OR v.imported = 1 OR v.favorite = 1)
                   AND EXISTS (
                   SELECT 1 FROM slack_messages m WHERE m.team = v.team AND m.channel = v.id AND m.ts > v.last_read
                     AND m.user != ?2 AND m.deleted = 0 AND (m.thread_ts = '' OR m.thread_ts = m.ts OR m.subtype = 'thread_broadcast'))
                 ORDER BY last_ts DESC LIMIT ?3",
            )?;
            let rows = stmt.query_map(params![team, me, READ_CHECK_MOST as i64], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<rusqlite::Result<Vec<_>>>();
            rows
        })
        .unwrap_or_default()
    }

    fn conversation_name(&self, team: &str, id: &str) -> String {
        self.with(|c| c.query_row("SELECT name FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, id], |r| r.get::<_, String>(0)).optional()).flatten().unwrap_or_default()
    }

    /// Stores one message as Slack sent it. `live`: it just happened (an
    /// event, or his own post), so a reply not seen before is one more on its
    /// parent; one loaded from history was already in the parent's count.
    fn put_message(&self, team: &str, channel: &str, m: &Value, live: bool) {
        let Some(ts) = m["ts"].as_str() else { return };
        let thread = m["thread_ts"].as_str().unwrap_or("");
        // Attachments are kept as they are, to be drawn as Slack draws them;
        // a message with neither text nor one reads from its blocks.
        let attached = attachments(m);
        let text = match m["text"].as_str().unwrap_or("") {
            "" if attached.is_empty() => super::message_text(m),
            t => t.to_string(),
        };
        // An app's own picture travels with its message.
        let icon = face_url(
            [&m["bot_profile"]["icons"]["image_72"], &m["bot_profile"]["icons"]["image_48"], &m["icons"]["image_72"], &m["icons"]["image_64"], &m["icons"]["image_48"]]
                .iter()
                .find_map(|v| v.as_str())
                .unwrap_or(""),
        );
        let files: Vec<Value> = m["files"].as_array().into_iter().flatten()
            .map(stored_file).collect();
        let reactions: Vec<Value> = m["reactions"].as_array().map(|r| r.iter().map(|r| json!({ "name": r["name"], "users": r["users"] })).collect()).unwrap_or_default();
        let username = m["user_profile"]["display_name"].as_str().filter(|s| !s.is_empty()).or(m["username"].as_str()).or(m["bot_profile"]["name"].as_str()).unwrap_or("");
        self.with(|c| {
            let new = c.query_row("SELECT 1 FROM slack_messages WHERE team = ?1 AND channel = ?2 AND ts = ?3", params![team, channel, ts], |_| Ok(())).optional()?.is_none();
            c.execute(
                "INSERT INTO slack_messages (team, channel, ts, thread_ts, user, username, text, subtype, edited, reply_count, reactions, files, icon, attachments)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                 ON CONFLICT (team, channel, ts) DO UPDATE SET thread_ts = excluded.thread_ts, user = excluded.user, username = excluded.username,
                   text = excluded.text, subtype = excluded.subtype, edited = excluded.edited,
                   reply_count = MAX(reply_count, excluded.reply_count), reactions = excluded.reactions, files = excluded.files,
                   icon = excluded.icon, attachments = excluded.attachments",
                params![
                    team,
                    channel,
                    ts,
                    thread,
                    m["user"].as_str().or(m["bot_id"].as_str()).unwrap_or(""),
                    username,
                    text,
                    m["subtype"].as_str().unwrap_or(""),
                    m["edited"].is_object() as i64,
                    m["reply_count"].as_i64().unwrap_or(0),
                    Value::Array(reactions).to_string(),
                    Value::Array(files).to_string(),
                    icon,
                    Value::Array(attached).to_string(),
                ],
            )?;
            // A new live reply is one more on its parent (whose count came
            // from Slack, with replies not kept here), and never fewer than
            // the replies kept.
            if !thread.is_empty() && thread != ts {
                c.execute(
                    "UPDATE slack_messages SET reply_count = MAX(reply_count + ?4, (SELECT COUNT(*) FROM slack_messages WHERE team = ?1 AND channel = ?2 AND thread_ts = ?3 AND ts != ?3))
                     WHERE team = ?1 AND channel = ?2 AND ts = ?3",
                    params![team, channel, thread, (new && live) as i64],
                )?;
            }
            let top = thread.is_empty() || thread == ts || m["subtype"] == "thread_broadcast";
            if top {
                c.execute("UPDATE slack_conversations SET last_ts = ?3 WHERE team = ?1 AND id = ?2 AND last_ts < ?3", params![team, channel, ts])?;
            }
            Ok(())
        });
    }

    fn message(&self, team: &str, channel: &str, ts: &str) -> Option<Value> {
        self.with(|c| c.query_row(&format!("{SELECT} WHERE team = ?1 AND channel = ?2 AND ts = ?3"), params![team, channel, ts], row).optional()).flatten()
    }

    /// The names a list of messages needs, and those people's pictures:
    /// their authors, the people they mention, and who reacted.
    fn users_for(&self, team: &str, messages: &[Value]) -> (Value, Value) {
        let mut ids: Vec<String> = Vec::new();
        for m in messages {
            if let Some(u) = m["user"].as_str() {
                ids.push(u.to_string());
            }
            ids.extend(mentions(m["text"].as_str().unwrap_or("")));
            for a in m["attachments"].as_array().into_iter().flatten() {
                for k in ["pretext", "text"] {
                    ids.extend(mentions(a[k].as_str().unwrap_or("")));
                }
            }
            for r in m["reactions"].as_array().into_iter().flatten() {
                ids.extend(r["users"].as_array().into_iter().flatten().filter_map(|u| u.as_str().map(str::to_string)));
            }
        }
        ids.sort();
        ids.dedup();
        let (mut names, mut faces) = (serde_json::Map::new(), serde_json::Map::new());
        for id in ids {
            let Some((name, image)) = self
                .with(|c| c.query_row("SELECT name, COALESCE(image, '') FROM slack_users WHERE team = ?1 AND id = ?2", params![team, id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional())
                .flatten()
            else {
                continue;
            };
            if !image.is_empty() {
                faces.insert(id.clone(), json!(image));
            }
            names.insert(id, json!(name));
        }
        (Value::Object(names), Value::Object(faces))
    }
}

const SELECT: &str = "SELECT ts, thread_ts, user, username, text, subtype, edited, deleted, reply_count, reactions, files, icon, attachments, team, channel FROM slack_messages";

fn row(r: &rusqlite::Row) -> rusqlite::Result<Value> {
    let ts: String = r.get(0)?;
    let thread: String = r.get(1)?;
    let deleted = r.get::<_, i64>(7)? != 0;
    let files = if deleted { json!([]) } else { public_files(&r.get::<_, String>(10)?, &r.get::<_, String>(13)?, &r.get::<_, String>(14)?) };
    let mut v = json!({
        "ts": ts,
        "user": r.get::<_, String>(2)?,
        "text": if deleted { String::new() } else { r.get::<_, String>(4)? },
        "edited": r.get::<_, i64>(6)? != 0,
        "deleted": deleted,
        "replyCount": r.get::<_, i64>(8)?,
        "reactions": serde_json::from_str::<Value>(&r.get::<_, String>(9)?).unwrap_or(json!([])),
        "files": files,
    });
    if !thread.is_empty() && thread != ts {
        v["threadTs"] = json!(thread);
    }
    let username: String = r.get(3)?;
    if !username.is_empty() {
        v["username"] = json!(username);
    }
    let subtype: String = r.get(5)?;
    if !subtype.is_empty() {
        v["subtype"] = json!(subtype);
    }
    let icon: String = r.get(11)?;
    if !icon.is_empty() {
        v["icon"] = json!(icon);
    }
    let attached = serde_json::from_str::<Value>(&r.get::<_, String>(12)?).unwrap_or(json!([]));
    if !deleted && attached.as_array().is_some_and(|a| !a.is_empty()) {
        v["attachments"] = attached;
    }
    Ok(v)
}

/// Slack Connect events can contain only an ID. Keep a visible card in that case.
fn stored_file(f: &Value) -> Value {
    let url = f["permalink"].as_str().filter(|u| u.starts_with("https://") && u.len() <= 500).unwrap_or("");
    let preview = ["thumb_720", "thumb_480", "thumb_360", "thumb_video"].iter().find_map(|k| f[*k].as_str()).unwrap_or("");
    json!({
        "id": f["id"].as_str().unwrap_or(""),
        "name": f["name"].as_str().filter(|name| !name.is_empty()).or(f["title"].as_str().filter(|title| !title.is_empty())).unwrap_or("Shared file"),
        "url": url,
        "kind": f["mimetype"].as_str().unwrap_or(""),
        "size": f["size"].as_u64().unwrap_or(0),
        "private": f["url_private_download"].as_str().or(f["url_private"].as_str()).unwrap_or(""),
        "preview": preview,
        "external": f["is_external"] == true || f["mode"] == "external",
        "w": f["original_w"].as_u64().or(f["thumb_video_w"].as_u64()).unwrap_or(0),
        "h": f["original_h"].as_u64().or(f["thumb_video_h"].as_u64()).unwrap_or(0),
    })
}

async fn file_info(app: &App, token: &str, id: &str) -> Result<Value> {
    let response = app.slack.api(token, "files.info", &[("file", id)]).await?;
    anyhow::ensure!(response["file"]["id"] == id, "Slack returned no file metadata.");
    Ok(stored_file(&response["file"]))
}

fn partial_file(file: &Value) -> bool {
    file["id"].as_str().is_some_and(|id| !id.is_empty())
        && file["external"] != true
        && file["private"].as_str().is_none_or(str::is_empty)
}

fn missing_metadata(message: &Value) -> bool {
    message["files"].as_array().is_some_and(|files| files.iter().any(|file| file["pending"] == true))
}

fn queue_file_metadata(app: &Arc<App>, team: String, channel: String, messages: Vec<String>) {
    static LOOKUPS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
    if messages.is_empty() { return }
    let Some(owner) = ready(app).filter(|owner| owner.files && owner.team_id == team) else { return };
    let app = app.clone();
    tokio::spawn(async move {
        for ts in messages {
            let Ok(_permit) = LOOKUPS.acquire().await else { return };
            if refresh_file_metadata(&app, &owner.user_token, &team, &channel, &ts).await {
                send_message(&app, &team, &channel, &ts);
            }
        }
    });
}

async fn refresh_file_metadata(app: &App, token: &str, team: &str, channel: &str, ts: &str) -> bool {
    let inbox = &app.slack.inbox;
    let Some(stored) = inbox.with(|c| c.query_row(
        "SELECT files FROM slack_messages WHERE team = ?1 AND channel = ?2 AND ts = ?3 AND deleted = 0 AND files != '[]'",
        params![team, channel, ts], |r| r.get::<_, String>(0),
    ).optional()).flatten() else { return false };
    let Ok(mut files) = serde_json::from_str::<Vec<Value>>(&stored) else { return false };
    let mut changed = false;
    for file in files.iter_mut().filter(|file| partial_file(file)) {
        let Some(id) = file["id"].as_str() else { continue };
        if let Ok(info) = file_info(app, token, id).await {
            if partial_file(&info) { continue }
            *file = info;
            changed = true;
        }
    }
    if !changed { return false }
    let encoded = Value::Array(files).to_string();
    // The live event may have supplied more data while files.info was in flight.
    let saved = inbox.with(|c| c.execute(
        "UPDATE slack_messages SET files = ?4 WHERE team = ?1 AND channel = ?2 AND ts = ?3 AND files = ?5 AND deleted = 0",
        params![team, channel, ts, encoded, stored],
    )).unwrap_or(0);
    saved > 0
}

/// The public card carries no private download URLs.
fn public_files(kept: &str, team: &str, channel: &str) -> Value {
    let fallback = format!("https://app.slack.com/client/{team}/{channel}");
    let list: Vec<Value> = serde_json::from_str(kept).unwrap_or_default();
    list.iter()
        .map(|f| {
            let name = f["name"].as_str().filter(|name| !name.is_empty() && (*name != "file" || !partial_file(f))).unwrap_or("Shared file");
            let url = f["url"].as_str().filter(|url| !url.is_empty()).unwrap_or(&fallback);
            let mut v = json!({ "name": name, "url": url, "kind": f["kind"].as_str().unwrap_or("") });
            if partial_file(f) { v["pending"] = json!(true); }
            if f["id"].as_str().is_some_and(|id| !id.is_empty()) && f["external"] != true {
                v["id"] = f["id"].clone();
                v["size"] = f["size"].clone();
                v["thumb"] = json!(f["preview"].as_str().is_some_and(|u| !u.is_empty()));
                if f["w"].as_u64().unwrap_or(0) > 0 && f["h"].as_u64().unwrap_or(0) > 0 {
                    v["w"] = f["w"].clone();
                    v["h"] = f["h"].clone();
                }
            }
            v
        })
        .collect()
}

/// A picture's address as the page may load it: https only (and the loopback
/// fake in tests), else none.
fn face_url(url: &str) -> String {
    if url.len() <= 500 && (url.starts_with("https://") || url.starts_with("http://127.0.0.1:")) && !url.contains(char::is_whitespace) {
        url.to_string()
    } else {
        String::new()
    }
}

/// A message's attachments as the page draws them (an alert's card, a link's
/// preview): the words only, no images. At most ten, twenty fields each.
fn attachments(m: &Value) -> Vec<Value> {
    let s = |v: &Value| v.as_str().unwrap_or("").trim().to_string();
    let mut out = Vec::new();
    for a in m["attachments"].as_array().into_iter().flatten().take(10) {
        let mut v = serde_json::Map::new();
        let mut put = |k: &str, text: String| {
            if !text.is_empty() {
                v.insert(k.to_string(), json!(text));
            }
        };
        put("pretext", s(&a["pretext"]));
        put("author", s(&a["author_name"]));
        put("title", s(&a["title"]));
        put("titleLink", s(if a["title_link"].is_string() { &a["title_link"] } else { &a["from_url"] }));
        put("text", s(&a["text"]));
        put("footer", s(if a["footer"].is_string() { &a["footer"] } else { &a["service_name"] }));
        let fields: Vec<Value> = a["fields"]
            .as_array()
            .into_iter()
            .flatten()
            .take(20)
            .map(|f| json!({ "title": s(&f["title"]), "value": s(&f["value"]), "short": f["short"] == true }))
            .filter(|f| f["title"] != "" || f["value"] != "")
            .collect();
        // Nothing of its own to read: its blocks, else what Slack would show in a notification.
        if !["pretext", "title", "text"].iter().any(|k| v.contains_key(*k)) && fields.is_empty() {
            let words = match super::message_text(a) {
                t if t.is_empty() => s(&a["fallback"]),
                t => t,
            };
            if words.is_empty() {
                continue;
            }
            v.insert("text".into(), json!(words));
        }
        if !fields.is_empty() {
            v.insert("fields".into(), json!(fields));
        }
        // Slack's bar colour: a hex colour, or one of its three names.
        let color = s(&a["color"]);
        let hex = color.trim_start_matches('#');
        if matches!(color.as_str(), "good" | "warning" | "danger") {
            v.insert("color".into(), json!(color));
        } else if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            v.insert("color".into(), json!(format!("#{hex}")));
        }
        out.push(Value::Object(v));
    }
    out
}

/// The first words of a message's attachments (kept as JSON), for the sidebar.
fn attachment_line(kept: &str) -> String {
    let list: Value = serde_json::from_str(kept).unwrap_or(Value::Null);
    list.as_array()
        .into_iter()
        .flatten()
        .find_map(|a| ["pretext", "title", "text"].iter().find_map(|k| a[*k].as_str().filter(|t| !t.is_empty())))
        .unwrap_or("")
        .to_string()
}

/// What he typed as Slack takes it: `&`, `<`, `>` escaped so none of it is
/// markup, then the three things that are his to write: a link, an agent he
/// called (`mentions`), a person he picked (`people`).
fn outgoing_text(app: &App, team: &str, text: &str, msg: &Value) -> String {
    let mut escaped = link_markup(&text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;"));
    // Agents he called by handle (`mentions`, their ids): a real
    // mention of each one's bot, so its app answers there. Only
    // agents with an app in this workspace, here or on a host;
    // nothing else he typed becomes a mention.
    let apps = super::callable_apps(app);
    for id in msg["mentions"].as_array().into_iter().flatten().filter_map(Value::as_str).take(10) {
        if let Some(rec) = apps.iter().find(|a| a.agent == id && a.team == team) {
            escaped = mention_handle(&escaped, &rec.handle, &rec.bot_user);
        }
    }
    // People he picked on `@` (`people`, their ids): a real mention
    // of each, where their name still stands as he picked it. Longer
    // names first, so "Ana Lima" is not read as "Ana".
    let mut picked: Vec<(String, String)> = msg["people"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .take(20)
        .filter(|id| id.len() <= 20 && id.starts_with(['U', 'W']) && id.chars().all(|c| c.is_ascii_alphanumeric()))
        .filter_map(|id| app.slack.inbox.name_of(team, id).map(|name| (id.to_string(), name)))
        .collect();
    picked.sort_by_key(|(_, name)| std::cmp::Reverse(name.len()));
    for (id, name) in &picked {
        let name = name.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
        escaped = mention_name(&escaped, &name, id);
    }
    escaped
}

/// `[label](https://…)` as the reply box writes a link, made Slack's
/// `<url|label>`. Runs on the escaped text, so no other markup of his gets
/// through; only http and https, and a label without a bar or a bracket.
fn link_markup(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find('[') {
        let after = &rest[i + 1..];
        let link = after.find("](").and_then(|close| {
            let (label, tail) = (&after[..close], &after[close + 2..]);
            let end = tail.find(')')?;
            let url = &tail[..end];
            let fine = !label.is_empty()
                && !label.contains(['[', '|', '\n'])
                && (url.starts_with("https://") || url.starts_with("http://"))
                && !url.contains(|c: char| c.is_whitespace() || c == '|' || c == '<' || c == '>');
            fine.then(|| (format!("<{url}|{label}>"), close + 2 + end + 1))
        });
        out.push_str(&rest[..i]);
        match link {
            Some((markup, used)) => {
                out.push_str(&markup);
                rest = &after[used..];
            }
            None => {
                out.push('[');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// `@Name` as he picked it in the reply box, made a Slack mention of `user`:
/// the whole name, not the start of a longer word.
fn mention_name(text: &str, name: &str, user: &str) -> String {
    let needle = format!("@{name}");
    let mut out = String::new();
    let mut from = 0;
    while let Some(k) = text[from..].find(&needle) {
        let (i, end) = (from + k, from + k + needle.len());
        let alone = text[..i].chars().next_back().is_none_or(|c| !c.is_alphanumeric()) && text[end..].chars().next().is_none_or(|c| !c.is_alphanumeric());
        out.push_str(&text[from..i]);
        out.push_str(&if alone { format!("<@{user}>") } else { needle.clone() });
        from = end;
    }
    out.push_str(&text[from..]);
    out
}

/// The user ids a text mentions (`<@U123>`, `<@U123|name>`).
fn mentions(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find("<@") {
        rest = &rest[i + 2..];
        let id: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
        if id.len() >= 3 && id.starts_with(['U', 'W']) {
            out.push(id);
        }
    }
    out
}

/// `@handle` as a word (not inside another handle or an address), in any
/// case, made a Slack mention of `user`. Handles are lowercase ASCII and the
/// reply box matches them case-insensitively too (`calledAgents`): the same
/// cases are tested on both sides (handle-calls.json).
fn mention_handle(text: &str, handle: &str, user: &str) -> String {
    let needle = format!("@{}", handle.to_ascii_lowercase());
    // ASCII lowercasing keeps every byte offset, so matches index `text`.
    let lower = text.to_ascii_lowercase();
    let word = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
    let mut out = String::new();
    let mut from = 0;
    while let Some(k) = lower[from..].find(&needle) {
        let (i, end) = (from + k, from + k + needle.len());
        let before = text[..i].chars().next_back();
        let mut after = text[end..].chars();
        // A dot after it ends a sentence unless a word goes on past it.
        let alone = before.is_none_or(|c| !word(c) && c != '.')
            && match after.next() {
                None => true,
                Some('.') => after.next().is_none_or(|c| !word(c)),
                Some(c) => !word(c),
            };
        out.push_str(&text[from..i]);
        if alone {
            out.push_str(&format!("<@{user}>"));
        } else {
            out.push_str(&text[i..end]);
        }
        from = end;
    }
    out.push_str(&text[from..]);
    out
}

/// One line for the sidebar: Slack markup read as text, clipped.
fn preview(text: &str) -> String {
    super::clip_line(&super::from_slack(text), 120)
}

/// `1700000000.000100`, or the start of the history window.
fn window_start() -> String {
    let now = now_ms() / 1000;
    format!("{}.000000", now.saturating_sub(HISTORY_DAYS * 86_400))
}

fn ready(app: &App) -> Option<MyApp> {
    app.slack.me().filter(|m| m.step() == "ready")
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Publisher {
    team_id: String,
    user_id: String,
    app_id: String,
}

impl Publisher {
    fn valid(&self) -> bool {
        super::user_id_ok(&self.user_id) && [(&self.team_id, 'T'), (&self.app_id, 'A')].into_iter().all(|(id, prefix)| {
            (3..=32).contains(&id.len()) && id.starts_with(prefix) && id.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        })
    }
}

/// Slack stamps a user-token post with both the author and the posting app.
/// Match both to an inbox identity learned from this daemon or a linked host.
pub(super) async fn from_owner_app(app: &App, team: &str, token: &str, event: &Value) -> bool {
    let (Some(user), Some(bot)) = (event["user"].as_str(), event["bot_id"].as_str()) else { return false };
    if user.is_empty() || bot.is_empty() {
        return false;
    }
    let slack = &app.slack;
    let mut ids: Vec<String> = slack.inbox.publishers.lock().unwrap().iter()
        .filter(|p| p.team_id == team && p.user_id == user).map(|p| p.app_id.clone()).collect();
    if let Some(me) = slack.cfg.lock().unwrap().me.as_ref().filter(|m| m.team_id == team && m.user_id == user && !m.app_id.is_empty()) {
        ids.push(me.app_id.clone());
    }
    for host in app.remotes.host_agents() {
        let me = &host.agents.slack["me"];
        if me["teamId"] == team && me["userId"] == user {
            ids.extend(me["appId"].as_str().filter(|s| !s.is_empty()).map(str::to_owned));
        }
    }
    if ids.is_empty() {
        return false;
    }
    if let Some(id) = event["app_id"].as_str().or(event["bot_profile"]["app_id"].as_str()).filter(|s| !s.is_empty()) {
        return ids.iter().any(|known| known == id);
    }
    // An event can carry just a bot ID. Resolve it through Slack with the
    // agent app's existing users:read scope before trusting the author.
    let form = [("bot", bot)];
    matches!(tokio::time::timeout(Duration::from_secs(2), slack.api(token, "bots.info", &form)).await,
        Ok(Ok(reply)) if ids.iter().any(|known| reply["bot"]["app_id"] == known.as_str()))
}

/// The agent's events go straight to its host. Share the inbox identity before
/// posting so even a message event that arrives immediately can be recognized.
async fn share_publisher(app: &Arc<App>, me: &MyApp) {
    if me.app_id.is_empty() {
        return;
    }
    let update = json!({ "op": "slack.inbox.publisher", "teamId": me.team_id, "userId": me.user_id, "appId": me.app_id });
    let hosts = app.remotes.host_agents();
    let requests = hosts.iter().filter(|h| h.connected && h.agents.slack["agentApps"].as_object().is_some_and(|apps| {
        apps.iter().any(|(id, a)| !id.contains(crate::remote::SEP) && a["teamId"] == me.team_id)
    })).map(|h| crate::remote::request(app, &h.id, update.clone()));
    // Slack can still take a post when an older host or a stale connection
    // does not acknowledge the identity.
    let _ = tokio::time::timeout(Duration::from_secs(2), futures_util::future::join_all(requests)).await;
}

/// Starts the coalesced broadcast of the list (once per yardd).
pub fn start(app: &Arc<App>) {
    let (tx, mut rx) = mpsc::unbounded_channel::<()>();
    *app.slack.inbox.changed.lock().unwrap() = Some(tx);
    let app = app.clone();
    tokio::spawn(follow_reads(app.clone()));
    tokio::spawn(async move {
        while rx.recv().await.is_some() {
            tokio::time::sleep(Duration::from_millis(300)).await;
            while rx.try_recv().is_ok() {}
            broadcast_list(&app);
        }
    });
}

/// Read in Slack, read here. Slack does not tell an app when he reads
/// something (its `im_marked` and `channel_marked` events are not in the
/// Events API), so every so often each conversation unread here is asked for
/// its mark (`conversations.info last_read`) and takes it when it is newer.
/// Nothing unread, nothing asked. `YARD_SLACK_READ_MS` shortens it in tests.
async fn follow_reads(app: Arc<App>) {
    let every = Duration::from_millis(std::env::var("YARD_SLACK_READ_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(READ_CHECK_MS).max(200));
    loop {
        tokio::time::sleep(every).await;
        let Some(me) = ready(&app) else { continue };
        let inbox = &app.slack.inbox;
        // A sync asks for each mark itself.
        if inbox.syncing.load(Ordering::SeqCst) {
            continue;
        }
        let mut moved = false;
        for (id, kept) in inbox.unread(&me.team_id, &me.user_id) {
            let Ok(v) = app.slack.api(&me.user_token, "conversations.info", &[("channel", &id)]).await else { continue };
            let theirs = v["channel"]["last_read"].as_str().unwrap_or("");
            if theirs > kept.as_str() {
                moved |= inbox.with(|c| c.execute("UPDATE slack_conversations SET last_read = ?3 WHERE team = ?1 AND id = ?2 AND last_read < ?3", params![me.team_id, id, theirs])).unwrap_or(0) > 0;
            }
        }
        if moved {
            inbox.touched();
        }
    }
}

fn broadcast_list(app: &App) {
    app.broadcast(json!({ "op": "slack.inbox", "conversations": snapshot(app) }));
}

/// The list for the snapshot.
pub fn snapshot(app: &App) -> Value {
    let me = ready(app);
    let mut list = app.slack.inbox.list(me.as_ref().map(|m| m.user_id.as_str()).unwrap_or(""));
    if let (Some(me), Some(rows)) = (me, list.as_array_mut()) {
        for c in rows.iter_mut().filter(|c| c["team"] == me.team_id.as_str() && matches!(c["kind"].as_str(), Some("channel" | "group"))) {
            let muted = c["id"].as_str().and_then(|id| me.muted_channels.get(id)).copied();
            c["muted"] = json!(muted);
            if muted == Some(true) {
                // A mute changes attention, never the stored read marker.
                c["unread"] = c["mentions"].clone();
            }
        }
    }
    list
}

/// How the loading goes, for the snapshot.
pub fn sync_view(app: &App) -> Value {
    app.slack.inbox.progress.lock().unwrap().view()
}

/// Changes the progress and tells every window.
fn set_progress(app: &App, f: impl FnOnce(&mut Progress)) {
    let view = {
        let mut p = app.slack.inbox.progress.lock().unwrap();
        f(&mut p);
        p.view()
    };
    app.broadcast(json!({ "op": "slack.inbox.sync", "sync": view }));
}

/// Remembers who a user is (name and picture from Slack, kept).
async fn learn_user(app: &App, token: &str, team: &str, user: &str) {
    if user.is_empty() || app.slack.inbox.face_known(team, user) {
        return;
    }
    // An agent's own bot reads as the agent, here or on a host.
    if let Some(name) = super::callable_apps(app).into_iter().find(|a| a.bot_user == user).map(|a| a.name).filter(|n| !n.is_empty()) {
        app.slack.inbox.put_user(team, user, &name, "", true, false);
        return;
    }
    if let Ok(v) = app.slack.api(token, "users.info", &[("user", user)]).await {
        app.slack.inbox.put_member(team, &v["user"]);
    }
}

/// Everyone in the workspace, names and pictures, in a few calls: the people
/// he can mention, and no lookup per person while conversations load. Best
/// effort (a page refused ends it; at most 5000 people).
async fn learn_everyone(app: &App, token: &str, team: &str) {
    let mut cursor = String::new();
    for _ in 0..25 {
        let mut form = vec![("limit", "200")];
        if !cursor.is_empty() {
            form.push(("cursor", cursor.as_str()));
        }
        let Ok(v) = app.slack.api(token, "users.list", &form).await else { return };
        for u in v["members"].as_array().into_iter().flatten() {
            app.slack.inbox.put_member(team, u);
        }
        cursor = v["response_metadata"]["next_cursor"].as_str().unwrap_or("").to_string();
        if cursor.is_empty() {
            return;
        }
    }
}

async fn learn_message(app: &App, token: &str, team: &str, m: &Value) {
    if let Some(u) = m["user"].as_str() {
        learn_user(app, token, team, u).await;
    }
    for u in mentions(m["text"].as_str().unwrap_or("")) {
        learn_user(app, token, team, &u).await;
    }
}

/// A conversation's kind and name as the sidebar shows it: a DM is the other
/// person, a group DM the name someone gave it in Slack, else the others' names.
async fn describe(app: &App, token: &str, team: &str, me: &str, c: &Value) -> (String, String, String) {
    let id = c["id"].as_str().unwrap_or("");
    if c["is_im"] == true && c["is_mpim"] != true {
        let peer = c["user"].as_str().unwrap_or("").to_string();
        learn_user(app, token, team, &peer).await;
        let name = app.slack.inbox.name_of(team, &peer).unwrap_or_else(|| peer.clone());
        return ("im".into(), name, peer);
    }
    if c["is_mpim"] == true {
        if let Some(name) = super::named_group_dm(c) {
            return ("mpim".into(), name, String::new());
        }
        let members = app.slack.api(token, "conversations.members", &[("channel", id), ("limit", "20")]).await.ok();
        let mut names = Vec::new();
        for u in members.iter().flat_map(|v| v["members"].as_array().cloned().unwrap_or_default()) {
            let Some(u) = u.as_str().filter(|u| *u != me) else { continue };
            learn_user(app, token, team, u).await;
            names.push(app.slack.inbox.name_of(team, u).unwrap_or_else(|| u.to_string()));
        }
        let name = if names.is_empty() { c["name"].as_str().unwrap_or(id).to_string() } else { names.join(", ") };
        return ("mpim".into(), name, String::new());
    }
    let kind = if c["is_private"] == true { "group" } else { "channel" };
    (kind.into(), format!("#{}", c["name"].as_str().unwrap_or(id)), String::new())
}

/// Loads a conversation's messages from Slack from `oldest` on (all pages),
/// storing them. Answers the newest ts seen.
async fn load_since(app: &App, token: &str, team: &str, channel: &str, oldest: &str) -> Result<String> {
    let mut cursor = String::new();
    let mut newest = String::new();
    loop {
        let mut form = vec![("channel", channel), ("oldest", oldest), ("limit", "200")];
        if !cursor.is_empty() {
            form.push(("cursor", cursor.as_str()));
        }
        let v = app.slack.api(token, "conversations.history", &form).await?;
        for m in v["messages"].as_array().into_iter().flatten() {
            learn_message(app, token, team, m).await;
            app.slack.inbox.put_message(team, channel, m, false);
            if let Some(ts) = m["ts"].as_str().filter(|ts| *ts > newest.as_str()) {
                newest = ts.to_string();
            }
        }
        cursor = v["response_metadata"]["next_cursor"].as_str().unwrap_or("").to_string();
        if cursor.is_empty() || v["has_more"] != true {
            return Ok(newest);
        }
    }
}

/// The owner's DMs and group DMs, loaded and caught up (see the module notes).
pub async fn sync(app: Arc<App>) {
    let inbox = &app.slack.inbox;
    if inbox.syncing.swap(true, Ordering::SeqCst) {
        return;
    }
    set_progress(&app, |p| *p = Progress { running: true, channels: std::mem::take(&mut p.channels), ..Progress::default() });
    let result = sync_all(&app).await;
    if let Err(e) = &result {
        eprintln!("yardd: slack inbox sync: {e:#}");
        inbox.due.store(true, Ordering::SeqCst);
    }
    set_progress(&app, |p| {
        p.running = false;
        p.current.clear();
        p.error = result.err().map(|e| format!("{e:#}"));
    });
    inbox.syncing.store(false, Ordering::SeqCst);
    inbox.touched();
}

async fn direct_conversations(app: &App, token: &str, types: &str) -> Result<Vec<Value>> {
    let mut cursor = String::new();
    let mut found = Vec::new();
    loop {
        let mut form = vec![("types", types), ("limit", "200"), ("exclude_archived", "true")];
        if !cursor.is_empty() {
            form.push(("cursor", cursor.as_str()));
        }
        let v = app.slack.api(token, "users.conversations", &form).await.context("listing your direct messages")?;
        found.extend(v["channels"].as_array().cloned().unwrap_or_default().into_iter().filter(|c| c["is_user_deleted"] != true));
        cursor = v["response_metadata"]["next_cursor"].as_str().unwrap_or("").to_string();
        if cursor.is_empty() {
            break;
        }
    }
    Ok(found)
}

/// Bring a channel he is in into Crew: listed with his DMs, its last 60 days
/// loading in the background, then live.
async fn import_channel(app: &Arc<App>, m: &MyApp, info: &Value) -> Result<()> {
    let inbox = &app.slack.inbox;
    let team = m.team_id.clone();
    let channel = info["id"].as_str().context("no such channel")?.to_string();
    let (kind, name, _) = describe(app, &m.user_token, &team, &m.user_id, info).await;
    anyhow::ensure!(kind == "channel" || kind == "group", "That is not a channel.");
    inbox.put_conversation(&team, &channel, &kind, &name, "");
    inbox.with(|c| c.execute("UPDATE slack_conversations SET imported = 1 WHERE team = ?1 AND id = ?2", params![team, channel]));
    inbox.know_channel(&team, &channel);
    let app2 = app.clone();
    let (token, channel2) = (m.user_token.clone(), channel.clone());
    set_progress(app, |p| p.channels.push(channel.clone()));
    tokio::spawn(async move {
        if let Err(e) = load_conversation(&app2, &token, &team, &channel2).await {
            eprintln!("yardd: slack inbox: importing {channel2}: {e:#}");
        }
        set_progress(&app2, |p| p.channels.retain(|c| *c != channel2));
        app2.slack.inbox.touched();
    });
    inbox.touched();
    Ok(())
}

/// With auto-import on, a channel he is in that Crew has never seen is new to
/// him (joined or made since): import it. True when it was imported.
async fn auto_import(app: &Arc<App>, m: &MyApp, info: &Value) -> bool {
    let Some(id) = info["id"].as_str() else { return false };
    if !m.auto_import || !(id.starts_with('C') || id.starts_with('G')) || info["is_mpim"] == true || info["is_im"] == true {
        return false;
    }
    if app.slack.inbox.known_channel(&m.team_id, id) {
        return false;
    }
    match import_channel(app, m, info).await {
        Ok(()) => true,
        Err(e) => {
            eprintln!("yardd: slack inbox: auto-importing {id}: {e:#}");
            false
        }
    }
}

pub(super) fn dm_discovery_interval() -> Duration {
    Duration::from_millis(std::env::var("YARD_SLACK_DM_DISCOVERY_MS").ok().and_then(|v| v.parse::<u64>().ok()).filter(|v| *v > 0).unwrap_or(120_000))
}

/// Slack can miss an event as a group DM is created. Discover conversations
/// we have not synced without polling the history of every existing DM.
pub(super) async fn discover_group_dms(app: &Arc<App>) {
    if app.slack.inbox.syncing.load(Ordering::SeqCst) {
        return;
    }
    let Some(me) = ready(app) else { return };
    let (team, token) = (&me.team_id, &me.user_token);
    let inbox = &app.slack.inbox;
    let Ok(groups) = direct_conversations(app, token, "mpim").await else { return };
    for group in groups {
        let Some(id) = group["id"].as_str() else { continue };
        if ready(app).is_none_or(|current| current.user_token != *token) {
            return;
        }
        if inbox.conversation(team, id).is_some_and(|(kind, last, synced, _)| kind == "mpim" && !last.is_empty() && synced) {
            continue;
        }
        let (kind, name, peer) = describe(app, token, team, &me.user_id, &group).await;
        if ready(app).is_none_or(|current| current.user_token != *token) {
            return;
        }
        inbox.put_conversation(team, id, &kind, &name, &peer);
        if let Err(e) = load_conversation(app, token, team, id).await {
            eprintln!("yardd: could not catch up Slack group DM: {e:#}");
        }
        inbox.touched();
    }
    // Channels he joined that no message has shown yet.
    if me.auto_import {
        let Ok(channels) = direct_conversations(app, token, "public_channel,private_channel").await else { return };
        for c in channels {
            if ready(app).is_none_or(|current| current.user_token != *token || !current.auto_import) {
                return;
            }
            auto_import(app, &me, &c).await;
        }
    }
}

async fn sync_all(app: &Arc<App>) -> Result<()> {
    let Some(me) = ready(app) else { return Ok(()) };
    let (token, team) = (me.user_token.clone(), me.team_id.clone());
    learn_everyone(app, &token, &team).await;
    let found = direct_conversations(app, &token, "im,mpim").await?;
    // Imported channels catch up too.
    let imported: Vec<(String, String)> = app
        .slack
        .inbox
        .with(|c| {
            let mut stmt = c.prepare("SELECT id, kind FROM slack_conversations WHERE team = ?1 AND imported = 1")?;
            let rows = stmt.query_map([&team], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?.collect::<rusqlite::Result<Vec<_>>>();
            rows
        })
        .unwrap_or_default();
    // How much there is to do, and whether it is the import he watches: most
    // of it loads for the first time.
    let ids = || imported.iter().map(|(id, _)| id.as_str()).chain(found.iter().filter_map(|c| c["id"].as_str()));
    let total = ids().count();
    let fresh = ids().filter(|id| app.slack.inbox.conversation(&team, id).is_none_or(|c| !c.2)).count();
    // Conversations loading again (an update that keeps more of each
    // message) are not an import to announce: something of his is here already.
    let kept = app.slack.inbox.with(|c| c.query_row("SELECT COUNT(*) FROM slack_conversations WHERE team = ?1 AND last_ts != ''", [&team], |r| r.get::<_, i64>(0))).unwrap_or(0);
    set_progress(app, |p| {
        p.total = total;
        p.first = fresh * 2 > total && kept == 0;
    });
    for (id, _) in &imported {
        if ready(app).is_none_or(|m| m.user_token != token) {
            return Ok(());
        }
        let name = app.slack.inbox.conversation_name(&team, id);
        set_progress(app, |p| p.current = name);
        load_conversation(app, &token, &team, id).await?;
        set_progress(app, |p| p.done += 1);
        app.slack.inbox.touched();
    }
    for c in &found {
        let Some(id) = c["id"].as_str() else { continue };
        // His Slack was disconnected meanwhile.
        if ready(app).is_none_or(|m| m.user_token != token) {
            return Ok(());
        }
        let (kind, name, peer) = describe(app, &token, &team, &me.user_id, c).await;
        app.slack.inbox.put_conversation(&team, id, &kind, &name, &peer);
        set_progress(app, |p| p.current = name);
        load_conversation(app, &token, &team, id).await?;
        set_progress(app, |p| p.done += 1);
        app.slack.inbox.touched();
    }
    Ok(())
}

/// Catch up messages and the read marker together. Slack may have marked
/// cached messages as read while this daemon was down.
async fn load_conversation(app: &App, token: &str, team: &str, id: &str) -> Result<()> {
    let inbox = &app.slack.inbox;
    let (_, last_ts, synced, _) = inbox.conversation(team, id).unwrap_or_default();
    let oldest = if synced && !last_ts.is_empty() { last_ts.clone() } else { window_start() };
    let newest = load_since(app, token, team, id, &oldest).await?;
    let kept: String = inbox.with(|c| {
        c.query_row("SELECT last_read FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, id], |row| row.get(0))
    }).unwrap_or_default();
    // An already-current marker needs no extra Slack API call.
    let last_read = if last_ts.max(newest) <= kept {
        String::new()
    } else {
        match app.slack.api(token, "conversations.info", &[("channel", id)]).await {
            Ok(v) => v["channel"]["last_read"].as_str().filter(|s| !s.is_empty() && *s != "0000000000.000000").map(str::to_string).unwrap_or_default(),
            Err(_) => String::new(),
        }
    };
    app.slack.inbox.with(|c| c.execute("UPDATE slack_conversations SET synced = 1, last_read = MAX(last_read, ?3) WHERE team = ?1 AND id = ?2", params![team, id, last_read]));
    Ok(())
}

/// One of the owner's own events (his user events): see the module notes.
pub(super) async fn on_event(app: &Arc<App>, me: &Me, payload: &Value) -> Result<()> {
    let ev = &payload["event"];
    let team = payload["team_id"].as_str().or(ev["team"].as_str()).unwrap_or(&me.team_id).to_string();
    let token = me.token.as_str();
    let inbox = &app.slack.inbox;
    match ev["type"].as_str().unwrap_or("") {
        "message" => {
            let Some(channel) = ev["channel"].as_str() else { return Ok(()) };
            // Channels stay out of the sidebar until imported or opened from
            // Threads, but their live messages still feed Threads and mentions.
            let event_kind = ev["channel_type"].as_str().unwrap_or(if channel.starts_with('D') { "im" } else { "" });
            let mut known = inbox.conversation(&team, channel);
            if known.is_none() || (event_kind == "mpim" && known.as_ref().is_some_and(|c| c.0 != "mpim")) {
                let info = app.slack.api(token, "conversations.info", &[("channel", channel)]).await;
                let mut details = match info {
                    Ok(info) => info["channel"].clone(),
                    Err(_) if event_kind == "mpim" => json!({ "id": channel }),
                    Err(e) => return Err(e),
                };
                if event_kind == "mpim" {
                    details["is_mpim"] = json!(true);
                }
                let (kind, name, peer) = describe(app, token, &team, &me.bot_user, &details).await;
                inbox.put_conversation(&team, channel, &kind, &name, &peer);
                // A later calendar day is read from Slack when it is opened.
                inbox.with(|c| c.execute("UPDATE slack_conversations SET synced = 0 WHERE team = ?1 AND id = ?2", params![team, channel]));
                known = inbox.conversation(&team, channel);
            }
            // A channel he is in that Crew has never seen: new to him, imported when he asked for that.
            let channel_kind = known.as_ref().is_some_and(|(kind, ..)| kind == "channel" || kind == "group");
            if channel_kind && !inbox.known_channel(&team, channel) {
                if let Some(m) = ready(app).filter(|m| m.auto_import && m.team_id == team) {
                    if let Ok(info) = app.slack.api(token, "conversations.info", &[("channel", channel)]).await {
                        auto_import(app, &m, &info["channel"]).await;
                    }
                }
            }
            let dm = known.is_some_and(|(kind, ..)| kind == "im" || kind == "mpim");
            let in_sidebar = dm || inbox.imported(&team, channel) || inbox.opened(&team, channel);
            let changed_ts = match ev["subtype"].as_str() {
                Some("message_changed") => {
                    let m = &ev["message"];
                    learn_message(app, token, &team, m).await;
                    inbox.put_message(&team, channel, m, false);
                    m["ts"].as_str().map(str::to_string)
                }
                Some("message_deleted") => {
                    let ts = ev["deleted_ts"].as_str().unwrap_or("").to_string();
                    inbox.with(|c| c.execute("UPDATE slack_messages SET deleted = 1, text = '' WHERE team = ?1 AND channel = ?2 AND ts = ?3", params![team, channel, ts]));
                    Some(ts)
                }
                Some("message_replied") => {
                    let m = &ev["message"];
                    let ts = m["ts"].as_str().unwrap_or("").to_string();
                    let n = m["reply_count"].as_i64().unwrap_or(0);
                    inbox.with(|c| c.execute("UPDATE slack_messages SET reply_count = MAX(reply_count, ?4) WHERE team = ?1 AND channel = ?2 AND ts = ?3", params![team, channel, ts, n]));
                    Some(ts)
                }
                Some("channel_join") | Some("channel_leave") | Some("group_join") | Some("group_leave") => None,
                _ => {
                    // Shown at once; the names of anyone new follow when Slack has told them.
                    inbox.put_message(&team, channel, ev, true);
                    let ts = ev["ts"].as_str().map(str::to_string);
                    if in_sidebar {
                        if let Some(ts) = &ts {
                            send_message(app, &team, channel, ts);
                        }
                    }
                    learn_message(app, token, &team, ev).await;
                    // A reply changes its parent's count too.
                    if in_sidebar {
                        if let Some(parent) = ev["thread_ts"].as_str().filter(|t| Some(*t) != ts.as_deref()) {
                            send_message(app, &team, channel, parent);
                        }
                    }
                    ts
                }
            };
            if in_sidebar {
                if let Some(ts) = changed_ts {
                    if send_message(app, &team, channel, &ts) {
                        queue_file_metadata(app, team, channel.to_string(), vec![ts]);
                    }
                }
            }
            inbox.touched();
        }
        kind @ ("reaction_added" | "reaction_removed") => {
            let item = &ev["item"];
            let (Some(channel), Some(ts), Some(name), Some(user)) = (item["channel"].as_str(), item["ts"].as_str(), ev["reaction"].as_str(), ev["user"].as_str()) else { return Ok(()) };
            let Some(m) = inbox.message(&team, channel, ts) else { return Ok(()) };
            let mut list: Vec<Value> = m["reactions"].as_array().cloned().unwrap_or_default();
            toggle(&mut list, name, user, kind == "reaction_added");
            learn_user(app, token, &team, user).await;
            inbox.with(|c| c.execute("UPDATE slack_messages SET reactions = ?4 WHERE team = ?1 AND channel = ?2 AND ts = ?3", params![team, channel, ts, Value::Array(list).to_string()]));
            let dm = inbox.conversation(&team, channel).is_some_and(|(kind, ..)| kind == "im" || kind == "mpim");
            if dm || inbox.imported(&team, channel) || inbox.opened(&team, channel) {
                send_message(app, &team, channel, ts);
            }
        }
        _ => {}
    }
    Ok(())
}

/// A message's reactions with `user`'s `name` added or taken off.
fn toggle(list: &mut Vec<Value>, name: &str, user: &str, add: bool) {
    match list.iter_mut().find(|r| r["name"] == name) {
        Some(r) => {
            let mut users: Vec<Value> = r["users"].as_array().cloned().unwrap_or_default();
            users.retain(|u| u != user);
            if add {
                users.push(json!(user));
            }
            r["users"] = json!(users);
        }
        None if add => list.push(json!({ "name": name, "users": [user] })),
        None => {}
    }
    list.retain(|r| r["users"].as_array().is_some_and(|u| !u.is_empty()));
}

fn send_message(app: &App, team: &str, channel: &str, ts: &str) -> bool {
    let Some(m) = app.slack.inbox.message(team, channel, ts) else { return false };
    let partial = missing_metadata(&m);
    let (users, faces) = app.slack.inbox.users_for(team, std::slice::from_ref(&m));
    app.broadcast(json!({ "op": "slack.inbox.message", "team": team, "channel": channel, "message": m, "users": users, "faces": faces }));
    partial
}

/// The page's reading ops (see the module notes). Answers the asking window.
pub async fn handle(app: &Arc<App>, direct: &mpsc::UnboundedSender<String>, msg: &Value) -> Result<()> {
    let inbox = &app.slack.inbox;
    let me = ready(app);
    let s = |k: &str| msg[k].as_str().unwrap_or("").to_string();
    let mut pending_files = None;
    let reply = match msg["op"].as_str().unwrap_or("") {
        "slack.inbox.publisher" => {
            let publisher: Publisher = serde_json::from_value(msg.clone())?;
            anyhow::ensure!(publisher.valid(), "invalid Slack inbox publisher");
            let mut publishers = inbox.publishers.lock().unwrap();
            publishers.retain(|known| known != &publisher);
            publishers.push_back(publisher);
            if publishers.len() > 32 {
                publishers.pop_front();
            }
            json!({ "op": "slack.inbox.publisher" })
        }
        "slack.inbox.list" => json!({ "op": "slack.inbox", "conversations": snapshot(app) }),
        "slack.inbox.messages" => {
            let (team, channel, before, thread) = (s("team"), s("channel"), s("before"), s("thread"));
            anyhow::ensure!(!team.is_empty() && !channel.is_empty(), "missing `team` or `channel`");
            let (_, _, _, complete) = inbox.conversation(&team, &channel).context("no such conversation")?;
            let mut more = false;
            let messages = if !thread.is_empty() {
                // A thread is read fresh from Slack each time it opens.
                if let Some(m) = &me {
                    if let Ok(v) = app.slack.api(&m.user_token, "conversations.replies", &[("channel", &channel), ("ts", &thread), ("limit", "200")]).await {
                        for r in v["messages"].as_array().into_iter().flatten() {
                            learn_message(app, &m.user_token, &team, r).await;
                            inbox.put_message(&team, &channel, r, false);
                        }
                    }
                }
                inbox.with(|c| {
                    let mut stmt = c.prepare(&format!("{SELECT} WHERE team = ?1 AND channel = ?2 AND (ts = ?3 OR thread_ts = ?3) ORDER BY ts"))?;
                    let rows = stmt.query_map(params![team, channel, thread], row)?.collect::<rusqlite::Result<Vec<_>>>();
                    rows
                })
                .unwrap_or_default()
            } else {
                let page = |inbox: &Inbox| {
                    inbox
                        .with(|c| {
                            let top = "(thread_ts = '' OR thread_ts = ts OR subtype = 'thread_broadcast')";
                            let mut stmt = c.prepare(&format!("{SELECT} WHERE team = ?1 AND channel = ?2 AND {top} AND (?3 = '' OR ts < ?3) ORDER BY ts DESC LIMIT ?4"))?;
                            let rows = stmt.query_map(params![team, channel, before, PAGE as i64 + 1], row)?.collect::<rusqlite::Result<Vec<_>>>();
                            rows
                        })
                        .unwrap_or_default()
                };
                let mut rows = page(inbox);
                // Older than what is kept: from Slack, a page at a time.
                if rows.len() <= PAGE && !complete && !before.is_empty() {
                    if let Some(m) = &me {
                        let oldest = rows.last().and_then(|r| r["ts"].as_str()).unwrap_or(&before).to_string();
                        let v = app.slack.api(&m.user_token, "conversations.history", &[("channel", &channel), ("latest", &oldest), ("limit", "100")]).await?;
                        for r in v["messages"].as_array().into_iter().flatten() {
                            learn_message(app, &m.user_token, &team, r).await;
                            inbox.put_message(&team, &channel, r, false);
                        }
                        if v["has_more"] != true {
                            inbox.with(|c| c.execute("UPDATE slack_conversations SET complete = 1 WHERE team = ?1 AND id = ?2", params![team, channel]));
                        }
                        rows = page(inbox);
                    }
                }
                let (_, _, _, complete) = inbox.conversation(&team, &channel).unwrap_or_default();
                more = rows.len() > PAGE || !complete;
                rows.truncate(PAGE);
                rows.reverse();
                rows
            };
            let partial = messages.iter().filter(|message| missing_metadata(message))
                .filter_map(|message| message["ts"].as_str().map(str::to_owned)).collect();
            pending_files = Some((team.clone(), channel.clone(), partial));
            let (users, faces) = inbox.users_for(&team, &messages);
            json!({ "op": "slack.inbox.messages", "team": team, "channel": channel, "thread": if thread.is_empty() { Value::Null } else { json!(thread) }, "before": if before.is_empty() { Value::Null } else { json!(before) }, "messages": messages, "users": users, "faces": faces, "more": more })
        }
        "slack.inbox.read" => {
            let (team, channel, ts) = (s("team"), s("channel"), s("ts"));
            anyhow::ensure!(!ts.is_empty(), "missing `ts`");
            let moved = inbox.with(|c| c.execute("UPDATE slack_conversations SET last_read = ?3 WHERE team = ?1 AND id = ?2 AND last_read < ?3", params![team, channel, ts])).unwrap_or(0) > 0;
            inbox.touched();
            // Read here is read in Slack too (best effort), for DMs: a
            // channel's mark takes a scope his app does not ask for.
            let dm = inbox.conversation(&team, &channel).is_some_and(|(kind, ..)| kind == "im" || kind == "mpim");
            if let (true, true, Some(m)) = (moved, dm, me) {
                let app = app.clone();
                tokio::spawn(async move {
                    let _ = app.slack.api(&m.user_token, "conversations.mark", &[("channel", &channel), ("ts", &ts)]).await;
                });
            }
            return Ok(());
        }
        "slack.inbox.favorite" => {
            let (team, channel) = (s("team"), s("channel"));
            let on = msg["on"].as_bool().unwrap_or(true);
            let found = inbox.with(|c| c.execute("UPDATE slack_conversations SET favorite = ?3 WHERE team = ?1 AND id = ?2", params![team, channel, on as i64])).unwrap_or(0) > 0;
            anyhow::ensure!(found, "no such conversation");
            inbox.touched();
            json!({ "op": "slack.inbox.favorited", "team": team, "channel": channel, "on": on })
        }
        "slack.inbox.mute" => {
            let m = me.context("Your Slack is not connected.")?;
            let (team, channel) = (s("team"), s("channel"));
            let on = msg["on"].as_bool().context("missing `on`")?;
            anyhow::ensure!(
                team == m.team_id && inbox.conversation(&team, &channel).is_some_and(|(kind, ..)| matches!(kind.as_str(), "channel" | "group")),
                "no such Slack channel"
            );
            let mut muted = None;
            app.slack.try_change(|cfg| {
                if let Some(current) = cfg.me.as_mut().filter(|current| current.user_token == m.user_token && current.step() == "ready") {
                    let mut on = on;
                    if msg["ifUnset"] == true {
                        on = *current.muted_channels.entry(channel.clone()).or_insert(on);
                    } else {
                        current.muted_channels.insert(channel.clone(), on);
                    }
                    muted = Some(on);
                }
            })?;
            let muted = muted.context("Your Slack connection changed. Try again.")?;
            inbox.touched();
            json!({ "op": "slack.inbox.muted", "team": team, "channel": channel, "on": muted })
        }
        "slack.inbox.people" => {
            let m = me.context("Your Slack is not connected.")?;
            json!({ "op": "slack.inbox.people", "team": m.team_id, "people": inbox.people(&m.team_id, &m.user_id) })
        }
        "slack.inbox.search" => {
            let m = me.context("Your Slack is not connected.")?;
            let query = crate::agents::clip(&s("query"), 256);
            json!({ "op": "slack.inbox.search", "matches": inbox.search(&m.team_id, &query)? })
        }
        "slack.inbox.threads" => {
            let m = me.context("Your Slack is not connected.")?;
            let offset = msg["offset"].as_u64().unwrap_or(0).min(i64::MAX as u64);
            let mut threads = inbox.threads(&m.team_id, &m.user_id, offset)?;
            let more = threads.len() > PAGE;
            threads.truncate(PAGE);
            json!({ "op": "slack.inbox.threads", "threads": threads, "more": more })
        }
        "slack.inbox.openThread" => {
            let m = me.context("Your Slack is not connected.")?;
            let (team, channel) = (s("team"), s("channel"));
            anyhow::ensure!(!team.is_empty() && !channel.is_empty(), "missing `team` or `channel`");
            anyhow::ensure!(team == m.team_id, "That Slack workspace is not connected here.");
            inbox.conversation(&team, &channel).context("no such conversation")?;
            load_conversation(app, &m.user_token, &team, &channel).await?;
            anyhow::ensure!(ready(app).is_some_and(|current| current.team_id == team && current.user_id == m.user_id), "Your Slack account changed while opening the thread.");
            inbox.with(|c| c.execute("UPDATE slack_conversations SET opened = 1 WHERE team = ?1 AND id = ?2", params![team, channel]))
                .filter(|updated| *updated > 0).context("Could not save the Slack conversation.")?;
            broadcast_list(app);
            json!({ "op": "slack.inbox.threadOpened", "team": team, "channel": channel })
        }
        "slack.inbox.openDm" => {
            let m = me.context("Your Slack is not connected.")?;
            let user = s("user");
            anyhow::ensure!(!user.is_empty() && user.bytes().all(|ch| ch.is_ascii_alphanumeric()), "Choose a Slack teammate.");
            let team = m.team_id;
            let v = app.slack.api(&m.user_token, "conversations.open", &[("users", &user)]).await?;
            let channel = v["channel"]["id"].as_str().context("Slack did not return a conversation.")?;
            let name = inbox.name_of(&team, &user).unwrap_or_else(|| user.clone());
            inbox.put_conversation(&team, channel, "im", &name, &user);
            load_conversation(app, &m.user_token, &team, channel).await?;
            anyhow::ensure!(ready(app).is_some_and(|current| current.team_id == team && current.user_id == m.user_id), "Your Slack account changed while opening the conversation.");
            inbox.with(|c| c.execute("UPDATE slack_conversations SET opened = 1 WHERE team = ?1 AND id = ?2", params![team, channel]))
                .filter(|updated| *updated > 0).context("Could not save the Slack conversation.")?;
            broadcast_list(app);
            json!({ "op": "slack.inbox.dmOpened", "team": team, "channel": channel })
        }
        // The first import's dialog was closed: in every window.
        "slack.inbox.sync.seen" => {
            set_progress(app, |p| p.seen = true);
            return Ok(());
        }
        // Again now, not at the connection's next hello.
        "slack.inbox.sync.retry" => {
            me.context("Your Slack is not connected.")?;
            inbox.due.store(false, Ordering::SeqCst);
            tokio::spawn(sync(app.clone()));
            json!({ "op": "slack.inbox.sync", "sync": sync_view(app) })
        }
        "slack.inbox.channels" => {
            let m = me.context("Your Slack is not connected.")?;
            let mut cursor = String::new();
            let mut channels = Vec::new();
            loop {
                let mut form = vec![("types", "public_channel,private_channel"), ("limit", "200"), ("exclude_archived", "true")];
                if !cursor.is_empty() {
                    form.push(("cursor", cursor.as_str()));
                }
                let v = app.slack.api(&m.user_token, "users.conversations", &form).await?;
                for c in v["channels"].as_array().into_iter().flatten() {
                    let Some(id) = c["id"].as_str() else { continue };
                    channels.push(json!({
                        "id": id,
                        "name": format!("#{}", c["name"].as_str().unwrap_or(id)),
                        "private": c["is_private"] == true,
                        "imported": inbox.imported(&m.team_id, id),
                    }));
                }
                cursor = v["response_metadata"]["next_cursor"].as_str().unwrap_or("").to_string();
                if cursor.is_empty() || channels.len() >= 2_000 {
                    break;
                }
            }
            channels.sort_by(|a, b| b["imported"].as_bool().cmp(&a["imported"].as_bool()).then_with(|| a["name"].as_str().cmp(&b["name"].as_str())));
            json!({ "op": "slack.inbox.channels", "team": m.team_id, "channels": channels })
        }
        "slack.inbox.import" => {
            let m = me.context("Your Slack is not connected.")?;
            let channel = s("channel");
            anyhow::ensure!(channel.starts_with(['C', 'G']) && channel.len() <= 20 && channel.chars().all(|c| c.is_ascii_alphanumeric()), "That is not a Slack channel.");
            let team = m.team_id.clone();
            if msg["on"].as_bool().unwrap_or(true) {
                let info = app.slack.api(&m.user_token, "conversations.info", &[("channel", &channel)]).await?;
                import_channel(app, &m, &info["channel"]).await?;
            } else {
                inbox.with(|c| {
                    c.execute("DELETE FROM slack_messages WHERE team = ?1 AND channel = ?2", params![team, channel])?;
                    c.execute("DELETE FROM slack_conversations WHERE team = ?1 AND id = ?2", params![team, channel])
                });
            }
            inbox.touched();
            json!({ "op": "slack.inbox.imported", "team": team, "channel": channel, "on": msg["on"].as_bool().unwrap_or(true) })
        }
        "slack.inbox.autoImport" => {
            let m = me.context("Your Slack is not connected.")?;
            let on = msg["on"].as_bool().unwrap_or(true);
            if on {
                // The channels he is in now stay as he chose them; only later ones come by themselves.
                let channels = direct_conversations(app, &m.user_token, "public_channel,private_channel").await?;
                for c in &channels {
                    if let Some(id) = c["id"].as_str() {
                        inbox.know_channel(&m.team_id, id);
                    }
                }
            }
            // Saved without telling the connection: nothing about it changes.
            app.slack.change(|c| {
                if let Some(me) = c.me.as_mut() {
                    me.auto_import = on;
                }
            });
            super::broadcast(app);
            json!({ "op": "slack.inbox.autoImported", "on": on })
        }
        "slack.inbox.send" => {
            let m = me.context("Your Slack is not connected.")?;
            let (team, channel, thread) = (s("team"), s("channel"), s("thread"));
            let text = msg["text"].as_str().unwrap_or("").trim().to_string();
            anyhow::ensure!(!text.is_empty(), "Write something first.");
            anyhow::ensure!(text.len() <= 40_000, "That message is too long for Slack.");
            inbox.conversation(&team, &channel).context("no such conversation")?;
            let escaped = outgoing_text(app, &team, &text, msg);
            let mut form = vec![("channel", channel.as_str()), ("text", escaped.as_str())];
            if !thread.is_empty() {
                form.push(("thread_ts", thread.as_str()));
            }
            share_publisher(app, &m).await;
            let v = app.slack.api(&m.user_token, "chat.postMessage", &form).await.map_err(|e| anyhow::anyhow!("Slack did not take it ({e:#})."))?;
            let mut posted = v["message"].clone();
            if posted["ts"].is_null() {
                posted["ts"] = v["ts"].clone();
            }
            if posted["user"].is_null() {
                posted["user"] = json!(m.user_id);
            }
            learn_message(app, &m.user_token, &team, &posted).await;
            inbox.put_message(&team, &channel, &posted, true);
            let ts = posted["ts"].as_str().unwrap_or("").to_string();
            send_message(app, &team, &channel, &ts);
            if !thread.is_empty() {
                send_message(app, &team, &channel, &thread);
            } else {
                // His own message: everything before it is read.
                inbox.with(|c| c.execute("UPDATE slack_conversations SET last_read = ?3 WHERE team = ?1 AND id = ?2 AND last_read < ?3", params![team, channel, ts]));
            }
            inbox.touched();
            json!({ "op": "slack.inbox.sent", "team": team, "channel": channel, "ts": ts })
        }
        // A file's bytes, fetched by yardd as him: the page never gets the
        // file's own address, and names the file by the message it is in.
        // `thumb`: the smaller picture Slack made of it, when there is one.
        "slack.inbox.file" => {
            let m = me.context("Your Slack is not connected.")?;
            let (team, channel, ts, id) = (s("team"), s("channel"), s("ts"), s("id"));
            let thumb = msg["thumb"] == true;
            let kept = inbox
                .with(|c| c.query_row("SELECT files FROM slack_messages WHERE team = ?1 AND channel = ?2 AND ts = ?3 AND deleted = 0", params![team, channel, ts], |r| r.get::<_, String>(0)).optional())
                .flatten()
                .context("no such message")?;
            let list: Vec<Value> = serde_json::from_str(&kept).unwrap_or_default();
            let stored = list.into_iter().find(|f| !id.is_empty() && f["id"] == id.as_str()).context("no such file")?;
            anyhow::ensure!(team == m.team_id, "This file belongs to a different Slack workspace.");
            let f = if stored["private"].as_str().is_none_or(str::is_empty) {
                file_info(app, &m.user_token, &id).await?
            } else {
                stored
            };
            let private = f["private"].as_str().filter(|u| !u.is_empty()).context("Open this file in Slack to see it.")?;
            let preview = f["preview"].as_str().filter(|u| thumb && !u.is_empty());
            let (sent, bytes) = match preview {
                Some(preview) => match app.slack.file_bytes(&m.user_token, preview).await {
                    Ok(file) => file,
                    Err(_) => app.slack.file_bytes(&m.user_token, private).await?,
                },
                None => app.slack.file_bytes(&m.user_token, private).await?,
            };
            // Slack's own word for what it is, else what the message said.
            let mime = if sent.is_empty() || sent == "application/octet-stream" { f["kind"].as_str().unwrap_or("").to_string() } else { sent };
            use base64::Engine;
            json!({ "op": "slack.inbox.file", "team": team, "channel": channel, "ts": ts, "id": id, "thumb": thumb, "mime": mime, "data": base64::engine::general_purpose::STANDARD.encode(bytes) })
        }
        // Files shared as him (`files`: name and base64 `data`, ten at most,
        // each as large as the socket carries), with what he wrote as their
        // comment. The message they make comes back as Slack's event.
        "slack.inbox.upload" => {
            let m = me.context("Your Slack is not connected.")?;
            anyhow::ensure!(m.files, "Allow files for your Slack on the Connectors page first.");
            let (team, channel, thread) = (s("team"), s("channel"), s("thread"));
            inbox.conversation(&team, &channel).context("no such conversation")?;
            let files = msg["files"].as_array().filter(|f| !f.is_empty()).context("Choose a file first.")?;
            anyhow::ensure!(files.len() <= 10, "Ten files at most in one message.");
            let mut shared = Vec::new();
            for f in files {
                let name: String = f["name"].as_str().unwrap_or("").chars().filter(|c| !c.is_control() && !matches!(c, '/' | '\\')).take(200).collect();
                let name = if name.trim().is_empty() { "file".to_string() } else { name.trim().to_string() };
                use base64::Engine;
                let bytes = base64::engine::general_purpose::STANDARD.decode(f["data"].as_str().unwrap_or("")).ok().filter(|b| !b.is_empty()).with_context(|| format!("{name} did not arrive whole."))?;
                anyhow::ensure!(bytes.len() <= crate::attachments::MAX_BYTES, "{name} is too large: the limit is {}.", crate::attachments::human_size(crate::attachments::MAX_BYTES as u64));
                let id = app.slack.file_put(&m.user_token, &name, bytes).await.map_err(|e| anyhow::anyhow!("Slack did not take {name} ({e:#})."))?;
                shared.push(json!({ "id": id, "title": name }));
            }
            let list = Value::Array(shared).to_string();
            let comment = match msg["text"].as_str().unwrap_or("").trim() {
                "" => String::new(),
                text => outgoing_text(app, &team, text, msg),
            };
            let mut form = vec![("files", list.as_str()), ("channel_id", channel.as_str())];
            if !thread.is_empty() {
                form.push(("thread_ts", thread.as_str()));
            }
            if !comment.is_empty() {
                form.push(("initial_comment", comment.as_str()));
            }
            share_publisher(app, &m).await;
            app.slack.api(&m.user_token, "files.completeUploadExternal", &form).await.map_err(|e| anyhow::anyhow!("Slack did not share it ({e:#})."))?;
            json!({ "op": "slack.inbox.uploaded", "team": team, "channel": channel })
        }
        "slack.inbox.react" => {
            let m = me.context("Your Slack is not connected.")?;
            let (team, channel, ts, name) = (s("team"), s("channel"), s("ts"), s("name"));
            anyhow::ensure!(!name.is_empty() && name.len() <= 100 && !name.contains(char::is_whitespace), "missing `name`");
            let add = msg["add"].as_bool().unwrap_or(true);
            let current = inbox.message(&team, &channel, &ts).context("no such message")?;
            let method = if add { "reactions.add" } else { "reactions.remove" };
            if let Err(e) = app.slack.api(&m.user_token, method, &[("channel", &channel), ("timestamp", &ts), ("name", &name)]).await {
                let text = format!("{e:#}");
                if !text.ends_with("already_reacted") && !text.ends_with("no_reaction") {
                    anyhow::bail!("Slack did not take it ({text}).");
                }
            }
            let mut list: Vec<Value> = current["reactions"].as_array().cloned().unwrap_or_default();
            toggle(&mut list, &name, &m.user_id, add);
            inbox.with(|c| c.execute("UPDATE slack_messages SET reactions = ?4 WHERE team = ?1 AND channel = ?2 AND ts = ?3", params![team, channel, ts, Value::Array(list).to_string()]));
            send_message(app, &team, &channel, &ts);
            json!({ "op": "slack.inbox.reacted", "team": team, "channel": channel, "ts": ts })
        }
        other => anyhow::bail!("unknown op `{other}`"),
    };
    let mut reply = reply;
    if !msg["ref"].is_null() {
        reply["ref"] = msg["ref"].clone();
    }
    let _ = direct.send(reply.to_string());
    if let Some((team, channel, messages)) = pending_files {
        queue_file_metadata(app, team, channel, messages);
    }
    Ok(())
}

/// Forgets every stored conversation (his Slack was disconnected).
pub fn forget(app: &App) {
    app.slack.inbox.with(|c| c.execute_batch("DELETE FROM slack_messages; DELETE FROM slack_conversations; DELETE FROM slack_users;"));
    app.slack.inbox.due.store(true, Ordering::SeqCst);
    set_progress(app, |p| *p = Progress::default());
    app.slack.inbox.touched();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agents_handle_becomes_a_mention_only_as_a_word() {
        assert_eq!(mention_handle("@reviewer look, cc @reviewer.", "reviewer", "UA"), "<@UA> look, cc <@UA>.");
        assert_eq!(mention_handle("@reviewers a@reviewer @reviewer-2 @reviewer.x", "reviewer", "UA"), "@reviewers a@reviewer @reviewer-2 @reviewer.x");
    }

    /// The reply box (`calledAgents` in ui/src/slackInbox.ts) reads the same
    /// cases: what it says a message calls is exactly what becomes a mention.
    #[test]
    fn the_reply_box_and_yardd_agree_on_what_calls_an_agent() {
        let cases: Vec<Value> = serde_json::from_str(include_str!("handle-calls.json")).unwrap();
        for c in cases {
            let (handle, text) = (c["handle"].as_str().unwrap(), c["text"].as_str().unwrap());
            let out = mention_handle(text, handle, "UA");
            assert_eq!(out.contains("<@UA>"), c["calls"].as_bool().unwrap(), "{text:?} for @{handle} became {out:?}");
        }
    }

    #[test]
    fn a_written_link_becomes_slacks_and_nothing_else_does() {
        assert_eq!(link_markup("see [the docs](https://example.com/a?b=1&amp;c=2) and [x](javascript:alert(1)) [y]"), "see <https://example.com/a?b=1&amp;c=2|the docs> and [x](javascript:alert(1)) [y]");
        assert_eq!(link_markup("[a|b](https://example.com) [ok](https://e.com/&lt;x)"), "[a|b](https://example.com) <https://e.com/&lt;x|ok>");
    }

    #[test]
    fn a_files_own_address_never_reaches_the_page() {
        let kept = json!([
            { "id": "F1", "name": "a.png", "url": "https://x.slack.com/files/U1/F1/a.png", "kind": "image/png", "size": 10, "private": "https://files.slack.com/files-pri/T-F1/a.png", "preview": "https://files.slack.com/files-tmb/T-F1/a_720.png", "w": 800, "h": 600 },
            { "name": "old.pdf", "url": "https://x.slack.com/files/U1/F2/old.pdf", "kind": "application/pdf" },
        ])
        .to_string();
        let shown = public_files(&kept, "T1", "D1");
        assert_eq!(shown[0], json!({ "id": "F1", "name": "a.png", "url": "https://x.slack.com/files/U1/F1/a.png", "kind": "image/png", "size": 10, "thumb": true, "w": 800, "h": 600 }));
        // Kept before files could be fetched: a link to Slack only.
        assert_eq!(shown[1], json!({ "name": "old.pdf", "url": "https://x.slack.com/files/U1/F2/old.pdf", "kind": "application/pdf" }));
        assert!(!shown.to_string().contains("files-pri") && !shown.to_string().contains("files-tmb"));
    }

    #[test]
    fn a_picked_name_becomes_a_mention_only_whole() {
        assert_eq!(mention_name("hi @Hugo Alves, and @Hugo Alvesson; @Hugo Alves", "Hugo Alves", "U1"), "hi <@U1>, and @Hugo Alvesson; <@U1>");
        assert_eq!(mention_name("mail a@Ana or @Ana.", "Ana", "U2"), "mail a@Ana or <@U2>.");
    }

    #[test]
    fn attachments_keep_their_words_and_a_safe_colour() {
        let m = json!({ "attachments": [
            { "color": "36a64f", "title": "Recovered", "title_link": "https://example.com/m", "text": "all *good*", "fields": [{ "title": "Value", "value": "0.002", "short": true }], "footer": "Datadog" },
            { "color": "red; x", "fallback": "only a fallback" },
            { "image_url": "https://example.com/x.png" },
        ] });
        let kept = attachments(&m);
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0], json!({ "color": "#36a64f", "title": "Recovered", "titleLink": "https://example.com/m", "text": "all *good*", "fields": [{ "title": "Value", "value": "0.002", "short": true }], "footer": "Datadog" }));
        assert_eq!(kept[1], json!({ "text": "only a fallback" }));
        assert_eq!(attachment_line(&Value::Array(kept).to_string()), "Recovered");
        assert_eq!(face_url("javascript:alert(1)"), "");
        assert_eq!(face_url("https://avatars.slack-edge.com/a_72.png"), "https://avatars.slack-edge.com/a_72.png");
    }

    #[test]
    fn mentions_are_user_ids_only() {
        assert_eq!(mentions("hi <@U1ABC> and <@W2XYZ|ana>, not <#C1|general> or <@B1>"), ["U1ABC", "W2XYZ"]);
    }

    #[test]
    fn messages_are_kept_edited_deleted_and_counted_in_threads() {
        let dir = std::env::temp_dir().join(format!("yard-inbox-test-{}", std::process::id()));
        let inbox = Inbox::open(&dir);
        inbox.put_conversation("T", "D1", "im", "Ana", "U2");
        inbox.put_message("T", "D1", &json!({ "ts": "1.000100", "user": "U2", "text": "hi" }), true);
        inbox.put_message("T", "D1", &json!({ "ts": "2.000100", "user": "U2", "text": "a thread", "reply_count": 0 }), true);
        inbox.put_message("T", "D1", &json!({ "ts": "3.000100", "user": "U1", "text": "reply", "thread_ts": "2.000100" }), true);
        inbox.put_message("T", "D1", &json!({ "ts": "1.000100", "user": "U2", "text": "hi!", "edited": { "ts": "4.0" } }), true);
        let parent = inbox.message("T", "D1", "2.000100").unwrap();
        assert_eq!(parent["replyCount"], 1);
        // A reply loaded from history was in Slack's count already; seen live again, nothing changes.
        inbox.put_message("T", "D1", &json!({ "ts": "2.000100", "user": "U2", "text": "a thread", "reply_count": 2 }), false);
        inbox.put_message("T", "D1", &json!({ "ts": "3.500100", "user": "U2", "text": "older reply", "thread_ts": "2.000100" }), false);
        inbox.put_message("T", "D1", &json!({ "ts": "3.000100", "user": "U1", "text": "reply", "thread_ts": "2.000100" }), true);
        assert_eq!(inbox.message("T", "D1", "2.000100").unwrap()["replyCount"], 2);
        let edited = inbox.message("T", "D1", "1.000100").unwrap();
        assert_eq!((edited["text"].as_str(), edited["edited"].as_bool()), (Some("hi!"), Some(true)));
        // The list: the newest top-level message, and what the owner has not read.
        inbox.put_member("T", &json!({ "id": "U2", "profile": { "display_name": "Ana", "image_72": "https://example.com/ana.png" } }));
        inbox.put_member("T", &json!({ "id": "U9", "real_name": "Old Bot", "is_bot": true }));
        assert_eq!(inbox.people("T", "U1"), [json!({ "id": "U2", "name": "Ana", "face": "https://example.com/ana.png" })]);
        inbox.with(|c| c.execute("UPDATE slack_conversations SET favorite = 1 WHERE id = 'D1'", []));
        let list = inbox.list("U1");
        assert_eq!((list[0]["favorite"].as_bool(), list[0]["face"].as_str()), (Some(true), Some("https://example.com/ana.png")));
        assert_eq!(list[0]["lastTs"], "2.000100");
        assert_eq!(list[0]["unread"], 2);
        assert_eq!(list[0]["preview"], "a thread");
        assert_eq!(list[0]["mentions"], 0);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_channel_counts_the_unread_messages_that_mention_him() {
        let dir = std::env::temp_dir().join(format!("yard-inbox-mentions-{}", std::process::id()));
        let inbox = Inbox::open(&dir);
        inbox.put_conversation("T", "C1", "channel", "#eng", "");
        inbox.with(|c| c.execute("UPDATE slack_conversations SET imported = 1 WHERE id = 'C1'", []));
        for (ts, user, text) in [
            ("1.000100", "U2", "plain news"),
            ("2.000100", "U2", "<@U1> can you look?"),
            ("3.000100", "U2", "<@U1|gio> again"),
            ("4.000100", "U2", "<!here> standup"),
            ("5.000100", "U2", "<@U12> not him"),
            ("6.000100", "U1", "<@U1> his own"),
        ] {
            inbox.put_message("T", "C1", &json!({ "ts": ts, "user": user, "text": text }), true);
        }
        // A reply in a thread that mentions him does not count on the channel.
        inbox.put_message("T", "C1", &json!({ "ts": "7.000100", "user": "U2", "text": "<@U1> in a thread", "thread_ts": "1.000100" }), true);
        let list = inbox.list("U1");
        assert_eq!((list[0]["unread"].as_i64(), list[0]["mentions"].as_i64()), (Some(5), Some(3)), "{list:?}");
        // Read up to the second message: what is left.
        inbox.with(|c| c.execute("UPDATE slack_conversations SET last_read = '2.000100' WHERE id = 'C1'", []));
        let list = inbox.list("U1");
        assert_eq!((list[0]["unread"].as_i64(), list[0]["mentions"].as_i64()), (Some(3), Some(2)), "{list:?}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn threads_include_live_channels_and_attachment_mentions() {
        let dir = std::env::temp_dir().join(format!("yard-inbox-threads-{}", std::process::id()));
        let inbox = Inbox::open(&dir);
        inbox.put_conversation("T", "C1", "channel", "#eng", "");
        inbox.put_member("T", &json!({ "id": "U2", "profile": { "display_name": "Ana", "image_72": "https://example.com/ana.png" } }));
        inbox.put_member("T", &json!({ "id": "U1ABC", "real_name": "Gio" }));
        inbox.put_message("T", "C1", &json!({ "ts": "1.000100", "user": "U2", "text": "*hello* root", "reply_count": 1 }), true);
        inbox.put_message("T", "C1", &json!({ "ts": "2.000100", "user": "U2", "text": "<@U1ABC> reply", "thread_ts": "1.000100" }), true);
        // Integrations often put the mention in an attachment rather than `text`.
        inbox.put_message("T", "C1", &json!({ "ts": "3.000100", "user": "U2", "text": "", "attachments": [{ "text": "<@U1ABC> alert" }] }), true);
        let threads = inbox.threads("T", "U1ABC", 0).unwrap();
        assert_eq!(threads.len(), 2, "{threads:?}");
        let root = threads.iter().find(|t| t["thread"] == "1.000100").unwrap();
        assert_eq!((root["preview"].as_str(), root["previewRaw"].as_str(), root["mention"].as_str()), (Some("*hello* root"), Some("*hello* root"), Some("2.000100")));
        assert_eq!((root["author"].as_str(), root["face"].as_str()), (Some("Ana"), Some("https://example.com/ana.png")));
        assert_eq!(threads[0]["mention"], "3.000100", "an attachment mention is a thread entry too: {threads:?}");
        assert_eq!(threads[0]["previewRaw"], "<@U1ABC> alert");
        assert_eq!(threads[0]["users"]["U1ABC"], "Gio", "{threads:?}");
        assert!(inbox.list("U1ABC").as_array().unwrap().is_empty(), "an unimported channel is not listed before it is opened");
        inbox.with(|c| c.execute("UPDATE slack_conversations SET opened = 1 WHERE id = 'C1'", []));
        let list = inbox.list("U1");
        assert_eq!((list[0]["imported"].as_bool(), list[0]["opened"].as_bool()), (Some(false), Some(true)), "its page is reachable without importing it");
        let _ = std::fs::remove_dir_all(dir);
    }
}
