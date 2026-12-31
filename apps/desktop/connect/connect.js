const { invoke, Channel } = window.__TAURI__.core;
const at = (id) => document.getElementById(id);
const status = at("status");
const buttons = document.querySelectorAll("button");

function say(text, bad = false) {
  status.textContent = text;
  status.classList.toggle("bad", bad);
}

async function attempt(work) {
  const were = [...buttons].map((button) => button.disabled);
  for (const button of buttons) button.disabled = true;
  try {
    await work();
  } catch (error) {
    say(String(error), true);
    buttons.forEach((button, i) => {
      button.disabled = were[i];
    });
  }
}

const useThisPc = () =>
  attempt(() => {
    const progress = new Channel();
    progress.onmessage = (line) => say(line);
    return invoke("use_this_pc", { progress });
  });

at("this-pc").addEventListener("submit", (event) => {
  event.preventDefault();
  useThisPc();
});

at("server").addEventListener("submit", (event) => {
  event.preventDefault();
  attempt(async () => {
    say("Connecting…");
    await invoke("use_server", { address: at("address").value });
  });
});

at("install").addEventListener("click", () =>
  attempt(async () => {
    await invoke("install_linux");
    say("Follow the window that opened. Restart the PC if it asks, then open Crew again.");
  }),
);

async function open() {
  const { thisPc, linux } = await invoke("current_place");
  at("here").disabled = !linux;
  at("install").hidden = !!linux;
  at("linux").textContent = linux ? `Crew and your agents run in ${linux}, on this PC.` : "Crew runs in Windows' own Linux (WSL), which is not installed yet.";
  if (thisPc && linux) useThisPc();
}

open().catch((error) => say(String(error), true));
