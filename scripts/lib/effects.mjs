// Effects: small animated pieces that can be put in a reel by id ("use effect: hook-underline-swipe").
// Each lives in effects/<id>/: effect.json says what it is, effect.html is the piece itself
// (style, markup and a timeline on its own clock). They take their colours and fonts from the
// reel's look, so one effect sits comfortably in any look.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contrast, luminance, parseColour } from "./colour.mjs";
import { displayText } from "./captions.mjs";
import { pluginPath, readJson } from "./util.mjs";

export const EFFECT_GROUPS = [
  { id: "creators", name: "Creators" },
  { id: "coaches", name: "Coaches" },
  { id: "youtube", name: "YouTube" },
  { id: "brands", name: "Brands and UGC" },
  { id: "niches", name: "Niches" },
];
/** hook and end take the place of the look's own; title and callout have a spot found for them; overlay and transition cover the frame. */
export const EFFECT_ROLES = ["hook", "title", "callout", "end", "overlay", "transition"];
export const FULL_FRAME = new Set(["overlay", "transition"]);
export const effectsDir = () => pluginPath("effects");
export const effectTag = (id) => `use effect: ${id}`;

const cache = new Map();
/** One effect's description and piece, or null when there is no such effect. */
export function loadEffect(id) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(id))) return null;
  if (cache.has(id)) return cache.get(id);
  const dir = join(effectsDir(), id);
  if (!existsSync(join(dir, "effect.json"))) return null;
  const html = readFileSync(join(dir, "effect.html"), "utf8");
  const part = (tag) => (html.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)) || [])[1]?.trim() || "";
  const markup = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<style>[\s\S]*?<\/style>/, "").replace(/<script>[\s\S]*?<\/script>/, "").trim();
  const e = { id, ...readJson(join(dir, "effect.json")), css: part("style"), js: part("script"), markup, dir };
  cache.set(id, e);
  return e;
}

export function listEffects() {
  const dir = effectsDir();
  if (!existsSync(dir)) return [];
  const order = new Map(EFFECT_GROUPS.map((g, i) => [g.id, i]));
  return readdirSync(dir).map((id) => loadEffect(id)).filter(Boolean).sort((a, b) => order.get(a.group) - order.get(b.group) || (a.order ?? 99) - (b.order ?? 99) || a.id.localeCompare(b.id));
}

/** What the command line and the board show for an effect. */
export function effectSummary(e) {
  return { id: e.id, name: e.name, group: e.group, role: e.role, about: e.about, tag: effectTag(e.id), seconds: e.seconds, ...(e.text ? { text: { help: e.text.help, example: e.text.example, max_words: e.text.max_words, ...(e.text.parts ? { parts: e.text.parts } : {}) } } : {}), full_frame: FULL_FRAME.has(e.role) };
}

export const splitParts = (text) => String(text ?? "").split("|").map((s) => s.trim()).filter(Boolean);
const countWords = (t) => String(t || "").replace(/\|/g, " ").trim().split(/\s+/).filter(Boolean).length;

/** The number a figure effect shows as a share: 0 to 100. */
export const percentOf = (text) => Math.max(0, Math.min(100, Number((String(text).match(/\d+(\.\d+)?/) || [0])[0])));

/** When the opening line leaves the screen: a hook effect can stay up longer than the look's card. */
export function hookEndOf(plan, look) {
  if (!plan.hook?.show) return 0;
  const fx = (plan.effects || []).map((x) => ({ x, e: loadEffect(x?.id) })).find((o) => o.e?.role === "hook");
  const base = look.titles.hook.duration;
  return (look.titles.hook.start ?? 0.15) + (fx ? Number(fx.x.seconds) || Math.max(fx.e.seconds, base) : base);
}

/** Problems with one entry of plan.effects, in plain technical words for Claude. */
export function checkEffect(entry, e, where = "effects") {
  if (!e) return [`${where}: there is no effect called "${entry.id}"`];
  const problems = [];
  if (entry.seconds !== undefined && !(Number(entry.seconds) >= 0.3 && Number(entry.seconds) <= 12)) problems.push(`${where}.seconds must be between 0.3 and 12`);
  if (!e.text) {
    if (entry.text) problems.push(`${where}: ${e.id} shows no words, so leave text out`);
    return problems;
  }
  // The opening and closing pieces use the plan's own lines when none is given.
  if (!entry.text) {
    if (!["hook", "end"].includes(e.role)) problems.push(`${where}.text is needed (${e.text.help})`);
    return problems;
  }
  if (countWords(entry.text) > e.text.max_words) problems.push(`${where}.text has more than ${e.text.max_words} words`);
  if (e.text.parts) {
    const n = splitParts(entry.text).length;
    const [min, max] = e.text.parts;
    if (n < min || n > max) problems.push(`${where}.text needs ${min === max ? min : `${min} to ${max}`} parts split by "|" (${e.text.help})`);
  }
  if (e.text.number && !/\d/.test(entry.text)) problems.push(`${where}.text needs a number (${e.text.help})`);
  return problems;
}

