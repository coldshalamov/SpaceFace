// Named foundation handoff. Caller discovery is advisory and can never silently expand write access.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseDelete } from '../lib/landingDeletes.mjs';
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


export function formatBrief(pick, head) {
  const { id, job, files, role } = pick;
  const sections = [
    '# FND-' + id + ' · ' + job.title,
    'Base ' + head + ' · ' + (pick.board === 'director' ? 'Director only · for the largest creative models. The output is finished design detail and the builder jobs that follow from it' : pick.board === 'inference' ? 'INFERENCE · apply only the specified edit. Leave design choices and shared systems to their owner.' : pick.board === 'ember' ? 'Ember · bounded implementation' : job.board ? job.board + ' · specialist owner' : role === 'deepseek' ? 'OpenCode Go DeepSeek Flash max, bounded backend task' : 'Codex owner'),
    'Changes: ' + files.join(', '),
    // scripts/fleet/run.mjs refuses a packet without these two lines.
    'Number: ' + String(job.outcome || job.player || job.title).replace(/\s+/g, ' '),
    'Budget: ' + (job.budgetMin || 90) + ' minutes',
    'Read AGENTS.md. Other people are editing this checkout; keep their work. The paths above are where the work is. If finishing needs another file, edit it.',
    job.player && '## What the player should experience\n' + job.player,
    '## Build\n' + job.design,
    job.retire && '## Remove\n' + job.retire,
    job.deletes?.length && 'Remove these in the same change\n' + job.deletes.map(d => '- ' + d).join('\n'),
    ...(job.builtButOff || []).filter(b => b.remaining).map(b => b.title + ' · ' + b.remaining),
    ...(job.leadNotes || []).map(n => '- ' + n),
    job.references?.length && 'Existing design examples in fh2-jobs.json · ' + job.references.join(', '),
    '## Builder checks\nRun only the focused tests for what changed. The batch verifier owns game boots, screenshots, replay checks, benchmarks and reviews, even when listed below.',
    job.tests?.length && 'Focused tests through own-tree, one process at a time\n' + job.tests.join(' '),
    job.readTests?.length && 'Use these tests unchanged through own-tree\n' + job.readTests.join(' '),
    job.movesReplays && 'This is expected to move replays. Say so in the commit message so the verifier re-records them.',
    'Commit by exact path. Put [FND:' + id + '] in the subject only when the whole job is complete. Do not push or change Play.',
    job.check && '## Acceptance criteria for the batch verifier\n' + job.check,
  ];
  return sections.filter(Boolean).join('\n\n') + '\n';
}

// Preserve the named preview entry point. Packet text goes straight to the director.
// A checked-in or dirty packet from a different run is never overwritten.
async function main(args) {
  const only = args.filter(s => s !== '--dry-run' && s !== '--claim');
  if (!only.length || only.some(id => id.startsWith('-')) || (args.includes('--claim') && args.includes('--dry-run'))) {
    throw Error('Use fnd-packet.mjs <id> ... [--dry-run|--claim]');
  }
  const { pickLive } = await import('./fnd-next.mjs');
  const claim = args.includes('--claim');
  const { head, picks, blocked, decisions } = pickLive({ only, claim, width: 3 });
  if (picks.length !== only.length) throw Error('Unavailable jobs ' + JSON.stringify([...blocked, ...decisions]));
  console.log(claim ? 'Assigned' : 'Preview only');
  for (const p of picks) console.log(formatBrief(p, head));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
