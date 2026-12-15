// Make the edge-case test clips that no openly licensed footage provides, from the downloaded
// sources (run by fetch.sh). Each is a fixed FFmpeg recipe, so the set is the same everywhere.
// Licences: tests/clips/README.md (every source allows adaptation).
import { existsSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../../scripts/lib/util.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const src = (f) => join(here, "sources", f);
const out = (f) => join(here, f);
const ff = (args) => run("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-y", ...args]);
const x264 = ["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p"];
const aac = ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"];

const recipes = {
  // 1. iPhone default: HEVC in a .mov, stored landscape with a rotation flag that turns it
  //    upright on playback, 1080x1920 when shown.
  "phone-portrait-rotated.mov": async (dest) => {
    const tmp = `${dest}.stored.mov`;
    await ff(["-i", src("drauzio-portrait.webm"), "-vf", "scale=1080:1920:flags=lanczos,transpose=clock,setsar=1", "-c:v", "libx265", "-preset", "medium", "-crf", "22", "-tag:v", "hvc1", "-pix_fmt", "yuv420p", "-x265-params", "log-level=error", ...aac, "-ar", "44100", tmp]);
    // The flag: shown turned 90 degrees anticlockwise, which undoes the clockwise turn above.
    await ff(["-display_rotation:v:0", "90", "-i", tmp, "-c", "copy", "-movflags", "+faststart", dest]);
    rmSync(tmp, { force: true });
  },
  // 2. Android-style variable frame rate: frames dropped in an uneven pattern, original times kept.
  "phone-vfr.mp4": (dest) =>
    ff(["-i", src("asknasa-artemis.mp4"), "-vf", "select='not(eq(mod(n\\,10)\\,3))*not(eq(mod(n\\,10)\\,7))*not(eq(mod(n\\,17)\\,0))',setpts=PTS", "-fps_mode", "vfr", "-video_track_timescale", "90000", ...x264, ...aac, dest]),
  // 3. Dim room: underexposed, flat and grainy.
  "dim-room.mp4": (dest) =>
    ff(["-i", src("asknasa-ep105.mp4"), "-vf", "eq=brightness=-0.2:contrast=0.6:gamma=0.8:saturation=0.6,noise=alls=10:allf=t+u,scale=1280:720", ...x264, ...aac, dest]),
  // 4. Framed low: a portrait phone clip with the head in the lower third and empty space above.
  "framed-low.mp4": (dest) =>
    ff(["-i", out("nasa-megan-back-to-school.mp4"), "-vf", "scale=-2:960,crop=1080:960:(iw-1080)/2:0,pad=1080:1920:0:960:color=0x0a0e1a,setsar=1", "-r", "30", ...x264, ...aac, dest]),
  // 5. Fast talker: two people answering questions, sped up 1.3x with the pitch kept.
  "fast-talker.mp4": (dest) =>
    ff(["-i", src("news-conference.mp4"), "-filter_complex", "[0:v]setpts=PTS/1.3[v];[0:a]atempo=1.3[a]", "-map", "[v]", "-map", "[a]", "-r", "30", ...x264, ...aac, dest]),
  // 6. Short clip: 18 seconds.
  "short-clip.mp4": (dest) => ff(["-ss", "30", "-t", "18", "-i", out("nasa-megan-back-to-school.mp4"), ...x264, ...aac, dest]),
};

for (const [name, make] of Object.entries(recipes)) {
  const dest = out(name);
  if (existsSync(dest)) {
    console.log(`have ${name}`);
    continue;
  }
  const needs = [...String(make).matchAll(/(?:src|out)\("([^"]+)"\)/g)].map((m) => (m[0].startsWith("src") ? src(m[1]) : out(m[1])));
  const missing = needs.filter((f) => !existsSync(f));
  if (missing.length) {
    console.log(`skipping ${name}: needs ${missing.map((f) => f.slice(here.length + 1)).join(", ")}`);
    continue;
  }
  console.log(`making ${name}`);
  const part = dest.replace(/(\.\w+)$/, ".part$1");
  await make(part);
  renameSync(part, dest);
}
