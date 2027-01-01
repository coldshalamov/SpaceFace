#!/usr/bin/env node
// Add job rows and groups to plans/first-hour/fh2-jobs.json from a spec, without rewriting any row
// that is already there. A director writes the spec; this places it. The work list is tens of thousands of lines
// that many agents edit, so rows are appended as text and every existing row is proven unchanged.
//
//   node scripts/fleet/fnd-add.mjs <spec.mjs> [<spec.mjs> ...] [--dry]
//
// A spec is a module:
//   export const NOTE = "one line added to every row's lead notes";            // optional
//   export const rows = [{ id, board, seat, priority, budgetMin, movesReplays, dependsOn, files,
//                          tests, deletes, title, player, design, check, brief, firmness, craft }];
//   craft: { moment, sparks, technique, bar, traps, level } carries the plan to the builder. See BUILD-RULES.md.
//   landsDirty: true on a row whose job is to commit work already lying unfinished in the shared folder.
//   export const groups = [{ id, direction, parts: ['ROW-ID', ...] }];
//
// The first word of an id is its domain (PLAY-, CONTENT-, FX-, SIM-, STRUCT-, DIRECT-). Write a file
// that does not exist yet as '+path'. A folder may be named to own everything in it. A bare file name
// is resolved when exactly one tracked file has it. Every row must sit in a group. Problems are listed and nothing is written until they are fixed.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { craftGaps, craftProblems } from '../../plans/first-hour/fh2-status.mjs';

const BOARDS = ['inference', 'ember', 'engine', 'art', 'ui', 'design', 'sound', 'director'];
const FIELDS = ['id', 'board', 'seat', 'priority', 'budgetMin', 'movesReplays', 'dependsOn', 'files', 'tests', 'deletes', 'title', 'player', 'design', 'check', 'firmness'];
const KNOWN = new Set([...FIELDS, 'brief', 'landsDirty', 'craft']);
const asRow = r => Array.isArray(r) ? Object.fromEntries(FIELDS.map((k, i) => [k, r[i]])) : r;
const asGroup = g => Array.isArray(g) ? { id: g[0], direction: g[1], parts: g[2] } : g;

