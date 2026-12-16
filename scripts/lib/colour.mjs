// Colour helpers for tweaks and the look builder: parse the formats looks use (#RRGGBB and
// rgba()), move hues, mix, and measure contrast. Every result keeps its input's format.
import { contrastRatio, hexLum } from "./contrast.mjs";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** "#RRGGBB" | "#RGB" | "rgb(a)(r, g, b[, a])" -> { r, g, b, a, format } or null. */
export function parseColour(c) {
  if (typeof c !== "string") return null;
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1, format: "hex" };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4], format: m[4] === undefined ? "rgb" : "rgba" };
  return null;
}

export function formatColour({ r, g, b, a = 1, format = "hex" }) {
  const [R, G, B] = [r, g, b].map((v) => Math.round(clamp(v, 0, 255)));
  if (format === "hex" && a >= 1) return `#${[R, G, B].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  if (format === "rgb" && a >= 1) return `rgb(${R}, ${G}, ${B})`;
  return `rgba(${R}, ${G}, ${B}, ${Math.round(clamp(a, 0, 1) * 100) / 100})`;
}

export function toHsl({ r, g, b }) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === R) h = (G - B) / d + (G < B ? 6 : 0);
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return { h: h * 60, s, l };
}

export function fromHsl({ h, s, l }) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

/** Change a colour through HSL, keeping alpha and format. */
export function adjust(c, fn) {
  const p = parseColour(c);
  if (!p) return c;
  const next = fromHsl(fn(toHsl(p)));
  return formatColour({ ...p, ...next });
}

/** Shortest signed distance between two hues, in degrees. */
const hueDelta = (from, to) => ((to - from + 540) % 360) - 180;

/** Move a colour's hue `amount` (0-1) of the way toward `targetHue`; near-greys gain a tint. */
export function towardHue(c, targetHue, amount = 0.3, tint = 0.06) {
  return adjust(c, ({ h, s, l }) => {
    if (s < 0.08) return { h: targetHue, s: Math.min(1, s + tint), l };
    return { h: (h + hueDelta(h, targetHue) * amount + 360) % 360, s, l };
  });
}

export function mix(a, b, t) {
  const p = parseColour(a);
  const q = parseColour(b);
  if (!p || !q) return a;
  return formatColour({ ...p, r: p.r + (q.r - p.r) * t, g: p.g + (q.g - p.g) * t, b: p.b + (q.b - p.b) * t });
}

/** WCAG luminance of a colour; translucent colours are taken over `under` (0 black .. 1 white). */
export function luminance(c, under = 0) {
  const p = parseColour(c);
  if (!p) return 0;
  const hex = formatColour({ ...p, a: 1, format: "hex" });
  return hexLum(hex) * p.a + under * (1 - p.a);
}

export const contrast = (fg, bg, under = 0) => contrastRatio(luminance(fg, under), luminance(bg, under));
