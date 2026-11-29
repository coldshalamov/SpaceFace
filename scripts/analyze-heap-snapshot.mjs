// V8 .heapsnapshot summariser (memory census, 2026-11-28). No dependencies; parses snapshots too big
// for JSON.parse by scanning the byte buffer, computes the dominator tree (Cooper-Harvey-Kennedy over
// strong edges) and reports where retained memory sits:
//
//   node --max-old-space-size=8000 scripts/analyze-heap-snapshot.mjs [--out=summary.json] a.heapsnapshot [b.heapsnapshot ...]
//
// Per snapshot: totals by node type, top classes by self/retained size and count, three.js object
// counts, ArrayBuffer backing stores grouped by the owner chain that retains them, the biggest
// individual retainers with their path from the GC roots, biggest strings, detached DOM. Consecutive
// main-isolate snapshots are diffed by class and by objects whose id is newer than the previous
// snapshot (survivors of the snapshot's forced GC = leak candidates).
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const outArg = args.find((a) => a.startsWith('--out='));
const files = args.filter((a) => !a.startsWith('--'));
const MB = (b) => +(b / 1048576).toFixed(2);

function findSeq(buf, seq, from = 0) { return buf.indexOf(Buffer.from(seq), from); }

function parseNumbers(buf, start, count, Arr) {
  const out = new Arr(count); let i = start; let n = 0; const len = buf.length;
  while (n < count && i < len) {
    let c = buf[i];
    while (c < 48 || c > 57) { if (c === 93 /* ] */) return { out, end: i, n }; c = buf[++i]; }
    let v = 0;
    while (c >= 48 && c <= 57) { v = v * 10 + (c - 48); c = buf[++i]; }
    out[n++] = v;
  }
  return { out, end: i, n };
}

function parseSnapshot(file) {
  const buf = readFileSync(file);
  const nodesAt = findSeq(buf, '"nodes":[');
  const head = buf.subarray(0, nodesAt).toString('utf8').replace(/,\s*$/, '') + '}';
  const meta = JSON.parse(head).snapshot;
  const nf = meta.meta.node_fields; const ef = meta.meta.edge_fields;
  const N = meta.node_count; const E = meta.edge_count;
  const nodes = parseNumbers(buf, nodesAt + 9, N * nf.length, Float64Array).out;
  const edgesAt = findSeq(buf, '"edges":[', nodesAt);
  const edges = parseNumbers(buf, edgesAt + 9, E * ef.length, Uint32Array).out;
  const stringsAt = findSeq(buf, '"strings":[', edgesAt);
  // string offsets (decoded lazily)
  const offs = []; let i = stringsAt + 11; const len = buf.length;
  while (i < len) {
    while (i < len && buf[i] !== 34 && buf[i] !== 93) i++;
    if (i >= len || buf[i] === 93) break;
    const s = i; i++;
    while (i < len) { const c = buf[i]; if (c === 92) { i += 2; continue; } if (c === 34) break; i++; }
    offs.push(s, i + 1); i++;
  }
  const offArr = Float64Array.from(offs);
  const cache = new Map();
  const str = (k) => { let v = cache.get(k); if (v !== undefined) return v; const a = offArr[2 * k]; const b = offArr[2 * k + 1]; const raw = b - a > 4096 ? buf.subarray(a, a + 4000).toString('utf8') + '…"' : buf.subarray(a, b).toString('utf8'); try { v = JSON.parse(raw); } catch (_) { v = raw.slice(1, -1); } if (b - a < 200) cache.set(k, v); return v; };
  const strLen = (k) => offArr[2 * k + 1] - offArr[2 * k] - 2;
  return { meta: meta.meta, N, E, nodes, edges, str, strLen, nf, ef, bytes: buf.length };
}

