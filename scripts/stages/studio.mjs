// The studio page: start it, stop it, and read what the person pressed.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { actionFile } from "../lib/studio-data.mjs";
import { initWorkspace } from "../lib/project.mjs";
import { ensureDir, pluginPath, readJson, UserError } from "../lib/util.mjs";

const stateFile = () => join(process.env.REEL_STUDIO_STATE || join(homedir(), ".reel-studio"), "studio-page.json");
const read = () => {
  try {
    return readJson(stateFile(), null);
  } catch {
    return null;
  }
};

/** Ask the running page's server something; null when it isn't there. */
async function ask(s, path, options = {}) {
  if (!s?.port) return null;
  try {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { ...options, headers: { "x-studio-key": s.key, "x-reel-studio": "1" }, signal: AbortSignal.timeout(2000) });
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

export async function studio(action = "start") {
  const now = read();
  const running = Boolean(await ask(now, "/api/help"));
  if (action === "status") return { running, ...(running ? { url: now.url } : {}) };
  if (action === "stop") {
    if (running) await ask(now, "/api/quit", { method: "POST" });
    return { running: false, stopped: running };
  }
  if (action !== "start") throw new UserError("I don't know that studio page step.", { code: "unknown_step", hint: "start, stop, status" });
  initWorkspace();
  if (running && now.version === readJson(pluginPath("package.json")).version) return { running: true, url: now.url };
  // One left over from before an update is replaced.
  if (running) await ask(now, "/api/quit", { method: "POST" });
  rmSync(stateFile(), { force: true });
  ensureDir(join(stateFile(), ".."));
  const child = spawn(process.execPath, [pluginPath("scripts", "studio-server.mjs"), stateFile()], { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const s = read();
    if (s && (await ask(s, "/api/help"))) return { running: true, url: s.url };
  }
  throw new UserError("I couldn't open the studio page, but everything still works here in the chat.", { code: "studio_page_failed" });
}

/** What the person pressed on the page, once: reading it clears it. Null when nothing is waiting. */
export function takeNextAction() {
  const file = actionFile();
  if (!existsSync(file)) return { action: null };
  let action = null;
  try {
    action = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    action = null;
  }
  rmSync(file, { force: true });
  const KINDS = ["make-reel", "make-batch", "continue", "pick-look", "pick-cut", "approve-plan", "change", "save-look", "use-effect"];
  return { action: action && KINDS.includes(action.kind) ? action : null };
}
