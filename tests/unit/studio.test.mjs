// AC (M5): the studio page runs on this computer only, shows reels, plan, looks, video and
// effects, and its buttons write a next-action.json that Claude reads.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { stepsOf } from "../../scripts/lib/studio-data.mjs";
import { pluginPath } from "../../scripts/lib/util.mjs";
import { takeNextAction } from "../../scripts/stages/studio.mjs";
import { startServer } from "../../scripts/studio-server.mjs";
import { tempDir } from "./helpers.mjs";

describe("studio page", () => {
  const old = process.env.REEL_STUDIO_HOME;
  let live;
  let home;
  const id = "2026-12-01-my-talk";
  // Raw requests: paths and headers go out exactly as written.
  const ask = (path, { method = "GET", headers = {}, body, key = true } = {}) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: live.port, path, method, headers: { ...(key ? { cookie: `rs_${live.port}=${live.key}` } : {}), ...headers } }, (res) => {
      const parts = [];
      res.on("data", (d) => parts.push(d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(parts).toString() }));
    });
    req.on("error", reject);
    req.end(body);
  });
  const act = (body, headers = { "x-reel-studio": "1" }) => ask("/api/action", { method: "POST", headers, body: JSON.stringify(body) });

  before(async () => {
    home = process.env.REEL_STUDIO_HOME = tempDir().dir;
    const dir = join(home, "Projects", id);
    for (const d of ["exports", "previews", "preview"]) mkdirSync(join(dir, d), { recursive: true });
    mkdirSync(join(home, "Inbox"));
    writeFileSync(join(home, "Inbox", "new one.mp4"), "x");
    writeFileSync(join(home, "secret.txt"), "private");
    writeFileSync(join(dir, "project.json"), JSON.stringify({ slug: "my-talk", created: "2026-12-01", look: "linen", cut_mode: "natural", original: { path: "/nowhere/a.mp4" }, render: { path: join(home, "secret.txt"), duration: 12 }, stages: { ingest: { done: true }, normalise: { done: true } } }));
    writeFileSync(join(dir, "exports", "my-talk.mp4"), "0123456789");
    writeFileSync(join(dir, "previews", "linen.jpg"), "jpg");
    writeFileSync(join(dir, "plan.json"), JSON.stringify({ hook: { show: true, text: "<b>hi</b>" }, effects: [{ id: "progress-line" }] }));
    live = await startServer();
  });
  after(() => {
    live.close();
    if (old === undefined) delete process.env.REEL_STUDIO_HOME;
    else process.env.REEL_STUDIO_HOME = old;
  });

  it("listens on this computer only", () => assert.equal(live.server.address().address, "127.0.0.1"));

  it("answers only the page opened with its key", async () => {
    for (const p of ["/", "/api/home", `/media/${id}/video`, "/studio/app.js"]) assert.equal((await ask(p, { key: false })).status, 403, p);
    assert.equal((await ask("/?key=wrong", { key: false })).status, 403);
    const r = await ask(`/?key=${live.key}`, { key: false });
    assert.equal(r.status, 302);
    assert.match(r.headers["set-cookie"][0], /HttpOnly; SameSite=Strict/);
    assert.equal(r.headers.location, "/", "the key doesn't stay in the address bar");
  });

  it("refuses other sites' names and other sites' buttons", async () => {
    assert.equal((await ask("/api/home", { headers: { host: "evil.example" } })).status, 403);
    assert.equal((await act({ kind: "make-batch" }, {})).status, 403);
    assert.equal((await act({ kind: "make-batch" }, { "x-reel-studio": "1", origin: "https://evil.example" })).status, 403);
    assert.ok(!existsSync(join(home, "next-action.json")));
  });

  it("serves only the files the page shows", async () => {
    for (const p of ["/studio/../package.json", "/effects/..%2f..%2fpackage.json", "/fonts/%2e%2e/package.json", "/scripts/rs.mjs", `/media/..%2f..%2fsecret.txt/video`, `/media/${id}/..%2fproject.json`, `/media/${id}/look-..%2f..%2fproject`, "/api/reel/..", "/%zz"]) {
      const r = await ask(p);
      assert.ok(r.status >= 400, `${p} gave ${r.status}`);
      assert.doesNotMatch(r.text, /private|"scripts"/);
    }
    assert.equal((await ask(`/media/${id}/video`)).text, "0123456789", "the video in the reel's own folder, not the path in its file");
    const part = await ask(`/media/${id}/video`, { headers: { range: "bytes=2-4" } });
    assert.deepEqual([part.status, part.text, part.headers["content-range"]], [206, "234", "bytes 2-4/10"]);
    assert.equal((await ask(`/media/${id}/video`, { headers: { range: "bytes=50-" } })).status, 416);
    for (const p of ["/", "/studio/app.js", "/effects/manifest.json", "/fonts/inter/inter-latin-500-normal.woff2", "/api/help/faq"]) assert.equal((await ask(p)).status, 200, p);
  });

  it("shows the gallery, the plan and the looks", async () => {
    const s = JSON.parse((await ask("/api/home")).text);
    assert.deepEqual(s.inbox, ["new one.mp4"]);
    assert.equal(s.reels[0].title, "My talk");
    const r = JSON.parse((await ask(`/api/reel/${id}`)).text);
    assert.equal(r.plan.hook, "<b>hi</b>");
    assert.equal(r.plan.effects[0].name, "Progress line");
    assert.deepEqual(r.looks.map((l) => l.id), ["linen"]);
    assert.equal(r.steps.find((x) => x.state === "now").name, "Listening to what you said");
    assert.doesNotMatch(readFileSync(pluginPath("studio", "app.js"), "utf8"), /innerHTML|insertAdjacentHTML/, "text from files is never markup");
  });

  it("leaves a note Claude reads once", async () => {
    const r = await act({ kind: "pick-look", reel: id, look: "mono" });
    assert.equal(r.status, 200);
    assert.match(JSON.parse(r.text).say, /Mono look/);
    const { action } = takeNextAction();
    assert.deepEqual([action.kind, action.look, action.project], ["pick-look", "mono", join(home, "Projects", id)]);
    assert.equal(takeNextAction().action, null);
  });

  it("takes only the buttons it has", async () => {
    for (const bad of [{ kind: "run", cmd: "x" }, { kind: "pick-look", reel: "../x", look: "mono" }, { kind: "pick-look", reel: id, look: "nope" }, { kind: "change", reel: id, change: "constructor" }, { kind: "make-reel", clip: "../secret.txt" }, { kind: "use-effect", effect: "../x" }, null, []]) assert.equal((await act(bad)).status, 400, JSON.stringify(bad));
    assert.equal(takeNextAction().action, null);
    writeFileSync(join(home, "next-action.json"), JSON.stringify({ kind: "delete-everything" }));
    assert.equal(takeNextAction().action, null, "a note it didn't write is ignored");
  });

  it("shows one current step", () => {
    const s = stepsOf({ ingest: { done: true }, normalise: { done: true }, plan: { done: true } }).map((x) => x.state);
    assert.deepEqual(s.slice(0, 3), ["done", "now", "later"]);
    assert.ok(stepsOf(Object.fromEntries(["ingest", "normalise", "transcribe", "cuts", "look", "cut", "plan", "compose", "qa", "render", "deliver"].map((k) => [k, { done: true }]))).every((x) => x.state === "done"));
  });
});
