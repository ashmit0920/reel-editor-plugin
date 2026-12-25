// Stages 5 and 6: pick a look, then the plan (hook, titles, highlighted words, zooms, sounds).
// Claude writes plan.json with its judgement; draftPlan gives a sensible starting point and
// checkPlan enforces the rules so a bad plan never reaches the render.
import { copyFileSync, existsSync } from "node:fs";
import { checkEffect, FULL_FRAME, hookEndOf, loadEffect } from "../lib/effects.mjs";
import { applyTweak, loadLook } from "../lib/look.mjs";
import { Project } from "../lib/project.mjs";
import { SFX } from "../lib/sound.mjs";
import { readJson, UserError, writeJson, writeText } from "../lib/util.mjs";

export function chooseLook(projectDir, id) {
  const project = Project.open(projectDir);
  const { look, dir } = loadLook(id);
  // The reel keeps its own copy, so tweaks ("bigger captions") never change the preset.
  writeJson(project.file("look.json"), look);
  if (existsSync(`${dir}/look.css`)) copyFileSync(`${dir}/look.css`, project.file("look.css"));
  project.update({ look: id, look_source: dir, tweaks: [] });
  project.invalidateFrom("plan");
  project.markStage("look", { id });
  return { look: id, name: look.meta.name };
}

/** A quick change ("bigger captions") to this reel's copy of its look. */
export function tweakLook(projectDir, name) {
  const project = Project.open(projectDir);
  if (!existsSync(project.file("look.json"))) throw new UserError("Pick a look for this reel first.", { code: "no_look" });
  const look = applyTweak(readJson(project.file("look.json")), name);
  writeJson(project.file("look.json"), look);
  project.update({ tweaks: [...(project.meta.tweaks || []), name] });
  project.invalidateFrom("compose");
  return { tweak: name, tweaks: project.meta.tweaks };
}

const STOP = new Set("a an the and or but so to of in on at for with from by as is are was were be been being it its it's this that these those i i'd i'm you we they he she my your our their me us them do does did not no yes just very really also than then there here what which who when where how why can could would should will shall may might must have has had into about over under more most some any all each other such only own same too s t don't can't won't".split(" "));

export const wordKey = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, "");

/** Words people would want to see emphasised: long, not filler, not stop words. */
export function contentWords(words) {
  return words.filter((w) => {
    const k = wordKey(w.text);
    return k.length >= 5 && !STOP.has(k) && !/^\d+$/.test(k);
  });
}

function sentences(words) {
  const out = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?]$/.test(w.text)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

function edlWords(project) {
  return readJson(project.file("edl.json")).words;
}

/**
 * The transcript as Claude reads it: one line per sentence, each word tagged with its id, words
 * the current cut removes in {braces}. Times are on the original clip, or on the reel once cut.
 */
export function wordsView(projectDir) {
  const project = Project.open(projectDir);
  const transcript = readJson(project.file("transcript.json"));
  const edl = existsSync(project.file("edl.json")) ? readJson(project.file("edl.json")) : null;
  const kept = edl ? new Map(edl.words.map((w) => [w.id, w])) : null;
  const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
  const lines = sentences(transcript.words).map((sent) => {
    const first = sent.find((w) => !kept || kept.has(w.id));
    const at = first ? (kept ? kept.get(first.id).start : first.start) : sent[0].start;
    const body = sent.map((w) => (kept && !kept.has(w.id) ? `{${w.id}:${w.text}}` : `${w.id}:${w.text}`)).join(" ");
    return `${kept && !first ? "  cut " : clock(at)} | ${body}`;
  });
  return {
    clock: kept ? "reel" : "original",
    words: transcript.words.length,
    kept: kept ? kept.size : transcript.words.length,
    duration: kept ? edl.duration : transcript.duration,
    text: lines.join("\n"),
  };
}

