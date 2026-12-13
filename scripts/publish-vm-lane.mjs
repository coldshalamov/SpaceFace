#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { formatVmLaneReport } from './lib/vmLaneReport.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = 'coldshalamov/SpaceFace';
const { values } = parseArgs({ options: {
  label: { type: 'string' }, decision: { type: 'string' }, artifact: { type: 'string' },
  publish: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
} });

if (values.help) {
  console.log('node scripts/publish-vm-lane.mjs --label=<run> [--decision="..." ] [--artifact=<https URL>] [--publish]');
  process.exit(0);
}
const label = values.label;
if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(label ?? '')) throw new Error('Use the original --label from the VM run');
const run = JSON.parse(await readFile(resolve(root, `.devshots/vm-lanes/${label}/run.json`), 'utf8'));
const { plan } = run;
if (plan?.schema !== 'spaceface.vm-lane.v1' || plan.label !== label || !/^[12]$/.test(plan.lane)
    || !/^cx-\d{3}-[a-z0-9-]+$/.test(plan.job) || !Array.isArray(plan.steps) || !run.steps || !run.host) {
  throw new Error('The checkpoint does not describe this VM lane run');
}
if (!plan.steps.some(step => step.game && run.steps[step.name])) throw new Error('No game capture has started for this run');
let artifact;
if (values.artifact) {
  artifact = new URL(values.artifact);
  if (artifact.protocol !== 'https:' || artifact.username || artifact.password) throw new Error('Use a shareable HTTPS artifact URL');
}
const complete = plan.steps.every(step => run.steps[step.name]?.status === 'complete');
const result = !complete ? 'partial evidence'
  : plan.backend === 'software' ? 'software smoke' : plan.againCycles ? 'restart soak' : 'comparison';
const title = `VM ${plan.lane} · ${plan.job} · ${result}`;
const branch = `vm/${plan.job}-${label}`;
// Reports are local evidence beside the run (.devshots is ignored); they never land in the tree. --publish
// force-adds only this file on a report-only branch so the lead can read it in a PR that is closed, not merged.
const reportFile = `.devshots/vm-results/${label}.md`;
const notes = [];
if (values.decision?.trim()) notes.push(values.decision.trim());
if (artifact) notes.push(`[Raw captures](${artifact.href})`);
const summary = (await formatVmLaneReport(run, root)
  + (notes.length ? `\n## Conclusion\n\n${notes.join('\n\n')}\n` : '')).replaceAll('\r\n', '\n');

if (!values.publish) {
  console.log(summary);
  process.exit(0);
}

function git(args) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  catch { throw new Error(`git ${args[0]} failed. Check the VM checkout and origin write access.`); }
}

const current = git(['branch', '--show-current']);
const changes = git(['status', '--porcelain', '--untracked-files=no']);
if (changes && !(current === branch && changes === `A  ${reportFile}`)) {
  throw new Error('Publish from a clean VM checkout');
}
if (!new RegExp(`(?:/|:)${repository}(?:\\.git)?/?$`, 'i').test(git(['remote', 'get-url', 'origin']))) {
  throw new Error(`Set origin to ${repository} before publishing`);
}
if (current !== branch) {
  if (current !== 'master' || git(['rev-list', '--max-count=1', 'origin/master..HEAD'])) {
    throw new Error('Start the report-only PR from master without local commits');
  }
  if (git(['branch', '--list', branch])) git(['switch', branch]);
  else git(['switch', '-c', branch]);
}
const destination = resolve(root, reportFile);
const readReport = async () => (await readFile(destination, 'utf8')).replaceAll('\r\n', '\n');
if (git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'refs/heads/master'])) {
  const files = git(['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']);
  if (files !== reportFile || await readReport() !== summary) {
    throw new Error('The existing VM report branch differs from this publication. Review it before pushing.');
  }
} else {
  await mkdir(dirname(destination), { recursive: true });
  try { await writeFile(destination, summary, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (await readReport() !== summary) throw new Error('The existing report differs from this publication');
  }
  git(['add', '-f', '--', reportFile]);
  git(['commit', '--only', '-m', title, '--', reportFile]);
}
git(['push', 'origin', `HEAD:refs/heads/${branch}`]);

const compare = `https://github.com/${repository}/compare/master...${encodeURIComponent(branch)}?expand=1`;
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) {
  console.log(`Pushed ${branch}. Open its PR at ${compare}`);
  process.exit(0);
}

const endpoint = `https://api.github.com/repos/${repository}/pulls`;
const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json', 'User-Agent': 'spaceface-vm-lane' };
const existingResponse = await fetch(`${endpoint}?state=open&base=master&head=${encodeURIComponent(`coldshalamov:${branch}`)}`,
  { headers, signal: AbortSignal.timeout(20_000) });
if (!existingResponse.ok) throw new Error(`PR lookup returned ${existingResponse.status}. Open ${compare}`);
const [existing] = await existingResponse.json();
if (existing) {
  console.log(existing.html_url);
  process.exit(0);
}
const sha = git(['rev-parse', 'HEAD']);
const body = `[VM report](https://github.com/${repository}/blob/${sha}/${reportFile})\n\n`
  + `Checkout \`${run.checkout}\`. Baseline \`${plan.baseline}\`. Candidate \`${plan.candidate}\`.\n\n`
  + 'Report only: read it here and close the PR. VM reports stay out of the tree.';
const created = await fetch(endpoint, { method: 'POST', headers, signal: AbortSignal.timeout(20_000),
  body: JSON.stringify({ title, body, base: 'master', head: branch }) });
if (!created.ok) throw new Error(`PR creation returned ${created.status}. Open ${compare}`);
console.log((await created.json()).html_url);
