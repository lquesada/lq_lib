/* LQ8 Day poster (lq8.org/day): drawn in the browser on a canvas, in the page's language, at any size. No server, no library.
   The words come from the page (#poster-data, written by tools/build_docs_translations.py from the POSTER_* keys), the day
   and its hours from live/lqlive.js (lqday.js is cut out of it by the same tool), the map from live/world.js. */
(function () {
  'use strict';
  var W = 1080, H = 1350, DAY = window.LQDay, D = JSON.parse(document.getElementById('poster-data').textContent), RTL = !!D.rtl;
  var TITLE = 'LQU', TEXT = 'LQT, LQU, sans-serif', AMBER = '#ffb020';

  // ---- the globe: orthographic, centre 6 W 17 N ----
  var R = 700, CX = 540, CY = 1130, RAD = Math.PI / 180, LO0 = -6 * RAD, SL = Math.sin(17 * RAD), CL = Math.cos(17 * RAD);
  function v(q) {
    var lo = q[0] * RAD - LO0, la = q[1] * RAD, a = Math.cos(la) * Math.sin(lo), b = Math.sin(la), c = Math.cos(la) * Math.cos(lo);
    return [a, b * CL - c * SL, b * SL + c * CL];
  }
  function rings(p) {   // "M..l..z" of world.js -> lists of [longitude, latitude]
    var out = [], cur, x = 0, y = 0, sx = 0, sy = 0;
    p.replace(/([a-zA-Z])([^a-zA-Z]*)/g, function (_, c, a) {
      if (c === 'z' || c === 'Z') { cur.push(cur[0]); x = sx; y = sy; return; }
      var n = (a.match(/-?\d+(?:\.\d+)?/g) || []).map(Number), abs = c === 'M' || c === 'L';
      for (var i = 0; i + 1 < n.length; i += 2) {
        x = abs ? n[i] : x + n[i]; y = abs ? n[i + 1] : y + n[i + 1];
        if (i === 0 && (c === 'm' || c === 'M')) { out.push(cur = []); sx = x; sy = y; }
        cur.push([x / 20 - 180, 90 - y / 20]);
      }
    });
    return out;
  }
  function line(path, pts, lift) {   // only what faces the viewer
    var on = false;
    pts.forEach(function (p) {
      var vis = p[2] > 0 || (lift && p[0] * p[0] + p[1] * p[1] > 1);
      if (vis) path[on ? 'lineTo' : 'moveTo'](CX + R * p[0], CY - R * p[1]);
      on = vis;
    });
  }
  var G = null;
  function globe() {
    if (G) return G;
    G = { land: new Path2D(), borders: new Path2D(), grat: new Path2D(), arcs: [], pins: [] };
    var m = window.LQ8_MAP, i, lo, la, l;
    rings(m.land).concat(rings(m.fill)).forEach(function (r) {
      var pts = [], seen = false;
      for (var i = 0; i + 1 < r.length; i++) {
        var a = r[i], b = r[i + 1], n = Math.max(1, Math.floor(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) / 2));
        for (var k = 0; k < n; k++) pts.push(v([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]));
      }
      pts.forEach(function (p) { if (p[2] >= 0) seen = true; });
      if (!seen) return;
      pts.forEach(function (p, j) {
        var h = p[2] < 0 ? 1.02 / (Math.hypot(p[0], p[1]) || 1) : 1;   // behind the globe: onto its rim
        G.land[j ? 'lineTo' : 'moveTo'](CX + R * p[0] * h, CY - R * p[1] * h);
      });
      G.land.closePath();
    });
    rings(m.borders).forEach(function (r) { line(G.borders, r.map(v)); });
    for (lo = -180; lo < 180; lo += 20) { l = []; for (i = -80; i <= 80; i += 4) l.push(v([lo, i])); line(G.grat, l); }
    for (la = -60; la <= 80; la += 20) { l = []; for (i = -180; i <= 180; i += 4) l.push(v([i, la])); line(G.grat, l); }
    var Y = '#facc15', O = '#d9a066', E = '#4ade80', P = '#ff6bb5', L = '#fde047', U = '#8b7bff', B = '#38bdf8';
    var S = { a: [8.5, 47.2, Y, 1.45], b: [-75, 41, O, 1.1], c: [37, 56, E, 1.15], d: [-9, 32.5, P, 1], e: [-27, 38.5, L, 1], f: [47, 33, Y, 1.2],
      g: [-19, 65, U, 0.95], h: [-101, 50, Y, 0.9], i: [-4, 39.5, O, 0.8], j: [31, 30.5, P, 0.9] };
    [['a', 'b', Y, 0.30], ['a', 'c', E, 0.12], ['d', 'a', P, 0.16], ['i', 'e', O, 0.16], ['e', 'b', L, 0.18], ['c', 'f', Y, 0.13], ['g', 'b', U, 0.16],
      ['g', 'c', U, 0.16], ['h', 'a', B, 0.27], ['j', 'f', P, 0.03], ['f', 'a', B, 0.24]].forEach(function (k) {
      var p = v(S[k[0]]), q = v(S[k[1]]), om = Math.acos(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]), l = [], path = new Path2D();
      for (var i = 0; i <= 80; i++) {
        var t = i / 80, f = (1 + k[3] * Math.sin(Math.PI * t)) / Math.sin(om), a = Math.sin((1 - t) * om) * f, b = Math.sin(t * om) * f;
        l.push([a * p[0] + b * q[0], a * p[1] + b * q[1], a * p[2] + b * q[2]]);
      }
      line(path, l, true);
      G.arcs.push([path, k[2]]);
    });
    function pin(lo, la, c, k) { var p = v([lo, la]); G.pins.push([CX + R * p[0], CY - R * p[1], c, k]); }
    Object.keys(S).forEach(function (k) { pin.apply(null, S[k]); });
    [[-3, 54.5, E], [15, 60, L], [21, 44, U], [31, 39, P], [27, 65.5, B], [-60, 46.5, E], [-88, 44, P], [3, 34, L], [14, 41.5, E], [45, 49, O], [-45, 64, B],
      [-112, 56, E]].forEach(function (s) { pin(s[0], s[1], s[2], 0.62); });
    return G;
  }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function radial(c, x, y, r, stops) { var g = c.createRadialGradient(x, y, 0, x, y, r); stops.forEach(function (s) { g.addColorStop(s[0], s[1]); }); return g; }
  function disc(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fillStyle = fill; c.fill(); }

  function drawGlobe(c, up) {
    var g = globe(), i, bg = c.createLinearGradient(0, 0, 0, H), seed = 8;
    bg.addColorStop(0, '#040916'); bg.addColorStop(0.6, '#071229'); bg.addColorStop(1, '#040916');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (i = 0; i < 110; i++) disc(c, rnd() * W, 340 + rnd() * 460, [0.8, 1, 1.3, 2][Math.floor(rnd() * 4)], 'rgba(255,255,255,' + (0.2 + rnd() * 0.6).toFixed(2) + ')');
    c.save(); c.translate(0, -up);
    // the glow around the rim: a soft ring (no canvas blur: not every browser has it)
    var stops = [], r1 = R + 112;
    for (i = 0; i <= 24; i++) { var d = i / 24 * 108; stops.push([(R + 4 + d) / r1, rgba('#38bdf8', (0.36 * Math.exp(-d * d / 2900) * (1 - i / 24)).toFixed(4))]); }
    disc(c, CX, CY, r1, radial(c, CX, CY, r1, [[0, rgba('#38bdf8', 0)], [(R - 1) / r1, rgba('#38bdf8', 0.36)]].concat(stops)));
    disc(c, CX, CY, R, radial(c, CX, CY - 120, R * 1.08, [[0, '#123a6b'], [0.7, '#0c2850'], [1, '#08172f']]));
    c.save(); c.beginPath(); c.arc(CX, CY, R, 0, 2 * Math.PI); c.clip();
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(124,196,245,.16)'; c.lineWidth = 1; c.stroke(g.grat);
    c.fillStyle = radial(c, CX, CY - 150, R * 1.05, [[0, '#2f86bd'], [0.6, '#236a9f'], [1, '#123f68']]); c.fill(g.land);
    c.strokeStyle = 'rgba(169,222,252,.75)'; c.lineWidth = 1.3; c.stroke(g.land);
    c.strokeStyle = 'rgba(205,234,253,.38)'; c.lineWidth = 1; c.stroke(g.borders);
    c.restore();
    c.beginPath(); c.arc(CX, CY, R, 0, 2 * Math.PI); c.strokeStyle = '#9fe0ff'; c.lineWidth = 2.5; c.stroke();
    c.lineCap = 'round';
    g.arcs.forEach(function (a) {
      [34, 31, 28, 25, 22, 19, 16, 13, 10, 7].forEach(function (w) { c.strokeStyle = rgba(a[1], 0.026); c.lineWidth = w; c.stroke(a[0]); });
      c.strokeStyle = a[1]; c.lineWidth = 4; c.stroke(a[0]);
    });
    g.pins.forEach(function (p) {
      var x = p[0], y = p[1], k = p[3];
      disc(c, x, y, 58 * k, radial(c, x, y, 58 * k, [[0, rgba(p[2], 0.85)], [0.35, rgba(p[2], 0.42)], [1, rgba(p[2], 0)]]));
      disc(c, x, y, 20 * k, rgba(p[2], 0.35));
      disc(c, x, y, 10 * k, '#fff'); c.strokeStyle = p[2]; c.lineWidth = 5 * k; c.stroke();
    });
    c.restore();
  }

  // ---- text ----
  // Every text is measured and made smaller until it fits its place; nothing is ever cut. report: what was drawn, for the tests.
  var report = [];
  function font(c, weight, size, fam, cut) { c.font = weight + (cut ? ' ' + cut : '') + ' ' + size + 'px ' + (fam || TEXT); }
  function ltr(s) { return RTL ? s.replace(/[A-Za-z0-9+][A-Za-z0-9+ ]*[A-Za-z0-9+]|\d/g, '\u2066$&\u2069') : s; }   // "150+" stays "150+" in a right-to-left line
  // x: distance from the side where the language starts reading; end: from the other side
  function put(c, s, x, y, size, color, o) {
    o = o || {};
    var w0 = o.weight || 700, sp = o.space || 0, sx = o.sx || 1, w;   // sx: squeezed (a browser without the narrow cut)
    s = o.latin ? s : ltr(s);
    c.fillStyle = color; c.direction = RTL && !o.latin ? 'rtl' : 'ltr';
    function set() { font(c, w0, size, o.fam, o.cut); if ('letterSpacing' in c) c.letterSpacing = (sp * size).toFixed(2) + 'px'; }
    set();
    var m0 = c.measureText(s), tall = (m0.actualBoundingBoxAscent + m0.actualBoundingBoxDescent) / size;
    if (o.cap && tall > 1.12) { size *= 1.12 / tall; set(); }   // letters stacked high and deep: smaller, within their line
    w = sx * Math.max(c.measureText(s).width, c.measureText(s).actualBoundingBoxRight);
    if (o.max && w > o.max) { size *= o.max / w; set(); w = sx * c.measureText(s).width; }
    if (o.lift) y -= Math.max(0, c.measureText(s).actualBoundingBoxDescent - 0.24 * size);   // a script with deep letters: away from the line below
    var left = o.center ? x - w / 2 : (RTL ? !o.end : o.end) ? (RTL ? W - x : x) - w : (RTL ? W - x : x);
    c.textAlign = 'left'; c.save(); c.translate(left, y); c.scale(sx, 1); c.fillText(s, 0, 0); c.restore();
    var m = c.measureText(s);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    report.push({ s: s, size: Math.round(size * 10) / 10, x0: left - m.actualBoundingBoxLeft * sx, x1: left + m.actualBoundingBoxRight * sx, y0: y - m.actualBoundingBoxAscent, y1: y + m.actualBoundingBoxDescent });
    return w;
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  // Pure functions between the two marks: tools/test_lq8_poster.js runs exactly this text.
  // <lq8poster>
  // "Sunday {d} {m}" -> "Sunday 27 December"; months: the twelve names as this language writes them in a date; no year
  function dateText(sun, pattern, months, lang) {
    var t = new Date(sun), d = t.getUTCDate(), first = { fr: '1er', 'pt-br': '1\u00ba' };
    return pattern.replace('{d}', d === 1 && first[lang] || d).replace('{m}', months.split(',')[t.getUTCMonth()]);
  }
  // </lq8poster>
  // 00:00 UTC of the coming LQ8 Day, the live map's own rule: on a Sunday that day until its last hour is over, then the next
  // one. Always the UTC Sunday, wherever the viewer is.
  function sunday() { return DAY.day(Date.now()).sunday; }
  function dateNow() { return dateText(sunday(), D.date, D.months, D.lang); }
  // the two hours on the viewer's own clock that day: "12:00-13:00 | 17:00-18:00" + "UTC+1"; null where that is UTC itself
  function localTimes() {
    var sun = sunday(), off = -new Date(sun + DAY.hours[0][0] * 3600000).getTimezoneOffset(), a = Math.abs(off);
    if (!off) return null;
    return { t: DAY.hours.map(function (h) {
      var s = sun + h[0] * 3600000;
      return { day: new Date(s).getDay() === 0 ? '' : D.mon, t: hhmm(s) + '\u2013' + hhmm(sun + h[1] * 3600000) };
    }), zone: 'UTC' + (off < 0 ? '\u2212' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + two(a % 60) : '') };
  }
  function drawHead(c, local, dated) {
    put(c, 'LQ8', 60, 189, 196, '#fff', { weight: 800, fam: TITLE, space: -0.035, latin: true });
    put(c, 'DAY', 60, 371, 196, AMBER, { weight: 800, fam: TITLE, space: -0.035, latin: true });
    var B = 478, X = W - 60 - B, y0 = local ? 100 : 108, y1 = dated ? 222 : 210, y2 = dated ? 307 : 300;   // the block on the other side
    if (local) { y1 = dated ? 202 : 192; y2 = dated ? 280 : 272; }
    if (dated) {
      put(c, dateNow(), X, local ? 82 : 89, 51, '#cfe6fb', { max: B, lift: true, cap: true });
      put(c, D.also, X, local ? 121 : 129, 33, '#a9c3de', { weight: 500, max: B, cap: true });
    } else put(c, D.every, X, y0, 64, '#cfe6fb', { max: B });
    DAY.hours.forEach(function (h, i) {
      var y = i ? y2 : y1, left = RTL ? 60 : X, t = two(h[0]) + ':00\u2013' + two(h[1]) + ':00', keep = RTL;
      RTL = false;   // digits and "UTC" read left to right everywhere
      var u = put(c, 'UTC', left + B, y, 37, AMBER, { end: true, latin: true, fam: TITLE });
      put(c, t, left, y, 75, '#fff', { weight: 800, latin: true, fam: TITLE, space: -0.018, max: B - u - 12 });
      RTL = keep;
    });
    if (local) {
      var keep = RTL, left = RTL ? 60 : X; RTL = false;
      var s = local.t.map(function (t) { return (t.day ? '\u2068' + t.day + '\u2069 ' : '') + t.t; }).join(' \u00b7 ');
      var k = 30, z; font(c, 700, k, TEXT); z = c.measureText(s + '  ' + local.zone).width; if (z > B) k *= B / z;
      font(c, 700, k, TEXT); z = c.measureText(local.zone).width;
      put(c, s, left, 326, k, '#a9c3de', { latin: true, weight: 500, max: B - z - 8 });
      put(c, local.zone, left + B, 326, k, AMBER, { end: true, latin: true });
      RTL = keep;
    }
  }
  var ICONS = ['M12 3v12M7 10.5l5 5 5-5M4 20h16', 'M9 2.5v5M15 2.5v5M6 7.5h12v4a6 6 0 0 1-12 0zM12 17.5v4',
    'M12 11.5V21M8.5 21h7M8.6 11.8a4.6 4.6 0 0 1 0-6.6M15.4 5.2a4.6 4.6 0 0 1 0 6.6M5.6 14.6a8.6 8.6 0 0 1 0-12.2M18.4 2.4a8.6 8.6 0 0 1 0 12.2'];
  function drawFoot(c) {
    var fd = c.createLinearGradient(0, 930, 0, 1350);
    fd.addColorStop(0, 'rgba(4,9,22,0)'); fd.addColorStop(0.3, 'rgba(4,9,22,.93)'); fd.addColorStop(1, '#040916');
    c.fillStyle = fd; c.fillRect(0, 930, W, 420);
    put(c, D.head, 540, 1066, 49, '#fff', { weight: 800, center: true, max: 960, space: -0.015, lift: true, cap: true });
    // the three steps: columns as wide as their texts; a narrower cut of the font before small letters; one size for all three
    var IC = 56, PAD = 14, GAP = 20, room = 960 - 3 * (IC + PAD) - 2 * GAP, k, k2, wd, cut, sx, f, cuts = [['', 1]];
    font(c, 700, 32, TEXT); f = c.measureText(D.head).width; font(c, 700, 32, TEXT, 'condensed');
    if (D.fonts.length === 1) cuts = c.measureText(D.head).width < 0.95 * f ? [['', 1], ['semi-condensed', 1], ['condensed', 1]] : [['', 1], ['', 0.88], ['', 0.8]];
    for (var i = 0; i < cuts.length; i++) {
      cut = cuts[i][0]; sx = cuts[i][1]; k = k2 = 1;
      wd = D.steps.map(function (s) {
        font(c, 700, 32, TEXT, cut); var a = sx * c.measureText(ltr(s[0])).width; font(c, 500, 25, TEXT, cut); var b = sx * c.measureText(ltr(s[1])).width;
        return { a: a, b: b, w: Math.max(0.84 * a, b) };
      });
      f = room / (wd[0].w + wd[1].w + wd[2].w);
      wd.forEach(function (d) { k = Math.min(k, d.w * f / d.a); k2 = Math.min(k2, d.w * f / d.b); });
      if (k >= 0.83 && k2 >= 0.9) break;
    }
    wd = wd.map(function (d) { return Math.max(d.a * k, d.b * k2) + 1; });
    var x = 60, gap = GAP + (room - wd[0] - wd[1] - wd[2]) / 2;
    D.steps.forEach(function (s, i) {
      c.save(); c.translate(RTL ? W - x - IC : x, 1103); c.scale(IC / 24, IC / 24);
      c.strokeStyle = AMBER; c.lineWidth = 1.8; c.lineCap = c.lineJoin = 'round'; c.stroke(new Path2D(ICONS[i]));
      if (i === 2) disc(c, 12, 8.5, 1.4, AMBER);
      c.restore();
      put(c, s[0], x + IC + PAD, 1121, 32 * k, '#fff', { lift: true, cut: cut, sx: sx, max: wd[i], space: -0.015 });
      put(c, s[1], x + IC + PAD, 1153, 25 * k2, '#bcd2e8', { cut: cut, sx: sx, weight: 500, max: wd[i] });
      x += IC + PAD + wd[i] + gap;
    });
    // the two addresses
    font(c, 500, 26, TEXT); var g = c.measureText(ltr(D.get)).width, m = c.measureText(ltr(D.map)).width, ff = Math.min(1, 680 / (g + Math.max(m, 200)));
    font(c, 800, 62, TITLE); var lq = c.measureText('lq8.org').width - 9, bw = Math.max(m * ff, lq), bx = 1020 - bw;
    put(c, D.get, 182, 1233, 26 * ff, '#a9c3de', { weight: 500, lift: true });
    put(c, 'qft8.com', 182, 1292, 62, '#fff', { weight: 800, fam: TITLE, latin: true, space: -0.02 });
    put(c, D.map, bx, 1233, 26 * ff, '#a9c3de', { weight: 500, lift: true });
    put(c, 'lq8.org', bx, 1292, 62, '#fff', { weight: 800, fam: TITLE, latin: true, space: -0.02 });
    c.save(); c.beginPath(); var lx = RTL ? W - 164 : 60; c.arc(lx + 52, 1258, 51, 0, 2 * Math.PI); c.clip(); c.drawImage(logo, lx, 1206, 104, 104); c.restore();
    lx = RTL ? W - (bx - 122) - 104 : bx - 122;
    c.save(); c.translate(lx, 1206); c.scale(104 / 32, 104 / 32); c.lineCap = c.lineJoin = 'round';   // the site's own mark (favicon.svg)
    c.beginPath(); rr(c, 0.5, 0.5, 31, 31, 7.5); c.fillStyle = '#0b0f19'; c.fill(); c.strokeStyle = '#1e293b'; c.lineWidth = 1; c.stroke();
    function pt(d, w, col) { c.strokeStyle = col; c.lineWidth = w; c.stroke(new Path2D(d)); }
    pt('M6.5 10.5V21.5H11', 2.4, '#f8fafc'); pt('M18.8 18.8L21.2 21.2', 2.2, '#f8fafc');
    pt('M10.9 15.5a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0-9.2 0', 2.2, '#f8fafc');
    pt('M22.9 13a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M22.3 18a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0', 1.8, '#38bdf8');
    c.restore();
  }
  function rr(c, x, y, w, h, r) { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  // the poster on a canvas `width` pixels wide; card: its upper part in the 1200 x 630 shape the chats show with a link
  function draw(cv, width, local, card, dated) {
    var s = width / W, c = cv.getContext('2d');
    report = [];
    cv.width = width; cv.height = card ? 630 : Math.round(H * s);
    c.setTransform(s, 0, 0, s, 0, 0); c.textBaseline = 'alphabetic';
    drawGlobe(c, card ? 62 : 0);
    drawHead(c, local, dated);
    if (!card) drawFoot(c);
    return report;
  }

  // ---- the page ----
  var logo = new Image(), view = document.getElementById('poster'), box = document.getElementById('p-local'), says = document.getElementById('p-said');
  var kind = document.getElementById('p-kind'), L = localTimes(), ready, blob = null, turn = 0;
  function $(id) { return document.getElementById(id); }
  function picked() { return L && box.checked ? L : null; }
  function dated() { return kind.value === 'next'; }
  function query() { return dated() ? '?date=next' : ''; }
  function url() { return D.url + (dated() ? (D.url.indexOf('?') < 0 ? '?' : '&') + 'date=next' : ''); }
  function name(w) { return 'LQ8_Day_' + D.lang + '_' + (dated() ? new Date(sunday()).toISOString().slice(0, 10) + '_' : '') + w + 'x' + w * 5 / 4 + '.png'; }
  function png(cv, done) { cv.toBlob(done, 'image/png'); }
  function show() {   // the picture on the page IS the one for the chats; its file is made at once, so that SHARE can hand it over on the tap
    var t = ++turn; blob = null;
    draw(view, 1080, picked(), false, dated());
    png(view, function (b) { if (t === turn) { blob = b; $('p-share').disabled = false; } });
  }
  function save(b, file) {
    var a = document.createElement('a'), u = URL.createObjectURL(b);
    a.href = u; a.download = file; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
  }
  $('p-chat').addEventListener('click', function () { if (blob) save(blob, name(1080)); else png(view, function (b) { save(b, name(1080)); }); });
  $('p-print').addEventListener('click', function () {
    var cv = document.createElement('canvas'); draw(cv, 2160, picked(), false, dated());
    png(cv, function (b) { save(b, name(2160)); cv.width = cv.height = 0; });
  });
  $('p-copy').addEventListener('click', function () {
    function ok() { says.hidden = false; setTimeout(function () { says.hidden = true; }, 4000); }
    if (navigator.clipboard) navigator.clipboard.writeText(url()).then(ok, function () { window.prompt('', url()); }); else window.prompt('', url());
  });
  function canShare() { try { return navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }); } catch (e) { return false; } }
  if (navigator.share && canShare()) {
    $('p-share').hidden = false;
    $('p-share').addEventListener('click', function () {
      if (blob) navigator.share({ files: [new File([blob], name(1080), { type: 'image/png' })], text: url() }).catch(function () {});
    });
  }
  if (L) {
    $('p-local-row').hidden = $('f-local').hidden = false;
    $('p-local-t').textContent = $('f-local-t').textContent = L.t.map(function (t) { return (t.day ? '\u2068' + t.day + '\u2069 ' : '') + t.t; }).join(' \u00b7 ');
    try { box.checked = sessionStorage.getItem('lq_poster_local') === '1'; } catch (e) {}
    box.addEventListener('change', function () { try { sessionStorage.setItem('lq_poster_local', box.checked ? '1' : '0'); } catch (e) {} show(); });
  }
  kind.options[1].textContent = dateNow();
  kind.value = /[?&]date=next(&|$)/.test(location.search) ? 'next' : 'every';
  kind.addEventListener('change', function () {   // the address follows, so that it can be copied from the browser too
    try { history.replaceState(null, '', url().slice(url().indexOf('/day/') + 5) || location.pathname); } catch (e) {}
    show();
  });
  $('p-lang').addEventListener('change', function () {
    var l = this.value;
    try { localStorage.setItem('lq_user_lang', l); } catch (e) {}
    location.href = D.root + (l === 'en' ? 'day/?lang=en' + query().replace('?', '&') : l + '/day/' + query());
  });
  $('p-ics').addEventListener('click', function () {   // the live map's calendar file: both hours, every Sunday
    save(new Blob([DAY.ics(Date.now(), D.bands + ': ' + DAY.chat)], { type: 'text/calendar;charset=utf-8' }), 'lq8-day.ics');
  });
  ready = Promise.all(D.fonts.map(function (f) {
    var face = new FontFace(f[0], 'url(' + D.assets + 'fonts/' + f[1] + ')', { weight: f[2], stretch: f[3] || 'normal' });
    return face.load().then(function (x) { document.fonts.add(x); });
  }).concat(new Promise(function (ok, no) { logo.onload = ok; logo.onerror = no; logo.src = D.assets + 'qft8.webp'; })))
    .catch(function () {}).then(show);   // a file that did not arrive: the device's own font, never an empty page
  window.LQPoster = { ready: ready, draw: draw, localTimes: localTimes, date: dateNow };   // for tools/poster_shots.mjs
})();