// Pure: returns the new file text and what was added. `tracked` is the list of repo paths that exist;
// `findTests(sourcePath)` may suggest tests for a row that names none.
export function planInsert(before, { rows = [], groups = [], note = '', tracked = [], findTests = () => [] }) {
  if (before.includes('\r\n')) throw Error('The work list has CRLF line endings. Stop and restore LF.');
  const old = JSON.parse(before);
  const ids = new Set(old.briefs.map(b => b.id));
  const groupIds = new Set(old.assignments.map(a => a.id));
  const trackedSet = new Set(tracked);
  const byBase = new Map();
  for (const p of tracked) { const b = path.posix.basename(p); byBase.set(b, [...(byBase.get(b) || []), p]); }
  const problems = [], warnings = [];
  const resolve = (id, p) => {
    if (p.startsWith('+')) { if (trackedSet.has(p.slice(1))) problems.push(`${id}: '${p}' is marked new but exists`); return p.slice(1); }
    if (trackedSet.has(p)) return p;
    const dir = p.replace(/\/$/, '') + '/';
    if (tracked.some(t => t.startsWith(dir))) return dir.slice(0, -1);   // a folder the job owns
    const hits = byBase.get(path.posix.basename(p)) || [];
    if (hits.length === 1) return hits[0];
    problems.push(`${id}: ${hits.length ? 'ambiguous' : 'missing'} file ${p}${hits.length ? ' -> ' + hits.slice(0, 4).join(', ') : ''}`);
    return null;
  };
  const fresh = rows.map(asRow).filter(r => !ids.has(r.id));
  const newIds = new Set(fresh.map(r => r.id));
  if (newIds.size !== fresh.length) problems.push('the spec repeats an id');
  const built = fresh.map(r => {
    const { id } = r;
    for (const k of Object.keys(r)) if (!KNOWN.has(k)) problems.push(`${id}: the field ${k} would be dropped`);
    for (const k of ['title', 'player', 'design', 'check']) if (!String(r[k] || '').trim()) problems.push(`${id}: ${k} is empty`);
    if (!BOARDS.includes(r.board)) problems.push(`${id}: unknown board ${r.board}`);
    const files = [...new Set((r.files || []).map(p => resolve(id, p)).filter(Boolean))];
    if (!files.length) problems.push(`${id}: names no file`);
    const tests = (r.tests || []).filter(t => trackedSet.has(t) || (problems.push(`${id}: missing test ${t}`), false));
    for (const src of files.filter(p => p.startsWith('src/')).slice(0, 3)) {
      for (const hit of findTests(src).slice(0, 2)) if (tests.length < 4 && !tests.includes(hit)) tests.push(hit);
    }
    if (!tests.length) warnings.push(`${id}: no test named or found`);
    for (const d of r.dependsOn || []) if (!ids.has(d) && !newIds.has(d)) problems.push(`${id}: unknown dependsOn ${d}`);
    for (const d of r.deletes || []) if (!trackedSet.has(d.split(':')[0])) problems.push(`${id}: delete target absent ${d}`);
    if (r.craft !== undefined) problems.push(...craftProblems(r.craft).map(p => id + ': ' + p));
    if (craftGaps(r.craft).length) warnings.push(id + ': craft lacks ' + craftGaps(r.craft).join(', '));
    const domain = id.split('-')[0];
    const moves = !!r.movesReplays;
    return {
      id, board: r.board, title: r.title, domain, lane: domain.toLowerCase(), phase: 'checkpoint', wave: 40,
      priority: r.priority ?? 50, seat: r.seat || (r.board === 'director' ? 'director' : 'astra-high'), budgetMin: r.budgetMin ?? 90,
      parallelSafe: true, movesReplays: moves, serialOn: moves ? ['replays'] : [], dependsOn: r.dependsOn || [],
      files, tests, player: r.player, design: Array.isArray(r.design) ? r.design.join('\n') : r.design, check: r.check, deletes: r.deletes || [],
      firmness: r.firmness || 'direct', tagAliases: ['FND:' + id], leadNotes: note ? [note] : [], outcome: r.player,
      ...(r.brief ? { brief: r.brief } : {}), ...(r.landsDirty === true ? { landsDirty: true } : {}),
      ...(r.craft ? { craft: r.craft } : {}),
    };
  });
  const newGroups = groups.map(asGroup).filter(g => !groupIds.has(g.id))
    .map(({ id, direction, parts, scope }) => ({ id, scope: scope || 'foundation', direction, parts }));
  const allIds = new Set([...ids, ...newIds]);
  for (const g of newGroups) for (const p of g.parts) if (!allIds.has(p)) problems.push(`group ${g.id}: unknown part ${p}`);
  const inGroup = new Set([...old.assignments, ...newGroups].flatMap(g => g.parts));
  for (const b of built) if (!inGroup.has(b.id)) problems.push(`${b.id}: is in no group`);

  let text = before;
  if (built.length) {
    const tail = '\n  ]\n}';
    const at = text.lastIndexOf(tail);
    if (at < 0 || text.slice(at + tail.length).trim()) throw Error('The work list does not end the way this tool expects.');
    text = text.slice(0, at) + ',\n' + built.map(b => JSON.stringify(b, null, 2).split('\n').map(l => '    ' + l).join('\n')).join(',\n') + text.slice(at);
  }
  if (newGroups.length) {
    const head = '"assignments": [\n';
    const at = text.indexOf(head);
    if (at < 0) throw Error('The assignments list was not found.');
    text = text.slice(0, at + head.length) + newGroups.map(g => '    ' + JSON.stringify(g) + ',\n').join('') + text.slice(at + head.length);
  }
  const now = JSON.parse(text);
  old.briefs.forEach((b, i) => { if (JSON.stringify(b) !== JSON.stringify(now.briefs[i])) throw Error('An existing row changed: ' + b.id); });
  const kept = new Map(now.assignments.map(a => [a.id, JSON.stringify(a)]));
  for (const a of old.assignments) if (kept.get(a.id) !== JSON.stringify(a)) throw Error('An existing group changed: ' + a.id);
  return { text, added: built, addedGroups: newGroups, problems, warnings, total: now.briefs.length };
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const specs = args.filter(a => a !== '--dry');
  if (!specs.length) throw Error('Usage: fnd-add.mjs <spec.mjs> [<spec.mjs> ...] [--dry]');
  const file = 'plans/first-hour/fh2-jobs.json';
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 << 20 });
  const tracked = git('ls-files', 'src', 'scripts', 'test', 'docs', 'electron', 'design', 'plans', 'styles', 'assets', 'tools', 'index.html', 'package.json').split('\n').filter(Boolean);
  // Every 'folder/file.js' the tests name, read in one search: a batch of ninety rows asks about hundreds of files.
  const named = new Map();
  for (const line of git('grep', '-o', '-E', '[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+[.](js|mjs)', '--', 'test/*.test.mjs').split('\n')) {
    const at = line.indexOf(':'); if (at < 0) continue;
    const key = line.slice(at + 1); if (!named.has(key)) named.set(key, new Set()); named.get(key).add(line.slice(0, at));
  }
  const findTests = src => [...(named.get(src.split('/').slice(-2).join('/')) || [])].sort((a, b) => a.length - b.length);
  const rows = [], groups = []; let note = '';
  for (const s of specs) {
    const mod = await import(pathToFileURL(path.resolve(s)).href);
    if (mod.NOTE) note = mod.NOTE;
    for (const [k, v] of Object.entries(mod)) { if (k.startsWith('rows')) rows.push(...v); if (k.startsWith('groups')) groups.push(...v); }
  }
  const before = readFileSync(file, 'utf8');
  const out = planInsert(before, { rows, groups, note, tracked, findTests });
  const write = !dry && !out.problems.length;
  console.log(`rows +${out.added.length} (now ${out.total}), groups +${out.addedGroups.length}` + (write ? '' : ' · nothing written'));
  for (const b of out.added) console.log(`  ${b.id.padEnd(34)} p${String(b.priority).padEnd(3)} ${b.board.padEnd(8)} files ${b.files.length} tests ${b.tests.length}`);
  for (const w of out.warnings) console.log('  note: ' + w);
  if (out.problems.length) { console.log('Fix these, then run again:'); for (const p of out.problems) console.log('  ' + p); process.exitCode = 1; }
  if (write) {
    if (readFileSync(file, 'utf8') !== before) throw Error('The work list changed while this ran. Nothing written: run it again.');
    writeFileSync(file, out.text);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
