// FRAME-COST: print the draw census, held-frame experiment, counters and wasted-work ledger that
// scripts/lib/frameCostDiag.mjs wrote into a capture folder.
//   node scripts/frame-cost-report.mjs <out-dir> [--census] [--hold] [--counters] [--waste] [--top=40]
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const flags = new Set(process.argv.slice(3).filter((a) => !a.includes('=')));
const TOP = Number((process.argv.find((a) => a.startsWith('--top=')) || '--top=40').slice(6));
const want = (f) => flags.size === 0 || flags.has(f);
const load = (f) => (existsSync(path.join(dir, f)) ? JSON.parse(readFileSync(path.join(dir, f), 'utf8')) : null);
const q = (a, x) => { if (!a.length) return NaN; const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(x * s.length))]; };
const pad = (v, n) => String(v).padStart(n);

const census = want('--census') && load('draw-census.json');
if (census) {
  console.log(`== DRAW CENSUS: ${census.frames} rAF ticks, wave ${census.wave} ${census.phase}, ships ${census.ships}, entities ${census.entities}, dyn ${census.dyn}, programs ${census.programs}, geometries ${census.geometries}, textures ${census.textures}`);
  const calls = census.infoRows.map((r) => r[0]).filter((x) => x > 0);
  console.log(`renderer.info calls per tick p50 ${q(calls, 0.5)} p90 ${q(calls, 0.9)}; triangles p50 ${q(census.infoRows.map((r) => r[1]), 0.5)}`);
  const total = census.rows.reduce((s, r) => s + r.drawsPerFrame, 0);
  console.log(`draws per rAF tick (sum of rows): ${total.toFixed(1)} (a 30 fps cap on a 60 Hz display draws on every other tick, so a drawn frame is about twice this)`);
  console.log('\n-- by pass (draws per tick)'); for (const [k, v] of Object.entries(census.passes).sort((a, b) => b[1] - a[1])) console.log(`${pad(v, 8)}  ${k}`);
  console.log('\n-- by pass + root (draws/tick, tris/tick, instances/tick, distinct geom×mat, kind, alpha)');
  for (const r of census.rows.slice(0, TOP)) console.log(`${pad(r.drawsPerFrame, 7)} ${pad(r.trisPerFrame, 8)} ${pad(r.instancesPerFrame, 7)} ${pad(r.distinctGeomMat, 5)} ${r.kind}${r.alpha}  ${r.pass} :: ${r.root}  objs[${r.objs.slice(0, 4).join(', ')}] mats[${r.mats.slice(0, 3).join(', ')}]`);
  for (const [i, d] of census.detail.entries()) {
    const draws = d.draws; if (!draws.length) continue;
    console.log(`\n-- detailed frame ${i}: ${draws.length} draws, dyn ${d.dyn}; viewports ${JSON.stringify(d.viewports)}`);
    const by = new Map();
    for (const x of draws) { const k = `${x[0]} :: ${x[1]}`; const a = by.get(k) || { n: 0, tris: 0, inst: 0, pairs: new Map(), objs: new Map() }; a.n++; a.tris += x[8]; if (x[7]) a.inst++; const pk = x[4] + '/' + x[6]; a.pairs.set(pk, (a.pairs.get(pk) || 0) + 1); a.objs.set(x[3], (a.objs.get(x[3]) || 0) + 1); by.set(k, a); }
    for (const [k, a] of [...by.entries()].sort((u, v) => v[1].n - u[1].n).slice(0, TOP)) console.log(`${pad(a.n, 5)} draws ${pad(a.tris, 8)} tris  inst ${pad(a.inst, 3)}  distinct ${pad(a.pairs.size, 4)}  ${k}  {${[...a.objs.entries()].sort((u, v) => v[1] - u[1]).slice(0, 5).map(([n, c]) => `${n}×${c}`).join(', ')}}`);
    // repeats across roots: same geometry+material drawn more than once, not instanced
    const rep = new Map(); for (const x of draws) { if (x[7]) continue; const pk = x[4] + '/' + x[6] + '|' + x[0]; const a = rep.get(pk) || { n: 0, obj: x[3], root: x[1], mat: x[5], pass: x[0] }; a.n++; rep.set(pk, a); }
    const reps = [...rep.values()].filter((a) => a.n > 1).sort((u, v) => v.n - u.n);
    console.log(`   same geometry+material drawn N times without instancing: ${reps.reduce((s, a) => s + a.n, 0)} draws in ${reps.length} sets (would be ${reps.length})`);
    for (const a of reps.slice(0, 14)) console.log(`     ×${a.n}  ${a.obj} / ${a.mat}  in ${a.root}  [${a.pass}]`);
    // same material, different geometry (mergeable / batchable by material)
    const bm = new Map(); for (const x of draws) { const k = x[6] + '|' + x[0]; const a = bm.get(k) || { n: 0, mat: x[5], roots: new Set(), pass: x[0] }; a.n++; a.roots.add(x[1]); bm.set(k, a); }
    const bms = [...bm.values()].sort((u, v) => v.n - u.n);
    console.log(`   distinct materials per pass: ${bms.length}; top by draws:`);
    for (const a of bms.slice(0, 12)) console.log(`     ×${a.n}  ${a.mat}  roots ${a.roots.size}  [${a.pass}]`);
  }
}

