mod application;
mod domain;
mod infra;

pub use application::computer::{allowed, cdp, launches, screen, tools};
pub use infra::desktop::{status, Computer};
