#!/usr/bin/env node
// Tests docs/live/lqlive.js on a phone, in a small stand-in for the browser: node tools/test_lq8_live_drag.js
// 1. a drag or a pinch only moves the pictures already drawn: the land is not painted again and no tag or name is laid out
//    again until the fingers are up; 2. new data waits for that moment; 3. a phone starts without hints, a computer with them;
// 4. LQ8 Day starts open on both.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const file = process.argv[2] || path.join(__dirname, '..', 'docs', 'live', 'lqlive.js');
const src = fs.readFileSync(file, 'utf8');

function browser(phone, cookie) {
  let now = Date.parse('2026-12-30T12:00:00Z'), changes = [], timers = [], frames = [], feed = [];
  class Node {
    constructor(tag) { this.tagName = tag; this.childNodes = []; this.at = {}; this.on = {}; this.parentNode = null; this.hidden = false; this.text = '';
      this.style = new Proxy({ setProperty() {} }, { set(o, k, v) { o[k] = v; return true; } });
      const cls = () => (this.at.class || '').split(' ').filter(Boolean), put = (l) => { this.at.class = l.join(' '); };
      this.classList = { add: (c) => { if (!cls().includes(c)) put(cls().concat(c)); }, remove: (c) => put(cls().filter((x) => x !== c)), contains: (c) => cls().includes(c),
        toggle(c, v) { (v ? this.add : this.remove)(c); } }; }
    get children() { return this.childNodes; } get firstChild() { return this.childNodes[0] || null; } get isConnected() { return true; }
    get className() { return this.at.class || ''; } set className(v) { this.at.class = v; }
    get textContent() { return this.text; } set textContent(v) { this.text = v; this.childNodes = []; changes.push(this); }
    set innerHTML(v) {}
    setAttribute(k, v) { this.at[k] = String(v); changes.push(this); } getAttribute(k) { return k in this.at ? this.at[k] : null; }
    removeAttribute(k) { delete this.at[k]; changes.push(this); }
    appendChild(c) { c.parentNode = this; this.childNodes.push(c); changes.push(c); return c; }
    removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); c.parentNode = null; changes.push(c); return c; }
    contains() { return false; } focus() {} setPointerCapture() {} closest() { return null; }
    addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }
    fire(t, e) { for (const f of this.on[t] || []) f(Object.assign({ target: this, preventDefault() {} }, e)); }
    getBoundingClientRect() { return { left: 0, top: 0, right: 400, bottom: 760, width: 400, height: 760 }; }
    get offsetWidth() { return 200; } get offsetHeight() { return 100; }
    getContext() { return new Proxy({}, { get: () => () => {}, set: () => true }); }
    all(f) { return this.childNodes.reduce((o, c) => o.concat(f(c) ? [c] : [], c.all(f)), []); }
    has(sel) { const m = /^\.([\w-]+)$/.exec(sel), d = /^\[([\w-]+)\]$/.exec(sel); return m ? this.classList.contains(m[1]) : d ? d[1] in this.at : false; }
    querySelectorAll(sel) { return this.all((c) => c.has(sel)); } querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  const doc = new Node('document'), html = doc.appendChild(new Node('html')), body = html.appendChild(new Node('body')), page = body.appendChild(new Node('main'));
  page.at = { class: 'lqlive', 'data-mini': '0' };
  page.appendChild(new Node('div')).at = { class: 'lqmap-host' };
  for (const id of ['info', 'dx', 'how', 'qft8']) page.appendChild(new Node('div')).at = { 'data-hint': id, class: id === 'dx' ? 'lqlive-dx' : 'panel' };
  body.appendChild(new Node('button')).at = { class: 'lqlive-hints-show' };
  Object.assign(doc, { documentElement: html, body, head: html, cookie: cookie || '', hidden: false, readyState: 'complete', currentScript: { src: 'http://localhost/live/lqlive.js' },
    createElement: (t) => new Node(t), createElementNS: (n, t) => new Node(t), createTextNode: () => new Node('#text'), getElementById: () => null });
  html.lang = 'en';
  class D extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const win = { document: doc, location: { hostname: 'localhost', search: '', href: 'http://localhost/live/', protocol: 'http:' }, navigator: { languages: ['en'] }, history: {},
    matchMedia: (q) => ({ matches: phone && /coarse/.test(q) }), devicePixelRatio: 3, Date: D, URL, URLSearchParams, console, Promise, Path2D: class {}, Event: class { constructor(t) { this.type = t; } },
    addEventListener() {}, dispatchEvent() {}, LQ8_MAP: { q: 1, fill: 'M0,0Z', land: 'M0,0Z', coast: '', borders: '' }, LQ8_COUNTRY_NAMES: [['DZ', 'Algeria', 3, 30, 2]],
    fetch: (u) => Promise.resolve({ ok: true, headers: { get: () => null }, json: () => Promise.resolve(/dxped/.test(u) ? { dxpeditions: [] } : { cqs: feed.map((c) => Object.assign({ tx_ms: now }, c)) }) }),
    requestAnimationFrame: (f) => frames.push(f), cancelAnimationFrame() {}, setInterval: (f, ms) => { timers.push({ at: now + ms, f, ms }); return timers[timers.length - 1]; },
    setTimeout: (f, ms) => { timers.push({ at: now + (ms || 0), f }); return timers[timers.length - 1]; }, clearTimeout: (t) => { timers = timers.filter((x) => x !== t); } };
  win.window = win;
  vm.runInNewContext(src, win);
  const run = async (ms) => { for (const end = now + ms; now < end;) { now += 10; const f = frames; frames = []; f.forEach((g) => g(now));
    for (const t of timers.filter((x) => x.at <= now)) { if (t.ms) t.at += t.ms; else timers = timers.filter((x) => x !== t); t.f(); }
    for (let i = 0; i < 6; i++) await null; } };
  return { win, doc, html, page, run, setFeed: (f) => { feed = f; }, changes: () => changes, clear: () => { changes = []; }, map: () => win.__lqTest.maps[0] };
}
const inside = (n, root) => { for (; n; n = n.parentNode) if (n === root) return true; return false; };
const ST = (call, grid, lon, lat) => ({ call, grid, lon, lat, band: '20m', mode: 'LQ8', dial_hz: 14084000 });
let n = 0;
async function test(name, f) { await f(); n++; console.log('ok   ' + name); }

