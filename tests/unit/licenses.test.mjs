// AC: licences on file for every font, sound and piece of music a look can put in a video.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { listLooks, loadLook } from "../../scripts/lib/look.mjs";
import { MUSIC, SFX } from "../../scripts/lib/sound.mjs";
import { loadConfig, pluginPath } from "../../scripts/lib/util.mjs";

const licences = readFileSync(pluginPath("LICENSES.md"), "utf8");
const row = (name) => new RegExp(`^\\|\\s*${name.replace(/[-]/g, "\\-")}\\s*\\|`, "m");

describe("licences", () => {
  it("lists every font every look uses, with its licence", () => {
    for (const { id } of listLooks().looks) {
      const { look } = loadLook(id);
      for (const fam of [look.type.display.family, look.type.body.family]) {
        assert.match(licences, row(fam), `${id} uses ${fam}, not in LICENSES.md`);
        const line = licences.split("\n").find((l) => row(fam).test(l));
        assert.match(line, /Open Font Licen[cs]e|OFL|Apache|MIT/, `${fam} has no open licence listed`);
        const bundled = (look.fonts || []).find((f) => f.family === fam);
        assert.ok(bundled, `${id} does not bundle ${fam}`);
        for (const file of Object.values(bundled.files)) assert.ok(line.includes(file.split("/").pop().replace(/latin(-ext)?/, "latin{,-ext}")), `${file} not listed for ${fam}`);
      }
    }
  });

  it("lists every sound and music bed in the kit", () => {
    for (const name of [...Object.keys(SFX), ...Object.keys(MUSIC)]) assert.match(licences, row(name), `${name} not in LICENSES.md`);
  });

  it("only uses sounds from the kit in looks", () => {
    for (const { id } of listLooks().looks) {
      const { look } = loadLook(id);
      for (const s of Object.values(look.sound.sfx || {})) if (s) assert.ok(SFX[s], `${id} uses unknown sound ${s}`);
      if (look.sound.music) assert.ok(MUSIC[look.sound.music], `${id} uses unknown music ${look.sound.music}`);
    }
  });

  it("lists the bundled face model with its licence", () => {
    const line = licences.split("\n").find((l) => l.includes("face_detection_yunet_2023mar.onnx"));
    assert.ok(line, "YuNet not in LICENSES.md");
    assert.match(line, /\| MIT \|/);
    assert.ok(existsSync(pluginPath("models", "yunet", "LICENSE")));
  });

  it("credits the engine under Apache-2.0 at the pinned version", () => {
    const pin = loadConfig("engine").hyperframes;
    assert.ok(existsSync(pluginPath("NOTICE")));
    assert.match(readFileSync(pluginPath("NOTICE"), "utf8"), /HyperFrames[\s\S]*Apache License, Version 2\.0/);
    assert.match(licences, new RegExp(`HyperFrames[^\\n]*${pin.replace(/\./g, "\\.")}[^\\n]*Apache-2\\.0`));
  });
});
