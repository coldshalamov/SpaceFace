// MEMORY CENSUS probe (2026-11-28). Where does a Swarm fight's memory go?
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-memory-census.mjs \
//     [--out=.devshots/director/polish/memory-census-1] [--start-round=6] [--b-s=30] [--c-s=150] [--d-s=600]
//     [--snap-title] [--no-worker-snap] [--no-memdump] [--no-snap-last] [--size=1280x720x1] [--no-analyze]
//
// Boots the game on the real graphics chip in headless Chromium (the build the play sessions use), then
// enters Swarm round N on the crucibleLaunch.requestCrucibleRun seam, flies invulnerable, and at
//   (a) title, (b) control + B s, (c) control + C s
// records:
//   - private bytes and working set per browser process, plus a reading every 15 s of the run
//   - Chrome memory-infra detailed dump (protocol Tracing): per-process allocator breakdown
//     (gpu/gl textures+buffers+renderbuffers, v8, blink_gc, partition_alloc, malloc, skia, cc, ...)
//   - Runtime.getHeapUsage for the page isolate and every worker isolate (raw protocol,
//     Target.setAutoAttach flatten)
//   - V8 heap snapshots of the main isolate (title optional, b, c) and the sim worker (c)
//   - a WebGL ledger installed before the game creates its context: every buffer, texture and
//     renderbuffer the game allocated, with bytes, format, mips, source kind and image URL
//   - a three.js census: renderer.info, scene walk (geometry attribute bytes, whether CPU arrays are
//     still held after upload, textures and their retained images), reachability walk from window.SF,
//     asset residency diagnostics and the settled authored-asset (GLB) list
// What an allocation costs the graphics process on this laptop's chip (Intel, D3D11), measured 23 Dec one kind
// at a time: a picture, a render target or a buffer marked DYNAMIC its own size; a mesh buffer marked STATIC
// twice its size (it keeps a copy to edit); a shader program about 1.5 MB, so all 63 declared ones about 90 MB.
// Shader programs are not where a gigabyte goes.
// Snapshots are summarised by scripts/analyze-heap-snapshot.mjs (run automatically at the end).
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const OUT = path.resolve(ROOT, String(argv.out || '.devshots/director/polish/memory-census-1'));
const START_ROUND = Number(argv['start-round'] || 6);
const B_S = Number(argv['b-s'] || 30);
const C_S = Number(argv['c-s'] || 150);
const D_S = Number(argv['d-s'] || 0); // a late point (600 = ten minutes) that shows whether a run stays flat
const SNAP_TITLE = argv['snap-title'] === true; // the snapshot itself takes 2 GB on top of the game
const WORKER_SNAP = argv['no-worker-snap'] !== true;
const SNAP_LAST = argv['no-snap-last'] !== true; // taken after every other reading is saved, so losing the page costs nothing
const MEMDUMP = argv['no-memdump'] !== true;
const WANT = (([w, h, dpr]) => ({ w, h, dpr: dpr || 1 }))(String(argv.size || '1280x720x1').split('x').map(Number));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const log = (s) => console.log(`[memcensus +${((Date.now() - t00) / 1000).toFixed(0)}s] ${s}`);

// --summarize-memdump=<trace.json>: re-read a saved memory-infra trace (no game boot)
if (argv['summarize-memdump']) { console.log(JSON.stringify(summarizeMemoryDump(path.resolve(String(argv['summarize-memdump']))), null, 1)); process.exit(0); }
const { requireGameLock } = await import('./lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-memory-census.mjs');
const { startBenchServer } = await import('./lib/benchServer.mjs');
const { loadPlaywright } = await import('./lib/load-playwright.mjs');
const { installCspSafePlaywrightPolling } = await import('./lib/playwrightCspPolling.mjs');
const { dismissCinematicIntro } = await import('./player-truth/routes.mjs');
const { createHand, HAND_KEYS } = await import('./lib/playHand.mjs');
Object.assign(HAND_KEYS, { KeyF: { key: 'f', vk: 70 }, Enter: { key: 'Enter', vk: 13 } });

const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (_) { return ''; } };

const report = { schema: 'spaceface.memoryCensus.v1', startedAt: new Date().toISOString(), commit: git('rev-parse', '--short=10', 'HEAD'),
  startRound: START_ROUND, points: {}, notes: [], errors: [], marks: [] };
const save = () => writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const mark = (name, extra = {}) => { report.marks.push({ name, at: Date.now() - t00, ...extra }); log(`mark ${name} ${JSON.stringify(extra)}`); };

