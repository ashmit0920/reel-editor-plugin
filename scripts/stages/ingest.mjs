// Stage 1, Ingest: copy the clip into a new project folder and probe it.
// The original file is only ever read; its checksum is recorded before and after.
import { constants, copyFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { probe } from "../lib/media.mjs";
import { initWorkspace, Project, VIDEO_EXT, workspaceRoot } from "../lib/project.mjs";
import { ensureDir, sha256File, slugify, today, UserError } from "../lib/util.mjs";

/** `base`, or `base-2`, `base-3`… when a reel of any date already uses it. */
export function uniqueSlug(projects, base) {
  const taken = new Set((existsSync(projects) ? readdirSync(projects) : []).map((d) => d.replace(/^\d{4}-\d{2}-\d{2}-/, "")));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

export async function ingest(file, { name, root = workspaceRoot() } = {}) {
  const original = resolve(file);
  if (!existsSync(original) || !statSync(original).isFile()) {
    throw new UserError("I couldn't find that clip; is it still in the folder?", { code: "missing_clip" });
  }
  if (!VIDEO_EXT.has(extname(original).toLowerCase())) {
    throw new UserError("That file doesn't look like a video, so try a .mov or .mp4 from your phone.", { code: "not_video" });
  }
  initWorkspace(root);
  const stat = statSync(original);
  const before = await sha256File(original);
  const info = await probe(original);
  if (info.duration < 3) throw new UserError("That clip is under 3 seconds, which is too short for a reel.", { code: "too_short" });
  if (info.duration > 600) throw new UserError("That clip is over 10 minutes, so trim it to the part you want first.", { code: "too_long" });
  if (!info.has_audio) throw new UserError("That clip has no sound, so there's nothing to caption.", { code: "no_audio" });

  // The slug names the finished files in Exports, so it is unique across every reel: two clips
  // called IMG_0001 never overwrite each other's video.
  const base = slugify(name || basename(original, extname(original)));
  const slug = uniqueSlug(join(root, "Projects"), base);
  const dir = join(root, "Projects", `${today()}-${slug}`);
  ensureDir(join(dir, "source"));
  ensureDir(join(dir, "logs"));
  const copy = join(dir, "source", basename(original));
  copyFileSync(original, copy, constants.COPYFILE_EXCL);
  const copied = await sha256File(copy);
  const after = await sha256File(original);
  if (copied !== before || after !== before) {
    throw new UserError("The copy of your clip didn't match the original, so I stopped to keep it safe.", { code: "copy_mismatch" });
  }

  const project = new Project(dir);
  project.update({
    schema: 1,
    slug,
    created: new Date().toISOString(),
    original: { path: original, sha256: before, size_bytes: stat.size, modified: stat.mtime.toISOString() },
    source: { path: copy, sha256: copied },
    probe: info,
  });
  project.markStage("ingest");
  return { project: dir, slug, probe: info };
}
