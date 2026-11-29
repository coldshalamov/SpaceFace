// FRAME-COST, second instrument set for probe-owner-baseline.mjs --owner-ab (measurement only):
//   runTrace      Chrome trace of the renderer main thread: what the native time outside the frame
//                 callback is (style / layout / paint, GL command flush, compositor commit)
//   runOwnerHide  one owner class made undrawable per block of the live fight, an untouched block
//                 between each, a CPU profile per block: callback ms and native ms that vanish
//   runGpuPasses  GPU timer query per renderer.render() pass on a held frame
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pageOwnerHide(arg) {
  const owner = window.SF.registry.get('render'); const scene = owner.scene; const S = window.SF.state;
  const H = window.__fcHide || (window.__fcHide = { pinned: [], hud: null });
  for (const o of H.pinned) { delete o.visible; o.visible = o.__fcWas; delete o.__fcWas; }
  H.pinned = [];
  if (H.hud) { for (const [el, v] of H.hud) el.style.display = v; H.hud = null; }
  const classes = {
    ships: /^GLTFKit_InstancePool|^ship_/,
    brood: /brood/i,
    vfx: /^SF_(VFX|Quarks|Weapon|Trail|Ribbon|Kit|Arcade|Combat|Status|FieldForce|HeavyWeapon|ActionAnswers|NpcMassline|Headlight)|^sf[-_]|^FarLife|^Line$|^Mesh$|worldObjectHover/,
    arena: /^Foundry|^PlaceProp|^GLTFKit_place|^Asteroid|KeyedAsteroid|^Group$/,
    backdrop: /^SpaceBackground|^Parallax/,
  };
  let n = 0; const names = new Set();
  if (arg === 'hud') {
    H.hud = [];
    const canvas = owner.renderer.domElement;
    for (const el of document.body.children) {
      if (el === canvas || el.contains(canvas) || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      H.hud.push([el, el.style.display]); el.style.display = 'none'; n++; names.add(el.id || String(el.className).slice(0, 30) || el.tagName);
    }
  } else if (arg !== 'none') {
    const re = arg === 'world' ? /./ : classes[arg];
    for (const c of scene.children) {
      if (c.isLight || c.isCamera) continue;
      if (!re.test(String(c.name || c.type))) continue;
      c.__fcWas = c.visible;
      Object.defineProperty(c, 'visible', { configurable: true, enumerable: true, get() { return false; }, set(v) { this.__fcWas = v; } });
      H.pinned.push(c); n++;
      if (names.size < 12) names.add(String(c.name || c.type).replace(/\d+/g, '#').slice(0, 40));
    }
  }
  let ships = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship') ships++; } catch (_) { /* A/B only */ }
  return { cond: arg, roots: n, names: [...names], ships, entities: S.entities ? S.entities.size : null, dyn: S.render.dynResScale };
}

function pageLiveState() {
  const S = window.SF.state; const r = S.render.renderer; let ships = 0;
  try { for (const e of S.entities.values()) if (e && e.type === 'ship') ships++; } catch (_) { /* A/B only */ }
  const d = window.__THREE_GAME_DIAGNOSTICS__;
  let lane = null; try { const g = window.SF.simLaneDiag(); lane = { queue: g && g.replyQueue ? g.replyQueue.pending : null, gap: g ? g.msSinceLastAppliedReply : null }; } catch (_) { /* optional */ }
  return { ships, dyn: S.render.dynResScale, calls: d && d.drawCalls != null ? d.drawCalls : (r.info.render.calls || null), lane };
}

function summarizeProfile(p) {
  const byId = new Map(p.nodes.map((n) => [n.id, n])); const parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const memo = new Map();
  const cat = (id) => {
    if (memo.has(id)) return memo.get(id);
    let c = id; let r = 'other';
    while (c != null) {
      const f = byId.get(c).callFrame; const u = String(f.url);
      if (f.functionName === 'drawPreparedFrame') { r = 'draw'; break; }
      if (f.functionName === 'prepareFrame') { r = 'prepare'; break; }
      if (f.functionName === 'runFeelAndUi') { r = 'ui'; break; }
      if (f.functionName === 'npcJobLiveUpdate') { r = 'vfx'; break; }
      if (f.functionName === 'frame' && u.includes('presentationRunner')) { r = 'frameOther'; break; }
      c = parent.get(c);
    }
    memo.set(id, r); return r;
  };
  let total = 0; let idle = 0; let program = 0; let gc = 0; let otherJs = 0; let open = false; const cb = []; let cur = 0;
  const parts = { draw: 0, prepare: 0, ui: 0, vfx: 0, frameOther: 0 };
  for (let i = 0; i < p.samples.length; i++) {
    const id = p.samples[i]; const dt = (p.timeDeltas[i + 1] ?? p.timeDeltas[i] ?? 0) / 1000; total += dt;
    const fn = byId.get(id).callFrame.functionName; const k = cat(id);
    if (k !== 'other') { parts[k] += dt; cur += dt; open = true; continue; }
    if (open) { open = false; if (cur > 2) cb.push(cur); cur = 0; }
    if (fn === '(idle)') idle += dt; else if (fn === '(program)') program += dt; else if (fn === '(garbage collector)') gc += dt; else otherJs += dt;
  }
  cb.sort((a, b) => a - b); const q = (x) => (cb.length ? cb[Math.min(cb.length - 1, Math.floor(x * cb.length))] : NaN);
  const n = Math.max(1, cb.length); const f = (v) => +(v / n).toFixed(2);
  return { seconds: +(total / 1000).toFixed(2), frames: cb.length, fps: +(cb.length / (total / 1000)).toFixed(1),
    callbackMean: f(parts.draw + parts.prepare + parts.ui + parts.vfx + parts.frameOther), callbackP50: +q(0.5).toFixed(2), callbackP95: +q(0.95).toFixed(2),
    draw: f(parts.draw), prepare: f(parts.prepare), vfx: f(parts.vfx), ui: f(parts.ui), frameOther: f(parts.frameOther),
    nativeOutside: f(program), otherJsOutside: f(otherJs), gc: f(gc), busyPerFrame: f(total - idle), idleShare: +(idle / total).toFixed(3) };
}

export async function runOwnerHide({ page, cdp, out, log = () => {}, blockS = 6,
  order = ['none', 'ships', 'none', 'vfx', 'none', 'arena', 'none', 'backdrop', 'none', 'hud', 'none', 'brood', 'none', 'world', 'none'] }) {
  const rows = [];
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  try {
    for (const cond of order) {
      const info = await page.evaluate(pageOwnerHide, cond);
      await sleep(1000);
      await cdp.send('Profiler.start'); await sleep(blockS * 1000);
      const mid = await page.evaluate(pageLiveState).catch(() => null);
      const { profile } = await cdp.send('Profiler.stop');
      const row = { ...info, callsDuring: mid && mid.calls, shipsDuring: mid && mid.ships, dynDuring: mid && mid.dyn, lane: mid && mid.lane, ...summarizeProfile(profile) };
      rows.push(row); log(`hide ${JSON.stringify(row)}`);
    }
  } finally {
    await page.evaluate(pageOwnerHide, 'none').catch(() => {});
    await cdp.send('Profiler.disable').catch(() => {});
  }
  writeFileSync(path.join(out, 'owner-hide.json'), JSON.stringify(rows, null, 1));
  return { file: 'owner-hide.json', rows: rows.length };
}

export async function runTrace({ cdp, out, seconds = 8, log = () => {} }) {
  const events = []; const onData = (d) => { for (const e of d.value) events.push(e); };
  cdp.on('Tracing.dataCollected', onData);
  const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
  try {
    await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible',
      includedCategories: ['toplevel', 'devtools.timeline', 'blink', 'cc', 'gpu', 'viz', 'v8', 'disabled-by-default-devtools.timeline'] } });
  } catch (e) {
    cdp.off('Tracing.dataCollected', onData); log(`trace: unavailable (${String(e).slice(0, 160)})`);
    return { ok: false, why: String(e).slice(0, 200) };
  }
  await sleep(seconds * 1000);
  await cdp.send('Tracing.end'); await Promise.race([done, sleep(60000)]);
  cdp.off('Tracing.dataCollected', onData);
  const names = new Map();
  for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args && e.args.name);
  const isCbEvent = (e) => e.name === 'FunctionCall' && e.args && e.args.data && String(e.args.data.url || '').includes('presentationRunner');
  const count = new Map();
  for (const e of events) if (e.ph === 'X' && isCbEvent(e)) { const k = `${e.pid}:${e.tid}`; count.set(k, (count.get(k) || 0) + 1); }
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!main) {
    const top = new Map(); for (const e of events) if (e.ph === 'X') top.set(e.name, (top.get(e.name) || 0) + 1);
    writeFileSync(path.join(out, 'trace-summary.json'), JSON.stringify({ ok: false, events: events.length, threads: [...new Set(names.values())], names: [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60) }, null, 1));
    log(`trace: no frame callbacks found in ${events.length} events`);
    return { ok: false, why: 'no frame callbacks in trace', events: events.length };
  }
  const [key, frames] = main;
  const X = events.filter((e) => e.ph === 'X' && `${e.pid}:${e.tid}` === key && Number.isFinite(e.dur)).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const self = new Map(); const selfOut = new Map(); const stack = []; let inCb = 0;
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  const close = (until) => {
    while (stack.length && stack[stack.length - 1].end <= until) {
      const t = stack.pop(); const own = Math.max(0, t.dur - t.child);
      add(self, t.name, own); if (!t.inCb) add(selfOut, t.name, own);
      if (t.isCb) inCb--;
      if (stack.length) stack[stack.length - 1].child += t.dur;
    }
  };
  for (const e of X) {
    close(e.ts);
    const isCb = isCbEvent(e);
    stack.push({ name: e.name, end: e.ts + e.dur, dur: e.dur, child: 0, inCb: inCb > 0 || isCb, isCb });
    if (isCb) inCb++;
  }
  close(Infinity);
  const table = (m) => [...m.entries()].map(([k, v]) => [k, +(v / 1000 / frames).toFixed(3)]).filter((r) => r[1] >= 0.02).sort((a, b) => b[1] - a[1]).slice(0, 70);
  const threads = new Map();
  for (const e of events) {
    if (e.ph !== 'X' || !Number.isFinite(e.dur)) continue;
    if (e.name === 'ThreadControllerImpl::RunTask' || e.name === 'RunTask' || e.name === 'ThreadPool_RunTask' || e.name === 'SequenceManager::DoWork') { const k = `${e.pid}:${e.tid}`; threads.set(k, (threads.get(k) || 0) + e.dur); }
  }
  const res = { ok: true, seconds: +((X[X.length - 1].ts - X[0].ts) / 1e6).toFixed(1), frames, events: events.length, mainThread: names.get(key),
    selfOutsideCallbackMsPerFrame: table(selfOut), selfAllMsPerFrame: table(self),
    threadTaskMsPerFrame: [...threads.entries()].map(([k, v]) => [names.get(k) || k, +(v / 1000 / frames).toFixed(2)]).filter((r) => r[1] >= 0.1).sort((a, b) => b[1] - a[1]).slice(0, 16) };
  writeFileSync(path.join(out, 'trace-summary.json'), JSON.stringify(res, null, 1));
  log(`trace: ${events.length} events, ${frames} frames on ${res.mainThread}`);
  return { ok: true, file: 'trace-summary.json' };
}