const hold = want('--hold') && load('held-frame.json');
if (hold) {
  console.log(`\n== HELD FRAME: route ${hold.route}, canvas ${hold.canvas}, dyn at start ${hold.dynAtStart}, GPU timer query ${hold.timerQuery}${hold.disjoint ? ' (disjoint)' : ''}, ships ${hold.ships}, entities ${hold.entities}${hold.error ? '\nERROR ' + hold.error : ''}`);
  const line = (r) => `${String(r.label).padEnd(44)} calls ${pad(r.calls, 4)} tris ${pad(r.tris, 8)}  cpu-submit p50 ${pad(r.cpuP50, 6)} min ${pad(r.cpuMin, 6)}  finish-bounded p50 ${pad(r.wallP50, 6)} min ${pad(r.wallMin, 6)}${r.gpuP50 != null ? `  gpu-query p50 ${r.gpuP50} min ${r.gpuMin} (n ${r.gpuQueryN})` : ''}${r.viewports ? '  vp ' + JSON.stringify(r.viewports) : ''}`;
  console.log('-- dynamic resolution on one held frame'); for (const r of hold.scale) console.log(line(r));
  console.log('-- route'); for (const r of [hold.full1, hold.native, hold.baseline, hold.baselineAgain, hold.emptyHalf].filter(Boolean)) console.log(line(r));
  const b = hold.baseline;
  console.log(`-- one owner class hidden at a time (delta against all-visible: calls ${b.calls}, cpu ${b.cpuP50}, finish-bounded ${b.wallP50})`);
  for (const r of [...hold.hide].sort((x, y) => (b.calls - y.calls) - (b.calls - x.calls))) console.log(`${String(r.label).padEnd(50)} roots ${pad(r.roots, 4)}  -calls ${pad(b.calls - r.calls, 4)}  -tris ${pad(b.tris - r.tris, 8)}  -cpu ${pad((b.cpuP50 - r.cpuP50).toFixed(2), 6)}  -finish ${pad((b.wallP50 - r.wallP50).toFixed(2), 6)}`);
  console.log('-- top-level scene classes'); for (const t of hold.topLevel) console.log(`   ${t.cls.padEnd(36)} roots ${pad(t.roots, 4)} children ${pad(t.childCount, 5)}  e.g. ${t.sample}`);
}

