mod application;
mod domain;
mod infra;

pub use application::browser;
pub use application::computer::{allowed, cdp, launches, screen, tools};
pub use application::setup::{begin_install, install, status};
pub use infra::desktop::Computer;
