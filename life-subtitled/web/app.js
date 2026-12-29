{
const C = window.CONFIG, S = window.STORIES;
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const N = 8, W = 1080, H = 1350;
const SECONDS = [3, 2.8, 3.2, 3.4, 3.4, 3, 3.8, 4.2, 2.6];
const MOODS = { wistful: 'Wistful', funny: 'Funny' };
const LOOKS = {
  arthouse: { label: 'Arthouse', color: '#fada5e', font: '500 53px "Inter Display"', lead: 70, sat: .80, cool: [-.012, .010, .018], warm: [.030, .008, -.045], contrast: .10, lift: .045, gain: .90, grain: 6.1 },
  clean:    { label: 'Clean',    color: '#ffffff', font: '500 53px "Inter Display"', lead: 70, sat: .94, cool: [0, .002, .008],       warm: [.012, .004, -.012], contrast: .08, lift: .015, gain: .97, grain: 2.6 },
  notebook: { label: 'Notebook', color: '#ffffff', font: '700 80px Caveat',          lead: 82, sat: .55, cool: [.020, .010, -.004],   warm: [.024, .010, -.030], contrast: .02, lift: .085, gain: .85, grain: 5, tilt: -1.5 },
};

/* ---- what the visitor has made so far; kept for this tab so a reload doesn't lose edits ---- */
let st = { mood: 'wistful', look: 'arthouse', pos: {}, edits: {}, price: '', use: '', from: '' };
try { st = { ...st, ...JSON.parse(sessionStorage.getItem('movie') || '{}') }; } catch {}
if (!S[st.mood]) st.mood = 'wistful';
if (!LOOKS[st.look]) st.look = 'arthouse';
const keep = () => { try { sessionStorage.setItem('movie', JSON.stringify(st)); } catch {} };
const key = i => st.mood + i;
const line = i => st.edits[key(i)] ?? S[st.mood].lines[i][st.pos[key(i)] || 0];
const title = () => S[st.mood].title;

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

const graded = {};                       // 'look0' -> promise of an object URL. One look is kept at a time.
let queue = Promise.resolve();
function frameUrl(look, i) {
  return graded[look + i] ??= queue = queue.catch(() => {}).then(async () => {
    const img = await load(`photos/${i + 1}.jpg`), [c, x] = canvas();
    x.drawImage(img, 0, 0, W, H);
    grade(x, look);
    const url = URL.createObjectURL(await toJpeg(c, .93));
    c.width = c.height = 0;              // iPhones cap total canvas memory
    await wait(0);
    return url;
  });
}
const dropOther = look => { for (const k in graded) if (!k.startsWith(look)) { graded[k].then(u => URL.revokeObjectURL(u), () => {}); delete graded[k]; } };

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
  if (i === N) {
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
$('roll').append(...Array.from({ length: N }, (_, i) => el('img', { src: `photos/${i + 1}.jpg`, alt: ['The beach from above', 'A friend laughing', 'Two towels from above', 'Two friends on a lifeguard chair', 'A friend facing the sea', 'Two people in the sea at sunset', 'A friend on her phone by the sea', 'An empty lifeguard stand in fog'][i], loading: 'lazy' })));
$('own').onclick = () => { st.from = 'camera roll'; keep(); track('own_photos', st.from); };
$('priceBack').onclick = e => { e.preventDefault(); go(st.from === 'camera roll' ? 'pick' : 'save'); };

/* mood: the same photo, two movies */
enter.tone = async () => {
  if ($('tones').childElementCount) return;
  for (const m in MOODS) $('tones').append(el('button', { type: 'button', onclick: () => { setMood(m); track('mood', m); go('writing'); } },
    el('img', { src: 'photos/hero-tall.jpg', alt: '' }), el('b', { textContent: MOODS[m] }), el('span', { className: 'sub', textContent: S[m].lines[3][0] })));
};
const setMood = m => { st.mood = m; keep(); };

/* writing: the grading really happens here */
let run = 0;
enter.writing = async () => {
  const me = ++run;
  for (let i = 0; i < N; i++) frameUrl(st.look, i).catch(() => {});
  for (const s of ['Finding the opening scene…', 'Writing the dialogue…', 'Saving something for the ending…']) {
    $('status').textContent = s;
    await wait(950);
    if (me !== run || now !== 'writing') return;
  }
  try { await frameUrl(st.look, 0); } catch { $('status').textContent = 'The photos didn’t load. Check your connection and reload.'; return; }
  if (me === run && now === 'writing') swap('play');
};
leave.writing = () => run++;

/* premiere */
const caption = () => el('p', { className: 'cap' });
const finCard = () => el('div', { className: 'fin' }, el('b', { textContent: 'fin.' }), el('span', { textContent: title() }), el('small', { textContent: C.name }));
let skipTo = null, showing = 0;
enter.play = async () => {
  const me = ++showing;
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
    } else track('finished_watching', st.mood, true);
    await pause(left);
    if (me !== showing) return;
  }
  swap('movie');
};
leave.play = () => { showing++; $('stage').replaceChildren(); };
$('next').onclick = () => skipTo?.();
document.querySelector('.skip').onclick = e => { e.preventDefault(); swap('movie'); };

