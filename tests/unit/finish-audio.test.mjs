// AC: finished videos sit at -14 LUFS (±1) with no clipped peaks. A short, quiet mix with sudden
// loud peaks is the hard case: it once came out 4 dB too quiet and clipping.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ffmpeg, probe } from "../../scripts/lib/media.mjs";
import { finishAudio } from "../../scripts/stages/render.mjs";
import { tempDir } from "./helpers.mjs";

const mixes = {
  "quiet, with sharp peaks": "0.03*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*3*t))+0.8*sin(2*PI*900*t)*lt(mod(t+0.9,1.6),0.012)",
  "even and quiet": "0.02*sin(2*PI*220*t)",
  "too loud": "0.95*sin(2*PI*300*t)*(0.7+0.3*sin(2*PI*2*t))",
};

describe("finished sound", () => {
  for (const [name, expr] of Object.entries(mixes)) {
    it(name, async () => {
      const { dir, cleanup } = tempDir();
      try {
        const file = join(dir, "v.mp4");
        await ffmpeg(["-f", "lavfi", "-i", "color=gray:s=64x64:r=30:d=7", "-f", "lavfi", "-i", `aevalsrc='${expr}':s=48000:d=7`, "-c:v", "libx264", "-c:a", "aac", "-b:a", "192k", file]);
        const r = await finishAudio(file, { I: -14, TP: -1.5, duration: 7 });
        assert.ok(Math.abs(r.lufs + 14) <= 1, `${r.lufs} LUFS`);
        assert.ok(r.true_peak <= -1, `${r.true_peak} dB peak`);
        assert.deepEqual(readdirSync(dir), ["v.mp4"], "no leftovers");
        assert.ok(existsSync(file) && Math.abs((await probe(file)).duration - 7) < 0.1);
      } finally {
        cleanup();
      }
    });
  }
});
