#!/usr/bin/env node
// Assignments combine related changes. The landing gate checks tags, reverts, deletes and ratchets.
// The job list is plans/first-hour/fh2-jobs.json (tracked; the lanes and seat feeders read it).
// A finished row is one line holding only what these programs read; fullRowAt names the commit with all of it.
//
//   node plans/first-hour/fh2-status.mjs              # counts by lane and risk, then the open jobs by wave
//   node plans/first-hour/fh2-status.mjs --open       # open jobs only, one line each (id, lane, seat, risk, wave)
//   node plans/first-hour/fh2-status.mjs --find=rope  # search open jobs by id, title, owner path or area
//   node plans/first-hour/fh2-status.mjs --job=carry-fitted # one brief and scoped checks, no game boot
//   node plans/first-hour/fh2-status.mjs --parallel=3 # preview the same assignments as fnd-next
//   node plans/first-hour/fh2-status.mjs --json       # structured assignments and open parts
//   node plans/first-hour/fh2-status.mjs --parts --json # individual receipt ids, including history
//   node plans/first-hour/fh2-status.mjs --all # include later content
//   node plans/first-hour/fh2-status.mjs --check=chart,log # one combined check
//   node plans/first-hour/fh2-status.mjs --tier       # (re)write each job's `risk` tier by the AGENTS.md table
//   node plans/first-hour/fh2-status.mjs --lint --open # outstanding work, retaining landed dependency ids
//   node plans/first-hour/fh2-status.mjs --lint       # job-list defects; exits 1 when any finding exists
//   node plans/first-hour/fh2-status.mjs --lint --jobs=<path>   # lint a fixture jobs file instead (tests use this)
//   node plans/first-hour/fh2-status.mjs --packet=<id>  # write packets/<id>.md generated from the open row (STRUCT-7)
//   node plans/first-hour/fh2-status.mjs --retire-packets # report tracked packets safe to retire; never deletes
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createLandingChecker, deleteSyntaxProblem, findAbsentDeletes, foundationLandingChecker, jobTagLanded,
  readFoundationJobsAt,
} from '../../scripts/lib/landingDeletes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const DEFAULT_JOBS = join(HERE, 'fh2-jobs.json');

export function readFoundationJobs() {
  return readFoundationJobsAt(REPO);
}

export function landingChecker(jobs) {
  return foundationLandingChecker(jobs, { root: REPO });
}

// The board as text, with trimmed finished rows left on one line each.
function boardText(plan) {
  const rows = [];
  return JSON.stringify(plan, (key, v) => (v?.fullRowAt ? `@row${rows.push(v) - 1}` : v), 2)
    .replace(/"@row(\d+)"/g, (_, i) => JSON.stringify(rows[i])) + '\n';
}

// Shared files and replay recordings both reserve a slot for one writer.
// Lease paths are repo-relative, forward-slash, with no trailing slash; a folder lease still
// overlaps everything under it (see pathsOverlap).
const leaseNorm = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');

export function pathsOverlap(a, b) {
  const x = leaseNorm(a), y = leaseNorm(b);
  return x === y || x.startsWith(y + '/') || y.startsWith(x + '/');
}

// A lease entry naming a whole folder: a trailing slash, a glob, or a basename with no file
// extension ("src", "test/", "src/systems", "design/program/engine/replays", ".github"). Exact
// files carry an extension and are leased as themselves.
export function isWideFolderPath(p) {
  const raw = String(p).trim();
  const s = leaseNorm(raw);
  if (!s) return false;
  if (/[\\/]$/.test(raw)) return true;
  if (s.includes('*') || s.includes('?') || s.includes('[')) return true;
  const base = s.split('/').pop();
  return !base.includes('.') || (base.startsWith('.') && !base.slice(1).includes('.'));
}

const BARE_FOLDERS = new Set(['src', 'test', 'tests', 'scripts', 'design', 'plans', 'docs', 'tools', 'electron', 'vendor', 'assets', 'styles', 'public']);