/* editor */
let cur = 0;
const boxes = () => [...$('strip').querySelectorAll('textarea')];
const fit = t => { t.style.height = '0'; t.style.height = t.scrollHeight + 'px'; };
function build() {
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
    choices('moods', MOODS, () => st.mood, m => { setMood(m); track('switched_mood', m); build(); });
    choices('looks', Object.fromEntries(Object.entries(LOOKS).map(([k, v]) => [k, v.label])), () => st.look, l => { st.look = l; keep(); dropOther(l); track('look', l); build(); });
  }
  $('strip').lastChild.replaceChildren(finCard());
  boxes().forEach((t, i) => { t.value = line(i); fit(t); });
  const look = st.look;
  for (const i of [cur, ...Array(N).keys()]) if (i < N) frameUrl(look, i).then(u => {
    if (look !== st.look) return;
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
  $('another').disabled = cur === N;
}
$('strip').addEventListener('scroll', () => {
  const s = $('strip'), mid = s.scrollLeft + s.clientWidth / 2;
  const i = [...s.children].findIndex(f => mid < f.offsetLeft + f.clientWidth + 5);
  if (i >= 0 && i !== cur) { cur = i; mark(); }
}, { passive: true });
$('movie').addEventListener('keydown', e => {
  if (e.target.matches('textarea') || !/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault(); move(Math.min(N, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1))));
});
$('another').onclick = () => {
  if (cur === N) return;
  const t = boxes()[cur];
  delete st.edits[key(cur)];
  st.pos[key(cur)] = ((st.pos[key(cur)] || 0) + 1) % 3;
  keep(); t.value = line(cur); fit(t); track('another_line', cur + 1);
};
$('replay').onclick = () => go('play');
enter.movie = async () => {
  build(); move(cur, true); track('saw_editor', st.mood, true);
  await document.fonts.ready; boxes().forEach(fit);
};
addEventListener('resize', () => { if (now === 'movie') { boxes().forEach(fit); move(cur, true); } });

/* save */
let files = [], proofs = [], saving = 0;
const inApp = /Instagram|FBAN|FBAV|BytedanceWebview|musical_ly|TikTok/i.test(navigator.userAgent);
enter.save = async () => {
  const me = ++saving, b = $('saveall');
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
  b.disabled = false; b.textContent = 'Save all 9 images';
};
leave.save = () => { saving++; };
$('saveall').onclick = async () => {
  track('saved_images', st.look);
  const hint = $('savehint');
  if (navigator.canShare?.({ files }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files }); hint.textContent = 'Post them in order: 1 to 9.'; return; }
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
$('tickets').append(...PRICES.map(([k, a, b, p]) => el('label', {}, el('input', { type: 'radio', name: 'ticket', value: k, checked: st.price === k, onchange: () => { st.price = k; keep(); track('price', k); ready(); } }),
  el('strong', { textContent: a }), el('em', { textContent: p }), el('span', { textContent: b }))));
const ready = () => { $('toJoin').ariaDisabled = !st.price; $('toJoin').textContent = st.price ? 'Continue' : 'Pick one to continue'; };
$('toJoin').onclick = e => { if (!st.price) e.preventDefault(); };
ready();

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
  $('doneText').textContent = C.endpoint ? 'We’ll write if we can make yours. Until then, start looking for your eight photos.' : 'Sign-ups aren’t connected in this preview, so nothing was sent or saved.';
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
show();
}
