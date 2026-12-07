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
// Only ses_fleet_* roots are ever touched; the owner's own OpenCode sessions are left alone.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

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
if (!only && !packet && !process.argv.includes('--orphans')) {
  console.log('oc-reap: nothing named (--session=<id>, --packet=<PACKET> or --orphans); not reaping');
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
if (!only && process.platform === 'win32') {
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
    : packet ? (root.startsWith(`ses_fleet_${packet}_`) && !driven.has(root))
    : (root.startsWith('ses_fleet_') && !driven.has(root));
  if (!target) continue;
  const r = api('POST', `/api/session/${id}/interrupt`);
  console.log(`oc-reap: interrupt ${id}${id === root ? '' : ` (child of ${root})`}: ${r?.interrupted ? 'ok' : 'no answer'}`);
  n += 1;
}
console.log(`oc-reap: ${n} session(s) interrupted of ${active.length} running`);
