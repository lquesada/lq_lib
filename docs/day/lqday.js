// Made by tools/build_docs_translations.py from live/lqlive.js: change it there.
(function () {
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
  window.LQDay = { hours: DAY_HOURS, day: lqDay, ics: lqDayIcs, chat: 'https://t.me/lq8mode' };
})();
