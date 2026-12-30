use std::time::Duration;

pub const EVERY: Duration = Duration::from_secs(3);
pub const LIMIT: Duration = Duration::from_secs(5);
pub const LIMIT_AFTER_SLEEP: Duration = Duration::from_secs(3);

#[derive(Debug, PartialEq)]
pub enum Beat {
    Rest,
    Ask,
    Dead,
}

#[derive(Default)]
pub struct Pulse {
    now: Duration,
    wall: Duration,
    read: u64,
    last: Duration,
    deadline: Option<Duration>,
}

impl Pulse {
    pub fn new(wall: Duration) -> Self {
        Pulse { wall, ..Default::default() }
    }

    pub fn beat(&mut self, now: Duration, wall: Duration, read: u64) -> Beat {
        let slept = wall.saturating_sub(self.wall).saturating_sub(now.saturating_sub(self.now)) > LIMIT_AFTER_SLEEP;
        self.now = now;
        self.wall = wall;
        if read != self.read {
            self.read = read;
            self.deadline = None;
        }
        if slept {
            return self.ask(LIMIT_AFTER_SLEEP);
        }
        match self.deadline {
            Some(deadline) if now >= deadline => Beat::Dead,
            Some(_) => Beat::Rest,
            None if now.saturating_sub(self.last) >= EVERY => self.ask(LIMIT),
            None => Beat::Rest,
        }
    }

    fn ask(&mut self, limit: Duration) -> Beat {
        self.last = self.now;
        self.deadline = Some(self.now + limit);
        Beat::Ask
    }
}

pub fn worth_showing(shown: Option<u32>, measured: u32) -> bool {
    shown.is_none_or(|shown| shown.abs_diff(measured) >= 15.max(shown / 3))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(secs: u64) -> Duration {
        Duration::from_secs(secs)
    }

    #[test]
    fn a_silent_link_is_dead_five_seconds_after_it_was_asked() {
        let mut pulse = Pulse::new(at(1000));
        let beats: Vec<Beat> = (1..=8).map(|s| pulse.beat(at(s), at(1000 + s), 0)).collect();
        assert_eq!(beats.iter().position(|b| *b == Beat::Ask), Some(2));
        assert_eq!(beats.iter().position(|b| *b == Beat::Dead), Some(7));
    }

    #[test]
    fn any_byte_keeps_a_slow_link_alive() {
        let mut pulse = Pulse::new(at(0));
        for s in 1..=120 {
            assert_ne!(pulse.beat(at(s), at(s), s), Beat::Dead, "a long download is not silence");
        }
    }

    #[test]
    fn waking_up_asks_at_once_and_waits_less() {
        let mut pulse = Pulse::new(at(0));
        assert_eq!(pulse.beat(at(1), at(1), 1), Beat::Rest);
        assert_eq!(pulse.beat(at(2), at(3602), 1), Beat::Ask);
        assert_eq!(pulse.beat(at(4), at(3604), 1), Beat::Rest);
        assert_eq!(pulse.beat(at(5), at(3605), 1), Beat::Dead);
    }

    #[test]
    fn a_round_trip_is_shown_again_only_when_it_moved() {
        assert!(worth_showing(None, 40));
        assert!(!worth_showing(Some(40), 50));
        assert!(worth_showing(Some(40), 56));
        assert!(!worth_showing(Some(300), 360));
    }
}
