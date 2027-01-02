const { invoke } = window.__TAURI__.core;
const at = (id) => document.getElementById(id);

function say(text) {
  at("status").textContent = text;
  at("status").classList.toggle("bad", !!text);
}

function show(tools) {
  at("tools").replaceChildren(
    ...tools.map((tool) => {
      const row = document.createElement("li");
      const what = document.createElement("span");
      const name = document.createElement("strong");
      const url = document.createElement("span");
      const remove = document.createElement("button");
      name.textContent = tool.name;
      url.textContent = tool.url;
      url.className = "muted";
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${tool.name}`);
      remove.addEventListener("click", () => attempt("remove_tool", { name: tool.name }));
      what.append(name, url);
      row.append(what, remove);
      return row;
    }),
  );
}

function busy(on) {
  for (const button of document.querySelectorAll("button")) button.disabled = on;
}

async function attempt(command, args) {
  busy(true);
  try {
    show(await invoke(command, args));
    say("");
    return true;
  } catch (error) {
    say(String(error));
    return false;
  } finally {
    busy(false);
  }
}

at("add").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (await attempt("add_tool", { name: at("name").value, address: at("address").value })) event.target.reset();
});

attempt("list_tools");