// The paths a packet's Changes: line names. fnd-packet adds caller files there that the job row's
// files list omits, so a lease built from the row alone lets two jobs edit the same caller file.
// The segment ends at a top-level ';' (fnd-packet's prose tail follows it); chunks split on
// top-level commas only, so a parenthetical note never breaks a path in two.
export function parsePacketChanges(text) {
  const lines = String(text || '').split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*Changes:/.test(l));
  if (start < 0) return [];
  let seg = lines[start].replace(/^\s*Changes:\s*/, '');
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) break;
    if (/^\s*(Budget|Number|Player|Read first|Changes):/.test(l) || l.startsWith('#')) break;
    seg += ' ' + l.trim();
  }
  seg = seg.replace(/`/g, '').replace(/\\/g, '/');
  const chunks = [];
  let depth = 0, cur = '';
  for (const ch of seg) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ';' && depth === 0) break;
    if (ch === ',' && depth === 0) { chunks.push(cur); cur = ''; } else cur += ch;
  }
  chunks.push(cur);
  const paths = [];
  const push = (raw) => {
    let p = leaseNorm(raw).replace(/\.+$/, '');
    if (!p || p === '.devshots' || p.startsWith('.devshots/') || p.includes('://') || !/^[\w.\-\/*?[\]]+$/.test(p)) return;
    if (!paths.includes(p)) paths.push(p);
  };
  for (const chunk of chunks) {
    const body = chunk.replace(/\s*\(.*$/, '').replace(/^- /, '').trim();
    if (!body) continue;
    const slash = [...body.matchAll(/(?:[A-Za-z0-9_.\-]+\/)+[A-Za-z0-9_.\-\/*]*/g)].map((m) => m[0]);
    for (const p of slash) push(p);
    for (const m of body.matchAll(/[A-Za-z0-9_.\-]+\.(?:md|json|mjs|js|cjs|css|html|png|svg|glb|txt|ts|ps1|sh)\b/g)) {
      if (!slash.some((s) => s.endsWith('/' + m[0]) || s === m[0])) push(m[0]);
    }
    if (!slash.length && BARE_FOLDERS.has(body)) push(body);
  }
  return paths;
}

// The dispatch packet for a job, when one exists: FND-<id>.md, or the row's standalone packetId.
// readPacket(relPath) may be injected by tests; it returns the packet text or null.
export function packetChangesPaths(job, options = {}) {
  if (!job) return [];
  const read = options.readPacket || ((rel) => {
    const p = join(REPO, rel);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  });
  const rels = [];
  if (job.packetId) rels.push(`design/program/fleet/packets/${String(job.packetId).replace(/\.md$/, '')}.md`);
  if (job.id) rels.push(`design/program/fleet/packets/FND-${job.id}.md`);
  for (const rel of [...new Set(rels)]) {
    let text = null;
    try { text = read(rel); } catch { /* unreadable counts as no packet */ }
    if (text != null) return parsePacketChanges(text);
  }
  return [];
}

// STRUCT-7: fleet packets are generated from job rows, with Budget: and Changes: lines at the top,
// so packetChangesPaths leases stay correct. An existing packet file is
// never regenerated over different content by --packet, and run.mjs only generates when the
// file is absent, so active packets, fallback receipts and budgets are unchanged.
export function packetKeysForJob(job) {
  if (!job) return [];
  const keys = [];
  const add = (k) => { if (k && !keys.includes(k)) keys.push(k); };
  if (job.packetId) add(String(job.packetId).replace(/\.md$/, ''));
  if (job.id) { add(`FND-${job.id}`); add(job.id); add(`fh2-${job.id}`); }
  return keys;
}

export function jobForPacket(jobs, packetId) {
  const want = String(packetId || '').trim().replace(/\.md$/, '');
  if (!want) return null;
  const bare = want.replace(/^FND-/, '');
  return (jobs || []).find((j) => packetKeysForJob(j).includes(want)
    || packetKeysForJob(j).includes(bare)) || null;
}

// craft is what a builder cannot guess from a headline. Every part but level is a text or a list of texts.
//   moment     what the player does, sees and feels, second by second
//   sparks     two or three creative directions; the builder picks one or beats them
//   technique  numbered steps with files and real numbers
//   bar        what makes it good enough, and what would make the owner reject it
//   traps      what an agent is likely to get wrong here
//   level      who may build it: any, strong (not DeepSeek Flash or Ember) or claude
const CRAFT_PARTS = ['moment', 'sparks', 'technique', 'bar', 'traps'];
const CRAFT_LEVELS = ['any', 'strong', 'claude'];
const craftTexts = v => (Array.isArray(v) ? v : [v]);

export function craftProblems(craft) {
  if (!craft || typeof craft !== 'object' || Array.isArray(craft)) return ['craft must be an object'];
  return Object.entries(craft).flatMap(([key, v]) => {
    if (key === 'level') return CRAFT_LEVELS.includes(v) ? [] : ['craft.level must be ' + CRAFT_LEVELS.join(', ')];
    if (!CRAFT_PARTS.includes(key)) return ['craft has no part called ' + key];
    return craftTexts(v).length && craftTexts(v).every(s => typeof s === 'string' && s.trim()) ? [] : ['craft.' + key + ' must be text or a list of texts'];
  });
}

export const craftGaps = craft => [...CRAFT_PARTS, 'level'].filter(key => !craft?.[key]);

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// Compare only Blood's side of the fork. Once master contains its tip the delta is empty.
export function bloodChanges(cwd = REPO) {
  try {
    return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z',
      'refs/heads/master...refs/heads/blood-core', '--', 'src/'],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean);
  } catch {
    // Optional local branch, often absent in CI or a shallow checkout.
    return [];
  }
}

export function bloodNote(files, changed) {
  const hits = changed.filter(path => files.some(file => pathsOverlap(file.toLowerCase(), path.toLowerCase())));
  if (!hits.length) return;
  return { reason: 'blood-core', detail: hits.slice(0, 3).join(', ') + (hits.length > 3 ? ' +' + (hits.length - 3) : '') };
}

function handoff(notes) {
  const shared = notes.find(n => n.reason === 'blood-core');
  return shared && 'Blood also changes ' + shared.detail + '. Check plans/first-hour/BLOOD_FOUNDATION.md and coordinate one writer per shared path.';
}

export function formatBrief({ id, job, files, board = job.board, notes = [] }, head) {
  const outcome = job.player || job.outcome || job.title;
  const bounded = board === 'inference' || board === 'ember';
  const direction = board === 'director' ? 'Director only. Which assumption is costing players the most? What would you try if you were designing this today?'
    : bounded ? (board === 'inference' ? 'INFERENCE' : 'Ember') + ' · bounded edit. Flag a stale assumption if it changes the result.'
    : 'The player line is the goal. Start from the plan and its numbers. Plans age: find each named function before you edit. If it moved to another file, change it there even when Changes does not list that file, and say so. A simpler or better way to the same result is welcome.';
  // The first Changes and Budget lines are the assignment. A plan that quotes an old packet must not add more.
  const quiet = s => String(s).trim().split(/\r?\n/).map(line => line.replace(/^(?=\s*(?:Player|Number|Changes|Budget):)/, '> ')).join('\n');
  const craft = job.craft || {};
  const part = (title, v, numbered) => v && '## ' + title + '\n' + (Array.isArray(v)
    ? v.map((s, i) => (numbered ? (i + 1) + '. ' + s.replace(/^\d+[.)]\s+/, '') : '- ' + s)).map(quiet).join('\n') : quiet(v));
  const who = { any: 'any agent', strong: 'a strong model, not DeepSeek Flash or Ember', claude: 'Claude only' }[craft.level];
  const sections = [
    '# FND-' + id + ' · ' + job.title,
    ['Player: ' + oneLine(outcome), 'Changes: ' + files.join(', '),
      'Budget: ' + (job.budgetMin || 90) + ' minutes', who && 'Builder: ' + who, head && 'Base ' + head].filter(Boolean).join('\n'),
    direction,
    handoff(notes),
    'Read docs/CRAFT.md first. Check the current request and build_map.md against live code. Treat tuning numbers as starting points. Try node scripts/ci/look.mjs overview for existing evidence and check its revision.',
    board === 'director' && 'Read the director handoff in build_map.md. Run node scripts/ci/measure.mjs pending and own unresolved checks through the decision.',
    part('The moment', craft.moment),
    part('Creative directions. Pick one, mix them or beat them', craft.sparks),
    part('The plan', job.design),
    part('How to build it', craft.technique, true),
    part('Good enough when', craft.bar),
    part('Easy to get wrong here', craft.traps),
    !job.craft && job.player && !bounded && board !== 'director' && 'This row has no craft notes yet. If a player will see or feel the result, first write down, in your receipt or reply, what they do, see and feel second by second, one idea that could only belong to this game, and what you will look at to judge it.',
    job.retire && '## Remove\n' + job.retire,
    job.deletes?.length && 'Remove these in the same change\n' + job.deletes.map(d => '- ' + d).join('\n'),
    ...(job.builtButOff || []).filter(b => b.remaining).map(b => b.title + ' · ' + b.remaining),
    (job.leadNotes?.length || job.brief) && '## Background\n' + [...(job.leadNotes || []), job.brief && !job.leadNotes?.some(n => n.includes(job.brief)) && 'Longer brief: ' + job.brief].filter(Boolean).map(s => '- ' + s).join('\n'),
    '## Check\n' + [job.check && quiet(job.check), job.tests?.length && 'Tests: `npm test -- <every file you changed> ' + job.tests.join(' ') + '`. A changed file you leave out is tested in its old form.',
      'Run focused tests. Compare the same move before and after, including a miss or cancellation. For visuals use play size. Share one launch per batch. Name the route, expected result and verifier for anything unseen. Report other failures to the director with a reproduction.']
      .filter(Boolean).join('\n'),
    job.readTests?.length && 'Read-only tests if relevant\n' + job.readTests.join(' '),
    job.movesReplays && 'Mention intentional simulation changes in the commit.',
    'Commit checked paths promptly on local master with [FND:' + id + '] for the completed job. The queue handles pushes. Leave Play unchanged.',
  ];
  return sections.filter(Boolean).join('\n\n') + '\n';
}

export function packetTextForJob(job, options = {}) {
  const packetId = String(options.packetId || job?.packetId || job?.id || 'packet').replace(/\.md$/, '');
  const files = (job?.files || []).map(String).filter(Boolean);
  const notes = [bloodNote(files, options.blood ?? bloodChanges())].filter(Boolean);
  // Direct launches and the queue should hand builders the same foundation brief.
  if (job?.domain) return formatBrief({ id: job.id, job, files: [...new Set([...files, ...(job.tests || [])])], notes });
  const budgetMin = Number(job?.budgetMin);
  const budget = Number.isFinite(budgetMin) && budgetMin > 0 ? Math.round(budgetMin) : 90;
  let briefText = String(job?.design || '').trim();
  if (!briefText && job?.brief && options.readBrief) {
    try { briefText = String(options.readBrief(job.brief) || '').trim(); } catch { briefText = ''; }
  }
  if (!briefText) briefText = job?.title || packetId;
  const sections = [
    `# ${packetId} · ${job?.title || packetId}`,
    [
      `Budget: ${budget} minutes`,
      `Changes: ${files.length ? files.join(', ') : (job?.brief || 'see Brief')}`,
      `Number: ${oneLine(job?.player || job?.outcome || job?.title || packetId)}`,
    ].join('\n'),
    handoff(notes),
    `## Brief\n${briefText}`,
    (job?.dependsOn?.length ? `DependsOn: ${job.dependsOn.join(', ')}` : ''),
    (job?.deletes?.length ? `## Remove in the same change\n${job.deletes.map((d) => `- ${d}`).join('\n')}` : ''),
  ];
  return sections.filter(Boolean).join('\n\n') + '\n';
}

