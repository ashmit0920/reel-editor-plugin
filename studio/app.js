// The studio page. It shows what's in the reels' folders and leaves notes for Claude; it never
// changes a reel itself. All text from files goes in as text, never as markup.
import { copyText, renderBoard, toast } from "/studio/board.js";

const main = document.getElementById("main");
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
};
const get = async (path) => {
  const r = await fetch(path);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
const media = (id, name, stamp = "") => `/media/${encodeURIComponent(id)}/${name}${stamp ? `?v=${Math.round(stamp)}` : ""}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A button that leaves a note for Claude and copies the same thing as a sentence. */
function press(label, body, { main: isMain = false, pressed = null } = {}) {
  return h("button", { type: "button", class: isMain ? "main" : "", "aria-pressed": pressed === null ? null : String(pressed), onclick: async () => {
    const r = await fetch("/api/action", { method: "POST", headers: { "Content-Type": "application/json", "X-Reel-Studio": "1" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return toast(r?.error || "The studio page has closed. Ask Claude to open it again.");
    const copied = await copyText(r.say);
    toast(copied ? `Copied: “${r.say}”. Go back to Claude and paste it.` : `Go back to Claude and say “${r.say}”.`);
  } }, label);
}

async function home() {
  const s = await get("/api/home");
  const page = [h("div", { class: "lead" }, h("h1", {}, "Your reels"), h("p", { class: "soft" }, "Pick things here, then go back to Claude. Everything on this page stays on your computer."))];
  if (s.inbox.length) {
    page.push(h("section", { class: "section" },
      h("div", { class: "head" }, h("h2", {}, "New in your Inbox"), s.inbox.length > 1 ? press("Make them all in one look", { kind: "make-batch" }, { main: true }) : null),
      h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, s.inbox.map((name) => h("tr", {}, h("td", {}, name), h("td", { style: "text-align:right" }, press("Make a reel", { kind: "make-reel", clip: name }))))))),
    ));
  }
  const words = { waiting: "Waiting", preparing: "Getting ready", prepared: "Ready to make", making: "Making the video", done: "Finished", failed: "Needs a look", skipped: "Left out" };
  for (const b of s.batches.filter((x) => x.clips.some((c) => !["done", "skipped"].includes(c.state)))) {
    page.push(h("section", { class: "section" }, h("h2", {}, `${count(b.clips.length, "clip")} in ${b.look}`),
      h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, b.clips.map((c) => h("tr", {}, h("td", {}, c.name), h("td", {}, c.error || words[c.state] || c.state))))))));
  }
  if (s.reels.length) {
    page.push(h("section", { class: "section" }, h("h2", {}, count(s.reels.length, "reel")), h("div", { class: "grid" }, s.reels.map((r) => h("article", { class: "card" },
      r.cover ? h("img", { class: "frame", src: media(r.id, "cover"), alt: `Cover of ${r.title}`, loading: "lazy" }) : h("div", { class: "frame" }),
      h("div", { class: "pad" }, h("h3", {}, r.title), h("p", { class: "small soft" }, [r.step, r.duration ? mmss(r.duration) : null].filter(Boolean).join(", ")), h("a", { class: "button", href: `#/reel/${encodeURIComponent(r.id)}`, style: "align-self:end" }, "Open")))))));
  } else if (!s.inbox.length) {
    page.push(h("div", { class: "empty" }, h("h2", {}, "Start with a clip"), h("p", { class: "soft" }, "Drop a video of someone talking into Reel Studio › Inbox. It shows up here in a moment."), h("a", { class: "button", href: "#/help" }, "How it works")));
  }
  return page;
}