async function pageGpuPasses(opts) {
  const owner = window.SF.registry.get('render'); const S = window.SF.state; const r = owner.renderer; const scene = owner.scene; const cam = owner.cam.obj; const gl = r.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return { ok: false, why: 'no EXT_disjoint_timer_query_webgl2' };
  const realRaf = window.requestAnimationFrame.bind(window); const parked = [];
  await new Promise((res) => realRaf(() => realRaf(res)));
  window.requestAnimationFrame = (cb) => { parked.push(cb); return 0; };
  await new Promise((res) => realRaf(() => realRaf(res)));
  const was = S.render.dynResScale; const out = { ok: true, scales: {} };
  const route = owner._selectPostRoute(); const draw = () => owner._renderPostRoute(route, scene, cam, owner._bgTime || 0, null, null);
  const px = new Uint8Array(4); const sync = () => { gl.finish(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const pending = []; const origRender = r.render; let depth = 0; let seq = 0; let active = null; let record = false;
  const begin = (label) => { const qy = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, qy); active = { qy, label }; };
  const end = () => { if (!active) return; gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(active); active = null; };
  r.render = function (sc) {
    if (!record || depth > 0) return origRender.apply(this, arguments);
    end();
    const rt = r.getRenderTarget(); const vp = gl.getParameter(gl.VIEWPORT);
    const label = seq + '|' + (sc === scene ? 'WORLD' : String(sc.name || sc.type)) + '|' + (rt ? ((rt.texture && rt.texture.name) || 'rt') + ':' + rt.width + 'x' + rt.height : 'screen') + '|vp ' + vp[2] + 'x' + vp[3];
    seq++;
    begin(label); depth++;
    try { return origRender.apply(this, arguments); } finally { depth--; end(); begin((seq - 1) + 'b|between passes'); }
  };
  try {
    for (const sc of opts.scales) {
      S.render.dynResScale = sc; owner._applySize();
      for (let i = 0; i < 4; i++) { draw(); sync(); }
      const first = pending.length;
      for (let i = 0; i < opts.n; i++) { seq = 0; record = true; begin('0a|before first pass'); draw(); end(); record = false; sync(); }
      out.scales[sc] = { from: first, to: pending.length };
    }
  } catch (e) { out.error = String((e && e.stack) || e).slice(0, 400); }
  r.render = origRender; record = false; if (active) end();
  await new Promise((res) => setTimeout(res, 400));
  out.disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
  for (const sc of Object.keys(out.scales)) {
    const { from, to } = out.scales[sc]; const by = new Map();
    for (let i = from; i < to; i++) {
      const p = pending[i]; if (!gl.getQueryParameter(p.qy, gl.QUERY_RESULT_AVAILABLE)) continue;
      const ms = gl.getQueryParameter(p.qy, gl.QUERY_RESULT) / 1e6;
      (by.get(p.label) || by.set(p.label, []).get(p.label)).push(ms);
    }
    const rows = [...by.entries()].map(([label, a]) => { a.sort((x, y) => x - y); return { label, n: a.length, p50: +a[Math.floor(a.length / 2)].toFixed(3), min: +a[0].toFixed(3) }; });
    out.scales[sc] = { passes: rows, sumP50: +rows.reduce((s2, x) => s2 + x.p50, 0).toFixed(2) };
  }
  for (const p of pending) gl.deleteQuery(p.qy);
  S.render.dynResScale = was; owner._applySize();
  window.requestAnimationFrame = realRaf; for (const cb of parked.splice(0)) realRaf(cb);
  let ships = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship') ships++; } catch (_) { /* census only */ }
  out.ships = ships; out.calls = r.info.render.calls;
  return out;
}

export async function runGpuPasses({ page, out, log = () => {}, scales = [1, 0.6], n = 12 }) {
  const res = await page.evaluate(pageGpuPasses, { scales, n });
  writeFileSync(path.join(out, 'gpu-passes.json'), JSON.stringify(res, null, 1));
  log(`gpu passes: ok ${res.ok} ${res.error || ''} ships ${res.ships}`);
  return { file: 'gpu-passes.json', ok: res.ok, error: res.error || null };
}