// Tracked packets safe to retire: clean in the working tree, no open row, no active run and
// no inbound link. Untracked packets never appear (the caller passes git ls-files output) and
// dirty ones are excluded by exact path. Report only: landing the retire (git rm plus the
// row's deletes list) is the director's commit, not this function's.
export function retirePacketPaths({ trackedPackets = [], dirtyFiles: dirty = [],
  openPacketKeys = [], activePacketIds = [], linkedPacketIds = [] } = {}) {
  const dirtySet = new Set(dirty.map((p) => leaseNorm(p)));
  const open = new Set([...openPacketKeys].map(String));
  const active = new Set([...activePacketIds].map(String));
  const linked = new Set([...linkedPacketIds].map(String));
  const stemOf = (p) => (leaseNorm(p).split('/').pop() || '').replace(/\.md$/, '');
  return trackedPackets
    .map((p) => leaseNorm(p))
    .filter((p) => p && !dirtySet.has(p))
    .filter((p) => { const stem = stemOf(p); return stem && !open.has(stem) && !active.has(stem) && !linked.has(stem); })
    .sort();
}

function trackedPacketPaths() {
  return execFileSync('git', ['ls-files', '--', 'design/program/fleet/packets'],
    { cwd: REPO, encoding: 'utf8', maxBuffer: 16 << 20 })
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

// Packet ids with a live marker under .devshots/fleet/active or a run directory under .devshots/fleet/runs:
// both are named <packetId>.<backend>[.<stamp>...], so the stem precedes the first dot.
function activePacketIds() {
  const ids = new Set();
  const scan = (dir) => {
    let names = [];
    try { names = readdirSync(dir); } catch { return; }
    for (const n of names) {
      const stem = n.replace(/\.json$/, '').split('.')[0];
      if (stem) ids.add(stem);
    }
  };
  scan(join(REPO, '.devshots', 'fleet', 'active'));
  scan(join(REPO, '.devshots', 'fleet', 'runs'));
  return [...ids];
}

// Stems named by any other tracked file at HEAD (one git grep pass). A hit inside the
// packet's own file does not count as an inbound link. Throws when the scan itself fails
// so the retire report fails closed instead of listing linked packets.
function linkedPacketStems(tracked) {
  const stems = [...new Set(tracked.map((p) => (p.split('/').pop() || '').replace(/\.md$/, '')))].filter(Boolean);
  if (!stems.length) return [];
  let out = '';
  try {
    out = execFileSync('git', ['grep', '-n', '-E', '-e', stems.join('|'), 'HEAD', '--', '.'],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch (error) {
    if (!error.stdout) throw error;
    out = String(error.stdout);
  }
  const ownPath = new Map(stems.map((s) => [s, `design/program/fleet/packets/${s}.md`]));
  const linked = new Set();
  for (const line of out.split(/\r?\n/)) {
    const m = /^(?:HEAD:)?([^:]+):\d+:(.*)$/.exec(line);
    if (!m) continue;
    const [, file, content] = m;
    for (const stem of stems) {
      if (file !== ownPath.get(stem) && content.includes(stem)) linked.add(stem);
    }
  }
  return [...linked];
}

// Replay writers share a resource even when a packet omits the redundant serialOn entry.
export function serialResources(job) {
  const names = job?.serialOn || [];
  return job?.movesReplays && !names.includes('replays') ? [...names, 'replays'] : names;
}

// One writer per leased path. options.packetPaths unions the dispatch packet's Changes: paths in
// (caller files the row omits). options.narrowFolders is for a RUNNING job's lease: a folder entry
// then holds only the dirty files under it plus the packet's exact named files, instead of blocking
// every job for the whole folder. Exact file entries and serialOn tokens are never narrowed.
export function reservations(job, options = {}) {
  const packetPaths = (options.packetPaths || []).map((p) => leaseNorm(String(p).replace(/\s*\(.*$/, '')));
  const dirty = (options.dirtyFiles || []).map((p) => leaseNorm(p)).filter(Boolean);
  const narrow = !!options.narrowFolders;
  const out = [];
  const add = (p) => { const s = leaseNorm(p); if (s && !out.includes(s)) out.push(s); };
  const addEntry = (raw) => {
    const p = leaseNorm(String(raw).replace(/\s*\(.*$/, '').trim());
    if (!p) return;
    if (narrow && isWideFolderPath(p)) {
      for (const d of dirty) if (d === p || d.startsWith(p + '/')) add(d);
      return;
    }
    add(p);
  };
  for (const p of job?.files || []) addEntry(p);
  for (const p of packetPaths) addEntry(p);
  for (const s of serialResources(job)) add(s);
  return out;
}

// Risk tier by the AGENTS.md table ("How much checking a job gets"); a brief may override with its own tier.
export function tier(j) {
  const f = j.files || [];
  const t = `${j.title || ''} ${j.id}`;
  const high = j.movesSim || j.movesReplays || j.kind === 'rebuild'
    || f.some((p) => /^src\/(save|core|sim)\/|migrations|saveSystem|authoritative|scripts\/build-bundle|src\/boot|gamepad|inputContexts|keyboard|touch/.test(p))
    || (j.lane === 'sim' && f.some((p) => /^src\/(systems|ai|combat)\//.test(p)) && !/comment|copy|text|label|test/i.test(t));
  if (high) return 3;
  const low = f.length && f.every((p) => /^(test|docs|design|plans)\//.test(p) || /\.md$/.test(p));
  if (low || /\b(comment|wording|copy line|stale pin|dead test)\b/i.test(t)) return 1;
  return 2;
}

// The editable files named on a brief's **Files:** line. The main list ends at **Lane:** or at a
// "Read only:" tail (read-only paths are deliberately absent from the job's files and must not
// count as omissions). Returns null when the brief has no Files line.
export function parseBriefFiles(text) {
  const line = text.split(/\r?\n/).find((l) => l.includes('**Files:**'));
  if (!line) return null;
  let seg = line.slice(line.indexOf('**Files:**') + '**Files:**'.length);
  let end = seg.length;
  const laneAt = seg.indexOf('**Lane:**');
  if (laneAt >= 0) end = Math.min(end, laneAt);
  const readOnlyAt = seg.search(/read only:/i);
  if (readOnlyAt >= 0) end = Math.min(end, readOnlyAt);
  const boldAt = seg.search(/\*\*[A-Z]/);
  if (boldAt >= 0) end = Math.min(end, boldAt);
  seg = seg.slice(0, end).replace(/https?:\/\/\S+/g, ' ');
  const paths = [];
  for (const chunk of seg.split(/[,;]/)) {
    const m = chunk.match(/[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-\/*]+/)
      || chunk.match(/[A-Za-z0-9_.\-]+\.(?:md|json|mjs|js|cjs|css|html|png|svg|glb|txt|ts)\b/);
    if (!m) continue;
    const p = m[0].replace(/^\.\//, '').replace(/\.+$/, '');
    if (p.startsWith('.devshots/')) continue;
    if (!paths.includes(p)) paths.push(p);
  }
  return paths;
}

function pathCovered(p, files) {
  const norm = (s) => String(s).replace(/\\/g, '/').replace(/^\.\//, '');
  const want = norm(p);
  const star = want.indexOf('*');
  const wantDir = star >= 0 ? want.slice(0, star).replace(/[^/]*$/, '') : null;
  for (const raw of files || []) {
    const f = norm(raw);
    if (f === want) return true;
    if (wantDir && f.startsWith(wantDir)) return true;
    if (want.startsWith(f + '/') || f.startsWith(want + '/')) return true;
  }
  return false;
}

// Job-list defects (fh2-perf-job-lint). readBrief(path) returns the brief text or null.
// Rules:
//   bench-missing            sim/render lane rebuild|fix job with a perfStage and no complete bench {cmd,row,target}
//   depends-unknown          a dependsOn id that is not a job
//   brief-file-omitted       the brief Files line names a path the job's files omits
//   brief-missing            the brief file does not exist
//   brief-files-line-missing the brief has no **Files:** line to check against
//   duplicate-pr             two jobs land from the same PR with no dependsOn order between them
//                            (an ordered split pair, where one piece depends on the other, is one landing, not a duplicate)
//   delete-line-range        a deletes entry names a line or line range instead of a path or path:symbol
//   delete-prose             a deletes entry is prose instead of a path or path:symbol
//   delete-invalid           a deletes entry is not a repo path or path:symbol
//   delete-already-absent    an open job's deletes entry is already absent at HEAD (would prove nothing)
//   craft-invalid            craft has an unknown part, an empty part or an unknown level
//   ratchet-invalid          ratchets is not an array of check-arch row ids
export function lintJobs(jobs, readBrief, options = {}) {
  const findings = [];
  // A trimmed finished row carries no brief to check. One that has reopened is checked like any other.
  const trimmed = (j) => Boolean(j.fullRowAt) && !options.isOpen?.(j);
  const ids = new Set(jobs.map((j) => j.id));
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const push = (rule, job, detail) => findings.push({ rule, job: job.id, detail });
  const reaches = (from, to) => {
    const seen = new Set();
    const stack = [...(byId.get(from)?.dependsOn || [])];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === to) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const j = byId.get(cur);
      if (j) stack.push(...(j.dependsOn || []));
    }
    return false;
  };

  for (const j of jobs) {
    if (j.deletes !== undefined) {
      if (!Array.isArray(j.deletes)) {
        push('delete-invalid', j, 'deletes must be an array of path or path:symbol strings');
      } else {
        const open = options.isOpen ? options.isOpen(j) : false;
        for (const spec of j.deletes) {
          const problem = deleteSyntaxProblem(spec);
          if (problem) push(problem.rule, j, problem.detail);
          else if (open && options.isDeleteAbsent?.(spec)) {
            push('delete-already-absent', j, `delete entry is already absent at HEAD: ${spec}`);
          }
        }
      }
    }
    if (j.ratchets !== undefined
        && (!Array.isArray(j.ratchets) || j.ratchets.some((id) => typeof id !== 'string' || !id.trim()))) {
      push('ratchet-invalid', j, 'ratchets must be an array of check-arch row ids');
    }
    if (j.perfStage != null && (j.lane === 'sim' || j.lane === 'render') && (j.kind === 'rebuild' || j.kind === 'fix')) {
      const b = j.bench || {};
      const missing = ['cmd', 'row', 'target'].filter((k) => !b[k] || !String(b[k]).trim());
      if (missing.length) {
        push('bench-missing', j, `perfStage ${j.perfStage} ${j.kind} job on lane ${j.lane} has no complete bench {cmd,row,target} (missing: ${missing.join(', ')})`);
      }
    }
    for (const d of j.dependsOn || []) {
      if (!ids.has(d)) push('depends-unknown', j, `dependsOn "${d}" is not a job in fh2-jobs.json`);
    }
    if (j.supersededBy && !ids.has(j.supersededBy)) push('successor-unknown', j, j.supersededBy);
    if (j.craft !== undefined) for (const problem of craftProblems(j.craft)) push('craft-invalid', j, problem);
    if (trimmed(j)) continue;
    if (j.domain) {
      // Foundation briefs are inline. The dispatcher renders their files and design at HEAD.
      if (!j.design?.trim() || !j.check?.trim() || !j.files?.length) {
        push('brief-missing', j, 'inline foundation brief needs design, check and files');
      }
      continue;
    }
    const text = readBrief(j.brief);
    if (text == null) {
      push('brief-missing', j, `brief not found: ${j.brief}`);
    } else {
      const listed = parseBriefFiles(text);
      if (listed == null) {
        push('brief-files-line-missing', j, `brief has no **Files:** line: ${j.brief}`);
      } else {
        for (const p of listed) {
          if (!pathCovered(p, j.files || [])) push('brief-file-omitted', j, `brief Files lists ${p} but the job files omits it`);
        }
      }
    }
  }

  const prJobs = new Map();
  for (const j of jobs) {
    if (trimmed(j)) continue;
    const nums = new Set();
    for (const m of `${j.id} ${j.title || ''}`.matchAll(/\bpr[-\s]?(\d{3,})\b/gi)) nums.add(m[1]);
    for (const n of nums) {
      if (!prJobs.has(n)) prJobs.set(n, []);
      prJobs.get(n).push(j);
    }
  }
  for (const [pr, list] of prJobs) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a];
        const B = list[b];
        if (!reaches(A.id, B.id) && !reaches(B.id, A.id)) {
          push('duplicate-pr', A, `${A.id} and ${B.id} both land from PR ${pr} with no dependsOn order between them`);
        }
      }
    }
  }
  return findings;
}

function briefReaderFor(jobsPath) {
  const dir = dirname(jobsPath);
  return (brief) => {
    if (!brief) return null;
    for (const c of [join(REPO, brief), join(dir, brief), join(dir, 'briefs', basename(brief))]) {
      if (existsSync(c)) return readFileSync(c, 'utf8');
    }
    return null;
  };
}

const normalPath = p => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
const overlaps = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');

// A work forecast from the same job list. Recompute after a batch, since anyone
// can start editing between status and assignment. No locks, writes or launches.
export function parallelBatches(open, dirty, width = 4) {
  if (!Number.isInteger(width) || width < 1) throw new Error('Use a positive integer for --parallel');
  const occupied = dirty.map(normalPath);
  const remaining = new Set(open.map(j => j.id));
  const blocked = [];
  const pending = new Map();
  // The catalogue grows by appending jobs. Storage order put retired-menu
  // cleanup ahead of repairing launch. Keep ties in the director's order.
  const order = { foundation: 0, repair: 0, 'first-hour': 1, later: 2 };
  const ranked = [...open].sort((a, b) =>
    (order[a.scope] || 0) - (order[b.scope] || 0) || (a.wave ?? Infinity) - (b.wave ?? Infinity)
    || (b.playerValue ?? 0) - (a.playerValue ?? 0));
  for (const job of ranked) {
    const paths = reservations(job).map(normalPath);
    if (!paths.length || paths.some(p => !p || /[*?]/.test(p))) {
      blocked.push({ id: job.id, reason: 'scope', paths });
      continue;
    }
    const busy = paths.filter(p => occupied.some(f => overlaps(p, f)));
    if (busy.length) blocked.push({ id: job.id, reason: 'dirty', paths: busy });
    else pending.set(job.id, { paths, deps: job.dependsOn || [] });
  }
  const batches = [];
  while (pending.size) {
    const batch = [], used = [];
    for (const [id, { paths, deps }] of pending) {
      if (deps.some(d => remaining.has(d)) || paths.some(p => used.some(f => overlaps(p, f)))) continue;
      batch.push(id);
      used.push(...paths);
      if (batch.length === width) break;
    }
    if (!batch.length) break;
    batches.push(batch);
    for (const id of batch) { remaining.delete(id); pending.delete(id); }
  }
  for (const [id, { deps }] of pending) {
    blocked.push({ id, reason: 'dependency', needs: deps.filter(d => remaining.has(d)) });
  }
  return { batches, blocked };
}

// Selling is parked at 97. Holds start at 100. Priority 99 is still engine work.
export function deferredJob(job) {
  return job.scope === 'later' || job.priority === 97 || job.priority >= 100;
}

// The assignment owns the decision. Each part remains an independently
// revertible receipt. Once a part lands, it no longer reserves files or tests.
// Historical receipts become individual repair jobs if reverted.
export function assignmentsFor(plan, tags = new Set()) {
  const parts = Array.isArray(plan) ? plan : plan.briefs;
  const byId = new Map(parts.map(p => [p.id, p]));
  const owners = new Map(), ids = new Set(), work = [];
  const unique = values => [...new Set(values)];
  const landed = typeof tags === 'function' ? tags : (p => jobTagLanded(p, tags));
  if (byId.size !== parts.length) throw Error('Duplicate brief id');
  const add = (id, scope, direction, members) => {
    if (!id || !members.length || ids.has(id)) throw Error('Empty or duplicate assignment ' + id);
    ids.add(id);
    for (const p of members) {
      if (!byId.has(p)) throw Error(id + ' has unknown brief ' + p);
      if (owners.has(p)) throw Error(p + ' belongs to ' + owners.get(p) + ' and ' + id);
      owners.set(p, id);
    }
    const pending = members.map(key => byId.get(key)).filter(p => !p.absorbedInto && !landed(p));
    const rows = pending.length ? pending : members.map(key => byId.get(key));
    const primary = rows[0];
    work.push({
      id, scope, title: direction, lane: primary.lane, seat: primary.seat,
      risk: Math.max(...rows.map(p => p.riskOverride || p.risk || tier(p))),
      wave: Math.min(...rows.map(p => p.wave ?? 1)),
      playerValue: Math.max(...rows.map(p => p.playerValue || 0)),
      files: unique(rows.flatMap(p => p.files || [])), members, pending,
    });
  };
  for (const g of plan.assignments || []) {
    if (!g.direction || !['foundation', 'first-hour', 'later'].includes(g.scope)) throw Error('Missing direction or scope for ' + g.id);
    if (byId.has(g.id) || byId.has('fh2-' + g.id)) throw Error('Ambiguous assignment ' + g.id);
    // A mixed assignment can contain one current mechanic and its future showcases.
    // Keep the latter reachable by name without giving them active files or dependency edges.
    const parked = g.parts.filter(id => g.scope === 'later' || deferredJob(byId.get(id) || {}));
    const current = g.parts.filter(id => !parked.includes(id));
    if (!parked.length || current.length) {
      const title = parked.length ? byId.get(current[0])?.title || g.direction : g.direction;
      add(g.id, g.scope, title, current);
    }
    if (parked.length) add(current.length ? g.id + '-parked' : g.id, 'later', g.direction, parked);
  }
  for (const p of parts) if (!owners.has(p.id)) add(p.id, deferredJob(p) ? 'later' : 'repair', p.title, [p.id]);
  for (const g of work) {
    // A prerequisite is fulfilled by its actual part, even when its group
    // has unrelated work left. Order internal readers after their producers.
    const active = new Map(g.pending.map(p => [p.id, p]));
    const ordered = [];
    while (active.size) {
      const next = [...active.values()].find(p => !p.dependsOn?.some(d => active.has(d)));
      if (!next) throw Error('Internal dependency cycle in ' + g.id);
      active.delete(next.id);
      ordered.push(next);
    }
    g.pending = ordered;
    g.dependsOn = unique(ordered.filter(p => !p.supersededBy).flatMap(p => p.dependsOn || [])
      .filter(id => byId.has(id) && !landed(byId.get(id)))
      .map(id => owners.get(id)).filter(id => id !== g.id));
  }
  const late = new Set(work.filter(g => g.scope === 'later').map(g => g.id));
  for (const g of work) if (g.scope !== 'later' && g.dependsOn.some(id => late.has(id)))
    throw Error('First-hour assignment needs deferred work: ' + g.id);
  const remaining = new Map(dispatchUnits(work).map(g => [g.id, g.dependsOn]));
  while (remaining.size) {
    const before = remaining.size;
    for (const [id, deps] of remaining) if (!deps.some(x => remaining.has(x))) remaining.delete(id);
    if (before === remaining.size) throw Error('Assignment cycle: ' + [...remaining.keys()].join(', '));
  }
  return work;
}

// Domains describe related work, not atomic deliveries. LOAD can need an early DRAW
// part while a later DRAW part needs LOAD. Keep these edges on the individual rows.
function dispatchUnits(groups) {
  return groups.flatMap(g => {
    const pending = g.pending.filter(p => !p.supersededBy);
    if (!pending.length) return [];
    if (pending[0].domain) return pending.map(p => ({ ...p, scope: g.scope, pending: [p] }));
    return [{ ...g, pending }];
  });
}

export function sharedChecks(groups, exists = path => existsSync(join(REPO, path))) {
  const tests = new Set(), files = new Set();
  for (const g of groups) for (const part of g.pending) for (const p of part.files || []) {
    if (!/^[\w./-]+$/.test(p) || !exists(p)) continue;
    files.add(p);
    if (/^test\/.*\.(test|spec)\.[cm]?js$/.test(p)) tests.add(p);
  }
  return { files: [...files], tests: [...tests] };
}

// A dirty path can narrow the brief set without stranding unrelated work in
// the same assignment. Treat dirty parts and their consumers as integration
// work. Never issue their paths or tags to another builder.
export function availableAssignments(groups, dirty) {
  const pending = groups.flatMap(g => g.pending).filter(p => !p.supersededBy);
  const current = new Set(pending.map(p => p.id));
  const { blocked } = parallelBatches(pending, dirty);
  const unavailable = new Set(blocked.map(p => p.id));
  const clipped = [];
  const owner = new Map(groups.flatMap(g => g.pending.map(p => [p.id, g.id])));
  for (const g of groups) {
    const pending = g.pending.filter(p => current.has(p.id) && !unavailable.has(p.id));
    if (!pending.length) continue;
    const deps = pending.flatMap(p => p.dependsOn || []).filter(id => current.has(id)).map(id => owner.get(id));
    clipped.push({ ...g, pending, files: [...new Set(pending.flatMap(p => p.files))],
      dependsOn: [...new Set(deps.filter(id => id !== g.id))] });
  }
  return { ready: clipped, blocked: blocked.map(p => ({ ...p, part: p.id, id: owner.get(p.id) })) };
}

export function dirtyFiles() {
  const status = execFileSync('git', ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0');
  const dirty = [];
  for (let i = 0; i < status.length && status[i]; i++) {
    dirty.push(status[i].slice(3));
    if (/[RC]/.test(status[i].slice(0, 2))) dirty.push(status[++i]);
  }
  return dirty;
}

function describeChecks(groups) {
  groups = groups.map(g => ({ pending: g.pending.filter(p => !p.supersededBy) }));
  if (!groups.some(g => g.pending.length)) return;
  const { files, tests } = sharedChecks(groups);
  console.log('\nOne focused check for the batch. Keep only owned changes in --own.');
  if (tests.length) console.log('node scripts/test-kit/own-tree.mjs --own=' + files.join(',')
    + ' -- node --test --test-concurrency=1 ' + tests.join(' '));
  else console.log('No existing producer test in these paths. Add a focused case or find a live caller with git grep.');
  console.log('Tag only completed parts:', groups.flatMap(g => g.pending)
    .map(p => p.domain ? '[FND:' + p.id + ']' : '[fh2:' + p.id.replace(/^fh2-/, '') + ']').join(' '));
}

async function main() {
  const argvList = process.argv.slice(2);
  const argv = new Set(argvList);
  const option = key => argvList.find(a => a.startsWith(key + '='))?.slice(key.length + 1).trim();
  const jobsPath = option('--jobs') || DEFAULT_JOBS;
  if (jobsPath === DEFAULT_JOBS && (argv.has('--parallel') || option('--parallel') !== undefined)) {
    // The older grouping algorithm remains useful for fixtures. Live workers share a
    // single picker, including reservations that have no working tree changes yet.
    const { pickLive } = await import('../../scripts/fleet/fnd-next.mjs');
    const { head, picks, blocked, decisions, active } = pickLive({ width: Number(option('--parallel') ?? 3) });
    const ids = picks.map(p => p.id);
    if (argv.has('--json')) {
      console.log(JSON.stringify({ head, active, batches: ids.length ? [ids] : [], blocked, decisions,
        parts: Object.fromEntries(ids.map(id => [id, [id]])) }));
    } else {
      console.log('Preview ·', ids.join(' ') || 'no free jobs');
      if (active.length) console.log('Assigned ·', active.join(' '));
      if (decisions.length) console.log('Lead scope ·', decisions.map(j => j.id).join(' '));
    }
    return;
  }
  const plan = JSON.parse(readFileSync(jobsPath, 'utf8'));
  const jobs = Array.isArray(plan) ? plan : plan.briefs;

  if (argv.has('--tier')) {
    for (const j of jobs) if (!j.fullRowAt) j.risk = j.riskOverride || tier(j);
    writeFileSync(jobsPath, boardText(plan));
    console.log(`risk tiers written: ${[1, 2, 3].map((n) => `tier ${n}: ${jobs.filter((j) => j.risk === n).length}`).join(', ')}`);
    process.exit(0);
  }

  // One bounded log read (the clone is partial and huge: never walk all history or use -S).
  const checker = Array.isArray(plan) && argv.has('--lint') && !argv.has('--open')
    ? createLandingChecker() : landingChecker(jobs);
  const landed = (j) => checker.isLanded(j);

  const outstanding = jobs.filter((j) => !j.absorbedInto && !landed(j));

  // As with --open, use --all to include parked work.
  if (argv.has('--boards')) {
    const later = new Set((plan.assignments || []).filter(g => g.scope === 'later').flatMap(g => g.parts));
    for (const j of outstanding) {
      if (j.supersededBy || (!argv.has('--all') && (later.has(j.id) || deferredJob(j)))) continue;
      console.log([j.board || 'unassigned', j.domain ? 'foundation' : 'reference', j.id, j.title].join('\t'));
    }
    return;
  }

  // STRUCT-7: --packet=<id> writes packets/<id>.md generated from the open row. The packet id
  // is taken as given (run.mjs is launched with the same id); an existing file with different
  // content is left untouched, since it may be another agent's active packet.
  if (option('--packet') !== undefined) {
    const packetId = option('--packet').replace(/\.md$/, '');
    const packetsOpt = option('--packets-dir');
    const packetsDir = packetsOpt
      ? (isAbsolute(packetsOpt) ? packetsOpt : join(REPO, packetsOpt))
      : join(REPO, 'design', 'program', 'fleet', 'packets');
    if (!/^[\w.\-]+$/.test(packetId) || packetId === '.' || packetId === '..') {
      console.error(`--packet: invalid packet id "${packetId}"`);
      process.exitCode = 1;
      return;
    }
    const job = jobForPacket(jobs, packetId);
    if (!job) {
      console.error(`--packet: no job row for "${packetId}"`);
      process.exitCode = 1;
      return;
    }
    if (!outstanding.includes(job) || job.supersededBy) {
      console.error(`--packet: ${job.id} is not open (landed, absorbed or superseded); refusing to regenerate a terminal packet`);
      process.exitCode = 1;
      return;
    }
    const text = packetTextForJob(job, { packetId, readBrief: briefReaderFor(jobsPath) });
    mkdirSync(packetsDir, { recursive: true });
    const target = join(packetsDir, `${packetId}.md`);
    if (existsSync(target)) {
      if (readFileSync(target, 'utf8') !== text) {
        console.error(`--packet: ${target} already exists with different content; left untouched`);
        process.exitCode = 1;
        return;
      }
      console.log(`${packetId} packet already current: ${target}`);
      return;
    }
    writeFileSync(target, text);
    console.log(`wrote ${target}`);
    return;
  }

  // STRUCT-7 retire report (never deletes): tracked packets that are clean, have no open
  // row, no active run and no inbound link. The director lands the git rm and records the
  // paths as the row's deletes in fh2-jobs.json.
  if (argv.has('--retire-packets')) {
    try {
      const tracked = trackedPacketPaths();
      const retire = retirePacketPaths({
        trackedPackets: tracked,
        dirtyFiles: dirtyFiles(),
        openPacketKeys: outstanding.flatMap(packetKeysForJob),
        activePacketIds: activePacketIds(),
        linkedPacketIds: linkedPacketStems(tracked),
      });
      if (argv.has('--json')) console.log(JSON.stringify({ retire }, null, 2));
      else {
        for (const p of retire) console.log(p);
        console.log(`retire: ${retire.length} of ${tracked.length} tracked packets (report only; nothing deleted)`);
      }
    } catch (error) {
      console.error(`--retire-packets: ${error.message}`);
      process.exitCode = 1;
    }
    return;
  }

  if (argv.has('--lint')) {
    // Check dependencies against the entire graph even for the open view.
    const active = argv.has('--open') ? new Set(outstanding.map(j => j.id)) : null;
    if (!Array.isArray(plan)) assignmentsFor(plan, landed);
    const openIds = new Set(outstanding.map(j => j.id));
    const absent = new Set(findAbsentDeletes(outstanding, { root: REPO, ref: 'HEAD' }).map(entry => entry.spec));
    const findings = lintJobs(jobs, briefReaderFor(jobsPath), {
      isOpen: (j) => openIds.has(j.id),
      isDeleteAbsent: (spec) => absent.has(spec),
    }).filter(f => !active || active.has(f.job));
    // Advice, not a defect: the next rows a builder will be dealt that still lack craft.
    const { planBatch } = await import('../../scripts/fleet/fnd-next.mjs');
    const needsCraft = jobsPath !== DEFAULT_JOBS ? [] : planBatch({ width: 30, landed: new Set(jobs.filter(landed).map(j => j.id)),
      jobs: readFoundationJobs().filter(j => !j.packetId && !j.absorbedInto && !j.supersededBy) })
      .picks.map(p => [p.id, craftGaps(p.job.craft)]).filter(([, gaps]) => gaps.length);
    if (argv.has('--json')) {
      console.log(JSON.stringify({ findings, needsCraft: Object.fromEntries(needsCraft) }, null, 2));
    } else {
      if (needsCraft.length) console.log(needsCraft.length + ' of the next 30 rows lack craft. Fill it with scripts/fleet/fnd-edit.mjs.');
      for (const [id, gaps] of needsCraft) console.log('needs craft\t' + id + '\t' + (gaps.length > 5 ? 'none yet' : 'missing ' + gaps.join(', ')));
      for (const f of findings) console.log(`${f.rule}\t${f.job}\t${f.detail}`);
      const byRule = {};
      for (const f of findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
      const parts = Object.keys(byRule).sort().map((r) => `${r}: ${byRule[r]}`).join(', ');
      console.log(`lint: ${active?.size ?? jobs.length} jobs, ${findings.length} findings${parts ? ` (${parts})` : ''}`);
    }
    process.exit(findings.length ? 1 : 0);
  }

  const groups = assignmentsFor(plan, landed);
  const partsView = argv.has('--parts') || Array.isArray(plan);
  const pendingGroups = groups.filter(g => g.pending.length);
  const open = partsView ? outstanding : pendingGroups.filter(g => argv.has('--all') || g.scope !== 'later');
  const getGroup = key => groups.find(g => g.id === key || g.members.includes(key) || g.members.includes('fh2-' + key));
  // An individual FND id scopes checks to that packet, never the entire domain.
  const selectParts = (group, key) => group.pending.filter(p =>
    !p.supersededBy && (!p.domain || key === group.id || key === p.id));
  if (option('--check') !== undefined) {
    const selection = new Set();
    for (const key of option('--check').split(',')) {
      const g = getGroup(key.trim());
      if (!g) throw Error('Unknown assignment ' + key);
      const replaced = g.pending.find(p => p.supersededBy && [p.id, p.id.replace(/^fh2-/, '')].includes(key.trim()));
      if (replaced) {
        console.log(replaced.id, 'Superseded by', replaced.supersededBy);
        continue;
      }
      for (const p of selectParts(g, key.trim())) selection.add(p);
    }
    const eligible = argv.has('--available') ? availableAssignments(groups, dirtyFiles()).ready : groups;
    describeChecks(eligible.map(g => ({ pending: g.pending.filter(p => selection.has(p)) })));
    return;
  }
  if (argv.has('--parallel') || option('--parallel') !== undefined) {
    const dirty = dirtyFiles();
    const { ready, blocked } = partsView ? { ready: open.filter(p => !p.supersededBy), blocked: [] }
      : availableAssignments(dispatchUnits(open), dirty);
    const plan = parallelBatches(ready, dirty, Number(option('--parallel') ?? 4));
    plan.blocked.push(...blocked);
    if (!partsView) plan.parts = Object.fromEntries(ready.map(g => [g.id, g.pending.map(p => p.id)]));
    if (argv.has('--json')) console.log(JSON.stringify(plan, null, 2));
    else {
      console.log(open.length, 'open /', plan.batches.length, 'batches /', plan.blocked.length, 'need integration or scoping');
      plan.batches.forEach((jobs, i) => console.log(i + 1, jobs.join(' ')));
      for (const j of plan.blocked) console.log(j.reason, j.id, j.part || '', (j.paths || j.needs).join(' '));
    }
    return;
  }
  const query = option('--find');
  const id = option('--job');
  if (id !== undefined) {
    let group = getGroup(id);
    if (!group) {
      console.error('Unknown assignment. Search with --find=<words or path>.');
      process.exitCode = 1;
      return;
    }
    const detail = jobs.find(p => p.id === id || p.id === 'fh2-' + id);
    const owner = jobs.find(j => j.domain && j.references?.includes(group.id));
    if (owner) console.log('Design reference for', owner.id, '·', owner.title, '· use fnd-next for current assignments');
    if (detail?.supersededBy && argv.has('--available')) {
      console.log(detail.id, checker.status(detail).text, 'Superseded by', detail.supersededBy);
      return;
    }
    if (argv.has('--available') && group.pending.length) {
      const { ready, blocked } = availableAssignments(groups, dirtyFiles());
      const requested = new Set(selectParts(group, id).map(p => p.id));
      for (const b of blocked.filter(x => requested.has(x.part))) console.log('With integrator:', b.part, (b.paths || b.needs).join(' '));
      group = ready.find(g => g.id === group.id);
      if (!group) return;
      const pending = selectParts(group, id);
      if (!pending.length) return;
    }
    if (detail?.domain) {
      group = { ...detail, scope: group.scope, pending: selectParts(group, id),
        risk: detail.riskOverride || detail.risk || tier(detail),
        dependsOn: (detail.dependsOn || []).filter(d => outstanding.some(p => p.id === d)) };
    }
    console.log(group.id, '·', group.scope, '· tier', group.risk, '·', group.pending.length, 'remaining');
    console.log(group.title);
    if (group.dependsOn.length) console.log('Open dependencies:', group.dependsOn.join(', '));
    if (detail && !argv.has('--available')) {
      const state = checker.status(detail);
      console.log(detail.id, state.text, detail.brief || detail.title);
      if (detail.supersededBy) console.log('Superseded by', detail.supersededBy);
      for (const entry of state.surviving || []) console.log(' surviving:', entry);
      if (detail.fullRowAt) {
        console.log(`Trimmed row. Full brief: git show ${detail.fullRowAt}:plans/first-hour/fh2-jobs.json`);
        return;
      }
      if (detail.domain && !detail.supersededBy) {
        console.log('\n' + packetTextForJob(detail));
        return;
      }
      console.log(detail.design || briefReaderFor(jobsPath)(detail.brief)?.trim() || 'Missing brief');
      if (detail.supersededBy) return;
    } else {
      for (const p of group.pending) console.log(' -', p.id, p.title, '·', p.brief || p.seat);
      console.log('Owners:', group.files.filter(p => !p.startsWith('test/')).join(', '));
    }
    if (group.pending.length && !owner) describeChecks([group]);
    return;
  }
  if (query !== undefined) {
    const words = query.toLowerCase().replaceAll('\\', '/').split(/\s+/);
    const matches = open.filter(j => {
      const text = [j.id, j.title, j.area, j.lane, ...(j.files || []), ...(j.pending || []).flatMap(p => [p.id, p.title, p.area])].join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    }).sort((a, b) => b.playerValue - a.playerValue || a.wave - b.wave);
    for (const j of matches.slice(0, 12)) console.log(j.id, '·', j.title.split('. ')[0]);
    console.log(matches.length + ' open matches. Showing up to 12. Use --job=<id> to read one.');
    return;
  }
  const claimedNotLanded = (rows) => rows
    .map(p => ({ id: p.id, supersededBy: p.supersededBy, state: checker.status(p) }))
    .filter(({ state }) => state.state === 'claimed-not-landed')
    .map(({ id, supersededBy, state }) => ({ id, supersededBy, surviving: state.surviving }));
  if (!partsView) {
    const deferred = pendingGroups.filter(g => g.scope === 'later').length;
    if (argv.has('--json')) {
      console.log(JSON.stringify({ open: open.map(g => g.id), later: deferred,
        foundation: jobs.filter(p => p.domain).map(p => ({ id: p.id, domain: p.domain,
          state: p.absorbedInto ? 'absorbed' : checker.status(p).state, supersededBy: p.supersededBy })),
        landed: groups.filter(g => g.scope !== 'repair' && !g.pending.length).map(g => g.id),
        claimedNotLanded: claimedNotLanded(open.flatMap(g => g.pending)),
        assignments: open.map(g => ({ id: g.id, scope: g.scope, dependsOn: g.dependsOn,
          parts: g.pending.map(p => p.id), risk: g.risk })) }));
      return;
    }
    if (!argv.has('--open')) console.log(open.length, 'active assignments covering',
      open.reduce((n, g) => n + g.pending.length, 0), 'open parts.', deferred, 'later assignments.', jobs.filter(landed).length, 'landed parts.');
    for (const g of open) console.log([g.id, g.scope, 'tier' + g.risk, g.pending.length, g.title.split('. ')[0]].join('\t'));
    return;
  }
  if (argv.has('--json')) {
    console.log(JSON.stringify({
      landed: jobs.filter(landed).map(j => j.id),
      absorbed: jobs.filter(j => j.absorbedInto).map(j => j.id),
      open: open.map(j => j.id),
      claimedNotLanded: claimedNotLanded(open),
    }));
    return;
  }
  if (!argv.has('--open')) console.log(jobs.filter(landed).length, 'landed /', open.length, 'open parts');
  for (const p of open) {
    const state = checker.status(p);
    const line = [p.id, p.lane, p.seat, 'risk' + (p.risk || tier(p)), 'w' + p.wave].join('\t');
    console.log(state.state === 'claimed-not-landed' ? `${line}\t${state.text}` : line);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main().catch(error => { console.error(error.message); process.exitCode = 1; });
