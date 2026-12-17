#!/usr/bin/env node
// Agents get this folder first on PATH (scripts/fleet/run.mjs). It refuses the two git searches that have
// swapped this laptop before ("git log --all -S", unbounded pickaxe over 9.5 million objects) and passes everything
// else straight through to the real git. Owner 12-17: agents stay safe without development slowing down.
//   GIT_GUARD_ALLOW=1 git ...   lets the director run one on purpose.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);

function realGit() {
  for (const dir of (process.env.PATH || process.env.Path || '').split(delimiter)) {
    if (!dir || resolve(dir) === here) continue;
    for (const name of ['git.exe', 'git']) { const p = join(dir, name); if (existsSync(p)) return p; }
  }
  return 'C:\\Program Files\\Git\\cmd\\git.exe';
}

function sub() {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-C' || args[i] === '-c') { i++; continue; }
    if (!args[i].startsWith('-')) return args[i];
  }
  return '';
}

function verdict() {
  if (process.env.GIT_GUARD_ALLOW === '1') return '';
  if (!['log', 'rev-list', 'grep'].includes(sub())) return '';
  const rest = args.slice(args.indexOf(sub()) + 1);
  if (rest.includes('--all')) return '`--all` walks every branch and tag of a 41 GB history';
  const pickaxe = rest.some(a => /^-[SG]/.test(a) || a === '--pickaxe-regex' || a === '--pickaxe-all');
  const bounded = rest.some(a => /^-n\d*$/.test(a) || /^-\d+$/.test(a) || /^--max-count/.test(a) || /^--(since|after)/.test(a));
  if (sub() !== 'grep' && pickaxe && !bounded) return 'an unbounded `-S`/`-G` search reads every version of a file in all of history';
  return '';
}

const why = verdict();
if (why) {
  try {
    const dir = join(here, '..', '..', '..', '.devshots', 'fleet'); mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'git-guard.log'), `${new Date().toISOString()} ppid=${process.ppid} cwd=${process.cwd()} git ${args.join(' ')}\n`);
  } catch { /* logging is best effort */ }
  console.error(`git-guard: refused. ${why}. Use a bound instead, for example:\n  git log -n 200 -- <path>        git log -n 200 -S<text> -- <path>        git log --since=3.days -S<text>\n(a bounded search is fast; \`--all\` is never needed here).`);
  process.exit(3);
}
const r = spawnSync(realGit(), args, { stdio: 'inherit' });
process.exit(r.status ?? 1);
