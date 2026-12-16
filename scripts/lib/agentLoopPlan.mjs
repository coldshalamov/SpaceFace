// Read-only routing advice, not an impact-analysis oracle or an acceptance receipt.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';

export function parseOptions(argv, allowed) {
  const options = Object.create(null), positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) { positional.push(token); continue; }
    const at = token.indexOf('=');
    const key = token.slice(2, at < 0 ? undefined : at);
    if (!Object.hasOwn(allowed, key)) throw new Error(`Unknown option --${key}`);
    if (Object.hasOwn(options, key) && allowed[key] !== 'list') throw new Error(`Duplicate option --${key}`);
    if (allowed[key] === 'boolean') {
      if (at >= 0) throw new Error(`--${key} does not take a value`);
      options[key] = true;
    } else {
      const value = at >= 0 ? token.slice(at + 1) : argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`--${key} requires a value`);
      if (allowed[key] === 'list') (options[key] ||= []).push(value);
      else options[key] = value;
    }
  }
  return { options, positional };
}

export function positiveInteger(value, fallback, max = 600_000) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || n > max) throw new Error(`Expected an integer in 1..${max}: ${value}`);
  return n;
}

export function insideRoot(root, file) {
  const base = realpathSync(root), target = realpathSync(resolve(root, file));
  const rel = relative(base, target);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || !statSync(target).isFile()) {
    throw new Error(`Expected a file inside the repository: ${file}`);
  }
  return target;
}

export function scenarioPath(root, ref) {
  const name = /[\\/]|\.json$/.test(ref) ? ref : `src/testing/scenarios/${ref}.scenario.json`;
  return insideRoot(root, name);
}

// Failure suppression only, NEVER a cache of passing acceptance. Hash bytes, not mtimes.
export function failureKey(root, files, invocation, environment = {}) {
  const hash = createHash('sha256');
  const part = value => { const b = Buffer.from(value); hash.update(String(b.length) + ':'); hash.update(b); };
  part(realpathSync(root)); part(JSON.stringify(invocation));
  part(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, ...environment }));
  for (const file of [...new Set(files)].sort()) {
    part(file);
    try { part(readFileSync(insideRoot(root, file))); }
    catch (error) { if (error.code === 'ENOENT') part('<absent>'); else throw error; }
  }
  return hash.digest('hex');
}

export function aggregateRows(rows, expected) {
  const complete = rows.length === expected;
  const diagnostic = complete && rows.length > 0 && rows.every(r => r.diagnostic === true && r.captureOk === true && r.exitClass === 4);
  const ok = complete && rows.length > 0 && rows.every(r => r.exitClass === 0 && r.ok === true && r.nonPromoting !== true);
  return { ok, nonPromoting: true, status: ok ? 'focused-checks-passed' : diagnostic ? 'diagnostic-complete' : complete ? 'failed-or-incomplete' : 'interrupted',
    exitClass: ok ? 0 : diagnostic ? 4 : complete ? Math.max(1, ...rows.map(r => Number.isInteger(r.exitClass) ? r.exitClass : 3)) : 3,
    completed: rows.length, expected, gameBoots: 0,
    note: 'Orchestration summary, not a new evidence class. Original executor results retain their own scope. Public-route acceptance is separate.' };
}
