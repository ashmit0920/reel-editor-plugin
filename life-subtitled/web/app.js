{
const C = window.CONFIG, S = window.STORIES;
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const W = 1080, H = 1350, MIN = 4, MAX = 12;
const SECONDS = [3, 2.8, 3.2, 3.4, 3.4, 3, 3.8, 4.2, 2.6];
const MOODS = { wistful: 'Wistful', funny: 'Funny' };                          // the sample movie
const MY_MOODS = ['Wistful', 'Funny', 'Romantic', 'Coming-of-age'];            // your own, same names as server/writer.mjs
const LOOKS = {
  arthouse: { label: 'Arthouse', color: '#fada5e', font: '500 53px "Inter Display"', lead: 70, sat: .80, cool: [-.012, .010, .018], warm: [.030, .008, -.045], contrast: .10, lift: .045, gain: .90, grain: 6.1 },
  clean:    { label: 'Clean',    color: '#ffffff', font: '500 53px "Inter Display"', lead: 70, sat: .94, cool: [0, .002, .008],       warm: [.012, .004, -.012], contrast: .08, lift: .015, gain: .97, grain: 2.6 },
  notebook: { label: 'Notebook', color: '#ffffff', font: '700 80px Caveat',          lead: 82, sat: .55, cool: [.020, .010, -.004],   warm: [.024, .010, -.030], contrast: .02, lift: .085, gain: .85, grain: 5, tilt: -1.5 },
};

/* ---- what the visitor has made so far; kept for this tab so a reload doesn't lose edits ---- */
let st = { mood: 'wistful', look: 'arthouse', pos: {}, edits: {}, price: '', use: '', from: '', src: 'demo', title: null };
try { st = { ...st, ...JSON.parse(sessionStorage.getItem('movie') || '{}') }; } catch {}
if (!S[st.mood]) st.mood = 'wistful';
if (!LOOKS[st.look]) st.look = 'arthouse';
const keep = () => { try { sessionStorage.setItem('movie', JSON.stringify(st)); } catch {} };

/* Your own photos and the movie made from them. Kept in this browser for a day so a reload doesn't lose them. */
let mine = { photos: [], note: '', mood: 'Wistful', story: null };      // story: { id, title, shots: [{ lines, focus }], photos }
const own = () => st.src === 'mine';
const db = act => new Promise((ok, no) => {
  const r = indexedDB.open('movie', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('s');
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const q = act(r.result.transaction('s', 'readwrite').objectStore('s')); q.onsuccess = () => { ok(q.result); r.result.close(); }; q.onerror = () => no(q.error); };
});
const keepMine = () => db(s => s.put({ ...mine, at: Date.now() }, 'mine')).catch(() => {});
async function loadMine() {
  try {
    const v = await db(s => s.get('mine'));
    if (v && Date.now() - v.at < 864e5) mine = v; else if (v) await db(s => s.delete('mine'));
  } catch {}
  if (!mine.story && own()) { st.src = 'demo'; keep(); }
}

/* the movie on screen: the sample one or yours */
const count = () => own() ? mine.story.shots.length : 8;
const key = i => (own() ? 'mine' : st.mood) + i;
const options = i => own() ? mine.story.shots[i].lines : S[st.mood].lines[i];
const line = i => st.edits[key(i)] ?? options(i)[st.pos[key(i)] || 0];
const title = () => own() ? st.title ?? mine.story.title : S[st.mood].title;
const seconds = () => own() ? [...mine.story.shots.map((_, i, a) => i === a.length - 1 ? 4.2 : Math.min(4.2, Math.max(2.8, 1.9 + line(i).length * .032))), 2.6] : SECONDS;

/* ---- measuring: a random id per visit, screen names and taps. No line text, no photos. ---- */
const visit = st.visit ??= Math.random().toString(36).slice(2, 12);
keep();
const events = window.demoEvents = [];
const once = new Set();
const post = body => fetch(C.endpoint, { method: 'POST', body: JSON.stringify(body), keepalive: true });
function track(name, value = '', single = false) {
  if (single && once.has(name)) return;
  once.add(name);
  events.push([name, value]);
  if (C.endpoint) post({ type: 'event', visit, name, value: String(value) }).catch(() => {});
}

/* ---- the look: colour, fade, vignette and grain, the same numbers as render.py ---- */
const noise = (() => {
  const n = 512, raw = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.28318 * Math.random());
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
    out[y * n + x] = (raw[y * n + x] + .45 * (raw[((y - 1) & 511) * n + x] + raw[y * n + ((x - 1) & 511)])) / 1.185;
  return out;
})();
function grade(ctx, look) {
  const im = ctx.getImageData(0, 0, W, H), d = im.data, L = LOOKS[look];
  const curve = new Float32Array(1025);
  for (let i = 0; i < 1025; i++) { const v = i / 1024; curve[i] = (L.lift + (v + L.contrast * (v * v * (3 - 2 * v) - v)) * L.gain) * 255; }
  const vig = new Float32Array(513);
  for (let i = 0; i < 513; i++) vig[i] = 1 - .16 * (i / 512) ** 1.3;
  const at = v => curve[v <= 0 ? 0 : v >= 1 ? 1024 : (v * 1024 + .5) | 0];
  const ox = Math.random() * 512 | 0, oy = Math.random() * 512 | 0;
  for (let y = 0, p = 0; y < H; y++) {
    const yy = y / (H - 1) * 2 - 1, y2 = yy * yy, under = 1 - .32 * Math.min(1, Math.max(0, (yy - .35) / .5)), row = ((y + oy) & 511) * 512;
    for (let x = 0; x < W; x++, p += 4) {
      const xx = x / (W - 1) * 2 - 1, r = d[p] / 255, g = d[p + 1] / 255, b = d[p + 2] / 255;
      const l = .299 * r + .587 * g + .114 * b, lo = (1 - l) * (1 - l), hi = l * l;
      const k = vig[((xx * xx + y2) * 256) | 0] * under, n = noise[row + ((x + ox) & 511)] * L.grain;
      d[p]     = at(l + (r - l) * L.sat + lo * L.cool[0] + hi * L.warm[0]) * k + n;
      d[p + 1] = at(l + (g - l) * L.sat + lo * L.cool[1] + hi * L.warm[1]) * k + n;
      d[p + 2] = at(l + (b - l) * L.sat + lo * L.cool[2] + hi * L.warm[2]) * k + n;
    }
  }
  ctx.putImageData(im, 0, 0);
}
const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + src)); i.src = src; });
const canvas = () => { const c = el('canvas', { width: W, height: H }); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const toJpeg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('This browser could not make the image')), 'image/jpeg', q));

