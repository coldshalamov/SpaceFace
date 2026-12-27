// One status snapshot per checkpoint. Never infer the result from the branch tip.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const core = ['gameplay parity', 'boot', 'architecture'];
const expected = [...core, 'check', 'all-tests', 'endurance'];
const failures = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);

export function snapshot(runs, branch, sha, focus = false) {
  const matching = runs.filter(row => row.headSha === sha && row.headBranch === branch);
  const names = new Set([...expected, ...matching.map(row => row.workflowName)]);
  let failed = false, incomplete = false;
  const lines = [];
  for (const name of names) {
    const run = matching.filter(row => row.workflowName === name)
      .sort((a, b) => b.databaseId - a.databaseId)[0];
    const state = !run ? 'missing' : run.status === 'completed' ? (run.conclusion || 'unknown') : run.status;
    const background = focus && !core.includes(name);
    lines.push([background ? 'context' : '', name, state, run?.databaseId].filter(Boolean).join('  '));
    if (background) continue;
    if (failures.has(state)) failed = true;
    if (state !== 'success') incomplete = true;
  }
  return { lines, code: failed ? 1 : incomplete ? 2 : 0 };
}

function main() {
  const { values: { ref, branch, focus } } = parseArgs({ options: {
    focus: { type: 'boolean' }, ref: { type: 'string', default: 'HEAD' }, branch: { type: 'string' },
  } });
  const run = (cmd, args) => execFileSync(cmd, args, {
    encoding: 'utf8', windowsHide: true, timeout: 25_000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const sha = run('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']);
  const target = branch ?? run('git', ['branch', '--show-current']);
  if (!target) throw Error('Specify --branch=<pushed branch> for a detached checkout.');
  const runs = JSON.parse(run('gh', ['run', 'list', '--event', 'push', '--commit', sha,
    '--branch', target, '--limit', '30', '--json', 'databaseId,headSha,headBranch,workflowName,status,conclusion']));
  const { lines, code } = snapshot(runs, target, sha, focus);
  console.log([target + ' ' + sha, ...lines, (focus ? 'CORE ONLY (compare other failures separately) ' : '') + ['PASS', 'FAILED', 'INCOMPLETE'][code]].join('\n'));
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(); }
  catch (e) {
    console.error('INCOMPLETE', String(e.stderr || e.message).trim().slice(0, 300));
    process.exitCode = 2;
  }
}
