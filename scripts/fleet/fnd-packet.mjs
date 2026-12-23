// Named foundation handoff. Caller discovery is advisory and can never silently expand write access.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseDelete } from '../lib/landingDeletes.mjs';
import { formatBrief } from '../../plans/first-hour/fh2-status.mjs';
export { formatBrief };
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