const graded = {};                       // 'look:src0' -> promise of an object URL. One look of one movie is kept at a time.
let queue = Promise.resolve();
function frameUrl(look, i) {
  const story = own() ? mine.story : null;
  return graded[`${look}:${st.src}${i}`] ??= queue = queue.catch(() => {}).then(async () => {
    const src = story ? URL.createObjectURL(story.photos[i]) : `photos/${i + 1}.jpg`;
    const img = await load(src), [c, x] = canvas();
    if (story) { cover(x, img, story.shots[i].focus); URL.revokeObjectURL(src); } else x.drawImage(img, 0, 0, W, H);
    grade(x, look);
    const url = URL.createObjectURL(await toJpeg(c, .93));
    c.width = c.height = 0;              // iPhones cap total canvas memory
    await wait(0);
    return url;
  });
}
/* fill the tall frame, keeping the important part in view and a little above the middle */
function cover(x, img, f) {
  const s = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = W / s, h = H / s;
  const at = (c, size, full) => Math.min(full - size, Math.max(0, c));
  x.drawImage(img, at(f.x * img.naturalWidth - w / 2, w, img.naturalWidth), at(f.y * img.naturalHeight - h * .42, h, img.naturalHeight), w, h, 0, 0, W, H);
}
const dropOther = look => { for (const k in graded) if (!k.startsWith(`${look}:${st.src}`)) { graded[k].then(u => URL.revokeObjectURL(u), () => {}); delete graded[k]; } };

