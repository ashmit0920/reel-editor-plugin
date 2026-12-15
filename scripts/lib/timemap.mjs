// Map times between the working copy (source) and the edited reel (output).
import { round } from "./util.mjs";

export class TimeMap {
  constructor(segments) {
    this.segments = segments;
    this.duration = segments.length ? segments.at(-1).out_end : 0;
  }

  /** Output time for a source time, or null if that moment was cut. */
  toOut(t) {
    for (const s of this.segments) {
      if (t >= s.src_start - 1e-6 && t <= s.src_end + 1e-6) return round(s.out_start + (t - s.src_start), 4);
    }
    return null;
  }

  /** Output time, snapped into the nearest kept moment when `t` falls in a cut. */
  toOutClamped(t, prefer = "next") {
    const direct = this.toOut(t);
    if (direct !== null) return direct;
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      if (t < s.src_start) {
        if (prefer === "next" || i === 0) return s.out_start;
        return this.segments[i - 1].out_end;
      }
    }
    return this.duration;
  }

  toSrc(t) {
    for (const s of this.segments) {
      if (t >= s.out_start - 1e-6 && t <= s.out_end + 1e-6) return round(s.src_start + (t - s.out_start), 4);
    }
    return null;
  }

  /** Output times where a cut joins two segments. */
  cutPoints() {
    return this.segments.slice(1).map((s) => s.out_start);
  }

  /** Transcript words that survive the cut, with output timings. */
  mapWords(words) {
    const out = [];
    for (const w of words) {
      const mid = (w.start + w.end) / 2;
      const seg = this.segments.find((s) => mid >= s.src_start - 1e-6 && mid <= s.src_end + 1e-6);
      if (!seg) continue;
      const start = Math.max(seg.src_start, w.start);
      const end = Math.min(seg.src_end, w.end);
      out.push({ ...w, src_start: w.start, src_end: w.end, start: round(seg.out_start + (start - seg.src_start), 3), end: round(seg.out_start + (end - seg.src_start), 3) });
    }
    return out;
  }
}
