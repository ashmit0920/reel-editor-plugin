// The effects board: cards by use, a looping preview, and a button that copies a short tag.
// Works as a file opened on its own (effects/board.html) and inside the studio page.
export function effectCard(e, base, onCopy) {
  const card = document.createElement("article");
  card.className = "card";
  const video = document.createElement("video");
  Object.assign(video, { className: "frame", poster: base + e.still, muted: true, loop: true, playsInline: true, preload: "none" });
  video.setAttribute("aria-label", `${e.name} preview`);
  video.dataset.src = base + e.preview;
  const pad = document.createElement("div");
  pad.className = "pad";
  const h = document.createElement("h3");
  h.textContent = e.name;
  const p = document.createElement("p");
  p.className = "small soft";
  p.textContent = e.about;
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "Copy";
  b.setAttribute("aria-label", `Copy the tag for ${e.name}`);
  b.addEventListener("click", () => onCopy(e, b));
  pad.append(h, p, b);
  card.append(video, pad);
  return card;
}

/** Previews play only while they're on screen, and not at all for people who ask for less motion. */
export function playVisible(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const v of root.querySelectorAll("video[data-src]")) {
      v.controls = true;
      v.src = v.dataset.src;
    }
    return;
  }
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        if (!target.src) target.src = target.dataset.src;
        target.play().catch(() => {});
      } else target.pause();
    }
  }, { rootMargin: "80px" });
  for (const v of root.querySelectorAll("video[data-src]")) seen.observe(v);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.style.position = "fixed";
    t.style.opacity = "0";
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}

let timer;
export function toast(text) {
  let t = document.querySelector(".toast");
  if (!t) {
    t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    document.body.append(t);
  }
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => t.classList.remove("show"), 4200);
}

export function renderBoard(root, manifest, base, onCopy) {
  root.replaceChildren();
  const bar = document.createElement("div");
  bar.className = "row";
  const find = Object.assign(document.createElement("input"), { type: "search", placeholder: "Find an effect" });
  find.setAttribute("aria-label", "Find an effect");
  const buttons = [{ id: "", name: "All" }, ...manifest.groups].map((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = g.name;
    b.dataset.group = g.id;
    b.setAttribute("aria-pressed", String(g.id === ""));
    b.addEventListener("click", () => {
      for (const x of buttons) x.setAttribute("aria-pressed", String(x === b));
      show();
    });
    return b;
  });
  bar.append(...buttons, find);
  const none = Object.assign(document.createElement("p"), { className: "soft", hidden: true, textContent: "No effects match that. Try another word." });
  const sections = manifest.groups.map((g) => {
    const s = document.createElement("section");
    s.className = "section";
    s.dataset.group = g.id;
    const h = document.createElement("h2");
    h.textContent = g.name;
    const grid = document.createElement("div");
    grid.className = "grid";
    for (const e of manifest.effects.filter((x) => x.group === g.id)) {
      const c = effectCard(e, base, onCopy);
      c.dataset.find = `${e.name} ${e.about} ${e.id}`.toLowerCase();
      grid.append(c);
    }
    s.append(h, grid);
    return s;
  });
  const show = () => {
    const group = buttons.find((b) => b.getAttribute("aria-pressed") === "true").dataset.group;
    const q = find.value.trim().toLowerCase();
    let any = false;
    for (const s of sections) {
      let n = 0;
      for (const c of s.querySelectorAll("article")) {
        c.hidden = !(c.dataset.find.includes(q) && (!group || s.dataset.group === group));
        c.style.display = c.hidden ? "none" : "";
        if (!c.hidden) n++;
      }
      s.hidden = !n;
      any ||= n > 0;
    }
    none.hidden = any;
  };
  find.addEventListener("input", show);
  const holder = document.createElement("div");
  holder.style.paddingTop = "var(--gap-3)";
  holder.append(none, ...sections);
  root.append(bar, holder);
  playVisible(root);
}
