pub const PREFIX: &str = "pc-";
const NAME_MAX: usize = 32;
const TOOLS_MAX: usize = 16;

pub fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= NAME_MAX && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

pub fn offered<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut kept: Vec<String> = names.filter(|n| valid_name(n)).map(str::to_string).collect();
    kept.sort();
    kept.dedup();
    kept.truncate(TOOLS_MAX);
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names_are_offered_once() {
        let many = ["figma", "figma", "Figma", "a b", "a.b", "", "notes-2"];
        assert_eq!(offered(many.into_iter()), ["figma", "notes-2"]);
        assert!(!valid_name(&"x".repeat(NAME_MAX + 1)));
    }
}