/* ---- saved images: draw the same subtitle the preview shows ---- */
function wrap(x, text, max) {
  const out = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (let word of para.split(' ')) {
      const t = cur ? cur + ' ' + word : word;
      if (cur && x.measureText(t).width > max) { out.push(cur); cur = word; } else cur = t;
      while (x.measureText(cur).width > max) { let n = cur.length - 1; while (n > 1 && x.measureText(cur.slice(0, n)).width > max) n--; out.push(cur.slice(0, n)); cur = cur.slice(n); }
    }
    out.push(cur);
  }
  while (out.length && !out.at(-1).trim()) out.pop();
  return out;
}
async function finished(i) {
  const L = LOOKS[st.look], [c, x] = canvas();
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  if (i === count()) {
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    x.fillStyle = L.color; x.font = '500 92px "Inter Display"'; x.fillText('fin.', W / 2, H / 2 - 4);
    x.fillStyle = '#e8e4da'; x.font = '400 38px "Inter Display"'; x.fillText(title(), W / 2, H / 2 + 70);
    x.globalAlpha = .7; x.font = '400 28px "Inter Display"'; x.fillText(C.name, W / 2, H / 2 + 138);
  } else {
    x.drawImage(await load(await frameUrl(st.look, i)), 0, 0, W, H);
    x.font = L.font;
    const rows = wrap(x, line(i), 980), size = parseInt(L.font.split(' ')[1]), bottom = 1250;
    const draw = () => rows.forEach((s, k) => x.fillText(s, W / 2, bottom - L.lead * (rows.length - k) + L.lead / 2 + size * .305));
    if (L.tilt) { const cy = bottom - L.lead * rows.length / 2; x.translate(W / 2, cy); x.rotate(L.tilt * Math.PI / 180); x.translate(-W / 2, -cy); }
    x.fillStyle = L.color; x.shadowColor = 'rgba(0,0,0,.85)'; x.shadowBlur = 11; draw();
    x.shadowColor = '#000'; x.shadowBlur = 4; x.shadowOffsetY = 2; draw();
  }
  const b = await toJpeg(c, .94);
  c.width = c.height = 0;
  return new File([b], `movie-${i + 1}.jpg`, { type: 'image/jpeg' });
}

/* ---- screens. Each has a plain #name, so the phone's Back button works. ---- */
const screens = [...document.querySelectorAll('.screen')].map(s => s.id);
const enter = {}, leave = {};
let now = 'home';
const go = id => { location.hash === '#' + id ? show() : location.hash = id; };
const swap = id => { history.replaceState(null, '', '#' + id); show(); };   // no history entry for passing screens
function show() {
  const id = screens.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  if (id === now && !$(id).hidden && id !== 'home') return;
  leave[now]?.();
  now = id;
  for (const s of screens) $(s).hidden = s !== id;
  document.body.dataset.screen = id;
  document.querySelector('meta[name=theme-color]').content = $(id).classList.contains('light') ? '#ffffff' : $(id).classList.contains('sea') ? '#0b4a50' : '#000000';
  scrollTo(0, 0);
  track('screen', id);
  enter[id]?.();
}
addEventListener('hashchange', show);

for (const e of document.querySelectorAll('[data-name]')) e.textContent = C.name;

/* camera roll */
$('roll').append(...Array.from({ length: 8 }, (_, i) => el('img', { src: `photos/${i + 1}.jpg`, alt: ['The beach from above', 'A friend laughing', 'Two towels from above', 'Two friends on a lifeguard chair', 'A friend facing the sea', 'Two people in the sea at sunset', 'A friend on her phone by the sea', 'An empty lifeguard stand in fog'][i], loading: 'lazy' })));

