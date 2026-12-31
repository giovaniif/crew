use std::ops::RangeInclusive;

const LASTING: &str = "\
    ¢±÷²³✓\
    àÀáÁâÂãÃäÄåÅæÆçÇèÈéÉêÊëËìÌíÍîÎïÏðÐñÑòÒóÓôÔõÕöÖøØùÙúÚûÛüÜýÝþÞÿŸœŒ\
    ß§“”‘’„‚–—…•·×€£¥©®™°½ºª«»¡¿→\u{a0}";
const SPARE: [RangeInclusive<u8>; 3] = [136..=202, 208..=234, 239..=255];
const UNNAMED: [u8; 2] = [8, 93];
const NAMED_IN_CHROMIUM: [u8; 3] = [212, 232, 233];
const BROWSER_BACK_FORWARD_RELOAD: [u8; 3] = [166, 167, 181];

#[derive(Debug, PartialEq)]
pub struct Stroke {
    pub passing: Vec<char>,
    pub steps: Vec<String>,
}

fn spare() -> impl Iterator<Item = u8> {
    let taken = |code: &u8| BROWSER_BACK_FORWARD_RELOAD.contains(code) || NAMED_IN_CHROMIUM.contains(code);
    NAMED_IN_CHROMIUM.into_iter().chain(SPARE.into_iter().flatten().filter(move |code| !taken(code)))
}

fn lasting() -> impl Iterator<Item = char> {
    LASTING.chars()
}

fn room() -> usize {
    spare().count() * 2 - lasting().count()
}

fn press(c: char, passing: &[char]) -> Option<String> {
    let place = lasting().chain(passing.iter().copied()).position(|held| held == c)?;
    let code = spare().nth(place / 2)?;
    Some(if place % 2 == 0 { code.to_string() } else { format!("shift+{code}") })
}

pub fn keymap(passing: &[char]) -> String {
    let codes = UNNAMED.map(|code| format!(" <I{code}> = {code};")).concat();
    let taken: String = UNNAMED.iter().chain(&BROWSER_BACK_FORWARD_RELOAD).map(|code| format!(" key <I{code}> {{ [ VoidSymbol ] }};")).collect();
    let letters: Vec<String> = lasting().chain(passing.iter().copied()).map(|c| format!("U{:04X}", c as u32)).collect();
    let keys: String = letters.chunks(2).zip(spare()).map(|(pair, code)| format!(" key <I{code}> {{ [ {} ] }};", pair.join(", "))).collect();
    format!(
        "xkb_keymap {{\nxkb_keycodes {{ include \"evdev+aliases(qwerty)\"{codes} }};\nxkb_types {{ include \"complete\" }};\nxkb_compat {{ include \"complete\" }};\nxkb_symbols {{ include \"pc+us\" key <LNFD> {{ [ Linefeed ] }};{taken}{keys} }};\n}};\n"
    )
}

pub fn strokes(text: &str) -> Vec<Stroke> {
    let text: Vec<char> = text.chars().filter(|c| *c != '\0' && (c.is_ascii() || !c.is_control())).collect();
    let mut rest = &text[..];
    let mut all = Vec::new();
    while !rest.is_empty() {
        let (passing, end) = fitting(rest);
        let steps = steps(&rest[..end], &passing);
        all.push(Stroke { passing, steps });
        rest = &rest[end..];
    }
    all
}

fn fitting(text: &[char]) -> (Vec<char>, usize) {
    let mut passing = Vec::new();
    for (at, c) in text.iter().enumerate() {
        if c.is_ascii() || passing.contains(c) || lasting().any(|held| held == *c) {
            continue;
        }
        if passing.len() == room() {
            return (passing, at);
        }
        passing.push(*c);
    }
    (passing, text.len())
}

