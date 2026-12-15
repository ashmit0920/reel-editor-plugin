// Plan preview: three stills of the reel as planned (opening, middle, ending), shown to the
// person before anything is rendered.
import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hf } from "../lib/hf.mjs";
import { Project } from "../lib/project.mjs";
import { ensureDir, readJson, round, UserError } from "../lib/util.mjs";
import { compose } from "./compose.mjs";

export function previewTimes(reelIn) {
  const reel = { ...reelIn, captions: reelIn.captions.filter((c) => !c.hidden) };
  const hook = reel.titles.find((t) => t.kind === "hook");
  const end = reel.titles.find((t) => t.kind === "end");
  const settled = (g) => Math.min(g.end - 0.05, Math.max(...g.words.map((w) => w.start)) + 0.35);
  const opening = hook ? Math.min(hook.end - 0.3, hook.start + 1.0) : reel.captions[0] ? settled(reel.captions[0]) : 1;
  const midGroups = reel.captions.filter((g) => g.start > reel.duration * 0.35 && g.start < reel.duration * 0.65);
  const mid = midGroups.find((g) => g.words.some((w) => w.em)) || midGroups[0] || reel.captions[Math.floor(reel.captions.length / 2)];
  const middle = mid ? settled(mid) : reel.duration / 2;
  const ending = end ? Math.min(end.end - 0.1, end.start + 1.0) : reel.duration - 0.5;
  return { opening: round(opening, 2), middle: round(middle, 2), ending: round(ending, 2) };
}

export async function preview(projectDir) {
  const project = Project.open(projectDir);
  await compose(projectDir);
  const reel = readJson(project.file("comp", "reel.json"));
  const times = previewTimes(reel);
  const dir = ensureDir(project.file("preview"));
  const tmp = join(dir, ".shots");
  rmSync(tmp, { recursive: true, force: true });
  const at = Object.values(times);
  const res = await hf(["snapshot", "--at", at.join(","), "--no-end", "-o", tmp, "--json"], { cwd: project.file("comp"), json: true, check: false });
  const frames = res.data?.frames || [];
  if (frames.length < 3) throw new UserError("I couldn't make the preview pictures.", { code: "preview_failed" });
  const out = {};
  for (const [name, t] of Object.entries(times)) {
    const f = frames.reduce((a, b) => (Math.abs(b.time - t) < Math.abs(a.time - t) ? b : a));
    const dest = join(dir, `${name}.png`);
    copyFileSync(f.path, dest);
    out[name] = dest;
  }
  const sheet = res.data?.contactSheets?.[0];
  if (sheet && existsSync(sheet)) copyFileSync(sheet, join(dir, "sheet.jpg"));
  for (const f of readdirSync(tmp)) rmSync(join(tmp, f), { force: true });
  return { stills: out, sheet: existsSync(join(dir, "sheet.jpg")) ? join(dir, "sheet.jpg") : null, plan_md: project.file("plan.md") };
}
