#!/usr/bin/env node
// Engine inventory (ENGINE_PLAN Phase 1). Everything here is derived from the code:
//   node scripts/engine/inventory.mjs           write design/program/engine/inventory.{json,md}
//   node scripts/engine/inventory.mjs --check   exit 1 unless every src file has a heat class and a
//                                               destination, and the committed inventory.json covers
//                                               exactly today's file set. TBD-lead counts as classified
//                                               and is listed.
// Hand decisions go in design/program/engine/overrides.json as { "src/x.js": { "destination": "...", "reason": "..." } }
// (the lead resolving a TBD-lead); they are applied here and recorded as `override: true`.
// No game boots, no probes: static reads of src/, test/, the registry and the save plan only.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve, basename, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'design/program/engine');
const OUT_JSON = join(OUT_DIR, 'inventory.json');
const OUT_MD = join(OUT_DIR, 'inventory.md');
const OVERRIDES = join(OUT_DIR, 'overrides.json');
const rel = (p) => relative(ROOT, p).split('\\').join('/');
const read = (p) => readFileSync(p, 'utf8');

// ---------------------------------------------------------------- file walk + import graph
function walk(dir, pred, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, pred, out); }
    else if (pred(e.name)) out.push(p);
  }
  return out;
}
const CODE_EXT = new Set(['.js', '.mjs']);
const isCode = (p) => CODE_EXT.has(extname(p));
const allSrc = walk(join(ROOT, 'src'), () => true).map(rel).sort();
const srcSet = new Set(allSrc);

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bexport\s+\*\s+from\s*)['"]([^'"]+)['"]/g;
const URL_RE = /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g;
const commentLine = (l) => { const t = l.trimStart(); return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'); };
const codeLines = (t) => t.split('\n').map(l => (commentLine(l) ? '' : l));

function resolveSpec(fromRel, spec, set) {
  if (!spec.startsWith('.')) return null;
  const base = rel(resolve(ROOT, dirname(fromRel), spec));
  for (const c of [base, `${base}.js`, `${base}/index.js`]) if (set.has(c)) return c;
  return null;
}
function importsOf(fromRel, t, set) {
  const body = codeLines(t).join('\n');
  const out = new Set();
  for (const re of [IMPORT_RE, URL_RE]) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(body))) { const r = resolveSpec(fromRel, m[1], set); if (r && r !== fromRel) out.add(r); }
  }
  return [...out].sort();
}

const text = new Map();
const imports = new Map();
const importers = new Map(allSrc.map(f => [f, []]));
for (const f of allSrc) {
  if (!isCode(f)) continue;
  const t = read(join(ROOT, f));
  text.set(f, t);
  const im = importsOf(f, t, srcSet);
  imports.set(f, im);
  for (const x of im) importers.get(x).push(f);
}

// entry points: main + index.html, runtime workers, `new URL(..., import.meta.url)` workers, lab pages
const { RUNTIME_WORKERS } = await import(pathToFileURL(join(ROOT, 'src/render/runtimeWorkers.js')).href);
const entries = new Map();
const addEntry = (f, kind) => { if (srcSet.has(f) && !entries.has(f)) entries.set(f, kind); };
addEntry('src/main.js', 'main');
for (const w of RUNTIME_WORKERS) addEntry(w.source, 'worker');
for (const f of allSrc) {
  if (!text.has(f)) continue;
  const body = codeLines(text.get(f)).join('\n');
  URL_RE.lastIndex = 0; let m;
  while ((m = URL_RE.exec(body))) { const r = resolveSpec(f, m[1], srcSet); if (r) addEntry(r, 'worker'); }
}
for (const h of readdirSync(ROOT).filter(n => n.endsWith('.html'))) {
  const t = read(join(ROOT, h));
  for (const m of t.matchAll(/['"]\.?\/?(src\/[^'"]+\.m?js)['"]/g)) addEntry(m[1], h === 'index.html' ? 'main' : 'lab');
}
function closure(kinds) {
  const seen = new Set(); const stack = [...entries].filter(([, k]) => kinds.includes(k)).map(([f]) => f);
  while (stack.length) { const f = stack.pop(); if (seen.has(f)) continue; seen.add(f); for (const x of imports.get(f) || []) stack.push(x); }
  return seen;
}
const fromMain = closure(['main']);
const fromWorker = closure(['worker']);
const fromLab = closure(['lab']);
const TOOLING = ['src/testing/', 'src/contracts/', 'src/balance/', 'src/observability/'];

