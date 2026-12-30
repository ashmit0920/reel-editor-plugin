/**
 * Saves sign-ups and taps from the web version into this Google Sheet.
 * Setup steps are in ../README.md. Run setup() once, then deploy as a web app.
 */
const HEADERS = {
  Signups: ['When', 'Visit', 'Email', 'Price picked', 'Use it for', 'Came from'],
  Events: ['When', 'Visit', 'Event', 'Value'],
};
const FUNNEL = [
  ['Opened the page', 'screen', 'home'], ['Tapped “Make mine”', 'screen', 'pick'], ['Picked a mood', 'mood', '*'],
  ['Watched to the end', 'finished_watching', '*'], ['Changed or swapped a line', '*_line', '*'], ['Saved the images', 'saved_images', '*'],
  ['Wanted a Reel', 'wants_reel', '*'], ['Would post: yes', 'would_post', 'yes'], ['Would post: with changes', 'would_post', 'edits'],
  ['Would post: no', 'would_post', 'no'], ['Wanted their own photos', 'own_photos', '*'], ['Chose their photos', 'chose_photos', '*'],
  ['Asked for a movie', 'ai_start', '*'], ['Got a movie', 'ai_done', '*'], ['Writing failed', 'ai_failed', '*'], ['Picked a price', 'price', '*'],
  ['Picked “wouldn’t pay”', 'price', 'none'], ['Joined the list', 'joined', '*'], ['Shared the link', 'share', '*'],
];

function setup() {
  const book = SpreadsheetApp.getActive();
  for (const name in HEADERS) {
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    if (!sheet.getLastRow()) sheet.appendRow(HEADERS[name]);
    sheet.setFrozenRows(1);
  }
  const s = book.getSheetByName('Summary') || book.insertSheet('Summary', 0);
  s.clear();
  s.appendRow(['Step', 'Visitors']);
  FUNNEL.forEach(([label, event, value], i) => {
    s.getRange(i + 2, 1).setValue(label);
    s.getRange(i + 2, 2).setFormula(`=COUNTUNIQUEIFS(Events!B:B,Events!C:C,"${event}",Events!D:D,"${value}")`);
  });
}

function doPost(e) {
  const reply = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  // plain text only: a value starting with = + - @ would otherwise run as a formula
  const clean = (v, max) => String(v == null ? '' : v).slice(0, max).replace(/^([=+\-@\t\r])/, "'$1");
  const lock = LockService.getScriptLock();
  try {
    if (!e.postData || e.postData.contents.length > 4000) return reply({ ok: false });
    const d = JSON.parse(e.postData.contents);
    if (d.website) return reply({ ok: true });               // hidden field only bots fill in
    lock.waitLock(20000);
    const book = SpreadsheetApp.getActive();
    if (d.type === 'signup') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email || '')) return reply({ ok: false });
      book.getSheetByName('Signups').appendRow([new Date(), clean(d.visit, 20), clean(d.email, 200), clean(d.price, 20), clean(d.use, 40), clean(d.from, 40)]);
    } else if (d.type === 'event') {
      // an empty value is stored as "yes" so the Summary tab can count it
      book.getSheetByName('Events').appendRow([new Date(), clean(d.visit, 20), clean(d.name, 40), clean(d.value, 60) || 'yes']);
    } else return reply({ ok: false });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false });
  } finally {
    lock.releaseLock();
  }
}
