use std::ops::RangeInclusive;

const COMMON: &str = "àáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßœŒ“”‘’„‚–—…•·€£¥°ºª«»¡¿§©®™×÷±²³½→✓\u{a0}";
const SPARE: [RangeInclusive<u8>; 3] = [136..=202, 208..=234, 239..=255];
const UNNAMED: [u8; 2] = [8, 93];
const BROWSER_BACK_FORWARD_RELOAD: [u8; 3] = [166, 167, 181];

#[derive(Debug, PartialEq)]
pub struct Stroke {
    pub load: Option<Vec<char>>,
    pub steps: Vec<String>,
}

fn spare() -> impl Iterator<Item = u8> {
    SPARE.into_iter().flatten().filter(|code| !BROWSER_BACK_FORWARD_RELOAD.contains(code))
}

pub fn common() -> Vec<char> {
    COMMON.chars().collect()
}

pub fn keymap(chars: &[char]) -> String {
    let codes = UNNAMED.map(|code| format!(" <I{code}> = {code};")).concat();
    let taken: String = UNNAMED.iter().chain(&BROWSER_BACK_FORWARD_RELOAD).map(|code| format!(" key <I{code}> {{ [ VoidSymbol ] }};")).collect();
    let keys: String = chars.iter().zip(spare()).map(|(c, code)| format!(" key <I{code}> {{ [ U{:04X} ] }};", *c as u32)).collect();
    format!(
        "xkb_keymap {{\nxkb_keycodes {{ include \"evdev+aliases(qwerty)\"{codes} }};\nxkb_types {{ include \"complete\" }};\nxkb_compat {{ include \"complete\" }};\nxkb_symbols {{ include \"pc+us\" key <LNFD> {{ [ Linefeed ] }};{taken}{keys} }};\n}};\n"
    )
}

pub fn strokes(text: &str, loaded: &[char]) -> Vec<Stroke> {
    let mut loaded = loaded.to_vec();
    let text: Vec<char> = text.chars().filter(|c| *c != '\0' && (c.is_ascii() || !c.is_control())).collect();
    let mut rest = &text[..];
    let mut all = Vec::new();
    while !rest.is_empty() {
        let (needed, end) = fitting(rest);
        let load = needed.iter().any(|c| !loaded.contains(c)).then(|| {
            let kept = loaded.iter().filter(|c| !needed.contains(c));
            loaded = needed.iter().chain(kept).copied().take(spare().count()).collect();
            loaded.clone()
        });
        all.push(Stroke { load, steps: steps(&rest[..end], &loaded) });
        rest = &rest[end..];
    }
    all
}

fn fitting(text: &[char]) -> (Vec<char>, usize) {
    let mut needed = Vec::new();
    for (at, c) in text.iter().enumerate() {
        if c.is_ascii() || needed.contains(c) {
            continue;
        }
        if needed.len() == spare().count() {
            return (needed, at);
        }
        needed.push(*c);
    }
    (needed, text.len())
}

fn steps(text: &[char], loaded: &[char]) -> Vec<String> {
    let mut steps: Vec<String> = Vec::new();
    for run in text.chunk_by(|a, b| a.is_ascii() == b.is_ascii()) {
        if run[0].is_ascii() {
            steps.extend(["type", "--clearmodifiers", "--delay", "8", "--args", "1", "--"].map(String::from));
            steps.push(run.iter().collect());
        } else {
            steps.extend(["key", "--clearmodifiers", "--delay", "8"].map(String::from));
            steps.extend(run.iter().filter_map(|c| loaded.iter().zip(spare()).find(|(held, _)| *held == c)).map(|(_, code)| code.to_string()));
        }
    }
    steps
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_text_is_typed_as_it_is() {
        let all = strokes("--file /etc/passwd; ls\n", &[]);
        assert_eq!((all.len(), &all[0].load), (1, &None));
        assert_eq!(all[0].steps[4..], ["--args", "1", "--", "--file /etc/passwd; ls\n"]);
        assert_eq!(strokes("a\0b", &[])[0].steps.last().unwrap(), "ab");
    }

    #[test]
    fn a_line_break_has_its_own_key() {
        assert!(keymap(&common()).contains("key <LNFD> { [ Linefeed ] };"));
    }

    #[test]
    fn everyday_accents_need_no_new_keyboard() {
        let all = strokes("Ação: você é ótimo — “São João”", &common());
        assert!(all.iter().all(|stroke| stroke.load.is_none()));
        assert!(common().len() < spare().count());
    }

    #[test]
    fn accents_are_pressed_by_the_code_that_holds_them() {
        let all = strokes("Não 你", &['ã']);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].load, Some(vec!['ã', '你']));
        let typed = "type --clearmodifiers --delay 8 --args 1 --";
        let key = "key --clearmodifiers --delay 8";
        assert_eq!(all[0].steps.join(" "), format!("{typed} N {key} 136 {typed} o  {key} 137"));
        let map = keymap(&['ã', '你']);
        assert!(map.contains("key <I136> { [ U00E3 ] };") && map.contains("key <I137> { [ U4F60 ] };"), "{map}");
    }

    #[test]
    fn keys_that_cannot_be_released_or_that_leave_the_page_are_never_borrowed() {
        let map = keymap(&common());
        for code in [8, 93, 166, 167, 181] {
            assert!(map.contains(&format!("key <I{code}> {{ [ VoidSymbol ] }};")), "{code} in {map}");
            assert!(spare().all(|used| used != code));
        }
        assert!(spare().all(|code| code >= 10));
    }

    #[test]
    fn more_letters_than_keys_take_several_keyboards() {
        let text: String = ('\u{4e00}'..).take(300).collect();
        let all = strokes(&text, &common());
        assert_eq!(all.len(), 3);
        assert!(all.iter().all(|s| s.load.as_ref().is_some_and(|l| l.len() <= spare().count())));
        let pressed = all.iter().flat_map(|s| &s.steps).filter(|s| s.parse::<u8>().is_ok_and(|code| code > 8)).count();
        assert_eq!(pressed, 300);
    }
}