async function reel(id) {
  const r = await get(`/api/reel/${encodeURIComponent(id)}`);
  const blocks = [];
  if (!r.finished) blocks.push(h("section", { class: "block" }, h("h2", {}, "Where it's up to"), h("ol", { class: "steps" }, r.steps.map((s) => h("li", { class: s.state, "aria-current": s.state === "now" ? "step" : null }, s.name))), h("div", { class: "row" }, press("Carry on with this reel", { kind: "continue", reel: id }, { main: !r.plan }))));
  if (r.video) {
    const chip = (label, change) => press(label, { kind: "change", reel: id, change });
    blocks.push(h("section", { class: "block" }, h("h2", {}, "Quick changes"), h("div", { class: "row" }, chip("Shorter", "shorter"), chip("Bigger captions", "bigger-captions"), chip("Smaller captions", "smaller-captions"), chip("Warmer colours", "warmer-colours"), chip("Cooler colours", "cooler-colours"), chip("Calmer pace", "calmer"), chip("Less sound", "less-sound"), chip("No music", "no-music"), press("Save as my look", { kind: "save-look", reel: id }))));
  }
  if (r.plan) {
    const p = r.plan;
    const rows = [
      p.titles.length ? ["Titles", p.titles.map((t) => `${mmss(t.at)} ${t.text}`).join("; ")] : null,
      p.highlights.length ? ["Highlighted", p.highlights.join(", ")] : null,
      p.effects.length ? ["Effects", p.effects.map((e) => `${e.at !== null ? `${mmss(e.at)} ` : ""}${e.name}${e.text ? ` (${e.text})` : ""}`).join("; ")] : null,
      p.zooms ? ["Zooms", `${p.zooms} on key moments`] : null,
      ["Music", p.music ? "On, quietly under your voice" : "Off"],
      p.ending ? ["Ending", p.ending] : null,
      p.post ? ["Post text", p.post] : null,
    ].filter(Boolean);
    blocks.push(h("section", { class: "block" }, h("h2", {}, "The plan"), p.hook ? h("p", { class: "quote" }, `“${p.hook}”`) : null,
      r.stills.length ? h("div", { class: "stills" }, r.stills.map((s) => h("img", { class: "frame", src: media(id, `still-${s}`, Date.now()), alt: `The ${s} of the reel` }))) : null,
      h("table", {}, h("tbody", {}, rows.map(([k, v]) => h("tr", {}, h("th", { scope: "row" }, k), h("td", {}, v))))),
      r.finished ? null : h("div", { class: "row" }, press("Looks good, make it", { kind: "approve-plan", reel: id }, { main: true }))));
  }
  if (r.cuts) {
    const chosen = r.cuts.find((c) => c.mode === r.cut_mode);
    const list = chosen || r.cuts.find((c) => c.mode === "natural");
    blocks.push(h("section", { class: "block" }, h("h2", {}, "How tight"),
      h("div", { class: "row" }, r.cuts.map((c) => press(`${c.label}, ${mmss(c.after)}`, { kind: "pick-cut", reel: id, mode: c.mode }, { pressed: c.mode === r.cut_mode }))),
      h("p", { class: "soft small" }, `Your clip was ${mmss(list.before)}. ${list.label} takes out ${count(list.cuts.length, "piece")}.`),
      list.cuts.length ? h("details", {}, h("summary", { class: "small" }, "What comes out"), h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "At"), h("th", {}, "Length"), h("th", {}, "Why"))), h("tbody", {}, list.cuts.map((c) => h("tr", {}, h("td", { class: "num" }, mmss(c.start)), h("td", { class: "num" }, `${(c.end - c.start).toFixed(1)} s`), h("td", {}, c.why))))))) : null));
  }
  if (r.looks.length) blocks.push(h("section", { class: "block" }, h("h2", {}, "Looks on your own video"), h("div", { class: "grid" }, r.looks.map((l) => h("article", { class: "card" }, h("img", { class: "frame", src: media(id, `look-${l.id}`), alt: `${l.name} on your video`, loading: "lazy" }), h("div", { class: "pad" }, h("h3", {}, l.name), h("p", { class: "small soft" }, l.mood), press(l.id === r.look_id ? "In use" : "Use this look", { kind: "pick-look", reel: id, look: l.id }, { pressed: l.id === r.look_id })))))));
  const lead = h("div", { class: "lead" }, h("h1", {}, r.title), h("p", { class: "soft" }, [r.look, r.video ? mmss(r.video.duration || 0) : null, r.finished ? "saved in Reel Studio › Exports" : null].filter(Boolean).join(", ")));
  if (!r.video) return [lead, h("div", { class: "stack" }, blocks)];
  return [lead, h("div", { class: "two" }, h("div", { class: "player" }, h("video", { class: "frame", src: media(id, "video", r.video.stamp), poster: media(id, "cover"), controls: true, playsInline: true, preload: "metadata" })), h("div", { class: "stack" }, blocks))];
}

async function effects() {
  const m = await get("/effects/manifest.json");
  const board = h("div", {});
  renderBoard(board, m, "/effects/", async (e) => {
    const r = await fetch("/api/action", { method: "POST", headers: { "Content-Type": "application/json", "X-Reel-Studio": "1" }, body: JSON.stringify({ kind: "use-effect", effect: e.id }) }).then((x) => x.json()).catch(() => null);
    const copied = await copyText(e.tag);
    toast(copied ? `Copied. Paste it to Claude: ${e.tag}` : r?.ok ? "Noted. Go back to Claude and say go on." : `Type this to Claude: ${e.tag}`);
  });
  return [h("div", { class: "lead" }, h("h1", {}, "Effects board"), h("p", { class: "soft" }, `${m.effects.length} moving pieces for your reels. Copy one and paste it to Claude while you're making a reel; it takes on the colours and lettering of your look.`)), board];
}

