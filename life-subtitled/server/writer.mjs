// Turns photos into a film scene with Gemini. Used by the Netlify function and by dev-server.mjs.
// The key stays here on the server: set GEMINI_API_KEY where the site is hosted.
import { readFileSync } from 'node:fs';

// Google's OpenAI-style address. Its newer "Interactions" address keeps a copy of every request unless told not to.
const URL_ = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const LIMITS = { min: 4, max: 12, photoBytes: 300_000, note: 300, row: 73 };
export const MOODS = ['Wistful', 'Funny', 'Romantic', 'Coming-of-age'];
let instructions;
function readInstructions() {
  // next to this file normally; under the working folder once a host has bundled the code
  for (const p of [new URL('./instructions.md', import.meta.url), 'server/instructions.md', 'life-subtitled/server/instructions.md'])
    try { return instructions ??= readFileSync(p, 'utf8'); } catch {}
  throw new WriterError('server_error', 500, 'instructions.md not found');
}

const text = description => ({ type: 'string', description });
const rows = { type: 'array', minItems: 1, maxItems: 2, items: text('One row of subtitle, at most 38 characters') };
const schema = n => ({
  type: 'object',
  properties: {
    photos: { type: 'array', minItems: n, maxItems: n, items: text('What you see, including the odd detail') },
    unsaid: text('The unsaid thing, in one sentence'),
    thread: text('The thread and how its meaning changes'),
    voices: text('Who is talking to whom'),
    title: text('Film title, one to five words'),
    shots: {
      type: 'array', minItems: n, maxItems: n,
      items: {
        type: 'object',
        properties: {
          lines: rows,
          alternatives: { type: 'array', minItems: 2, maxItems: 2, items: rows },
          focus: { type: 'object', properties: { x: { type: 'integer' }, y: { type: 'integer' } }, required: ['x', 'y'] },
        },
        required: ['lines', 'alternatives', 'focus'],
      },
    },
  },
  required: ['photos', 'unsaid', 'thread', 'voices', 'title', 'shots'],
});

export class WriterError extends Error { constructor(code, status, detail = '') { super(code + (detail && ': ' + detail)); this.code = code; this.status = status; } }

/** Check what the browser sent. Returns clean input or throws. */
export function checkInput(b) {
  if (!b || !Array.isArray(b.photos)) throw new WriterError('bad_request', 400);
  if (b.photos.length < LIMITS.min || b.photos.length > LIMITS.max) throw new WriterError('photo_count', 400);
  for (const p of b.photos)
    if (typeof p !== 'string' || p.length > LIMITS.photoBytes * 4 / 3 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(p)) throw new WriterError('bad_photo', 400);
  if (!MOODS.includes(b.mood)) throw new WriterError('bad_request', 400);
  return { photos: b.photos, mood: b.mood, note: String(b.note ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.note) };
}

