// LQ live map (lq8.org/live and the small map on the main page).
// Shows the stations active in the LQ modes (LQ8, LQ4, LQ2, LQ16) in the last 10 minutes, as reported by qFT8 users,
// and the upcoming LQ DXpeditions listed in dxpeditions.json. No frameworks, no tiles, no trackers: one SVG world map
// (land outlines from world.js), equirectangular, pan + zoom. The projection, pan/zoom handling and the map colours
// follow the qFT8 web remote's world map (its default "Bright Future" theme).
(function () {
  'use strict';

  var FEED_DEFAULT = 'https://data.qft8.com/lqlive.json', FEED = FEED_DEFAULT;
  var POLL_MS = 30000;
  var HOLD_MS = 100;   // LQ8-SITE-LOAD-1: how long the map waits for the first stations before it shows without them
  var MAX_AGE_MS = 10 * 60 * 1000;
  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  // Local testing only: ?feed=<url> is honoured on localhost, never on the real site.
  try {
    var qp = new URLSearchParams(location.search).get('feed');
    if (qp && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) FEED = qp;
  } catch (e) {}

  // The map themes: the qFT8 app's world map palettes, same names, same order (LQ8-SITE-THEMES-1). Land, sea, coast,
  // borders and grid are the app's; names, pin / tag outlines and lines are chosen per theme for contrast.
  function T(name, ocean, land, coast, border, grid, name1, halo, outline, extra) {
    var t = { name: name, ocean: ocean, land: land, coast: coast, border: border, grid: grid, nameFill: name1, nameHalo: halo,
      pinStroke: outline, tagStroke: outline, leader: name1, leaderHalo: halo, dx: '#D81B78', dxStroke: outline,
      dxBadge: '#0F172A', dxBadgeText: '#F8FAFC', dxClock: '#F9A8D4', day: '#FFB020' };   // day: the LQ8 Day buoy
    for (var k in extra) t[k] = extra[k];
    return t;
  }
  var THEMES = [
    T('BRIGHT_FUTURE', '#1E477A', '#3B82B6', '#CBD5E1', 'rgba(226,232,240,0.7)', 'rgba(255,255,255,0.22)', '#E2E8F0', '#0F172A', '#0F172A',
      { leader: '#F8FAFC', pinHalo: 'rgba(248,250,252,0.85)' }),
    T('CONSOLE', '#050B05', '#1B3D22', '#22C55E', 'rgba(22,163,74,0.85)', 'rgba(34,197,94,0.3)', '#86EFAC', '#050B05', '#86EFAC', { day: '#4ADE80' }),
    T('EARTH', '#1E3A8A', '#78350F', '#FDE68A', 'rgba(254,243,199,0.6)', 'rgba(254,243,199,0.25)', '#FEF3C7', '#1E293B', '#0F172A',
      { leader: '#FEF3C7', pinHalo: 'rgba(254,243,199,0.85)' }),
    T('MIDNIGHT', '#090D16', '#223454', '#0EA5E9', 'rgba(100,116,139,0.9)', 'rgba(14,165,233,0.25)', '#E2E8F0', '#090D16', '#E2E8F0', { day: '#38BDF8' }),
    T('AMBER', '#0B0702', '#3D2A0E', '#F59E0B', 'rgba(217,119,6,0.85)', 'rgba(245,158,11,0.25)', '#FCD34D', '#0B0702', '#FCD34D'),
    T('NIGHT_RED', '#050000', '#581010', '#B91C1C', 'rgba(153,27,27,0.9)', 'rgba(185,28,28,0.25)', '#F87171', '#050000', '#FCA5A5', { day: '#EF4444' }),
    T('DAYLIGHT', '#93C5FD', '#F5F0E1', '#64748B', 'rgba(148,163,184,0.9)', 'rgba(71,85,105,0.25)', '#1E293B', '#F8FAFC', '#1E293B',
      { dxBadge: '#1E293B', day: '#B93815' }),
    T('MATRIX_GREEN', '#000000', '#0A3D18', '#00FF41', 'rgba(0,168,43,0.85)', 'rgba(0,168,43,0.25)', '#00FF41', '#000000', '#CCFFD8', { day: '#00FF41' })
  ];
  var THEME_COOKIE = 'lq8live_map_theme';
  function readTheme() {
    var v = readCookieList(THEME_COOKIE)[0], i = parseInt(v, 10);
    return i >= 0 && i < THEMES.length ? i : 0;
  }
  var THEME = THEMES[0];
  // One colour per band (text colour chosen for contrast); unknown bands get the last one.
  // the band colours hams know from the usual reception-report maps
  var BAND_COLORS = {
    '160m': '#7CFC00', '80m': '#E550E5', '60m': '#00008B', '40m': '#5959FF', '30m': '#62D962',
    '20m': '#F2C40C', '17m': '#F2F261', '15m': '#CCA166', '12m': '#B22222', '10m': '#FF69B4',
    '6m': '#FF0000', '4m': '#CC0044', '2m': '#FF1493', '70cm': '#999900', '23cm': '#5AE5E5', '13cm': '#94A3B8'
  };
  var BAND_ORDER = ['160m', '80m', '60m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', '6m', '2m', '70cm', '23cm', '13cm'];   // the bands the service accepts
  var MODE_ORDER = ['LQ8', 'LQ4', 'LQ2', 'LQ16'];
  var SVGNS = 'http://www.w3.org/2000/svg';

  // The bands the viewer chose to hide on the full map, kept in a cookie for a year (only the list of hidden bands).
  var BANDS_COOKIE = 'lq8live_hidden_bands';
  function readHiddenBands() {
    var out = {};
    try {
      var m = document.cookie.match(new RegExp('(?:^|; )' + BANDS_COOKIE + '=([^;]*)'));
      if (m) decodeURIComponent(m[1]).split(',').forEach(function (b) { if (BAND_ORDER.indexOf(b) >= 0) out[b] = 1; });
    } catch (e) {}
    return out;
  }
  function saveHiddenBands(hidden) {
    try {
      document.cookie = BANDS_COOKIE + '=' + encodeURIComponent(Object.keys(hidden).join(',')) +
        '; max-age=31536000; path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    } catch (e) {}
  }
  // Hint panels the viewer closed with their X (full map), kept in a cookie for a year; "Show hints" brings them back.
  // On a phone the panels cover most of the map, so there they are all closed until "Show hints" is pressed; that choice has
  // a cookie of its own. The LQ8 Day buoy is not a panel: it starts open everywhere, and is a dot only where the viewer made it one.
  var HINTS_COOKIE = 'lq8live_hidden_hints', PHONE_HINTS_COOKIE = 'lq8live_phone_hidden_hints';
  // the same words as in lqlive.css
  var PHONE = '(pointer: coarse) and (max-width: 760px), (pointer: coarse) and (max-height: 500px)';
  function readCookieList(name) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]).split(',').filter(function (x) { return x; }) : [];
    } catch (e) { return []; }
  }
  function writeCookieList(name, list) {
    try {
      document.cookie = name + '=' + encodeURIComponent(list.join(',')) +
        '; max-age=31536000; path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    } catch (e) {}
  }
  function hasCookie(name) { try { return new RegExp('(?:^|; )' + name + '=').test(document.cookie); } catch (e) { return false; } }
  // the DXpeditions panel is a hint too, but it is also hidden while there is no DXpedition to list
  var hintsClosed = [], dxListed = false, reapplyHints = null, hintsCookie = HINTS_COOKIE;
  function hintClosed(id) { return hintsClosed.indexOf(id) >= 0; }
  function setupHints() {
    var panels = document.querySelectorAll('[data-hint]');
    var show = document.querySelector('.lqlive-hints-show');
    var ids = Array.prototype.map.call(panels, function (p) { return p.getAttribute('data-hint'); }), all = ids.concat(DAY_ID);
    try { if (panels.length && window.matchMedia(PHONE).matches) hintsCookie = PHONE_HINTS_COOKIE; } catch (e) {}
    var closed = hintsClosed = hintsCookie === PHONE_HINTS_COOKIE && !hasCookie(hintsCookie) ? ids : readCookieList(hintsCookie);
    if (!panels.length) return;
    function apply() {
      hintsClosed = closed;
      var anyShown = false;
      for (var i = 0; i < panels.length; i++) {
        var id = panels[i].getAttribute('data-hint');
        panels[i].hidden = closed.indexOf(id) >= 0 || (id === 'dx' && !dxListed);
        if (!panels[i].hidden) anyShown = true;
      }
      // one button for all of them: "Hide hints" while any is shown, "Show hints" when all are closed
      if (show) {
        show.hidden = false;
        show.textContent = anyShown ? str('LIVE_HIDE_HINTS', 'Hide hints') : str('LIVE_SHOW_HINTS', 'Show hints');
      }
      document.documentElement.classList.add('lqhints');   // from here on the panels' own "hidden" counts (lqlive.css)
      try { window.dispatchEvent(new Event('resize')); } catch (e) {}   // the station tags keep off the panels shown
      var pre = document.getElementById('lqlive-hints-pre');   // the first-paint rule of the page's head
      if (pre) pre.parentNode.removeChild(pre);
    }
    Array.prototype.forEach.call(panels, function (p) {
      var x = h('button', 'lqlive-x', null, p);
      x.type = 'button';
      x.setAttribute('aria-label', str('LIVE_HIDE', 'Hide'));
      x.title = str('LIVE_HIDE', 'Hide');
      x.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2L10 10M10 2L2 10" ' +
        'stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
      x.addEventListener('click', function () {
        var id = p.getAttribute('data-hint');
        if (closed.indexOf(id) < 0) closed.push(id);
        writeCookieList(hintsCookie, closed);
        apply();
      });
    });
    if (show) show.addEventListener('click', function () {
      var anyShown = false;
      for (var i = 0; i < panels.length; i++) if (!panels[i].hidden) anyShown = true;
      closed = anyShown ? all.slice() : [];
      writeCookieList(hintsCookie, closed);
      apply();
    });
    reapplyHints = apply;
    apply();
  }
  // Full screen (top bar, rightmost): the button, Esc or the browser's Back leave it again
  function setupFullscreen() {
    var b = document.querySelector('.lqlive-fs'), de = document.documentElement;
    if (!b) return;
    var req = de.requestFullscreen || de.webkitRequestFullscreen, can = document.fullscreenEnabled || document.webkitFullscreenEnabled;
    if (!req || !can) return;   // e.g. Safari on iPhone: no page full screen, so no button
    function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement; }
    function exit() { var x = document.exitFullscreen || document.webkitExitFullscreen; if (x && fsEl()) x.call(document); }
    function label() {
      var on = !!fsEl(), t = on ? str('LIVE_EXIT_FULLSCREEN', 'Exit full screen') : str('LIVE_FULLSCREEN', 'Full screen');
      b.classList.toggle('on', on); document.body.classList.toggle('lqfs', on); b.title = t; b.setAttribute('aria-label', t); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    b.hidden = false; label();
    b.addEventListener('click', function () {
      if (fsEl()) { exit(); return; }
      try { var r = req.call(de); if (r && r.catch) r.catch(function () {}); } catch (e) {}
    });
    function changed() {
      if (fsEl()) {
        if (!(history.state && history.state.lqFs)) { try { history.pushState({ lqFs: 1 }, ''); } catch (e) {} }   // Back leaves full screen
      } else if (history.state && history.state.lqFs) {
        try { history.back(); } catch (e) {}   // left by the button or Esc: drop the entry Back would have used
      }
      label();
    }
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('webkitfullscreenchange', changed);
    window.addEventListener('popstate', function () { if (fsEl()) exit(); });
  }
  function bandColor(b) { return BAND_COLORS[b] || '#64748B'; }
  function textOn(hex) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#0F172A' : '#FFFFFF';
  }
  function el(name, attrs, parent) {
    var e = document.createElementNS(SVGNS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  // Translated strings: hidden <span data-i18n="KEY"> elements in the page (pre-rendered per language).
  function str(key, fallback) {
    var e = document.querySelector('#lqlive-strings [data-i18n="' + key + '"]');
    return e ? e.textContent : (fallback || key);
  }
  function gridCenter(g) {
    var lon = (g.charCodeAt(0) - 65) * 20 - 180 + (g.charCodeAt(2) - 48) * 2 + 1;
    var lat = (g.charCodeAt(1) - 65) * 10 - 90 + (g.charCodeAt(3) - 48) + 0.5;
    return { lon: lon, lat: lat };
  }
  // The feed's point for a station (lat/lon, LQ8-LIVE-POSITION-1) is used when it lies in the station's grid square.
  function inSquare(c, gc) {
    return typeof c.lat === 'number' && typeof c.lon === 'number' && isFinite(c.lat) && isFinite(c.lon) &&
      Math.abs(c.lon - gc.lon) <= 1.0001 && Math.abs(c.lat - gc.lat) <= 0.5001;
  }
  // Tag sizes (local units; the map multiplies them by its marker scale): a tag is the callsign over "LQ8 20m".
  var TAG_H = 29, COMPACT_H = 16;
  // LQLIVE-SAME-CALL-CLUSTER-1 (user 11-02): one station (one call at one point) on several bands / modes is ONE pin whose
  // tag lists every entry under the call, newest first ("R3WDU / LQ8 17m / LQ8 20m"); `rows` = those entries.
  var ROW_H = 12;
  function rowText(it) { return it.mode + ' ' + it.band; }
  function bandsText(rows) { return rows.map(function (r) { return r.band; }).join('/'); }
  function tagWidth(rows, compact, band) {
    var it = rows[0];
    if (compact) return 8 + (band ? it.call.length * 7.6 + 4 + bandsText(rows).length * 6.8 : it.call.length * 7.6);
    var w = it.call.length * 7.6;
    rows.forEach(function (r) { w = Math.max(w, rowText(r).length * 6.6); });
    return 10 + w;
  }
  function tagHeight(rows, compact) { return compact ? COMPACT_H : TAG_H + (rows.length - 1) * ROW_H; }
  // the tag's size: 1 = normal, never under 0.7; the one-line kind of a crowded map starts at 0.9
  function tagScale(compact, shrink) { return Math.max(0.7, (compact ? 0.9 : 1) * (shrink || 1)); }
  var TAG_SIZES = [1, 0.9, 0.8, 0.7];
  function stationKey(it) { return it.call + '@' + it.lon.toFixed(4) + ',' + it.lat.toFixed(4); }
  function box(l, t, w, hh) { return { l: l, t: t, r: l + w, b: t + hh }; }
  function overlaps(a, b, pad) { pad = pad || 0; return a.l < b.r + pad && b.l < a.r + pad && a.t < b.b + pad && b.t < a.b + pad; }
  function overlapArea(a, b) {
    var w = Math.min(a.r, b.r) - Math.max(a.l, b.l), hh = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return w > 0 && hh > 0 ? w * hh : 0;
  }
  function itemKey(it) { return it.call + '|' + it.band + '|' + it.mode; }
  function minutesAgo(ms, now) {
    var m = Math.floor((now - ms) / 60000);
    return m < 1 ? str('LIVE_JUST_NOW', 'just now') : str('LIVE_MIN_AGO', '{n} min ago').replace('{n}', String(m));
  }
  function freqText(hz) { return (hz / 1e6).toFixed(3) + ' MHz'; }
  // "1500 Hz · Seq 1" (as in the qFT8 app); the sequence only when the station's app sent it; null without an offset
  function txAudioText(it) {
    if (typeof it.offset_hz !== 'number') return null;
    return it.offset_hz + ' Hz' + (it.seq === 0 || it.seq === 1 ? ' \u00b7 Seq ' + it.seq : '');
  }
  var GRID_OK = /^[A-R]{2}[0-9]{2}$/, CALL_OK = /^[A-Z0-9/]{3,13}$/;

  // ---- DXpeditions -------------------------------------------------------------------------------------------------
  var DAY = 86400000;
  function utcDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }
  // optional "time": "HH:MM" (UTC) on the start day -> the countdown is exact to the minute
  function utcTime(s) { var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s || ''); return m ? (+m[1] * 60 + +m[2]) * 60000 : 0; }
  // -> null (ended / invalid) or {state:'on'|'soon', days, ms}
  // the end: "end_time" (HH:MM UTC) on the end day when given, else the end of that day
  function dxEnd(d) { var b = utcDay(d.end); return isNaN(b) ? NaN : b + (utcTime(d.end_time) || (d.end_time ? 0 : DAY)); }
  function dxStatus(d, now) {
    var a = utcDay(d.start), b = dxEnd(d);
    if (isNaN(a) || isNaN(b)) return null;
    if (now >= b) return null;
    a += utcTime(d.time);
    if (now >= a) return { state: 'on', days: 0, ms: 0 };
    var today = Math.floor(now / DAY) * DAY;   // calendar days, as before: 'tomorrow' = the next UTC day
    return { state: 'soon', days: Math.round((utcDay(d.start) - today) / DAY), ms: a - now, timed: !!utcTime(d.time) };
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  // the live countdown under the marker's call (ticks every second): hours can pass 24, no words to translate
  // ongoing: "active" (+ band) while the station is in the live data, else "idle"
  function dxNow(d) {
    return d.active ? str('LIVE_DX_ACTIVE', 'active') + (d.active.band ? ' \u00B7 ' + d.active.band : '') : str('LIVE_DX_IDLE', 'idle');
  }
  function dxClock(d, now) {
    var a = utcDay(d.start) + utcTime(d.time);
    if (isNaN(a) || now >= a) return dxNow(d);
    var sec = Math.ceil((a - now) / 1000), d = Math.floor(sec / 86400), hh = Math.floor(sec / 3600) % 24,
        mm = Math.floor(sec / 60) % 60, ss = sec % 60;
    var t = d > 0 ? d + 'd ' + hh + 'h' : hh > 0 ? hh + 'h ' + mm + 'm' : mm + 'm ' + ss + 's';   // 2d 5h / 14h 2m / 15m 9s
    return str('LIVE_DX_IN', 'in {t}').replace('{t}', t);
  }
  // the start as the viewer's own clock shows it, in the page's language (no strings of ours)
  function dxLocal(d) {
    var a = utcDay(d.start) + utcTime(d.time);
    if (isNaN(a)) return '';
    try {
      var o = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZoneName: 'short' };
      if (d.time) { o.hour = '2-digit'; o.minute = '2-digit'; }
      return new Date(a).toLocaleString(document.documentElement.lang || undefined, o);
    } catch (e) { return ''; }
  }
  function dxCounter(st) {
    if (st.state === 'on') return str('LIVE_DX_ON_AIR', 'on the air now');
    if (st.timed && st.ms < DAY) {   // a start time given, the last 24 h: hours and minutes, "T−05:12" (no words to translate)
      var min = Math.ceil(st.ms / 60000);
      return 'T\u2212' + two(Math.floor(min / 60)) + ':' + two(min % 60);
    }
    if (st.days <= 1) return str('LIVE_DX_TOMORROW', 'tomorrow');
    return str('LIVE_DX_DAYS', 'in {n} days').replace('{n}', String(st.days));
  }
  function validDx(d) {
    return d && typeof d.call === 'string' && CALL_OK.test(d.call) && typeof d.lat === 'number' && typeof d.lon === 'number' &&
      Math.abs(d.lat) <= 90 && Math.abs(d.lon) <= 180;
  }

  // ---- LQ8 Day: every Sunday 11:00-12:00 and 16:00-17:00 UTC -------------------------------------------------------
  // Pure functions between the two marks: tools/test_lq8_day.js runs exactly this text.
  // <lq8day>
  var DAY_ID = 'lq8day', DAY_MS = 86400000, WEEK_MS = 7 * DAY_MS, HOUR_MS = 3600000;
  var DAY_HOURS = [[11, 12], [16, 17]];
  // now (ms) -> the session on the air, or the next one. state: 'on' | 'soon' (last 15 minutes) | 'near' (under 24 h) |
  // 'far'; again: the next one is today's second; sunday: 00:00 UTC of that session's day; left: ms to its end / start.
  // UTC has no daylight saving, so a week is always 7 x 24 h (1970-01-04 was a Sunday).
  function lqDay(now) {
    var into = (((now - 3 * DAY_MS) % WEEK_MS) + WEEK_MS) % WEEK_MS, sunday = now - into;
    for (var i = 0; i <= DAY_HOURS.length; i++) {
      var s = i < DAY_HOURS.length ? DAY_HOURS[i] : DAY_HOURS[0], base = i < DAY_HOURS.length ? sunday : sunday + WEEK_MS;
      var a = base + s[0] * HOUR_MS, b = base + s[1] * HOUR_MS;
      if (now >= b) continue;
      var on = now >= a, left = (on ? b : a) - now;
      return { state: on ? 'on' : left <= 15 * 60000 ? 'soon' : left < DAY_MS ? 'near' : 'far', start: a, end: b, sunday: base,
        left: left, again: !on && i > 0 && i < DAY_HOURS.length };
    }
  }
  // "5 d 01:32:10", "01:32:10"; on the air, the time left: "42:10"
  function lqDayClock(st) {
    var sec = Math.ceil(st.left / 1000), d = Math.floor(sec / 86400);
    function n2(n) { return (n < 10 ? '0' : '') + n; }
    if (st.state === 'on') return n2(Math.floor(sec / 60)) + ':' + n2(sec % 60);
    return (d ? d + ' d ' : '') + n2(Math.floor(sec / 3600) % 24) + ':' + n2(Math.floor(sec / 60) % 60) + ':' + n2(sec % 60);
  }
  // A viewer's clock that is wrong by a minute or more is corrected with the time of the site's own answer (its Date header).
  function lqDaySkew(dateHeader, localMs, feedMs) {
    var d = Date.parse(dateHeader || '') - localMs, f = feedMs ? feedMs - localMs : NaN;
    // a reply out of a cache carries an old Date: the stations' feed is written anew every 30 seconds, so where it is
    // there it must agree, and a clock that agrees with the feed is right whatever the header says
    if (f === f && (f > -90000 && f < 30000 || Math.abs(f - d) >= 90000)) return 0;
    return Math.abs(d) >= 60000 ? d : 0;   // no header: NaN, no correction
  }
  // ... until that clock is put right while the page is open: it then jumps by just that much between two ticks
  function lqDaySkewKeep(skew, lastMs, localMs) { return skew && lastMs && Math.abs(localMs - lastMs - skew) < 30000 ? 0 : skew; }
  // an hour as the viewer's own clock shows it, with the weekday where it is not a Sunday there: "Mon 01:00-02:00"
  function lqDayRange(a, b, lang) {
    function f(ms) { var o = { hour: 'numeric', minute: '2-digit' }; try { return new Date(ms).toLocaleTimeString(lang, o); } catch (e) { return new Date(ms).toLocaleTimeString([], o); } }
    var d = new Date(a), wd = '';
    if (d.getDay() !== 0) { try { wd = d.toLocaleDateString(lang, { weekday: 'short' }) + ' '; } catch (e) {} }
    return wd + f(a) + '\u2013' + f(b);
  }
  // the calendar file: both hours, every Sunday, in UTC (the calendar shows them in local time, summer and winter)
  function lqDayIcs(now, about) {
    function t(ms) { return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, ''); }
    function esc(x) { return String(x).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'); }
    function fold(l) {   // at most 75 bytes a line, never inside a character
      var out = '', n = 0;
      Array.from(l).forEach(function (c) {
        var p = c.codePointAt(0), b = p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4;
        if (n + b > 75) { out += '\r\n '; n = 1; }
        out += c; n += b;
      });
      return out;
    }
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//lq8.org//LQ8 Day//EN', 'CALSCALE:GREGORIAN'], sun = now - (((now - 3 * DAY_MS) % WEEK_MS) + WEEK_MS) % WEEK_MS;
    DAY_HOURS.forEach(function (s) {
      var w = now >= sun + s[1] * HOUR_MS ? sun + WEEK_MS : sun;
      L.push('BEGIN:VEVENT', 'UID:lq8-day-' + s[0] + 'utc@lq8.org', 'DTSTAMP:' + t(now), 'DTSTART:' + t(w + s[0] * HOUR_MS), 'DTEND:' + t(w + s[1] * HOUR_MS),
        'RRULE:FREQ=WEEKLY;BYDAY=SU', 'SUMMARY:LQ8 Day', 'DESCRIPTION:' + esc(about), 'URL:https://lq8.org/live/', 'TRANSP:TRANSPARENT', 'END:VEVENT');
    });
    return L.concat('END:VCALENDAR').map(fold).join('\r\n') + '\r\n';
  }
  // </lq8day>
  var DAY_CHAT = 'https://t.me/lq8mode';
  // Where the buoy may float: a point in the open sea and the box of empty sea around it (degrees, from world.js). The first
  // one that is free in the DEFAULT view is used, so panning and zooming never move it.
  var DAY_SPOTS = [
    { lon: -13, lat: -27, l: -34, r: 8, t: 2, b: -60 },        // South Atlantic
    { lon: -118, lat: -32, l: -160, r: -82, t: -2, b: -60 },   // South Pacific
    { lon: -6, lat: -47, l: -34, r: 12, t: -36, b: -62 },      // South Atlantic, further down: a phone held upright
    { lon: -32, lat: 27, l: -48, r: -19, t: 36, b: 18 },       // North Atlantic
    { lon: 84, lat: -27, l: 60, r: 110, t: -10, b: -60 },      // South Indian Ocean
    { lon: -154, lat: 38, l: -180, r: -127, t: 50, b: 24 }     // North Pacific
  ];

  // ---- DXCC entity of a station (dxcc.js; its tables, dxcc_data.js, are loaded on the first popup) ------------------
  var dxccState = 0;   // 0 = not loaded, 1 = loading, 2 = ready
  function dxccOf(call, map, kind, idx) {
    var api = window.LqDxcc;
    if (!api) return null;
    if (dxccState === 2) return api.resolve(call);
    if (dxccState === 0) {
      dxccState = 1;
      var sc = document.createElement('script');
      try { sc.src = new URL('dxcc_data.js', SCRIPT_SRC || location.href).href; } catch (e) { dxccState = 0; return null; }
      sc.onload = function () {
        if (!window.LQ_DXCC_DATA) { dxccState = 0; return; }
        api.load(window.LQ_DXCC_DATA);
        dxccState = 2;
        // the popup still open for this station gets its entity rows now
        if (map.popKey === kind + idx && !map.pop.hidden) map.showPop(kind, idx, map.pinned);
      };
      sc.onerror = function () { dxccState = 0; };
      document.head.appendChild(sc);
    }
    return null;
  }

  // ---- the map -----------------------------------------------------------------------------------------------------
  function LiveMap(root, opts) {
    this.root = root;
    this.mini = !!opts.mini;
    this.href = opts.href || '';
    this.items = [];
    this.dx = [];
    this.hiddenBands = {};
    this.focusBand = null;
    this.hiddenModes = {};
    this.st = { zoom: 1, minZoom: 1, maxZoom: 40, offsetX: 0, offsetY: 0 };
    this.pointers = {};
    this.theme = THEMES[readTheme()];
    this.build();
  }

  LiveMap.prototype.build = function () {
    var self = this;
    this.root.classList.add('lqmap');
    // Two pictures on top of each other, both drawn a good way beyond the edges of the view: the land, and what stands on it.
    // A gesture only slides (or scales) them; under them a small, coarse world for what a long gesture uncovers.
    this.view = h('div', 'lqmap-view', null, this.root);
    this.view.style.cssText = 'position:absolute;left:0;right:0;top:0;bottom:0';   // here, not only in lqlive.css: the browser may have kept an old copy
    this.back = h('canvas', 'lqmap-back', null, this.view);
    this.back.hidden = true;
    // each in a box of its own, and it is the box that moves: a transform on the <svg> itself makes the browser lay out every
    // text in it again and paint it all, for every frame
    this.geoBox = h('div', 'lqmap-layer', null, this.view);
    this.markBox = h('div', 'lqmap-layer', null, this.view);
    this.geoBox.style.cssText = this.markBox.style.cssText = 'position:absolute;direction:ltr';
    this.geoSvg = el('svg', { 'class': 'lqmap-svg', 'aria-hidden': 'true', preserveAspectRatio: 'none' }, this.geoBox);
    this.svg = el('svg', { 'class': 'lqmap-svg', role: 'img', 'aria-label': str('LIVE_TITLE', 'LQ8 live map'), preserveAspectRatio: 'none' }, this.markBox);
    // both kept ready to slide where fingers are; with a mouse only while they move (always, it would cost the text on a
    // computer screen its fine smoothing)
    this.still = '';   // the transform at rest
    try { if (!this.mini && window.matchMedia('(any-pointer: coarse)').matches) this.still = 'translate3d(0px,0px,0px)'; } catch (e) {}
    if (this.still) this.geoBox.style.willChange = this.markBox.style.willChange = 'transform';
    this.geoBox.style.transform = this.markBox.style.transform = this.still;
    // focusing a marker beyond the edge must not scroll the view
    this.view.addEventListener('scroll', function () { self.view.scrollLeft = self.view.scrollTop = 0; });
    this.oceanRect = el('rect', {}, this.geoSvg);
    var defs = el('defs', {}, this.geoSvg);
    var tile = el('g', { id: 'lqtile' + Math.random().toString(36).slice(2) }, defs);
    // Maidenhead fields (20 x 10 degrees)
    var gd = '';
    for (var x = 0; x <= 360; x += 20) gd += 'M' + x + ',0V180';
    for (var y = 0; y <= 180; y += 10) gd += 'M0,' + y + 'H360';
    // land, coast and borders (world.js: one Natural Earth source, so the borders meet the coast); the finer levels
    // in map/ (updateGeo) replace them once the full map is zoomed in
    var md = window.LQ8_MAP || {};
    this.allGeo = []; this.cellEls = {};
    this.geo = el('g', { transform: 'scale(' + (1 / (md.q || 1)) + ')' }, tile);
    this.geoPaths(this.geo, md);
    this.levelG = LEVELS.map(function () { return el('g', { display: 'none' }, tile); });
    this.pGrid = el('path', { d: gd, fill: 'none', 'stroke-width': 0.6, 'vector-effect': 'non-scaling-stroke' }, tile);
    this.applyTheme(this.theme);
    this.world = el('g', {}, this.geoSvg);
    this.worldCopies = [];
    for (var k = -2; k <= 2; k++) this.worldCopies.push(el('use', { href: '#' + tile.id, x: k * 360, y: 0 }, this.world));
    this.names = el('g', { 'class': 'lqmap-names' }, this.svg);
    this.gDay = el('g', {}, this.svg);   // the LQ8 Day buoy: under every station and DXpedition
    this.marks = el('g', {}, this.svg);
    this.gDx = el('g', {}, this.marks);
    this.gLead = el('g', {}, this.marks);
    this.gPin = el('g', {}, this.marks);
    this.gTag = el('g', {}, this.marks);
    this.live = {};
    this.pop = h('div', 'lqmap-pop', null, this.root);
    this.pop.hidden = true;
    this.dayOff = 0; this.dayEls = {}; this.dayCount = 0;
    window.addEventListener('resize', function () { self.render(); });
    if (!this.mini) this.bindPanZoom();
    else if (this.href) {
      // the small map on the main page: a click anywhere opens the full live map
      this.view.classList.add('lqmap-link');
      this.view.addEventListener('click', function () { location.href = self.href; });
    }
    this.render();
  };

  LiveMap.prototype.applyTheme = function (t) {
    this.theme = t;
    this.root.style.background = t.ocean;
    this.root.style.setProperty('--lq-name', t.nameFill);
    this.root.style.setProperty('--lq-halo', t.nameHalo);
    this.oceanRect.setAttribute('fill', t.ocean);
    this.allGeo.forEach(function (ps) {
      ps.fill.setAttribute('fill', t.land); ps.land.setAttribute('fill', t.land); ps.land.setAttribute('stroke', t.coast);
      ps.coast.setAttribute('stroke', t.coast); ps.borders.setAttribute('stroke', t.border);
    });
    this.pGrid.setAttribute('stroke', t.grid);
    this.root.style.setProperty('--lq-day', t.day);
    this.coarse = null;
    if (this.W) this.render();
  };
  // Finer map levels (map/<level>/<col>_<row>.json, built from the same Natural Earth source): once the full map is zoomed
  // in, only the cells on screen (and the ring around them) are fetched; a level is shown when every cell on screen has
  // arrived, the coarser one until then. Cells that are all sea have no file (404 = empty).
  var LEVELS = [{ z: 2.5, dir: 'm1', cell: 30 }, { z: 8, dir: 'm2', cell: 10 }];
  var cellCache = {};   // 'm1/3_2' -> null (loading) | false (empty / failed) | data (shared by every map on the page)
  LiveMap.prototype.cellRange = function (lv, margin) {
    var s = this.scale(), cell = lv.cell, out = [];
    var lonA = (0 - this.W / 2 - this.st.offsetX) / s, lonB = (this.W - this.W / 2 - this.st.offsetX) / s;
    var latA = (this.H / 2 + this.st.offsetY) / s, latB = (this.H / 2 + this.st.offsetY - this.H) / s;
    if (margin) margin = Math.max(margin, Math.ceil(this.MX / (cell * s)));   // the picture reaches MX beyond the edges
    var c0 = Math.floor((lonA + 180) / cell) - margin, c1 = Math.floor((lonB + 180) / cell) + margin;
    var r0 = Math.max(0, Math.floor((90 - latA) / cell) - margin), r1 = Math.min(180 / cell - 1, Math.floor((90 - latB) / cell) + margin);
    var nc = 360 / cell;
    for (var c = c0; c <= c1 && c - c0 < nc; c++)
      for (var r = r0; r <= r1; r++) out.push(lv.dir + '/' + (((c % nc) + nc) % nc) + '_' + r);
    return out;
  };
  LiveMap.prototype.updateGeo = function () {
    if (this.mini) return;
    var self = this, want = -1;
    for (var i = 0; i < LEVELS.length; i++) if (this.st.zoom >= LEVELS[i].z) want = i;
    var show = -1;
    if (want >= 0) {
      this.cellRange(LEVELS[want], 1).forEach(function (id) { self.loadCell(id); });
      for (var l = want; l >= 0 && show < 0; l--) {
        var ok = this.cellRange(LEVELS[l], 0).every(function (id) { return cellCache[id] !== undefined && cellCache[id] !== null; });
        if (ok) show = l;
      }
    }
    for (var k = 0; k < LEVELS.length; k++) {
      var g = this.levelG[k];
      if (k === show) {
        this.cellRange(LEVELS[k], 1).forEach(function (id) { self.drawCell(g, id); });
        showGeo(g, true);
      } else showGeo(g, false);
    }
    showGeo(this.geo, show < 0);
  };
  // written only when it changes: every change in the tile makes the browser build the land anew for each copy of the world
  function showGeo(g, on) {
    if ((g.getAttribute('display') !== 'none') === on) return;
    if (on) g.removeAttribute('display'); else g.setAttribute('display', 'none');
  }
  function cellExists(id) {
    var md = window.LQ8_MAP, lv = id.split('/');
    if (!md || !md.cells || typeof md.cells[lv[0]] !== 'string') return true;
    return (' ' + md.cells[lv[0]] + ' ').indexOf(' ' + lv[1] + ' ') >= 0;
  }
  LiveMap.prototype.loadCell = function (id) {
    if (cellCache[id] !== undefined) return;
    if (!cellExists(id)) { cellCache[id] = false; return; }   // all sea: nothing to fetch
    cellCache[id] = null;
    var self = this, url;
    try { url = new URL('map/' + id + '.json', SCRIPT_SRC || location.href).href; } catch (e) { cellCache[id] = false; return; }
    fetch(url).then(function (r) { return r.ok ? r.json() : false; }).then(function (j) {
      cellCache[id] = j && j.q ? j : false;
    }).catch(function () { cellCache[id] = false; }).then(function () {
      if (!self.geoPending) {   // one redraw for a burst of cells
        self.geoPending = true;
        requestAnimationFrame(function () { self.geoPending = false; if (!self.gesturing) self.updateGeo(); });   // else render() at its end
      }
    });
  };
  LiveMap.prototype.drawCell = function (g, id) {
    var d = cellCache[id];
    if (!d || this.cellEls[id]) return;
    var cg = el('g', { transform: 'scale(' + (1 / d.q) + ')' }, g);
    this.cellEls[id] = cg;
    this.geoPaths(cg, d);
  };
  // the four paths of a map piece (world.js or one cell), coloured by the theme
  LiveMap.prototype.geoPaths = function (g, d) {
    var t = this.theme, ps = {
      fill: el('path', { d: d.fill || '', fill: t.land, stroke: 'none' }, g),
      land: el('path', { d: d.land || '', fill: t.land, stroke: t.coast, 'stroke-width': 1.35, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }, g),
      coast: el('path', { d: d.coast || '', fill: 'none', stroke: t.coast, 'stroke-width': 1.35, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }, g),
      borders: el('path', { d: d.borders || '', fill: 'none', stroke: t.border, 'stroke-width': 1.0, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }, g)
    };
    this.allGeo.push(ps);
    return ps;
  };

  // qFT8 web remote: getMapScale / geoToScreen / clampOffsets. Zoom 1 fills the window; a tall phone screen pans sideways.
  LiveMap.prototype.scale = function () {
    // the full map always fills the height (it never shows space above the pole or below Antarctica); sideways it wraps
    var base = this.mini ? this.W / 360.0 : Math.max(this.H / 180.0, this.W / 360.0);
    return base * this.st.zoom;
  };
  LiveMap.prototype.toScreen = function (lon, lat) {
    var s = this.scale();
    return { x: this.W / 2 + this.st.offsetX + lon * s, y: this.H / 2 + this.st.offsetY - lat * s };
  };
  // keepWorld: during a gesture the map does not jump back by a whole world
  LiveMap.prototype.clamp = function (keepWorld) {
    var st = this.st;
    st.zoom = Math.max(st.minZoom, Math.min(st.maxZoom, st.zoom));
    var s = this.scale();
    var maxY = Math.max(0, 90 * s - this.H / 2);
    st.offsetY = Math.max(-maxY, Math.min(maxY, st.offsetY));
    var worldW = 360 * s;
    if (worldW > 0 && !keepWorld) st.offsetX = ((st.offsetX % worldW) + worldW * 1.5) % worldW - worldW * 0.5;
  };
  LiveMap.prototype.zoomAt = function (sx, sy, factor, live) {
    var st = this.st, old = this.scale();
    st.zoom = Math.max(st.minZoom, Math.min(st.maxZoom, st.zoom * factor));
    var f = this.scale() / old;
    st.offsetX = (sx - this.W / 2) * (1 - f) + st.offsetX * f;
    st.offsetY = (sy - this.H / 2) * (1 - f) + st.offsetY * f;
    this.clamp(live);
    if (live) this.moveLater(); else this.render();
  };
  // LQ8-SITE-DRAG-PERF-1: during a drag, a pinch or a burst of wheel steps the pictures already drawn only slide or scale,
  // once per displayed frame (moveFrame), which the browser does without painting them again. Everything else -- the tags,
  // the country names, the finer map, new data -- is done once, a moment after the last finger is up (settle -> render):
  // painting the vector map again for every move put the picture 60-90 ms behind the finger on a fast phone.
  var SETTLE_MS = 140;
  LiveMap.prototype.moveLater = function () {
    var self = this;
    if (!this.gesturing) { this.gesturing = true; this.vis = this.visibleItems(); this.view.classList.add('lqmap-moving'); }
    this.movedAt = Date.now();
    if (!this.rafId) this.rafId = requestAnimationFrame(function (ts) { self.rafId = 0; if (self.gesturing) self.moveFrame(ts); });
  };
  LiveMap.prototype.settle = function (ms) {
    var self = this;
    clearTimeout(this.settleTimer);
    this.settleTimer = this.gesturing ? setTimeout(function () { self.settleTimer = 0; self.endGesture(); }, ms) : 0;
  };
  LiveMap.prototype.endGesture = function () { if (this.gesturing) this.render(); };
  LiveMap.prototype.stopMoving = function () {
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = 0; }
    clearTimeout(this.settleTimer); this.settleTimer = 0;
    if (!this.gesturing) return;
    this.gesturing = this.scaled = false; this.lastTs = this.late = 0;
    this.view.classList.remove('lqmap-moving');
    this.geoBox.style.transform = this.markBox.style.transform = this.still;
    this.back.hidden = true;
  };
  // the size of the two pictures: the view and a margin around it
  LiveMap.prototype.sizeLayers = function () {
    var mx = this.mini ? 0 : Math.round(Math.min(240, this.W * 0.5)), my = this.mini ? 0 : Math.round(Math.min(240, this.H * 0.4));
    var key = [this.W, this.H, mx, my].join();
    if (this.sizeKey === key) return;
    this.sizeKey = key; this.MX = mx; this.MY = my;
    var w = this.W + 2 * mx, hh = this.H + 2 * my;
    [this.geoSvg, this.svg].forEach(function (g) {
      g.setAttribute('viewBox', -mx + ' ' + -my + ' ' + w + ' ' + hh);
      g = g.parentNode;
      g.style.left = -mx + 'px'; g.style.top = -my + 'px'; g.style.width = w + 'px'; g.style.height = hh + 'px';
      g.style.transformOrigin = mx + 'px ' + my + 'px';
    });
    var o = { x: -mx, y: -my, width: w, height: hh };
    for (var k in o) this.oceanRect.setAttribute(k, o[k]);
  };
  // the world map's transform; the copies of the world that are out of the picture are not drawn (each costs a full layout
  // of the map's paths whenever the zoom changes)
  LiveMap.prototype.placeWorld = function () {
    var s = this.scale();
    var tx = this.W / 2 + this.st.offsetX - 180 * s, ty = this.H / 2 + this.st.offsetY - 90 * s;
    this.drawn = this.placed = { s: s, x: this.st.offsetX, y: this.st.offsetY };   // what the pictures show; a gesture moves them from here
    this.world.setAttribute('transform', 'translate(' + tx + ',' + ty + ') scale(' + s + ')');
    for (var i = 0; i < this.worldCopies.length; i++) {
      var x0 = tx + (i - 2) * 360 * s, on = x0 < this.W + this.MX && x0 + 360 * s > -this.MX, u = this.worldCopies[i];
      if (u._on !== on) { u._on = on; if (on) u.removeAttribute('display'); else u.setAttribute('display', 'none'); }
    }
  };
  // where a point stands in the markers' picture (this.placed: the view it was placed for)
  LiveMap.prototype.inPicture = function (lon, lat, k) {
    var B = this.placed;
    return { x: this.W / 2 + B.x + (lon + 360 * k) * B.s, y: this.H / 2 + B.y - lat * B.s, k: k };
  };
  // the transform that brings a picture made for the view B to where the map is now
  LiveMap.prototype.slide = function (B) {
    var st = this.st, W = this.W, H = this.H, f = this.scale() / B.s;
    var x = W / 2 + st.offsetX - (W / 2 + B.x) * f, y = H / 2 + st.offsetY - (H / 2 + B.y) * f;
    if (f === 1) { var px = window.devicePixelRatio || 1; x = Math.round(x * px) / px; y = Math.round(y * px) / px; }   // stays sharp
    return { x: x, y: y, f: f, css: 'translate3d(' + x + 'px,' + y + 'px,0)' + (f === 1 ? '' : ' scale(' + f + ')') };
  };
  LiveMap.prototype.moveFrame = function (ts) {
    this.fadeNew = false;   // pan and zoom never fade
    this.clamp(true);
    var p = this.slide(this.drawn), f = p.f, self = this, W = this.W, H = this.H;
    this.geoBox.style.transform = p.css;
    this.uncovered = p.x - this.MX * f > 0 || p.x + (W + this.MX) * f < W || p.y - this.MY * f > 0 || p.y + (H + this.MY) * f < H;
    if (this.uncovered) this.drawBack(); else if (!this.back.hidden) this.back.hidden = true;
    // The zoom changes: pins, tags and names keep their size, so each one is put in its new place. A device too slow to paint
    // them all for every frame scales them with the land and does it only when they have grown or shrunk a good deal.
    if (f !== 1) this.scaled = true;
    if (this.scaled && !this.lazy) {
      if (this.lastTs && ts - this.lastTs < 1000) this.late = 0.7 * (this.late || 0) + 0.3 * (ts - this.lastTs);
      this.lastTs = ts;
      if (this.late > 24) this.lazy = true;
    }
    var m = this.slide(this.placed);
    if (this.scaled && (!this.lazy || m.f > 1.6 || m.f < 0.62)) {
      this.placed = { s: this.scale(), x: this.st.offsetX, y: this.st.offsetY };
      this.markBox.style.transform = this.still;
      var shift = function (e) {
        var a = e._at, q = self.inPicture(a.lon, a.lat, a.k);
        e.setAttribute('transform', 'translate(' + (q.x - a.x).toFixed(1) + ',' + (q.y - a.y).toFixed(1) + ')' + (e._tf ? ' ' + e._tf : ''));
      };
      for (var key in this.live) if (this.live[key]._at) shift(this.live[key]);
      (this.nameEls || []).forEach(shift);
    } else this.markBox.style.transform = m.css;
    // a station or DXpedition copy that comes into view gets its pin / diamond now, its tag when the gesture ends
    var sc = 1.45, vis = this.vis;
    for (var d = 0; d < this.dx.length; d++) {
      var cd = this.copies(this.dx[d].lon, this.dx[d].lat);
      for (var c = 0; c < cd.length; c++) if (!this.live['d' + this.dx[d].call + '#' + cd[c].k])
        this.drawDx(this.inPicture(this.dx[d].lon, this.dx[d].lat, cd[c].k), this.dx[d], d, sc);
    }
    for (var j = 0; j < vis.length; j++) {
      var ps = this.copies(vis[j].lon, vis[j].lat);
      for (var q = 0; q < ps.length; q++) {
        var id = itemKey(vis[j]) + '#' + ps[q].k;
        if (this.live['p' + id] || (this.hiddenPins && this.hiddenPins[id])) continue;
        var at = this.inPicture(vis[j].lon, vis[j].lat, ps[q].k);
        this.drawPinOnly({ it: vis[j], key: id, k: at.k, x: at.x, y: at.y }, sc);
      }
    }
    this.moveDay();
    if (this.popKey) this.placePop();
  };
  // the coarse world under the two pictures, for the edges a long drag or zooming out uncovers before the next full drawing
  LiveMap.prototype.drawBack = function () {
    var c = this.back, w = Math.ceil(this.W), hh = Math.ceil(this.H), img = this.coarseWorld(), s = this.scale();
    if (!img) return;
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    var g = c.getContext('2d'), x = this.W / 2 + this.st.offsetX - 180 * s, y = this.H / 2 + this.st.offsetY - 90 * s, ww = 360 * s;
    x -= Math.ceil(x / ww) * ww;
    g.fillStyle = this.theme.ocean; g.fillRect(0, 0, w, hh);
    for (; x < w; x += ww) g.drawImage(img, x, y, ww, 180 * s);
    c.hidden = false;
  };
  LiveMap.prototype.coarseWorld = function () {
    var md = window.LQ8_MAP, t = this.theme, k = 4;   // 1440 x 720
    if (this.coarse || !md || !window.Path2D) return this.coarse;
    var c = document.createElement('canvas'), g = c.getContext('2d'), q = k / (md.q || 1);
    c.width = 360 * k; c.height = 180 * k;
    g.fillStyle = t.ocean; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(q, 0, 0, q, 0, 0); g.lineJoin = 'round'; g.lineWidth = 1 / q; g.fillStyle = t.land;
    if (md.fill) g.fill(new Path2D(md.fill));
    if (md.land) { var l = new Path2D(md.land); g.fill(l); g.strokeStyle = t.coast; g.stroke(l); }
    [[md.coast, t.coast], [md.borders, t.border]].forEach(function (p) { if (p[0]) { g.strokeStyle = p[1]; g.stroke(new Path2D(p[0])); } });
    return this.coarse = c;
  };
  LiveMap.prototype.reset = function () {
    this.st.zoom = 1; this.st.offsetX = 0; this.st.offsetY = 0;
    this.hidePop(); this.closeDay();
    this.render();
  };

  LiveMap.prototype.bindPanZoom = function () {
    var self = this, svg = this.view, drag = null, pinch = 0, mid = null, rect = null;
    svg.style.touchAction = 'none';
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = svg.getBoundingClientRect();
      self.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.25 : 0.8, true);
      self.settle(150);   // the layout once the wheel stops
    }, { passive: false });
    svg.addEventListener('pointerdown', function (e) {
      clearTimeout(self.settleTimer);   // the next swipe goes on from here
      self.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(self.pointers);
      if (ids.length === 1) drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, target: e.target };
      else if (ids.length === 2) {
        drag = null;
        var a = self.pointers[ids[0]], b = self.pointers[ids[1]];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        rect = svg.getBoundingClientRect();
      }
      try { svg.setPointerCapture(e.pointerId); } catch (x) {}
    });
    svg.addEventListener('pointermove', function (e) {
      if (!self.pointers[e.pointerId]) return;
      self.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(self.pointers);
      if (ids.length === 2 && pinch > 0) {
        var a = self.pointers[ids[0]], b = self.pointers[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        self.st.offsetX += mx - mid.x; self.st.offsetY += my - mid.y;   // the place under the fingers goes with them
        mid = { x: mx, y: my };
        self.zoomAt(mx - rect.left, my - rect.top, Math.max(1, d) / pinch, true);
        pinch = Math.max(1, d);
      } else if (drag) {
        self.st.offsetX += e.clientX - drag.x;
        self.st.offsetY += e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY;
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) >= 6) { if (e.pointerType === 'mouse') svg.classList.add('dragging'); if (self.popKey) self.hidePop(); self.closeDay(); }
        self.moveLater();
      }
    });
    function up(e) {
      if (!self.pointers[e.pointerId]) return;
      delete self.pointers[e.pointerId];
      if (Object.keys(self.pointers).length < 2) pinch = 0;
      svg.classList.remove('dragging');
      if (drag && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) {
        var m = drag.target && drag.target.closest ? drag.target.closest('[data-idx]') : null;
        var day = drag.target && drag.target.closest && drag.target.closest('[data-day]') && !self.dayCard;
        self.closeDay();
        if (day) { self.hidePop(); self.openDay(); }
        else if (m && m.getAttribute('data-kind') === 'cl') self.tapCluster(+m.getAttribute('data-idx'));
        else if (m) self.showPop(m.getAttribute('data-kind'), +m.getAttribute('data-idx'), true);
        else self.hidePop();
      }
      drag = null;
      // nothing moves once a finger is up (the other finger of a pinch does not pan)
      self.settle(self.uncovered || Math.abs(self.st.offsetX) > 180 * self.scale() ? 0 : SETTLE_MS);
    }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('lostpointercapture', up);
    // hovering is the mouse's: after a tap the browser also sends mouse events, which opened the box of whatever had come
    // under the finger
    var byTouch = false;
    svg.addEventListener('pointerover', function (e) { byTouch = e.pointerType === 'touch'; }, true);
    svg.addEventListener('mouseover', function (e) {
      var m = e.target.closest ? e.target.closest('[data-idx]') : null;
      if (m && !byTouch && !self.pinned && e.buttons === 0) self.showPop(m.getAttribute('data-kind'), +m.getAttribute('data-idx'), false);
    });
    svg.addEventListener('mouseout', function (e) {
      var m = e.target.closest ? e.target.closest('[data-idx]') : null;
      if (m && !byTouch && !self.pinned) self.hidePop();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { self.hidePop(); self.closeDay(); } });
    this.gDay.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (self.dayCard) self.closeDay(); else { self.hidePop(); self.openDay(); self.dayCard.focus(); }
    });
  };

  LiveMap.prototype.visibleItems = function () {
    var self = this;
    return this.items.filter(function (it) { return (!self.focusBand || it.band === self.focusBand) && !self.hiddenModes[it.mode]; });
  };

  // The viewer's own place (browser geolocation), drawn like the qFT8 app's own station: a white reticle with a
  // dark backing (cross, ring, centre dot). Nothing is drawn unless the browser gave a position.
  LiveMap.prototype.drawMe = function () {
    if (!this.me) return;
    var cs = this.copies(this.me.lon, this.me.lat);
    for (var i = 0; i < cs.length; i++) {
      var g = this.keyed(this.gPin, 'me#' + cs[i].k, { transform: 'translate(' + cs[i].x.toFixed(1) + ',' + cs[i].y.toFixed(1) + ')' }, { lon: this.me.lon, lat: this.me.lat, k: cs[i].k, x: cs[i].x, y: cs[i].y });
      g.setAttribute('pointer-events', 'none');
      g.removeAttribute('class'); this.fadeQueue = null;   // drawn after the sweep: never left in a fade state
      el('circle', { r: 12, fill: 'rgba(0,0,0,0.47)' }, g);
      [['#000', 3.2], ['#fff', 1.2]].forEach(function (c) {
        el('path', { d: 'M-13,0H13M0,-13V13', stroke: c[0], 'stroke-width': c[1], fill: 'none' }, g);
        el('circle', { r: 7.5, stroke: c[0], 'stroke-width': c[1], fill: 'none' }, g);
      });
      el('circle', { r: 3.5, fill: '#fff', stroke: '#000', 'stroke-width': 1.5 }, g);
    }
  };

  // LQ8-SITE-FADE-HIDDEN-1: no fading while the tab is in the background, nor on the first draw after it comes back --
  // the browser holds the page's timers and animations while hidden, so a fade would only start on return, for
  // stations that left long ago. They appear / leave at once instead.
  var pageWasHidden = false;
  document.addEventListener('visibilitychange', function () { if (document.hidden) pageWasHidden = true; });
  LiveMap.prototype.render = function (fade) {
    var away = document.hidden || pageWasHidden;
    if (!document.hidden) pageWasHidden = false;
    this.fadeNew = !!fade && !away;
    var self = this;
    this.stopMoving();
    this.uncovered = false;
    var r = this.root.getBoundingClientRect();
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.clamp();
    this.sizeLayers();
    this.placeWorld();
    this.updateGeo();
    this.drawMarks();
    this.drawDay();
    this.drawMe();
    this.drawNames();   // after the markers: a name keeps off their tags (it is still drawn underneath them)
    if (this.popKey) this.placePop();
    if (!this.mini && !this.coarse) {   // the coarse world: made in a quiet moment, not in the first gesture that needs it
      clearTimeout(this.coarseTimer);
      this.coarseTimer = setTimeout(function () { if (!self.gesturing) self.coarseWorld(); }, 1200);
    }
    var next = this.afterMove;
    this.afterMove = null;
    if (next) next();   // the data that came in during the gesture
  };

  // Every copy of a point that is on screen (the map repeats sideways).
  LiveMap.prototype.copies = function (lon, lat) {
    var p = this.toScreen(lon, lat), w = 360 * this.scale(), out = [];
    for (var k = -2; k <= 2; k++) {
      var x = p.x + k * w;
      if (x > -60 && x < this.W + 60) out.push({ x: x, y: p.y, k: k });
    }
    return out;
  };

  // Country names on the full map once zoomed in (the same zoom 1.8 as the app's world map), in the page's language:
  // countries.js gives each its ISO 3166 code, the browser names it (Intl.DisplayNames); English where it cannot
  // (LQ8-SITE-COUNTRY-NAMES-1). Bigger countries first; a name that would cover another is left out until zoomed in.
  var NAMES_MIN_ZOOM = 1.8, regionNames = null;
  function countryName(row) {
    if (regionNames === null) {
      regionNames = false;
      var lang = (document.documentElement.lang || 'en').toLowerCase();
      try {
        if (lang !== 'en' && Intl.DisplayNames && Intl.DisplayNames.supportedLocalesOf([lang]).length)
          regionNames = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' });
      } catch (e) { regionNames = false; }
      countryName.lang = lang;
    }
    if (countryName.lang === 'en') return row[1];
    if (!row[0]) return null;   // a region with no code of its own (e.g. Corsica): only on the English page
    if (!regionNames) return row[1];
    var n = null;
    try { n = regionNames.of(row[0]); } catch (e) {}
    return n || row[1];
  }
  // about how wide a text is at 14 px (wide scripts count double)
  function textWidth(t, per) {
    var w = 0;
    for (var i = 0; i < t.length; i++) w += t.charCodeAt(i) >= 0x2E80 ? per * 1.9 : per;
    return w;
  }
  LiveMap.prototype.drawNames = function () {
    var g = this.names;
    while (g.firstChild) g.removeChild(g.firstChild);
    this.nameEls = [];
    var list = window.LQ8_COUNTRY_NAMES;
    if (this.mini || !list || this.st.zoom < NAMES_MIN_ZOOM) return;
    // rank: Natural Earth's label zoom; our zoom 1 shows the world, about their zoom 2
    var maxRank = 2.6 + Math.log(this.st.zoom) / Math.LN2, taken = (this.markBoxes || []).slice();
    for (var i = 0; i < list.length; i++) {
      if (list[i][4] > maxRank) continue;
      var cs = this.copies(list[i][2], list[i][3]);
      for (var c = 0; c < cs.length; c++) {
        if (cs[c].y < -20 || cs[c].y > this.H + 20 || cs[c].x < -150 || cs[c].x > this.W + 150) continue;
        var name = list[i]._n !== undefined ? list[i]._n : (list[i]._n = countryName(list[i]));
        if (!name) continue;
        var w = textWidth(name, 7.6) + 6, b = { l: cs[c].x - w / 2, r: cs[c].x + w / 2, t: cs[c].y - 10, b: cs[c].y + 10 }, hit = false;
        for (var k = 0; k < taken.length && !hit; k++) hit = overlaps(b, taken[k]);
        if (hit) continue;
        taken.push(b);
        var t = el('text', { x: cs[c].x.toFixed(1), y: cs[c].y.toFixed(1), 'text-anchor': 'middle', 'class': 'lqmap-country' }, g);
        t.textContent = name;
        t._at = { lon: list[i][2], lat: list[i][3], k: cs[c].k, x: cs[c].x, y: cs[c].y }; t._tf = '';
        this.nameEls.push(t);
      }
    }
  };

  // ---- markers: stations (pin + tag) and DXpeditions -------------------------------------------------------------
  // Every marker is a keyed group that lives across redraws: pan and zoom only move it; a station or DXpedition that
  // arrives or leaves with new data fades in / out over a second (LQ8-SITE-FADE-1).
  var FADE_MS = 1000;
  function reducedMotion() {
    try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  // at: the point the group moves with during a gesture (lon / lat, the copy k and where it was on screen when drawn)
  LiveMap.prototype.keyed = function (layer, key, attrs, at) {
    var e = this.live[key];
    if (!e || e._leaving || e.parentNode !== layer) {
      if (e && e.parentNode && !e._leaving) e.parentNode.removeChild(e);
      e = el('g', { 'data-k': key }, layer);
      this.live[key] = e;
      if (this.fadeNew && !reducedMotion()) {
        e.setAttribute('class', 'lqf lqf-hide');
        (this.fadeQueue = this.fadeQueue || []).push(e);
      }
    } else while (e.firstChild) e.removeChild(e.firstChild);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (!attrs.transform) e.removeAttribute('transform');
    e._tf = attrs.transform || '';
    e._at = at || null;
    e._gen = this.gen;
    return e;
  };
  // after a draw: the groups not drawn this time leave (fading out when the data changed, at once on pan / zoom)
  LiveMap.prototype.sweep = function () {
    var self = this, fade = this.fadeNew && !reducedMotion();
    Object.keys(this.live).forEach(function (key) {
      var e = self.live[key];
      if (e._gen === self.gen) return;
      delete self.live[key];
      if (fade && !e._leaving && e.parentNode) {
        e._leaving = true;
        e.setAttribute('class', 'lqf lqf-hide');
        e.style.pointerEvents = 'none';
        setTimeout(function () { if (e.parentNode) e.parentNode.removeChild(e); }, FADE_MS + 50);
      } else if (!e._leaving && e.parentNode) e.parentNode.removeChild(e);
    });
    var q = this.fadeQueue;
    this.fadeQueue = null;
    if (q && q.length) {
      q[0].getBoundingClientRect();   // the hidden state is painted first, so the change below is a transition
      requestAnimationFrame(function () { q.forEach(function (e) { if (!e._leaving) e.setAttribute('class', 'lqf'); }); });
    }
  };

  LiveMap.prototype.drawMarks = function () {
    this.gen = (this.gen || 0) + 1;
    this.prevBefore = this.prevSpot;
    this.dxClocks = [];
    var sc = this.mini ? 1.2 : 1.45, obstacles = [];
    // DXpeditions first (underneath the stations); their diamond and tags are obstacles for the station tags
    for (var d = 0; d < this.dx.length; d++) {
      var dx = this.dx[d], cs = this.copies(dx.lon, dx.lat);
      for (var c = 0; c < cs.length; c++) obstacles.push(this.drawDx(cs[c], dx, d, sc));
    }
    // stations: each pin at its own point (the one the qFT8 app draws it at), its tag placed by placeTags
    // the same call at the same point = one station: one pin, its entries listed on the tag (the feed is newest first)
    var vis = this.visibleItems(), pins = [], stations = [], byKey = {};
    for (var v = 0; v < vis.length; v++) {
      var sk = stationKey(vis[v]);
      if (byKey[sk]) byKey[sk].push(vis[v]);
      else stations.push(byKey[sk] = [vis[v]]);
    }
    for (var i = 0; i < stations.length; i++) {
      var lead0 = stations[i][0], ps = this.copies(lead0.lon, lead0.lat);
      for (var p = 0; p < ps.length; p++) {
        var x = ps[p].x, y = ps[p].y;
        pins.push({ it: lead0, rows: stations[i], key: itemKey(lead0) + '#' + ps[p].k, k: ps[p].k, order: i, x: x, y: y,
          box: box(x - 7 * sc, y - 20 * sc, 14 * sc, 21 * sc), head: { x: x, y: y - 13 * sc } });
      }
    }
    // WEB-LIVEMAP-LABELS-1: pins that would sit on top of each other collapse into one pin with a "+N" badge; the
    // pins left get a tag where one fits, in a fixed order, and a tag that was shown stays where it was
    // two passes: the first only settles which pins lead and which tags were shown (the order the second pass serves
    // them in), so drawing the same stations again gives the same picture
    // LQ8-MAP-TAGS-SMALLER-1227: single tags up to 30 % smaller, only where that shows more stations; zoomed in, where all
    // fit at full size, they are full size again
    var all = pins, self = this, prev0 = this.prevSpot, lead0s = this.prevLead;
    function layout(shrink) {
      self.tagShrink = shrink; self.prevSpot = prev0; self.prevLead = lead0s;
      fresh();
      var cl = self.clusterPins(all, sc);
      self.placeTags(cl.leaders, obstacles, sc);
      fresh();
      cl = self.clusterPins(all, sc);
      var pins = cl.leaders;
      var groups = self.placeTags(pins, obstacles, sc);
      // LQ8-MAP-TAGS-NEAR-1227: a small group shows every station instead of "+N" where all their tags fit
      for (var si = 0, tries = 0; si < cl.list.length && tries < 16; si++) {
        if (cl.list[si].members.length > SPREAD_OFF.length + 1) continue;
        tries++;
        var res = self.spreadCluster(cl.list[si], pins, groups, obstacles, sc);
        if (!res) continue;
        pins = res.pins; groups = res.groups;
        cl.list[si].members.forEach(function (m) { delete cl.hidden[m.key]; });
        cl.list.splice(si--, 1);
      }
      cl.list.forEach(function (c, i) { c.id = i; });
      return { cl: cl, pins: pins, groups: groups };
    }
    function fresh() { all.forEach(function (q) { q.group = null; q.box = box(q.x - 7 * sc, q.y - 20 * sc, 14 * sc, 21 * sc); }); }
    var sizes = TAG_SIZES, best = 0, L = layout(1), most = L.groups.length;
    if (!this.mini || most < 6) for (var zi = 1; zi < sizes.length && most < stations.length; zi++) {
      var L2 = layout(sizes[zi]);
      if (L2.groups.length > most) { best = zi; most = L2.groups.length; L = L2; }
    }
    if (this.tagShrink !== sizes[best]) L = layout(sizes[best]);
    var cl = L.cl, groups = L.groups;
    pins = L.pins;
    this.hiddenPins = cl.hidden;
    this.clusters = cl.list;
    this.markBoxes = obstacles.concat(groups.map(function (g0) { return g0.box; }), pins.map(function (p0) { return p0.box; }));
    for (var j = 0; j < pins.length; j++) this.drawPinOnly(pins[j], sc);
    for (var gi = 0; gi < groups.length; gi++) this.drawTags(groups[gi], sc);
    for (var ci = 0; ci < cl.list.length; ci++) this.drawBadge(cl.list[ci], sc);
    this.sweep();
  };

  // LQ8-MAP-TAGS-NEAR-1227 (user 12-27: tags and pins may move "a bit!", never far): 2 to 4 stations on top of each other
  // stand side by side, each pin at most SPREAD_MAX (in units of a 14 x 21 pin) from its own point, west to east as they
  // really are, each with its tag. Only when every tag fits and no tag shown before is lost; else null: the "+N" stays.
  var SPREAD_MAX = 17, SPREAD_OFF = [[[-7.8, 0], [7.8, 0]], [[-15.6, 0], [0, 0], [15.6, 0]], [[-7.8, -11.5], [-7.8, 11.5], [7.8, -11.5], [7.8, 11.5]]];
  LiveMap.prototype.spreadCluster = function (c, pins, groups, obstacles, sc) {
    var ms = c.members.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });
    var off = SPREAD_OFF[ms.length - 2], cx = 0, cy = 0, ok = true, prev = this.prevSpot;
    ms.forEach(function (m) { cx += m.x / ms.length; cy += m.y / ms.length; });
    var moved = ms.map(function (m, i) {
      var x = cx + off[i][0] * sc, y = cy + off[i][1] * sc, q = {};
      for (var f in m) q[f] = m[f];
      if (Math.hypot(x - m.x, y - m.y) > SPREAD_MAX * sc) ok = false;
      q.x = x; q.y = y; q.tx = m.x; q.ty = m.y; q.group = null;
      // its tag goes to its own side first: the left ones left, the right ones right (upper ones a little higher)
      q.pref = off[i][0] < 0 ? (off[i][1] < 0 ? [10, 1] : [1, 11]) : off[i][0] > 0 ? (off[i][1] < 0 ? [8, 0] : [0, 9]) : [];
      q.box = box(x - 7 * sc, y - 20 * sc, 14 * sc, 21 * sc); q.head = { x: x, y: y - 13 * sc };
      return q;
    });
    if (!ok) return null;
    var rest = pins.filter(function (p) { return p !== c.lead; });
    // a moved pin covers no other pin and no DXpedition
    if (moved.some(function (q) {
      return rest.some(function (p) { return overlaps(q.box, p.box); }) || obstacles.some(function (o) { return overlaps(q.box, o); });
    })) return null;
    var all = rest.concat(moved).sort(function (a, b) { return a.order - b.order; });
    var got = this.placeTags(all, obstacles, sc), has = {};
    got.forEach(function (g) { has[g.members[0].key] = 1; });
    if (got.length && (!groups.length || got[0].compact === groups[0].compact) && moved.every(function (q) { return has[q.key]; }) && groups.every(function (g) { return has[g.members[0].key]; }))
      return { pins: all, groups: got };
    this.prevSpot = prev;
    return null;
  };

  // The order stations are served in: those that had a tag / were a cluster's lead last time first (so nothing is
  // reshuffled between refreshes), then the most recently heard (the feed is sorted that way), then by call.
  LiveMap.prototype.clusterPins = function (pins, sc) {
    var prevLead = this.prevLead || {}, prev = this.prevSpot || {};
    var ord = pins.slice().sort(function (a, b) {
      var pa = (prev[a.key] ? 2 : 0) + (prevLead[a.key] ? 1 : 0), pb = (prev[b.key] ? 2 : 0) + (prevLead[b.key] ? 1 : 0);
      return pb - pa || a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    });
    // user 11-02: collapse only pins that really sit on top of each other (a pin is 14 x 21); pins merely close keep
    // their own pin (their tags go where they fit, or show on hover / tap)
    var rx = 9 * sc, ry = 12 * sc, W = this.W, H = this.H, leaders = [], hidden = {}, list = [], lead = {};
    for (var i = 0; i < ord.length; i++) {
      var pn = ord[i], on = pn.x > -20 && pn.x < W + 20 && pn.y > -20 && pn.y < H + 40, home = null;
      if (on) for (var j = 0; j < leaders.length; j++) {
        var l = leaders[j];
        if (Math.abs(l.x - pn.x) < rx && Math.abs(l.y - pn.y) < ry) { home = l; break; }
      }
      if (!home) { leaders.push(pn); lead[pn.key] = 1; continue; }
      hidden[pn.key] = 1;
      (home.group = home.group || [home]).push(pn);
    }
    leaders.forEach(function (l) {
      if (!l.group) return;
      l.box = { l: l.box.l, t: l.box.t - 8 * sc, r: l.box.r + 9 * sc, b: l.box.b };
      list.push({ lead: l, members: l.group });
    });
    list.forEach(function (c, i) { c.id = i; });
    this.prevLead = lead;
    leaders.sort(function (a, b) { return a.order - b.order; });
    return { leaders: leaders, hidden: hidden, list: list };
  };

  // "+N" on a pin that stands for N + 1 stations; tapping it zooms in on them, hovering it lists their calls
  LiveMap.prototype.drawBadge = function (c, sc) {
    var pn = c.lead, n = c.members.length - 1;
    var g = this.keyed(this.gTag, 'c' + pn.key, { transform: 'translate(' + (pn.x + 9 * sc).toFixed(1) + ',' + (pn.y - 25 * sc).toFixed(1) + ') scale(' + sc + ')' }, pinAt(pn));
    var m = el('g', { 'class': 'lqmap-mark', 'data-kind': 'cl', 'data-idx': c.id, tabindex: this.mini ? -1 : 0 }, g);
    var w = (n > 99 ? 24 : n > 9 ? 20 : 16);
    el('rect', { x: -w / 2, y: -8, width: w, height: 16, rx: 8, fill: '#0F172A', stroke: '#FFFFFF', 'stroke-width': 1.5 }, m);
    var t = el('text', { x: 0, y: 4, 'text-anchor': 'middle', fill: '#FFFFFF', 'class': 'lqmap-label' }, m);
    t.textContent = '+' + n;
  };

  // LQ8-SITE-LABELS-1 / WEB-LIVEMAP-LABELS-1: where each station's tag goes. One pass, in a fixed order (tags that were
  // shown last time first, then the most recently heard, then by call): the tag tries the spots around its own pin
  // (right, left, above, below, the corners) and takes the first that stays on the visible map and covers no pin,
  // DXpedition tag, panel or tag already placed. A tag that fits nowhere is simply not drawn: its pin is, and hovering
  // or tapping the pin shows the call. With many stations the tags are the compact one-line kind (call only).
  LiveMap.prototype.placeTags = function (pins, obstacles, sc) {
    var W = this.W, H = this.H, M = 3, PAD = 1.5 * sc, prev = this.prevSpot || {}, next = {};
    var self = this, placed = [], panels = this.panelBoxes(), cap = this.mini ? 6 : 1e9;
    function inView(b) { return b.l >= M && b.t >= M && b.r <= W - M && b.b <= H - M; }
    function clear(b, self) {
      if (!inView(b)) return false;
      for (var q = 0; q < panels.length; q++) if (overlaps(b, panels[q], PAD)) return false;
      for (var i = 0; i < pins.length; i++) if (pins[i] !== self && overlaps(b, pins[i].box, PAD)) return false;
      for (var o = 0; o < obstacles.length; o++) if (overlaps(b, obstacles[o], PAD)) return false;
      for (var t = 0; t < placed.length; t++) if (overlaps(b, placed[t].box, PAD)) return false;
      return true;
    }
    var tagged = pins.filter(function (pn) { return pn.x >= 0 && pn.x <= W && pn.y - 10 * sc >= 0 && pn.y <= H; });
    // busy and zoomed out: the call only; busy but zoomed in: the call and the band on one line; few: the two-line tag
    var compact = tagged.length > 40, withBand = compact && this.st.zoom >= 2.5, ts = tagScale(compact, this.tagShrink);
    this.compactTags = compact;
    function size(pn, k) { pn.w = tagWidth(pn.rows, compact, withBand) * sc * k; pn.hh = tagHeight(pn.rows, compact) * sc * k; }
    tagged.forEach(function (pn) { size(pn, ts); });
    // a little further out, in steps of 7 up to 21 (about 30 px) from the pin, 16 directions; a thin line ties the tag to its pin
    var roomy = tagged.length <= 60 && !this.mini;
    var NEAR = 12;   // the first spots of spots(): right beside the pin
    function far(pn) {
      var out = [], w = pn.w, hh = pn.hh, cx = pn.x, cy = pn.y - 10 * sc, px = 8 * sc, py = 12 * sc;
      for (var d = 7; d <= 21; d += 7) for (var a = 0; a < 16; a++) {
        var ux = Math.sin(a * Math.PI / 8), uy = -Math.cos(a * Math.PI / 8);
        // centre of the tag: along the direction until it leaves the pin's box, then d further
        var hw = px + w / 2, hv = py + hh / 2, t = Math.min(Math.abs(ux) < 0.01 ? 1e9 : hw / Math.abs(ux), Math.abs(uy) < 0.01 ? 1e9 : hv / Math.abs(uy));
        out.push(box(cx + ux * (t + d * sc) - w / 2, cy + uy * (t + d * sc) - hh / 2, w, hh));
      }
      return out;
    }
    function spots(pn) {
      var x = pn.x, y = pn.y, w = pn.w, hh = pn.hh, hy = y - 13 * sc;
      // the tag of a pin with a "+N" badge (drawn at its top right) starts right of the badge, not under it
      var rx = pn.group ? 18 : 8, up = pn.group ? 34 : 22;
      return [box(x + rx * sc, hy - hh / 2, w, hh), box(x - 8 * sc - w, hy - hh / 2, w, hh),
        box(x - w / 2, y - up * sc - hh, w, hh), box(x - w / 2, y + 3 * sc, w, hh),
        box(x + 5 * sc, y - (up - 2) * sc - hh, w, hh), box(x - 5 * sc - w, y - 20 * sc - hh, w, hh),
        box(x + 5 * sc, y + 2 * sc, w, hh), box(x - 5 * sc - w, y + 2 * sc, w, hh),
        // the same two sides, a little higher or lower (LQ8-MAP-TAGS-NEAR-1227)
        box(x + rx * sc, hy - hh * 0.9, w, hh), box(x + rx * sc, hy - hh * 0.1, w, hh),
        box(x - 8 * sc - w, hy - hh * 0.9, w, hh), box(x - 8 * sc - w, hy - hh * 0.1, w, hh)].concat(roomy ? far(pn) : []);
    }
    var order = tagged.slice().sort(function (a, b) {
      return (prev[b.key] ? 1 : 0) - (prev[a.key] ? 1 : 0) || a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    });
    for (var n = 0; n < order.length && placed.length < cap; n++) {
      var pn = order[n], sp = spots(pn), tryOrder = [], got = -1, k;
      if (prev[pn.key] && prev[pn.key].s >= 0) tryOrder.push(prev[pn.key].s);
      if (pn.pref) tryOrder = pn.pref.slice();
      tryOrder = tryOrder.filter(function (i) { return i < sp.length; });   // a far spot of a moment ago does not exist on a full map
      for (k = 0; k < sp.length; k++) if (tryOrder.indexOf(k) < 0) tryOrder.push(k);
      for (k = 0; k < tryOrder.length && got < 0; k++) if (clear(sp[tryOrder[k]], pn)) got = tryOrder[k];
      if (got >= 0) { placed.push({ box: sp[got], members: [pn], compact: compact, band: withBand, ts: ts }); next[pn.key] = { s: got }; }
    }
    // user 12-27: only the tags in a tight spot stay small; every other one grows back as far as it fits, where it stands
    // or beside its pin
    if (this.tagShrink < 1) placed.slice().forEach(function (g) {
      var pn = g.members[0], cur = placed.indexOf(g), s0 = next[pn.key].s;
      placed.splice(cur, 1);
      for (var z = 0; z < TAG_SIZES.length && TAG_SIZES[z] > self.tagShrink; z++) {
        var k = tagScale(compact, TAG_SIZES[z]), sp, at = -1;
        if (k <= ts) break;
        size(pn, k); sp = spots(pn);
        if (clear(sp[s0], pn)) at = s0;
        else for (var i = 0; i < NEAR && at < 0; i++) if (clear(sp[i], pn)) at = i;   // never further out just to be bigger
        if (at >= 0) { g.box = sp[at]; g.ts = k; break; }
      }
      size(pn, g.ts);
      placed.splice(cur, 0, g);
    });
    this.prevSpot = next;
    return placed;
  };
  // the page's panels over the map (hint panels, band filter), in map pixels
  LiveMap.prototype.panelBoxes = function () {
    var out = [], ov = this.root.parentNode && this.root.parentNode.querySelectorAll('.overlay .panel');
    if (!ov || !ov.length) return out;
    var r0 = this.root.getBoundingClientRect();
    for (var i = 0; i < ov.length; i++) {
      if (ov[i].hidden) continue;
      var r = ov[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ l: r.left - r0.left, t: r.top - r0.top, r: r.right - r0.left, b: r.bottom - r0.top });
    }
    return out;
  };
  LiveMap.prototype.clampBox = function (b, M) {
    var w = b.r - b.l, hh = b.b - b.t, l = Math.max(M, Math.min(this.W - M - w, b.l)), t = Math.max(M, Math.min(this.H - M - hh, b.t));
    return box(l, t, w, hh);
  };

  // A pin with its tip on the station's point; hovering or tapping it opens that station's popup, as its tag does.
  LiveMap.prototype.drawPinOnly = function (pn, sc) {
    var g = this.keyed(this.gPin, 'p' + pn.key, { transform: 'translate(' + pn.x.toFixed(1) + ',' + pn.y.toFixed(1) + ') scale(' + sc + ')' }, pinAt(pn));
    var pin = el('g', { 'class': 'lqmap-mark', 'data-kind': 'st', 'data-idx': this.items.indexOf(pn.it), tabindex: -1 }, g);
    // a light rim where the outline is dark on a mid-blue sea, so a dark band colour (60m) still shows
    if (this.theme.pinHalo) el('path', { d: 'M0,0 C-1.5,-5 -6,-8 -6,-13 A6,6 0 1 1 6,-13 C6,-8 1.5,-5 0,0 Z', fill: 'none',
      stroke: this.theme.pinHalo, 'stroke-width': 4, 'stroke-linejoin': 'round' }, pin);
    el('path', { d: 'M0,0 C-1.5,-5 -6,-8 -6,-13 A6,6 0 1 1 6,-13 C6,-8 1.5,-5 0,0 Z', fill: bandColor(pn.it.band),
      stroke: this.theme.pinStroke, 'stroke-width': 1.5, 'class': 'lqmap-pin' }, pin);
    el('circle', { cx: 0, cy: -13, r: 2.3, fill: this.theme.pinStroke }, pin);
  };

  function pinAt(pn) { return { lon: pn.it.lon, lat: pn.it.lat, k: pn.k, x: pn.tx === undefined ? pn.x : pn.tx, y: pn.ty === undefined ? pn.y : pn.ty }; }
  // One station's tag: the call over "LQ8 20m", or just the call when the map is crowded.
  LiveMap.prototype.drawTags = function (grp, sc) {
    var b = grp.box, mini = this.mini, pn = grp.members[0], it = pn.it, col = bandColor(it.band), co = grp.compact, ts = grp.ts;
    var tw = (b.r - b.l) / sc / ts, h0 = tagHeight(pn.rows, co);
    var g = this.keyed(this.gTag, 't' + pn.key, { transform: 'translate(' + b.l.toFixed(1) + ',' + b.t.toFixed(1) + ') scale(' + (sc * ts).toFixed(3) + ')' }, pinAt(pn));
    // a thin line from the pin's edge to a tag that does not stand right beside it
    var pb = box(pn.x - 7 * sc, pn.y - 20 * sc, 14 * sc, 21 * sc);
    if (Math.max(pb.l - b.r, b.l - pb.r, pb.t - b.b, b.t - pb.b) > 5 * sc) {
      var q = sc * ts, hx = (pn.x - b.l) / q, hy = (pn.y - 13 * sc - b.t) / q, tipY = (pn.y - b.t) / q;
      var ex = Math.max(3, Math.min(tw - 3, hx)), ey = Math.max(2, Math.min(h0 - 2, hy)), sx = hx, sy = tipY;
      if (ey < tipY) { var dd = Math.hypot(ex - hx, ey - hy) || 1; sx = hx + (ex - hx) / dd * 7.5 / ts; sy = hy + (ey - hy) / dd * 7.5 / ts; }
      var dl = 'M' + sx.toFixed(1) + ',' + sy.toFixed(1) + ' L' + ex.toFixed(1) + ',' + ey.toFixed(1);
      el('path', { d: dl, stroke: this.theme.tagStroke, 'stroke-width': 3, 'class': 'lqmap-leader' }, g);
      el('path', { d: dl, stroke: col, 'stroke-width': 1.5, 'class': 'lqmap-leader' }, g);
    }
    var t = el('g', { 'class': 'lqmap-mark', 'data-kind': 'st', 'data-idx': this.items.indexOf(it), tabindex: mini ? -1 : 0 }, g);
    el('rect', { x: 0, y: 0, width: tw, height: h0, rx: 4, fill: col, stroke: this.theme.tagStroke, 'stroke-width': 1 }, t);
    var tc = el('text', { x: tw / 2, y: co ? 11.5 : 11.5, 'text-anchor': 'middle', fill: textOn(col), 'class': 'lqmap-label', direction: 'ltr' }, t);
    tc.textContent = co && grp.band ? it.call + ' ' + bandsText(pn.rows) : it.call;
    if (!co) pn.rows.forEach(function (r, ri) {
      var s2 = el('text', { x: tw / 2, y: 24.5 + ri * ROW_H, 'text-anchor': 'middle', fill: textOn(col), 'class': 'lqmap-label lqmap-sub', direction: 'ltr' }, t);
      s2.textContent = rowText(r);
    });
  };

  // A diamond on the entity, its call in a magenta tag beside it, the place above and the countdown below.
  // Returns the screen box it covers (station tags keep out of it).
  LiveMap.prototype.drawDx = function (pt, dx, idx, sc) {
    var g = this.keyed(this.gDx, 'd' + dx.call + '#' + pt.k, { transform: 'translate(' + pt.x.toFixed(1) + ',' + pt.y.toFixed(1) + ') scale(' + sc + ')' },
      { lon: dx.lon, lat: dx.lat, k: pt.k, x: pt.x, y: pt.y });
    var grp = el('g', { 'class': 'lqmap-mark', 'data-kind': 'dx', 'data-idx': idx, tabindex: this.mini ? -1 : 0 }, g);
    var T = this.theme, txt = dxClock(dx, Date.now());
    el('path', { d: 'M0,-9 L9,0 L0,9 L-9,0 Z', fill: T.dx, stroke: '#FFFFFF', 'stroke-width': 2 }, grp);
    el('circle', { cx: 0, cy: 0, r: 2.5, fill: '#FFFFFF' }, grp);
    var w = 12 + dx.call.length * 6.6, pw = dx.place ? Math.max(w, 10 + String(dx.place).length * 5.8) : 0;
    var cw = Math.max(w, 10 + txt.length * 5.8), right = 12 + Math.max(w, pw, cw), top = dx.place ? -24 : -10;
    // the tags go to the right of the diamond, or to its left where the right edge of the map would cut them
    var flip = pt.x + (right + 2) * sc > this.W - 3 && pt.x - (right + 2) * sc >= 3;
    function X(x0, ww) { return flip ? -x0 - ww : x0; }
    if (dx.place) {   // the exact place, above the call (e.g. "Corfu Island")
      el('rect', { x: X(12, pw), y: -24, width: pw, height: 14, rx: 4, fill: T.dxBadge, stroke: T.dx, 'stroke-width': 1, opacity: 0.92 }, grp);
      var pl = el('text', { x: X(12, pw) + pw / 2, y: -13.5, 'text-anchor': 'middle', fill: T.dxBadgeText, 'class': 'lqmap-label lqmap-sub' }, grp);
      pl.textContent = dx.place;
    }
    el('rect', { x: X(12, w), y: -8, width: w, height: 16, rx: 4, fill: T.dx, stroke: T.dxStroke, 'stroke-width': 1 }, grp);
    var t = el('text', { x: X(12, w) + w / 2, y: 3.5, 'text-anchor': 'middle', fill: '#FFFFFF', 'class': 'lqmap-label', direction: 'ltr' }, grp);
    t.textContent = dx.call;
    el('rect', { x: X(12, cw), y: 10, width: cw, height: 14, rx: 4, fill: T.dxBadge, stroke: T.dx, 'stroke-width': 1, opacity: 0.92 }, grp);
    if (dx.active) el('rect', { x: X(12, cw), y: 10, width: cw, height: 14, rx: 4, fill: '#15803D', stroke: '#22C55E', 'stroke-width': 1 }, grp);   // transmitting now
    var ck = el('text', { x: X(12, cw) + cw / 2, y: 20.5, 'text-anchor': 'middle', fill: dx.active ? '#FFFFFF' : T.dxClock, 'class': 'lqmap-label lqmap-sub lqmap-dxclock' }, grp);
    ck.textContent = txt;
    this.dxClocks.push({ node: ck, dx: dx });
    return flip ? { l: pt.x - (right + 2) * sc, t: pt.y + top * sc, r: pt.x + 10 * sc, b: pt.y + 25 * sc }
      : { l: pt.x - 10 * sc, t: pt.y + top * sc, r: pt.x + (right + 2) * sc, b: pt.y + 25 * sc };
  };
  // every second: the markers' clocks and the open popup's countdown, nothing else redrawn
  LiveMap.prototype.tickDx = function () {
    if (this.gesturing) return;
    var now = Date.now(), list = this.dxClocks || [];
    for (var i = 0; i < list.length; i++) if (list[i].node.isConnected) list[i].node.textContent = dxClock(list[i].dx, now);
    var pc = this.pop && !this.pop.hidden && this.pop.querySelector('.lqmap-pop-clock');
    if (pc && pc._dx) pc.textContent = dxClock(pc._dx, now);
  };

  // ---- the LQ8 Day buoy --------------------------------------------------------------------------------------------
  LiveMap.prototype.dayNow = function () { return lqDay(Date.now() + this.dayOff); };
  LiveMap.prototype.dayFolded = function (st) { return st.state !== 'on' && hintClosed(DAY_ID); };
  LiveMap.prototype.dayScale = function () { return this.mini ? (this.W < 560 ? 0.75 : 0.9) : (this.W < 560 || this.H < 460 ? 1 : 1.3); };
  // The spot: free of land, panels, stations and DXpeditions in the default view; the one in use stays while it is free.
  LiveMap.prototype.pickDaySpot = function () {
    var s = this.mini ? this.W / 360 : Math.max(this.H / 180, this.W / 360), W = this.W, H = this.H, sc = this.dayScale();
    var small = this.mini && W < 560, hw = (small ? 34 : 54) * sc, up = 36 * sc, dn = (small ? 30 : 46) * sc, panels = this.panelBoxes(), self = this;
    function at(o) { return { x: W / 2 + o.lon * s, y: H / 2 - o.lat * s }; }
    function cost(o) {
      var p = at(o), b = { l: p.x - hw, r: p.x + hw, t: p.y - up, b: p.y + dn };
      if (b.l < 4 || b.t < 4 || b.r > W - 4 || b.b > H - 4) return 3;
      if (panels.some(function (q) { return overlaps(b, q, 4); })) return 4;
      if (o.lon - hw / s < o.l || o.lon + hw / s > o.r || o.lat + up / s > o.t || o.lat - dn / s < o.b) return 2;
      var near = self.dx.filter(function (d) { var q = at(d); return overlaps(b, box(q.x - 90, q.y - 40, 200, 80)); }).length +
        self.items.filter(function (it) { var q = at(it); return overlaps(b, box(q.x - 24, q.y - 46, 120, 58)); }).length;
      return near ? 1 + Math.min(near, 99) / 100 : 0;
    }
    var best = null, bc = 9;
    if (this.daySpot) { best = this.daySpot; bc = Math.floor(cost(best)); if (this.dayCard) return best; }   // no hopping between busy spots
    for (var i = 0; i < DAY_SPOTS.length && bc > 0; i++) { var c = cost(DAY_SPOTS[i]); if (c < bc) { bc = c; best = DAY_SPOTS[i]; } }
    return bc < 4 ? best : null;   // panels everywhere (a very small window): not drawn until one is closed
  };
  LiveMap.prototype.drawDay = function () {
    var spot = this.pickDaySpot(), self = this;
    if (spot !== this.daySpot) {
      Object.keys(this.dayEls).forEach(function (k) { self.gDay.removeChild(self.dayEls[k].g); });
      this.dayEls = {};
      this.dayFade = !!this.daySpot && this.fadeNew;
      this.daySpot = spot;
    }
    this.moveDay();
    this.tickDay();
  };
  // its copies follow the map, like every marker; the drawing itself is made once and never rebuilt (its movement goes on)
  LiveMap.prototype.moveDay = function () {
    if (!this.daySpot) return;
    var p = this.toScreen(this.daySpot.lon, this.daySpot.lat), w = 360 * this.scale(), sc = this.dayScale();
    for (var k = -2; k <= 2; k++) {
      var x = p.x + k * w, on = x > -90 && x < this.W + 90 && p.y > -70 && p.y < this.H + 60, n = this.dayEls[k];
      if (!on) { if (n && n.on) { n.on = false; n.g.setAttribute('display', 'none'); } continue; }
      if (!n) { n = this.dayEls[k] = this.buildDay(); this.paintDay(n, this.dayNow()); }
      else if (!n.on) n.g.removeAttribute('display');
      n.on = true; n.x = x; n.y = p.y;
      var q = this.inPicture(this.daySpot.lon, this.daySpot.lat, k), tf = 'translate(' + q.x.toFixed(1) + ',' + q.y.toFixed(1) + ') scale(' + sc + ')';
      if (n.tf !== tf) n.g.setAttribute('transform', n.tf = tf);
    }
    if (this.dayCard) this.placeDay();
  };
  LiveMap.prototype.buildDay = function () {
    var g = el('g', {}, this.gDay), n = { g: g };
    n.m = el('g', this.mini ? {} : { 'class': 'lqmap-mark', 'data-day': 1, tabindex: 0, role: 'button', 'aria-haspopup': 'dialog' }, g);
    if (this.dayFade) n.m.style.animation = 'lqday-in 1s ease';
    n.hit = el('rect', { fill: 'transparent', rx: 8 }, n.m);
    n.dot = el('g', { 'class': 'lqday-dot' }, n.m);
    el('circle', { r: 7, 'class': 'lqday-ring' }, n.dot);
    el('circle', { r: 3.6, 'class': 'lqday-core' }, n.dot);
    n.full = el('g', {}, n.m);
    for (var i = 0; i < 3; i++) el('circle', { cx: 0, cy: -24, r: 42, 'class': 'lqday-wave lqday-w' + i }, n.full);
    el('ellipse', { cx: 0, cy: -1, rx: 14, ry: 3.4, 'class': 'lqday-sea' }, n.full);
    var b = n.buoy = el('g', { 'class': 'lqday-buoy' }, n.full);
    el('path', { d: 'M-5.4,-9 L-1.8,-21 M5.4,-9 L1.8,-21 M-4.4,-12.5 L2.8,-17.5 M4.4,-12.5 L-2.8,-17.5 M-3,-21 H3', 'class': 'lqday-mast' }, b);
    el('path', { d: 'M-8,-10 H8 L9.6,-3.4 Q0,2.6 -9.6,-3.4 Z', 'class': 'lqday-hull' }, b);
    el('path', { d: 'M-8.9,-6.6 Q0,-3.4 8.9,-6.6', 'class': 'lqday-stripe' }, b);
    el('circle', { cx: 0, cy: -24, r: 3, 'class': 'lqday-lamp' }, b);
    n.name = el('text', { x: 0, y: 14, 'text-anchor': 'middle', 'class': 'lqday-name', direction: 'ltr' }, n.full);
    n.name.textContent = 'LQ8 Day';
    n.l2 = el('text', { x: 0, 'text-anchor': 'middle' }, n.full);
    n.l3 = el('text', { x: 0, 'text-anchor': 'middle' }, n.full);
    return n;
  };
  LiveMap.prototype.paintDay = function (n, st) {
    var folded = this.dayFolded(st), small = this.mini && this.W < 560, on = st.state === 'on', key = st.state + st.again + folded + small;
    var clock = lqDayClock(st);
    if (n.key !== key) {
      n.key = key;
      n.m.setAttribute('class', (this.mini ? '' : 'lqmap-mark ') + 'lqday lqday-' + st.state + (st.again ? ' lqday-again' : ''));
      n.full.setAttribute('display', folded ? 'none' : 'inline'); n.dot.setAttribute('display', folded ? 'inline' : 'none');
      var h2 = on && !small ? 27 : st.state === 'far' ? 27 : 30, third = !small && (on || st.again);
      n.l2.setAttribute('y', h2); n.l2.setAttribute('class', on && !small ? 'lqday-word' : 'lqday-clock'); n.l3.setAttribute('y', on ? 40 : 43);
      n.l3.setAttribute('class', 'lqday-more'); n.l3.setAttribute('display', third ? 'inline' : 'none');
      n.l2.setAttribute('direction', on && !small ? this.textDir() : 'ltr'); n.l3.setAttribute('direction', this.textDir());
      var r = folded ? [-14, -14, 28, 28] : [-46, -30, 92, third ? 78 : 66];
      ['x', 'y', 'width', 'height'].forEach(function (a, i) { n.hit.setAttribute(a, r[i]); });
      n.m.setAttribute('aria-label', 'LQ8 Day' + (on ? ': ' + str('LIVE_DX_ON_AIR', 'on the air now') : ''));
      n.t2 = n.t3 = null;
    }
    if (folded) return;
    // between the events it lies still and rocks once on a swell every 20 seconds (a movement without end costs battery)
    var rock = !on && st.state !== 'soon' && Math.ceil(st.left / 1000) % 20 < 6;
    if (n.rock !== rock) { n.rock = rock; n.buoy.setAttribute('class', 'lqday-buoy' + (rock ? ' lqday-rock' : '')); }
    var t2 = on && !small ? str('LIVE_DX_ON_AIR', 'on the air now') : clock;
    var t3 = on ? str('LIVE_DAY_LEFT', '{t} left').replace('{t}', clock) : st.again ? str('LIVE_DAY_AGAIN', 'again today') : '';
    if (n.t2 !== t2) n.l2.textContent = n.t2 = t2;
    if (n.t3 !== t3) n.l3.textContent = n.t3 = t3;
  };
  LiveMap.prototype.textDir = function () { return document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'; };
  // every second, and at once when the tab comes back: only the words that changed
  LiveMap.prototype.tickDay = function () {
    if (this.gesturing) return;
    var now = Date.now(), st, c = this.dayCard;
    this.dayOff = lqDaySkewKeep(this.dayOff, this.dayLast, now); this.dayLast = now;
    st = this.dayNow();
    for (var k in this.dayEls) if (this.dayEls[k].on) this.paintDay(this.dayEls[k], st);
    if (!c) return;
    if (c._key !== st.start + st.state + this.dayCount) { this.fillDay(st); this.placeDay(); }
    else c._clock.textContent = lqDayClock(st);
  };
  LiveMap.prototype.openDay = function () {
    var c = this.dayCard = h('div', 'lqmap-pop lqday-card', null, this.root);
    c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'LQ8 Day'); c.tabIndex = -1;
    if (this.dayFolded(this.dayNow())) this.foldDay(false);   // the dot opens up again
    this.fillDay(this.dayNow());
    this.placeDay();
  };
  LiveMap.prototype.closeDay = function () {
    var c = this.dayCard;
    if (!c) return;
    var back = c.contains(document.activeElement);
    this.dayCard = null;
    c.parentNode.removeChild(c);
    if (back) for (var k in this.dayEls) if (this.dayEls[k].on) { this.dayEls[k].m.focus(); break; }
  };
  LiveMap.prototype.foldDay = function (fold) {
    var i = hintsClosed.indexOf(DAY_ID);
    if (fold && i < 0) hintsClosed.push(DAY_ID); else if (!fold && i >= 0) hintsClosed.splice(i, 1);
    writeCookieList(hintsCookie, hintsClosed);
    this.tickDay();
  };
  LiveMap.prototype.fillDay = function (st) {
    var c = this.dayCard, self = this, on = st.state === 'on', focus = document.activeElement && c.contains(document.activeElement) && document.activeElement.className;
    c.textContent = '';
    c._key = st.start + st.state + this.dayCount;
    c.classList.toggle('lqday-card-on', on);
    var x = h('button', 'lqlive-x', null, c);
    x.type = 'button'; x.title = str('LIVE_HIDE', 'Hide'); x.setAttribute('aria-label', x.title);
    x.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2L10 10M10 2L2 10" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    x.addEventListener('click', function () { self.closeDay(); });
    h('bdi', null, 'LQ8 Day', h('div', 'lqmap-pop-call', null, c)).dir = 'ltr';
    var top = h('div', 'lqday-card-top', null, c), left = on ? str('LIVE_DAY_LEFT', '{t} left').split('{t}') : ['', ''];
    if (on || st.again) h('span', 'lqday-card-word', on ? str('LIVE_DX_ON_AIR', 'on the air now') : str('LIVE_DAY_AGAIN', 'again today'), top);
    var t = h('span', 'lqday-card-clock', null, top);
    if (left[0]) t.appendChild(document.createTextNode(left[0]));
    c._clock = h('bdi', null, lqDayClock(st), t); c._clock.dir = 'ltr';
    if (left[1]) t.appendChild(document.createTextNode(left[1]));
    function rows(label, list, utc) {
      var r = h('div', 'lqmap-pop-row', null, c), v;
      h('span', 'k', label, r); v = h('span', 'v', null, r);
      list.forEach(function (z) { h('bdi', null, z, h('div', null, null, v)).dir = utc ? 'ltr' : 'auto'; });
    }
    function hh(n) { return two(n) + ':00'; }
    // the page's language, in the viewer's own variety of it when the browser names one (en-GB: 24 h, en-US: AM / PM)
    var lang = document.documentElement.lang || 'en';
    lang = (navigator.languages || []).filter(function (l) { return l.toLowerCase().indexOf(lang + '-') === 0; })[0] || lang;
    rows(str('LIVE_DAY_EVERY', 'Every Sunday'), DAY_HOURS.map(function (s) { return hh(s[0]) + '\u2013' + hh(s[1]) + ' UTC'; }), true);
    if (DAY_HOURS.some(function (s) { return new Date(st.sunday + s[0] * HOUR_MS).getTimezoneOffset() !== 0; }))
      rows(str('LIVE_DAY_LOCAL', 'Your time'), DAY_HOURS.map(function (s) { return lqDayRange(st.sunday + s[0] * HOUR_MS, st.sunday + s[1] * HOUR_MS, lang); }));
    if (on) h('div', 'lqday-card-count', str('LIVE_COUNT', 'Active stations: {n}').replace('{n}', String(this.dayCount)), c);
    h('div', 'lqday-card-say', str('LIVE_DAY_BANDS', 'Agree on bands in the Telegram group'), c);
    var a = h('a', 'lqday-btn lqday-btn-main', str('COMMUNITY_TELEGRAM_BTN', 'Join Telegram'), c);
    a.href = DAY_CHAT; a.target = '_blank'; a.rel = 'noopener noreferrer';
    var cal = h('button', 'lqday-btn', str('LIVE_DAY_CALENDAR', 'Add to calendar'), c);
    cal.type = 'button';
    cal.addEventListener('click', function () {
      var url = URL.createObjectURL(new Blob([lqDayIcs(Date.now() + self.dayOff, str('LIVE_DAY_BANDS', 'Agree on bands in the Telegram group') + ': ' + DAY_CHAT)],
        { type: 'text/calendar;charset=utf-8' })), d = h('a', null, null, document.body);
      d.href = url; d.download = 'lq8-day.ics'; d.click();
      document.body.removeChild(d);
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    });
    h('a', 'lqday-poster', str('POSTER_LINK', 'LQ8 Day poster'), c).href = '../day/';   // docs/day/, docs/<lang>/day/
    if (!on) {   // on the air it is always shown
      var f = h('button', 'lqday-fold', str('LIVE_DAY_FOLD', 'Show as a dot'), c);
      f.type = 'button';
      f.addEventListener('click', function () { self.closeDay(); self.foldDay(true); });
    }
    if (focus) { var again = c.querySelector('.' + focus.split(' ').join('.')); (again || c).focus(); }
  };
  // above the buoy, or below it where there is more room; the buoy itself stays in sight
  LiveMap.prototype.placeDay = function () {
    var c = this.dayCard, n = null, best = Infinity;
    for (var k in this.dayEls) { var e = this.dayEls[k], dd = Math.abs(e.x - this.W / 2); if (e.on && dd < best) { best = dd; n = e; } }
    if (!n) { this.closeDay(); return; }
    if (!this.gesturing || !c._size) c._size = [c.offsetWidth, c.offsetHeight];
    var w = c._size[0], hh = c._size[1], sc = this.dayScale(), top = n.y - 36 * sc - hh - 6, bot = n.y + 50 * sc;
    var y = top >= 8 ? top : bot + hh <= this.H - 8 ? bot : null, x = n.x - w / 2;
    if (y === null) {   // no room above or below (a low window): beside it
      y = Math.max(8, Math.min(this.H - hh - 8, n.y - hh / 2));
      x = n.x + 56 * sc + w <= this.W - 8 ? n.x + 56 * sc : n.x - 56 * sc - w;
    }
    c.style.left = Math.min(Math.max(8, x), Math.max(8, this.W - w - 8)) + 'px'; c.style.top = y + 'px';
  };

  // a "+N" badge: zoom in on its stations; at the closest zoom, pin the list of their calls instead
  LiveMap.prototype.tapCluster = function (id) {
    var c = this.clusters && this.clusters[id]; if (!c) return;
    if (this.st.zoom < this.st.maxZoom * 0.97) {
      var p = this.toScreen(c.lead.it.lon + 360 * c.lead.k, c.lead.it.lat);
      this.hidePop(); this.zoomAt(p.x, p.y - 13 * 1.45, 2.6, false);
    }
    else this.showPop('cl', id, true);
  };
  LiveMap.prototype.showPop = function (kind, idx, pin) {
    var now = Date.now(), p = this.pop;
    p.textContent = '';
    if (kind === 'cl') {
      var c = this.clusters && this.clusters[idx]; if (!c) return;
      h('div', 'lqmap-pop-call', c.lead.it.call + ' +' + (c.members.length - 1), p);
      c.members.slice(0, 14).forEach(function (m) {
        var r = h('div', 'lqmap-pop-row', null, p);
        h('span', 'k', m.it.call, r); h('span', 'v', m.rows.map(rowText).join(', '), r);
      });
      if (c.members.length > 14) h('div', 'lqmap-pop-row', '+' + (c.members.length - 14), p);
      this.popGeo = { lon: c.lead.it.lon, lat: c.lead.it.lat };
    } else if (kind === 'st') {
      var it = this.items[idx];
      if (!it) return;
      h('div', 'lqmap-pop-call', it.call, p);
      var rows = [];
      var ent = dxccOf(it.call, this, kind, idx);
      if (ent && ent.name) {
        rows.push([str('LIVE_DXCC_ENTITY', 'DXCC entity'), ent.name], [str('LIVE_DXCC_PREFIX', 'Prefix'), ent.prefix]);
        if (ent.dxcc > 0) rows.push([str('LIVE_DXCC_NUMBER', 'DXCC number'), String(ent.dxcc)]);
      }
      // every entry of this station (same call, same point), newest first: band, frequency, last active each
      var sk0 = stationKey(it), same = this.items.filter(function (o) { return stationKey(o) === sk0; });
      if (same.length < 2) same = [it];
      same.forEach(function (o) {
        rows.push([str('LIVE_BAND', 'Band'), rowText(o)], [str('LIVE_FREQ', 'Frequency'), freqText(o.dial_hz)]);
        var ta = txAudioText(o);
        if (ta) rows.push([str('LIVE_TX_AUDIO', 'TX audio'), ta]);
        if (same.length > 1) rows.push([str('LIVE_HEARD', 'Last active'), minutesAgo(o.tx_ms, now)]);
      });
      rows.push([str('LIVE_GRID', 'Grid'), it.grid]);
      if (same.length === 1) rows.push([str('LIVE_HEARD', 'Last active'), minutesAgo(it.tx_ms, now)]);
      for (var i = 0; i < rows.length; i++) {
        var r = h('div', 'lqmap-pop-row', null, p);
        h('span', 'k', rows[i][0], r); h('span', 'v', rows[i][1], r);
      }
      this.popGeo = { lon: it.lon, lat: it.lat };
    } else {
      var d = this.dx[idx];
      if (!d) return;
      h('div', 'lqmap-pop-call dx', d.call, p);
      h('div', 'lqmap-pop-row lqmap-pop-planned', str('LIVE_DX_PLANNED', 'Planned LQ8 DXpedition'), p);
      if (d.place || d.name) h('div', 'lqmap-pop-row', (d.place ? d.place + (d.name ? ', ' : '') : '') + (d.name || ''), p);
      h('div', 'lqmap-pop-row', d.start + (d.time ? ' ' + d.time + ' UTC' : '') + ' – ' + d.end + (d.end_time ? ' ' + d.end_time + ' UTC' : ''), p);
      if (d.st && d.st.state === 'on') h('div', 'lqmap-pop-row lqmap-pop-planned', str('LIVE_DX_ONGOING', 'ongoing'), p);
      var loc = dxLocal(d);
      if (loc) h('div', 'lqmap-pop-row lqmap-pop-local', loc, p);
      if (d.bands) h('div', 'lqmap-pop-row', d.bands, p);
      var pc = h('div', 'lqmap-pop-count lqmap-pop-clock', dxClock(d, now), p);   // the live countdown (no second "in N days")
      pc._dx = d;
      this.popGeo = { lon: d.lon, lat: d.lat };
    }
    this.popKey = kind + idx;
    this.pinned = !!pin;
    p.hidden = false;
    this.placePop();
  };
  LiveMap.prototype.placePop = function () {
    if (!this.popGeo) return;
    var cs = this.copies(this.popGeo.lon, this.popGeo.lat);
    if (!cs.length) { this.hidePop(); return; }
    var pt = cs[0], best = Infinity;
    for (var i = 0; i < cs.length; i++) { var dd = Math.abs(cs[i].x - this.W / 2); if (dd < best) { best = dd; pt = cs[i]; } }
    var p = this.pop;
    if (!this.gesturing || !this.popSize) this.popSize = [p.offsetWidth, p.offsetHeight];   // no forced layout per frame
    var pw = this.popSize[0], ph = this.popSize[1];
    var x = Math.min(Math.max(8, pt.x - pw / 2), this.W - pw - 8);
    var y = pt.y + 14;
    if (y + ph > this.H - 8) y = Math.max(8, pt.y - ph - 40);
    p.style.left = x + 'px'; p.style.top = y + 'px';
  };
  LiveMap.prototype.hidePop = function () { this.pop.hidden = true; this.popKey = null; this.popGeo = null; this.pinned = false; };

  LiveMap.prototype.setData = function (items, dx, fade) {
    this.items = items;
    this.dx = dx;
    var key = this.popKey;
    this.hidePop();
    this.render(!!fade);   // fade only for changes AFTER the first data was shown: the page opens with everything in place
    return key;
  };

  // ---- data --------------------------------------------------------------------------------------------------------
  function cleanItems(j, now) {
    var out = [];
    var list = j && Array.isArray(j.cqs) ? j.cqs : [];
    for (var i = 0; i < list.length && out.length < 2000; i++) {
      var c = list[i];
      if (!c || typeof c.call !== 'string' || !CALL_OK.test(c.call) || typeof c.grid !== 'string' || !GRID_OK.test(c.grid)) continue;
      if (typeof c.band !== 'string' || typeof c.mode !== 'string' || MODE_ORDER.indexOf(c.mode) < 0) continue;
      if (typeof c.dial_hz !== 'number' || typeof c.tx_ms !== 'number' || now - c.tx_ms > MAX_AGE_MS) continue;
      var gc = gridCenter(c.grid), pt = inSquare(c, gc) ? c : gc;
      var row = { call: c.call, grid: c.grid, band: c.band, mode: c.mode, dial_hz: c.dial_hz, tx_ms: c.tx_ms, lon: pt.lon, lat: pt.lat };
      // the audio offset the station transmits at and its TX sequence (left out by older apps / services: not shown)
      if (Number.isInteger(c.offset_hz) && c.offset_hz >= 0 && c.offset_hz <= 5000) row.offset_hz = c.offset_hz;
      if (c.seq === 0 || c.seq === 1) row.seq = c.seq;
      out.push(row);
    }
    out.sort(function (a, b) { return b.tx_ms - a.tx_ms; });
    return out;
  }
  function sorted(keys, order) {
    return keys.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a < b ? -1 : 1);
    });
  }

  // ---- the page around the map -------------------------------------------------------------------------------------
  function Page(root) {
    var self = this;
    this.root = root;
    this.mini = root.getAttribute('data-mini') === '1';
    this.map = new LiveMap(root.querySelector('.lqmap-host'), { mini: this.mini, href: root.getAttribute('data-href') });
    this.status = root.querySelector('.lqlive-status');
    this.legend = root.querySelector('.lqlive-legend');
    this.dxBox = root.querySelector('.lqlive-dx');
    this.dxList = root.querySelector('.lqlive-dx-list');
    this.raw = null; this.dxRaw = []; this.failed = false;
    // the DXpeditions written into the page by the site build: their markers are there on the first paint
    try {
      var emb = document.getElementById('lqlive-dx-embed'), ej = emb && JSON.parse(emb.textContent || 'null');
      if (ej && Array.isArray(ej.dxpeditions)) this.dxRaw = ej.dxpeditions.filter(validDx);
    } catch (e) {}
    // the band filter (full map only): every band the service accepts, all shown unless the viewer hid some
    this.bandBox = this.mini ? null : root.querySelector('.lqlive-bands');
    if (this.bandBox) {
      try { document.cookie = BANDS_COOKIE + '=; max-age=0; path=/'; } catch (e) {}   // the old "hide a band" choice is gone
      this.bandBox.setAttribute('aria-label', str('LIVE_BANDS_FILTER', 'Bands to show'));
      var all = this.bandBox.querySelector('.lqlive-bands-all');
      if (all) all.addEventListener('click', function () {
        self.map.focusBand = null;
        self.update();
      });
      this.drawBandFilter();   // the list is fixed, so it is drawn at once, not when the first data arrives
    }
    if (!this.mini && navigator.geolocation) {   // ask once; refused or unavailable = nothing drawn, no second ask
      try {
        navigator.geolocation.getCurrentPosition(function (pos) {
          var la = pos.coords.latitude, lo = pos.coords.longitude;
          if (isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) { self.map.me = { lat: la, lon: lo }; if (!self.map.gesturing) self.map.render(); }
        }, function () {}, { maximumAge: 600000, timeout: 20000 });
      } catch (e) {}
    }
    var reset = root.querySelector('.lqlive-reset');
    if (reset) reset.addEventListener('click', function () { self.map.reset(); });
    var how = root.querySelector('.lqlive-how');
    if (how) {
      var path = str('LIVE_PATH_SETTINGS', 'Settings') + ' › ' + str('LIVE_PATH_REPORTING', 'Reporting') + ' › “' +
        str('LIVE_PATH_LABEL', 'Announce LQ8 activity to the qFT8 service') + '”';
      how.textContent = str('LIVE_HOW', 'To appear on the map, in qFT8 go to {path}, then transmit in LQ8 through your radio.').replace('{path}', path);
    }
    this.setStatus(str('LIVE_LOADING', 'Loading live data…'));
    if (this.dxRaw.length) this.update();   // the embedded DXpeditions: drawn at once, before any request returns
    this.loadDx();
    this.poll();
    // LQ8-SITE-LOAD-1: the page's head hides the map (html.lqhold) so that it is first painted with the stations on it;
    // it shows once the first answer is drawn, or HOLD_MS after the map is ready if the answer is late or fails
    this.holdTimer = setTimeout(function () { self.unhold(); }, HOLD_MS);
    setInterval(function () { self.poll(); }, POLL_MS);
    setInterval(function () { if (!document.hidden && self.dxRaw && self.dxRaw.length) self.update(); }, 60000);   // the DX list's day / hour wording
    setInterval(function () { if (!document.hidden && self.map && self.map.tickDx) { self.map.tickDx(); self.map.tickDay(); } }, 1000);   // the live DX clocks, the LQ8 Day clock
    // LQ8-SITE-BG-EXPIRE-1: stale stations must already be gone when the tab comes back. While hidden, the browser holds
    // the page's animation frames and throttles its timers, so expiry used to be applied only at the first draw after
    // the return. Now (1) a 60 s tick (timers still run in background tabs) prunes the expired stations from the raw
    // feed and, if the last answer is older than ~55 s, fetches a fresh one; (2) on return (visible / focus / pageshow)
    // the expiry is applied synchronously BEFORE the first paint (no fade: render() sees pageWasHidden), then polled.
    function refreshNow() { if (self.raw) self.update(); }
    setInterval(function () { if (document.hidden) { refreshNow(); self.poll(); } }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { self.map.tickDay(); refreshNow(); self.poll(); } });
    window.addEventListener('focus', refreshNow);
    window.addEventListener('pageshow', refreshNow);
  }
  Page.prototype.setStatus = function (t, cls) {
    if (!this.status) return;
    this.status.textContent = t;
    this.status.className = 'lqlive-status' + (cls ? ' ' + cls : '');
  };
  Page.prototype.poll = function () {
    var self = this;
    if (document.hidden && this.raw && Date.now() - (this.polledAt || 0) < 55000) return;   // hidden: at most about once a minute
    this.polledAt = Date.now();
    // the first poll uses the request the page's head already started (window.__lqFeedEarly), so the stations
    // arrive while the map scripts are still loading
    var early = !this.raw && FEED === FEED_DEFAULT && window.__lqFeedEarly;
    window.__lqFeedEarly = null;
    (early || fetch(FEED, { credentials: 'omit', cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })).then(function (j) {
      if (!j) throw new Error('no data');
      self.raw = j; self.failed = false;
      if (typeof j.updated_ms === 'number') { self.feedAhead = j.updated_ms - Date.now(); self.setDayOff(); }
      self.update();
      self.unhold();
    }).catch(function () {
      self.failed = true; self.update();
      self.unhold();
    });
  };
  Page.prototype.unhold = function () {
    if (this.holdTimer) { clearTimeout(this.holdTimer); this.holdTimer = 0; }
    document.documentElement.classList.remove('lqhold');
  };
  // LQ8 Day's clock on a device whose own clock is wrong: the server's Date header, but only where the feed agrees
  Page.prototype.setDayOff = function () {
    var q = this.dayHdr;
    this.map.dayOff = q ? lqDaySkew(q.date, q.at, this.feedAhead === undefined ? 0 : q.at + this.feedAhead) : 0;
  };
  Page.prototype.loadDx = function () {
    var self = this, url;
    try { url = new URL('dxpeditions.json', SCRIPT_SRC || location.href).href; } catch (e) { return; }
    fetch(url, { cache: 'no-store' }).then(function (r) {   // no-store: its Date header is the server's time now
      if (r.ok) { self.dayHdr = { date: r.headers.get('date'), at: Date.now() }; self.setDayOff(); }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      self.dxRaw = j && Array.isArray(j.dxpeditions) ? j.dxpeditions.filter(validDx) : [];
      self.update();
    }).catch(function () {});
  };
  Page.prototype.update = function () {
    var now = Date.now(), self = this;
    // new data waits for the end of a gesture (not for a finger that merely rests on the map)
    if (this.map.gesturing && now - this.map.movedAt < 2000) { this.map.afterMove = function () { self.update(); }; return; }
    var items = cleanItems(this.raw, now);
    var dx = [];
    for (var i = 0; i < this.dxRaw.length; i++) {
      var st = dxStatus(this.dxRaw[i], now);
      if (st) dx.push(Object.assign({}, this.dxRaw[i], { st: st }));
    }
    dx.sort(function (a, b) { return utcDay(a.start) - utcDay(b.start); });
    // an ongoing DXpedition whose call is on the air is featured as "active" at its own marker (with its place); its
    // ordinary station tag is not drawn twice. Calls match exactly or by their base call (SV8/DB5BO ~ DB5BO, DB5BO/P).
    function baseCall(c) { var p = String(c).toUpperCase().split('/'), b = ''; p.forEach(function (x) { if (x.length > b.length) b = x; }); return b; }
    var mapItems = items;
    dx.forEach(function (d) {
      if (d.st.state !== 'on') return;
      var bc = baseCall(d.call), hit = null;
      items.forEach(function (it) { if (!hit && (it.call.toUpperCase() === d.call.toUpperCase() || baseCall(it.call) === bc)) hit = it; });
      if (hit) {
        d.active = { band: hit.band, mode: hit.mode };
        mapItems = mapItems.filter(function (it) { return !(it.call.toUpperCase() === d.call.toUpperCase() || baseCall(it.call) === bc); });
      }
    });
    var lq8 = {};   // the LQ8 Day card's count
    items.forEach(function (it) { if (it.mode === 'LQ8') lq8[it.call] = 1; });
    this.map.dayCount = Object.keys(lq8).length;
    // the first live data (and the DXpeditions written into the page) appear at once; later arrivals / departures fade
    this.map.setData(mapItems, dx, !!this.shownLive);
    if (this.raw) this.shownLive = true;
    // status line
    if (this.failed && !this.raw) this.setStatus(str('LIVE_ERROR', 'The live data cannot be reached right now. Retrying…'), 'err');
    else if (!this.raw) this.setStatus(str('LIVE_LOADING', 'Loading live data…'));
    else if (!items.length) this.setStatus(str('LIVE_EMPTY', 'No LQ8 activity right now.'), 'empty');
    else {
      var calls = {};
      items.forEach(function (it) { calls[it.call] = 1; });
      this.setStatus(str('LIVE_COUNT', 'Active stations: {n}').replace('{n}', String(Object.keys(calls).length)), 'ok');
    }
    // legend: the bands (and, when more than one, the modes) on the air; a tap hides / shows them
    if (this.legend) {
      this.legend.textContent = '';
      var bands = {}, modes = {};
      items.forEach(function (it) { bands[it.band] = 1; modes[it.mode] = 1; });
      var ml = sorted(Object.keys(modes), MODE_ORDER);
      if (ml.length > 1) ml.forEach(function (m) { self.chip(m, null, self.map.hiddenModes); });
      sorted(Object.keys(bands), BAND_ORDER).forEach(function (b) { self.chip(b, bandColor(b), self.map.hiddenBands, null, true); });
      this.legend.hidden = !items.length;
    }
    this.drawBandFilter();
    // DXpeditions list: hidden while there are none
    if (this.dxBox) {
      if (dxListed !== (dx.length > 0)) { dxListed = dx.length > 0; if (reapplyHints) reapplyHints(); }
      this.dxBox.hidden = !dx.length || hintClosed('dx');
      if (this.dxList) {
        this.dxList.textContent = '';
        dx.forEach(function (d, idx) {
          var li = h('li', d.st.state === 'on' ? 'on' : '', null, self.dxList);
          var b = h('button', 'lqlive-dx-item', null, li);
          b.type = 'button';
          h('span', 'call', d.call, b);
          if (d.place || d.name) h('span', 'name', d.place || d.name, b);
          h('span', 'count', d.st.state === 'on' ? str('LIVE_DX_ONGOING', 'ongoing') + ' \u00B7 ' + dxNow(d) : dxCounter(d.st), b);
          b.addEventListener('click', function () {
            if (self.mini) return;
            self.map.showPop('dx', idx, true);
          });
        });
      }
    }
  };
  Page.prototype.drawBandFilter = function () {
    var list = this.bandBox && this.bandBox.querySelector('.lqlive-band-list');
    if (!list) return;
    var self = this;
    list.textContent = '';
    var act = {};
    (this.map.items || []).forEach(function (it) { act[it.band] = 1; });
    BAND_ORDER.forEach(function (b) { self.chip(b, bandColor(b), self.map.hiddenBands, list, true, !!act[b]); });
    var all = this.bandBox.querySelector('.lqlive-bands-all');
    if (all) all.disabled = !this.map.focusBand;
  };
  Page.prototype.chip = function (label, color, hidden, parent, isBand, active) {
    var self = this, foc = this.map.focusBand;
    var cls = isBand ? (foc ? (foc === label ? ' sel' : ' dim') : '') + (active ? ' act' : '') : (hidden[label] ? ' off' : '');
    var b = h('button', 'lqlive-chip' + cls, null, parent || this.legend);
    b.setAttribute('aria-pressed', isBand ? (foc === label ? 'true' : 'false') : (hidden[label] ? 'false' : 'true'));
    b.type = 'button';
    if (color) { var sw = h('span', 'sw', null, b); sw.style.background = color; }
    h('span', null, label, b);
    if (this.mini) { b.disabled = true; return; }
    b.addEventListener('click', function () {
      if (isBand) self.map.focusBand = self.map.focusBand === label ? null : label;   // focus on one band; again = all
      else if (hidden[label]) delete hidden[label]; else hidden[label] = 1;
      self.update();
    });
  };

  // The map theme (top bar of the full map), kept in a cookie for a year; the small map on the main page follows it.
  function setupTheme(pages) {
    var sel = document.querySelector('.lqlive-theme');
    if (!sel) return;
    var t = str('LIVE_THEME', 'Map theme');
    sel.setAttribute('aria-label', t); sel.title = t;
    sel.value = String(readTheme());
    sel.addEventListener('change', function () {
      var i = parseInt(sel.value, 10) || 0;
      writeCookieList(THEME_COOKIE, [String(i)]);
      pages.forEach(function (p) { p.map.applyTheme(THEMES[i]); });
    });
  }
  function start() {
    var roots = document.querySelectorAll('.lqlive');
    var pages = [];
    // LQ8-SITE-LOAD-1: the top bar's buttons (hints, full screen) are shown BEFORE the map measures itself: shown after,
    // they made the bar 2 px taller and the next redraw zoomed the map a little (the "wiggle" on refresh)
    setupHints();
    setupFullscreen();
    for (var i = 0; i < roots.length; i++) pages.push(new Page(roots[i]));
    // local testing only: the maps, to point the camera from a test (never on the real site)
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') window.__lqTest = {
      maps: pages.map(function (p) { return p.map; }),
      view: function (lon, lat, zoom, i) {
        var m = this.maps[i || 0]; m.st.zoom = zoom; var s = m.scale();
        m.st.offsetX = -lon * s; m.st.offsetY = lat * s; m.clamp(); m.render();
      },
      theme: function (t, i) { this.maps[i || 0].applyTheme(THEMES[t]); }
    };
    setupTheme(pages);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
