// Caption groups: which words show together, when, and which word is emphasised.
import { round } from "./util.mjs";

const SENTENCE_END = /[.!?…]["')\]]*$/;
const CLAUSE_END = /[,;:—–]["')\]]*$/;

export function displayText(text, look) {
  let t = String(text);
  if (look.captions.strip_punctuation) t = t.replace(/[.,;:!?…"“”()[\]]+/g, (m) => (/[?!]/.test(m) && !look.captions.strip_questions ? m.replace(/[^?!]/g, "") : ""));
  t = t.replace(/^[-–—]+|[-–—]+$/g, "");
  // Lowercase looks keep acronyms as said (NASA, AI, TVs); everything else, "i" included, goes down.
  if (look.type.case === "lower") t = /^[A-Z][A-Z0-9&]{1,5}s?$/.test(t) && t !== "I" ? t : t.toLowerCase();
  else if (look.type.case === "upper") t = t.toUpperCase();
  return t.trim();
}

/**
 * Split words into caption groups. Breaks at a sentence end, at a pause of 150 ms or more,
 * at a clause end once the group has its minimum, or at the word / character limit.
 */
export function groupWords(words, { min = 2, max = 4, maxChars = 26, pauseBreak = 0.15 } = {}) {
  const groups = [];
  let cur = [];
  const chars = (ws) => ws.reduce((a, w) => a + w.display.length, 0) + Math.max(0, ws.length - 1);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    if (cur.length && chars([...cur, w]) > maxChars) {
      groups.push(cur);
      cur = [];
    }
    cur.push(w);
    const gap = next ? next.start - w.end : Infinity;
    const brk =
      !next ||
      cur.length >= max ||
      SENTENCE_END.test(w.text) ||
      (CLAUSE_END.test(w.text) && cur.length >= min) ||
      (gap >= pauseBreak && cur.length >= min) ||
      gap >= 0.6;
    if (brk) {
      groups.push(cur);
      cur = [];
    }
  }
  if (cur.length) groups.push(cur);

  // Fold a lone word into its neighbour when they belong together and fit.
  for (let i = 0; i < groups.length; i++) {
    if (groups[i].length !== 1 || groups.length === 1) continue;
    const g = groups[i];
    const prev = groups[i - 1];
    const nxt = groups[i + 1];
    const prevGap = prev ? g[0].start - prev.at(-1).end : Infinity;
    const nextGap = nxt ? nxt[0].start - g[0].end : Infinity;
    if (prev && prev.length < max && prevGap < 0.35 && !SENTENCE_END.test(prev.at(-1).text) && chars([...prev, ...g]) <= maxChars + 4) {
      prev.push(...g);
      groups.splice(i--, 1);
    } else if (nxt && nxt.length < max && nextGap < 0.35 && !SENTENCE_END.test(g[0].text) && chars([...g, ...nxt]) <= maxChars + 4) {
      nxt.unshift(...g);
      groups.splice(i--, 1);
    }
  }
  return groups;
}

/** Group timings: one group on screen at a time, never starting at exactly 0. */
export function timeGroups(groups, { leadIn = 0.06, hold = 0.25, minShow = 0.45, duration } = {}) {
  const out = groups.map((ws) => ({ words: ws, start: Math.max(0.1, ws[0].start - leadIn), end: ws.at(-1).end + hold }));
  for (let i = 0; i < out.length; i++) {
    const g = out[i];
    const next = out[i + 1];
    if (i > 0) g.start = Math.max(g.start, out[i - 1].end);
    if (g.end - g.start < minShow) g.end = g.start + minShow;
    if (next) g.end = Math.min(g.end, Math.max(next.words[0].start - leadIn, g.start + 0.2));
    if (duration) g.end = Math.min(g.end, duration - 0.02);
    g.start = round(g.start, 3);
    g.end = round(g.end, 3);
  }
  return out.filter((g) => g.end - g.start > 0.05);
}

/**
 * Which words to emphasise. `plan` = only the plan's highlights. `plan-then-sparse` = the plan's,
 * or if it has none, the strongest word every ~2.5 s. `every-group` = one per group.
 */
export function pickEmphasis(groups, rule, planIds, isContent) {
  const chosen = new Set();
  const planned = new Set(planIds || []);
  if (planned.size || rule === "plan") {
    for (const g of groups) for (const w of g.words) if (planned.has(w.id)) chosen.add(w.id);
    if (rule !== "every-group") return chosen;
  }
  let lastAt = -Infinity;
  for (const g of groups) {
    if (g.words.some((w) => chosen.has(w.id))) {
      lastAt = g.start;
      continue;
    }
    const cands = g.words.filter((w) => isContent(w));
    if (!cands.length) continue;
    const best = cands.reduce((a, b) => (b.display.length > a.display.length ? b : a));
    if (rule === "every-group" || (g.start - lastAt >= 2.5 && best.display.length >= 6)) {
      chosen.add(best.id);
      lastAt = g.start;
    }
  }
  return chosen;
}
