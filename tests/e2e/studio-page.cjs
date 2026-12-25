// Drives the studio page in a real browser against a workspace that has at least one finished
// reel: opens each page, presses a button, checks the note and the copied sentence, the video
// plays, nothing overflows on a phone, and no errors appear. Also opens the effects board as a file.
//   REEL_STUDIO_HOME=<workspace> node tests/e2e/studio-page.cjs [folder for screenshots]
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
(async () => {
  const root = path.join(__dirname, "..", "..");
  const { startServer } = await import(path.join(root, "scripts/studio-server.mjs"));
  const { takeNextAction } = await import(path.join(root, "scripts/stages/studio.mjs"));
  const live = await startServer();
  const base = `http://127.0.0.1:${live.port}/`;
  const shots = process.argv[2];
  const shot = (p, name) => shots && p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: name !== "effects" });
  const errors = [];
  let failed = 0;
  const check = (name, ok, d = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"}  ${name}${d ? `  (${d})` : ""}`); };
  const browser = await chromium.launch();
  const watch = (p) => { p.setDefaultTimeout(8000); p.on("console", (m) => m.type() === "error" && errors.push(m.text())); p.on("pageerror", (e) => errors.push(String(e))); return p; };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const p = watch(await ctx.newPage());
  await p.goto(`${base}?key=${live.key}`);
  await p.waitForSelector("h1");
  check("the key is gone from the address", !p.url().includes("key="));
  await shot(p, "home");
  await p.locator('a:text-is("Open")').first().click();
  await p.waitForSelector("video");
  check("the finished video plays", await p.evaluate(() => new Promise((r) => { const v = document.querySelector("video"); if (v.readyState) r(true); v.onloadedmetadata = () => r(true); v.onerror = () => r(false); v.load(); setTimeout(() => r(v.readyState > 0), 6000); })));
  await shot(p, "reel");
  await p.click("text=Bigger captions");
  await p.waitForTimeout(400);
  const { action } = takeNextAction();
  check("a button leaves a note", action?.kind === "change", JSON.stringify(action?.change));
  check("and copies the sentence", (await p.evaluate(() => navigator.clipboard.readText())).length > 10);
  await p.goto(`${base}#/effects`);
  await p.waitForSelector("article");
  check("60 effects", (await p.locator("article").count()) === 60);
  await shot(p, "effects");
  const m = watch(await (await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" })).newPage());
  await m.goto(`${base}?key=${live.key}`);
  for (const h of ["#/", "#/effects", "#/help/features", "#/help/troubleshooting"]) {
    await m.goto(`${base}${h}`);
    await m.waitForTimeout(500);
    const over = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`fits a phone: ${h}`, over <= 0, `${over} px over`);
  }
  await m.goto(base);
  await m.waitForTimeout(500);
  await shot(m, "phone-dark");
  const f = watch(await browser.newPage());
  await f.goto(`file://${path.join(root, "effects", "board.html")}`);
  check("the board opens as a file", (await f.locator("article").count()) === 60);
  check("no errors", !errors.length, errors.join(" | "));
  await browser.close();
  live.close();
  process.exit(failed ? 1 : 0);
})();