/** Tidy one subtitle: dashes, stray quotes, empty rows. */
function tidy(rows) {
  let r = (Array.isArray(rows) ? rows : [rows]).flatMap(s => String(s ?? '').split('\n')).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2);
  const spoken = r.length === 2 && r.every(s => /^[-–—]\s*/.test(s));
  r = r.map(s => s.replace(/^[-–—]\s*/, '').replace(/\s*—\s*/g, ', ').replace(/'/g, '’'));
  return (spoken ? r.map(s => '– ' + s) : r).join('\n');
}

export function checkStory(raw, n) {
  let s;
  try { s = JSON.parse(raw); } catch { throw new WriterError('bad_answer', 502, 'not JSON'); }
  if (!Array.isArray(s.shots) || s.shots.length !== n) throw new WriterError('bad_answer', 502, `${s.shots?.length} shots for ${n} photos`);
  const clamp = v => Math.min(1, Math.max(0, (Number.isFinite(v) ? v : 500) / 1000));
  const shots = s.shots.map(x => {
    const all = [x.lines, ...(x.alternatives ?? [])].map(tidy).filter(Boolean);
    if (!all.length || all.some(l => l.split('\n').some(r => r.length > LIMITS.row))) throw new WriterError('bad_answer', 502, 'line missing or far too long');
    return { lines: [...new Set(all)], focus: { x: clamp(x.focus?.x), y: clamp(x.focus?.y) } };
  });
  return { title: String(s.title ?? '').replace(/^["“]+|["”.]+$/g, '').trim().slice(0, 48) || 'Untitled', shots, notes: { photos: s.photos, unsaid: s.unsaid, thread: s.thread, voices: s.voices } };
}

async function ask({ photos, mood, note }, { key, model, effort, signal }) {
  const content = [{ type: 'text', text: `Mood: ${mood}\nNumber of photos: ${photos.length}\nNote from the person who took them: ${note ? JSON.stringify(note) : 'none given'}\n\nThe photos, in order:` }];
  photos.forEach((p, i) => content.push({ type: 'text', text: `Photo ${i + 1}` }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + p } }));
  content.push({ type: 'text', text: `Now write the film. Return exactly ${photos.length} shots.` });
  const r = await fetch(URL_, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, reasoning_effort: effort, max_tokens: 24000,
      messages: [{ role: 'system', content: readInstructions() }, { role: 'user', content }],
      response_format: { type: 'json_schema', json_schema: { name: 'film', strict: true, schema: schema(photos.length) } },
    }),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 600);
    if (r.status === 400 && /safety|prohibited|blocklist|jailbreak/i.test(t)) throw new WriterError('blocked', 422);
    throw new WriterError(r.status === 429 ? 'busy' : 'gemini_error', r.status === 429 ? 503 : 502, `${r.status} ${t}`);
  }
  const d = await r.json(), c = d.choices?.[0];
  if (!c?.message?.content) throw new WriterError(/filter|safety/i.test(c?.finish_reason ?? '') ? 'blocked' : 'bad_answer', /filter|safety/i.test(c?.finish_reason ?? '') ? 422 : 502, c?.finish_reason);
  return { raw: c.message.content, usage: d.usage };
}

/** Write the film. One retry if the answer is broken or the service hiccups and there's time left. */
export async function writeFilm(input, { key = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL || 'gemini-4-neon', effort = process.env.GEMINI_EFFORT || 'low', budgetMs = 55_000 } = {}) {
  if (!key) throw new WriterError('no_key', 500);
  const clean = checkInput(input), start = Date.now(), signal = AbortSignal.timeout(budgetMs);
  for (let attempt = 1; ; attempt++) {
    try {
      const { raw, usage } = await ask(clean, { key, model, effort, signal });
      return { ...checkStory(raw, clean.photos.length), usage };
    } catch (e) {
      if (signal.aborted) throw new WriterError('too_slow', 504);
      const spent = Date.now() - start;
      if (attempt > 1 || e.code === 'blocked' || spent > budgetMs / 2.2) throw e instanceof WriterError ? e : new WriterError('gemini_error', 502, e.message);
      await new Promise(r => setTimeout(r, 800));
    }
  }
}

/** Web request in, web response out. Photos are only held in memory while this runs, and never logged. */
export async function handle(req) {
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  try {
    if (req.method === 'GET') return reply(200, { ready: !!process.env.GEMINI_API_KEY });   // the site asks this before offering uploads
    if (req.method !== 'POST') return reply(405, { error: 'bad_request' });
    let from; try { from = new URL(req.headers.get('origin')).host; } catch {}
    if (!from || ![new URL(req.url).host, req.headers.get('host')].includes(from)) return reply(403, { error: 'bad_request' });   // only this site's own pages
    if (Number(req.headers.get('content-length') ?? 0) > 5_800_000) return reply(413, { error: 'too_big' });
    const { title, shots } = await writeFilm(await req.json().catch(() => null));
    return reply(200, { title, shots });
  } catch (e) {
    if (e.status !== 400) console.error('write failed:', e.message?.slice(0, 700));
    return reply(e.status ?? 500, { error: e.code ?? 'server_error' });
  }
}
