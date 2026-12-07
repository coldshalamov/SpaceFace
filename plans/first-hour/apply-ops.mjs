// Applies ops-v2.json to jobs-merged.json and writes jobs-v2.json, ops-conflicts.json, apply-report.json.
// Precedence on a conflicting field: skeptic > rules-I46-49 > neon-d2 > v22 > critic.
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const dir = path.dirname(url.fileURLToPath(import.meta.url));
const merged = JSON.parse(fs.readFileSync(path.join(dir, 'jobs-merged.json'), 'utf8'));
const sources = JSON.parse(fs.readFileSync(path.join(dir, 'ops-v2.json'), 'utf8'));
const LANES = new Set(['SIM', 'RENDER', 'SCREENS', 'ASSETS', 'SAVE', 'AUDIO']);
const RANK = { lead: 6, convergence: 5, skeptic: 5, 'rules-I46-49': 4, 'neon-d2': 3, v22: 2, critic: 1 };
const rank = (s) => RANK[s] ?? 0;

const jobs = new Map();
for (const j of merged.jobs) jobs.set(j.id, j);
const external = { has: (id) => /^W[12]-/.test(id) }; // W1-*/W2-* are landed or building packets outside the plan
const before = { count: jobs.size, firstHour: [...jobs.values()].filter((j) => j.firstHour).length };

const conflicts = [];
const stats = {}; // op -> {applied, skipped, noop}
const bump = (op, k) => { (stats[op] ||= { applied: 0, skipped: 0, noop: 0 })[k]++; };
const fieldOwner = new Map(); // `${id}|${field}` -> {source, value}
const edgeOwner = new Map(); // `${id}|${dep}` -> {source, action}
const edgeSeq = new Map(); // `${id}|${dep}` -> seq of creation
const appendLog = new Map(); // id -> [{source, text}]
let seq = 0;
const removedBy = new Map();
const replacedWith = new Map(); // removed id -> replacement id (first named in the reason / merge target) // id -> source/op that removed it

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const uniq = (a) => [...new Set(a)];

function missing(source, op, id, what) {
  conflicts.push({ type: 'missing-id', source, op: op.op, id, detail: what || 'job id not present', alreadyRemovedBy: removedBy.get(id) || undefined, reason: op.reason });
}

// Returns true when the set may proceed.
function claimField(source, id, field, value, op) {
  const key = id + '|' + field;
  const cur = fieldOwner.get(key);
  if (cur && cur.source !== source && !eq(cur.value, value)) {
    const incoming = rank(source), held = rank(cur.source);
    const win = incoming > held;
    conflicts.push({ type: 'field', id, field, held: { source: cur.source, value: cur.value }, incoming: { source, value }, winner: win ? source : cur.source, resolution: win ? 'incoming overrides' : 'incoming skipped' });
    if (!win) return false;
  }
  fieldOwner.set(key, { source, value });
  return true;
}

function claimEdge(source, id, dep, action, op) {
  const key = id + '|' + dep;
  const cur = edgeOwner.get(key);
  if (cur && cur.source !== source && cur.action !== action) {
    const win = rank(source) > rank(cur.source);
    conflicts.push({ type: 'edge', id, dep, held: { source: cur.source, action: cur.action }, incoming: { source, action }, winner: win ? source : cur.source, resolution: win ? 'incoming overrides' : 'incoming skipped' });
    if (!win) return false;
  }
  edgeOwner.set(key, { source, action });
  return true;
}

function repointTargets(reason) {
  const m = /(?:replaced by|absorbed by|into)\s+([A-Za-z0-9_.\-]+)/.exec(reason || '');
  return m && jobs.has(m[1]) ? [m[1]] : [];
}

function dropJob(id, source, reason) {
  const targets = repointTargets(reason).filter((t) => t !== id);
  jobs.delete(id);
  removedBy.set(id, source);
  if (targets.length) replacedWith.set(id, targets[0]);
  for (const j of jobs.values()) {
    const had = (j.dependsOn || []).includes(id);
    if (!had) continue;
    let d = j.dependsOn.filter((x) => x !== id);
    if (targets.length) { for (const t of targets) if (t !== j.id) { d.push(t); edgeSeq.set(j.id + '|' + t, ++seq); } }
    j.dependsOn = uniq(d);
  }
  for (const k of [...edgeSeq.keys()]) if (k.startsWith(id + '|') || k.endsWith('|' + id)) { /* keep seq only for live edges */ if (k.startsWith(id + '|')) edgeSeq.delete(k); }
}