/* your own photos */
let ready = false, job = null, chosen = -1, thumbs = [], opening = false;
async function checkWriter() {
  if (!C.writer) return;
  try { const r = await fetch(C.writer); ready = r.ok && (await r.json()).ready === true; } catch {}
  if (!ready) return;
  $('own').className = 'btn black'; $('own').href = '#mine';
  const demo = document.querySelector('.dock [href="#tone"]'); demo.className = 'btn outline'; demo.before($('own'));
  $('picknote').textContent = 'These are sample photos with lines written in advance. Use your own and AI writes new ones.';
  $('joinTitle').textContent = 'Want this as an app?';
  $('joinText').textContent = 'Leave your email and we’ll write when it’s ready.';
}
const shrink = async (src, size, q) => {
  const img = await load(src), s = Math.min(1, size(img.naturalWidth, img.naturalHeight));
  const c = el('canvas', { width: Math.round(img.naturalWidth * s), height: Math.round(img.naturalHeight * s) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  const b = await toJpeg(c, q); c.width = c.height = 0; return b;      // redrawing also strips location and other hidden data
};
const from = async (blob, ...a) => { const u = URL.createObjectURL(blob); try { return await shrink(u, ...a); } finally { URL.revokeObjectURL(u); } };
const base64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function forWriter(b) {
  const small = (w, h) => 768 / Math.max(w, h);
  let s = await from(b, small, .8);
  if (s.size > 280e3) s = await from(b, small, .5);
  return base64(s);
}
function drawMine() {
  thumbs.forEach(URL.revokeObjectURL); thumbs = mine.photos.map(b => URL.createObjectURL(b));
  const n = mine.photos.length;
  if (chosen >= n) chosen = -1;
  $('myroll').hidden = !n;
  $('myroll').replaceChildren(...thumbs.map((u, i) => el('button', { type: 'button', ariaPressed: i === chosen, ariaLabel: `Photo ${i + 1} of ${n}`, onclick: () => { chosen = chosen === i ? -1 : i; drawMine(); $('myroll').children[i].focus(); } }, el('img', { src: u, alt: '' }), el('i', { textContent: i + 1 }))));
  $('arrange').hidden = chosen < 0;
  $('arrange').children[0].disabled = chosen <= 0; $('arrange').children[1].disabled = chosen === n - 1;
  $('add').hidden = n >= MAX; $('add').textContent = n ? 'Add more photos' : 'Choose photos';
  $('minehint').textContent = n ? 'Tap a photo to move or remove it.' : 'Four to twelve, in the order it happened. Include one with nobody in it.';
  writeButton();
}
function writeButton() {
  const n = mine.photos.length, b = $('write');
  b.textContent = opening ? 'Opening your photos…' : n < MIN ? (n ? `Add ${MIN - n} more to start` : 'Choose at least 4 photos') : !$('agree').checked ? 'Tick the box to continue' : 'Write my movie';
  b.disabled = opening || n < MIN || !$('agree').checked;
}
enter.mine = () => {
  if (!ready) return swap('pick');
  $('note').value = mine.note;
  if (!$('minemoods').childElementCount) $('minemoods').append(...MY_MOODS.map(m => el('button', { type: 'button', textContent: m, onclick: () => { mine.mood = m; keepMine(); moodMarks(); } })));
  moodMarks(); drawMine();
};
const moodMarks = () => { for (const b of $('minemoods').children) b.ariaPressed = b.textContent === mine.mood; };
$('add').onclick = () => $('files').click();
$('files').onchange = async e => {
  const picked = [...e.target.files], room = MAX - mine.photos.length;
  e.target.value = '';
  if (!picked.length || opening) return;
  opening = true; let bad = 0;
  for (const f of picked.slice(0, room)) {
    writeButton();
    try { mine.photos.push(await from(f, (w, h) => Math.min(Math.max(W / w, H / h), 4000 / Math.max(w, h)), .92)); } catch { bad++; }
    drawMine();
  }
  opening = false; writeButton(); keepMine();
  $('mineerr').textContent = [bad && `${bad === 1 ? 'One photo' : bad + ' photos'} couldn’t be opened. Try saving ${bad === 1 ? 'it' : 'them'} as JPEG first.`, picked.length > room && `Only the first ${MAX} fit.`].filter(Boolean).join(' ');
  track('chose_photos', mine.photos.length);
};
$('arrange').onclick = e => {
  const d = e.target.dataset?.d; if (d === undefined || opening) return;
  const [p] = mine.photos.splice(chosen, 1);
  if (+d) { chosen += +d; mine.photos.splice(chosen, 0, p); } else chosen = -1;
  drawMine(); keepMine();
};
$('note').onchange = () => { mine.note = $('note').value.trim(); keepMine(); };
$('agree').onchange = writeButton;
$('write').onclick = () => { mine.note = $('note').value.trim(); job = true; go('writing'); };
$('own').onclick = () => { st.from = 'camera roll'; keep(); track('own_photos', st.from); };
$('priceBack').onclick = e => { e.preventDefault(); go(st.from === 'camera roll' ? 'pick' : 'save'); };

/* mood: the same photo, two movies */
enter.tone = async () => {
  if ($('tones').childElementCount) return;
  for (const m in MOODS) $('tones').append(el('button', { type: 'button', onclick: () => { setMood(m); track('mood', m); st.src = 'demo'; keep(); go('writing'); } },
    el('img', { src: 'photos/hero-tall.jpg', alt: '' }), el('b', { textContent: MOODS[m] }), el('span', { className: 'sub', textContent: S[m].lines[3][0] })));
};
const setMood = m => { st.mood = m; keep(); };

/* writing: the grading really happens here */
let run = 0, stop = null;
const PROBLEMS = {
  busy: 'Too many movies are being made right now. Wait a couple of minutes, then try again.',
  blocked: 'Gemini wouldn’t write for these. Change the note, or take out any photo that could look unsafe.',
  bad_photo: 'One of the photos couldn’t be read. Remove it and try again.',
  too_big: 'Those photos are too big together. Remove one or two and try again.',
  offline: 'That didn’t reach us. Check your connection and try again.',
};
async function writeMine(me) {
  const story = { photos: [...mine.photos] }, live = () => me === run && now === 'writing', started = Date.now();
  stop = new AbortController();
  $('retry').hidden = true;
  track('ai_start', story.photos.length);
  (async () => {                         // the wait is about half a minute, so show what's being read
    const says = [[0, 'Looking at your photos…'], [9, 'Working out what nobody’s saying…'], [18, 'Writing the dialogue…'], [28, 'Saving something for the ending…'], [42, 'Nearly there. This one’s taking its time…']];
    for (let i = 0; live() && $('retry').hidden; i++) {
      const at = (Date.now() - started) / 1000;
      $('status').textContent = says.findLast(s => s[0] <= at)[1];
      if (i % 3 === 0) { const u = thumbs[(i / 3) % thumbs.length]; if (u) { $('looking').src = u; $('looking').hidden = false; } }
      await wait(1000);
    }
  })();
  try {
    const photos = []; for (const b of story.photos) photos.push(await forWriter(b));
    let r; try { r = await fetch(C.writer, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ photos, mood: mine.mood, note: mine.note }), signal: stop.signal }); } catch { throw 'offline'; }
    const d = await r.json().catch(() => ({}));
    if (!live()) return;
    if (r.status === 429) throw 'busy';
    if (!r.ok || d.shots?.length !== photos.length) throw d.error || 'server_error';
    mine.story = { ...story, id: Date.now(), title: d.title, shots: d.shots };
    st.src = 'mine'; st.title = null; cur = 0;
    for (const o of [st.pos, st.edits]) for (const k in o) if (k.startsWith('mine')) delete o[k];
    dropOther('none'); keep(); keepMine();
    track('ai_done', Math.round((Date.now() - started) / 1000));
    for (let i = 0; i < count(); i++) frameUrl(st.look, i).catch(() => {});
    await frameUrl(st.look, 0);
    if (live()) swap('play');
  } catch (e) {
    if (!live()) return;
    const code = typeof e === 'string' ? e : 'page_error';
    $('looking').hidden = true; $('retry').hidden = false;
    $('status').textContent = PROBLEMS[code] ?? 'The writing didn’t finish. Your photos are still here, so try again.';
    track('ai_failed', code);
  }
}
$('again').onclick = () => writeMine(++run);
enter.writing = async () => {
  const me = ++run;
  $('looking').hidden = $('retry').hidden = true;
  if (job) { job = null; return writeMine(me); }
  dropOther(st.look);
  for (let i = 0; i < 8; i++) frameUrl(st.look, i).catch(() => {});
  for (const s of ['Finding the opening scene…', 'Writing the dialogue…', 'Saving something for the ending…']) {
    $('status').textContent = s;
    await wait(950);
    if (me !== run || now !== 'writing') return;
  }
  try { await frameUrl(st.look, 0); } catch { $('status').textContent = 'The photos didn’t load. Check your connection and reload.'; return; }
  if (me === run && now === 'writing') swap('play');
};
leave.writing = () => { run++; stop?.abort(); };

