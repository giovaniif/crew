use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};

const LONGEST: Duration = Duration::from_secs(45);
const LONGEST_LET_GO: Duration = Duration::from_secs(5);
const BUTTONS: std::ops::RangeInclusive<u8> = 1..=7;
const KEYS_AFTER_ESCAPE: std::ops::RangeInclusive<u8> = 10..=255;

#[derive(Clone)]
pub struct Hands {
    program: Vec<String>,
    one: Arc<Mutex<()>>,
}

impl Hands {
    pub fn new(program: &[&str]) -> Hands {
        Hands { program: program.iter().map(|part| part.to_string()).collect(), one: Default::default() }
    }

    fn command(&self, display: &str, steps: &[String]) -> Command {
        let mut command = Command::new(&self.program[0]);
        command.args(&self.program[1..]).args(steps).env("DISPLAY", display).kill_on_drop(true);
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
        command
    }

    pub async fn act(&self, display: &str, steps: Vec<String>) -> Result<()> {
        let (hands, display) = (self.clone(), display.to_string());
        let (mut tell, told) = oneshot::channel();
        tokio::spawn(async move {
            let _one = tokio::select! { biased; _ = tell.closed() => return, one = hands.one.lock() => one };
            let mut child = match hands.command(&display, &steps).spawn().context("Could not start xdotool") {
                Ok(child) => child,
                Err(e) => return drop(tell.send(Err(e))),
            };
            let (mut said, mut text) = (child.stderr.take(), String::new());
            let run = async {
                let said = async {
                    if let Some(said) = &mut said {
                        let _ = said.read_to_string(&mut text).await;
                    }
                };
                tokio::join!(child.wait(), said).0
            };
            let ended = tokio::select! {
                biased;
                _ = tell.closed() => None,
                ended = tokio::time::timeout(LONGEST, run) => ended.ok(),
            };
            let done = match ended {
                Some(Ok(status)) if status.success() => Ok(()),
                Some(Ok(_)) => Err(anyhow::anyhow!("{}", text.trim())),
                Some(Err(e)) => Err(e.into()),
                None => Err(anyhow::anyhow!("the computer did not answer")),
            };
            if done.is_err() {
                let _ = child.kill().await;
                hands.let_go(&display).await;
            }
            let _ = tell.send(done);
        });
        match told.await {
            Ok(done) => done,
            Err(_) => bail!("the computer did not answer"),
        }
    }

    pub async fn let_go(&self, display: &str) {
        let mut steps: Vec<String> = BUTTONS.flat_map(|button| ["mouseup".to_string(), button.to_string()]).collect();
        steps.extend(["keyup", "--delay", "0", "Escape"].map(String::from));
        steps.extend(KEYS_AFTER_ESCAPE.map(|code| code.to_string()));
        let _ = tokio::time::timeout(LONGEST_LET_GO, self.command(display, &steps).status()).await;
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
                "echo \"$1 $$\" >> {log}\ncase \"$1\" in type) exec sleep 30 ;; bad) echo 'no such key' >&2; exit 1 ;; loud) head -c 300000 /dev/zero | tr '\\0' x >&2; exit 1 ;; esac\necho \"$*\" >> {log}\n",
                log = log.display()
            );
            std::fs::write(&script, text).unwrap();
            Fake { hands: Hands::new(&["sh", script.to_str().unwrap()]), dir }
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

    fn steps(all: &[&str]) -> Vec<String> {
        all.iter().map(|s| s.to_string()).collect()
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
}
