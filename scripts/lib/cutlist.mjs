// Deterministic cut maths. Everything here is a pure function of the transcript words, the
// loudness envelope and the mode, so the same clip always gets the same cut list.
// Claude's judgement (retakes, keeping a filler that fits) arrives as `extra` and `restore`.
import { round } from "./util.mjs";

export const MODES = {
  tight: { label: "Tight", maxPause: 0.24, keepPause: 0.16, lead: 0.06, tail: 0.25, fillers: "all", stutters: true, sounds: true, minCut: 0.08 },
  natural: { label: "Natural", maxPause: 0.45, keepPause: 0.3, lead: 0.12, tail: 0.4, fillers: "clear", stutters: true, sounds: true, minCut: 0.12 },
  keep: { label: "Keep everything", none: true },
};

const STRONG_FILLERS = new Set(["um", "umm", "uh", "uhh", "uhm", "erm", "er", "ah", "ahh", "eh", "hmm", "hm", "mm", "mhm", "uh-huh"]);
const PHRASE_FILLERS = [["you", "know"], ["i", "mean"], ["like"]];
// "like" after these words is a verb or comparison, not a filler ("I'd like", "looks like").
const LIKE_KEEPERS = new Set(["i", "i'd", "id", "would", "you", "we", "they", "to", "feel", "feels", "felt", "look", "looks", "looked", "seem", "seems", "just", "really", "don't", "dont", "didn't", "do", "does", "did", "things", "something", "anything", "more", "much", "be", "is", "was", "are", "were", "not", "it's", "that's", "what's"]);

export const norm = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}'-]+/gu, "").replace(/^-+|-+$/g, "");
const endsClause = (t) => /[,;:.!?…]$/.test(String(t));

/**
 * Words an editor would remove without asking: um/uh, comma-bounded "you know" / "I mean" /
 * "like", stutters ("I I") and cut-off words ("wh-").
 */
export function detectRemovals(words, mode) {
  const out = new Map(); // id -> { reason, text }
  if (mode.none) return out;
  const gapBefore = (i) => (i > 0 ? words[i].start - words[i - 1].end : 1);
  const gapAfter = (i) => (i < words.length - 1 ? words[i + 1].start - words[i].end : 1);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const n = norm(w.text);
    if (STRONG_FILLERS.has(n)) {
      out.set(w.id, { reason: "filler", text: w.text });
      continue;
    }
    if (/-$/.test(w.text.trim()) && n.length <= 4) {
      out.set(w.id, { reason: "false-start", text: w.text });
      continue;
    }
    if (mode.stutters && i < words.length - 1) {
      const next = norm(words[i + 1].text);
      if (n && n === next && !endsClause(w.text) && n.length <= 6) {
        out.set(w.id, { reason: "repeat", text: w.text });
        continue;
      }
    }
    for (const phrase of PHRASE_FILLERS) {
      const seq = words.slice(i, i + phrase.length);
      if (seq.length !== phrase.length || !seq.every((s, k) => norm(s.text) === phrase[k])) continue;
      const last = i + phrase.length - 1;
      const prev = i > 0 ? words[i - 1] : null;
      const boundedBefore = !prev || endsClause(prev.text) || gapBefore(i) >= 0.15;
      const boundedAfter = endsClause(words[last].text) || gapAfter(last) >= 0.15;
      if (phrase[0] === "like") {
        // A filler "like" is set off by a comma or a pause after it ("it was, like, huge").
        if (prev && LIKE_KEEPERS.has(norm(prev.text))) continue;
        const ok = mode.fillers === "all" ? boundedAfter : boundedBefore && boundedAfter;
        if (!ok) continue;
      } else if (mode.fillers === "clear" ? !(boundedBefore && boundedAfter) : !(boundedBefore || boundedAfter)) {
        continue;
      }
      for (let k = i; k <= last; k++) out.set(words[k].id, { reason: "filler", text: seq.map((s) => s.text).join(" ") });
    }
  }
  return out;
}