/** Our own help pages, from the little of Markdown they use. */
function markdown(text) {
  const inline = (s) => {
    const out = [];
    const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
    let at = 0;
    for (const m of s.matchAll(re)) {
      out.push(s.slice(at, m.index));
      if (m[1]) out.push(h("strong", {}, ...inline(m[1])));
      else if (m[2]) out.push(h("code", {}, m[2]));
      else {
        const page = m[4].match(/^([a-z-]+)\.md(?:#.*)?$/);
        out.push(page ? h("a", { href: `#/help/${page[1]}` }, m[3]) : /^https:\/\//.test(m[4]) ? h("a", { href: m[4], rel: "noreferrer", target: "_blank" }, m[3]) : m[3]);
      }
      at = m.index + m[0].length;
    }
    out.push(s.slice(at));
    return out;
  };
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    const next = (re) => i < lines.length && re.test(lines[i]);
    let m;
    if (!l.trim()) i++;
    else if (l.startsWith("```")) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      out.push(h("pre", {}, h("code", {}, code.join("\n"))));
    } else if ((m = l.match(/^(#{1,3}) (.*)/))) {
      out.push(h(`h${m[1].length}`, {}, inline(m[2])));
      i++;
    } else if (l.startsWith("|")) {
      const rows = [];
      for (; next(/^\|/); i++) rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim()));
      out.push(h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, rows[0].map((c) => h("th", {}, inline(c))))), h("tbody", {}, rows.slice(2).map((r) => h("tr", {}, r.map((c) => h("td", {}, inline(c)))))))));
    } else if (/^\s*([-*]|\d+\.) /.test(l)) {
      const list = h(/^\s*\d/.test(l) ? "ol" : "ul");
      while (next(/^\s*([-*]|\d+\.) /)) {
        let item = lines[i++].replace(/^\s*([-*]|\d+\.) /, "");
        while (next(/^\s{2,}\S/) && !/^\s*([-*]|\d+\.) /.test(lines[i])) item += ` ${lines[i++].trim()}`;
        list.append(h("li", {}, inline(item)));
      }
      out.push(list);
    } else {
      const para = [];
      for (; i < lines.length && lines[i].trim() && !/^(#|\||```|\s*([-*]|\d+\.) )/.test(lines[i]); i++) para.push(lines[i].trim());
      out.push(h("p", {}, inline(para.join(" "))));
    }
  }
  return out;
}

async function help(page = "features") {
  const pages = await get("/api/help");
  const doc = await get(`/api/help/${page}`);
  return [h("div", { class: "row", style: "padding-bottom:var(--gap-4)" }, Object.entries(pages).map(([id, name]) => h("a", { class: "button", href: `#/help/${id}`, "aria-current": id === page ? "page" : null, style: id === page ? "border-color:var(--accent)" : null }, name))), h("article", { class: "doc" }, markdown(doc.text))];
}

let last = "";
let turn = 0;
async function show({ refresh = false } = {}) {
  const [, name = "", arg] = location.hash.split("/");
  const mine = ++turn;
  let page;
  try {
    page = name === "reel" ? await reel(decodeURIComponent(arg || "")) : name === "effects" ? await effects() : name === "help" ? await help(arg) : await home();
  } catch {
    if (refresh) return;
    page = [h("div", { class: "empty" }, h("h2", {}, "I couldn't open this"), h("p", { class: "soft" }, "The reel may have been moved, or the studio page has closed. Ask Claude to open it again."), h("a", { class: "button", href: "#/" }, "Back to your reels"))];
  }
  // Someone moved on while this was loading.
  if (mine !== turn) return;
  main.replaceChildren(...page);
  for (const a of document.querySelectorAll("[data-nav]")) {
    if (a.dataset.nav === (name === "effects" || name === "help" ? name : "home")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (!refresh) scrollTo(0, 0);
}

// Reels move on while Claude works, so what's on screen follows, but only when something changed
// and never under someone who is watching a video or using a control.
async function follow() {
  const [, name = "", arg] = location.hash.split("/");
  if (document.hidden || name === "effects" || name === "help") return;
  try {
    const now = JSON.stringify(await get(name === "reel" ? `/api/reel/${arg}` : "/api/home"));
    const v = main.querySelector("video");
    if (last && now !== last && !(v && !v.paused) && !main.contains(document.activeElement)) await show({ refresh: true });
    last = now;
  } catch {
    // The page's server has closed; the next button press says so.
  }
}
addEventListener("hashchange", () => {
  last = "";
  show();
});
setInterval(follow, 4000);
show();