const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A number as rolling columns: each digit is a strip of 0-9 that slides to its value. */
function odometer(text) {
  return [...text].map((c) => (/\d/.test(c) ? `<span class="od"><span class="od-s" data-to="${c}">${Array.from({ length: 10 }, (_, i) => `<i>${i}</i>`).join("")}</span></span>` : `<span class="od-c">${escHtml(c === " " ? "\u00a0" : c)}</span>`)).join("");
}

/** Fill an effect's markup: {{text}}, {{words}}, {{parts}}, {{chars}}, {{digits}}, {{1}}…{{6}}, {{label}}. */
export function fillEffect(e, text, look, label = "") {
  const show = (t) => escHtml(String(t).split(/(\s+)/).map((w) => (/\s/.test(w) || !w ? w : displayText(w, { ...look, captions: { ...look.captions, strip_punctuation: false } }))).join(""));
  const parts = splitParts(text);
  const whole = parts.join(" ");
  const words = whole.split(/\s+/).filter(Boolean);
  const map = {
    text: () => show(whole),
    label: () => show(label),
    words: () => words.map((w, i) => `<span class="w w${i % 3}">${show(w)}</span>`).join(" "),
    chars: () => words.map((w) => `<span class="cw">${[...w].map((c) => `<span class="c">${show(c)}</span>`).join("")}</span>`).join(" "),
    parts: () => parts.map((p, i) => `<span class="p p${i}">${show(p)}</span>`).join(""),
    digits: () => odometer(parts[0] || ""),
    pct: () => String(percentOf(parts[0])),
  };
  // {{raw2}}: a part exactly as typed, for codes and names where capitals matter.
  for (let i = 1; i <= 4; i++) map[`raw${i}`] = () => escHtml(parts[i - 1] ?? "");
  return e.markup.replace(/\{\{(\w+)\}\}/g, (_, k) => (map[k] ? map[k]() : /^\d$/.test(k) ? show(parts[Number(k) - 1] ?? "") : ""));
}

/** The better-reading of two colours on a surface, falling back to plain black or white. */
function readable(surface, ...choices) {
  const best = [...choices, "#111111", "#FFFFFF"].map((c) => ({ c, r: contrast(c, surface) }));
  return (best.slice(0, choices.length).find((x) => x.r >= 4.5) || best.sort((a, b) => b.r - a.r)[0]).c;
}

/** The look's colours as an effect uses them: every surface comes with a colour that reads on it. */
export function effectVars(look) {
  const p = look.palette;
  const opaque = (c, fallback) => (c && parseColour(c) && (parseColour(c).a ?? 1) >= 0.95 ? c : fallback);
  const card = opaque(p.card, p.highlight);
  const accent = p.accent;
  // Words straight on the picture must be light: footage is usually mid to dark, and there's a shadow.
  const bare = luminance(p.text) > 0.4 ? p.text : "#FFFFFF";
  const pop = luminance(p.highlight) > 0.3 ? p.highlight : bare;
  const t = look.type;
  return `--fx-card:${card};--fx-on-card:${readable(card, p.ink, p.text)};--fx-accent:${accent};--fx-on-accent:${readable(accent, p.ink, p.text)};--fx-bare:${bare};--fx-pop:${pop};--fx-dw:${t.display.weight ?? 400};--fx-ds:${t.display.style || "normal"};--fx-bw:${t.body.weight ?? 500};--fx-title:${Math.round(t.title_size)}px;`;
}

/** Styles every effect can lean on: .d display type, .b body type, .card and .bare surfaces. */
export const BASE_CSS = `
.d { font-family: var(--rs-display), sans-serif; font-weight: var(--fx-dw); font-style: var(--fx-ds); font-size: var(--fx-title); line-height: 1.08; }
.b { font-family: var(--rs-body), sans-serif; font-weight: var(--fx-bw); font-size: 40px; line-height: 1.2; }
.card { background: var(--fx-card); color: var(--fx-on-card); border-radius: 20px; padding: 28px 40px; box-shadow: 0 16px 44px rgba(0, 0, 0, 0.28); }
.accent { background: var(--fx-accent); color: var(--fx-on-accent); }
.bare { color: var(--fx-bare); text-shadow: 0 2px 20px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.45); }
.pop { color: var(--fx-pop); }
.w, .c, .cw, .p { display: inline-block; }
.w { margin: 0 0.1em; }
.row { display: flex; align-items: center; justify-content: center; gap: 24px; }
.col { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; }
svg { display: block; overflow: visible; }
.od { display: inline-block; height: 1.1em; overflow: hidden; vertical-align: top; line-height: 1.1; }
.od-s { display: block; }
.od-s i { display: block; height: 1.1em; font-style: inherit; }
.od-c { display: inline-block; line-height: 1.1; vertical-align: top; }
`;

