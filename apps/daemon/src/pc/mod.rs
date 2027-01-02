mod application;
mod domain;
mod infra;

pub use application::pc::{allowed, handle, is_server, launches, proxy};
pub use infra::pc::Pc;
