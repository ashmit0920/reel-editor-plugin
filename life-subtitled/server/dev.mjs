// Runs the site with AI writing on your own computer:  GEMINI_API_KEY=... node server/dev.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './writer.mjs';
const root = fileURLToPath(new URL('../web', import.meta.url)), port = Number(process.env.PORT ?? 8000);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = http.createServer(async (q, a) => {
  try {
    const url = new URL(q.url, `http://${q.headers.host}`);
    if (url.pathname === '/api/write') {
      const parts = []; let size = 0;
      for await (const d of q) { if ((size += d.length) > 7e6) { a.writeHead(413).end('{"error":"too_big"}'); return; } parts.push(d); }
      const r = await handle(new Request(url, { method: q.method, headers: q.headers, body: q.method === 'POST' ? Buffer.concat(parts) : undefined }));
      a.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
      return;
    }
    const file = join(root, normalize(decodeURIComponent(url.pathname)).replace(/\/$/, '/index.html'));
    a.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain' }).end(await readFile(file));
  } catch { a.writeHead(404).end('Not found'); }
});
server.listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${server.address().port}`));