/* premiere */
const caption = () => el('p', { className: 'cap' });
const finCard = edit => el('div', { className: 'fin' }, el('b', { textContent: 'fin.' }), edit ? el('input', { value: title(), maxLength: 48, ariaLabel: 'Movie title', oninput: e => { st.title = e.target.value; keep(); $('title').textContent = title(); } }) : el('span', { textContent: title() }), el('small', { textContent: C.name }));
let skipTo = null, showing = 0;
enter.play = async () => {
  const me = ++showing, N = count(), SECONDS = seconds();
  $('stage').className = 'stage look-' + st.look;
  $('ticks').replaceChildren(...SECONDS.map(() => el('i')));
  $('next').focus({ preventScroll: true });
  const pause = ms => Promise.race([wait(ms), new Promise(r => skipTo = r).then(() => 'tap')]);
  for (let i = 0; i <= N; i++) {
    let shot;
    if (i === N) shot = el('div', { className: 'shot' }, finCard());
    else {
      let url; try { url = await frameUrl(st.look, i); } catch { return swap('movie'); }
      const img = el('img', { src: url, alt: '' });
      await img.decode?.().catch(() => {});
      shot = el('div', { className: 'shot' + (i === N - 1 ? ' last' : '') }, img, caption());
    }
    if (me !== showing) return;
    shot.style.setProperty('--t', SECONDS[i] + 's');
    $('stage').replaceChildren(shot);
    $('ticks').children[i].className = 'on';
    let left = SECONDS[i] * 1000;
    if (i < N) {
      const cap = shot.querySelector('.cap'), text = line(i), rows = text.split('\n');
      if (rows.length > 1 && text.startsWith('–')) {           // the reply lands a beat later, without moving the first line
        cap.replaceChildren(rows[0] + '\n', el('span', { textContent: rows.slice(1).join('\n'), style: 'visibility:hidden' }));
        const tapped = await pause(1000);
        if (me !== showing) return;
        cap.lastChild.style.visibility = '';
        left -= 1000;
        if (tapped) left = Math.max(left, 1200);
      } else cap.textContent = text;
    } else track('finished_watching', own() ? 'own photos' : st.mood, true);
    await pause(left);
    if (me !== showing) return;
  }
  swap('movie');
};
leave.play = () => { showing++; $('stage').replaceChildren(); };
$('next').onclick = () => skipTo?.();
document.querySelector('.skip').onclick = e => { e.preventDefault(); swap('movie'); };