function analyze(file, prev) {
  const t0 = Date.now();
  const S = parseSnapshot(file);
  const { N, nodes, edges, nf, ef, str } = S;
  const NF = nf.length; const EF = ef.length;
  const fType = nf.indexOf('type'); const fName = nf.indexOf('name'); const fId = nf.indexOf('id'); const fSelf = nf.indexOf('self_size'); const fEc = nf.indexOf('edge_count'); const fDet = nf.indexOf('detachedness');
  const eType = ef.indexOf('type'); const eName = ef.indexOf('name_or_index'); const eTo = ef.indexOf('to_node');
  const nodeTypes = S.meta.node_types[0]; const edgeTypes = S.meta.edge_types[0];
  const ET = Object.fromEntries(edgeTypes.map((n, i) => [n, i])); const NT = Object.fromEntries(nodeTypes.map((n, i) => [n, i]));
  const firstEdge = new Uint32Array(N + 1);
  for (let n = 0; n < N; n++) firstEdge[n + 1] = firstEdge[n] + nodes[n * NF + fEc] * EF;
  const typeOf = (n) => nodes[n * NF + fType]; const self = (n) => nodes[n * NF + fSelf]; const idOf = (n) => nodes[n * NF + fId];
  // class key per node: objects/natives by name, others by type
  const classIds = new Map(); const classNames = [];
  const cls = new Uint32Array(N);
  for (let n = 0; n < N; n++) {
    const t = typeOf(n); let key;
    if (t === NT.object || t === NT.native || t === NT.closure || t === NT.regexp) { let nm = str(nodes[n * NF + fName]); if (t === NT.closure) nm = 'closure'; else if (t === NT.native && /^Detached /.test(nm)) nm = nm.replace(/ .*/, ' ') + nm.split(' ')[1]; key = (t === NT.native ? 'native:' : '') + (nm.length > 80 ? nm.slice(0, 80) : nm); }
    else if (t === NT.array) { const nm = str(nodes[n * NF + fName]); key = '(array) ' + (nm.length > 40 ? nm.slice(0, 40) : nm); }
    else key = '(' + nodeTypes[t] + ')';
    let id = classIds.get(key); if (id === undefined) { id = classNames.length; classNames.push(key); classIds.set(key, id); }
    cls[n] = id;
  }
  // ---- dominators over strong edges (weak edges ignored, as DevTools does)
  const isStrong = (e) => edges[e + eType] !== ET.weak && edges[e + eType] !== ET.shortcut;
  const post = new Uint32Array(N); const postIndex = new Uint32Array(N).fill(0xffffffff);
  { const stackN = new Uint32Array(N); const stackE = new Uint32Array(N); let sp = 0; const seen = new Uint8Array(N); let k = 0;
    stackN[0] = 0; stackE[0] = firstEdge[0]; seen[0] = 1; sp = 1;
    while (sp) { const n = stackN[sp - 1]; let e = stackE[sp - 1]; const end = firstEdge[n + 1]; let pushed = false;
      while (e < end) { const to = edges[e + eTo] / NF; const ee = e; e += EF; if (!isStrong(ee) || seen[to]) continue; seen[to] = 1; stackE[sp - 1] = e; stackN[sp] = to; stackE[sp] = firstEdge[to]; sp++; pushed = true; break; }
      if (!pushed) { postIndex[n] = k; post[k++] = n; sp--; } }
    S.reachable = k; }
  const R = S.reachable;
  // predecessors (CSR) among reachable nodes
  const predCount = new Uint32Array(N + 1);
  for (let n = 0; n < N; n++) { if (postIndex[n] === 0xffffffff) continue; for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += EF) { if (!isStrong(e)) continue; const to = edges[e + eTo] / NF; if (postIndex[to] !== 0xffffffff) predCount[to + 1]++; } }
  for (let n = 0; n < N; n++) predCount[n + 1] += predCount[n];
  const preds = new Uint32Array(predCount[N]); const fill = predCount.slice(0, N);
  for (let n = 0; n < N; n++) { if (postIndex[n] === 0xffffffff) continue; for (let e = firstEdge[n]; e < firstEdge[n + 1]; e += EF) { if (!isStrong(e)) continue; const to = edges[e + eTo] / NF; if (postIndex[to] !== 0xffffffff) preds[fill[to]++] = n; } }
  const idom = new Uint32Array(N).fill(0xffffffff); // stored as postorder index
  const rootPI = postIndex[0]; idom[rootPI] = rootPI;
  let changed = true; let passes = 0;
  while (changed && passes < 200) { changed = false; passes++;
    for (let k = R - 2; k >= 0; k--) { const n = post[k]; let nd = 0xffffffff;
      for (let p = predCount[n]; p < predCount[n + 1]; p++) { let a = postIndex[preds[p]]; if (idom[a] === 0xffffffff) continue;
        if (nd === 0xffffffff) { nd = a; continue; }
        let b = nd; while (a !== b) { while (a < b) a = idom[a]; while (b < a) b = idom[b]; } nd = a; }
      if (nd !== 0xffffffff && idom[k] !== nd) { idom[k] = nd; changed = true; } } }
  const retained = new Float64Array(R);
  for (let k = 0; k < R; k++) retained[k] += self(post[k]);
  for (let k = 0; k < R - 1; k++) if (idom[k] !== 0xffffffff && idom[k] !== k) retained[idom[k]] += retained[k];
  // ---- totals
  let total = 0; const byType = {};
  for (let n = 0; n < N; n++) { const s = self(n); total += s; const t = nodeTypes[typeOf(n)]; const r = byType[t] || (byType[t] = { n: 0, mb: 0 }); r.n++; r.mb += s; }
  for (const r of Object.values(byType)) r.mb = MB(r.mb);
  // class aggregates: count, self, retained (top-most instances only via dominator-tree walk)
  const C = classNames.length; const cCount = new Float64Array(C); const cSelf = new Float64Array(C); const cRet = new Float64Array(C);
  for (let n = 0; n < N; n++) { cCount[cls[n]]++; cSelf[cls[n]] += self(n); }
  { // children lists of dominator tree (by postorder index)
    const ccount = new Uint32Array(R + 1); for (let k = 0; k < R; k++) if (k !== rootPI && idom[k] !== 0xffffffff) ccount[idom[k] + 1]++;
    for (let k = 0; k < R; k++) ccount[k + 1] += ccount[k];
    const kids = new Uint32Array(ccount[R]); const f2 = ccount.slice(0, R);
    for (let k = 0; k < R; k++) if (k !== rootPI && idom[k] !== 0xffffffff) kids[f2[idom[k]]++] = k;
    const onStack = new Uint32Array(C); const st = new Uint32Array(R); const it = new Uint32Array(R); let sp = 0;
    st[0] = rootPI; it[0] = ccount[rootPI]; sp = 1; { const c0 = cls[post[rootPI]]; if (onStack[c0] === 0) cRet[c0] += retained[rootPI]; onStack[c0]++; }
    while (sp) { const k = st[sp - 1]; if (it[sp - 1] < ccount[k + 1]) { const ch = kids[it[sp - 1]++]; const c = cls[post[ch]]; if (onStack[c] === 0) cRet[c] += retained[ch]; onStack[c]++; st[sp] = ch; it[sp] = ccount[ch]; sp++; } else { onStack[cls[post[k]]]--; sp--; } }
  }
  const classRows = []; for (let c = 0; c < C; c++) classRows.push({ cls: classNames[c], count: cCount[c], selfMB: MB(cSelf[c]), retainedMB: MB(cRet[c]) });
  const topBySelf = classRows.slice().sort((a, b) => b.selfMB - a.selfMB).slice(0, 40);
  const topByRetained = classRows.filter((r) => !/^\((synthetic|hidden)\)$/.test(r.cls) && r.cls !== '(object shape)').sort((a, b) => b.retainedMB - a.retainedMB).slice(0, 50);
  const topByCount = classRows.slice().sort((a, b) => b.count - a.count).slice(0, 30);
  const THREE = ['BufferAttribute', 'Float32BufferAttribute', 'Uint16BufferAttribute', 'Uint32BufferAttribute', 'InterleavedBufferAttribute', 'InterleavedBuffer', 'InstancedBufferAttribute', 'InstancedInterleavedBuffer', 'BufferGeometry', 'InstancedBufferGeometry',
    'Mesh', 'InstancedMesh', 'SkinnedMesh', 'BatchedMesh', 'Group', 'Object3D', 'Points', 'LineSegments', 'Line', 'Sprite', 'Scene', 'Texture', 'CompressedTexture', 'DataTexture', 'CanvasTexture', 'DataArrayTexture', 'CubeTexture', 'WebGLRenderTarget', 'RenderTarget', 'Source',
    'MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial', 'ShaderMaterial', 'RawShaderMaterial', 'MeshLambertMaterial', 'PointsMaterial', 'LineBasicMaterial', 'SpriteMaterial', 'MeshDepthMaterial', 'MeshDistanceMaterial', 'WebGLProgram', 'Matrix4', 'Vector3', 'Quaternion', 'Color', 'Box3', 'Sphere',
    'ImageBitmap', 'native:ImageBitmap', 'HTMLImageElement', 'native:HTMLImageElement', 'native:HTMLCanvasElement', 'native:Detached HTMLImageElement', 'native:Detached HTMLCanvasElement', 'native:OffscreenCanvas', 'ArrayBuffer', 'SharedArrayBuffer', 'Float32Array', 'Uint16Array', 'Uint32Array', 'Uint8Array', 'Int32Array', 'Float64Array', 'Int16Array', 'Int8Array', 'Uint8ClampedArray', 'DataView', 'Map', 'Set', 'WeakMap', 'Array', 'Object', 'Promise', 'WebAssembly.Memory'];
  const threeCounts = {}; for (const k of THREE) { const id = classIds.get(k); if (id !== undefined) threeCounts[k] = { count: cCount[id], selfMB: MB(cSelf[id]), retainedMB: MB(cRet[id]) }; }
  // ---- backing stores: native 'system / JSArrayBufferData' (and wasm memory) grouped by owner chain
  const bsIds = []; for (let n = 0; n < N; n++) { if (typeOf(n) !== NT.native) continue; const nm = classNames[cls[n]]; if (/JSArrayBufferData|ArrayBufferData|BackingStore|WasmMemory/i.test(nm)) bsIds.push(n); }
  const skip = new Set(['ArrayBuffer', 'SharedArrayBuffer', 'Float32Array', 'Uint16Array', 'Uint32Array', 'Uint8Array', 'Int32Array', 'Float64Array', 'Int16Array', 'Int8Array', 'Uint8ClampedArray', 'DataView', '(system)', '(hidden)', '(array) ', '(internal array)', '(object shape)']);
  const chainOf = (n, depth) => { const out = []; let k = postIndex[n]; let guard = 0; if (k === 0xffffffff) return ['(unreachable)'];
    while (out.length < depth && k !== rootPI && guard++ < 200) { k = idom[k]; const nm = classNames[cls[post[k]]]; if (skip.has(nm) || nm.startsWith('(array)') || nm.startsWith('native:system')) continue; if (out[out.length - 1] !== nm) out.push(nm); }
    return out; };
  const bsGroups = new Map(); let bsTotal = 0; const bsHist = {};
  for (const n of bsIds) { const s = self(n); bsTotal += s; const key = chainOf(n, 4).join(' < '); const g = bsGroups.get(key) || { chain: key, n: 0, bytes: 0, max: 0 }; g.n++; g.bytes += s; g.max = Math.max(g.max, s); bsGroups.set(key, g);
    const hk = s < 4096 ? '<4KB' : s < 65536 ? '4-64KB' : s < 1048576 ? '64KB-1MB' : s < 16777216 ? '1-16MB' : '>=16MB'; const h = bsHist[hk] || (bsHist[hk] = { n: 0, mb: 0 }); h.n++; h.mb = +(h.mb + s / 1048576).toFixed(2); }
  const backingStores = { count: bsIds.length, totalMB: MB(bsTotal), histogram: bsHist, byOwnerChain: [...bsGroups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 40).map((g) => ({ chain: g.chain, n: g.n, mb: MB(g.bytes), maxMB: MB(g.max) })) };
  // ---- biggest individual retainers with a dominator path
  const edgeNameTo = (from, to) => { for (let e = firstEdge[from]; e < firstEdge[from + 1]; e += EF) { if (edges[e + eTo] / NF === to) { const t = edges[e + eType]; const nm = (t === ET.element || t === ET.hidden) ? `[${edges[e + eName]}]` : str(edges[e + eName]); return String(nm).slice(0, 50); } } return '?'; };
  const pathTo = (n) => { const parts = []; let k = postIndex[n]; let guard = 0; while (k !== rootPI && guard++ < 14) { const p = idom[k]; const pn = post[p]; let label = `${classNames[cls[pn]].slice(0, 40)}.${edgeNameTo(pn, post[k])}`; if (label.endsWith('.?')) { const cn = post[k]; for (let q = predCount[cn]; q < predCount[cn + 1]; q++) { const pp = preds[q]; const nm = classNames[cls[pp]]; if (nm.startsWith('(synthetic)')) continue; label = `${nm.slice(0, 40)}.${edgeNameTo(pp, cn)}~`; break; } } parts.push(label); k = p; } return parts.reverse().slice(-8).join(' -> '); };
  const order = Array.from({ length: R }, (_, k) => k).filter((k) => { const n = post[k]; const t = typeOf(n); return t !== NT.synthetic && t !== NT.hidden && retained[k] > 2 * 1048576; }).sort((a, b) => retained[b] - retained[a]);
  const topRetainers = []; const covered = [];
  for (const k of order) { // skip nodes dominated by an already-listed one unless they hold most of it
    let skipIt = false; let a = idom[k]; let g = 0; while (a !== rootPI && g++ < 60) { if (covered.includes(a) && retained[k] < 0.8 * retained[a]) { skipIt = true; break; } a = idom[a]; }
    if (skipIt) continue; covered.push(k);
    topRetainers.push({ cls: classNames[cls[post[k]]], retainedMB: MB(retained[k]), selfMB: MB(self(post[k])), path: pathTo(post[k]) });
    if (topRetainers.length >= 40) break; }
  // ---- strings
  const strRows = []; let strTotal = 0;
  for (let n = 0; n < N; n++) { const t = typeOf(n); if (t === NT.string || t === NT['concatenated string'] || t === NT['sliced string']) { const s = self(n); strTotal += s; if (s > 200000) strRows.push({ n, s }); } }
  const bigStrings = strRows.sort((a, b) => b.s - a.s).slice(0, 15).map(({ n, s }) => ({ mb: MB(s), head: String(str(nodes[n * NF + fName])).slice(0, 90).replace(/\s+/g, ' '), path: pathTo(n) }));
  // ---- detached
  let detached = 0; let detachedSelf = 0; if (fDet >= 0) for (let n = 0; n < N; n++) if (nodes[n * NF + fDet] === 2) { detached++; detachedSelf += self(n); }
  // ---- id-based growth vs previous snapshot
  let growth = null; let maxId = 0; for (let n = 0; n < N; n++) if (idOf(n) > maxId) maxId = idOf(n);
  if (prev) { const g = new Map(); let newSelf = 0; let newN = 0;
    for (let n = 0; n < N; n++) { if (idOf(n) <= prev.maxId || postIndex[n] === 0xffffffff) continue; newN++; newSelf += self(n); const c = classNames[cls[n]]; const r = g.get(c) || { cls: c, newCount: 0, newSelfMB: 0 }; r.newCount++; r.newSelfMB += self(n) / 1048576; g.set(c, r); }
    const prevMap = new Map(prev.classRows.map((r) => [r.cls, r]));
    growth = { newObjectsSurvivingGC: newN, newSelfMB: MB(newSelf),
      newByClass: [...g.values()].map((r) => ({ ...r, newSelfMB: +r.newSelfMB.toFixed(2) })).sort((a, b) => b.newSelfMB - a.newSelfMB).slice(0, 40),
      classDelta: classRows.map((r) => { const p = prevMap.get(r.cls) || { count: 0, selfMB: 0, retainedMB: 0 }; return { cls: r.cls, dCount: r.count - p.count, dSelfMB: +(r.selfMB - p.selfMB).toFixed(2), dRetainedMB: +(r.retainedMB - p.retainedMB).toFixed(2), count: r.count }; })
        .filter((r) => Math.abs(r.dSelfMB) >= 0.2 || Math.abs(r.dCount) >= 2000 || Math.abs(r.dRetainedMB) >= 1).sort((a, b) => b.dSelfMB - a.dSelfMB).slice(0, 50),
      threeDelta: Object.fromEntries(Object.keys(threeCounts).map((k) => { const p = prevMap.get(k); return [k, p ? threeCounts[k].count - p.count : threeCounts[k].count]; }).filter(([, d]) => d !== 0)),
      prevFile: prev.file };
  }
  return { file: path.basename(file), fileMB: MB(S.bytes), nodes: N, edges: S.E, reachable: R, domPasses: passes, ms: Date.now() - t0, totalSelfMB: MB(total), byType, threeCounts, backingStores, topByRetained, topBySelf, topByCount, topRetainers, strings: { totalMB: MB(strTotal), biggest: bigStrings }, detached: { nodes: detached, selfMB: MB(detachedSelf) }, growth,
    _keep: { maxId, classRows, file: path.basename(file) } };
}

const results = []; let prevMain = null; let prevWorker = null;
for (const f of files) {
  console.log(`[heap] ${path.basename(f)} ${MB(statSync(f).size)} MB`);
  const isWorker = /worker/i.test(path.basename(f));
  const r = analyze(f, isWorker ? prevWorker : prevMain);
  if (isWorker) prevWorker = r._keep; else prevMain = r._keep;
  delete r._keep;
  console.log(`[heap]   self ${r.totalSelfMB} MB, backing stores ${r.backingStores.totalMB} MB, ${r.nodes} nodes, ${r.ms} ms`);
  for (const x of r.topByRetained.slice(0, 12)) console.log(`[heap]   ${x.retainedMB.toString().padStart(8)} MB retained  ${x.count} x ${x.cls}`);
  results.push(r);
}
if (outArg) writeFileSync(outArg.slice(6), JSON.stringify(results, null, 1));
