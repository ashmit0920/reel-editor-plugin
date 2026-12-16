// AC (M4): plain-language errors. Every message the studio can show is one short sentence with
// no jargon and no file paths, carries a code, and the troubleshooting guide covers every code.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { pluginPath } from "../../scripts/lib/util.mjs";

const JARGON = /\b(render|rendering|composition|skill|ffmpeg|ffprobe|node\.?js|npm|hyperframes|transcode|proxy|pipeline|QA|lint|JSON|timeline|CRF|stderr|exit code|stack|undefined|null|ENOENT|sha-?256|checksum)\b/i;

function sources(dir = pluginPath("scripts"), out = []) {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n);
    if (statSync(f).isDirectory()) sources(f, out);
    else if (n.endsWith(".mjs")) out.push(f);
  }
  return out;
}

// Each `new UserError(<string literal>, { ... })`, multi-line calls included.
const errors = sources().flatMap((file) => {
  const src = readFileSync(file, "utf8");
  return [...src.matchAll(/new UserError\(\s*(["`])((?:\\.|(?!\1).)*)\1\s*(,\s*\{([^}]*)\})?/gs)].map((m) => ({
    file: file.slice(pluginPath().length + 1),
    message: m[2],
    code: (m[4] || "").match(/code:\s*"([a-z_]+)"/)?.[1] ?? null,
  }));
});

describe("plain-language errors", () => {
  it("finds the studio's messages", () => {
    assert.ok(errors.length >= 50, `found ${errors.length}`);
  });

  for (const e of errors) {
    it(`${e.file}: ${e.message.slice(0, 50)}`, () => {
      const text = e.message.replace(/\$\{[^}]+\}/g, "x");
      assert.match(text, /^[A-Z"`].*[.?]$/, "a full sentence");
      assert.equal((text.match(/[.?!](\s|$)/g) || []).length, 1, "one sentence");
      assert.ok(text.length <= 120, `short (${text.length})`);
      assert.doesNotMatch(text, JARGON, "no jargon");
      assert.doesNotMatch(text, /(^|\s)(\/|~\/|[A-Z]:\\)\S/, "no paths");
      assert.ok(e.code, "has a code");
    });
  }

  it("covers every code in the troubleshooting guide", () => {
    const guide = readFileSync(pluginPath("docs", "user", "troubleshooting.md"), "utf8");
    const missing = [...new Set(errors.map((e) => e.code))].filter((c) => c && !guide.includes(`\`${c}\``));
    for (const extra of ["no_node", "node_broken", "no_space"]) if (!guide.includes(`\`${extra}\``)) missing.push(extra);
    assert.deepEqual(missing, []);
  });
});