/* editor */
let cur = 0, built = '';
const boxes = () => [...$('strip').querySelectorAll('textarea')];
const fit = t => { t.style.height = '0'; t.style.height = t.scrollHeight + 'px'; };
function build() {
  const N = count(), id = own() ? mine.story.id : 'demo';
  if (built !== id) { built = id; $('strip').replaceChildren(); $('thumbs').replaceChildren(); }
  $('moodrow').hidden = own(); $('rewrite').hidden = !own(); $('movieBack').href = own() ? '#mine' : '#tone';
  $('title').textContent = title();
  $('strip').className = 'strip look-' + st.look;
  if (!$('strip').childElementCount) {
    for (let i = 0; i < N; i++) {
      const t = el('textarea', { className: 'cap', id: 'line' + i, rows: 1, maxLength: 110, spellcheck: false, ariaLabel: `Subtitle for shot ${i + 1}` });
      t.oninput = () => { st.edits[key(i)] = t.value; keep(); fit(t); };
      t.onchange = () => track('edited_line', i + 1);
      t.onfocus = () => move(i);
      $('strip').append(el('div', { className: 'frame' }, el('img', { alt: '' }), t));
      $('thumbs').append(el('button', { type: 'button', ariaLabel: `Shot ${i + 1}`, onclick: () => move(i) }));
    }
    $('strip').append(el('div', { className: 'frame' }));
    $('thumbs').append(el('button', { type: 'button', ariaLabel: 'End card', textContent: 'fin.', onclick: () => move(N) }));
  }
  if (!$('looks').childElementCount) {
    choices('moods', MOODS, () => st.mood, m => { setMood(m); track('switched_mood', m); build(); });
    choices('looks', Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, v.label])), () => st.look, l => { st.look = l; keep(); dropOther(l); track('look', l); build(); });
  }
  $('strip').lastChild.replaceChildren(finCard(own()));
  boxes().forEach((t, i) => { t.value = line(i); fit(t); });
  const look = st.look;
  for (const i of [cur, ...Array(N).keys()]) if (i < N) frameUrl(look, i).then(u => {
    if (look !== st.look || built !== id) return;
    $('strip').children[i].firstChild.src = u;
    $('thumbs').children[i].style.backgroundImage = `url(${u})`;
  }).catch(() => { $('hint').textContent = 'A photo didn’t load. Check your connection and reload.'; });
  mark();
}
function choices(id, map, get, set) {
  const sync = () => [...$(id).children].forEach(b => b.ariaPressed = b.dataset.k === get());
  for (const k in map) { const b = el('button', { type: 'button', textContent: map[k], onclick: () => { set(k); sync(); } }); b.dataset.k = k; $(id).append(b); }
  sync();
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function move(i, jump) {
  const s = $('strip'), f = s.children[i];
  s.scrollTo({ left: f.offsetLeft - (s.clientWidth - f.clientWidth) / 2, behavior: jump || calm.matches ? 'instant' : 'smooth' });
}
function mark() {
  [...$('thumbs').children].forEach((b, i) => b.ariaCurrent = i === cur);
  $('another').disabled = cur === count() || options(cur).length < 2;
}
$('strip').addEventListener('scroll', () => {
  const s = $('strip'), mid = s.scrollLeft + s.clientWidth / 2;
  const i = [...s.children].findIndex(f => mid < f.offsetLeft + f.clientWidth + 5);
  if (i >= 0 && i !== cur) { cur = i; mark(); }
}, { passive: true });
$('movie').addEventListener('keydown', e => {
  if (e.target.matches('textarea, input') || !/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault(); move(Math.min(count(), Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))));
});
$('another').onclick = () => {
  if (cur === count()) return;
  const t = boxes()[cur];
  delete st.edits[key(cur)];
  st.pos[key(cur)] = ((st.pos[key(cur)] || 0) + 1) % options(cur).length;
  keep(); t.value = line(cur); fit(t); track('another_line', cur + 1);
};
$('replay').onclick = () => go('play');
enter.movie = async () => {
  build(); move(cur, true); track('saw_editor', own() ? 'own photos' : st.mood, true);
  await document.fonts.ready; boxes().forEach(fit);
};
addEventListener('resize', () => { if (now === 'movie') { boxes().forEach(fit); move(cur, true); } });

