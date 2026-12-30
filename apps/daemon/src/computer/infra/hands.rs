use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, Command};
use tokio::sync::{oneshot, Mutex};

use crate::computer::domain::keyboard::{keymap, strokes};
use crate::computer::domain::screen::Act;

const LONGEST: Duration = Duration::from_secs(45);
const LONGEST_LET_GO: Duration = Duration::from_secs(5);
const BUTTONS: std::ops::RangeInclusive<u8> = 1..=7;
const KEYS_AFTER_ESCAPE: std::ops::RangeInclusive<u8> = 10..=255;

const SETTLE: Duration = Duration::from_millis(150);

#[derive(Clone)]
pub struct Hands {
    program: Vec<String>,
    loader: Vec<String>,
    at_rest: Arc<Mutex<bool>>,
}

fn command(program: &[String], display: &str) -> Command {
    let mut command = Command::new(&program[0]);
    command.args(&program[1..]).env("DISPLAY", display).kill_on_drop(true);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    command
}

async fn run(command: &mut Command, input: &str, running: &mut Option<Child>) -> Result<()> {
    let child = running.insert(command.spawn().context("Could not reach the computer's keyboard and mouse")?);
    let (mut said, mut told, mut text) = (child.stderr.take(), child.stdin.take(), Vec::new());
    let said = async {
        if let Some(said) = &mut said {
            let _ = said.read_to_end(&mut text).await;
        }
    };
    let told = async {
        if let Some(mut told) = told.take() {
            let _ = told.write_all(input.as_bytes()).await;
        }
    };
    let ended = tokio::time::timeout(LONGEST, async { tokio::join!(child.wait(), said, told).0 }).await;
    if !ended.context("the computer did not answer")??.success() {
        bail!("{}", String::from_utf8_lossy(&text).trim());
    }
    Ok(())
}

impl Hands {
    pub fn new(program: &[&str], loader: &[&str]) -> Hands {
        let owned = |parts: &[&str]| parts.iter().map(|part| part.to_string()).collect();
        Hands { program: owned(program), loader: owned(loader), at_rest: Default::default() }
    }

    pub async fn begin(&self, display: &str) -> Result<()> {
        let mut at_rest = self.at_rest.lock().await;
        self.let_go(display).await;
        self.rest(display, &mut at_rest).await
    }

    pub async fn settled(&self) {
        let _ = tokio::time::timeout(LONGEST_LET_GO * 2, self.at_rest.lock()).await;
    }

    async fn rest(&self, display: &str, at_rest: &mut bool) -> Result<()> {
        tokio::time::timeout(LONGEST_LET_GO, self.load(display, &[], at_rest, &mut None)).await.context("the computer did not answer")?
    }

    pub async fn act(&self, display: &str, act: Act) -> Result<()> {
        let (hands, display) = (self.clone(), display.to_string());
        let (mut tell, told) = oneshot::channel();
        tokio::spawn(async move {
            let mut at_rest = tokio::select! { biased; _ = tell.closed() => return, at_rest = hands.at_rest.lock() => at_rest };
            let mut running = None;
            let done = tokio::select! {
                biased;
                _ = tell.closed() => Err(anyhow::anyhow!("the computer did not answer")),
                ended = hands.carry_out(&display, act, &mut at_rest, &mut running) => ended,
            };
            if done.is_err() {
                if let Some(child) = &mut running {
                    let _ = child.kill().await;
                }
                hands.let_go(&display).await;
            }
            if !*at_rest {
                let _ = hands.rest(&display, &mut at_rest).await;
            }
            let _ = tell.send(done);
        });
        match told.await {
            Ok(done) => done,
            Err(_) => bail!("the computer did not answer"),
        }
    }

    async fn carry_out(&self, display: &str, act: Act, at_rest: &mut bool, running: &mut Option<Child>) -> Result<()> {
        let text = match act {
            Act::Steps(steps) => return run(command(&self.program, display).args(steps), "", running).await,
            Act::Text(text) => text,
        };
        for stroke in strokes(&text) {
            if !stroke.passing.is_empty() || !*at_rest {
                self.load(display, &stroke.passing, at_rest, running).await?;
                tokio::time::sleep(SETTLE).await;
            }
            run(command(&self.program, display).args(stroke.steps), "", running).await?;
            if !*at_rest {
                tokio::time::sleep(SETTLE).await;
            }
        }
        Ok(())
    }

    async fn load(&self, display: &str, passing: &[char], at_rest: &mut bool, running: &mut Option<Child>) -> Result<()> {
        *at_rest = false;
        run(command(&self.loader, display).args(["-w0", "-", display]).stdin(Stdio::piped()), &keymap(passing), running).await?;
        *at_rest = passing.is_empty();
        Ok(())
    }

