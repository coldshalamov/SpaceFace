// node scripts/fleet/fnd-packet.mjs <id> [<id> ...] [--dry-run]  (run from the repo root)
// Writes design/program/fleet/packets/FND-<id>.md from plans/first-hour/fh2-jobs.json and prints one
// queue line per job. At dispatch it computes, at HEAD, every importer/caller of each delete and lists them as owned,
// and it carries the plan check's repair notes so the builder fixes a stale premise before building.
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readFoundationJobs } from '../../plans/first-hour/fh2-status.mjs';
import { parseDelete } from '../lib/landingDeletes.mjs';
const BACKEND = { 'astra-high': ['astra', '--effort=high'], 'astra-high+subagents': ['astra', '--effort=high'], deepseek: ['deepseek', ''], ember: ['ember11', ''], specialist: ['astra', '--effort=high'] };
const ROOTS = ['src', 'scripts', 'test', 'tools', 'electron', 'vendor', 'package.json', '.github'];
const gitGrep = (args) => {
  try { return execFileSync('git', ['grep', '-l', ...args, 'HEAD', '--', ...ROOTS], { maxBuffer: 64 << 20 }).toString().split('\n').filter(Boolean).map((l) => l.replace(/^HEAD:/, '')); } catch { return []; }
};
export function callersOf(del) {
  const parsed = parseDelete(del);
  if (!parsed) return { del, files: [], note: 'invalid delete' };
  const { path: file, symbol: symRaw } = parsed;
  let exists = true; try { execFileSync('git', ['cat-file', '-e', `HEAD:${file}`], { stdio: 'ignore' }); } catch { exists = false; }
  if (!exists) return { del, files: [], note: 'already absent at HEAD' };
  if (!symRaw) {
    const base = file.split('/').pop().replace(/\.(m?js|cjs)$/, '');
    const files = gitGrep(['-F', '-e', `/${base}.js`, '-e', `/${base}.mjs`, '-e', `/${base}.cjs`, '-e', `/${base}'`, '-e', `/${base}"`]).filter((f) => f !== file);
    return { del, files };
  }
  const cleaned = symRaw.replace(/^\s*(export\s+)?(default\s+)?(async\s+)?(function\*?|const|let|var|class)?\s*/, '');
  const sym = (cleaned.match(/^([A-Za-z_$][\w$]*)/) || [])[1];
  if (!sym) return { del, files: [], note: 'symbol unreadable: ' + symRaw.slice(0, 60) };
  // Only a bare exported name has callers; a described in-file edit ("registry.get(...) fallback") names no symbol.
  if (!/^[A-Za-z_$][\w$]*\s*(\(\))?\s*$/.test(cleaned)) return { del, files: [], note: 'in-file edit; no callers outside the file' };
  // A caller imports the module AND names the symbol (a local helper with the same name elsewhere is not a caller).
  const base = file.split('/').pop().replace(/\.(m?js|cjs)$/, '');
  const importers = new Set(gitGrep(['-F', '-e', `/${base}.js`, '-e', `/${base}.mjs`, '-e', `/${base}.cjs`, '-e', `/${base}'`, '-e', `/${base}"`]));
  const files = gitGrep(['-w', '-F', sym]).filter((f) => f !== file && importers.has(f));
  return { del, files, sym };
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const ids = process.argv.slice(2).filter(arg => arg !== '--dry-run');
  const jobs = readFoundationJobs();
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const head = execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim();
  let emberFlip = 0; let dsFlip = 0;
  for (const id of ids) {
    const j = byId.get(id);
    if (!j || j.absorbedInto) {
      console.error(j ? `${id} was absorbed into ${j.absorbedInto}` : 'no job ' + id);
      process.exitCode = 1;
      continue;
    }
    const pid = `FND-${j.id}`;
    const deps = (j.dependsOn || []).map((d) => `FND-${d}`);
    const own = new Set(j.files);
    const callers = (j.deletes || []).map(callersOf);
    const extra = [...new Set(callers.flatMap((c) => c.files))].filter((f) => !own.has(f));
    // A caller list this long means the symbol is too generic to trace: name it in the notes and leave Changes to the owned files.
    if (extra.length > 60) { console.error(`  ${pid}: ${extra.length} callers — symbol too generic, not added to Changes`); extra.length = 0; }
    const vision = j.firmness === 'vision';
    const remaining = (j.builtButOff || []).filter(item => item.remaining)
      .map(item => `- #${item.number} ${item.title}. ${item.remaining}`);
    const v = j.verify || {};
    const repair = v.ok === false ? `## Repairs from the plan check (apply these before building; the plan was checked against HEAD on 12-14)
Problems found: ${v.problems}
${v.fix ? `Repair: ${v.fix}` : 'Repair: none written; fix the premise against the code and say how in the receipt.'}
If a premise is now false at HEAD, build the job's goal against the code as it is; never stop at analysis.
` : '';
    const budget = Math.min(120, j.budgetMin || 90);
    const body = `# ${pid} · BUILD: ${j.title}

Budget: ${budget} minutes${budget > 90 ? ' (commit a working slice by minute 90)' : ''}
Changes: ${[...own, ...extra].join(', ')}; plus the focused tests for them and the owning docs/systems page. own-commit --as=${pid} in any file another agent has dirty.
Number: ${String(j.check || '').replace(/\n/g, ' ')}

Read first: \`plans/first-hour/foundation/BUILD-RULES.md\`, then \`plans/first-hour/foundation/FOUNDATION.md\` (the plan of record:
its lead decisions and principles, then the ${j.phase || ''} section). Commit by path with the tag \`[FND:${j.id}]\` in the subject.

## Design (${vision ? 'vision: the goal, boundary, deletion and check are fixed; you find the best implementation in the code' : 'decided'})
${j.design}
${remaining.length ? '\n## Built-but-off work in this packet\n' + remaining.join('\n') + '\n' : ''}${vision ? '\nIf the code shows a better structure for the same goal, build that and say why in the receipt. This job ends in a commit that changes the game\'s code, or a revert with two lines on why.\n' : ''}
${repair}${(j.leadNotes || []).length ? `## Lead notes\n${j.leadNotes.map((n) => `- ${n}`).join('\n')}\n` : ''}
## Delete in the same change
${(j.deletes || []).length ? j.deletes.map((d) => `- ${d}`).join('\n') : '- whatever this replaces; name it in the receipt'}
Your receipt lists each deletion with the command that proves it is gone (for example \`git grep -c <symbol> -- src\` returning 0).

## Callers of those deletions at HEAD ${head} (computed at dispatch; they are yours to move in the same change)
${callers.length ? callers.map((c) => `- ${c.del}: ${c.note ? c.note : (c.files.length ? c.files.join(', ') : 'no other references')}`).join('\n') : '- none'}

## Landed before you
${deps.length ? deps.map((d) => `- ${d}`).join('\n') : '- nothing required'}

## Replays
${j.movesReplays ? `This job may move simulation replays. Record and check in \`.devshots/lock/${pid}\` through own-tree and name every moved replay and why in the receipt; never copy goldens into design/program/engine/replays (the lead re-records).` : 'This job must not move any behaviour-lock replay or the check:sim:quick hash; a moved hash is a bug in the change.'}
`;
    if (dryRun) {
      process.stdout.write(body);
      continue;
    }
    writeFileSync(`design/program/fleet/packets/${pid}.md`, body);
    let [be, flag] = BACKEND[j.seat] || BACKEND['astra-high'];
    if (be === 'ember11') be = emberFlip++ % 2 ? 'ember11b' : 'ember11';
    if (be === 'deepseek') be = dsFlip++ % 2 ? 'deepseek2' : 'deepseek';
    console.log(`${pid} ${be} ${Math.min(135, budget + 15)}${flag ? ' ' + flag : ''}`);
    if (extra.length) console.error(`  ${pid}: +${extra.length} caller files added to Changes`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();