// ------------------------------------------------------------------ the browser, over its raw protocol
// `host.evaluate(fn, arg)` hands the readings below one debugger for the page and all its workers.
// Playwright's own sessions cannot reach a worker's isolate, so this is a second connection.
async function connectHost(port) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no protocol connection')); });
  const waiting = new Map(); const listeners = []; let next = 1; let pageSession = '';
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); return; }
    for (const fn of listeners) fn(m.method, m.params, m.sessionId === pageSession ? '' : m.sessionId);
  };
  ws.onclose = () => { for (const w of waiting.values()) w.no(new Error('protocol connection closed')); waiting.clear(); };
  const raw = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = next++; waiting.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const { targetInfos } = await raw('Target.getTargets');
  const target = targetInfos.find((t) => t.type === 'page' && t.url.startsWith('http'));
  pageSession = (await raw('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
  const dbg = { on: (fn) => listeners.push(fn), send: (method, params, sessionId) => raw(method, params, sessionId || pageSession) };
  const trace = async (file) => {
    const included = ['disabled-by-default-memory-infra'];
    await raw('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: included, excludedCategories: ['*'], memoryDumpConfig: { allowed_dump_modes: ['background', 'light', 'detailed'], triggers: [] } } });
    await raw('Tracing.requestMemoryDump', { deterministic: false, levelOfDetail: 'detailed' });
    const done = new Promise((ok) => listeners.push((method, params) => { if (method === 'Tracing.tracingComplete') ok(params.stream); }));
    await raw('Tracing.end');
    const stream = await done; const parts = [];
    for (;;) { const c = await raw('IO.read', { handle: stream }); parts.push(Buffer.from(c.data, c.base64Encoded ? 'base64' : 'utf8')); if (c.eof) break; }
    await raw('IO.close', { handle: stream });
    writeFileSync(file, Buffer.concat(parts));
  };
  const processes = async () => {
    const { processInfo } = await raw('SystemInfo.getProcessInfo');
    const type = new Map(processInfo.map((x) => [x.id, x.type]));
    const out = await new Promise((ok, no) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Process -Id ${[...type.keys()].join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.PrivateMemorySize64) $($_.WorkingSet64) $($_.PeakWorkingSet64)" }`], { encoding: 'utf8', windowsHide: true }, (e, text) => (text ? ok(text) : no(e || new Error('no process list')))));
    return out.trim().split(/\r?\n/).map((l) => l.split(' ').map(Number)).map(([pid, priv, ws2, peak]) => ({ pid, type: type.get(pid), privMB: Math.round(priv / 1048576), wsMB: Math.round(ws2 / 1048576), peakWsMB: Math.round(peak / 1048576) }));
  };
  return { evaluate: (fn, arg) => fn(dbg, arg), trace, processes, close: () => ws.close() };
}

// ------------------------------------------------------------------ WebGL ledger (init script)
// Installed before any game script: wraps the WebGL entry points that allocate GPU storage and
// keeps one record per live buffer / texture / renderbuffer. Bytes are logical (what the app asked
// for): uncompressed textures are width*height*bpp per level, compressed are the uploaded byte
// length; generateMipmap adds the rest of the chain. Drivers pad (RGB8 -> RGBA8) and MSAA multiplies.
const LEDGER_SCRIPT = `(() => {
  if (window.__memLedger) return;
  const L = { buffers: new Map(), textures: new Map(), rbs: new Map(), ctxs: [], bitmaps: { created: 0, closed: 0, liveBytes: 0 }, seq: 0 };
  window.__memLedger = L;
  const GL = WebGL2RenderingContext;
  const BPP = {}; // sized internal formats -> bytes per pixel
  const put = (n, b) => { if (GL[n] !== undefined) BPP[GL[n]] = b; };
  [['R8',1],['R8_SNORM',1],['R8UI',1],['R8I',1],['RG8',2],['RG8UI',2],['RGB8',4],['SRGB8',4],['RGB565',2],['RGBA4',2],['RGB5_A1',2],['RGBA8',4],['SRGB8_ALPHA8',4],['RGBA8UI',4],['RGB10_A2',4],['R11F_G11F_B10F',4],['RGB9_E5',4],
   ['R16F',2],['RG16F',4],['RGB16F',8],['RGBA16F',8],['R32F',4],['RG32F',8],['RGB32F',16],['RGBA32F',16],['R16UI',2],['R32UI',4],['RG32UI',8],['RGBA32UI',16],['R32I',4],['RGBA16UI',8],
   ['DEPTH_COMPONENT16',2],['DEPTH_COMPONENT24',4],['DEPTH_COMPONENT32F',4],['DEPTH24_STENCIL8',4],['DEPTH32F_STENCIL8',8],['STENCIL_INDEX8',1]].forEach(([n,b]) => put(n,b));
  const NAMES = {}; for (const k of Object.keys(Object.getPrototypeOf(GL.prototype) === Object.prototype ? GL : GL)) { /* noop */ }
  for (const k in GL) { const v = GL[k]; if (typeof v === 'number' && NAMES[v] === undefined && /^[A-Z0-9_]+$/.test(k)) NAMES[v] = k; }
  const typeBytes = (type) => ({ [GL.UNSIGNED_BYTE]: 1, [GL.BYTE]: 1, [GL.HALF_FLOAT]: 2, [GL.FLOAT]: 4, [GL.UNSIGNED_SHORT]: 2, [GL.SHORT]: 2, [GL.UNSIGNED_INT]: 4, [GL.INT]: 4 }[type] || 1);
  const unsizedBpp = (fmt, type) => {
    const ch = { [GL.RGBA]: 4, [GL.RGB]: 4, [GL.LUMINANCE_ALPHA]: 2, [GL.LUMINANCE]: 1, [GL.ALPHA]: 1, [GL.RED]: 1, [GL.RG]: 2, [GL.DEPTH_COMPONENT]: 1, [GL.DEPTH_STENCIL]: 1 }[fmt] || 4;
    if (type === GL.UNSIGNED_SHORT_5_6_5 || type === GL.UNSIGNED_SHORT_4_4_4_4 || type === GL.UNSIGNED_SHORT_5_5_5_1) return 2;
    if (type === GL.UNSIGNED_INT_24_8) return 4;
    return ch * typeBytes(type);
  };
  const ctxState = new WeakMap();
  const st = (gl) => { let s = ctxState.get(gl); if (!s) { s = { unit: 0, tex: new Map(), buf: new Map(), rb: null }; ctxState.set(gl, s); try { const a = gl.getContextAttributes(); L.ctxs.push({ attrs: a, w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, canvas: gl.canvas && gl.canvas.id || null, webgl2: gl instanceof GL }); } catch (_) {} } return s; };
  const stack = () => { const s = String(new Error().stack || '').split('\\n').slice(3).map((l) => l.trim().replace(/^at /, '')).filter((l) => !/three\\.module|three\\.core|three\\/build|__memLedger|<anonymous>|^Error/.test(l)).slice(0, 6).map((l) => l.replace(/https?:\\/\\/[^/]+/, '').replace(/\\?[^:)]*/, '').slice(0, 140)); return s; };
  const srcOf = (px) => {
    if (!px) return { kind: 'null' };
    if (typeof ImageBitmap !== 'undefined' && px instanceof ImageBitmap) return { kind: 'ImageBitmap', w: px.width, h: px.height };
    if (typeof HTMLImageElement !== 'undefined' && px instanceof HTMLImageElement) return { kind: 'HTMLImageElement', w: px.naturalWidth, h: px.naturalHeight, src: String(px.currentSrc || px.src || '').replace(/^https?:\\/\\/[^/]+/, '').slice(0, 160) };
    if (typeof HTMLCanvasElement !== 'undefined' && px instanceof HTMLCanvasElement) return { kind: 'HTMLCanvasElement', w: px.width, h: px.height };
    if (typeof OffscreenCanvas !== 'undefined' && px instanceof OffscreenCanvas) return { kind: 'OffscreenCanvas', w: px.width, h: px.height };
    if (typeof ImageData !== 'undefined' && px instanceof ImageData) return { kind: 'ImageData', w: px.width, h: px.height };
    if (typeof HTMLVideoElement !== 'undefined' && px instanceof HTMLVideoElement) return { kind: 'HTMLVideoElement' };
    if (ArrayBuffer.isView(px)) return { kind: px.constructor.name, bytes: px.byteLength };
    if (typeof px === 'number') return { kind: 'pbo-offset' };
    return { kind: (px.constructor && px.constructor.name) || typeof px };
  };
  const wrap = (proto, name, fn) => { const orig = proto[name]; if (typeof orig !== 'function') return; proto[name] = function (...a) { return fn.call(this, orig, a); }; };
  const bindTargetOf = (t) => (t >= GL.TEXTURE_CUBE_MAP_POSITIVE_X && t <= GL.TEXTURE_CUBE_MAP_NEGATIVE_Z) ? GL.TEXTURE_CUBE_MAP : t;
  const curTex = (gl, target) => { const s = st(gl); return s.tex.get(s.unit + ':' + bindTargetOf(target)) || null; };
  const texRec = (tex) => { let r = L.textures.get(tex); if (!r) { r = { id: ++L.seq, levels: new Map(), w: 0, h: 0, d: 1, fmt: null, compressed: false, src: null, rt: false, mips: false, storage: false, stack: null, at: performance.now() }; L.textures.set(tex, r); } return r; };
  const setLevel = (r, target, level, bytes, w, h, d, fmt, compressed, src) => {
    const face = target - (target >= GL.TEXTURE_CUBE_MAP_POSITIVE_X && target <= GL.TEXTURE_CUBE_MAP_NEGATIVE_Z ? GL.TEXTURE_CUBE_MAP_POSITIVE_X : target);
    r.levels.set(level + ':' + face, bytes);
    if (level === 0) { r.w = w; r.h = h; r.d = d; r.fmt = fmt; r.compressed = compressed; if (src) r.src = src; r.target = bindTargetOf(target); }
    if (!r.stack && bytes >= 262144) r.stack = stack();
  };
  for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    wrap(P, 'activeTexture', function (o, a) { st(this).unit = a[0] - GL.TEXTURE0; return o.apply(this, a); });
    wrap(P, 'bindTexture', function (o, a) { st(this).tex.set(st(this).unit + ':' + a[0], a[1]); return o.apply(this, a); });
    wrap(P, 'deleteTexture', function (o, a) { L.textures.delete(a[0]); return o.apply(this, a); });
    wrap(P, 'bindBuffer', function (o, a) { st(this).buf.set(a[0], a[1]); return o.apply(this, a); });
    wrap(P, 'deleteBuffer', function (o, a) { L.buffers.delete(a[0]); return o.apply(this, a); });
    wrap(P, 'bufferData', function (o, a) {
      const b = st(this).buf.get(a[0]);
      if (b) { const v = a[1]; const bytes = typeof v === 'number' ? v : (v && v.byteLength) || 0; let r = L.buffers.get(b); if (!r) { r = { id: ++L.seq, uploads: 0, at: performance.now() }; L.buffers.set(b, r); }
        r.bytes = bytes; r.target = NAMES[a[0]]; r.usage = NAMES[a[2]]; r.uploads++; if (!r.stack && bytes >= 1048576) r.stack = stack(); }
      return o.apply(this, a);
    });
    wrap(P, 'bindRenderbuffer', function (o, a) { st(this).rb = a[1]; return o.apply(this, a); });
    wrap(P, 'deleteRenderbuffer', function (o, a) { L.rbs.delete(a[0]); return o.apply(this, a); });
    wrap(P, 'renderbufferStorage', function (o, a) { const rb = st(this).rb; if (rb) L.rbs.set(rb, { w: a[2], h: a[3], fmt: NAMES[a[1]], samples: 1, bytes: a[2] * a[3] * (BPP[a[1]] || 4), stack: stack() }); return o.apply(this, a); });
    wrap(P, 'renderbufferStorageMultisample', function (o, a) { const rb = st(this).rb; if (rb) L.rbs.set(rb, { w: a[3], h: a[4], fmt: NAMES[a[2]], samples: a[1], bytes: a[3] * a[4] * (BPP[a[2]] || 4) * Math.max(1, a[1]), stack: stack() }); return o.apply(this, a); });
    wrap(P, 'framebufferTexture2D', function (o, a) { if (a[3]) { const r = L.textures.get(a[3]); if (r) r.rt = true; } return o.apply(this, a); });
    wrap(P, 'framebufferTextureLayer', function (o, a) { if (a[2]) { const r = L.textures.get(a[2]); if (r) r.rt = true; } return o.apply(this, a); });
    wrap(P, 'generateMipmap', function (o, a) { const t = curTex(this, a[0]); if (t) { const r = texRec(t); r.mips = true; } return o.apply(this, a); });
    wrap(P, 'texStorage2D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); r.storage = true; const [target, levels, ifmt, w, h] = a; const faces = target === GL.TEXTURE_CUBE_MAP ? 6 : 1; const bpp = BPP[ifmt];
        r.levels.clear(); let tot = 0; for (let l = 0; l < levels; l++) tot += Math.max(1, w >> l) * Math.max(1, h >> l) * (bpp || 0) * faces;
        r.storageBytes = bpp ? tot : null; r.w = w; r.h = h; r.d = 1; r.fmt = NAMES[ifmt] || ifmt; r.levelsN = levels; r.target = target; r.compressed = !bpp; r.faces = faces; if (!r.stack && tot >= 262144) r.stack = stack(); }
      return o.apply(this, a);
    });
    wrap(P, 'texStorage3D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); r.storage = true; const [target, levels, ifmt, w, h, d] = a; const bpp = BPP[ifmt]; let tot = 0;
        for (let l = 0; l < levels; l++) tot += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === GL.TEXTURE_3D ? Math.max(1, d >> l) : d) * (bpp || 0);
        r.storageBytes = bpp ? tot : null; r.w = w; r.h = h; r.d = d; r.fmt = NAMES[ifmt] || ifmt; r.levelsN = levels; r.target = target; r.compressed = !bpp; if (!r.stack && tot >= 262144) r.stack = stack(); }
      return o.apply(this, a);
    });
    wrap(P, 'texImage2D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); let w; let h; let ifmt; let fmt; let type; let px;
        if (a.length >= 8) { [, , ifmt, w, h, , fmt, type, px] = a; } else { [, , ifmt, fmt, type, px] = a; w = px && (px.naturalWidth || px.videoWidth || px.width) || 0; h = px && (px.naturalHeight || px.videoHeight || px.height) || 0; }
        const bpp = BPP[ifmt] || unsizedBpp(ifmt, type);
        setLevel(r, a[0], a[1], w * h * bpp, w, h, 1, NAMES[ifmt] || ifmt, false, a[1] === 0 ? srcOf(px) : null); }
      return o.apply(this, a);
    });
    wrap(P, 'texSubImage2D', function (o, a) { const t = curTex(this, a[0]); if (t) { const r = texRec(t); if (a[1] === 0 && !r.src) { const px = a[a.length >= 9 ? 8 : 6]; r.src = srcOf(px); } r.subUploads = (r.subUploads || 0) + 1; } return o.apply(this, a); });
    wrap(P, 'texImage3D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); const [, level, ifmt, w, h, d, , fmt, type, px] = a; const bpp = BPP[ifmt] || unsizedBpp(ifmt, type);
        setLevel(r, a[0], level, w * h * d * bpp, w, h, d, NAMES[ifmt] || ifmt, false, level === 0 ? srcOf(px) : null); }
      return o.apply(this, a);
    });
    wrap(P, 'compressedTexImage2D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); const [target, level, ifmt, w, h, , data] = a; const bytes = typeof data === 'number' ? (a[6] || 0) : (a.length > 7 && typeof a[8] === 'number' ? a[8] : (data && data.byteLength) || 0);
        setLevel(r, target, level, bytes, w, h, 1, NAMES[ifmt] || ifmt, true, level === 0 ? { kind: 'compressed' } : null); }
      return o.apply(this, a);
    });
    wrap(P, 'compressedTexSubImage2D', function (o, a) { const t = curTex(this, a[0]); if (t) { const r = texRec(t); const data = a[7]; const bytes = (data && data.byteLength) || 0; if (r.storage && r.storageBytes == null) { r.csub = (r.csub || 0) + bytes; } r.compressed = true; } return o.apply(this, a); });
    wrap(P, 'compressedTexImage3D', function (o, a) {
      const t = curTex(this, a[0]); if (t) { const r = texRec(t); const [target, level, ifmt, w, h, d, , data] = a; const bytes = (data && data.byteLength) || 0;
        setLevel(r, target, level, bytes, w, h, d, NAMES[ifmt] || ifmt, true, level === 0 ? { kind: 'compressed' } : null); }
      return o.apply(this, a);
    });
    wrap(P, 'compressedTexSubImage3D', function (o, a) { const t = curTex(this, a[0]); if (t) { const r = texRec(t); const data = a[9]; const bytes = (data && data.byteLength) || 0; if (r.storage && r.storageBytes == null) r.csub = (r.csub || 0) + bytes; r.compressed = true; } return o.apply(this, a); });
  }
  if (typeof createImageBitmap === 'function') {
    const cib = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...a) => { const b = await cib(...a); L.bitmaps.created++; L.bitmaps.liveBytes += b.width * b.height * 4; return b; };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () { if (this.width) { L.bitmaps.closed++; L.bitmaps.liveBytes -= this.width * this.height * 4; } return close.call(this); };
  }
  L.texBytes = (r) => { if (r.storage) return r.storageBytes != null ? r.storageBytes : (r.csub || 0); let s = 0; for (const v of r.levels.values()) s += v; if (r.mips && r.levels.size <= (r.target === GL.TEXTURE_CUBE_MAP ? 6 : 1)) s = Math.round(s * 4 / 3); return s; };
  L.summary = (top = 40) => {
    const MB = (b) => +(b / 1048576).toFixed(2);
    const tex = [...L.textures.values()].map((r) => ({ id: r.id, bytes: L.texBytes(r), w: r.w, h: r.h, d: r.d, fmt: r.fmt, compressed: r.compressed, rt: r.rt, mips: r.mips || (r.levelsN > 1) || r.levels.size > 1, levels: r.levelsN || r.levels.size, target: NAMES[r.target] || r.target, src: r.src, stack: r.stack, ageS: +((performance.now() - r.at) / 1000).toFixed(0) }));
    const buf = [...L.buffers.values()];
    const rbs = [...L.rbs.values()];
    const groupTex = {};
    for (const t of tex) { const k = (t.rt ? 'render-target ' : '') + (t.compressed ? 'compressed ' : 'uncompressed ') + (t.fmt || '?') + ' ' + (t.target || '') + ' src=' + (t.src ? t.src.kind : '?'); const g = groupTex[k] || (groupTex[k] = { n: 0, bytes: 0 }); g.n++; g.bytes += t.bytes; }
    const groupBuf = {};
    for (const b of buf) { const k = (b.target || '?') + ' ' + (b.usage || '?'); const g = groupBuf[k] || (groupBuf[k] = { n: 0, bytes: 0 }); g.n++; g.bytes += b.bytes || 0; }
    const sizeHist = {};
    for (const b of buf) { const k = (b.bytes || 0) < 4096 ? '<4KB' : b.bytes < 65536 ? '4-64KB' : b.bytes < 1048576 ? '64KB-1MB' : b.bytes < 8388608 ? '1-8MB' : '>=8MB'; const g = sizeHist[k] || (sizeHist[k] = { n: 0, bytes: 0 }); g.n++; g.bytes += b.bytes || 0; }
    const texBySrc = {};
    for (const t of tex) { if (t.src && t.src.src) { const g = texBySrc[t.src.src] || (texBySrc[t.src.src] = { n: 0, bytes: 0, w: t.w, h: t.h }); g.n++; g.bytes += t.bytes; } }
    const dups = Object.entries(texBySrc).filter(([, g]) => g.n > 1).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 30).map(([src, g]) => ({ src, n: g.n, mb: MB(g.bytes), w: g.w, h: g.h }));
    const stackGroups = {};
    for (const b of buf) { if (!b.stack) continue; const k = b.stack.join(' < '); const g = stackGroups[k] || (stackGroups[k] = { n: 0, bytes: 0 }); g.n++; g.bytes += b.bytes; }
    return {
      totalsMB: { textures: MB(tex.reduce((s, t) => s + t.bytes, 0)), texturesRT: MB(tex.filter((t) => t.rt).reduce((s, t) => s + t.bytes, 0)), texturesCompressed: MB(tex.filter((t) => t.compressed && !t.rt).reduce((s, t) => s + t.bytes, 0)), texturesUncompressedAssets: MB(tex.filter((t) => !t.compressed && !t.rt).reduce((s, t) => s + t.bytes, 0)), buffers: MB(buf.reduce((s, b) => s + (b.bytes || 0), 0)), renderbuffers: MB(rbs.reduce((s, r) => s + r.bytes, 0)) },
      counts: { textures: tex.length, buffers: buf.length, renderbuffers: rbs.length, contexts: L.ctxs.length },
      contexts: L.ctxs, bitmaps: L.bitmaps,
      texturesByKind: Object.entries(groupTex).map(([k, g]) => ({ kind: k, n: g.n, mb: MB(g.bytes) })).sort((a, b) => b.mb - a.mb),
      buffersByKind: Object.entries(groupBuf).map(([k, g]) => ({ kind: k, n: g.n, mb: MB(g.bytes) })).sort((a, b) => b.mb - a.mb),
      bufferSizeHistogram: sizeHist,
      bigBufferCallSites: Object.entries(stackGroups).map(([k, g]) => ({ site: k, n: g.n, mb: MB(g.bytes) })).sort((a, b) => b.mb - a.mb).slice(0, 25),
      topTextures: tex.sort((a, b) => b.bytes - a.bytes).slice(0, top).map((t) => ({ ...t, mb: MB(t.bytes) })),
      topBuffers: buf.slice().sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, top).map((b) => ({ mb: MB(b.bytes || 0), target: b.target, usage: b.usage, uploads: b.uploads, stack: b.stack })),
      renderbuffers: rbs.sort((a, b) => b.bytes - a.bytes).slice(0, top).map((r) => ({ ...r, mb: MB(r.bytes) })),
      duplicateImageUploads: dups,
    };
  };
})();`;

// ------------------------------------------------------------------ three.js census (page)
async function threeCensus() {
  return page.evaluate(async () => {
    const MB = (b) => +(b / 1048576).toFixed(2);
    const S = window.SF.state; const R = S.render || {}; const renderer = R.renderer;
    const out = { at: performance.now(), mode: S.mode, wave: S.run ? S.run.wave : null, entities: S.entities ? S.entities.size : null };
    try { out.info = { memory: { ...renderer.info.memory }, programs: renderer.info.programs ? renderer.info.programs.length : null, render: { ...renderer.info.render } }; } catch (e) { out.info = String(e); }
    try { out.jsHeap = { used: MB(performance.memory.usedJSHeapSize), total: MB(performance.memory.totalJSHeapSize), limit: MB(performance.memory.jsHeapSizeLimit) }; } catch (_) {}
    // ---- linked programs grouped by shader family: how many variants each look costs, and which
    // cache-key fields make them different programs
    try {
      const fams = new Map();
      for (const p of renderer.info.programs || []) {
        const name = String(p.name || p.type || 'unnamed').slice(0, 60);
        const f = fams.get(name) || { name, n: 0, used: 0, keys: [] };
        f.n++; f.used += p.usedTimes || 0; f.keys.push(String(p.cacheKey || '')); fams.set(name, f);
      }
      out.programFamilies = [...fams.values()].sort((a, b) => b.n - a.n).map((f) => {
        const split = f.keys.map((k) => k.split(','));
        const width = Math.max(...split.map((s) => s.length));
        const varying = [];
        for (let i = 0; i < width && f.n > 1; i++) { const vals = new Set(split.map((s) => s[i])); if (vals.size > 1) varying.push({ i, distinct: vals.size, sample: [...vals].slice(0, 4).map((v) => String(v).slice(0, 48)) }); }
        return { name: f.name, n: f.n, used: f.used, keyChars: f.keys.reduce((s, k) => s + k.length, 0), varyingFields: varying.length, varying: varying.slice(0, 14) };
      });
    } catch (e) { out.programFamilies = String(e); }
    // ---- what makes three.js run its transmission pass (a full extra 4x HDR target per camera)
    try {
      const rows = []; const seen = new Set();
      const sc = R.scene;
      sc && sc.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        for (const m of mats) if (m && Number(m.transmission) > 0 && !seen.has(m)) {
          seen.add(m); let chain = ''; for (let q = o, d = 0; q && d < 5; q = q.parent, d++) chain = (q.name || q.type) + (chain ? ' > ' + chain : '');
          rows.push({ material: m.name || m.type, transmission: m.transmission, visible: o.visible, object: chain.slice(0, 160) });
        }
      });
      out.transmission = { resolutionScale: renderer.transmissionResolutionScale, materialsInFlightScene: rows.length, rows: rows.slice(0, 20) };
    } catch (e) { out.transmission = String(e); }
    // ---- same-shape geometries uploaded more than once (each copy is its own set of GL buffers)
    try {
      const byShape = new Map(); let total = 0;
      const sig = (g) => {
        const p = g.attributes && g.attributes.position; if (!p) return null;
        const arr = p.isInterleavedBufferAttribute ? p.data && p.data.array : p.array;
        let h = 2166136261; const n = arr ? Math.min(arr.length, 96) : 0;
        for (let i = 0; i < n; i++) { h ^= Math.round(arr[i] * 1024) | 0; h = Math.imul(h, 16777619); }
        return Object.keys(g.attributes).sort().join('|') + ':' + p.count + ':' + (g.index ? g.index.count : 0) + ':' + (n ? h >>> 0 : 'freed');
      };
      const geoms = new Set(); sc && sc.traverse((o) => { if (o.geometry) geoms.add(o.geometry); });
      for (const g of geoms) { const s = sig(g); if (!s) continue; total++; const e = byShape.get(s) || { sig: s, n: 0, attrs: Object.keys(g.attributes).length + (g.index ? 1 : 0) }; e.n++; byShape.set(s, e); }
      const dups = [...byShape.values()].filter((e) => e.n > 1).sort((a, b) => b.n - a.n);
      out.geometryDuplication = { inScene: total, distinctShapes: byShape.size, extraCopies: dups.reduce((s, e) => s + e.n - 1, 0), extraGlBuffers: dups.reduce((s, e) => s + (e.n - 1) * e.attrs, 0), top: dups.slice(0, 15) };
    } catch (e) { out.geometryDuplication = String(e); }
    // ---- attribute / texture accounting helpers
    const seenBuffers = new Set();
    const attrBytes = (attr) => {
      if (!attr) return { bytes: 0, held: 0, freed: 0 };
      const arr = attr.isInterleavedBufferAttribute ? attr.data && attr.data.array : attr.array;
      if (!arr || !arr.buffer) return { bytes: 0, held: 0, freed: 1 };
      if (arr.byteLength === 0 || arr.length === 0) return { bytes: 0, held: 0, freed: 1 };
      if (seenBuffers.has(arr.buffer)) return { bytes: 0, held: 0, freed: 0, shared: 1 };
      seenBuffers.add(arr.buffer);
      return { bytes: arr.buffer.byteLength, held: 1, freed: 0 };
    };
    const geomBytes = (g) => {
      let bytes = 0; let held = 0; let freed = 0; let attrs = 0;
      const all = [];
      for (const k in g.attributes) all.push(g.attributes[k]);
      if (g.index) all.push(g.index);
      for (const k in g.morphAttributes || {}) for (const a of g.morphAttributes[k] || []) all.push(a);
      for (const a of all) { const r = attrBytes(a); bytes += r.bytes; held += r.held; freed += r.freed; attrs++; }
      return { bytes, held, freed, attrs };
    };
    const seenTexImages = new Set();
    const texInfo = (t) => {
      const img = t.image; let kind = img ? (img.constructor && img.constructor.name) : 'null'; let w = 0; let h = 0; let cpu = 0; let src = null;
      if (t.isCompressedTexture || t.isCompressedArrayTexture) {
        kind = 'compressed'; const mm = t.mipmaps || []; for (const m of mm) { if (m && m.data) cpu += m.data.byteLength || 0; } w = mm[0] ? mm[0].width : (img && img.width) || 0; h = mm[0] ? mm[0].height : (img && img.height) || 0;
      } else if (img) {
        w = img.naturalWidth || img.width || 0; h = img.naturalHeight || img.height || 0;
        if (img.data && img.data.byteLength != null) cpu = img.data.byteLength; // DataTexture
        else if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) cpu = w * h * 4;
        else if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) { cpu = w * h * 4; src = String(img.currentSrc || img.src || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 140); }
        else if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) cpu = w * h * 4;
        else if (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas) cpu = w * h * 4;
        else if (Array.isArray(img)) { kind = 'cube[' + img.length + ']'; for (const f of img) { const fw = f && (f.width || 0); const fh = f && (f.height || 0); w = fw; h = fh; cpu += f && f.data ? f.data.byteLength : fw * fh * 4; } }
      }
      const dup = img && typeof img === 'object' ? seenTexImages.has(img) : false; if (img && typeof img === 'object') seenTexImages.add(img);
      return { name: t.name || '', kind, w, h, cpuBytes: dup ? 0 : cpu, uploaded: t.version > 0, isRT: !!t.isRenderTargetTexture, format: t.format, type: t.type, mipmaps: t.mipmaps ? t.mipmaps.length : 0, genMips: !!t.generateMipmaps, src, userKey: t.userData && (t.userData.sfKey || t.userData.url || t.userData.source) || null };
    };
    // ---- 1) scene walk, grouped by top-level child
    const scene = R.scene;
    const sceneGeoms = new Set(); const sceneMats = new Set(); const sceneTex = new Set();
    const groups = new Map();
    const matTextures = (m, into) => {
      if (!m) return;
      for (const k in m) { const v = m[k]; if (v && v.isTexture) into.add(v); }
      if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) into.add(v); else if (Array.isArray(v)) for (const x of v) if (x && x.isTexture) into.add(x); }
    };
    let objects = 0; let meshes = 0; let instanced = 0; let instances = 0; let visibleMeshes = 0;
    if (scene) {
      for (const top of scene.children) {
        const key = (top.name || top.type || 'unnamed').slice(0, 60) + (top.userData && top.userData.kind ? '#' + top.userData.kind : '');
        const g = groups.get(key) || { key, objects: 0, meshes: 0, geoms: new Set(), mats: new Set(), tex: new Set() };
        groups.set(key, g);
        top.traverse((o) => {
          objects++; g.objects++;
          if (o.geometry) { sceneGeoms.add(o.geometry); g.geoms.add(o.geometry); }
          if (o.isMesh || o.isPoints || o.isLine || o.isSprite) { meshes++; g.meshes++; if (o.visible) visibleMeshes++; }
          if (o.isInstancedMesh) { instanced++; instances += o.count || 0; }
          const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
          for (const m of mats) { sceneMats.add(m); g.mats.add(m); matTextures(m, sceneTex); matTextures(m, g.tex); }
        });
      }
      if (scene.background && scene.background.isTexture) sceneTex.add(scene.background);
      if (scene.environment && scene.environment.isTexture) sceneTex.add(scene.environment);
    }
    // geometry bytes in scene
    let sceneGeomBytes = 0; let sceneHeld = 0; let sceneFreed = 0; const perGeom = new Map();
    for (const g of sceneGeoms) { const r = geomBytes(g); perGeom.set(g, r); sceneGeomBytes += r.bytes; sceneHeld += r.held; sceneFreed += r.freed; }
    // instanced attrs (InstancedMesh.instanceMatrix is not in geometry.attributes)
    let instBytes = 0;
    scene && scene.traverse((o) => { if (o.isInstancedMesh) { instBytes += attrBytes(o.instanceMatrix).bytes; instBytes += attrBytes(o.instanceColor).bytes; } if (o.isSkinnedMesh && o.skeleton && o.skeleton.boneMatrices) instBytes += o.skeleton.boneMatrices.byteLength; });
    out.scene = { objects, meshes, visibleMeshes, instancedMeshes: instanced, instances, geometries: sceneGeoms.size, materials: sceneMats.size, textures: sceneTex.size,
      geometryCpuMB: MB(sceneGeomBytes), instanceAttrMB: MB(instBytes), attributesStillHoldingCpuArray: sceneHeld, attributesFreedAfterUpload: sceneFreed };
    const texRows = [...sceneTex].map(texInfo);
    out.scene.textureCpuRetainedMB = MB(texRows.reduce((s, t) => s + t.cpuBytes, 0));
    out.scene.textureKinds = Object.entries(texRows.reduce((acc, t) => { const k = t.kind + (t.uploaded ? '' : ' (not uploaded)'); const a = acc[k] || (acc[k] = { n: 0, cpuMB: 0 }); a.n++; a.cpuMB += t.cpuBytes / 1048576; return acc; }, {})).map(([k, v]) => ({ kind: k, n: v.n, cpuMB: +v.cpuMB.toFixed(2) })).sort((a, b) => b.cpuMB - a.cpuMB);
    out.scene.topTexturesCpu = texRows.sort((a, b) => b.cpuBytes - a.cpuBytes).slice(0, 25).map((t) => ({ ...t, cpuMB: MB(t.cpuBytes) }));
    out.scene.groups = [...groups.values()].map((g) => { let b = 0; for (const x of g.geoms) b += (perGeom.get(x) || {}).bytes || 0; return { key: g.key, objects: g.objects, meshes: g.meshes, geometries: g.geoms.size, materials: g.mats.size, textures: g.tex.size, geometryMB: MB(b) }; }).sort((a, b) => b.geometryMB - a.geometryMB).slice(0, 40);
    out.scene.topGeometries = [...perGeom.entries()].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 25).map(([g, r]) => ({ name: g.name || '', mb: MB(r.bytes), verts: g.attributes && g.attributes.position ? g.attributes.position.count : 0, attrs: Object.keys(g.attributes || {}).join(','), index: !!g.index, held: r.held, userKey: g.userData && (g.userData.sfKey || g.userData.url || g.userData.source) || null }));
    // ---- 2) reachability walk from window.SF: every three resource reachable from game state,
    // grouped by the path it was first reached through. Resources not in the scene are caches/pools.
    const visited = new WeakSet(); let visits = 0; const LIMIT = 4_000_000;
    const found = { geom: new Map(), tex: new Map(), mat: new Map(), obj: new Map() };
    const geomLongPath = new Map();
    const stackQ = [[window.SF, 'SF', 0]];
    const pathKey = (p) => p.split('.').slice(0, 5).join('.').replace(/\[\d+\]/g, '[]').replace(/\.\d+(\.|$)/g, '.#$1');
    while (stackQ.length && visits < LIMIT) {
      const [o, p, depth] = stackQ.pop();
      if (!o || (typeof o !== 'object' && typeof o !== 'function') || visited.has(o)) continue;
      visited.add(o); visits++;
      if (ArrayBuffer.isView(o) || o instanceof ArrayBuffer) continue;
      if (typeof Node !== 'undefined' && o instanceof Node) continue;
      if (o === window || (typeof WebGL2RenderingContext !== 'undefined' && o instanceof WebGL2RenderingContext)) continue;
      if (o.isBufferGeometry) { if (!found.geom.has(o)) { found.geom.set(o, pathKey(p)); geomLongPath.set(o, p.split('.').slice(3, 16).join('.').replace(/.d+(?=.|$)/g, '.#').slice(0, 200)); } }
      else if (o.isTexture) { if (!found.tex.has(o)) found.tex.set(o, pathKey(p)); }
      else if (o.isMaterial) { if (!found.mat.has(o)) found.mat.set(o, pathKey(p)); }
      else if (o.isObject3D) { if (!found.obj.has(o)) found.obj.set(o, pathKey(p)); }
      if (depth > 60) continue;
      try {
        if (o instanceof Map) { let i = 0; for (const [k, v] of o) { const kk = typeof k === 'string' || typeof k === 'number' ? String(k).slice(0, 40) : '#'; stackQ.push([v, p + '.' + (i++ < 0 ? '' : (/^[\w-]+$/.test(kk) && kk.length < 24 && !/\d{3,}/.test(kk) ? kk : '#')), depth + 1]); if (k && typeof k === 'object') stackQ.push([k, p + '.<key>', depth + 1]); } continue; }
        if (o instanceof Set) { for (const v of o) stackQ.push([v, p + '.<set>', depth + 1]); continue; }
        if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { const v = o[i]; if (v && typeof v === 'object') stackQ.push([v, p + '[]', depth + 1]); } continue; }
        if (typeof o === 'function') continue;
        for (const k of Object.keys(o)) { let v; try { v = o[k]; } catch (_) { continue; } if (v && (typeof v === 'object')) stackQ.push([v, p + '.' + (/^\d+$/.test(k) ? '#' : k), depth + 1]); }
      } catch (_) { /* proxy or exotic */ }
    }
    const reach = { visits, truncated: visits >= LIMIT, geometries: found.geom.size, textures: found.tex.size, materials: found.mat.size, objects3d: found.obj.size };
    const byPath = new Map();
    const bump = (p, f, v) => { const r = byPath.get(p) || { path: p, geoms: 0, geomMB: 0, tex: 0, texCpuMB: 0, objs: 0, mats: 0 }; r[f] += v; byPath.set(p, r); return r; };
    seenBuffers.clear(); for (const g of sceneGeoms) geomBytes(g); // scene arrays counted first so caches show only extra bytes
    let offSceneGeomBytes = 0; let offSceneGeoms = 0; let offSceneHeld = 0;
    for (const [g, p] of found.geom) { if (sceneGeoms.has(g)) continue; offSceneGeoms++; const r = geomBytes(g); offSceneGeomBytes += r.bytes; offSceneHeld += r.held; const row = bump(p, 'geoms', 1); row.geomMB += r.bytes / 1048576; }
    let offSceneTexCpu = 0; let offSceneTex = 0;
    for (const [t, p] of found.tex) { if (sceneTex.has(t)) continue; offSceneTex++; const r = texInfo(t); offSceneTexCpu += r.cpuBytes; const row = bump(p, 'tex', 1); row.texCpuMB += r.cpuBytes / 1048576; }
    for (const [, p] of found.obj) bump(p, 'objs', 1);
    reach.offScene = { geometries: offSceneGeoms, geometryCpuMB: MB(offSceneGeomBytes), attrsHoldingCpu: offSceneHeld, textures: offSceneTex, textureCpuMB: MB(offSceneTexCpu) };
    reach.byPath = [...byPath.values()].map((r) => ({ ...r, geomMB: +r.geomMB.toFixed(2), texCpuMB: +r.texCpuMB.toFixed(2) })).sort((a, b) => (b.geomMB + b.texCpuMB) - (a.geomMB + a.texCpuMB) || b.objs - a.objs).slice(0, 40);
    out.reach = reach;
    // ---- every reachable geometry (scene + pools + caches): same-shape copies and who holds them
    try {
      const sig = (g) => {
        const pos = g.attributes && g.attributes.position; if (!pos) return null;
        const arr = pos.isInterleavedBufferAttribute ? pos.data && pos.data.array : pos.array;
        let h = 2166136261; const n = arr ? Math.min(arr.length, 96) : 0;
        for (let i = 0; i < n; i++) { h ^= Math.round(arr[i] * 1024) | 0; h = Math.imul(h, 16777619); }
        return Object.keys(g.attributes).sort().join('|') + ':' + pos.count + ':' + (g.index ? g.index.count : 0) + ':' + (n ? h >>> 0 : 'freed');
      };
      const byShape = new Map(); let total = 0; let glBuffers = 0; const sharedAttr = new Set(); const sizeHist = { '<1KB': 0, '1-4KB': 0, '4-64KB': 0, '>64KB': 0 };
      for (const [g, path] of found.geom) {
        const s2 = sig(g); if (!s2) continue; total++;
        for (const k in g.attributes) { const a = g.attributes[k]; const key = a.isInterleavedBufferAttribute ? a.data : a; if (!sharedAttr.has(key)) { sharedAttr.add(key); glBuffers++; const arr = key.array; const b = arr ? arr.byteLength : 0; sizeHist[b < 1024 ? '<1KB' : b < 4096 ? '1-4KB' : b < 65536 ? '4-64KB' : '>64KB']++; } }
        if (g.index && !sharedAttr.has(g.index)) { sharedAttr.add(g.index); glBuffers++; }
        const e = byShape.get(s2) || { sig: s2, n: 0, attrs: Object.keys(g.attributes).length + (g.index ? 1 : 0), paths: {}, names: {} };
        e.n++; { const lp = geomLongPath.get(g) || path; e.paths[lp] = (e.paths[lp] || 0) + 1; } const nm = (g.name || '').slice(0, 40); e.names[nm] = (e.names[nm] || 0) + 1; byShape.set(s2, e);
      }
      const dups = [...byShape.values()].filter((e) => e.n > 1).sort((a, b) => (b.n - 1) * b.attrs - (a.n - 1) * a.attrs);
      out.geometryDuplicationAll = { reachable: total, distinctShapes: byShape.size, distinctAttributeBuffers: glBuffers, attributeSizeHistogram: sizeHist,
        extraCopies: dups.reduce((s3, e) => s3 + e.n - 1, 0), extraGlBuffers: dups.reduce((s3, e) => s3 + (e.n - 1) * e.attrs, 0), top: dups.slice(0, 30) };
    } catch (e) { out.geometryDuplicationAll = String(e); }
    // ---- CPU copies of vertex data still held, by who could release them: a package geometry has a
    // release owner (packageCpuDetach, re-decoded on context loss); a procedural one has no source
    // to re-decode from.
    try {
      const seenBuf = new Set(); const cls = { packageHeld: { n: 0, mb: 0 }, packageReleased: { n: 0, mb: 0 }, procedural: { n: 0, mb: 0 } }; const procPaths = new Map(); const pkgHeldPaths = new Map();
      for (const [g, path] of found.geom) {
        let bytes = 0; let empty = 0; let attrs = 0;
        const all = []; for (const k in g.attributes) all.push(g.attributes[k]); if (g.index) all.push(g.index);
        for (const at of all) { const rec = at.isInterleavedBufferAttribute ? at.data : at; const arr = rec && rec.array; attrs++; if (!arr || !arr.byteLength) { empty++; continue; } if (seenBuf.has(arr.buffer)) continue; seenBuf.add(arr.buffer); bytes += arr.buffer.byteLength; }
        const marked = !!(g.userData && g.userData.spacefaceCpuDetach);
        const c = marked ? (empty > 0 && bytes === 0 ? cls.packageReleased : cls.packageHeld) : cls.procedural;
        c.n++; c.mb += bytes / 1048576;
        if (bytes > 0) { const m = marked ? pkgHeldPaths : procPaths; const lp = (geomLongPath.get(g) || path).split('.').slice(0, 7).join('.'); const r = m.get(lp) || { path: lp, n: 0, mb: 0 }; r.n++; r.mb += bytes / 1048576; m.set(lp, r); }
      }
      const top = (m) => [...m.values()].sort((x, y) => y.mb - x.mb).slice(0, 12).map((r) => ({ ...r, mb: +r.mb.toFixed(2) }));
      for (const k in cls) cls[k].mb = +cls[k].mb.toFixed(2);
      out.cpuVertexCopies = { ...cls, proceduralTop: top(procPaths), packageHeldTop: top(pkgHeldPaths) };
    } catch (e) { out.cpuVertexCopies = String(e); }
    try { out.transmissionTargets = renderer.sfTransmissionTargetStats ? renderer.sfTransmissionTargetStats() : null; } catch (_) {}
    // ---- who re-versions a package texture (needsUpdate) and whether its CPU bytes were already
    // released at that moment: a released texture that is re-versioned cannot upload, so every
    // draw of it is refused until a re-decode. Installed on the first census, reported on each.
    try {
      if (!window.__texBumps) {
        let any = null; for (const [t] of found.tex) { any = t; break; }
        let proto = any ? Object.getPrototypeOf(any) : null;
        while (proto && !Object.getOwnPropertyDescriptor(proto, 'needsUpdate')) proto = Object.getPrototypeOf(proto);
        const desc = proto && Object.getOwnPropertyDescriptor(proto, 'needsUpdate');
        if (desc && desc.set) {
          const rows = window.__texBumps = new Map();
          Object.defineProperty(proto, 'needsUpdate', { configurable: true, set(v) {
            try {
              const mark = v === true && this.userData && this.userData.spacefaceCpuDetach;
              if (mark) {
                const released = (!this.mipmaps || this.mipmaps.length === 0) && !(this.source && this.source.data);
                const st = String(new Error().stack || '').split('\n').slice(2, 9).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+/, '').replace(/\?[^:)]*/, '')).join(' < ');
                const key = (released ? 'RELEASED ' : 'held ') + '|' + st;
                const r = rows.get(key) || { n: 0, released, names: {}, stack: st, firstAt: Math.round(performance.now()), lastAt: 0 };
                r.n++; r.lastAt = Math.round(performance.now()); const nm = String(this.name || '?').slice(0, 48); if (Object.keys(r.names).length < 12 || r.names[nm]) r.names[nm] = (r.names[nm] || 0) + 1;
                if (rows.size < 400 || rows.has(key)) rows.set(key, r);
              }
            } catch (_) {}
            desc.set.call(this, v);
            // After a re-version, watch this texture's mip chain: emptying it before the new version
            // reached the GPU is what leaves a draw nothing to upload.
            try {
              if (v === true && this.userData && this.userData.spacefaceCpuDetach && !this.__mipWatch) {
                this.__mipWatch = true; let held = this.mipmaps; const tex = this; const emptied = window.__texEmptied || (window.__texEmptied = new Map());
                Object.defineProperty(this, 'mipmaps', { configurable: true, enumerable: true, get() { return held; }, set(next) {
                  try {
                    if (Array.isArray(next) && next.length === 0 && Array.isArray(held) && held.length > 0) {
                      const rec = renderer.properties.get(tex); const ahead = !rec || rec.__version !== tex.version;
                      const st = String(new Error().stack || '').split('\n').slice(2, 10).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+/, '').replace(/\?[^:)]*/, '')).join(' < ');
                      const key = (ahead ? 'NOT-UPLOADED ' : 'uploaded ') + '|' + st; const r = emptied.get(key) || { n: 0, ahead, names: {}, stack: st, firstAt: Math.round(performance.now()), lastAt: 0 };
                      r.n++; r.lastAt = Math.round(performance.now()); const nm = String(tex.name || '?').slice(0, 48); r.names[nm] = (r.names[nm] || 0) + 1; if (emptied.size < 200 || emptied.has(key)) emptied.set(key, r);
                    }
                  } catch (_) {}
                  held = next;
                } });
              }
            } catch (_) {}
          } });
        }
      }
      out.textureReversions = window.__texBumps ? [...window.__texBumps.values()].sort((x, y) => (y.released - x.released) || (y.n - x.n)).slice(0, 40) : 'no hook';
      out.textureMipsEmptied = window.__texEmptied ? [...window.__texEmptied.values()].sort((x, y) => (y.ahead - x.ahead) || (y.n - x.n)).slice(0, 30) : [];
      { const rows = []; for (const [t] of found.tex) { if (!(t.userData && t.userData.spacefaceCpuDetach)) continue; const rec = renderer.properties.get(t); if (rec && rec.__version !== undefined && rec.__version !== t.version) rows.push({ name: t.name, version: t.version, gpuVersion: rec.__version, mips: t.mipmaps ? t.mipmaps.length : null, compressed: !!t.isCompressedTexture, sourceData: !!(t.source && t.source.data), mark: JSON.stringify(t.userData.spacefaceCpuDetach).slice(0, 160) }); } out.texturesVersionAhead = { n: rows.length, rows: rows.slice(0, 30) }; }
      out.detachDiagnostics = typeof globalThis.__sfPackageDetachDiagnostics === 'function' ? (() => { const d = globalThis.__sfPackageDetachDiagnostics(); return { presentedBlocks: d.presentedBlocks, byCause: (d.presentedBlocksByCause || []).slice(0, 20) }; })() : null;
    } catch (e) { out.textureReversions = String(e); }
    // ---- 3) the game's own residency ledger and authored (GLB) cache
    try { const AR = await import('/src/render/residencyManager.js'); const res = AR.getAssetResidency(renderer); const d = res && typeof res.diagnostics === 'function' ? res.diagnostics() : null; out.residency = d ? JSON.parse(JSON.stringify(d, (k, v) => (Array.isArray(v) && v.length > 60 ? v.slice(0, 60) : v))) : null; try { out.residencyOwnership = res.cacheOwnershipTotals(); } catch (_) {} } catch (e) { out.residency = 'err ' + String(e).slice(0, 160); }
    try {
      const AL = await import('/src/render/assetLoader.js'); const rows = AL.peekSettledAuthoredEntries(renderer) || [];
      const urls = rows.map((r) => String(r.cacheKey));
      const byUrl = {}; for (const u of urls) { const base = u.replace(/[?#].*$/, ''); byUrl[base] = (byUrl[base] || 0) + 1; }
      let primBytes = 0; seenBuffers.clear(); const perUrl = [];
      const sceneArrays = new Set(); for (const g of sceneGeoms) { for (const k in g.attributes) { const a = g.attributes[k]; const arr = a && (a.isInterleavedBufferAttribute ? a.data && a.data.array : a.array); if (arr && arr.buffer) sceneArrays.add(arr.buffer); } }
      for (const r of rows) { let b = 0; let inScene = 0; let prims = 0; for (const p of (r.record && r.record.primitives) || []) { prims++; const g = p && p.geometry; if (g && g.isBufferGeometry) { const before = primBytes; primBytes += geomBytes(g).bytes; b += primBytes - before; if (sceneGeoms.has(g)) inScene++; else { const pa = g.attributes && g.attributes.position; if (pa && pa.array && sceneArrays.has(pa.array.buffer)) inScene++; } } }
        perUrl.push({ key: String(r.cacheKey), file: String(r.cacheKey).replace(/::.*$/, ''), prims, inScenePrims: inScene, cpuMB: MB(b) }); }
      const byFile = {}; for (const u of perUrl) { const f = byFile[u.file] || (byFile[u.file] = { keys: 0, cpuMB: 0, inScene: 0 }); f.keys++; f.cpuMB = +(f.cpuMB + u.cpuMB).toFixed(2); f.inScene += u.inScenePrims; }
      out.authored = { settled: rows.length, distinctUrls: Object.keys(byUrl).length, distinctFiles: Object.keys(byFile).length, filesLoadedUnderSeveralKeys: Object.entries(byFile).filter(([, f]) => f.keys > 1).map(([file, f]) => ({ file, ...f })),
        primitiveCpuMB: MB(primBytes), notInSceneCpuMB: MB(perUrl.filter((u) => u.inScenePrims === 0).reduce((s2, u) => s2 + u.cpuMB * 1048576, 0)), notInScene: perUrl.filter((u) => u.inScenePrims === 0).map((u) => u.key + ' ' + u.cpuMB + 'MB'), perUrl: perUrl.sort((a, b2) => b2.cpuMB - a.cpuMB) };
    } catch (e) { out.authored = 'err ' + String(e).slice(0, 160); }
    try { out.ledger = window.__memLedger ? window.__memLedger.summary(40) : null; } catch (e) { out.ledger = 'err ' + String(e).slice(0, 200); }
    try { const resEntries = performance.getEntriesByType('resource'); const agg = {}; for (const e of resEntries) { const ext = (e.name.match(/\.([a-z0-9]+)(?:$|\?)/i) || [, 'other'])[1].toLowerCase(); const a = agg[ext] || (agg[ext] = { n: 0, transferMB: 0, decodedMB: 0 }); a.n++; a.transferMB += (e.transferSize || 0) / 1048576; a.decodedMB += (e.decodedBodySize || 0) / 1048576; } out.resources = Object.entries(agg).map(([k, v]) => ({ ext: k, n: v.n, decodedMB: +v.decodedMB.toFixed(1) })).sort((a, b) => b.decodedMB - a.decodedMB); out.resourceEntries = resEntries.length; } catch (_) {}
    try { out.dom = { images: document.images.length, canvases: document.querySelectorAll('canvas').length, nodes: document.getElementsByTagName('*').length }; const cv = [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, id: c.id || c.className || '' })).sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 12); out.dom.bigCanvases = cv; } catch (_) {}
    return out;
  });
}