/** Speech level threshold, from how loud the words themselves are. */
export function speechThreshold(words, energy) {
  const hop = energy.hop_ms / 1000;
  const levels = [];
  for (const w of words) {
    for (let t = w.start; t < w.end; t += hop) {
      const v = energy.db[Math.floor(t / hop)];
      if (v !== undefined) levels.push(v);
    }
  }
  levels.sort((a, b) => a - b);
  const med = levels.length ? levels[Math.floor(levels.length / 2)] : -30;
  const base = Math.max(-50, Math.min(-28, med - 14));
  // Over a steady floor (room tone, a fan, quiet music) the voice must rise clear of it, but the
  // threshold stays well under the words themselves.
  const all = Float32Array.from(energy.db).sort();
  const floor = all.length ? all[Math.floor(all.length * 0.1)] : -120;
  return Math.min(med - 6, Math.max(base, floor + 8));
}

/** Voiced stretches with no transcribed word in them: usually "um", "uh" or a breath. */
export function detectSounds(words, energy, { minLen = 0.18, guard = 0.06 } = {}) {
  if (!energy?.db?.length) return [];
  const hop = energy.hop_ms / 1000;
  const thr = speechThreshold(words, energy);
  const sounds = [];
  const gaps = [];
  for (let i = 0; i <= words.length; i++) {
    const a = i === 0 ? 0 : words[i - 1].end + guard;
    const b = i === words.length ? energy.db.length * hop : words[i].start - guard;
    if (b - a >= minLen) gaps.push([a, b]);
  }
  for (const [a, b] of gaps) {
    let runStart = null;
    for (let t = a; t <= b + 1e-9; t += hop) {
      const v = energy.db[Math.floor(t / hop)] ?? -120;
      const voiced = v > thr && t < b;
      if (voiced && runStart === null) runStart = t;
      if (!voiced && runStart !== null) {
        if (t - runStart >= minLen) sounds.push({ start: round(runStart, 3), end: round(t, 3) });
        runStart = null;
      }
    }
  }
  return sounds;
}