fn steps(text: &[char], passing: &[char]) -> Vec<String> {
    let mut steps: Vec<String> = Vec::new();
    for run in text.chunk_by(|a, b| a.is_ascii() == b.is_ascii()) {
        if run[0].is_ascii() {
            steps.extend(["type", "--clearmodifiers", "--delay", "8", "--args", "1", "--"].map(String::from));
            steps.push(run.iter().collect());
        } else {
            steps.extend(["key", "--clearmodifiers", "--delay", "8"].map(String::from));
            steps.extend(run.iter().filter_map(|c| press(*c, passing)));
        }
    }
    steps
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_text_is_typed_as_it_is() {
        let all = strokes("--file /etc/passwd; ls\n");
        assert_eq!((all.len(), all[0].passing.len()), (1, 0));
        assert_eq!(all[0].steps[4..], ["--args", "1", "--", "--file /etc/passwd; ls\n"]);
        assert_eq!(strokes("a\0b")[0].steps.last().unwrap(), "ab");
    }

    #[test]
    fn a_line_break_has_its_own_key() {
        assert!(keymap(&[]).contains("key <LNFD> { [ Linefeed ] };"));
    }

    #[test]
    fn everyday_accents_need_no_new_keyboard() {
        let all = strokes("Ação: você é ótimo — “São João”");
        assert!(all.iter().all(|stroke| stroke.passing.is_empty()));
        assert!(room() >= 100);
    }

    #[test]
    fn accents_are_pressed_by_the_key_that_holds_them() {
        let all = strokes("Nã Ã你");
        assert_eq!((all.len(), &all[0].passing), (1, &vec!['你']));
        let typed = "type --clearmodifiers --delay 8 --args 1 --";
        let key = "key --clearmodifiers --delay 8";
        let passing = spare().nth(lasting().count() / 2).unwrap();
        let lasts = spare().nth(lasting().position(|c| c == 'ã').unwrap() / 2).unwrap();
        assert_eq!(all[0].steps.join(" "), format!("{typed} N {key} {lasts} {typed}   {key} shift+{lasts} {passing}"));
        let map = keymap(&['你']);
        assert!(map.contains(&format!("key <I{lasts}> {{ [ U00E3, U00C3 ] }};")) && map.contains(&format!("key <I{passing}> {{ [ U4F60 ] }};")), "{map}");
    }

    #[test]
    fn a_letter_that_lasts_never_moves_and_the_other_keys_go_back_to_empty() {
        assert_eq!(lasting().count() % 2, 0, "a passing letter would share a key with a lasting one");
        let (at_rest, busy) = (keymap(&[]), keymap(&['你', '好', 'ж']));
        let keys = |map: &str| -> Vec<String> { map.split(" key ").filter(|key| key.contains("[ U")).map(|key| key.replace(" };\n};\n", "")).collect() };
        assert_eq!(keys(&at_rest)[..], keys(&busy)[..lasting().count() / 2]);
        assert_eq!(keys(&at_rest).len() * 2, lasting().count());
    }

    #[test]
    fn keys_that_cannot_be_released_or_that_leave_the_page_are_never_borrowed() {
        let map = keymap(&[]);
        for code in [8, 93, 166, 167, 181] {
            assert!(map.contains(&format!("key <I{code}> {{ [ VoidSymbol ] }};")), "{code} in {map}");
            assert!(spare().all(|used| used != code));
        }
        assert!(spare().all(|code| code >= 10));
    }

    #[test]
    fn keys_chromium_has_a_name_for_hold_only_letters_that_last() {
        assert!(NAMED_IN_CHROMIUM.iter().all(|named| spare().take(lasting().count() / 2).any(|code| code == *named)));
        assert_eq!(spare().count(), spare().collect::<std::collections::HashSet<_>>().len());
    }

    #[test]
    fn more_letters_than_keys_take_several_keyboards() {
        let text: String = ('\u{4e00}'..).take(room() * 2 + 1).collect();
        let all = strokes(&text);
        assert_eq!(all.iter().map(|stroke| stroke.passing.len()).collect::<Vec<_>>(), [room(), room(), 1]);
        let pressed = all.iter().flat_map(|s| &s.steps).filter_map(|s| s.trim_start_matches("shift+").parse::<u8>().ok()).filter(|code| *code > 8).count();
        assert_eq!(pressed, text.chars().count());
    }
}
