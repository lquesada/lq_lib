#!/usr/bin/env node
// Tests the LQ8 Day time logic of docs/live/lqlive.js (the text between its <lq8day> marks): node tools/test_lq8_day.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), { execFileSync } = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'live', 'lqlive.js'), 'utf8');
const m = /\/\/ <lq8day>\n([\s\S]*?)\/\/ <\/lq8day>/.exec(src);
assert(m, 'the marks are there');
const L = new Function(m[1] + '; return { lqDay, lqDayClock, lqDaySkew, lqDaySkewKeep, lqDayIcs, lqDayRange };')();
const at = (s) => Date.parse(s), H = 3600000, iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';

if (process.argv[2] === '--zone') {   // child process with its own TZ: what the card shows there
  const s = at(process.argv[3]);
  console.log(JSON.stringify([L.lqDayRange(s + 11 * H, s + 12 * H, 'en-GB'), L.lqDayRange(s + 16 * H, s + 17 * H, 'en-GB'), L.lqDay(s + 11.5 * H)]));
  process.exit(0);
}
let n = 0;
function test(name, f) { f(); n++; console.log('ok   ' + name); }

// A second, slow implementation, from the calendar itself (day of the week and hour in UTC).
function slow(now) {
  const d = new Date(now), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  for (let i = 0; i < 9; i++) {
    const t = day + i * 86400000;
    if (new Date(t).getUTCDay() !== 0) continue;
    for (const h of [11, 16]) if (now < t + (h + 1) * H) {
      const on = now >= t + h * H, left = (on ? t + (h + 1) * H : t + h * H) - now;
      return { state: on ? 'on' : left <= 900000 ? 'soon' : left < 86400000 ? 'near' : 'far', start: t + h * H, end: t + (h + 1) * H, sunday: t,
        left, again: !on && h === 16 && now >= t + 12 * H };
    }
  }
}
const same = (ms) => assert.deepStrictEqual(L.lqDay(ms), slow(ms), iso(ms));