    async fn let_go(&self, display: &str) {
        let mut steps: Vec<String> = BUTTONS.flat_map(|button| ["mouseup".to_string(), button.to_string()]).collect();
        steps.extend(["keyup", "--delay", "0", "Escape"].map(String::from));
        steps.extend(KEYS_AFTER_ESCAPE.map(|code| code.to_string()));
        let _ = tokio::time::timeout(LONGEST_LET_GO, command(&self.program, display).args(&steps).status()).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fake {
        dir: std::path::PathBuf,
        hands: Hands,
    }

    impl Fake {
        fn new(name: &str) -> Fake {
            let dir = std::env::temp_dir().join(format!("crew-hands-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let (script, log) = (dir.join("xdotool.sh"), dir.join("log"));
            let text = format!(
                "echo \"$1 $$\" >> {log}\ncase \"$1\" in type) case \"$*\" in *long*) exec sleep 30 ;; esac ;; bad) echo 'no such key' >&2; exit 1 ;; loud) head -c 300000 /dev/zero | tr '\\0' x >&2; exit 1 ;; esac\necho \"$*\" >> {log}\n",
                log = log.display()
            );
            std::fs::write(&script, text).unwrap();
            Fake { hands: Hands::new(&["sh", script.to_str().unwrap()], &["sh", script.to_str().unwrap(), "load"]), dir }
        }

        fn log(&self) -> String {
            std::fs::read_to_string(self.dir.join("log")).unwrap_or_default()
        }

        async fn until(&self, what: &str) -> bool {
            for _ in 0..200 {
                if self.log().contains(what) {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            false
        }
    }

    impl Drop for Fake {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn steps(all: &[&str]) -> Act {
        Act::Steps(all.iter().map(|s| s.to_string()).collect())
    }

    #[tokio::test]
    async fn typing_cut_short_lets_go_of_every_key_before_the_next_action() {
        let fake = Fake::new("cut");
        let hands = fake.hands.clone();
        let typing = tokio::spawn(async move { hands.act(":9", steps(&["type", "--", "long"])).await });
        assert!(fake.until("type ").await);
        let typist = fake.log().split_whitespace().nth(1).unwrap().to_string();
        typing.abort();
        fake.hands.act(":9", steps(&["key", "a"])).await.unwrap();
        let log = fake.log();
        let (released, next) = (log.find("keyup"), log.find("key a"));
        assert!(released.is_some() && released < next, "{log}");
        assert!(["mouseup 1", "mouseup 4", "mouseup 7", "Escape", " 38 ", " 255"].iter().all(|held| log.contains(held)), "{log}");
        assert!(!std::path::Path::new("/proc").join(&typist).exists(), "the typist still runs");
    }

    #[tokio::test]
    async fn a_failed_action_says_why_and_lets_go_and_a_whole_one_does_not() {
        let fake = Fake::new("failed");
        fake.hands.act(":9", steps(&["key", "a"])).await.unwrap();
        assert!(!fake.log().contains("keyup"));
        let error = fake.hands.act(":9", steps(&["bad"])).await.unwrap_err();
        assert_eq!(error.to_string(), "no such key");
        assert!(fake.log().contains("keyup"));
    }

    #[tokio::test]
    async fn a_long_complaint_does_not_hold_the_computer() {
        let fake = Fake::new("loud");
        let action = fake.hands.act(":9", steps(&["loud"]));
        let error = tokio::time::timeout(Duration::from_secs(10), action).await.expect("still waiting").unwrap_err();
        assert_eq!(error.to_string().len(), 300_000);
    }

    #[tokio::test]
    async fn letters_that_pass_are_taken_off_the_keyboard_again() {
        let fake = Fake::new("load");
        let loads = || fake.log().lines().filter(|line| line.starts_with("load -w0")).count();
        fake.hands.begin(":9").await.unwrap();
        fake.hands.act(":9", Act::Text("Olá, coração".into())).await.unwrap();
        assert_eq!(loads(), 1);
        fake.hands.act(":9", Act::Text("你好".into())).await.unwrap();
        assert_eq!(loads(), 3);
        fake.hands.act(":9", steps(&["key", "a"])).await.unwrap();
        assert_eq!(loads(), 3);
    }

    #[tokio::test]
    async fn hands_are_settled_only_when_a_cut_action_has_let_go() {
        let fake = Fake::new("settled");
        let hands = fake.hands.clone();
        let typing = tokio::spawn(async move { hands.act(":9", steps(&["type", "--", "long"])).await });
        assert!(fake.until("type ").await);
        typing.abort();
        fake.hands.settled().await;
        assert!(fake.log().contains("keyup"), "{}", fake.log());
    }

    #[tokio::test]
    async fn typing_cut_short_also_takes_its_letters_off_the_keyboard() {
        let fake = Fake::new("cut-letters");
        let hands = fake.hands.clone();
        fake.hands.begin(":9").await.unwrap();
        let typing = tokio::spawn(async move { hands.act(":9", Act::Text("你 long".into())).await });
        assert!(fake.until("key ").await);
        typing.abort();
        fake.hands.act(":9", steps(&["key", "a"])).await.unwrap();
        let log = fake.log();
        assert_eq!(log.lines().filter(|line| line.starts_with("load -w0")).count(), 3, "{log}");
        assert!(log.rfind("load -w0") < log.find("key a"), "{log}");
    }
}
