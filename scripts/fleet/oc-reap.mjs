#!/usr/bin/env node
// oc-reap: stop fleet OpenCode sessions that nobody is driving any more.
// DeepSeek/savant fleet runs talk to the shared OpenCode background service. Killing the `opencode run`
// client (a timeout, or safe-queue shedding a job for memory) does NOT stop the session inside the service:
// on 12-07 a SIM-SWITCHES-1 run shed at 08:51 kept editing the tree and running 47-A sims (with two
// subagents) until 09:10. This interrupts such sessions and their child (subagent) sessions.
//   node scripts/fleet/oc-reap.mjs --orphans          interrupt every running ses_fleet_* session whose
//                                                     `opencode run -s <id>` client process is gone
//   node scripts/fleet/oc-reap.mjs --session=<id>     interrupt that session and its children now
//   node scripts/fleet/oc-reap.mjs --packet=<PACKET>  interrupt that packet's ses_fleet_* runs whose client is gone (a shed)
//   node scripts/fleet/oc-reap.mjs --overdue=<min>    interrupt every running ses_fleet_* session started more than <min> minutes
//                                                     ago (start time is in the id, UTC), driven or not: no session outlives its budget
//   add --dry-run to list what would be interrupted without interrupting anything
// Only ses_fleet_* roots are ever touched; the owner's own OpenCode sessions are left alone.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

// ses_fleet_W2_DEAD_DELETES_1_2026_12_08T06_04_38 -> start time in ms (UTC), or null when the id has no stamp.
export function sessionStartMs(id) {
  const m = /^ses_fleet_.*_(\d{4})_(\d{2})_(\d{2})T(\d{2})_(\d{2})_(\d{2})$/.exec(String(id));
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  return Number.isFinite(ms) ? ms : null;
}
// True only for a well-formed fleet id whose start is older than `minutes`. Malformed ids are never overdue.
export function isOverdue(id, minutes, nowMs = Date.now()) {
  const start = sessionStartMs(id);
  if (start === null || !(minutes > 0)) return false;
  return nowMs - start > minutes * 60_000;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();

function main() {
const exe = join(process.env.USERPROFILE || homedir(), 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
if (!existsSync(exe)) { console.log('oc-reap: no OpenCode 2.x CLI; nothing to do'); process.exit(0); }
const api = (method, path) => {
  try {
    const out = execFileSync(exe, ['api', method, path], { encoding: 'utf8', timeout: 20_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out);
  } catch { return null; }
};

const only = (process.argv.find((a) => a.startsWith('--session=')) || '').slice('--session='.length);
const packet = (process.argv.find((a) => a.startsWith('--packet=')) || '').slice('--packet='.length).replace(/[^A-Za-z0-9_]/g, '_');
// A client that crashed (12-07 09:55: four DeepSeek clients dropped at once while their sessions kept working)
// is NOT a shed job: its session must finish. So the blanket orphan sweep needs an explicit --orphans, and the
// memory guard names the one packet it shed (--packet=<PACKET>).
const overdue = Number((process.argv.find((a) => a.startsWith('--overdue=')) || '').slice('--overdue='.length)) || 0;
const dry = process.argv.includes('--dry-run');
if (!only && !packet && !overdue && !process.argv.includes('--orphans')) {
  console.log('oc-reap: nothing named (--session=<id>, --packet=<PACKET>, --overdue=<min> or --orphans); not reaping');
  process.exit(0);
}
const active = Object.keys(api('GET', '/api/session/active')?.data || {});
if (!active.length) { console.log('oc-reap: no running sessions'); process.exit(0); }

// Root of each running session (subagents are child sessions of the fleet run's session).
const parentOf = new Map();
function rootOf(id) {
  let cur = id;
  for (let i = 0; i < 8; i += 1) {
    if (!parentOf.has(cur)) parentOf.set(cur, api('GET', `/api/session/${cur}`)?.data?.parentID || null);
    const p = parentOf.get(cur);
    if (!p) return cur;
    cur = p;
  }
  return cur;
}

let driven = new Set();
if (!only && !overdue && process.platform === 'win32') {
  try {
    const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'ses_fleet_' } | ForEach-Object { $_.CommandLine }";
    const lines = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    for (const m of lines.matchAll(/ses_fleet_[A-Za-z0-9_]+/g)) driven.add(m[0]);
  } catch { driven = null; }
}
if (driven === null) { console.log('oc-reap: could not list processes; not reaping blind'); process.exit(0); }

let n = 0;
for (const id of active) {
  const root = rootOf(id);
  const target = only ? root === only
    : overdue ? isOverdue(root, overdue)
    : packet ? (root.startsWith(`ses_fleet_${packet}_`) && !driven.has(root))
    : (root.startsWith('ses_fleet_') && !driven.has(root));
  if (!target) continue;
  const r = dry ? null : api('POST', `/api/session/${id}/interrupt`);
  console.log(`oc-reap: ${dry ? 'would interrupt' : 'interrupt'} ${id}${id === root ? '' : ` (child of ${root})`}${dry ? '' : `: ${r?.interrupted ? 'ok' : 'no answer'}`}`);
  n += 1;
}
console.log(`oc-reap: ${n} session(s) ${dry ? 'would be interrupted' : 'interrupted'} of ${active.length} running`);
}