/** Repeated phrases close together: a sign of a retake for Claude to judge. */
export function retakeCandidates(words, { window = 10, minN = 2 } = {}) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < words.length; i++) {
    for (let j = i + minN; j < words.length && words[j].start - words[i].start <= window; j++) {
      let n = 0;
      while (j + n < words.length && i + n < j && norm(words[i + n].text) && norm(words[i + n].text) === norm(words[j + n].text)) n++;
      if (n >= minN) {
        const key = `${i}:${j}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          first: { from: words[i].id, to: words[i + n - 1].id },
          second: { from: words[j].id, to: words[j + n - 1].id },
          repeated: words.slice(i, i + n).map((w) => w.text).join(" "),
          context: words.slice(i, Math.min(words.length, j + n + 2)).map((w) => w.text).join(" "),
        });
      }
    }
  }
  // Keep the longest match per first position.
  return out.filter((c, k) => !out.some((d, m) => m !== k && d.first.from === c.first.from && d.repeated.length > c.repeated.length));
}

function wordRange(words, from, to) {
  const a = words.findIndex((w) => w.id === from);
  const b = words.findIndex((w) => w.id === to);
  if (a < 0 || b < 0) return [];
  return words.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/**
 * Build the cut list for one mode.
 * extra:   [{ from, to, reason }]  word ranges Claude decided to remove (retakes, false starts)
 * restore: [id]                    words Claude decided to keep after all
 */
export function buildCuts(words, energy, duration, modeName, { extra = [], restore = [], fps = 30 } = {}) {
  const mode = MODES[modeName];
  if (!mode) throw new Error(`Unknown cut mode ${modeName}`);
  if (mode.none) {
    return finalize([], duration, fps, words, modeName);
  }
  const removed = detectRemovals(words, mode);
  for (const x of extra) {
    for (const w of wordRange(words, x.from, x.to)) removed.set(w.id, { reason: x.reason || "retake", text: w.text });
  }
  for (const id of restore) removed.delete(id);

  const sounds = mode.sounds ? detectSounds(words, energy) : [];
  const kept = words.filter((w) => !removed.has(w.id));
  const cuts = [];
  const add = (start, end, reason, detail = {}) => {
    if (end - start >= (reason === "pause" ? mode.minCut : 0.02)) cuts.push({ start: round(start), end: round(end), reason, ...detail });
  };

  if (!kept.length) return finalize([{ start: 0, end: duration, reason: "everything" }], duration, fps, words, modeName);

  // Before the first word and after the last.
  add(0, kept[0].start - mode.lead, "lead");
  add(kept.at(-1).end + mode.tail, duration, "tail");

  for (let i = 0; i < kept.length - 1; i++) {
    const a = kept[i];
    const b = kept[i + 1];
    const gap = b.start - a.end;
    const inner = words.filter((w) => w.start >= a.end - 1e-6 && w.end <= b.start + 1e-6 && removed.has(w.id));
    const innerSounds = sounds.filter((s) => s.start >= a.end - 0.01 && s.end <= b.start + 0.01);
    const blockers = [...inner.map((w) => ({ start: w.start, end: w.end })), ...innerSounds].sort((x, y) => x.start - y.start);
    const padA = mode.keepPause * 0.55;
    const padB = mode.keepPause * 0.45;
    if (blockers.length) {
      const cutStart = Math.min(a.end + padA, blockers[0].start);
      const cutEnd = Math.max(b.start - padB, blockers.at(-1).end);
      const reasons = new Set(inner.map((w) => removed.get(w.id).reason));
      if (innerSounds.length) reasons.add("sound");
      const reason = reasons.has("retake") ? "retake" : reasons.has("filler") ? "filler" : reasons.has("repeat") ? "repeat" : [...reasons][0];
      add(Math.max(a.end, cutStart), Math.min(b.start, cutEnd), reason, {
        words: inner.map((w) => w.id),
        text: inner.map((w) => w.text).join(" ") || undefined,
      });
    } else if (gap > mode.maxPause) {
      add(a.end + padA, b.start - padB, "pause");
    }
  }
  return finalize(cuts, duration, fps, words, modeName);
}

/** Merge, snap to whole frames, and derive the kept segments and a summary. */
export function finalize(cuts, duration, fps, words, modeName) {
  const snap = (t) => Math.round(t * fps) / fps;
  const sorted = cuts
    .map((c) => ({ ...c, start: Math.max(0, snap(c.start)), end: Math.min(snap(duration), snap(c.end)) }))
    .filter((c) => c.end - c.start >= 1 / fps)
    .sort((a, b) => a.start - b.start);
  const merged = [];
  for (const c of sorted) {
    const last = merged.at(-1);
    if (last && c.start <= last.end + 1e-9) {
      last.end = Math.max(last.end, c.end);
      last.reasons = [...new Set([...(last.reasons || [last.reason]), c.reason])];
      last.words = [...(last.words || []), ...(c.words || [])];
    } else merged.push({ ...c });
  }
  // Kept segments are the complement; drop slivers too short to read.
  const segments = [];
  let t = 0;
  const end = snap(duration);
  for (const c of merged) {
    if (c.start - t >= 2 / fps) segments.push({ src_start: round(t, 4), src_end: round(c.start, 4) });
    t = c.end;
  }
  if (end - t >= 2 / fps) segments.push({ src_start: round(t, 4), src_end: round(end, 4) });
  let out = 0;
  for (const s of segments) {
    s.out_start = round(out, 4);
    out += s.src_end - s.src_start;
    s.out_end = round(out, 4);
  }
  const counts = {};
  for (const c of merged) for (const r of c.reasons || [c.reason]) counts[r] = (counts[r] || 0) + 1;
  const keptIds = new Set();
  for (const w of words) {
    const mid = (w.start + w.end) / 2;
    if (segments.some((s) => mid >= s.src_start && mid <= s.src_end)) keptIds.add(w.id);
  }
  return {
    mode: modeName,
    label: MODES[modeName].label,
    cuts: merged.map((c) => ({ start: round(c.start, 4), end: round(c.end, 4), reason: c.reason, ...(c.reasons ? { reasons: c.reasons } : {}), ...(c.words?.length ? { words: c.words } : {}), ...(c.text ? { text: c.text } : {}) })),
    segments,
    summary: {
      before_s: round(duration, 2),
      after_s: round(out, 2),
      removed_s: round(duration - out, 2),
      cut_count: merged.length,
      by_reason: counts,
      words_removed: words.filter((w) => !keptIds.has(w.id)).map((w) => w.id),
    },
  };
}