const counters = want('--counters') && load('counters.json');
if (counters) {
  const F = counters.fields; const rows = counters.rows.filter((r) => r[1] > 0);
  const t0 = rows[0][0]; const secs = Math.ceil((rows[rows.length - 1][0] - t0) / 1000);
  console.log(`\n== COUNTERS: ${rows.length} rAF ticks over ${secs} s (timings in this run are instrument-distorted)`);
  const sum = (f, sel = rows) => sel.reduce((s, r) => s + r[4 + F.indexOf(f)], 0);
  console.log('-- totals in window and per second'); for (const f of F) { const s = sum(f); if (s) console.log(`${pad(s, 10)} ${pad((s / secs).toFixed(1), 9)}/s  ${f}`); }
  // rendered frames: a tick with draw calls
  const di = 4 + F.indexOf('drawCalls'); const drawn = rows.filter((r) => r[di] > 0);
  console.log(`-- drawn ticks ${drawn.length}; draw calls per drawn tick p50 ${q(drawn.map((r) => r[di]), 0.5)} p90 ${q(drawn.map((r) => r[di]), 0.9)}; instanced p50 ${q(drawn.map((r) => r[4 + F.indexOf('drawInstancedCalls')]), 0.5)}; program switches p50 ${q(drawn.map((r) => r[4 + F.indexOf('programSwitches')]), 0.5)}; texture binds p50 ${q(drawn.map((r) => r[4 + F.indexOf('textureBinds')]), 0.5)}; buffer partial uploads p50 ${q(drawn.map((r) => r[4 + F.indexOf('bufferPartialUploads')]), 0.5)}; upload bytes p50 ${q(drawn.map((r) => r[4 + F.indexOf('bufferUploadBytes')]), 0.5)}`);
  // stalls: gap between drawn ticks
  const gaps = []; for (let i = 1; i < drawn.length; i++) gaps.push({ dt: drawn[i][0] - drawn[i - 1][0], row: drawn[i], between: rows.filter((r) => r[0] > drawn[i - 1][0] && r[0] <= drawn[i][0]) });
  const late = gaps.filter((g) => g.dt >= 45); const ontime = gaps.filter((g) => g.dt < 45);
  console.log(`-- frame gaps: on time ${ontime.length}, late (>=45 ms) ${late.length}`);
  const stallFields = ['shaderLinks', 'shaderCompiles', 'textureUploads', 'bufferFullUploads', 'packageDecodes', 'geometryMerges', 'geometryConstructed', 'resourcesDisposed', 'object3dConstructed', 'materialsConstructed', 'planInstantiations', 'graphCloneOperations', 'renderTargetAllocations', 'vfxPoolGrowth'];
  console.log('   event             | share of late gaps holding it | share of on-time gaps | mean count late | on time');
  for (const f of stallFields) { const i = 4 + F.indexOf(f); const has = (g) => g.between.reduce((s, r) => s + r[i], 0); const a = late.filter((g) => has(g) > 0).length / Math.max(1, late.length); const b2 = ontime.filter((g) => has(g) > 0).length / Math.max(1, ontime.length);
    console.log(`   ${f.padEnd(24)} ${pad((100 * a).toFixed(1), 6)}%  ${pad((100 * b2).toFixed(1), 6)}%   ${pad((late.reduce((s, g) => s + has(g), 0) / Math.max(1, late.length)).toFixed(2), 7)} ${pad((ontime.reduce((s, g) => s + has(g), 0) / Math.max(1, ontime.length)).toFixed(2), 7)}`); }
  console.log('-- per second: late gaps | links | texUploads | bufFull | decodes | geoMerges | geoBuilt | disposed | obj3d built | mats built');
  for (let s = 0; s < secs; s++) { const sel = rows.filter((r) => r[0] >= t0 + s * 1000 && r[0] < t0 + (s + 1) * 1000); const lt = late.filter((g) => g.row[0] >= t0 + s * 1000 && g.row[0] < t0 + (s + 1) * 1000).length;
    console.log(`   +${pad(s, 3)}s  ${pad(lt, 3)} | ${['shaderLinks', 'textureUploads', 'bufferFullUploads', 'packageDecodes', 'geometryMerges', 'geometryConstructed', 'resourcesDisposed', 'object3dConstructed', 'materialsConstructed'].map((f) => pad(sum(f, sel), 5)).join(' | ')}`); }
  console.log('-- causes'); for (const f of ['geometryConstructed', 'geometryMerges', 'resourcesDisposed', 'object3dConstructed', 'materialsConstructed', 'shaderLinks', 'textureUploads', 'bufferFullUploads', 'packageDecodes', 'graphCloneOperations', 'planInstantiations']) { const c = counters.causes && counters.causes[f]; if (c) console.log(`   ${f}: ${Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}=${v}`).join(', ')}`); }
}

const waste = want('--waste') && load('waste.json');
if (waste) {
  const ev = waste.ev; const secs = ev.length ? (ev[ev.length - 1][0] - waste.t0) / 1000 : 0;
  console.log(`\n== WASTED WORK LEDGER: ${ev.length} events over ${secs.toFixed(0)} s`);
  for (const kind of ['geo', 'tex']) {
    const ups = ev.filter((e) => e[2] === kind && e[1] === 'up'); const dis = ev.filter((e) => e[2] === kind && e[1] === 'dis');
    const disGpu = dis.filter((e) => e[4] === 1);
    // per signature timeline
    const bySig = new Map(); for (const e of ev) { if (e[2] !== kind) continue; (bySig.get(e[3]) || bySig.set(e[3], []).get(e[3])).push(e); }
    let builtThenDisposed = 0; let rebuilt = 0; let rebuiltBytes = 0; const lifetimes = []; const rebuildGaps = []; const worst = [];
    for (const [sig, list] of bySig) {
      let open = []; let lastDis = null; let reb = 0; let btd = 0;
      for (const e of list) {
        if (e[1] === 'up') { if (lastDis != null && open.length === 0) { reb++; rebuildGaps.push(e[0] - lastDis); rebuiltBytes += e[4]; } open.push(e[0]); }
        else if (e[4] === 1) { if (open.length) { lifetimes.push(e[0] - open.shift()); btd++; } lastDis = e[0]; }
      }
      builtThenDisposed += btd; rebuilt += reb; if (reb) worst.push([reb, sig]);
    }
    console.log(`-- ${kind}: reached the GPU ${ups.length} (${(ups.length / secs).toFixed(1)}/s, ${(ups.reduce((s, e) => s + e[4], 0) / 1048576).toFixed(1)} MB); dispose() calls ${dis.length} (${(dis.length / secs).toFixed(1)}/s), of which had reached the GPU ${disGpu.length}, never drawn ${dis.length - disGpu.length}`);
    console.log(`   uploaded then disposed inside the window: ${builtThenDisposed}; lifetime p50 ${(q(lifetimes, 0.5) / 1000).toFixed(1)} s p10 ${(q(lifetimes, 0.1) / 1000).toFixed(1)} s`);
    console.log(`   same signature uploaded again after its dispose (rebuilt): ${rebuilt} (${(rebuilt / secs).toFixed(2)}/s, ${(rebuiltBytes / 1048576).toFixed(1)} MB re-uploaded); gap p50 ${(q(rebuildGaps, 0.5) / 1000).toFixed(1)} s; distinct signatures ${bySig.size}`);
    for (const [n, sig] of worst.sort((a, b) => b[0] - a[0]).slice(0, 10)) console.log(`     rebuilt ×${n}  ${sig}`);
    const neverDrawn = new Map(); for (const e of dis) if (e[4] === 0) neverDrawn.set(e[3], (neverDrawn.get(e[3]) || 0) + 1);
    for (const [sig, n] of [...neverDrawn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`     disposed without ever drawing ×${n}  ${sig}`);
  }
  const byHash = new Map(); for (const pr of waste.progs) (byHash.get(pr[2]) || byHash.set(pr[2], []).get(pr[2])).push(pr);
  const dup = [...byHash.values()].filter((l) => l.length > 1);
  console.log(`-- programs created in window: ${waste.progs.length}; same cache key created more than once: ${dup.length} keys, ${dup.reduce((s, l) => s + l.length - 1, 0)} repeat links; live duplicate keys at end ${waste.liveProgramDuplicateKeys} of ${waste.livePrograms}`);
  for (const l of dup.slice(0, 8)) console.log(`     ×${l.length} ${l[0][3]} at ${l.map((x) => ((x[0] - waste.t0) / 1000).toFixed(1)).join(', ')} s`);
  const names = new Map(); for (const pr of waste.progs) names.set(pr[3], (names.get(pr[3]) || 0) + 1);
  console.log(`   by name: ${[...names.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}×${v}`).join(', ')}`);
  if (waste.resid.length) {
    const a = waste.resid[0]; const b = waste.resid[waste.resid.length - 1];
    console.log(`-- memory: geometries ${a[2]} -> ${b[2]}, textures ${a[3]} -> ${b[3]}, programs ${a[4]} -> ${b[4]}, entities ${a[5]} -> ${b[5]}`);
    const flat = (o, pre = '', out = {}) => { for (const k in (o || {})) { const v = o[k]; if (typeof v === 'number') out[pre + k] = v; else if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, pre + k + '.', out); } return out; };
    const fa = flat(a[1]); const fb = flat(b[1]); const dsec = (b[0] - a[0]) / 1000;
    console.log('-- residency counters that moved (delta, per second)');
    for (const k of Object.keys(fb)) { const d = fb[k] - (fa[k] || 0); if (d) console.log(`   ${pad(d.toFixed(1), 10)} ${pad((d / dsec).toFixed(2), 8)}/s  ${k}`); }
  }
}
