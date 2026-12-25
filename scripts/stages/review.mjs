// Review of a finished reel against its look's checklist: the facts a script can measure, and
// stills from the finished video for Claude to look at. Reads only; it never changes the reel.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadEffect } from "../lib/effects.mjs";
import { ffmpeg, measureLoudness, probe } from "../lib/media.mjs";
import { Project } from "../lib/project.mjs";
import { ensureDir, loadConfig, readJson, round, sha256File, UserError } from "../lib/util.mjs";

const countWords = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;

/** The checklist, from the look's own numbers. Each item says what was looked at and how it went. */
export function checklist({ look, reel, qa, plan, info, loudness, srt, intact, upToDate }, target = loadConfig("engine").output) {
  const items = [];
  const add = (id, label, ok, note) => items.push({ id, label, ok, note });
  const hook = reel.titles.find((t) => t.kind === "hook");
  const shown = reel.captions.filter((c) => !c.hidden);
  add("up-to-date", "The video matches the latest plan", upToDate, upToDate ? "yes" : "something changed after the video was made");
  add("size", "Fills a phone screen", info.width === target.width && info.height === target.height, `${info.width} by ${info.height}`);
  add("length", "A length people finish", info.duration >= 7 && info.duration <= 90, `${Math.round(info.duration)} seconds${info.duration > 90 ? "; under 60 is easier to finish" : ""}`);
  add("sound-level", "Voice at the level the apps use", loudness === null ? null : Math.abs(loudness - target.loudness_lufs) <= 1.5, loudness === null ? "couldn't be measured" : `${round(loudness, 1)}, aiming for ${target.loudness_lufs}`);
  if (plan.hook?.show) {
    add("opening-seen", "The opening line is on screen straight away", Boolean(hook && !hook.hidden && hook.start <= 0.6), hook && !hook.hidden ? `from ${round(hook.start, 1)} s` : "left off, because your face fills the frame there");
    add("opening-short", `The opening line is ${look.titles.hook.max_words} words or fewer`, countWords(hook?.text ?? plan.hook.text) <= look.titles.hook.max_words + (hook?.effect ? 2 : 0), `${countWords(hook?.text ?? plan.hook.text)} words`);
  } else add("opening-seen", "The opening line is on screen straight away", false, "this reel has no opening line");
  add("clear", "Text stays off faces and the app's buttons", Boolean(qa?.passed), qa ? `${qa.checked} pieces of text checked` : "not checked yet");
  add("caption-length", `Captions of ${look.captions.words_per_group.max} words or fewer`, shown.every((c) => c.words.length <= look.captions.words_per_group.max), `${shown.length} captions`);
  const hiddenShare = reel.captions.length ? 1 - shown.length / reel.captions.length : 0;
  add("captions-shown", "Nearly every caption is on screen", hiddenShare <= 0.15, hiddenShare ? `${reel.captions.length - shown.length} of ${reel.captions.length} step aside` : "all of them");
  const em = shown.flatMap((c) => c.words).filter((w) => w.em).length;
  // A look that lights up a word in every caption sets its own pace; only the plan-led ones are paced here.
  if (look.captions.emphasis_rule === "plan-then-sparse") add("highlights", "Highlighted words are rare enough to matter", em <= Math.ceil(reel.duration / 2.5) && em > 0, `${em} in ${Math.round(reel.duration)} seconds`);
  const starts = reel.titles.filter((t) => t.kind === "section" && !t.hidden).map((t) => t.start).sort((a, b) => a - b);
  add("titles", "Titles have room around them", starts.every((t, i) => !i || t - starts[i - 1] >= 4), starts.length ? `${starts.length} titles` : "none used");
  const fx = (plan.effects || []).filter((x) => loadEffect(x.id));
  if (fx.length) add("effects", "Effects are used sparingly", fx.length <= Math.max(3, Math.ceil(reel.duration / 8)), `${fx.length} used`);
  add("ending", "It ends on a clear next step", reel.titles.some((t) => t.kind === "end" && !t.hidden), plan.end_card?.show ? `“${plan.end_card.text}”` : "no closing line");
  add("subtitles", "A subtitles file is saved with it", srt, srt ? "yes" : "missing");
  add("original", "Your original clip is untouched", intact, intact === null ? "the original has been moved, so I couldn't check" : intact ? "yes" : "it has changed since I copied it");
  return items;
}

export async function review(projectDir) {
  const project = Project.open(projectDir);
  const meta = project.meta;
  const video = meta.render?.path;
  if (!video || !existsSync(video)) throw new UserError("The final video hasn't been made yet.", { code: "not_rendered" });
  const look = readJson(project.file("look.json"));
  const reel = readJson(project.file("comp", "reel.json"));
  const plan = readJson(project.file("plan.json"));
  const info = await probe(video);
  const level = await measureLoudness(video);
  const items = checklist({
    look, reel, plan, info,
    qa: readJson(project.file("qa", "report.json"), null),
    loudness: level ? Number(level.input_i) : null,
    srt: existsSync(video.replace(/\.mp4$/, ".srt")),
    intact: existsSync(meta.original.path) ? (await sha256File(meta.original.path)) === meta.original.sha256 : null,
    upToDate: project.stageDone("render"),
  });
  // Six moments of the finished video in one picture: the opening, then evenly to the end.
  const dir = ensureDir(project.file("review"));
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { force: true });
  const hook = reel.titles.find((t) => t.kind === "hook" && !t.hidden);
  const D = info.duration;
  const times = [hook ? hook.start + 1 : 1, D * 0.25, D * 0.45, D * 0.65, D * 0.85, D - 0.6].map((t) => round(Math.max(0, Math.min(D - 0.1, t)), 2));
  const stills = join(dir, "stills.jpg");
  await ffmpeg(["-v", "error", ...times.flatMap((t) => ["-ss", String(t), "-i", video]), "-filter_complex", `${times.map((_, i) => `[${i}:v]scale=360:640[s${i}]`).join(";")};${times.map((_, i) => `[s${i}]`).join("")}hstack=inputs=${times.length}`, "-frames:v", "1", "-q:v", "3", stills]);
  return { look: look.meta.name, passed: items.filter((i) => i.ok).length, total: items.length, items, stills, stills_at: times };
}