/** Rough size of a worded effect; the checker measures the real one afterwards. */
export function effectSize(e, text, look, maxW) {
  const s = e.size || {};
  const role = s.type === "body" ? "body" : "display";
  const font = s.font ?? (role === "display" ? look.type.title_size : 40);
  const cw = (look.type.char_width?.[role] ?? 0.5) * (look.type.case === "upper" ? 1.1 : 1);
  const parts = splitParts(text);
  const padW = s.pad_w ?? 80;
  const padH = s.pad_h ?? 60;
  return (scale) => {
    if (s.w && s.h) return { width: Math.min(maxW, s.w * scale), height: s.h * scale };
    const inner = Math.max(120, Math.min(maxW, s.max_w ?? maxW) - padW);
    const width = (t) => t.length * font * cw;
    // Stacked effects give each part (or word) a line of its own.
    const lines = s.stack === "words" ? parts.join(" ").split(/\s+/) : s.stack ? parts : [parts.join(" ")];
    const rows = lines.reduce((n, l) => n + Math.max(1, Math.ceil(width(l) / inner)), 0);
    // Text that wraps fills its line's width.
    const widest = Math.max(...lines.map((l) => Math.min(inner, width(l))), s.min_w ?? 0);
    return { width: Math.min(maxW, (widest + padW) * scale), height: (rows * font * (s.line ?? 1.15) + padH) * scale };
  };
}

/**
 * The whole block an effect takes up. The engine reports where its words are, not its cards and
 * drawings, so this is the room the effect was given (its design's size, checked in
 * tests/e2e/effect-sizes.cjs), grown when the words turn out to need more.
 */
export function effectBlock(words, spot, room = 8) {
  const x0 = Math.min(spot.x, words.x - room);
  const y0 = Math.min(spot.y, words.y - room);
  const x1 = Math.max(spot.x + spot.w, words.x + words.w + room);
  const y1 = Math.max(spot.y + spot.h, words.y + words.h + room);
  const r = (v) => Math.round(v * 10) / 10;
  return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
}

/**
 * The effect as an engine sub-composition file. `box` places a worded effect; full-frame effects
 * fill the picture. Times inside are the effect's own, from 0 to `seconds`.
 */
export function effectFile(e, { compId, text, label, look, vars, seconds, box, scale = 1, backed = false, width = 1080, height = 1920 }) {
  const full = FULL_FRAME.has(e.role);
  const place = full ? `left:0;top:0;width:${width}px;height:${height}px;` : `left:${box.left}px;top:${box.y}px;width:${box.width}px;height:${box.h}px;`;
  const scope = `#${compId}-box`;
  const D = Math.round(seconds * 1000) / 1000;
  const out = full ? "" : `tl.fromTo("${scope}", { opacity: 1 }, { opacity: 0, duration: ${Math.min(0.25, D * 0.15)}, ease: "power2.in", immediateRender: false }, ${Math.round((D - Math.min(0.25, D * 0.15)) * 1000) / 1000});`;
  // The checker finds an effect's words by these names.
  let k = 0;
  const body = fillEffect(e, text ?? "", look, label).replace(/<(div|span|i)(?=[\s>])/g, (m) => `${m} id="${compId}-t${k++}"`);
  const css = `${BASE_CSS}${e.css}`.replace(/<\/style/gi, "");
  return `<template>
  <style>
    #root { position: absolute; inset: 0; pointer-events: none; ${vars}${effectVars(look)} }
    ${scope} { position: absolute; ${place}display: flex; align-items: center; justify-content: center; text-align: center; overflow: visible; }
    ${scope} { ${css} }
    ${scope}.rs-backed > .fx { background: var(--rs-backing); border-radius: 18px; padding: 18px 28px; }
  </style>
  <div id="root" data-composition-id="${compId}" data-width="${width}" data-height="${height}">
    <div id="${compId}-box" class="clip${backed ? " rs-backed" : ""}" data-start="0" data-duration="${D}" data-track-index="0">
      <div id="${compId}-in" class="fx fx-${e.id}"${scale !== 1 ? ` style="zoom:${scale}"` : ""}>${body}</div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    {
      const D = ${D};
      const PCT = ${percentOf(splitParts(text)[0])};
      const q = (s) => s.split(",").map((x) => "${scope} " + x.trim()).join(", ");
      ${e.js.split("\n").join("\n      ")}
      ${out}
    }
    window.__timelines["${compId}"] = tl;
  </script>
</template>
`;
}
