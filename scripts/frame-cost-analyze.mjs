// FRAME-COST: read a V8 .cpuprofile of a fight (scripts/lib/frameCostDiag.mjs) frame by frame.
//   node scripts/frame-cost-analyze.mjs <fight.cpuprofile> [--root=frame] [--depth=9] [--min=0.15] [--slow=33] [--flat=70] [--focus=<fn>]
// Frames are the contiguous sample runs whose stack holds the root function (the presentation
// runner's rAF callback). Everything is reported as inclusive ms per frame, for all frames and for
// the slow ones (callback >= --slow ms) beside the typical ones (callback <= median), because the
// p95 is made in the slow frames.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const arg = Object.fromEntries(process.argv.slice(3).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const ROOT_FN = String(arg.root || 'frame'); const ROOT_URL = String(arg['root-url'] || 'presentationRunner');
const DEPTH = Number(arg.depth || 9); const MIN = Number(arg.min || 0.15); const SLOW = Number(arg.slow || 33); const FLAT = Number(arg.flat || 70);
const p = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map(); for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
const short = (u) => String(u || '').replace(/^.*\/(src|node_modules|vendor)\//, '$1/').replace(/\?.*$/, '');
const label = (n) => `${n.callFrame.functionName || '(anon)'} ${short(n.callFrame.url)}${n.callFrame.url ? ':' + (n.callFrame.lineNumber + 1) : ''}`;
const fkey = (n) => `${n.callFrame.functionName || '(anon)'}|${short(n.callFrame.url)}|${n.callFrame.lineNumber}`;
const isRoot = (n) => n.callFrame.functionName === ROOT_FN && String(n.callFrame.url).includes(ROOT_URL);
// stack (root-first) per node id, and the index of the frame root in it
const stackOf = new Map();
const stack = (id) => { let s = stackOf.get(id); if (s) return s; s = []; let c = id; while (c != null) { s.push(c); c = parent.get(c); } s.reverse(); stackOf.set(id, s); return s; };
const rootIdx = new Map();
for (const n of p.nodes) { const s = stack(n.id); let ri = -1; for (let i = 0; i < s.length; i++) if (isRoot(byId.get(s[i]))) { ri = i; break; } rootIdx.set(n.id, ri); }

// ---- frames
const frames = []; let cur = null; let total = 0; const outside = new Map(); let gcIn = 0; let gcOut = 0;
for (let i = 0; i < p.samples.length; i++) {
  const id = p.samples[i]; const dt = (p.timeDeltas[i + 1] ?? p.timeDeltas[i] ?? 0) / 1000; total += dt;
  const n = byId.get(id); const ri = rootIdx.get(id);
  const isGc = n.callFrame.functionName === '(garbage collector)';
  if (ri >= 0 || (isGc && cur && cur.open)) {
    if (!cur || !cur.open) { cur = { ms: 0, self: new Map(), open: true, gc: 0 }; frames.push(cur); }
    cur.ms += dt; cur.self.set(id, (cur.self.get(id) || 0) + dt); if (isGc) { cur.gc += dt; gcIn += dt; }
  } else {
    if (cur) cur.open = false;
    if (isGc) gcOut += dt;
    // top-level entry outside the frame: first non-root function
    const s = stack(id); const top = s.length > 1 ? byId.get(s[1]) : n; const k = label(top);
    outside.set(k, (outside.get(k) || 0) + dt);
  }
}
const F = frames.filter((f) => f.ms > 2); // sampling slivers are not frames
const q = (a, x) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(x * s.length))]; };
const ms = F.map((f) => f.ms); const medMs = q(ms, 0.5);
const slow = F.filter((f) => f.ms >= SLOW); const typ = F.filter((f) => f.ms <= medMs);
console.log(`profile ${(total / 1000).toFixed(1)} s, ${p.samples.length} samples; frames ${F.length} (${(F.length / (total / 1000)).toFixed(1)}/s)`);
console.log(`callback ms (profiled): p50 ${medMs.toFixed(1)} p90 ${q(ms, 0.9).toFixed(1)} p95 ${q(ms, 0.95).toFixed(1)} p99 ${q(ms, 0.99).toFixed(1)} max ${Math.max(...ms).toFixed(1)}; >=${SLOW} ms: ${slow.length} (${(100 * slow.length / F.length).toFixed(1)}%)`);
console.log(`GC inside frames ${(gcIn / F.length).toFixed(2)} ms/frame; GC outside ${(gcOut / F.length).toFixed(2)} ms/frame`);
console.log('\n== main thread outside the frame callback (ms per frame) ==');
for (const [k, v] of [...outside.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`${(v / F.length).toFixed(2).padStart(7)}  ${k}`);

// ---- inclusive per path under the frame root, per group
function inclusiveByPath(group) {
  const m = new Map(); // path key (function chain below root) -> ms
  for (const f of group) for (const [id, dt] of f.self) {
    const s = stack(id); const ri = rootIdx.get(id); if (ri < 0) { const k = 'ROOT>(garbage collector)'; m.set(k, (m.get(k) || 0) + dt); continue; }
    let k = 'ROOT'; m.set(k, (m.get(k) || 0) + dt);
    for (let i = ri + 1; i < s.length && i <= ri + DEPTH; i++) { k += '>' + fkey(byId.get(s[i])); m.set(k, (m.get(k) || 0) + dt); }
  }
  return m;
}
function inclusiveByFn(group) {
  const m = new Map(); const selfM = new Map();
  for (const f of group) for (const [id, dt] of f.self) {
    const s = stack(id); const seen = new Set();
    for (let i = Math.max(0, rootIdx.get(id)); i < s.length; i++) { const k = fkey(byId.get(s[i])); if (seen.has(k)) continue; seen.add(k); m.set(k, (m.get(k) || 0) + dt); }
    const sk = fkey(byId.get(id)); selfM.set(sk, (selfM.get(sk) || 0) + dt);
  }
  return { m, selfM };
}
const pAll = inclusiveByPath(F); const pSlow = inclusiveByPath(slow); const pTyp = inclusiveByPath(typ);
const per = (m, k, n) => ((m.get(k) || 0) / Math.max(1, n));
console.log(`\n== call tree under ${ROOT_FN} (inclusive ms per frame: all | typical <=p50 | slow >=${SLOW}) ==`);
const keys = [...pAll.keys()].filter((k) => per(pAll, k, F.length) >= MIN || per(pSlow, k, slow.length) >= MIN * 2);
keys.sort((a, b) => {
  const A = a.split('>'); const B = b.split('>');
  for (let i = 0; i < Math.min(A.length, B.length); i++) { if (A[i] !== B[i]) { const pa = A.slice(0, i + 1).join('>'); const pb = B.slice(0, i + 1).join('>'); return (pAll.get(pb) || 0) - (pAll.get(pa) || 0); } }
  return A.length - B.length;
});
for (const k of keys) {
  const parts = k.split('>'); const last = parts[parts.length - 1].split('|');
  const name = parts.length === 1 ? 'frame (whole callback)' : `${last[0]} ${last[1] || ''}${last[2] != null && last[1] ? ':' + (Number(last[2]) + 1) : ''}`;
  console.log(`${per(pAll, k, F.length).toFixed(2).padStart(6)} ${per(pTyp, k, typ.length).toFixed(2).padStart(6)} ${per(pSlow, k, slow.length).toFixed(2).padStart(6)}  ${'  '.repeat(parts.length - 1)}${name}`);
}
const fa = inclusiveByFn(F); const fs = inclusiveByFn(slow); const ft = inclusiveByFn(typ);
const show = (title, mA, mT, mS, n) => {
  console.log(`\n== ${title} (ms per frame: all | typical | slow | slow-typical) ==`);
  const ks = [...mA.keys()].sort((a, b) => (mA.get(b) || 0) - (mA.get(a) || 0)).slice(0, n);
  for (const k of ks) { const [fn, url, line] = k.split('|'); const a = per(mA, k, F.length); const t = per(mT, k, typ.length); const s = per(mS, k, slow.length);
    console.log(`${a.toFixed(2).padStart(6)} ${t.toFixed(2).padStart(6)} ${s.toFixed(2).padStart(6)} ${(s - t).toFixed(2).padStart(6)}  ${fn} ${url}${url ? ':' + (Number(line) + 1) : ''}`); }
};
show('self time by function', fa.selfM, ft.selfM, fs.selfM, FLAT);
show('inclusive time by function', fa.m, ft.m, fs.m, FLAT);
// self by file
const fileOf = (m) => { const o = new Map(); for (const [k, v] of m) { const u = k.split('|')[1] || k.split('|')[0]; o.set(u, (o.get(u) || 0) + v); } return o; };
show('self time by file', fileOf(fa.selfM), fileOf(ft.selfM), fileOf(fs.selfM), 40);
if (arg.focus) {
  const want = String(arg.focus); const callers = new Map(); let tot = 0;
  for (const f of F) for (const [id, dt] of f.self) { const s = stack(id); const i = s.findIndex((x) => byId.get(x).callFrame.functionName === want); if (i < 0) continue; tot += dt;
    const chain = s.slice(Math.max(0, i - 5), i).map((x) => byId.get(x).callFrame.functionName || '(anon)').join(' > '); callers.set(chain, (callers.get(chain) || 0) + dt); }
  console.log(`\n== callers of ${want}: ${(tot / F.length).toFixed(2)} ms/frame ==`);
  for (const [k, v] of [...callers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${(v / F.length).toFixed(2).padStart(6)}  ${k}`);
}