export function draftPlan(projectDir, { force = false } = {}) {
  const project = Project.open(projectDir);
  if (existsSync(project.file("plan.json")) && !force) return { plan: readJson(project.file("plan.json")), existing: true, ...checkPlan(projectDir) };
  const look = readJson(project.file("look.json"));
  const words = edlWords(project);
  const sents = sentences(words);
  const hookMax = look.titles.hook.max_words;
  const firstShort = sents.slice(0, 3).find((s) => s.length >= 3 && s.length <= hookMax);
  const hookWords = firstShort || (sents[0] || words).slice(0, Math.min(hookMax, 6));
  const hookText = hookWords.map((w) => w.text).join(" ").replace(/[,;:]$/, "");
  const plan = {
    version: 1,
    look: look.meta.id,
    hook: { text: hookText, show: true },
    titles: [],
    highlights: [],
    zooms: [],
    sfx: [],
    music: Boolean(look.sound.music),
    end_card: { text: look.titles.end.default_text || "", show: Boolean(look.titles.end.default_text) },
    caption_fixes: {},
    drafted_by: "rules",
  };
  writeJson(project.file("plan.json"), plan);
  const check = checkPlan(projectDir);
  return { plan, ...check };
}

/** Validate plan.json against the transcript, the cut and the look. Writes plan.md. */
export function checkPlan(projectDir) {
  const project = Project.open(projectDir);
  if (!existsSync(project.file("plan.json"))) throw new UserError("There's no plan for this reel yet.", { code: "no_plan" });
  const plan = readJson(project.file("plan.json"));
  const look = readJson(project.file("look.json"));
  const edl = readJson(project.file("edl.json"));
  const transcript = readJson(project.file("transcript.json"));
  const kept = new Map(edl.words.map((w) => [w.id, w]));
  const all = new Set(transcript.words.map((w) => w.id));
  const problems = [];
  const warnings = [];
  const countWords = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;

  if (plan.hook?.show) {
    if (!plan.hook.text?.trim()) problems.push("hook.text is empty");
    if (countWords(plan.hook.text) > look.titles.hook.max_words) problems.push(`hook.text has more than ${look.titles.hook.max_words} words`);
  }
  const titleTimes = [];
  for (const [i, t] of (plan.titles || []).entries()) {
    if (!t.text?.trim()) problems.push(`titles[${i}].text is empty`);
    if (countWords(t.text) > look.titles.section.max_words) problems.push(`titles[${i}] has more than ${look.titles.section.max_words} words`);
    if (!kept.has(t.at)) problems.push(`titles[${i}].at (${t.at}) is not a word that stays in the cut`);
    else titleTimes.push(kept.get(t.at).start);
  }
  titleTimes.sort((a, b) => a - b);
  for (let i = 1; i < titleTimes.length; i++) if (titleTimes[i] - titleTimes[i - 1] < 4) warnings.push("two titles are less than 4 s apart");
  const hookEnd = hookEndOf(plan, look);
  if (plan.hook?.show && titleTimes.some((t) => t < hookEnd + 0.5)) problems.push("a title starts while the hook is still on screen");
  for (const id of plan.highlights || []) if (!kept.has(id)) problems.push(`highlight ${id} is not a word that stays in the cut`);
  for (const [i, z] of (plan.zooms || []).entries()) if (!kept.has(z.at)) problems.push(`zooms[${i}].at (${z.at}) is not a word that stays in the cut`);
  for (const [i, s] of (plan.sfx || []).entries()) {
    if (!kept.has(s.at)) problems.push(`sfx[${i}].at (${s.at}) is not a word that stays in the cut`);
    if (!SFX[s.sound]) problems.push(`sfx[${i}].sound "${s.sound}" is not in the sound kit (${Object.keys(SFX).join(", ")})`);
  }
  const effects = (plan.effects || []).map((entry) => ({ entry, e: loadEffect(entry?.id) }));
  for (const [i, { entry, e }] of effects.entries()) {
    // Without words of its own, an opening or closing effect shows the plan's line, so that has to fit.
    const own = e?.role === "hook" ? plan.hook?.text : e?.role === "end" ? plan.end_card?.text : null;
    problems.push(...checkEffect({ ...entry, text: entry?.text || own || entry?.text }, e, `effects[${i}]`));
    if (!e || ["hook", "end"].includes(e.role)) continue;
    if (!entry.at && !FULL_FRAME.has(e.role)) problems.push(`effects[${i}].at is needed: the word it starts on`);
    else if (!entry.at && e.role === "transition") problems.push(`effects[${i}].at is needed: the word the new part starts on`);
    else if (entry.at && !kept.has(entry.at)) problems.push(`effects[${i}].at (${entry.at}) is not a word that stays in the cut`);
    else if (!FULL_FRAME.has(e.role) && plan.hook?.show && kept.get(entry.at).start < hookEnd) problems.push(`effects[${i}] starts while the hook is still on screen`);
  }
  for (const role of ["hook", "end"]) if (effects.filter((x) => x.e?.role === role).length > 1) problems.push(`only one ${role} effect fits in a reel`);
  if (effects.some((x) => x.e?.role === "hook") && !plan.hook?.show) problems.push("a hook effect needs hook.show to be true");
  const timed = effects.filter((x) => x.e && x.entry.at && kept.has(x.entry.at) && !FULL_FRAME.has(x.e.role)).map((x) => ({ s: kept.get(x.entry.at).start, d: x.entry.seconds ?? x.e.seconds, id: x.e.id })).sort((a, b) => a.s - b.s);
  for (let i = 1; i < timed.length; i++) if (timed[i].s < timed[i - 1].s + timed[i - 1].d) warnings.push(`${timed[i].id} starts while ${timed[i - 1].id} is still on screen`);
  if (effects.length > Math.max(3, Math.ceil(edl.duration / 8))) warnings.push("more than one effect every 8 s will feel busy");
  for (const [id, text] of Object.entries(plan.caption_fixes || {})) {
    if (!all.has(id)) problems.push(`caption_fixes: ${id} is not a transcript word`);
    // "" hides a word from the captions (it is still heard); otherwise 1 to 3 words.
    if (countWords(text) > 3) problems.push(`caption_fixes: ${id} must be at most 3 words ("" hides the word)`);
  }
  if ((plan.highlights || []).length > Math.ceil(edl.duration / 2.5)) warnings.push("more than one highlighted word every 2.5 s will feel busy");

  writeText(project.file("plan.md"), planMarkdown(plan, look, edl, kept, project.meta));
  const ok = problems.length === 0;
  // A changed plan means the layout, check and video made from the old one are out of date.
  project.invalidateFrom("compose");
  if (ok) project.markStage("plan");
  return { ok_plan: ok, problems, warnings, plan_md: project.file("plan.md") };
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function planMarkdown(plan, look, edl, kept, meta) {
  const lines = [];
  lines.push(`# Your reel plan`);
  lines.push("");
  lines.push(`**Look:** ${look.meta.name} · **Cut:** ${meta.cut_mode ?? "natural"} · **Length:** ${mmss(edl.duration)} (from ${mmss(meta.proxy?.duration ?? edl.duration)})`);
  lines.push("");
  if (plan.hook?.show) lines.push(`**Opening line:** “${plan.hook.text}”`);
  if (plan.titles?.length) {
    lines.push("");
    lines.push("**Titles:**");
    for (const t of plan.titles) lines.push(`- ${mmss(kept.get(t.at)?.start ?? 0)} “${t.text}”`);
  }
  const fx = (plan.effects || []).map((x) => ({ x, e: loadEffect(x.id) })).filter((o) => o.e);
  if (fx.length) {
    lines.push("");
    lines.push("**Effects:**");
    for (const { x, e } of fx) lines.push(`- ${e.role === "hook" ? "Opening" : e.role === "end" ? "Ending" : x.at ? mmss(kept.get(x.at)?.start ?? 0) : "Throughout"}: ${e.name}${x.text ? ` “${x.text.replace(/\s*\|\s*/g, ", ")}”` : ""}`);
  }
  const hl = (plan.highlights || []).map((id) => kept.get(id)?.text).filter(Boolean);
  if (hl.length) lines.push("", `**Highlighted words:** ${hl.map((t) => t.replace(/[.,!?;:]/g, "")).join(", ")}`);
  if (plan.zooms?.length) lines.push("", `**Zooms:** ${plan.zooms.length} on key moments`);
  const sounds = [look.sound.sfx.hook && plan.hook?.show ? "a soft sound on the opening" : null, plan.titles?.length && look.sound.sfx.title ? "on each title" : null, plan.sfx?.length ? `${plan.sfx.length} extra accents` : null].filter(Boolean);
  lines.push("", `**Sound:** ${sounds.length ? sounds.join(", ") : "no extra sounds"}; music ${plan.music ? "on, quietly under your voice" : "off"}`);
  if (plan.end_card?.show) lines.push("", `**Ending:** “${plan.end_card.text}”`);
  const fixes = Object.entries(plan.caption_fixes || {});
  if (fixes.length) lines.push("", `**Caption spelling fixes:** ${fixes.length}`);
  lines.push("");
  return lines.join("\n");
}