// ------------------------------------------------------------------ main-process debugger (workers, snapshots, memdump)
async function installDebugger() {
  return host.evaluate(async (dbg) => {
    const fs = process.getBuiltinModule('fs');
    const D = globalThis.__memDbg = { sessions: new Map(), snap: null, fs, errors: [] };
    dbg.on((method, params, sessionId) => {
      try {
        if (method === 'Target.attachedToTarget') {
          D.sessions.set(params.sessionId, params.targetInfo);
          dbg.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, params.sessionId).catch(() => {});
          if (params.waitingForDebugger) dbg.send('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {});
        } else if (method === 'Target.detachedFromTarget') D.sessions.delete(params.sessionId);
        else if (method === 'HeapProfiler.addHeapSnapshotChunk' && D.snap && D.snap.session === (sessionId || '')) { fs.writeSync(D.snap.fd, params.chunk); D.snap.bytes += params.chunk.length; }
      } catch (e) { D.errors.push(String(e).slice(0, 200)); }
    });
    await dbg.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await new Promise((r) => setTimeout(r, 500));
    return { sessions: [...D.sessions.values()].map((t) => ({ type: t.type, url: String(t.url).slice(-80) })) };
  });
}
async function isolateUsage() {
  return host.evaluate(async (dbg) => {
    const D = globalThis.__memDbg;
    const MB = (b) => +(b / 1048576).toFixed(1);
    const fmt = (u) => ({ usedMB: MB(u.usedSize), totalMB: MB(u.totalSize), embedderMB: u.embedderHeapUsedSize != null ? MB(u.embedderHeapUsedSize) : null, backingStorageMB: u.backingStorageSize != null ? MB(u.backingStorageSize) : null });
    const out = { page: null, workers: [] };
    try { out.page = fmt(await dbg.send('Runtime.getHeapUsage', {})); } catch (e) { out.page = String(e).slice(0, 120); }
    try { out.dom = await dbg.send('Memory.getDOMCounters', {}); } catch (_) {}
    for (const [sid, t] of D.sessions) {
      try { out.workers.push({ type: t.type, url: String(t.url).replace(/^.*\/\/[^/]+/, '').slice(0, 100), title: t.title, ...fmt(await dbg.send('Runtime.getHeapUsage', {}, sid)) }); } catch (e) { out.workers.push({ type: t.type, url: String(t.url).slice(-80), error: String(e).slice(0, 120) }); }
    }
    return out;
  });
}
async function heapSnapshot(file, which /* 'page' | url substring of worker */) {
  return host.evaluate(async (dbg, { file, which }) => {
    const D = globalThis.__memDbg;
    let session = '';
    if (which !== 'page') { for (const [sid, t] of D.sessions) if (String(t.url).includes(which)) { session = sid; break; } if (!session) return { ok: false, error: `no worker matching ${which}`, workers: [...D.sessions.values()].map((t) => String(t.url).slice(-80)) }; }
    const fd = D.fs.openSync(file, 'w'); D.snap = { fd, session, bytes: 0 };
    const t0 = Date.now(); let before = null; let after = null;
    try { before = await dbg.send('Runtime.getHeapUsage', {}, session || undefined); } catch (_) {}
    try {
      if (session) await dbg.send('HeapProfiler.enable', {}, session); else await dbg.send('HeapProfiler.enable', {});
      const p = { reportProgress: false, captureNumericValue: false, exposeInternals: false };
      if (session) await dbg.send('HeapProfiler.takeHeapSnapshot', p, session); else await dbg.send('HeapProfiler.takeHeapSnapshot', p);
    } catch (e) { D.fs.closeSync(fd); D.snap = null; return { ok: false, error: String(e).slice(0, 200) }; }
    try { after = await dbg.send('Runtime.getHeapUsage', {}, session || undefined); } catch (_) {}
    D.fs.closeSync(fd); const bytes = D.snap.bytes; D.snap = null;
    try { if (session) await dbg.send('HeapProfiler.disable', {}, session); else await dbg.send('HeapProfiler.disable', {}); } catch (_) {}
    return { ok: true, file, bytes, ms: Date.now() - t0, usedBeforeMB: before ? +(before.usedSize / 1048576).toFixed(1) : null, usedAfterGcMB: after ? +(after.usedSize / 1048576).toFixed(1) : null };
  }, { file, which });
}
// Sampling heap profiler (live allocations since start, by stack) on the page and the sim worker.
// A full heap snapshot of the fight overruns the game lock's 8 GB job commit limit (the renderer
// was killed twice mid-snapshot), so the in-fight breakdown comes from this and from queryObjects.
async function startSampling() {
  return host.evaluate(async (dbg) => {
    const D = globalThis.__memDbg;
    const out = [];
    const targets = [['page', undefined]]; for (const [sid, t] of D.sessions) if (/wholeSim/i.test(String(t.url))) targets.push(['sim', sid]);
    for (const [name, sid] of targets) {
      try { await dbg.send('HeapProfiler.enable', {}, sid); await dbg.send('HeapProfiler.startSampling', { samplingInterval: 32768, includeObjectsCollectedByMajorGC: false, includeObjectsCollectedByMinorGC: false }, sid); out.push(name); } catch (e) { out.push(`${name}: ${String(e).slice(0, 100)}`); }
    }
    D.sampling = targets;
    return out;
  });
}
async function samplingProfiles(label) {
  const raw = await host.evaluate(async (dbg) => {
    const D = globalThis.__memDbg;
    const out = {};
    for (const [name, sid] of D.sampling || []) { try { out[name] = (await dbg.send('HeapProfiler.getSamplingProfile', {}, sid)).profile; } catch (e) { out[name] = { error: String(e).slice(0, 120) }; } }
    return out;
  });
  const summary = {};
  for (const [name, prof] of Object.entries(raw)) {
    if (!prof || !prof.head) { summary[name] = prof; continue; }
    writeFileSync(path.join(OUT, `sampling-${name}-${label}.heapprofile`), JSON.stringify(prof));
    const byFn = new Map(); const byUrl = new Map(); const byStack = new Map(); let total = 0;
    const walk = (node, stack) => {
      const cf = node.callFrame || {}; const url = String(cf.url || '').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '');
      const fn = `${cf.functionName || '(anon)'} ${url}:${(cf.lineNumber ?? -1) + 1}`;
      const st = cf.functionName === '(root)' ? stack : [...stack, fn];
      if (node.selfSize) {
        total += node.selfSize;
        byFn.set(fn, (byFn.get(fn) || 0) + node.selfSize);
        byUrl.set(url || '(native)', (byUrl.get(url || '(native)') || 0) + node.selfSize);
        const top = st.slice(-4).reverse().join(' < '); byStack.set(top, (byStack.get(top) || 0) + node.selfSize);
      }
      for (const c of node.children || []) walk(c, st);
    };
    walk(prof.head, []);
    const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ site: k.slice(0, 300), mb: +(v / 1048576).toFixed(2) }));
    summary[name] = { liveSampledMB: +(total / 1048576).toFixed(1), byFunction: top(byFn, 40), byModule: top(byUrl, 30), byStack: top(byStack, 30) };
  }
  return summary;
}
// Every live object of a class, counted with Runtime.queryObjects (no snapshot): three.js classes on
// the page, ArrayBuffers (bytes, size histogram) on the page and in the sim worker.
async function queryObjectCensus() {
  return host.evaluate(async (dbg) => {
    const D = globalThis.__memDbg;
    const run = async (sid, protoExpr, fnDecl) => {
      const g = 'memcensus';
      try {
        const p = await dbg.send('Runtime.evaluate', { expression: protoExpr, objectGroup: g }, sid);
        if (!p.result || !p.result.objectId) return { error: 'no prototype' };
        const q = await dbg.send('Runtime.queryObjects', { prototypeObjectId: p.result.objectId, objectGroup: g }, sid);
        const r = await dbg.send('Runtime.callFunctionOn', { functionDeclaration: fnDecl, objectId: q.objects.objectId, returnByValue: true }, sid);
        return r.result && r.result.value !== undefined ? r.result.value : { error: JSON.stringify(r.exceptionDetails || r.result || {}).slice(0, 300) };
      } catch (e) { return { error: String(e).slice(0, 160) }; } finally { try { await dbg.send('Runtime.releaseObjectGroup', { objectGroup: g }, sid); } catch (_) {} }
    };
    // Every ArrayBuffer by what it holds: vertex data and texture levels are known by their owner,
    // files by their first bytes. What neither names is listed by size.
    const abFn = String(function () {
      const MB = (b) => +(b / 1048576).toFixed(2); const own = globalThis.__memOwners || new Map();
      const kindOf = (b) => {
        const o = own.get(b); if (o) return o;
        if (b.byteLength < 16) return 'tiny';
        let h; try { h = new Uint8Array(b, 0, 16); } catch (_) { return 'detached'; }
        const t = String.fromCharCode(...h);
        if (t.startsWith('glTF')) return 'file: glb';
        if (t.startsWith('\u00abKTX 20')) return 'file: ktx2';
        if (t.startsWith('\0asm')) return 'file: wasm';
        if (t.startsWith('RIFF')) return 'file: ' + t.slice(8, 12);
        if (t.startsWith('OggS')) return 'file: ogg';
        if (t.startsWith('\u0089PNG')) return 'file: png';
        if (t.startsWith('\u00ff\u00d8')) return 'file: jpg';
        if (t.startsWith('ID3') || (h[0] === 255 && (h[1] & 224) === 224)) return 'file: mp3';
        if (/^[\s]*[{[]["\s{[]/.test(t)) return 'file: json';
        if (b.byteLength % 65536 === 0 && b.byteLength >= 1048576 && h.every((x) => x === 0)) return 'wasm memory or zeroed page block';
        return b.byteLength >= 1048576 ? 'unnamed 1 MB and over' : 'unnamed small';
      };
      let total = 0; const kinds = {}; const sizes = {};
      const buffers = new Set(); for (const v of this) { try { buffers.add(v.buffer || v); } catch (_) {} }
      for (const b of buffers) {
        const n = b.byteLength || 0; total += n; const k = kindOf(b);
        const r = kinds[k] || (kinds[k] = { n: 0, mb: 0 }); r.n++; r.mb += n / 1048576;
        if (n >= 262144 && !own.has(b)) { const s = k + ' ' + n; sizes[s] = (sizes[s] || 0) + 1; }
      }
      for (const k in kinds) kinds[k].mb = +kinds[k].mb.toFixed(2);
      const top = Object.entries(sizes).map(([s, n]) => ({ what: s, n, mb: MB(Number(s.split(' ').pop()) * n) })).sort((a, b) => b.mb - a.mb).slice(0, 40);
      return { count: buffers.size, views: this.length, totalMB: MB(total), kinds: Object.entries(kinds).map(([kind, r]) => ({ kind, ...r })).sort((a, b) => b.mb - a.mb), largest: top };
    });
    const ownFn = String(function () {
      const own = globalThis.__memOwners || (globalThis.__memOwners = new Map());
      const put = (a, k) => { const b = a && (a.buffer || a); if (b instanceof ArrayBuffer && !own.has(b)) own.set(b, k); };
      for (const o of this) {
        if (o.isBufferAttribute || o.isInterleavedBuffer) put(o.array, 'vertex data' + (o.usage === 35048 ? ' (rewritten each frame)' : ''));
        else if (o.isTexture) { try { for (const m of o.mipmaps || []) put(m && m.data, 'texture levels, compressed'); const im = o.image; put(im && im.data, 'texture pixels, raw'); if (Array.isArray(im)) for (const f of im) put(f && f.data, 'texture pixels, raw'); } catch (_) {} }
      }
      return own.size;
    });
    // V8 will not list ArrayBuffers by their own prototype, so they are reached through their views.
    const VIEWS = 'Object.getPrototypeOf(Uint8Array.prototype)';
    const out = { page: {}, sim: {} };
    const protoOf = (name) => `(() => { const S = window.SF && window.SF.state; const want = ${JSON.stringify(name)}; const seen = new Set(); let hit = null; const visit = (o) => { if (hit || !o || seen.has(o)) return; seen.add(o); for (let p = Object.getPrototypeOf(o); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) { if (p.constructor && p.constructor.name === want) { hit = p; return; } } }; const sc = S && S.render && S.render.scene; if (sc) { visit(sc); sc.traverse((o) => { visit(o); if (o.geometry) { visit(o.geometry); for (const k in o.geometry.attributes) { const a = o.geometry.attributes[k]; visit(a); if (a && a.data) visit(a.data); } } const m = Array.isArray(o.material) ? o.material[0] : o.material; if (m) { visit(m); for (const k in m) if (m[k] && m[k].isTexture) visit(m[k]); } }); } return hit; })()`;
    const countFn = 'function () { const MB = (b) => +(b / 1048576).toFixed(2); const byCtor = {}; let bytes = 0; const seen = new Set(); let held = 0; let empty = 0; for (const o of this) { const c = (o.constructor && o.constructor.name) || "?"; byCtor[c] = (byCtor[c] || 0) + 1; let arr = null; try { arr = o.isInterleavedBufferAttribute ? null : (o.array || (o.image && o.image.data) || null); } catch (_) {} if (arr && arr.buffer && !seen.has(arr.buffer)) { seen.add(arr.buffer); bytes += arr.buffer.byteLength; if (arr.length) held++; else empty++; } } return { count: this.length, byConstructor: Object.entries(byCtor).sort((a, b) => b[1] - a[1]).slice(0, 12), arrayMB: MB(bytes), withArray: held, emptied: empty }; }';
    for (const name of ['BufferGeometry', 'BufferAttribute', 'InterleavedBuffer', 'Texture', 'Material', 'Object3D', 'WebGLRenderTarget']) out.page[name] = await run(undefined, protoOf(name), countFn);
    for (const name of ['BufferAttribute', 'InterleavedBuffer', 'Texture']) await run(undefined, protoOf(name), ownFn);
    out.page.ArrayBuffer = await run(undefined, VIEWS, abFn);
    await run(undefined, VIEWS, 'function () { delete globalThis.__memOwners; return 0; }');
    out.page.AudioBuffer = await run(undefined, 'AudioBuffer.prototype', 'function () { let b = 0; let s = 0; const big = []; for (const a of this) { const n = a.length * a.numberOfChannels * 4; b += n; s += a.duration; big.push([+(n / 1048576).toFixed(2), +a.duration.toFixed(1), a.numberOfChannels, a.sampleRate]); } big.sort((x, y) => y[0] - x[0]); return { count: this.length, mb: +(b / 1048576).toFixed(1), seconds: +s.toFixed(0), largest: big.slice(0, 20) }; }');
    out.page.WasmMemory = await run(undefined, 'WebAssembly.Memory.prototype', 'function () { return { count: this.length, mb: this.map((m) => +(m.buffer.byteLength / 1048576).toFixed(1)) }; }');
    out.page.HTMLImageElement = await run(undefined, 'HTMLImageElement.prototype', 'function () { let px = 0; const srcs = {}; for (const i of this) { px += (i.naturalWidth || 0) * (i.naturalHeight || 0); const s = String(i.currentSrc || i.src || "").replace(/^https?:\\/\\/[^/]+/, "").replace(/\\/[^/]*$/, "/"); srcs[s] = (srcs[s] || 0) + 1; } return { count: this.length, decodedMBIfDecoded: +(px * 4 / 1048576).toFixed(1), byDir: Object.entries(srcs).sort((a, b) => b[1] - a[1]).slice(0, 10) }; }');
    out.page.ImageBitmap = await run(undefined, 'ImageBitmap.prototype', 'function () { let px = 0; for (const b of this) px += (b.width || 0) * (b.height || 0); return { count: this.length, mb: +(px * 4 / 1048576).toFixed(1) }; }');
    out.page.HTMLCanvasElement = await run(undefined, 'HTMLCanvasElement.prototype', 'function () { let px = 0; const big = []; for (const c of this) { px += c.width * c.height; big.push([c.width * c.height, c.width + "x" + c.height, c.id || String(c.className || ""), c.isConnected]); } big.sort((a, b) => b[0] - a[0]); return { count: this.length, backingMBIfAllocated: +(px * 4 / 1048576).toFixed(1), largest: big.slice(0, 12).map((x) => x.slice(1)) }; }');
    for (const [sid, t] of D.sessions) {
      if (!/wholeSim/i.test(String(t.url))) continue;
      out.sim.ArrayBuffer = await run(sid, VIEWS, abFn);
      out.sim.WasmMemory = await run(sid, 'WebAssembly.Memory.prototype', 'function () { return { count: this.length, mb: this.map((m) => +(m.buffer.byteLength / 1048576).toFixed(1)) }; }');
      out.sim.Map = await run(sid, 'Map.prototype', 'function () { let n = 0; const big = []; for (const m of this) { n += m.size; big.push(m.size); } big.sort((a, b) => b - a); return { count: this.length, entries: n, largest: big.slice(0, 10) }; }');
      out.sim.Array = await run(sid, 'Array.prototype', 'function () { let n = 0; const big = []; for (const a of this) { n += a.length; if (a.length > 5000) big.push(a.length); } big.sort((a, b) => b - a); return { count: this.length, elements: n, largest: big.slice(0, 10) }; }');
      break;
    }
    return out;
  });
}
async function memoryInfraDump(file) {
  // A detailed memory-infra dump of every process: the authoritative per-allocator breakdown.
  await host.trace(file);
}
function summarizeMemoryDump(file) {
  let trace; try { trace = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return { error: String(e).slice(0, 200) }; }
  const events = Array.isArray(trace) ? trace : trace.traceEvents || [];
  const names = {}; for (const e of events) if (e.ph === 'M' && e.name === 'process_name') names[e.pid] = e.args && e.args.name;
  const lab = {}; for (const e of events) if (e.ph === 'M' && e.name === 'process_labels') lab[e.pid] = e.args && e.args.labels;
  const dumps = events.filter((e) => e.ph === 'v' && e.args && e.args.dumps);
  // the last detailed dump id that every process answered
  const byId = new Map(); for (const d of dumps) { const id = d.id; if (!byId.has(id)) byId.set(id, []); byId.get(id).push(d); }
  const ids = [...byId.keys()]; const pick = ids.reverse().find((id) => byId.get(id).some((d) => d.args.dumps.level_of_detail === 'detailed')) ?? ids[0];
  const procs = [];
  const hex = (v) => (typeof v === 'string' ? parseInt(v, 16) : Number(v) || 0);
  // one dump id arrives as several events per process (totals and allocators separately): merge per pid
  const merged = new Map();
  for (const d of byId.get(pick) || []) { const m = merged.get(d.pid) || { pid: d.pid, args: { dumps: { allocators: {}, process_totals: {} } } }; Object.assign(m.args.dumps.allocators, d.args.dumps.allocators || {}); Object.assign(m.args.dumps.process_totals, d.args.dumps.process_totals || {}); merged.set(d.pid, m); }
  for (const d of merged.values()) {
    const al = d.args.dumps.allocators || {}; const totals = d.args.dumps.process_totals || {};
    const size = (n) => (al[n] && al[n].attrs && al[n].attrs.size ? hex(al[n].attrs.size.value) : null);
    const eff = (n) => (al[n] && al[n].attrs && al[n].attrs.effective_size ? hex(al[n].attrs.effective_size.value) : null);
    const names2 = Object.keys(al);
    const roots = [...new Set(names2.map((n) => n.split('/')[0]))];
    const sumChildren = (prefix, depth) => { let s = 0; for (const n of names2) { const parts = n.split('/'); if (parts.length === depth + 1 && n.startsWith(prefix + '/')) s += size(n) ?? sumChildren(n, depth + 1); } return s; };
    const rootRows = roots.map((r) => ({ name: r, mb: +(((size(r) ?? sumChildren(r, 1)) || 0) / 1048576).toFixed(1), effMB: eff(r) != null ? +(eff(r) / 1048576).toFixed(1) : null })).filter((r) => r.mb >= 0.5).sort((a, b) => b.mb - a.mb);
    const kids = {};
    for (const r of ['gpu', 'v8', 'blink_gc', 'partition_alloc', 'malloc', 'cc', 'skia', 'web_cache', 'discardable', 'shared_memory', 'gpumemorybuffer', 'blink_objects', 'canvas', 'media', 'font_caches', 'mojo', 'tracing', 'sqlite', 'leveldatabase', 'site_storage', 'java_heap', 'net', 'components']) {
      const depth2 = names2.filter((n) => n.startsWith(r + '/') && n.split('/').length <= 4);
      if (!depth2.length) continue;
      const rows = depth2.map((n) => ({ name: n.replace(/0x[0-9a-f]+/gi, '#'), mb: +(((size(n) ?? 0)) / 1048576).toFixed(1) })).filter((x) => x.mb >= 1);
      const agg = {}; for (const x of rows) agg[x.name] = +((agg[x.name] || 0) + x.mb).toFixed(1);
      kids[r] = Object.entries(agg).map(([name, mb]) => ({ name, mb })).sort((a, b) => b.mb - a.mb).slice(0, 25);
    }
    procs.push({ pid: d.pid, name: names[d.pid] || null, labels: lab[d.pid] || null,
      privateFootprintMB: totals.private_footprint_bytes != null ? +(hex(totals.private_footprint_bytes) / 1048576).toFixed(1) : null,
      residentMB: totals.resident_set_bytes != null ? +(hex(totals.resident_set_bytes) / 1048576).toFixed(1) : null,
      peakResidentMB: totals.peak_resident_set_size != null ? +(hex(totals.peak_resident_set_size) / 1048576).toFixed(1) : null,
      roots: rootRows.slice(0, 30), children: kids });
  }
  return { dumpId: pick, dumpsSeen: byId.size, processes: procs.sort((a, b) => (b.privateFootprintMB || 0) - (a.privateFootprintMB || 0)) };
}
const appMetrics = () => host.processes().catch((e) => String(e));
const totalsOf = (rows) => (Array.isArray(rows) ? rows.reduce((acc, m) => { acc.privMB += m.privMB; acc.wsMB += m.wsMB; acc[m.type] = (acc[m.type] || 0) + m.privMB; return acc; }, { privMB: 0, wsMB: 0 }) : null);

async function capturePoint(label, { snap = false, workerSnap = false } = {}) {
  const P = { label, at: Date.now() - t00 };
  report.points[label] = P;
  log(`point ${label}: metrics`);
  await page.screenshot({ path: path.join(OUT, `frame-${label}.jpg`), type: 'jpeg', quality: 85, timeout: 20_000 }).catch(() => {}); // what these numbers paid for
  P.appMetrics = await appMetrics();
  P.appTotals = totalsOf(P.appMetrics);
  P.isolates = await isolateUsage().catch((e) => String(e).slice(0, 200));
  if (label !== 'a-title') { log(`point ${label}: sampling profiles`); P.sampling = await samplingProfiles(label).catch((e) => ({ error: String(e).slice(0, 200) })); }
  log(`point ${label}: queryObjects census`);
  P.objects = await Promise.race([sleep(240_000).then(() => ({ error: 'no reply in 240 s' })), queryObjectCensus().catch((e) => ({ error: String(e).slice(0, 200) })), crashed.then(() => ({ error: 'renderer crashed' }))]);
  if (rendererCrashed) { save(); throw new Error(`renderer crashed at point ${label} (queryObjects)`); }
  // Counting objects collects garbage first, so this second reading is what the game really keeps.
  P.appMetricsAfterGc = await appMetrics(); P.isolatesAfterGc = await isolateUsage().catch(() => null);
  log(`point ${label}: census`);
  const c0 = Date.now();
  P.census = await threeCensus().catch((e) => `census failed: ${String(e).slice(0, 300)}`);
  P.censusMs = Date.now() - c0;
  save();
  if (MEMDUMP) {
    log(`point ${label}: memory-infra dump`);
    const f = path.join(OUT, `memdump-${label}.json`);
    try { await memoryInfraDump(f); P.memoryInfra = summarizeMemoryDump(f); P.memoryInfraFile = path.relative(ROOT, f); } catch (e) { P.memoryInfra = { error: String(e).slice(0, 300) }; }
    save();
  }
  if (workerSnap) {
    const ws = Array.isArray(P.isolates?.workers) ? P.isolates.workers : []; const sim = ws.find((w) => /wholeSim/i.test(w.url)) || ws.slice().sort((a, b) => (b.usedMB || 0) - (a.usedMB || 0))[0] || null;
    if (sim && sim.url) {
      log(`point ${label}: worker heap snapshot ${sim.url}`);
      const f = path.join(OUT, `worker-${label}.heapsnapshot`);
      P.workerSnapshot = await Promise.race([sleep(240_000).then(() => ({ ok: false, error: 'no reply in 240 s (the file may still be complete)', file: f })), heapSnapshot(f, sim.url.slice(-40)).catch((e) => ({ ok: false, error: String(e).slice(0, 200) })), crashed.then(() => ({ ok: false, error: 'renderer crashed during the worker snapshot' }))]);
      log(`worker snapshot ${JSON.stringify(P.workerSnapshot)}`);
    }
  }
  if (snap && !rendererCrashed) {
    log(`point ${label}: main heap snapshot`);
    const f = path.join(OUT, `main-${label}.heapsnapshot`);
    const peak = { samples: [] }; const mon = setInterval(() => { appMetrics().then((m) => { if (Array.isArray(m)) peak.samples.push({ t: Date.now() - t00, tab: m.filter((x) => x.type === 'renderer').reduce((s, x) => s + (x.privMB || 0), 0), gpu: m.filter((x) => x.type === 'GPU').reduce((s, x) => s + (x.privMB || 0), 0), total: m.reduce((s, x) => s + (x.privMB || 0), 0) }); }).catch(() => {}); }, 1000);
    P.mainSnapshot = await Promise.race([heapSnapshot(f, 'page').catch((e) => ({ ok: false, error: String(e).slice(0, 200) })), crashed.then(() => ({ ok: false, error: 'renderer crashed during the snapshot' })), sleep(300_000).then(() => ({ ok: false, error: 'timeout 300 s' }))]);
    clearInterval(mon); P.mainSnapshot.memoryDuring = peak.samples;
    log(`snapshot ${JSON.stringify({ ...P.mainSnapshot, memoryDuring: undefined })} peakTab=${Math.max(0, ...peak.samples.map((x) => x.tab))} peakTotal=${Math.max(0, ...peak.samples.map((x) => x.total))}`);
    if (!rendererCrashed) { P.isolatesAfterGc = await isolateUsage().catch(() => null); P.appMetricsAfterGc = await appMetrics(); }
  }
  save();
  if (rendererCrashed) throw new Error(`renderer crashed at point ${label}`);
}

// ------------------------------------------------------------------ boot and route (from probe-owner-baseline)
let server = null; let browser = null; let host = null; let curve = null; let page = null; let cdp = null; let hand = null;
let rendererCrashed = false; let onCrash = null; const crashed = new Promise((r) => { onCrash = r; });
async function waitTitle() {
  await page.waitForLoadState('domcontentloaded', { timeout: 180_000 });
  await page.waitForFunction(() => !!(window.SF && window.SF.state && window.SF.bus), null, { timeout: 240_000 });
  const deadline = Date.now() + 240_000;
  for (;;) {
    const failure = await page.evaluate(() => document.querySelector('.sf-state[data-failure-message]')?.dataset.failureMessage || null).catch(() => null);
    if (failure) throw new Error(`boot failure: ${failure}`);
    const ready = await page.evaluate(() => { const el = document.querySelector('[data-screen="mainMenu"]'); if (!el) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0; }).catch(() => false);
    if (ready) break;
    if (Date.now() > deadline) throw new Error('main menu did not appear within 240 s');
    await sleep(250);
  }
  await dismissCinematicIntro(page, () => {}, { timeout: 30_000 }).catch(() => {});
  await page.waitForFunction(() => { const b = document.querySelector('[data-screen="mainMenu"] [data-action="swarm"], [data-screen="mainMenu"] [data-action="newGame"]'); return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0; }, null, { timeout: 90_000 });
}
const clickButton = (source) => page.evaluate((src) => {
  const re = new RegExp(src, 'i');
  const b = [...document.querySelectorAll('#screens button, #screens [role="button"]')].filter((x) => x.offsetParent !== null && !x.disabled)
    .find((x) => re.test(String(x.textContent || '').replace(/\s+/g, ' ').trim()));
  if (!b) return null;
  b.click();
  return String(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}, source).catch(() => null);
const status = () => page.evaluate(() => {
  const S = window.SF.state; const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  return { live: S.mode === 'flight' && S.timeScale > 0 && S.render?.loadSession?.veil?.holdsSim !== true && !(S.ui && S.ui.docked), playable: Number.isFinite(S.render?.loadSession?.paint?.firstPlayableFrameAt),
    wave: S.run?.wave ?? null, phase: S.run?.phase ?? null, card: vis(document.querySelector('[data-pilot-cards]')), runOver: vis(document.querySelector('.sf-runover__again')),
    speed: (() => { const me = S.entities?.get?.(S.playerId); return me?.vel ? Math.hypot(me.vel.x || 0, me.vel.z || 0) : 0; })(), entities: S.entities?.size ?? null };
}).catch(() => null);
const invuln = () => page.evaluate(() => { try { window.SF.bus.emit('debug:invulnerable', { on: true, probe: true }); } catch (_) {} }).catch(() => {});

/** Fly (hold W, sweep the cursor, fire in bursts) until `untilMs`, handling cards and between-round screens. */
async function fly(untilMs) {
  let lastInv = 0; let burst = 0;
  while (Date.now() < untilMs) {
    if (Date.now() - lastInv > 1000) { lastInv = Date.now(); await invuln(); }
    const st = await status();
    if (!st) { await sleep(300); continue; }
    if (st.card) { hand.releaseAll(); hand.tap('Digit1'); await sleep(400); continue; }
    if (st.runOver) { hand.releaseAll(); report.notes.push(`run over at wave ${st.wave}`); await clickButton('^(Again|Retry|Run it again|Run again|Play again)'); await sleep(2500); continue; }
    if (!st.live) { hand.releaseAll(); const c = await clickButton('^(Launch round \\d+|Launch|Keep going|Continue|Next|Keep current loadout|Start run|Resume)'); if (c) mark('screen-button', { c, wave: st.wave }); await sleep(500); continue; }
    hand.down('KeyW');
    burst = (burst + 1) % 20; hand.trigger(burst < 14);
    await sleep(200);
  }
  hand.releaseAll();
}

try {
  const { chromium } = await loadPlaywright({ disposableScratch: true });
  server = await startBenchServer({ workerBundle: true });
  const port = 20000 + (process.pid % 20000);
  browser = await chromium.launch({ headless: false, args: [`--remote-debugging-port=${port}`, ...(argv['js-flags'] ? [`--js-flags=${argv['js-flags']}`] : [])] });
  page = await browser.newPage({ viewport: { width: WANT.w, height: WANT.h }, deviceScaleFactor: WANT.dpr });
  installCspSafePlaywrightPolling(page);
  const pageLost = (why) => { if (rendererCrashed) return; rendererCrashed = true; report.errors.push(`${why} at +${Math.round((Date.now() - t00) / 1000)} s`); log(why); onCrash(); };
  page.on('crash', () => pageLost('renderer crashed'));
  page.on('pageerror', (e) => { if (report.errors.length < 40) report.errors.push(String(e.message || e).slice(0, 300)); });
  // the WebGL ledger must exist before the game makes its context
  await page.addInitScript({ content: LEDGER_SCRIPT });
  await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  host = await connectHost(port);
  report.curve = [];
  curve = setInterval(() => { host.processes().then((rows) => { const t = totalsOf(rows); report.curve.push({ s: Math.round((Date.now() - t00) / 1000), total: t.privMB, page: t.renderer || 0, gpu: t.GPU || 0 }); save(); if ((t.renderer || 0) < 60 && report.curve.some((x) => x.page > 200)) pageLost('the page process is gone (out of memory?)'); }).catch(() => {}); }, 15_000);
  log('page open'); await Promise.race([waitTitle(), crashed.then(() => { throw new Error('the page died before the title'); })]);
  mark('title', { ledger: await page.evaluate(() => !!window.__memLedger) });
  await page.waitForFunction(() => typeof window.SF.simLaneDiag === 'function', null, { timeout: 120_000 }).catch(() => report.notes.push('no sim worker lane'));
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  report.realm = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
  report.config = await page.evaluate(() => { const S = window.SF.state; const r = S.render.renderer; const v = S.settings?.video || {}; return { gpu: S.render.gpu || null, canvas: r?.domElement ? [r.domElement.width, r.domElement.height] : null, pixelRatio: r?.getPixelRatio?.(), video: v, coi: globalThis.crossOriginIsolated === true }; }).catch(() => null);
  if (report.config?.gpu?.software) throw new Error(`software graphics (${report.config.gpu.renderer}): its memory says nothing about a player's`);
  report.debugger = await installDebugger().catch((e) => ({ error: String(e).slice(0, 300) }));
  log(`debugger ${JSON.stringify(report.debugger)}`);
  hand = createHand(cdp, { w: WANT.w, h: WANT.h });
  hand.start();
  await sleep(8000);
  await capturePoint('a-title', { snap: SNAP_TITLE, workerSnap: SNAP_TITLE && WORKER_SNAP });
  report.sampling = await startSampling().catch((e) => String(e).slice(0, 200));
  log(`sampling ${JSON.stringify(report.sampling)}`);

  // Swarm round N on the launch seam
  await page.waitForFunction(() => { const ui = window.SF.registry?.get?.('ui'); const m = ui && (ui.screenManager || ui.manager); return !!(m && typeof m.hasScreen === 'function' && m.hasScreen('crucibleDraft')); }, null, { timeout: 120_000 }).catch(() => {});
  mark('seam-launch', { round: START_ROUND });
  const res = await page.evaluate(async (round) => {
    const { swarmStartAtRound, swarmArcadeSeedFor } = await import('/src/data/swarmLadder.js');
    const L = await import('/src/ui/crucibleLaunch.js');
    const { SWARM_RULESET } = await import('/src/data/swarmMode.js');
    const start = swarmStartAtRound(String(round));
    const arenaId = L.CRUCIBLE_ARENA_ID;
    const setup = L.crucibleSetupFor({ starterId: L.CRUCIBLE_DEFAULT_STARTER_ID, seed: swarmArcadeSeedFor(arenaId) || L.freshSeed(), arenaId, ruleset: SWARM_RULESET, startWave: start.startWave });
    if (!setup.ok) return { ok: false, issues: (setup.issues || []).map((x) => x.message) };
    const access = window.SF.state.settings && window.SF.state.settings.accessibility; if (access) access.firstLightOffered = true;
    L.requestCrucibleRun(window.SF.bus, setup, SWARM_RULESET);
    return { ok: true, arenaId, wave: start.startWave, hull: setup.value.hullId };
  }, START_ROUND).catch((e) => ({ ok: false, error: String(e).slice(0, 200) }));
  report.seamLaunch = res;
  if (!res.ok) throw new Error(`seam launch failed: ${JSON.stringify(res)}`);
  // to control
  const launchAt = Date.now(); let speed0 = null; let controlAt = null;
  hand.down('KeyW');
  while (Date.now() - launchAt < 400_000) {
    const st = await status();
    if (st && st.live && st.playable) { if (speed0 == null) speed0 = st.speed; if (speed0 > 8 || Math.abs(st.speed - speed0) > 6) { controlAt = Date.now(); break; } }
    else await clickButton('^(Launch round \\d+|Launch|Keep current loadout|Continue|Start run)');
    await sleep(150);
  }
  if (!controlAt) { controlAt = Date.now(); report.notes.push('control not confirmed by movement within 400 s; continuing'); }
  mark('control', { s: +((controlAt - launchAt) / 1000).toFixed(1) });
  await invuln();
  await fly(controlAt + B_S * 1000);
  await capturePoint('b-control+30s');
  await fly(controlAt + C_S * 1000);
  await capturePoint('c-control+150s', { snap: SNAP_LAST && !(D_S > C_S), workerSnap: SNAP_LAST && !(D_S > C_S) });
  if (D_S > C_S) {
    await fly(controlAt + D_S * 1000);
    await capturePoint(`d-control+${D_S}s`, { snap: SNAP_LAST, workerSnap: SNAP_LAST });
  }
  report.final = await status();
} catch (e) {
  report.errors.push(`fatal: ${String(e && e.stack || e).slice(0, 600)}`);
  process.exitCode = 1;
} finally {
  try { hand && hand.stop(); } catch (_) {}
  save();
  clearInterval(curve);
  try { host?.close(); await browser?.close(); } catch (_) {}
  try { await server?.close(); } catch (_) {}
  save();
}
// summarise snapshots (out of process so a huge parse cannot take the game down with it)
const snaps = Object.values(report.points).flatMap((p) => [p.mainSnapshot, p.workerSnapshot]).filter((s) => s && s.ok).map((s) => s.file);
if (argv['no-analyze'] !== true && snaps.length && existsSync(path.join(ROOT, 'scripts/analyze-heap-snapshot.mjs'))) {
  try {
    execFileSync(process.execPath, ['--max-old-space-size=12000', path.join(ROOT, 'scripts/analyze-heap-snapshot.mjs'), `--out=${path.join(OUT, 'heap-summary.json')}`, ...snaps], { stdio: 'inherit' });
  } catch (e) { report.notes.push(`snapshot analysis failed: ${String(e).slice(0, 200)}`); save(); }
}
log(`done -> ${path.relative(ROOT, OUT)}`);
