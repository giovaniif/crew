const HELD_FOR_MS: u64 = 5 * 60 * 1000;

pub struct Lease {
    pub sid: String,
    pub turn: Option<u64>,
    pub used_at: u64,
}

impl Lease {
    pub fn is_held_by(&self, sid: &str, current_turn: Option<u64>) -> bool {
        self.sid == sid && self.turn == current_turn
    }

    pub fn blocks(&self, sid: &str, holders_turn: Option<u64>, now: u64) -> bool {
        self.sid != sid && self.turn.is_some() && self.turn == holders_turn && now.saturating_sub(self.used_at) < HELD_FOR_MS
    }
}

#[derive(Default, Clone, Copy)]
pub struct Owner {
    pub pages: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lease(turn: Option<u64>) -> Lease {
        Lease { sid: "s1".into(), turn, used_at: 1000 }
    }

    #[test]
    fn a_session_blocks_others_only_during_the_turn_that_took_the_computer() {
        assert!(lease(Some(7)).blocks("s2", Some(7), 2000));
        assert!(!lease(Some(7)).blocks("s1", Some(7), 2000));
        assert!(!lease(Some(7)).blocks("s2", None, 2000), "its turn ended");
        assert!(!lease(Some(7)).blocks("s2", Some(9), 2000), "it is on a later turn that never used it");
        assert!(!lease(None).blocks("s2", None, 2000), "taken between turns");
        assert!(!lease(Some(7)).blocks("s2", Some(7), 1000 + HELD_FOR_MS), "unused for a while");
    }

    #[test]
    fn a_lease_ends_with_its_turn() {
        assert!(lease(Some(7)).is_held_by("s1", Some(7)));
        assert!(!lease(Some(7)).is_held_by("s1", None));
        assert!(!lease(Some(7)).is_held_by("s1", Some(9)));
        assert!(!lease(Some(7)).is_held_by("s2", Some(7)));
    }
}
