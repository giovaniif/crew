(() => {
  const crew = document.currentScript?.dataset.crew;
  const framed = !!crew && window.parent !== window;
  if (!framed && (window.parent !== window || window.__crewInspect)) return;

  let kept = null;
  const tell = (message) => {
    if (framed) window.parent.postMessage({ crew: "inspect", ...message }, crew);
    else if (message.op !== "at") kept = message;
  };
  const where = () => tell({ op: "at", url: location.href, title: document.title });

  const sourceOf = (el) => {
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const data = cur.dataset ?? {};
      const file = data.sourceFile || data.astroSourceFile || data.source;
      if (file) return { sourceFile: file, sourceLine: Number(data.sourceLine) || null, componentName: data.component || null };
      const svelte = cur.__svelte_meta?.loc;
      if (svelte) return { sourceFile: svelte.file ?? null, sourceLine: svelte.line ?? null, componentName: null };
      const vue = cur.__vueParentComponent?.type;
      if (vue?.__file) return { sourceFile: vue.__file, sourceLine: null, componentName: vue.name || vue.__name || null };
      const key = Object.keys(cur).find((k) => k.startsWith("__reactFiber$"));
      for (let fiber = key ? cur[key] : null; fiber; fiber = fiber.return) {
        const source = fiber._debugSource ?? fiber._debugOwner?._debugSource;
        const type = fiber.type;
        const name = (typeof type === "function" ? type.displayName || type.name : type?.displayName) || null;
        if (source?.fileName) return { sourceFile: source.fileName, sourceLine: source.lineNumber ?? null, componentName: name };
        if (name && /^[A-Z]/.test(name)) return { sourceFile: null, sourceLine: null, componentName: name };
      }
    }
    return { sourceFile: null, sourceLine: null, componentName: null };
  };

  const selectorOf = (el) => {
    const parts = [];
    for (let cur = el; cur && cur.nodeType === 1 && parts.length < 5; cur = cur.parentElement) {
      if (cur.id) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      let part = cur.tagName.toLowerCase();
      const classes = [...cur.classList].slice(0, 2).map((c) => `.${CSS.escape(c)}`);
      if (classes.length) part += classes.join("");
      else {
        const same = [...(cur.parentElement?.children ?? [])].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
    }
    return parts.join(" > ");
  };

  let stop = null;

  const grab = () => {
    stop?.();
    const box = document.createElement("div");
    box.style.cssText =
      "position:fixed;z-index:2147483647;border:2px solid #2563eb;background:rgba(37,99,235,.12);border-radius:3px;pointer-events:none;display:none";
    document.documentElement.appendChild(box);
    const move = (e) => {
      const rect = e.target.getBoundingClientRect();
      Object.assign(box.style, {
        display: "block",
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
    };
    const pick = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const el = e.target;
      stop();
      tell({
        op: "grabbed",
        element: {
          url: location.href,
          title: document.title,
          tag: el.tagName.toLowerCase(),
          id: el.id || null,
          classes: [...el.classList],
          selector: selectorOf(el),
          text: (el.textContent ?? "").trim().slice(0, 240),
          html: el.outerHTML.slice(0, 600),
          ...sourceOf(el),
        },
      });
    };
    const key = (e) => {
      if (e.key !== "Escape") return;
      stop();
      tell({ op: "cancelled" });
    };
    addEventListener("mousemove", move, true);
    addEventListener("click", pick, true);
    addEventListener("keydown", key, true);
    stop = () => {
      removeEventListener("mousemove", move, true);
      removeEventListener("click", pick, true);
      removeEventListener("keydown", key, true);
      box.remove();
      stop = null;
    };
  };

  if (!framed) {
    window.__crewInspect = {
      grab,
      cancel: () => stop?.(),
      take: () => {
        const message = kept;
        kept = null;
        return message;
      },
    };
    return;
  }

  addEventListener("message", (e) => {
    if (e.origin !== crew || e.source !== window.parent || e.data?.crew !== "inspect") return;
    if (e.data.op === "grab") grab();
    else if (e.data.op === "cancel") stop?.();
    else if (e.data.op === "back") history.back();
    else if (e.data.op === "forward") history.forward();
    else if (e.data.op === "reload") location.reload();
  });

  for (const name of ["pushState", "replaceState"]) {
    const original = history[name].bind(history);
    history[name] = (...args) => {
      original(...args);
      where();
    };
  }
  addEventListener("popstate", where);
  addEventListener("hashchange", where);
  addEventListener("load", where);
  where();
})();
