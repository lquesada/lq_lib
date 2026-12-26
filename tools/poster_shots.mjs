// The LQ8 Day poster in every language, in a headless Chrome of its own (no network but this folder).
//   node tools/poster_shots.mjs previews [lang,lang]         -> docs/day/og/<lang>.jpg, the pictures the chats show with a link
//   node tools/poster_shots.mjs check <outDir> [lang,lang]   -> <outDir>/<lang>_1080.png, _2160.png, the same with _dated and _local, and exit 1 if a text leaves its
//                                                               place, touches another one, or gets too small to read
// Run "previews" after changing a poster text or poster.js. Chrome: $CHROME or google-chrome; profile in $TMPDIR.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, normalize } from "node:path";
const docs = new URL("../docs", import.meta.url).pathname, [mode, ...rest] = process.argv.slice(2);
if (mode !== "previews" && mode !== "check") { console.error("usage: see the top of this file"); process.exit(2); }
const out = mode === "check" ? rest.shift() : join(docs, "day/og"); mkdirSync(out, { recursive: true });
const all = Object.keys(JSON.parse(readFileSync(join(docs, "day/fonts/index.json"), "utf8")));
const langs = rest[0] ? rest[0].split(",") : all;
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".webp": "image/webp", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const srv = createServer((q, a) => {
  let p = join(docs, normalize(decodeURIComponent(new URL(q.url, "http://x").pathname))); if (p.endsWith("/")) p += "index.html";
  if (!existsSync(p)) { a.writeHead(404).end(); return; }
  a.writeHead(200, { "content-type": TYPE[extname(p)] || "application/octet-stream" }).end(readFileSync(p));
}).listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}/`, prof = mkdtempSync(join(tmpdir(), "poster-"));
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--lang=en-US", `--user-data-dir=${prof}`, "--remote-debugging-port=0", "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, TZ: process.env.POSTER_TZ || "Europe/Zurich" } });
let bad = 0;
try {
  const port = await new Promise((ok, no) => { let s = ""; chrome.stderr.on("data", (d) => { s += d; const m = s.match(/ws:\/\/127\.0\.0\.1:(\d+)/); if (m) ok(m[1]); }); chrome.once("exit", no); });
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const wait = new Map(); let loaded, errs = [];
  ws.addEventListener("message", (m) => { const j = JSON.parse(m.data); if (j.id) { wait.get(j.id)(j); wait.delete(j.id); } else if (j.method === "Page.loadEventFired") loaded(); else if (j.method === "Runtime.exceptionThrown") errs.push(j.params.exceptionDetails.exception?.description); });
  const cmd = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => { const r = (await cmd("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await cmd("Page.enable"); await cmd("Runtime.enable");
  for (const l of langs) {
    const done = new Promise((r) => { loaded = r; });
    await cmd("Page.navigate", { url: base + (l === "en" ? "day/?lang=en" : l + "/day/") }); await done;
    const shot = (w, local, card, type, q, dated = false) => ev(`LQPoster.ready.then(() => { const c = document.createElement('canvas'), r = LQPoster.draw(c, ${w}, ${local ? "LQPoster.localTimes()" : "null"}, ${card}, ${dated}); return { r, d: c.toDataURL('${type}', ${q}).split(',')[1] }; })`);
    if (mode === "previews") {
      const s = await shot(1200, false, true, "image/jpeg", 0.82); writeFileSync(join(out, l + ".jpg"), Buffer.from(s.d, "base64"));
      continue;
    }
    for (const [w, local, dated] of [[1080, false, false], [2160, false, false], [1080, true, false], [1080, false, true], [2160, false, true], [1080, true, true]]) {
      const s = await shot(w, local, false, "image/png", 1, dated), no = [];
      writeFileSync(join(out, `${l}_${w}${dated ? "_dated" : ""}${local ? "_local" : ""}.png`), Buffer.from(s.d, "base64"));
      s.r.forEach((a, i) => {
        if (a.x0 < 50 || a.x1 > 1030 || a.y0 < 30 || a.y1 > 1320) no.push(`outside: ${a.s} ${[a.x0, a.x1, a.y0, a.y1].map(Math.round)}`);
        if (a.size < 17) no.push(`small ${a.size}: ${a.s}`);
        s.r.slice(i + 1).forEach((b) => { if (a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 4 && b.y0 < a.y1 - 4) no.push(`touching: ${a.s} / ${b.s}`); });
      });
      const small = Math.min(...s.r.map((a) => a.size));
      if (w === 1080 && !local && !dated) console.log(`${l}\tsmallest ${small}\t${s.r.slice(-11).filter((a) => a.size < 28).map((a) => a.size).join(" ")}`);
      no.forEach((n) => console.log(`${l} ${w}${dated ? " dated" : ""}${local ? " local" : ""}\t${n}`)); bad += no.length;
    }
    errs.forEach((e) => { console.log(l, e); bad++; }); errs = [];
  }
  ws.close();
} finally { chrome.kill(); await new Promise((r) => chrome.once("exit", r)); srv.close(); srv.closeAllConnections?.(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) {} }
if (mode === "check") console.log(bad ? `${bad} problem(s)` : `${langs.length} languages: every text in its place`);
process.exit(bad ? 1 : 0);
