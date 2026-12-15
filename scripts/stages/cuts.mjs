// Stage 4, Cut list: work out the Tight / Natural / Keep everything versions, then apply the
// one the person picks to make the edited working copy (work/edit.mp4).
import { existsSync } from "node:fs";
import { buildCuts, MODES, retakeCandidates } from "../lib/cutlist.mjs";
import { ffmpeg, probe } from "../lib/media.mjs";
import { Project } from "../lib/project.mjs";
import { TimeMap } from "../lib/timemap.mjs";
import { loadConfig, readJson, round, UserError, writeJson } from "../lib/util.mjs";

function inputs(project) {
  const transcript = readJson(project.file("transcript.json"));
  const energy = readJson(project.file("work", "energy.json"));
  const fps = loadConfig("engine").output.fps;
  return { transcript, energy, fps, duration: project.meta.proxy.duration };
}

/** Compute every mode's cut list and the retake candidates for Claude to judge. */
export function computeCuts(projectDir, { extra, restore } = {}) {
  const project = Project.open(projectDir);
  const { transcript, energy, fps, duration } = inputs(project);
  const prev = readJson(project.file("cuts.json"), {});
  const judgement = {
    extra: extra ?? prev.judgement?.extra ?? [],
    restore: restore ?? prev.judgement?.restore ?? [],
  };
  const modes = {};
  for (const name of Object.keys(MODES)) {
    modes[name] = buildCuts(transcript.words, energy, duration, name, { ...judgement, fps });
  }
  const data = {
    duration,
    judgement,
    retake_candidates: retakeCandidates(transcript.words),
    modes,
    selected: prev.selected ?? null,
  };
  writeJson(project.file("cuts.json"), data);
  project.markStage("cuts");
  return {
    retake_candidates: data.retake_candidates,
    modes: Object.fromEntries(Object.entries(modes).map(([k, v]) => [k, { label: v.label, ...v.summary, words_removed: v.summary.words_removed.length }])),
  };
}

/** Apply a mode: write edl.json and render the edited working copy. */
export async function applyCut(projectDir, mode) {
  const project = Project.open(projectDir);
  const cuts = readJson(project.file("cuts.json"));
  const chosen = cuts.modes[mode];
  if (!chosen) throw new UserError("That edit option isn't available.", { code: "bad_mode" });
  const { transcript, fps } = inputs(project);
  const out = loadConfig("engine").output;
  const map = new TimeMap(chosen.segments);
  const edl = {
    mode,
    fps,
    duration: map.duration,
    segments: chosen.segments,
    cut_points: map.cutPoints(),
    words: map.mapWords(transcript.words),
  };

  const proxy = project.meta.proxy.path;
  const edit = project.file("work", "edit.mp4");
  const args = [];
  const filters = [];
  const fade = 0.006;
  // Trim by whole frames and whole samples so picture and sound stay locked over many cuts.
  const rate = 48000;
  chosen.segments.forEach((s, i) => {
    const frames = Math.round((s.src_end - s.src_start) * fps);
    const len = frames / fps;
    const samples = Math.round(len * rate);
    args.push("-ss", String(s.src_start), "-t", String(round(len + 0.1, 4)), "-i", proxy);
    filters.push(`[${i}:v]setpts=PTS-STARTPTS,trim=end_frame=${frames}[v${i}]`);
    filters.push(`[${i}:a]aresample=${rate},asetpts=PTS-STARTPTS,atrim=end_sample=${samples},afade=t=in:st=0:d=${fade},afade=t=out:st=${round(Math.max(0, len - fade), 4)}:d=${fade}[a${i}]`);
  });
  const n = chosen.segments.length;
  filters.push(`${chosen.segments.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${n}:v=1:a=1[v][a]`);
  try {
    await ffmpeg([
      ...args,
      "-filter_complex", filters.join(";"),
      "-map", "[v]", "-map", "[a]",
      "-r", String(fps),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "17",
      "-g", String(out.keyframe_every_frames), "-keyint_min", String(out.keyframe_every_frames),
      "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
      "-movflags", "+faststart",
      edit,
    ]);
  } catch (e) {
    throw new UserError("I couldn't make the trimmed version of your clip.", { cause: e, code: "cut_failed" });
  }
  const info = await probe(edit);
  edl.rendered_duration = info.duration;
  writeJson(project.file("edl.json"), edl);
  cuts.selected = mode;
  writeJson(project.file("cuts.json"), cuts);
  project.invalidateFrom("compose");
  project.update({ cut_mode: mode, edit: { path: edit, duration: info.duration } });
  project.markStage("cut", { mode, duration: info.duration });
  return { mode, before_s: cuts.duration, after_s: round(info.duration, 2), cuts: chosen.cuts.length, edit, exists: existsSync(edit) };
}
