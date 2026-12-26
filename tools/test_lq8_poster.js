// The LQ8 Day page's date: node tools/test_lq8_poster.js   (after build_docs_translations.py; no browser needed)
// The day itself is the live map's (docs/day/lqday.js is cut out of live/lqlive.js); here: its edges, and the written date.
const fs = require('fs'), path = require('path'), assert = require('assert'), D = path.join(__dirname, '..', 'docs');
const w = {}; new Function('window', fs.readFileSync(path.join(D, 'day/lqday.js'), 'utf8'))(w);
const js = fs.readFileSync(path.join(D, 'day/poster.js'), 'utf8');
const dateText = new Function(js.split('// <lq8poster>')[1].split('// </lq8poster>')[0] + '; return dateText;')();
const day = (iso) => new Date(w.LQDay.day(Date.parse(iso)).sunday).toISOString().slice(0, 10);
const on = (iso, want) => { assert.strictEqual(day(iso), want, iso); console.log('ok  ', iso, '->', want); };
on('2026-12-26T23:59:59Z', '2026-12-27');   // Saturday, one second before
on('2026-12-27T00:00:00Z', '2026-12-27');
on('2026-12-27T11:30:00Z', '2026-12-27');
on('2026-12-27T16:59:59Z', '2026-12-27');
on('2026-12-27T17:00:00Z', '2027-01-03');   // the last hour is over: next week, next year
on('2026-12-27T17:01:00Z', '2027-01-03');
on('2026-12-31T23:59:59Z', '2027-01-03');
on('2027-01-01T00:00:00Z', '2027-01-03');
on('2027-12-31T12:00:00Z', '2028-01-02');
on('2028-02-28T12:00:00Z', '2028-03-05');   // over 29 February
on('2026-12-27T01:30:00+14:00', '2026-12-27');   // Kiritimati: Sunday there, Saturday in UTC
on('2026-12-28T06:30:00+14:00', '2026-12-27');   // Monday there, 16:30 UTC
on('2026-12-26T13:30:00-11:00', '2026-12-27');   // Pago Pago: Saturday there, 00:30 UTC on Sunday
on('2026-12-27T06:30:00-11:00', '2027-01-03');   // Sunday morning there, 17:30 UTC: over
// every language: twelve months, both places filled, 1 August 2027 (a Sunday) in French and Brazilian Portuguese
let n = 0;
for (const l of Object.keys(JSON.parse(fs.readFileSync(path.join(D, 'day/fonts/index.json'), 'utf8')))) {
  const h = fs.readFileSync(path.join(D, l === 'en' ? 'day/index.html' : l + '/day/index.html'), 'utf8');
  const p = JSON.parse(h.split('id="poster-data">')[1].split('</script>')[0]), ms = p.months.split(',');
  assert.strictEqual(new Set(ms).size, 12, l); assert(/\{d\}/.test(p.date) && /\{m\}/.test(p.date), l);
  const t = dateText(Date.parse('2026-12-27'), p.date, p.months, l); assert(t.includes('27') && t.includes(ms[11]) && !/[{}]/.test(t), l + ' ' + t); n++;
  if (l === 'fr') assert.strictEqual(dateText(Date.parse('2027-08-01'), p.date, p.months, l), 'Dimanche 1er août');
  if (l === 'pt-br') assert.strictEqual(dateText(Date.parse('2027-08-01'), p.date, p.months, l), 'Domingo, 1º de agosto');
  if (l === 'ru') assert.strictEqual(t, 'Воскресенье, 27 декабря');
}
console.log('ok   the date in', n, 'languages');