const handlers = {
  add(op, source) {
    if (jobs.has(op.id) || !op.job) {
      conflicts.push({ type: 'duplicate-add', source, id: op.id, heldBy: fieldOwner.get(op.id + '|__add')?.source || 'plan', resolution: 'rejected, first add kept' });
      return false;
    }
    const j = JSON.parse(JSON.stringify(op.job));
    j.id = op.id;
    j.dependsOn = j.dependsOn || [];
    j.files = j.files || [];
    j.absorbed = j.absorbed || [];
    jobs.set(op.id, j);
    fieldOwner.set(op.id + '|__add', { source, value: true });
    for (const k of ['firstHour', 'lane', 'movesSim', 'hours', 'stage']) fieldOwner.set(op.id + '|' + k, { source, value: j[k] });
    for (const d of j.dependsOn) edgeSeq.set(op.id + '|' + d, ++seq);
    return true;
  },
  remove(op, source) {
    if (!jobs.has(op.id)) { missing(source, op); return false; }
    dropJob(op.id, source, op.reason);
    return true;
  },
  merge(op, source) {
    const a = jobs.get(op.id), t = jobs.get(op.into);
    if (!a) { missing(source, op, op.id); return false; }
    if (!t) { missing(source, op, op.into, 'merge target missing'); return false; }
    t.files = uniq([...(t.files || []), ...(a.files || [])]);
    t.intent = (t.intent || '') + '\nMERGED ' + a.id + ': ' + (a.intent || '');
    t.hours = Math.max(t.hours || 0, a.hours || 0);
    t.firstHour = !!(t.firstHour || a.firstHour);
    t.movesSim = !!(t.movesSim || a.movesSim);
    t.absorbed = uniq([...(t.absorbed || []), a.id, ...(a.absorbed || [])]);
    jobs.delete(a.id);
    removedBy.set(a.id, source);
    replacedWith.set(a.id, t.id);
    for (const j of jobs.values()) {
      if ((j.dependsOn || []).includes(a.id)) {
        j.dependsOn = uniq(j.dependsOn.map((x) => (x === a.id ? t.id : x)).filter((x) => x !== j.id));
        edgeSeq.set(j.id + '|' + t.id, ++seq);
      }
    }
    t.dependsOn = (t.dependsOn || []).filter((x) => x !== a.id && x !== t.id);
    return true;
  },
  edit(op, source) {
    const j = jobs.get(op.id);
    if (!j) { missing(source, op); return false; }
    const f = op.fields || {};
    let did = false;
    for (const [k, v] of Object.entries(f)) {
      if (k === 'intentAppend') {
        const text = String(v);
        j.intent = (j.intent || '') + (text.startsWith('\n') ? '' : ' ') + text;
        (appendLog.get(j.id) || appendLog.set(j.id, []).get(j.id)).push({ source, text });
        did = true;
      } else if (k === 'filesAdd') { j.files = uniq([...(j.files || []), ...v]); did = true; }
      else if (k === 'filesRemove') { const rm = new Set(v); j.files = (j.files || []).filter((x) => !rm.has(x)); did = true; }
      else if (k === 'intent') {
        if (!claimField(source, j.id, 'intent', v, op)) continue;
        const prior = appendLog.get(j.id) || [];
        if (prior.length) {
          conflicts.push({ type: 'intent-set-over-appends', id: j.id, source, preserved: prior.map((p) => p.source), resolution: 'new intent set; earlier intentAppend text re-appended' });
        }
        j.intent = String(v) + prior.map((p) => (p.text.startsWith('\n') ? '' : ' ') + p.text).join('');
        did = true;
      } else {
        if (!claimField(source, j.id, k, v, op)) continue;
        j[k] = v; did = true;
      }
    }
    return did ? true : 'noop';
  },
  addDep(op, source) {
    const j = jobs.get(op.id);
    if (!j) { missing(source, op); return false; }
    if (!jobs.has(op.dep) && !external.has(op.dep)) { missing(source, op, op.dep, 'dep id not present (job ' + op.id + ')'); return false; }
    if (op.dep === op.id) { conflicts.push({ type: 'self-edge', source, id: op.id }); return false; }
    if (!claimEdge(source, op.id, op.dep, 'add', op)) return false;
    j.dependsOn = j.dependsOn || [];
    if (j.dependsOn.includes(op.dep)) return 'noop';
    j.dependsOn.push(op.dep);
    edgeSeq.set(op.id + '|' + op.dep, ++seq);
    return true;
  },
  removeDep(op, source) {
    const j = jobs.get(op.id);
    if (!j) { missing(source, op); return false; }
    if (!claimEdge(source, op.id, op.dep, 'remove', op)) return false;
    if (!(j.dependsOn || []).includes(op.dep)) return 'noop';
    j.dependsOn = j.dependsOn.filter((x) => x !== op.dep);
    edgeSeq.delete(op.id + '|' + op.dep);
    return true;
  },
};
function setter(field) {
  return (op, source) => {
    const j = jobs.get(op.id);
    if (!j) { missing(source, op); return false; }
    if (!claimField(source, j.id, field, op.value, op)) return false;
    if (eq(j[field], op.value)) return 'noop';
    j[field] = op.value;
    return true;
  };
}
handlers.setFirstHour = setter('firstHour');
handlers.setPriority = setter('priority');
handlers.setLane = setter('lane');

