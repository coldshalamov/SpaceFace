// From the repo root: fnd-next.mjs [width] [--json | --briefs] [--claim | --release=id,...]
// A single director assigns the batch. A preview is read-only. Reservations survive a chat restart.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { bloodChanges, bloodNote, deferredJob as deferred, dirtyFiles, landingChecker, packetChangesPaths,
  pathsOverlap, readFoundationJobs, reservations, serialResources } from '../../plans/first-hour/fh2-status.mjs';
import { parseDelete } from '../lib/landingDeletes.mjs';
import { GO_MODELS, seatMayBuild } from './run-policy.mjs';

const fleet = '.devshots/fleet';
const claimFile = fleet + '/fnd-assigned.json';
const list = values => [...new Set(values)];
const gitHead = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// Reserve the directory containing a wildcard. For deletions and tests the brief and the
// scheduler use exactly the same write set. Never grant extra writes at handoff.
export function writePaths(job, packet = []) {
  const deletes = (job.deletes || []).map(d => parseDelete(d)?.path).filter(Boolean);
  const paths = reservations({ files: [...(job.files || []), ...deletes, ...(job.tests || [])] }, { packetPaths: packet });
  return list(paths.map(p => {
    const glob = p.search(/[*?\[]/);
    return glob < 0 ? p : p.slice(0, p.lastIndexOf('/', glob) + 1).replace(/\/$/, '');
  }));
}
// A replay-moving job holds "replays" from claim to release. One claimed with --turns does not: it is built
// beside the others and takes replay-turn.mjs to land, which waits for any job still holding the old way.
function resources(job, files, turns = false) {
  const serial = serialResources(job);
  return list([...files, ...(turns ? serial.filter(name => name !== 'replays') : serial)]);
}
function overlaps(a, b) {
  return pathsOverlap(a.toLowerCase(), b.toLowerCase());
}

export function validateGraph(jobs) {
  const byId = new Map(jobs.map(j => [j.id, j]));
  if (byId.size !== jobs.length) throw Error('Duplicate foundation id');
  const seen = new Set(), visiting = new Set();
  function visit(id) {
    if (seen.has(id)) return;
    if (!byId.has(id)) throw Error('Missing prerequisite ' + id);
    if (visiting.has(id)) throw Error('Dependency cycle through ' + [...visiting, id].join(' → '));
    visiting.add(id);
    for (const dep of byId.get(id).dependsOn || []) visit(dep);
    visiting.delete(id);
    seen.add(id);
  }
  for (const j of jobs) visit(j.id);
}

// How many open jobs sit anywhere behind each job (its dependents, their dependents, and so on).
export function unlockCounts(jobs, landed = new Set()) {
  const open = jobs.filter(j => !landed.has(j.id));
  const dependents = new Map(open.map(j => [j.id, []]));
  for (const j of open) for (const d of j.dependsOn || []) dependents.get(d)?.push(j.id);
  const memo = new Map();
  const reach = id => {
    if (memo.has(id)) return memo.get(id);
    const set = new Set();
    for (const next of dependents.get(id) || []) { set.add(next); for (const x of reach(next)) set.add(x); }
    memo.set(id, set);
    return set;
  };
  return new Map(open.map(j => [j.id, reach(j.id).size]));
}

// The best (lowest) priority among a job and every open job that waits on it.
export function inheritedPriority(jobs, landed = new Set()) {
  const open = new Map(jobs.filter(j => !landed.has(j.id)).map(j => [j.id, j]));
  const best = new Map([...open.values()].map(j => [j.id, j.priority ?? 100]));
  const raise = (id, to) => {
    for (const dep of open.get(id).dependsOn || []) {
      if (!open.has(dep) || best.get(dep) <= to) continue;
      best.set(dep, to);
      raise(dep, to);
    }
  };
  for (const j of open.values()) raise(j.id, j.priority ?? 100);
  return best;
}

// One selection pass for the CLI, manual packets and the live queue. A dependency has to
// be integrated before its consumer starts. Two jobs in a proposed batch cannot unblock each other.
// 'director' holds design work for the largest creative models only (build_map.md 'Director board').
// It is dealt only when asked for by --board=director or by name, never in an ordinary batch.
const boards = ['inference', 'ember', 'engine', 'art', 'ui', 'design', 'sound', 'director'];
// Unknown ownership and edits crossing into presentation require a specialist.
export function deliveryBoard(job, files) {
  const board = job.board || 'engine';
  if (!boards.includes(board)) throw Error('Unknown board on ' + job.id);
  // INFERENCE is explicit opt-in for small, specified edits. Old Ember work includes simulation
  // and cleanup jobs, so never infer eligibility from that label, the file count or an estimate.
  if (board === 'inference') {
    if (job.movesReplays || job.landsDirty || job.deletes?.length || job.parallelSafe === false) return 'engine';
    if (files.some(p => /^(?:src\/(?:core|systems|sim|ai|combat|save|input)|scripts\/fleet)\//i.test(p))) return 'engine';
  } else if (board !== 'ember') return board;
  return files.some(p => /^(?:src\/(?:ui|render|art|audio|presentation|systems\/mobile)|styles|assets|public)(?:\/|$)|\.(?:css|html|glsl|glb)$/i.test(p)) ? 'engine' : board;
}

// Who a batch can be asked for: Codex, or one of the owner's OpenCode Go seats in run.mjs.
const workers = ['codex', ...Object.keys(GO_MODELS)];

export function planBatch({ jobs, landed = new Set(), dirty = [], blood = [], running = [], queued = [],
  claims = [], width = 3, only = [], worker, board, packet = () => [], turns = false }) {
  if (!Number.isSafeInteger(width) || width < 1) throw Error('Width must be a positive integer');
  if (worker && !workers.includes(worker)) throw Error('Use --worker=' + workers.join(', '));
  if (board && !boards.includes(board)) throw Error("Unknown board " + board);
  validateGraph(jobs);
  const byId = new Map(jobs.map(j => [j.id, j]));
  for (const id of only) if (!byId.has(id)) throw Error('Unknown job ' + id);
  const active = list([...running, ...queued, ...claims.map(c => c.id)]);
  const locked = [];
  function hold(id, paths) {
    for (const path of paths) locked.push({ id, path });
  }
  const turned = new Set(claims.filter(c => c.turns).map(c => c.id));
  for (const id of active) {
    const j = byId.get(id);
    if (j) hold(id, resources(j, writePaths(j, packet(j)), turned.has(id)));
  }
  for (const c of claims) hold(c.id, c.resources);
  const picks = [], blocked = [], decisions = [];
  // Priority is the planner's number and decides the order. A job inherits the best priority of
  // anything waiting on it, so a prerequisite is never dealt after the work that needs it. Between
  // equals, the one more open jobs are waiting on goes first.
  // Later assignments, sales (97) and holds (100+) stay searchable, never promote their
  // prerequisites and cannot fill spare seats. An explicit --only still names a real job.
  const current = only.length ? [] : jobs.filter(job => !deferred(job) && !landed.has(job.id));
  const downstream = unlockCounts(current, landed), urgency = inheritedPriority(current, landed);
  const candidates = only.length ? only.map(id => byId.get(id)) :
    current.sort((a, b) => urgency.get(a.id) - urgency.get(b.id)
      || downstream.get(b.id) - downstream.get(a.id));
  for (const job of candidates) {
    const { id } = job;
    const reject = (reason, detail) => blocked.push({ id, reason, detail });
    // A job asked for by name is always dealt. Unfinished prerequisites, unsaved edits and neighbours
    // are things its builder should know, never a reason to stop (owner, 22 Dec).
    const notes = [];
    if (deferred(job)) notes.push({ reason: 'deferred', detail: job.scope === 'later' ? 'later assignment' : 'parked priority' });
    const hurdle = (reason, detail) => {
      if (only.length) { notes.push({ reason, detail }); return false; }
      reject(reason, detail);
      return true;
    };
    if (landed.has(id)) { reject('integrated'); continue; }
    if (active.includes(id)) { reject('active'); continue; }
    const missing = (job.dependsOn || []).filter(d => !landed.has(d));
    if (missing.length && hurdle('needs', missing)) continue;
    if (job.verify?.ok === false) {
      decisions.push({ id, reason: job.verify.problems, fix: job.verify.fix });
      continue;
    }
    const files = writePaths(job);
    if (!files.length || files.some(p => !p || /(^|\/)\.\.(\/|$)|^\/|:/.test(p))) {
      reject('scope', files); continue;
    }
    const lane = deliveryBoard(job, files);
    if (lane === 'director' && board !== 'director' && !only.includes(id)) { reject('director'); continue; }
    if (board && lane !== board && !(board === 'ember' && lane === 'inference')) { reject('board', lane); continue; }
    if (picks.length >= width && hurdle('capacity')) continue;
    // Unsaved edits, claims and busy neighbours are notes for the builder. They never hold a job back (owner, 22 Dec):
    // one finished camera job once hid some 500 others here. Only a missing prerequisite changes the order.
    const conflict = job.landsDirty === true ? undefined : files.find(p => dirty.some(d => overlaps(p, d)));
    if (conflict) notes.push({ reason: 'dirty', detail: conflict });
    const sharedBlood = bloodNote(files, blood);
    if (sharedBlood) notes.push(sharedBlood);
    const alone = job.parallelSafe === false;
    const keys = resources(job, files, turns);
    const clash = locked.find(l => keys.some(k => overlaps(k, l.path)));
    if (clash) notes.push({ reason: 'shared', detail: clash });
    const frontend = files.some(p => /^(?:src\/(?:ui|render|art|presentation|systems\/mobile)|styles|assets|public)(?:\/|$)|\.(?:css|html|glsl)$/i.test(p));
    // craft.level decides who may build. A row without one keeps its old owner, and the stronger Go seats may
    // take it too unless it is about how something looks.
    const level = job.craft?.level;
    const role = level === 'claude' ? 'claude' : job.seat === 'deepseek' && !frontend ? 'deepseek' : 'codex';
    const fits = level ? level !== 'claude' && seatMayBuild(worker, level)
      : role === worker || !frontend && lane !== 'art' && seatMayBuild(worker, 'strong') && worker !== 'codex';
    if (worker && !fits) { reject('owner', role); continue; }
    picks.push({ id, files, resources: keys, exclusive: alone, role, board: lane, job, ...(notes.length ? { notes } : {}) });
    hold(id, keys);
  }
  const deferredCount = jobs.filter(j => !landed.has(j.id) && deferred(j)).length;
  return { active, picks, blocked, decisions, deferred: deferredCount };
}

function activeWork(jobs) {
  const ids = new Set(jobs.map(j => j.id));
  const runs = fleet + '/runs';
  const running = (existsSync(runs) ? readdirSync(runs) : [])
    .filter(d => d.startsWith('FND-') && !d.includes('-sub-') && !existsSync(runs + '/' + d + '/EXIT.json'))
    .map(d => d.split('.')[0].slice(4)).filter(id => ids.has(id));
  const queued = ['director-queue.txt', 'director-queue.add'].map(n => fleet + '/' + n).filter(existsSync)
    .flatMap(p => readFileSync(p, 'utf8').split(/\r?\n/))
    .map(l => l.trim().split(/\s+/)[0].replace(/^FND-/, '')).filter(id => ids.has(id));
  return { running, queued };
}

// Re-read under an exclusive writer guard. Never let a second director replace an
// assignment from a concurrent invocation. The old file stays intact on failure.
export function changeClaims(path, update) {
  const tmp = path + '.writing';
  writeFileSync(tmp, '', { flag: 'wx' });
  try {
    const claims = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];
    const next = update(claims);
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
    renameSync(tmp, path);
    return next;
  } catch (e) {
    // After a successful rename the next writer may already own the guard.
    unlinkSync(tmp);
    throw e;
  }
}

export function pickLive({ width, only = [], claim = false, worker, board, turns = false }) {
  const head = gitHead();
  const jobs = readFoundationJobs().filter(j => !j.packetId && !j.absorbedInto && !j.supersededBy);
  const checker = landingChecker(jobs);
  const landed = new Set(jobs.filter(checker.isLanded).map(j => j.id));
  const pick = claims => {
    // A landed job holds no file and no replay turn, even when its run folder was never closed.
    const { running, queued } = activeWork(jobs.filter(j => !landed.has(j.id)));
    const result = planBatch({ jobs, landed, dirty: dirtyFiles(), blood: bloodChanges(), running, queued, claims: claims.filter(c => !landed.has(c.id)),
      width, only, worker, board, turns, packet: packetChangesPaths });
    if (gitHead() !== head) throw Error('HEAD changed during selection. Run the picker again.');
    return { head, integrated: landed.size, open: jobs.length - landed.size, ...result };
  };
  if (!claim) return pick(existsSync(claimFile) ? JSON.parse(readFileSync(claimFile, 'utf8')) : []);
  mkdirSync(fleet, { recursive: true });
  let result;
  changeClaims(claimFile, current => {
    result = pick(current);
    if (only.length && result.picks.length !== only.length) {
      throw Error('Requested group cannot start together. ' + JSON.stringify([...result.blocked, ...result.decisions]));
    }
    return [...current, ...result.picks.map(({ id, resources, exclusive }) => ({ id, resources, exclusive, head, ...(turns ? { turns } : {}) }))];
  });
  return result;
}

async function main(args) {
  const val = key => args.find(s => s.startsWith(key + '='))?.split('=')[1];
  const release = val('--release')?.split(',');
  if (release) {
    if (args.length !== 1 || !existsSync(claimFile)) throw Error('Release exact active ids with --release=id,id');
    changeClaims(claimFile, current => {
      for (const id of release) if (!current.some(c => c.id === id)) throw Error('No assignment for ' + id);
      return current.filter(c => !release.includes(c.id));
    });
    console.log('Released ' + release.join(', '));
    return;
  }
  if (args.some(a => !/^(?:\d+|--(?:claim|briefs|json|explain|turns)|--only=[\w,-]+|--board=[a-z]+|--worker=[\w]+)$/.test(a))) {
    throw Error('Usage: fnd-next.mjs [width] [--only=id,id] [--board=inference|ember|engine|art|ui|design|sound|director] [--worker=codex|deepseek|kimi|glm54|qwen|minimax] [--claim] [--turns] [--briefs|--json] [--explain]');
  }
  const width = Number(args.find(a => /^\d+$/.test(a)) || 3);
  const claim = args.includes('--claim');
  const { formatBrief } = await import('./fnd-packet.mjs');
  const result = pickLive({ width, only: val('--only')?.split(','), claim, board: val('--board'), worker: val('--worker'), turns: args.includes('--turns') });
  if (args.includes('--json')) { console.log(JSON.stringify({ ...result, claimed: claim })); return; }
  const { active, picks, blocked, decisions } = result;
  console.log((result.open - result.deferred) + ' in scope · ' + result.deferred + ' deferred · active ' + (active.join(', ') || 'none') + ' · ' + (claim ? 'assigned' : 'preview'));
  const briefs = args.includes('--briefs') || claim;
  for (const p of picks) {
    console.log(briefs ? formatBrief(p, result.head) :
      [p.id, val('--board') ? p.board : p.role, p.job.outcome || p.job.domain, p.job.title].join('\t'));
    for (const n of p.notes || []) {
      if (briefs && n.reason === 'blood-core') continue;
      console.log(`note for ${p.id}: ${n.reason} ${n.detail ? JSON.stringify(n.detail) : ''}`.trimEnd());
    }
  }
  if (decisions.length) console.log('Lead must correct the brief before assignment: ' + decisions.map(d => d.id).join(', '));
  if (args.includes('--explain') || val('--only') || !picks.length) {
    for (const row of [...blocked, ...decisions]) {
      if (!['needs', 'owner', 'board'].includes(row.reason) || val('--only')) console.log(row.id, row.reason, row.detail || row.fix || '');
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
