// Our own sound kit, synthesised with FFmpeg from formulas: no samples, no licences to track.
// Every sound is deterministic, so the same look always sounds the same.
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ffmpeg } from "./media.mjs";
import { ensureDir, round, run } from "./util.mjs";

async function peakDb(file) {
  const res = await run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-af", "volumedetect", "-f", "null", "-"]);
  const m = res.stderr.match(/max_volume: (-?[0-9.]+) dB/);
  return m ? Number(m[1]) : 0;
}

const VERSION = 2;
// Levels the looks' volumes are relative to: effects peak at -3 dBFS, music beds sit at -20 LUFS.
const SFX_PEAK_DB = -3;
const MUSIC_LUFS = -20;
const RATE = 48000;
const env = (attack) => `min(1,t/${attack})`;
const noise = "(random(0)*2-1)";

/** name -> { d: seconds, expr: aevalsrc expression, af: extra filters } */
export const SFX = {
  chime: {
    d: 1.8,
    expr: `(0.5*sin(2*PI*659.25*t)+0.32*sin(2*PI*1318.5*t)*exp(-t*1.6)+0.16*sin(2*PI*1975.5*t)*exp(-t*3))*exp(-t*2.1)*${env(0.004)}`,
    af: "aecho=0.8:0.55:90|170:0.22|0.12,highpass=f=180",
  },
  "chime-low": {
    d: 2.0,
    expr: `(0.5*sin(2*PI*440*t)+0.3*sin(2*PI*880*t)*exp(-t*1.4)+0.14*sin(2*PI*1320*t)*exp(-t*2.6))*exp(-t*1.8)*${env(0.006)}`,
    af: "aecho=0.8:0.5:110|200:0.2|0.1,highpass=f=120",
  },
  tick: { d: 0.08, expr: `sin(2*PI*2600*t)*exp(-t*140)*${env(0.001)}`, af: "highpass=f=900" },
  click: { d: 0.04, expr: `${noise}*exp(-t*380)`, af: "bandpass=f=3200:width_type=q:w=1.2" },
  pop: { d: 0.2, expr: `sin(2*PI*(180*t+900*(1-exp(-35*t))/35))*exp(-t*22)*${env(0.002)}`, af: "highpass=f=90" },
  whoosh: { d: 0.6, expr: `${noise}*pow(sin(PI*t/0.6),2)`, af: "highpass=f=350,lowpass=f=3800,volume=0.8" },
  riser: { d: 1.1, expr: `(0.6*sin(2*PI*(200*t+450*t*t))+0.5*${noise})*pow(t/1.1,1.6)`, af: "lowpass=f=5000,highpass=f=150" },
  hit: { d: 0.9, expr: `(sin(2*PI*55*t)*exp(-t*5)+0.45*${noise}*exp(-t*28))*${env(0.002)}`, af: "lowpass=f=6000" },
};

export function soundCacheDir() {
  return ensureDir(process.env.REEL_STUDIO_CACHE ? join(process.env.REEL_STUDIO_CACHE, "sounds") : join(homedir(), ".reel-studio", "cache", "sounds"));
}

/** Make (or reuse) one sound effect; returns { path, duration }. */
export async function sfxFile(name) {
  const def = SFX[name];
  if (!def) throw new Error(`Unknown sound ${name}`);
  const out = join(soundCacheDir(), `${name}.v${VERSION}.wav`);
  if (!existsSync(out)) {
    const raw = `${out}.raw.wav`;
    await ffmpeg([
      "-v", "error",
      "-f", "lavfi", "-i", `aevalsrc=exprs='${def.expr}':s=${RATE}:d=${def.d}`,
      "-af", `${def.af},afade=t=out:st=${round(def.d * 0.85, 3)}:d=${round(def.d * 0.15, 3)}`,
      "-ac", "2", "-ar", String(RATE), "-c:a", "pcm_f32le",
      raw,
    ]);
    const peak = await peakDb(raw);
    await ffmpeg(["-v", "error", "-i", raw, "-af", `volume=${round(SFX_PEAK_DB - peak, 2)}dB`, "-c:a", "pcm_s16le", out]);
    rmSync(raw, { force: true });
  }
  return { path: out, duration: def.d };
}

export const MUSIC = {
  // Warm, open voicings: Fmaj7, Am7, Dm9, Bbmaj7.
  "pad-warm": [
    [174.61, 220.0, 261.63, 329.63],
    [220.0, 261.63, 329.63, 392.0],
    [146.83, 174.61, 220.0, 329.63],
    [116.54, 146.83, 174.61, 220.0],
  ],
  // Brighter major colours for playful looks: Cadd9, G6, Am7, Fmaj9.
  "pad-bright": [
    [261.63, 293.66, 329.63, 392.0],
    [196.0, 246.94, 293.66, 329.63],
    [220.0, 261.63, 329.63, 392.0],
    [174.61, 220.0, 261.63, 392.0],
  ],
};

function chordExpr(chord, harmonic) {
  return chord.map((f) => `sin(2*PI*${f}*t)+${harmonic}*sin(4*PI*${f}*t)`).join("+");
}

/** A chord progression, crossfaded in two staggered layers, as one aevalsrc expression. */
function padExpr(chords, step = 4, harmonic = 0.22) {
  const cycle = step * chords.length;
  const pick = (tt) => {
    let e = chordExpr(chords.at(-1), harmonic).replaceAll("*t)", `*(${tt}))`);
    for (let i = chords.length - 2; i >= 0; i--) {
      e = `if(lt(mod(${tt},${cycle}),${(i + 1) * step}),${chordExpr(chords[i], harmonic).replaceAll("*t)", `*(${tt}))`)},${e})`;
    }
    return e;
  };
  const layerA = `(${pick("t")})*pow(sin(PI*mod(t,${step})/${step}),0.8)`;
  const layerB = `(${pick(`t+${cycle}-${step / 2}`)})*pow(sin(PI*mod(t+${step / 2},${step})/${step}),0.8)`;
  return `0.07*(${layerA}+${layerB})`;
}

/** A music bed exactly `duration` seconds long, written to `out`. */
export async function musicFile(name, duration, out, { fade = 1.5 } = {}) {
  const chords = MUSIC[name];
  if (!chords) throw new Error(`Unknown music bed ${name}`);
  const d = round(duration, 3);
  const cache = join(soundCacheDir(), `${name}.v${VERSION}.${Math.round(d * 1000)}.wav`);
  if (!existsSync(cache)) {
    await ffmpeg([
      "-v", "error",
      "-f", "lavfi", "-i", `aevalsrc=exprs='${padExpr(chords)}':s=${RATE}:d=${d}`,
      "-af", `lowpass=f=1500,aecho=0.8:0.6:180|340:0.3|0.18,loudnorm=I=${MUSIC_LUFS}:TP=-3:LRA=7,aresample=${RATE},afade=t=in:st=0:d=${fade},afade=t=out:st=${round(Math.max(0, d - fade), 3)}:d=${fade}`,
      "-ac", "2", "-ar", String(RATE), "-c:a", "pcm_s16le",
      cache,
    ]);
  }
  copyFileSync(cache, out);
  return { path: out, duration: d };
}
