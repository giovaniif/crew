mod application;
mod domain;
mod infra;

pub use application::lifecycle::{check_service_tier, create_session, delete_session};
pub use application::sessions::{
    approval_resolved, approve, begin, deliver, drop_queue, fail_turn, follow_up, interrupt, resume_claude_after_quota, resume_slack_access, send_artifact_now,
    send_message, start_engine, start_queued, start_task_turn, take_message,
};
pub use domain::lifecycle::{title_from, SESSION_TITLE_LIMIT};
pub use domain::meta::{default_permission, queued_reason, Access, ClaudeResumeHold, Meta, Task, Worktree, PERMISSIONS};
pub use domain::sessions::{combine, Taken};

pub mod approvals {
    pub use super::application::approvals::run;
    pub use super::domain::approvals::{asks, Wait};
    pub use super::infra::approvals::{crew_link, rebuild, track};
}

pub mod attachments {
    pub use super::application::attachments::{get, put};
    pub use super::domain::attachments::{is_inline_image, prompt_text, WS_MAX_MESSAGE};
    pub use super::infra::attachments::resolve;
}

pub mod handoff {
    pub use super::application::handoff::{carried_brief, handle, switch};
    pub use super::domain::handoff::{internal, targets_host};
}

pub mod history {
    pub use super::domain::history::{brief_event, fit_whole, opens_turn, output, page, Ask};
}

pub mod import {
    pub use super::application::import::handle;
}

pub mod naming {
    pub use super::application::naming::run;
    pub use super::domain::naming::due;
}

pub mod origins {
    pub use super::application::origins::{answer, capped, deliver_agent_reply, engine_text, from_hub, run, turn_permission};
    pub use super::domain::origins::{
        answer_text, attr, escape_data, from_somebody_else, kind, next_hops, read_only, slack_guest, slack_permission, slack_place, wants_approval_note, Owed,
        MAX_HOPS,
    };
}

pub mod store {
    pub use super::infra::store::{open, LineGuard, Loaded, Store};
}