(async () => {
  for (const [name, twoFingers] of [['a drag', false], ['a pinch', true]]) await test(name + ' moves the pictures, the drawing waits for its end', async () => {
    const b = browser(true); b.setFeed([ST('EA4AAA', 'IN80', -3.7, 40.4), ST('DL1AAA', 'JO62', 13.4, 52.5)]);
    await b.run(400);
    const m = b.map(), top = m.view || m.svg, ev = (t, id, x, y) => top.fire(t, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', buttons: 1 });
    b.win.__lqTest.view(5, 48, 2.2); await b.run(100);
    assert.strictEqual(m.gPin.children.length, 2, 'both stations are drawn'); assert(m.names.children.length, 'a country name is drawn');
    const tags = m.gTag.children.slice(), before = m.world.getAttribute('transform'), drawings = []; let full = 0;
    const render = m.render; m.render = function () { full++; return render.apply(this, arguments); };
    ev('pointerdown', 1, 200, 400); if (twoFingers) ev('pointerdown', 2, 260, 400);
    b.clear();
    b.setFeed([ST('SP1AAA', 'JO73', 14.5, 53.4)]);
    const steps = 3200;   // 32 seconds: a poll falls into it
    for (let i = 1; i <= steps; i++) { ev('pointermove', 1, 200 - 40 * Math.sin(i / 40), 400); if (twoFingers) ev('pointermove', 2, 270 + 40 * Math.sin(i / 40), 400); await b.run(10); }
    for (const c of b.changes()) if (inside(c, m.world) || (!twoFingers && (inside(c, m.names) || inside(c, m.gTag)))) drawings.push(c.tagName);
    assert.strictEqual(drawings.length, 0, drawings.length + ' changes to the drawn map during ' + name);
    assert.strictEqual(full, 0, 'no full drawing during ' + name);
    assert.deepStrictEqual(m.gTag.children, tags, 'the tags stay the ones that were drawn');
    assert.deepStrictEqual([...m.items].map((i) => i.call).sort(), ['DL1AAA', 'EA4AAA'], 'the new data waits');
    ev('pointermove', 1, 120, 380); if (twoFingers) ev('pointermove', 2, 330, 380); await b.run(20);
    ev('pointerup', 1, 120, 380); if (twoFingers) ev('pointerup', 2, 330, 380);
    await b.run(400);
    assert(full >= 1 && m.world.getAttribute('transform') !== before, 'drawn again after ' + name);
    assert.deepStrictEqual([...m.items].map((i) => i.call), ['SP1AAA'], 'the new data is there after ' + name);
  });
  await test('a pinch keeps the place under the fingers', async () => {
    const b = browser(true); await b.run(400);
    const m = b.map(), ev = (t, id, x, y) => m.view.fire(t, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch' });
    b.win.__lqTest.view(5, 20, 3);
    const place = (x, y) => { const s = m.scale(); return [(x - m.W / 2 - m.st.offsetX) / s, (m.H / 2 + m.st.offsetY - y) / s]; };
    ev('pointerdown', 1, 150, 300); ev('pointerdown', 2, 250, 300);
    const p = place(200, 300);
    for (let i = 1; i <= 30; i++) { ev('pointermove', 1, 150 - i, 300 + i); ev('pointermove', 2, 250 + 2 * i, 300 + i); await b.run(10); }
    const q = place(215, 330);
    assert(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01, 'from ' + p + ' to ' + q);
  });
  await test('hints: none at first on a phone, the button brings them and that stays; a computer as ever', async () => {
    const shown = (b) => b.page.querySelectorAll('[data-hint]').filter((p) => !p.hidden).map((p) => p.getAttribute('data-hint')).join();
    let b = browser(true, 'lq8live_hidden_hints=qft8'); await b.run(300);
    assert.strictEqual(shown(b), '');
    const btn = b.doc.querySelector('.lqlive-hints-show');
    assert.strictEqual(btn.hidden, false); assert.strictEqual(btn.textContent, 'Show hints');
    btn.fire('click', {});
    assert.strictEqual(shown(b), 'info,how,qft8');   // dx: no DXpedition to list
    b = browser(true, b.doc.cookie.split(';')[0]); await b.run(300);
    assert.strictEqual(shown(b), 'info,how,qft8');
    b = browser(false); await b.run(300);
    assert.strictEqual(shown(b), 'info,how,qft8');
  });
  await test('LQ8 Day: open with its name and clock at the first visit, phone or computer; a dot only where the viewer made it one', async () => {
    const face = (b) => { const m = b.map(), e = Object.values(m.dayEls).filter((x) => x.on); assert(e.length, 'the buoy is drawn');
      return e.map((x) => x.full.at.display + '/' + x.dot.at.display + '/' + x.name.textContent + '/' + (x.l2.textContent ? 'clock' : '')).join(); };
    const OPEN = 'inline/none/LQ8 Day/clock', DOT = /^none\/inline\//;
    for (const phone of [true, false]) for (const cookie of ['', 'lq8live_hidden_hints=qft8']) {
      const b = browser(phone, cookie); await b.run(300);
      assert.strictEqual(face(b), OPEN, (phone ? 'phone' : 'computer') + ', cookie "' + cookie + '"');
      b.map().foldDay(true); assert(DOT.test(face(b)), '"Show as a dot"');
      const again = browser(phone, b.doc.cookie.split(';')[0]); await again.run(300);
      assert(DOT.test(face(again)), 'the dot stays at the next visit');
      again.map().foldDay(false); assert.strictEqual(face(again), OPEN);
      const third = browser(phone, again.doc.cookie.split(';')[0]); await third.run(300);
      assert.strictEqual(face(third), OPEN, 'opened again, it stays open');
    }
  });
  console.log(n + ' tests passed');
})().catch((e) => { console.error('FAILED: ' + e.message); process.exit(1); });