for (const src of sources) {
  for (const op of src.ops) {
    const h = handlers[op.op];
    if (!h) { conflicts.push({ type: 'unknown-op', source: src.source, op }); bump(op.op, 'skipped'); continue; }
    const r = h(op, src.source);
    if (r === 'noop') { bump(op.op, 'applied'); stats[op.op].noop++; }
    else if (r) bump(op.op, 'applied');
    else bump(op.op, 'skipped');
  }
}

// ---- edges added after a removal that still name the removed id: re-point to its replacement ----
for (const j of jobs.values()) {
  for (const d of [...(j.dependsOn || [])]) {
    if (!jobs.has(d) && replacedWith.has(d)) {
      const t = replacedWith.get(d);
      j.dependsOn = uniq(j.dependsOn.map((x) => (x === d ? t : x)).filter((x) => x !== j.id));
      edgeSeq.set(j.id + '|' + t, ++seq);
      conflicts.push({ type: 'late-repoint', id: j.id, from: d, to: t, resolution: 'job added after the removal named the removed id; re-pointed to its replacement' });
    } else if (!jobs.has(d) && removedBy.has(d) && !replacedWith.has(d)) {
      j.dependsOn = j.dependsOn.filter((x) => x !== d);
      conflicts.push({ type: 'late-drop', id: j.id, dropped: d, resolution: 'edge to a removed job with no named replacement dropped' });
    }
  }
}
// ---- cycle breaking: remove the most recently added edge on each cycle ----
const cycleLog = [];
function findCycle() {
  const color = new Map(); const stack = [];
  const ids = [...jobs.keys()];
  for (const start of ids) {
    if (color.get(start)) continue;
    const it = [[start, 0]]; color.set(start, 1); stack.push(start);
    while (it.length) {
      const top = it[it.length - 1];
      const [id, i] = top;
      const deps = (jobs.get(id).dependsOn || []).filter((d) => jobs.has(d));
      if (i >= deps.length) { color.set(id, 2); stack.pop(); it.pop(); continue; }
      top[1]++;
      const d = deps[i];
      if (color.get(d) === 1) return stack.slice(stack.indexOf(d)).concat(); // cycle nodes, each depends on the next, last depends on first
      if (!color.get(d)) { color.set(d, 1); stack.push(d); it.push([d, 0]); }
    }
  }
  return null;
}
for (let guard = 0; guard < 500; guard++) {
  const cyc = findCycle();
  if (!cyc) break;
  let best = null;
  for (let i = 0; i < cyc.length; i++) {
    const a = cyc[i], b = cyc[(i + 1) % cyc.length];
    const s = edgeSeq.get(a + '|' + b) ?? 0;
    if (!best || s > best.s) best = { a, b, s };
  }
  const j = jobs.get(best.a);
  j.dependsOn = j.dependsOn.filter((x) => x !== best.b);
  cycleLog.push({ type: 'cycle-broken', cycle: cyc, removedEdge: [best.a, best.b], edgeSeq: best.s });
  conflicts.push(cycleLog[cycleLog.length - 1]);
}

// ---- validation ----
const problems = [];
const ids = new Set(jobs.keys());
const dangling = [];
for (const j of jobs.values()) {
  for (const d of j.dependsOn || []) if (!ids.has(d)) dangling.push({ id: j.id, dep: d, external: external.has(d) });
  if (!LANES.has(j.lane)) problems.push('bad lane ' + j.id + ' ' + j.lane);
}
const must = ['render-frame.title-dwell-runner', 'engine.adventure-sim-budget', 'audio-save.save-physics-slice'];
for (const m of must) { if (!jobs.has(m)) problems.push('missing ' + m); else if (!jobs.get(m).priority) problems.push('no priority ' + m); }
const danglingInternal = dangling.filter((d) => !d.external);
for (const d of danglingInternal) problems.push('dangling ' + d.id + ' -> ' + d.dep);
if (findCycle()) problems.push('cycle remains');

const out = { ...merged, generated: new Date().toISOString(), count: jobs.size, jobs: [...jobs.values()] };
fs.writeFileSync(path.join(dir, 'jobs-v2.json'), JSON.stringify(out));
fs.writeFileSync(path.join(dir, 'ops-conflicts.json'), JSON.stringify(conflicts, null, 1));
const after = { count: jobs.size, firstHour: [...jobs.values()].filter((j) => j.firstHour).length };
const report = { before, after, stats, conflictCount: conflicts.length, conflictTypes: conflicts.reduce((m, c) => ((m[c.type] = (m[c.type] || 0) + 1), m), {}), cyclesBroken: cycleLog.length, danglingExternalOnly: dangling.filter((d) => d.external).length, problems };
fs.writeFileSync(path.join(dir, 'apply-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
process.exitCode = problems.length ? 1 : 0;