function reachClass(f) {
  if (!isCode(f)) return 'asset';
  if (fromMain.has(f)) return 'main';
  if (fromWorker.has(f)) return 'worker';
  if (TOOLING.some(p => f.startsWith(p))) return 'tooling';
  if (fromLab.has(f)) return 'lab';
  return 'dead';
}

// ---------------------------------------------------------------- tests -> src map
const testFiles = walk(join(ROOT, 'test'), n => /\.(mjs|js)$/.test(n)).map(rel).sort();
const directTests = new Map(allSrc.map(f => [f, []]));
for (const t of testFiles) {
  const body = codeLines(read(join(ROOT, t))).join('\n');
  const seen = new Set();
  IMPORT_RE.lastIndex = 0; let m;
  while ((m = IMPORT_RE.exec(body))) {
    const r = resolveSpec(t, m[1], srcSet);
    if (r && !seen.has(r)) { seen.add(r); directTests.get(r).push(t); }
  }
}

// ---------------------------------------------------------------- systems
const manifest = await import(pathToFileURL(join(ROOT, 'src/runtime/authoritativeSystemManifest.js')).href);
function parseNamedImports(fromRel, t) {
  const map = new Map();
  const re = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g; let m;
  while ((m = re.exec(t))) {
    const file = resolveSpec(fromRel, m[2], srcSet); if (!file) continue;
    for (const part of m[1].split(',')) {
      const mm = part.trim().match(/^(\w+)(?:\s+as\s+(\w+))?$/);
      if (mm) map.set(mm[2] || mm[1], file);
    }
  }
  return map;
}
const registryText = text.get('src/core/registry.js');
const regImports = parseNamedImports('src/core/registry.js', registryText);
const idToModule = new Map();
for (const l of registryText.split('\n')) {
  const m = l.match(/^\s*\['(\w+)',\s*(\w+)/);
  if (m && !idToModule.has(m[1]) && regImports.has(m[2])) idToModule.set(m[1], regImports.get(m[2]));
}
{
  const a = registryText.match(/const aiSlot = (\w+)\(/);
  if (a && regImports.has(a[1])) idToModule.set('aiSlot', regImports.get(a[1]));
  const fn = registryText.match(/function selectFlightSystem[\s\S]*?\n}/);
  const names = fn ? [...fn[0].matchAll(/\b(\w+)\b/g)].map(x => x[1]).filter(n => regImports.has(n) && /flight/i.test(regImports.get(n))) : [];
  if (names.length) idToModule.set('flightSlot', regImports.get(names[0]));
}
function moduleForId(id) {
  if (idToModule.has(id)) return { file: idToModule.get(id), how: 'registry' };
  const cands = allSrc.filter(f => isCode(f) && basename(f, extname(f)) === id && /^src\/(systems|features|ui|core|sim|ai|combat)\//.test(f));
  if (cands.length === 1) return { file: cands[0], how: 'basename' };
  return { file: null, how: 'unresolved' };
}

// ---------------------------------------------------------------- heat evidence
const NAMES = 'entityList|entityIndex|shipLike|projectiles|bullets|asteroids|pickups|combatTable|dynamicRecords|debris';
const LOOP_A = new RegExp(`\\bfor\\s*\\(.*\\b(${NAMES})\\b`);
const LOOP_B = new RegExp(`\\b(${NAMES})\\b[\\w.?\\[\\]]*\\.(forEach|map|filter|reduce|some|every|find|flatMap)\\(`);
const SWEEP = /\.traverse\(|\bfor\s*\(.*\.children\b|setMatrixAt\(|\.instanceMatrix\b|\bscene\.children\b/;
const FRAME_FN = /\b(update|step|tick|onFrame|frame|sync|publish|draw|render|commit|apply)\w*\s*\(/i;
const FRAME_DIRS = /^src\/(core|sim|ai|combat|matter|render|presentation|runtime|physicalCargo)\//;
const SIM_DIRS = /^src\/(core|sim|ai|combat|matter|systems|physicalCargo|runtime|features)\//;
const RENDER_DIRS = /^src\/(render|presentation)\//;
function loopEvidence(f) {
  const t = text.get(f); if (!t) return [];
  const ev = []; const lines = t.split('\n');
  const render = RENDER_DIRS.test(f);
  for (let i = 0; i < lines.length && ev.length < 6; i++) {
    const l = lines[i]; if (commentLine(l)) continue;
    if (LOOP_A.test(l) || LOOP_B.test(l) || (render && SWEEP.test(l))) ev.push(`${f}:${i + 1}`);
  }
  return ev;
}

const updateIds = [...manifest.PRODUCTION_UPDATE_ORDER];
const systemModules = new Map();
const systems = updateIds.map((id, i) => {
  const mod = moduleForId(id);
  if (mod.file) { if (!systemModules.has(mod.file)) systemModules.set(mod.file, []); systemModules.get(mod.file).push(id); }
  const cad = manifest.SYSTEM_CADENCE_TICKS[id] || null;
  let clock = null;
  try { clock = manifest.getDeclaredSystemClock(id) ?? null; } catch { clock = null; }
  if (clock && typeof clock === 'object') clock = clock.id || clock.kind || JSON.stringify(clock);
  return { order: i, id, module: mod.file, resolvedBy: mod.how, cadenceTicks: cad ? { period: cad[0], phase: cad[1] } : null, clock };
});

function heatOf(f, kind) {
  if (kind === 'asset') return { heat: 'COLD', evidence: [], why: 'non-code' };
  const ev = loopEvidence(f);
  const isSystem = systemModules.has(f);
  const perStep = isSystem || FRAME_DIRS.test(f);
  const frameFn = perStep && FRAME_FN.test(text.get(f) || '');
  const ui = f.startsWith('src/ui/');
  if (ev.length && (isSystem || SIM_DIRS.test(f) || RENDER_DIRS.test(f))) {
    return { heat: 'HOT', evidence: ev, why: 'iterates entity collections or sweeps the scene on a per-step/frame path' };
  }
  if (ev.length && ui) return { heat: 'WARM', evidence: ev, why: 'interface loop over entities (redraw only on change)' };
  if (isSystem || frameFn) return { heat: 'WARM', evidence: [], why: isSystem ? 'registered per-step system, no per-entity loop found' : 'per-step/frame module, no per-entity loop found' };
  return { heat: 'COLD', evidence: [], why: 'event-driven, data, UI, economy or story' };
}

// ---------------------------------------------------------------- duplicate groups
const ALL_CODE = allSrc.filter(isCode);
const baseOf = (f) => basename(f, extname(f));
const DUP_DEFS = [
  { id: 'draw-batching', seeds: ['rigidOpaqueBatch', 'opaqueMaterialBatch', 'scenarioPropBatching', 'asteroidInstancePool', 'batchedInstanceRenderer', 'foundryStaticIndexPrefix', 'creditChipBatch', 'compiledWorldDrawCommands'],
    ext: /batch|instanc|drawcommand|pool/i, dirs: /^src\/(render|presentation|runtime|core|sim)\// },
  { id: 'readiness-admission', seeds: ['residencyManager', 'assetResidency', 'startupGpuResidency', 'pipelineReadiness', 'openingGpuAdmission', 'asyncAdmission', 'authoredAdmissionPolicy', 'flightReadySet', 'latePipelineAdmission', 'openingAdmission', 'liveGeometryAdmission', 'textureReadiness', 'shadowDepthAdmission'],
    ext: /admission|readiness|residency|flightready|prewarm/i, dirs: /^src\/(render|presentation|runtime|core)\// },
  { id: 'clocks', seeds: ['worldFrame', 'presentationSimClock', 'periodicClock'],
    ext: /clock|localClock/i, dirs: /^src\/(render|presentation|runtime|core|sim)\// },
  { id: 'snapshot-publication', seeds: ['snapshotFence', 'presentationSnapshot', 'presentationWorld', 'presentationPublisher', 'presentationBindMemo', 'simPoseTable', 'simSnapshot', 'committedCombatFrame', 'combatDrawPacket', 'combatPicturePublisher'],
    ext: /snapshot|posetable|presentation(world|publisher|bindmemo)|combat(drawpacket|picturepublisher|frame)|committedcombat/i, dirs: /^src\/(render|presentation|runtime|core|sim)\// },
];
const dupGroups = DUP_DEFS.map(g => {
  const seedSet = new Set(g.seeds);
  const members = []; const seenBase = new Set();
  for (const f of ALL_CODE) {
    const b = baseOf(f);
    if (seedSet.has(b)) { members.push({ file: f, source: 'seed' }); seenBase.add(b); }
  }
  for (const f of ALL_CODE) {
    const b = baseOf(f);
    if (seedSet.has(b) || !g.dirs.test(f)) continue;
    const k = reachClass(f); if (k === 'dead' || k === 'tooling') continue;
    if (g.ext.test(b)) members.push({ file: f, source: 'extended' });
  }
  return { id: g.id, survivor: 'TBD-lead', seedsMissing: g.seeds.filter(s => !seenBase.has(s)), members };
});
const dupOf = new Map();
for (const g of dupGroups) for (const m of g.members) if (!dupOf.has(m.file)) dupOf.set(m.file, g.id);

// ---------------------------------------------------------------- destination rules
function crowdCore(f) {
  const p = f.toLowerCase();
  if (/projectile|bullet|beam|missile|weapon|ordnance|\/combat\//.test(p)) return 'core/bullets';
  if (/pickup|loot|cargo/.test(p)) return 'core/pickups';
  if (/debris|wreck|hullburst|burst|fragment/.test(p)) return 'core/debris';
  if (/asteroid|rock|mining/.test(p)) return 'core/rocks';
  if (/physics|collision|massline|tether|rapier|tumble|\/matter\//.test(p)) return 'core/physics';
  if (/\/ai\/|tactical|steer|enemymind|squad|maneuver|flightslot|aislot/.test(p)) return 'core/ai';
  if (RENDER_DIRS.test(f)) return 'render/instanced-layer';
  if (/ship|flight|fleet|npc|entity|spawn|roster/.test(p)) return 'core/ships';
  return null;
}
const overrides = existsSync(OVERRIDES) ? JSON.parse(read(OVERRIDES)) : {};

function destinationOf(f, kind, heat) {
  if (kind === 'dead') return { destination: 'delete', rule: 'dead: unreachable from main, workers, labs and tooling roots' };
  if (kind === 'lab') return { destination: 'TBD-lead', rule: 'reachable only from a lab page' };
  const g = dupOf.get(f);
  if (g) return { destination: 'merge:TBD-lead', rule: `member of duplicate group ${g}; survivor undecided` };
  if (heat === 'COLD' || heat === 'WARM') return { destination: 'keep', rule: `${heat}: stays as is` };
  const core = crowdCore(f);
  if (core) return { destination: `port:${core}`, rule: 'HOT crowd family' };
  return { destination: 'TBD-lead', rule: 'HOT, family not recognised' };
}

function featureOf(f) {
  if (systemModules.has(f)) return `system:${systemModules.get(f)[0]}`;
  const m = f.match(/^src\/features\/([^/]+)/); if (m) return `feature:${m[1]}`;
  const parts = f.split('/');
  return `area:${parts.length > 2 ? parts[1] : 'root'}`;
}

// ---------------------------------------------------------------- saved fields
const saveText = text.get('src/save/saveSystem.js');
const saveImports = parseNamedImports('src/save/saveSystem.js', saveText);
const savedFields = [];
{
  const lines = saveText.split('\n');
  const start = lines.findIndex(l => /^\s*_saveCapturePlan\(\)\s*\{/.test(l));
  let end = start;
  for (let i = start + 1; i < lines.length; i++) { if (/^\s{4}\];/.test(lines[i])) { end = i; break; } }
  for (let i = start; i <= end; i++) {
    const m = lines[i].match(/^\s{6}\['([\w$]+)',\s*(.*)$/); if (!m) continue;
    let expr = m[2];
    for (let j = i + 1; j <= end && !/\]\s*,?\s*$/.test(expr) && !/^\s{6}\['/.test(lines[j]); j++) expr += ' ' + lines[j].trim();
    let owner = null; let how = 'saveSystem';
    const cs = expr.match(/_callSerialize\('(\w+)'\)/);
    for (const c of expr.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) { if (saveImports.has(c[1])) { owner = saveImports.get(c[1]); how = `import:${c[1]}`; break; } }
    if (!owner && cs) { const mod = moduleForId(cs[1]); if (mod.file) { owner = mod.file; how = `system:${cs[1]}`; } }
    if (!owner) owner = 'src/save/saveSystem.js';
    savedFields.push({ key: m[1], owner, ownerHow: how, line: `src/save/saveSystem.js:${i + 1}`, expr: expr.replace(/\s+/g, ' ').slice(0, 140) });
  }
}

// ---------------------------------------------------------------- assemble
const files = {};
for (const f of allSrc) {
  const kind = reachClass(f);
  const h = heatOf(f, kind);
  let d = destinationOf(f, kind, h.heat);
  let override = false;
  if (overrides[f]?.destination) { d = { ...d, destination: overrides[f].destination, rule: `override: ${overrides[f].reason || 'lead'}` }; override = true; }
  const dt = directTests.get(f) || [];
  const hop = new Set();
  for (const x of importers.get(f) || []) for (const t of directTests.get(x) || []) if (!dt.includes(t)) hop.add(t);
  const t = text.get(f);
  let lines = 0;
  if (t !== undefined) lines = t.split('\n').length;
  else if (/\.(md|json|html|svg)$/.test(f)) lines = read(join(ROOT, f)).split('\n').length;
  files[f] = {
    lines, kind,
    entry: entries.get(f) || undefined,
    imports: imports.get(f) || [],
    importers: [...(importers.get(f) || [])].sort(),
    heat: h.heat, heatWhy: h.why, heatEvidence: h.evidence,
    system: systemModules.get(f) || undefined,
    feature: featureOf(f),
    dupGroup: dupOf.get(f) || undefined,
    destination: d.destination, rule: d.rule, override: override || undefined,
    tests: dt, testsOneHopCount: hop.size, testsOneHop: [...hop].sort().slice(0, 40),
  };
}
for (const s of systems) {
  const f = s.module && files[s.module];
  s.heat = f ? f.heat : 'WARM';
  s.heatEvidence = f ? f.heatEvidence : [];
  s.heatBasis = f ? 'module' : 'unresolved module; defaulted WARM';
  s.destination = f ? f.destination : 'TBD-lead';
}

const baseline = JSON.parse(read(join(ROOT, 'test/src-reachability.baseline.json')));
const known = new Set(Object.keys(baseline.knownOrphans || {}));
const deadList = allSrc.filter(f => files[f].kind === 'dead');
const deadUnderRatchet = deadList.filter(f => (baseline.ratchetRoots || []).some(r => f.startsWith(r)));
const baselineCompare = {
  baselineKnownOrphans: known.size,
  deadUnderRatchetRoots: deadUnderRatchet.length,
  deadNotInBaseline: deadUnderRatchet.filter(f => !known.has(f)),
  baselineNotDead: [...known].filter(f => files[f] && files[f].kind !== 'dead'),
  note: 'This inventory also counts worker, lab and html entry points as roots, so baseline orphans reached only by those read as not dead.',
};

const count = (arr, fn) => arr.reduce((o, x) => { const k = fn(x); o[k] = (o[k] || 0) + 1; return o; }, {});
const destKind = (d) => d.startsWith('port:') ? 'port' : d.startsWith('merge:') ? 'merge' : d;
const tbd = allSrc.filter(f => files[f].destination.includes('TBD-lead'));
const summary = {
  srcFiles: allSrc.length,
  codeFiles: allSrc.filter(isCode).length,
  totalLines: allSrc.reduce((a, f) => a + files[f].lines, 0),
  byKind: count(allSrc, f => files[f].kind),
  byHeat: count(allSrc, f => files[f].heat),
  byDestination: count(allSrc, f => destKind(files[f].destination)),
  heatByDestination: count(allSrc, f => `${files[f].heat}/${destKind(files[f].destination)}`),
  systems: { count: systems.length, byHeat: count(systems, s => s.heat), unresolvedModules: systems.filter(s => !s.module).map(s => s.id), cadenced: systems.filter(s => s.cadenceTicks).length },
  duplicateGroups: dupGroups.map(g => ({ id: g.id, members: g.members.length, seeds: g.members.filter(m => m.source === 'seed').length, extended: g.members.filter(m => m.source === 'extended').length })),
  deadFiles: deadList.length,
  savedFields: savedFields.length,
  tbdLead: tbd.length,
  filesWithTests: allSrc.filter(f => files[f].tests.length || files[f].testsOneHopCount).length,
};

const inv = {
  schema: 'spaceface.engineInventory.v1',
  generator: 'scripts/engine/inventory.mjs',
  rules: {
    reachability: 'static import graph (import / export-from / dynamic import / new URL(..., import.meta.url)) from entries: src/main.js + index.html (main), RUNTIME_WORKERS + new-URL workers (worker), other root html pages (lab). tooling = src/testing|contracts|balance|observability; asset = non-JS; dead = none of the above.',
    heat: `HOT = entity-collection loop (${NAMES.replace(/\|/g, ', ')}) or render scene sweep in a registered system module or src/{core,sim,ai,combat,matter,systems,physicalCargo,runtime,features,render,presentation}; WARM = registered per-step system or per-step/frame module (update/step/tick/frame/sync/publish/draw/render/commit function) with no per-entity loop, or a UI loop; COLD = everything else.`,
    destination: 'dead -> delete; lab-only -> TBD-lead; duplicate-group member -> merge:TBD-lead (survivor undecided); COLD/WARM -> keep; HOT crowd family -> port:<core module> by path/name; HOT unrecognised -> TBD-lead.',
  },
  entryPoints: Object.fromEntries([...entries].sort()),
  summary, baselineCompare, systems, duplicateGroups: dupGroups, savedFields, tbdLead: tbd, files,
};

function stringify(o) {
  const { files: fl, ...rest } = o;
  const head = JSON.stringify(rest, null, 1).replace(/\n}$/, '');
  const body = Object.keys(fl).map(k => `${JSON.stringify(k)}:${JSON.stringify(fl[k])}`).join(',\n');
  return `${head},\n"files":{\n${body}\n}\n}\n`;
}

function markdown(o) {
  const s = o.summary; const L = [];
  L.push('# Engine inventory (generated)', '', 'Generated by `node scripts/engine/inventory.mjs`; do not edit. Full data: `inventory.json`. Resolve TBD-lead entries in `overrides.json`.', '');
  L.push(`- src files: ${s.srcFiles} (${s.codeFiles} code, ${s.totalLines} lines)`, `- dead (unreachable): ${s.deadFiles}`, `- simulation systems in update order: ${s.systems.count} (${s.systems.cadenced} cadenced)`, `- saved top-level fields: ${s.savedFields}`, `- TBD-lead: ${s.tbdLead}`, '');
  const table = (title, obj) => { L.push(`## ${title}`, '', '| class | count |', '|---|---|'); for (const [k, v] of Object.entries(obj).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`); L.push(''); };
  table('Reachability', s.byKind); table('Heat', s.byHeat); table('Destination', s.byDestination); table('Systems by heat', s.systems.byHeat);
  L.push('## Duplicate groups', '', '| group | members | seeds | extended | missing seeds |', '|---|---|---|---|---|');
  for (const g of o.duplicateGroups) L.push(`| ${g.id} | ${g.members.length} | ${g.members.filter(m => m.source === 'seed').length} | ${g.members.filter(m => m.source === 'extended').length} | ${g.seedsMissing.join(', ') || '-'} |`);
  L.push('', '## HOT systems (update order)', '');
  for (const sy of o.systems.filter(x => x.heat === 'HOT')) L.push(`- ${sy.order} \`${sy.id}\` -> ${sy.module} (${sy.heatEvidence[0] || ''})`);
  L.push('', '## Saved fields', '', '| key | owner |', '|---|---|');
  for (const f of o.savedFields) L.push(`| ${f.key} | ${f.owner} |`);
  L.push('', '## Baseline compare', '', `- baseline knownOrphans: ${o.baselineCompare.baselineKnownOrphans}; dead under ratchet roots here: ${o.baselineCompare.deadUnderRatchetRoots}`, `- dead here but not in baseline: ${o.baselineCompare.deadNotInBaseline.length}`, `- in baseline but reachable here (workers/labs/html): ${o.baselineCompare.baselineNotDead.length}`, '');
  L.push(`## TBD-lead (${o.tbdLead.length})`, '', 'Listed in `inventory.json` under `tbdLead`.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------- main
if (process.argv.includes('--check')) {
  const problems = [];
  for (const f of allSrc) {
    const e = files[f];
    if (!['HOT', 'WARM', 'COLD'].includes(e.heat)) problems.push(`no heat class: ${f}`);
    if (!e.destination || !/^(keep|delete|TBD-lead|port:.+|merge:.+)$/.test(e.destination)) problems.push(`no destination: ${f}`);
  }
  if (!existsSync(OUT_JSON)) problems.push('inventory.json missing; run without --check');
  else {
    const prev = JSON.parse(read(OUT_JSON));
    const prevSet = new Set(Object.keys(prev.files || {}));
    const added = allSrc.filter(f => !prevSet.has(f)); const removed = [...prevSet].filter(f => !srcSet.has(f));
    if (added.length || removed.length) problems.push(`inventory.json is stale: ${added.length} new, ${removed.length} removed src file(s); regenerate`);
    const drift = allSrc.filter(f => prev.files[f] && (prev.files[f].heat !== files[f].heat || prev.files[f].destination !== files[f].destination));
    if (drift.length) console.warn(`[inventory] note: ${drift.length} file(s) differ in heat/destination from the committed json; regenerate`);
  }
  console.log(`[inventory] ${allSrc.length} src files: ${summary.byHeat.HOT || 0} HOT / ${summary.byHeat.WARM || 0} WARM / ${summary.byHeat.COLD || 0} COLD, ${summary.deadFiles} dead, TBD-lead ${tbd.length}`);
  if (tbd.length) console.log(`[inventory] TBD-lead first 25 of ${tbd.length}:\n  ${tbd.slice(0, 25).join('\n  ')}`);
  if (problems.length) { for (const p of problems.slice(0, 40)) console.error(`FAIL ${p}`); process.exit(1); }
  console.log('[inventory] PASS: every src file classified with a destination.');
} else {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_JSON, stringify(inv));
  writeFileSync(OUT_MD, markdown(inv));
  console.log(JSON.stringify(summary, null, 1));
}