/* save */
let files = [], proofs = [], saving = 0;
const inApp = /Instagram|FBAN|FBAV|BytedanceWebview|musical_ly|TikTok/i.test(navigator.userAgent);
enter.save = async () => {
  const me = ++saving, b = $('saveall'), N = count();
  $('nextTitle').textContent = own() ? 'Got another set of photos?' : 'Now picture it with your photos.';
  const more = document.querySelector('[data-from=save]');
  more.textContent = own() ? 'See what the next one costs' : 'Make one from my photos'; more.href = ready && !own() ? '#mine' : '#price';
  b.disabled = true; b.textContent = 'Getting images ready…';
  proofs.forEach(URL.revokeObjectURL); proofs = []; files = [];
  $('proof').replaceChildren(...Array.from({ length: N + 1 }, (_, i) => el('img', { alt: `Image ${i + 1}` })));
  try {
    await Promise.all([document.fonts.load(LOOKS[st.look].font), document.fonts.load('400 38px "Inter Display"'), document.fonts.load('500 92px "Inter Display"')]);
    for (let i = 0; i <= N; i++) {
      const f = await finished(i);
      if (me !== saving) return;
      files.push(f); proofs.push(URL.createObjectURL(f));
      $('proof').children[i].src = proofs[i];
    }
  } catch (e) { b.textContent = 'Couldn’t make the images'; $('savehint').textContent = 'Reload the page and try again. Your lines are kept.'; track('save_failed', e.message); return; }
  b.disabled = false; b.textContent = `Save all ${N + 1} images`;
};
leave.save = () => { saving++; };
$('saveall').onclick = async () => {
  track('saved_images', st.look);
  const hint = $('savehint');
  if (navigator.canShare?.({ files }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files }); hint.textContent = `Post them in order: 1 to ${files.length}.`; return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!inApp) for (let i = 0; i < files.length; i++) { const a = el('a', { href: proofs[i], download: files[i].name }); document.body.append(a); a.click(); a.remove(); await wait(250); }
  hint.textContent = inApp ? 'This app blocks saving. Press and hold each image, or open this page in your browser.' : 'Check your downloads. If nothing arrived, press and hold (or right-click) each image to save it.';
  if (inApp) $('proof').scrollIntoView({ behavior: 'smooth' });
};
$('reel').onclick = () => { track('wants_reel', '', true); $('reelmsg').textContent = 'The demo can’t make video yet. We’ve noted that you wanted it.'; if (!C.endpoint) $('reelmsg').textContent = 'The demo can’t make video yet.'; };
$('post').onclick = e => { const v = e.target.dataset?.v; if (!v) return; for (const b of $('post').querySelectorAll('button')) b.ariaPressed = b === e.target; track('would_post', v); };
document.querySelector('[data-from=save]').onclick = () => { st.from = 'after the movie'; keep(); track('own_photos', st.from); };

