// The judging kit: the same three clips made in each of the four looks, with plans written the
// way Claude writes them in the studio (opening line, highlights, a section title, the end line)
// and each look's recommended cut. No hand edits. Used for the Milestone 3 judging page.
//   node tests/e2e/judging.mjs <output folder> [look ...]
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pluginPath } from "../../scripts/lib/util.mjs";

const OUT = process.argv[2];
if (!OUT) {
  console.log("Usage: node tests/e2e/judging.mjs <output folder> [look ...]");
  process.exit(2);
}
const HOME = mkdtempSync(join(tmpdir(), "rs-judge-"));
const RS = pluginPath("scripts", "rs.mjs");
const env = { ...process.env, REEL_STUDIO_HOME: HOME };
mkdirSync(OUT, { recursive: true });

function rs(...args) {
  const r = spawnSync(process.execPath, [RS, ...args], { env, encoding: "utf8", maxBuffer: 64 << 20 });
  const out = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  if (!out.ok) throw new Error(`${args[0]}: ${out.error} ${out.hint || ""}`);
  return out;
}

const CLIPS = {
  megan: {
    clip: "nasa-megan-back-to-school.mp4",
    hook: "How an astronaut beat first-day nerves",
    highlights: ["w38", "w66", "w94", "w97", "w127", "w175", "w179"],
    titles: [{ at: "w158", text: "Bring this with you", label: "the mindset" }],
    zooms: ["w94", "w175"],
    end: "save this for day one",
    post: "Even astronauts get first-day nerves. Here's what got me through training.",
  },
  christmas: {
    clip: "nasa-christmas-crew.mp4",
    hook: "How astronauts spend Christmas in orbit",
    highlights: ["w19", "w44", "w107", "w132", "w157", "w201", "w307"],
    titles: [{ at: "w116", text: "No candles in space", label: "christmas eve" }],
    zooms: ["w132", "w307"],
    end: "happy holidays from orbit",
    post: "Candlelight is off the table up here, so we found another way.",
  },
  gautam: {
    clip: "wikipedians-speak-gautam-john.webm",
    hook: "A model that shouldn't work, but does",
    short_hook: "Wikipedia shouldn't work. But it does.",
    highlights: ["w26", "w53", "w134", "w161", "w196"],
    titles: [{ at: "w145", text: "It saves languages", label: "why it matters" }],
    zooms: ["w28", "w196"],
    end: "share this with a wikipedian",
    post: "Why the Wikipedia model matters beyond the encyclopedia.",
  },
};

const looks = process.argv.slice(3).length ? process.argv.slice(3) : ["linen", "sticker", "mono", "marquee"];

// Each clip is made ready once (copy, frame, listen, cut list); every look starts from there.
rs("init-workspace");
for (const c of Object.values(CLIPS)) {
  const file = pluginPath("tests", "clips", c.clip);
  if (!existsSync(file)) {
    console.log(`No clip at ${file}. Run tests/clips/fetch.sh first.`);
    process.exit(2);
  }
  const inbox = join(HOME, "Inbox", c.clip);
  copyFileSync(file, inbox);
  c.dir = rs("ingest", inbox, "--name", c.clip.split(".")[0]).project;
  for (const step of ["normalise", "transcribe", "cuts"]) rs(step, "-p", c.dir);
}
const results = [];
for (const look of looks) {
  for (const [name, c] of Object.entries(CLIPS).filter(([n]) => !process.env.ONLY || n === process.env.ONLY)) {
    const P = ["-p", c.dir];
    const t0 = Date.now();
    try {
      rs("look", look, ...P);
      const lookJson = JSON.parse(readFileSync(join(c.dir, "look.json"), "utf8"));
      const mode = lookJson.pacing.default_cut_mode;
      rs("cut", "--mode", mode, ...P);
      rs("plan", "--draft", "--force", ...P);
      const planFile = join(c.dir, "plan.json");
      const plan = JSON.parse(readFileSync(planFile, "utf8"));
      const kept = new Set(JSON.parse(readFileSync(join(c.dir, "edl.json"), "utf8")).words.map((w) => w.id));
      Object.assign(plan, {
        look,
        // Claude shortens the line when a look allows fewer words (Marquee: 6).
        hook: { text: c.hook.split(/\s+/).length > (lookJson.titles?.hook?.max_words ?? 99) && c.short_hook ? c.short_hook : c.hook, show: true },
        highlights: c.highlights.filter((id) => kept.has(id)),
        titles: c.titles.filter((t) => kept.has(t.at)),
        zooms: c.zooms.filter((id) => kept.has(id)).map((at) => ({ at })),
        end_card: { text: c.end, show: true },
        post_caption: c.post,
        drafted_by: "claude",
      });
      writeFileSync(planFile, JSON.stringify(plan, null, 2));
      const checked = rs("plan", ...P);
      if (checked.problems?.length) throw new Error(`plan: ${checked.problems.join("; ")}`);
      const q = rs("qa", ...P);
      if (!q.passed) throw new Error(`qa held back: ${JSON.stringify(q.failing).slice(0, 300)}`);
      const v = rs("render", ...P);
      rs("deliver", ...P);
      const dest = join(OUT, `${name}-${look}.mp4`);
      copyFileSync(v.video, dest);
      results.push({ name, look, mode, ok: true, s: Math.round((Date.now() - t0) / 1000), duration: v.duration, qa_rounds: q.rounds });
    } catch (e) {
      results.push({ name, look, ok: false, error: e.message });
    }
    console.log(JSON.stringify(results.at(-1)));
    writeFileSync(join(OUT, `results-${looks.join("-")}.json`), JSON.stringify(results, null, 2));
  }
}