test('every second of a week, and the week around New Year', () => {
  for (const s of ['2026-12-20T00:00:00Z', '2026-12-28T00:00:00Z']) for (let i = 0, a = at(s); i <= 7 * 86400; i++) same(a + i * 1000);
});
test('each boundary to the millisecond, 1960-2100 (year ends, leap days)', () => {
  for (let sun = at('1960-01-03T00:00:00Z'); sun < at('2100-01-10T00:00:00Z'); sun += 7 * 86400000)
    for (const h of [0, 10.75, 11, 12, 15.75, 16, 17, 24]) for (const e of [-1000, -1, 0, 1, 1000]) same(sun + h * H + e);
});
test('the states in order over one Sunday', () => {
  const seen = [], a = at('2026-12-26T10:59:58Z');
  let last = '';
  for (let t = a; t < a + 2 * 86400000; t += 1000) { const s = L.lqDay(t), k = s.state + (s.again ? '+again' : ''); if (k !== last) seen.push(iso(t).slice(8) + ' ' + k); last = k; }
  assert.deepStrictEqual(seen, ['26T10:59:58Z far', '26T11:00:01Z near', '27T10:45:00Z soon', '27T11:00:00Z on', '27T12:00:00Z near+again',
    '27T15:45:00Z soon+again', '27T16:00:00Z on', '27T17:00:00Z far']);
});
test('the clock', () => {
  const c = (s) => L.lqDayClock(L.lqDay(at(s)));
  assert.strictEqual(c('2026-12-22T09:27:50Z'), '5 d 01:32:10');
  assert.strictEqual(c('2026-12-27T10:59:59Z'), '00:00:01');
  assert.strictEqual(c('2026-12-27T10:59:59.999Z'), '00:00:01');
  assert.strictEqual(c('2026-12-27T11:00:00Z'), '60:00');
  assert.strictEqual(c('2026-12-27T11:59:59.500Z'), '00:01');
  assert.strictEqual(c('2026-12-27T12:00:00Z'), '04:00:00');
  assert.strictEqual(c('2026-12-27T17:00:00Z'), '6 d 18:00:00');
  assert.strictEqual(c('2026-12-26T11:00:00Z'), '1 d 00:00:00');
  assert.strictEqual(c('2026-12-26T11:00:01Z'), '23:59:59');
});
test('a tab that slept: any jump gives the state of that moment (nothing is counted down)', () => {
  for (let i = 0; i < 20000; i++) same(Math.floor(at('2020-01-01T00:00:00Z') + (i * 7919 * 1000003) % (20 * 365 * 86400000)));
});
const zone = (tz, day) => JSON.parse(execFileSync(process.execPath, [__filename, '--zone', day + 'T00:00:00Z'], { env: Object.assign({}, process.env, { TZ: tz }) }));
test('viewers east, west and across daylight-saving changes', () => {
  const rows = [
    ['UTC', '2026-12-27', '11:00–12:00', '16:00–17:00'],
    ['Europe/Zurich', '2026-12-27', '12:00–13:00', '17:00–18:00'],
    ['Europe/Zurich', '2027-03-21', '12:00–13:00', '17:00–18:00'],
    ['Europe/Zurich', '2027-03-28', '13:00–14:00', '18:00–19:00'],     // the change itself is on this Sunday, 1:00 UTC
    ['Europe/Zurich', '2027-10-31', '12:00–13:00', '17:00–18:00'],
    ['America/New_York', '2027-03-07', '6:00–7:00', '11:00–12:00'],
    ['America/New_York', '2027-03-14', '7:00–8:00', '12:00–13:00'],
    ['America/Los_Angeles', '2026-12-27', '3:00–4:00', '8:00–9:00'],
    ['Pacific/Pago_Pago', '2026-12-27', '0:00–1:00', '5:00–6:00'],
    ['Etc/GMT+12', '2026-12-27', 'Sat 23:00–0:00', '4:00–5:00'],
    ['Asia/Kolkata', '2026-12-27', '16:30–17:30', '21:30–22:30'],
    ['Asia/Tokyo', '2026-12-27', '20:00–21:00', 'Mon 1:00–2:00'],
    ['Pacific/Auckland', '2026-12-27', 'Mon 0:00–1:00', 'Mon 5:00–6:00'],
    ['Pacific/Kiritimati', '2026-12-27', 'Mon 1:00–2:00', 'Mon 6:00–7:00'],
    ['Australia/Lord_Howe', '2027-04-04', '21:30–22:30', 'Mon 2:30–3:30']];
  for (const [tz, day, a, b] of rows) {
    const r = zone(tz, day);
    assert.deepStrictEqual(r.slice(0, 2), [a, b], tz + ' ' + day);
    assert.deepStrictEqual([r[2].state, r[2].left], ['on', 1800000], tz);   // the state never depends on the zone
  }
});
test('a wrong clock is corrected from the site’s Date header, a small error is left alone', () => {
  const real = at('2026-12-27T11:00:00Z'), hdr = new Date(real).toUTCString();
  for (const wrong of [-86400000 * 400, -7200000, -60000, 90000, 3600000, 86400000 * 3]) assert.strictEqual(real + wrong + L.lqDaySkew(hdr, real + wrong), real);
  for (const e of [-59000, 0, 1500, 59000]) assert.strictEqual(L.lqDaySkew(hdr, real + e), 0);
  for (const bad of [null, '', undefined, 'garbage']) assert.strictEqual(L.lqDaySkew(bad, real), 0);
  // the viewer sets the clock right while the page is open (one hour fast before): the correction ends
  assert.strictEqual(L.lqDaySkewKeep(-H, real + H, real + 1000), 0);
  assert.strictEqual(L.lqDaySkewKeep(-H, real + H, real + H + 1000), -H);
  assert.strictEqual(L.lqDaySkewKeep(-H, real, real + 8 * H), -H);   // the tab slept: still wrong
  assert.strictEqual(L.lqDaySkewKeep(0, real, real + 1000), 0);
});
test('an old Date header out of a cache does not spoil a right clock (M8SXK, 27 December 2026, 15:56 UTC)', () => {
  const now = at('2026-12-27T15:56:13Z'), old = new Date(at('2026-12-27T14:19:47Z')).toUTCString();
  assert.strictEqual(L.lqDayClock(L.lqDay(now + L.lqDaySkew(old, now, now - 20000))), L.lqDayClock(L.lqDay(now)));
  // a clock one hour fast: header and feed agree, corrected; the header old as well: nothing is made up
  const hdr = new Date(now).toUTCString();
  assert(Math.abs(L.lqDaySkew(hdr, now + H, now - 20000) + H) < 2000);
  assert.strictEqual(L.lqDaySkew(old, now + H, now - 20000), 0);
  for (const w of [-120000, 120000, 180000]) assert(Math.abs(L.lqDaySkew(hdr, now + w, now - 20000) + w) < 2000);
  assert(Math.abs(L.lqDaySkew(hdr, now + H, 0) + H) < 2000);   // the feed is away: the header alone
});
test('the calendar file', () => {
  const f = L.lqDayIcs(at('2026-12-27T12:30:00Z'), 'Bänder; absprechen, Telegram グループ: https://t.me/lq8mode ' + 'グ'.repeat(60));
  assert(f.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(f));
  for (const l of f.split('\r\n')) assert(Buffer.byteLength(l) <= 75, l);
  const u = f.replace(/\r\n /g, '');
  assert.deepStrictEqual(u.match(/DTSTART:.*/g), ['DTSTART:20270103T110000Z', 'DTSTART:20261227T160000Z']);   // the first one is over today
  assert.deepStrictEqual(u.match(/DTEND:.*/g), ['DTEND:20270103T120000Z', 'DTEND:20261227T170000Z']);
  assert.strictEqual(u.match(/RRULE:FREQ=WEEKLY;BYDAY=SU\r/g).length, 2);
  assert.strictEqual(new Set(u.match(/UID:.*/g)).size, 2);
  assert(u.includes('DESCRIPTION:Bänder\x5c; absprechen\x5c, Telegram グループ'));
});
console.log(n + ' tests passed');
