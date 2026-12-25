#!/usr/bin/env node
// The studio page's own small web server. It answers this computer only (127.0.0.1), only to the
// page that was opened with its one-time key, and only with the files the page shows. Started by
// `rs studio start`; closes itself when no page has asked for anything for a while.
//   node studio-server.mjs <state file>
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { actionFile, HELP_PAGES, helpText, homeState, makeAction, mediaFile, reelDetail } from "./lib/studio-data.mjs";
import { ensureDir, pluginPath, readJson } from "./lib/util.mjs";
import { dirname } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2" };
// Folders of the plugin the page may read, and nothing else.
const STATIC = { studio: "studio", effects: "effects", fonts: "fonts" };
const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; img-src 'self'; media-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
};
const IDLE_MS = Number(process.env.REEL_STUDIO_IDLE_MS) || 20 * 60 * 1000;

const same = (a, b) => {
  const h = (x) => createHash("sha256").update(String(x)).digest();
  return timingSafeEqual(h(a), h(b));
};

/** Send a file, honouring the byte ranges video players ask for. */
function sendFile(req, res, file) {
  const size = statSync(file).size;
  const head = { ...HEADERS, "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes" };
  const m = String(req.headers.range || "").match(/^bytes=(\d*)-(\d*)$/);
  let start = 0;
  let end = size - 1;
  let code = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { ...HEADERS, "Content-Range": `bytes */${size}` });
      return res.end();
    }
    code = 206;
    head["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  head["Content-Length"] = size ? end - start + 1 : 0;
  res.writeHead(code, head);
  if (req.method === "HEAD" || !size) return res.end();
  const s = createReadStream(file, { start, end });
  s.on("error", () => res.destroy());
  // The player drops a request when someone skips ahead; stop reading then.
  res.on("close", () => s.destroy());
  return s.pipe(res);
}

export function startServer({ key = randomBytes(24).toString("hex"), port = 0, onIdle } = {}) {
  let timer;
  const touch = () => {
    clearTimeout(timer);
    if (onIdle) timer = setTimeout(onIdle, IDLE_MS);
  };
  const server = createServer((req, res) => {
    const json = (code, data) => {
      res.writeHead(code, { ...HEADERS, "Content-Type": TYPES[".json"] });
      res.end(JSON.stringify(data));
    };
    try {
      const own = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
      // Another site can point its own name at this computer; only our own address is answered.
      if (!own.includes(req.headers.host)) return json(403, { ok: false });
      const url = new URL(req.url, `http://${req.headers.host}`);
      const cookieName = `rs_${server.address().port}`;
      if (url.pathname === "/" && url.searchParams.has("key")) {
        if (!same(url.searchParams.get("key"), key)) return json(403, { ok: false });
        res.writeHead(302, { ...HEADERS, Location: "/", "Set-Cookie": `${cookieName}=${key}; HttpOnly; SameSite=Strict; Path=/` });
        return res.end();
      }
      const cookie = (String(req.headers.cookie || "").match(new RegExp(`(?:^|; )${cookieName}=([0-9a-f]+)`)) || [])[1];
      if (!same(cookie || req.headers["x-studio-key"] || "", key)) {
        res.writeHead(403, { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Ask Claude to open the studio page again.");
      }
      touch();
      if (req.method === "POST") {
        // A form on another site can't send this header or this origin.
        if (req.headers["x-reel-studio"] !== "1" || (req.headers.origin && !own.includes(req.headers.origin.replace(/^http:\/\//, "")))) return json(403, { ok: false });
        if (url.pathname === "/api/quit") {
          json(200, { ok: true });
          return onIdle?.();
        }
        if (url.pathname !== "/api/action") return json(404, { ok: false });
        let body = "";
        req.on("data", (d) => {
          body += d;
          if (body.length > 4096) req.destroy();
        });
        req.on("end", () => {
          let action = null;
          try {
            action = makeAction(JSON.parse(body));
          } catch {
            action = null;
          }
          if (!action) return json(400, { ok: false, error: "That button isn't available for this reel any more." });
          // In one step, so Claude never reads half a note.
          const tmp = `${actionFile()}.part`;
          ensureDir(dirname(tmp));
          writeFileSync(tmp, JSON.stringify(action, null, 2));
          renameSync(tmp, actionFile());
          return json(200, { ok: true, say: action.say });
        });
        return undefined;
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, { ok: false });
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (!parts.length) return sendFile(req, res, pluginPath("studio", "index.html"));
      if (parts[0] === "api") {
        if (parts[1] === "home") return json(200, homeState());
        if (parts[1] === "reel") {
          const d = reelDetail(parts[2]);
          return d ? json(200, d) : json(404, { ok: false });
        }
        if (parts[1] === "help") {
          const text = parts[2] ? helpText(parts[2]) : null;
          return parts[2] ? (text ? json(200, { title: HELP_PAGES[parts[2]], text }) : json(404, { ok: false })) : json(200, HELP_PAGES);
        }
        return json(404, { ok: false });
      }
      if (parts[0] === "media") {
        const f = parts.length === 3 ? mediaFile(parts[1], parts[2]) : null;
        return f ? sendFile(req, res, f) : json(404, { ok: false });
      }
      if (Object.hasOwn(STATIC, parts[0])) {
        const base = pluginPath(STATIC[parts[0]]);
        const f = normalize(join(base, ...parts.slice(1)));
        if (f.startsWith(base + sep) && !f.includes("\0") && TYPES[extname(f)] && existsSync(f) && statSync(f).isFile()) return sendFile(req, res, f);
      }
      return json(404, { ok: false });
    } catch {
      return res.headersSent ? res.destroy() : json(400, { ok: false });
    }
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      touch();
      resolve({ server, key, port: server.address().port, url: `http://127.0.0.1:${server.address().port}/?key=${key}`, close: () => (clearTimeout(timer), server.closeAllConnections(), server.close()) });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stateFile = process.argv[2];
  let live;
  const quit = () => {
    if (readJson(stateFile, {}).key === live?.key) rmSync(stateFile, { force: true });
    // Let the last answer leave first.
    setTimeout(() => process.exit(0), 100);
  };
  live = await startServer({ onIdle: quit });
  ensureDir(dirname(stateFile));
  // The key opens the page, so only this person's account can read it.
  writeFileSync(stateFile, JSON.stringify({ port: live.port, key: live.key, url: live.url, version: JSON.parse(readFileSync(pluginPath("package.json"), "utf8")).version }), { mode: 0o600 });
}
