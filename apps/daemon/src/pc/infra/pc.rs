use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};

use serde_json::Value;
use tokio::sync::{mpsc::UnboundedSender, oneshot};

struct Window {
    tools: Vec<String>,
    out: UnboundedSender<String>,
}

#[derive(Clone, Default)]
pub struct Upstream {
    pub init: Option<Value>,
    pub session: Option<String>,
    pub version: Option<String>,
}

#[derive(Default)]
pub struct Bridge {
    pub upstream: Mutex<Upstream>,
    pub opening: tokio::sync::Mutex<()>,
}

#[derive(Default)]
struct Inner {
    windows: HashMap<u64, Window>,
    waiting: HashMap<u64, (u64, oneshot::Sender<Value>)>,
    bridges: HashMap<(String, String), Arc<Bridge>>,
}

#[derive(Default)]
pub struct Pc {
    next: AtomicU64,
    inner: Mutex<Inner>,
}

pub struct Link {
    pc: Arc<Pc>,
    id: u64,
}

impl Drop for Link {
    fn drop(&mut self) {
        let mut inner = self.pc.inner.lock().unwrap();
        inner.windows.remove(&self.id);
        inner.waiting.retain(|_, (window, _)| *window != self.id);
    }
}

impl Pc {
    pub fn link(self: &Arc<Self>) -> Link {
        Link { pc: self.clone(), id: self.number() }
    }

    fn number(&self) -> u64 {
        self.next.fetch_add(1, Ordering::Relaxed) + 1
    }

    pub(in crate::pc) fn offer(&self, link: &Link, tools: Vec<String>, out: UnboundedSender<String>) {
        let mut inner = self.inner.lock().unwrap();
        if tools.is_empty() {
            inner.windows.remove(&link.id);
            inner.waiting.retain(|_, (window, _)| *window != link.id);
        } else {
            inner.windows.insert(link.id, Window { tools, out });
        }
    }

    pub(in crate::pc) fn tools(&self) -> Vec<String> {
        let mut all: Vec<String> = self.inner.lock().unwrap().windows.values().flat_map(|w| w.tools.clone()).collect();
        all.sort();
        all.dedup();
        all
    }

    pub(in crate::pc) fn send(&self, tool: &str, build: impl FnOnce(u64) -> String) -> Option<(u64, oneshot::Receiver<Value>)> {
        let id = self.number();
        let mut inner = self.inner.lock().unwrap();
        let (window, out) =
            inner.windows.iter().filter(|(_, w)| w.tools.iter().any(|t| t == tool)).max_by_key(|(id, _)| **id).map(|(id, w)| (*id, w.out.clone()))?;
        let (answer, answered) = oneshot::channel();
        inner.waiting.insert(id, (window, answer));
        out.send(build(id)).ok()?;
        Some((id, answered))
    }

    pub(in crate::pc) fn answer(&self, link: &Link, id: u64, reply: Value) {
        let mut inner = self.inner.lock().unwrap();
        if inner.waiting.get(&id).is_some_and(|(window, _)| *window == link.id) {
            if let Some((_, answer)) = inner.waiting.remove(&id) {
                let _ = answer.send(reply);
            }
        }
    }

    pub(in crate::pc) fn give_up(&self, id: u64) {
        self.inner.lock().unwrap().waiting.remove(&id);
    }

    pub(in crate::pc) fn bridge(&self, sid: &str, tool: &str) -> Arc<Bridge> {
        self.inner.lock().unwrap().bridges.entry((sid.into(), tool.into())).or_default().clone()
    }

    pub(in crate::pc) fn forget(&self, sid: &str, tool: &str) -> Option<Arc<Bridge>> {
        self.inner.lock().unwrap().bridges.remove(&(sid.into(), tool.into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc::unbounded_channel;

    #[test]
    fn the_newest_window_is_asked_and_only_it_can_answer() {
        let pc = Arc::new(Pc::default());
        let (first, second) = (pc.link(), pc.link());
        let (out1, mut in1) = unbounded_channel();
        let (out2, mut in2) = unbounded_channel();
        pc.offer(&first, vec!["figma".into()], out1);
        pc.offer(&second, vec!["figma".into()], out2);
        let (id, mut answered) = pc.send("figma", |id| id.to_string()).unwrap();
        assert!(in1.try_recv().is_err() && in2.try_recv().is_ok());
        pc.answer(&first, id, Value::from("forged"));
        assert!(answered.try_recv().is_err());
        pc.answer(&second, id, Value::from("ok"));
        assert_eq!(answered.try_recv().unwrap(), "ok");
        drop(second);
        assert!(pc.send("figma", |id| id.to_string()).is_some() && in1.try_recv().is_ok());
        drop(first);
        assert!(pc.send("figma", |id| id.to_string()).is_none());
        assert!(pc.tools().is_empty());
    }

    #[test]
    fn a_window_that_leaves_ends_what_it_was_asked() {
        let pc = Arc::new(Pc::default());
        let link = pc.link();
        let (out, _in) = unbounded_channel();
        pc.offer(&link, vec!["figma".into()], out);
        let (_, mut answered) = pc.send("figma", |id| id.to_string()).unwrap();
        pc.offer(&link, Vec::new(), unbounded_channel().0);
        assert!(matches!(answered.try_recv(), Err(oneshot::error::TryRecvError::Closed)));
    }
}
