// ffprobe / ffmpeg helpers.
import { round, run, runBuffer, UserError } from "./util.mjs";

export async function ffprobe(file) {
  let res;
  try {
    res = await run("ffprobe", [
      "-v", "error",
      "-show_entries",
      "format=duration,format_name,size:stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,sample_rate,channels,duration:stream_tags=rotate:stream_side_data=rotation",
      "-of", "json",
      file,
    ]);
  } catch (e) {
    throw new UserError("I couldn't open that file as a video.", { cause: e, code: "not_video" });
  }
  return JSON.parse(res.stdout);
}

function parseRate(r) {
  if (!r || r === "0/0") return 0;
  const [a, b] = r.split("/").map(Number);
  return b ? a / b : a;
}

/** A compact, display-oriented summary of a media file. */
export async function probe(file) {
  const raw = await ffprobe(file);
  const v = raw.streams.find((s) => s.codec_type === "video");
  const a = raw.streams.find((s) => s.codec_type === "audio");
  if (!v) throw new UserError("That file has no picture in it, so it isn't a video I can edit.", { code: "no_video" });
  let rotation = 0;
  const sd = (v.side_data_list || []).find((d) => d.rotation !== undefined);
  if (sd) rotation = Number(sd.rotation);
  else if (v.tags?.rotate) rotation = -Number(v.tags.rotate);
  rotation = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const rotated = rotation === 90 || rotation === 270;
  const width = rotated ? v.height : v.width;
  const height = rotated ? v.width : v.height;
  const fps = parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate);
  const rfps = parseRate(v.r_frame_rate);
  return {
    duration: round(Number(raw.format.duration || v.duration || 0), 3),
    width,
    height,
    coded_width: v.width,
    coded_height: v.height,
    rotation,
    fps: round(fps, 3),
    variable_frame_rate: rfps > 0 && Math.abs(rfps - fps) > 0.5,
    video_codec: v.codec_name,
    has_audio: Boolean(a),
    audio_codec: a?.codec_name ?? null,
    sample_rate: a ? Number(a.sample_rate) : null,
    channels: a?.channels ?? null,
    container: raw.format.format_name,
    size_bytes: Number(raw.format.size || 0),
    orientation: width > height ? "landscape" : width === height ? "square" : "portrait",
  };
}

export function ffmpeg(args, opts) {
  return run("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], opts);
}

/** Decode audio to mono 16 kHz s16le PCM. */
export async function decodePcm(file, rate = 16000) {
  const buf = await runBuffer("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(rate), "-f", "s16le", "-"]);
  return new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2));
}

/** RMS level in dBFS per `hopMs` window. */
export function energyEnvelope(pcm, rate = 16000, hopMs = 10) {
  const hop = Math.round((rate * hopMs) / 1000);
  const out = [];
  for (let i = 0; i + hop <= pcm.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += pcm[j] * pcm[j];
    const rms = Math.sqrt(s / hop) / 32768;
    out.push(round(rms > 0 ? 20 * Math.log10(rms) : -120, 1));
  }
  return { hop_ms: hopMs, db: out };
}

/** Two-pass EBU R128 loudness normalisation parameters for ffmpeg's loudnorm filter. */
export async function measureLoudness(file, { I = -14, TP = -1.5, LRA = 11 } = {}) {
  const res = await run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-vn", "-af", `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:print_format=json`, "-f", "null", "-"], { check: true });
  const m = res.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) return null;
  return JSON.parse(m[0]);
}