/* tickets */
const PRICES = [
  ['year', 'A year of movies', 'As many as you like', '$19.99'],
  ['month', 'Month by month', 'Stop whenever', '$4.99'],
  ['life', 'Yours for good', 'Pay once, 20 movies included', '$29.99'],
  ['pack', 'Three movies', 'For one trip or birthday', '$2.99'],
  ['none', 'Just the free one', 'I wouldn’t pay for this', '$0'],
];
$('tickets').append(...PRICES.map(([k, a, b, p]) => el('label', {}, el('input', { type: 'radio', name: 'ticket', value: k, checked: st.price === k, onchange: () => { st.price = k; keep(); track('price', k); priced(); } }),
  el('strong', { textContent: a }), el('em', { textContent: p }), el('span', { textContent: b }))));
const priced = () => { $('toJoin').ariaDisabled = !st.price; $('toJoin').textContent = st.price ? 'Continue' : 'Pick one to continue'; };
$('toJoin').onclick = e => { if (!st.price) e.preventDefault(); };
priced();

/* waitlist */
$('uses').append(...['A trip', 'Friends', 'My partner', 'A birthday', 'Monthly dump'].map(u => el('button', { type: 'button', textContent: u, ariaPressed: st.use === u, onclick: e => {
  st.use = st.use === u ? '' : u; keep(); for (const b of $('uses').children) b.ariaPressed = b.textContent === st.use; } })));
$('form').onsubmit = async e => {
  e.preventDefault();
  const email = $('email').value.trim(), b = $('send');
  $('err').textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $('err').textContent = 'That email doesn’t look complete. Check it and try again.'; $('email').focus(); return; }
  if (C.endpoint) {
    b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await post({ type: 'signup', visit, email, price: st.price, use: st.use, from: st.from, website: e.target.website.value });
      if (!r.ok || !(await r.json()).ok) throw 0;
    } catch { $('err').textContent = 'That didn’t go through, so you’re not on the list yet. Check your connection and try again.'; return; }
    finally { b.disabled = false; b.textContent = 'Put me on the list'; }
  }
  track('joined', st.price); e.target.reset();
  $('doneTitle').textContent = C.endpoint ? 'You’re on the list.' : 'This is where people see “You’re on the list.”';
  $('doneText').textContent = C.endpoint ? ready ? 'We’ll write when there’s an app. Until then, this page keeps working.' : 'We’ll write if we can make yours. Until then, start looking for your eight photos.' : 'Sign-ups aren’t connected in this preview, so nothing was sent or saved.';
  swap('done');
};
enter.done = () => { if (!$('doneTitle').textContent) swap('join'); };
$('share').onclick = async () => {
  track('share', '', true);
  const url = C.shareUrl || location.href.split('#')[0], text = 'This, but with our photos?';
  if (navigator.share) try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); $('sharemsg').textContent = 'Copied. Paste it into a message.'; }
  catch { $('sharemsg').textContent = url; }
};

if (['writing', 'play', 'done'].includes(location.hash.slice(1))) history.replaceState(null, '', '#home');
Promise.all([loadMine(), location.hash === '#mine' ? checkWriter() : (checkWriter(), 0)]).then(show);
}
