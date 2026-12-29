// Test one immutable, committed master prefix at a time. Only --tick can advance master.
// The installed copy runs outside the worktree. A checkout edit cannot change a running gate.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const branch = 'foundation/integration';
const repo = 'coldshalamov/SpaceFace';
const core = ['architecture', 'boot', 'gameplay parity'];
const broad = ['check', 'all-tests', 'endurance'];
const run = (cmd, args) => execFileSync(cmd, args, {
  encoding: 'utf8', timeout: 180000, maxBuffer: 8 << 20, windowsHide: true,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const git = (...args) => run('git', args);
const gh = (...args) => run('gh', args[0] === 'api' ? args : [...args, '--repo', repo]);
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const assert = (ok, why) => { if (!ok) throw Error(why); };

const INTEGRATION_LOCK = 'runner.lock';

function processAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/**
 * Serialize write-mode runners, including manually started or older scheduled copies.
 * The task's MultipleInstances policy is not a process-wide contract: a second task,
 * shell, or already-running copy can still reach the remote push together with this one.
 * A marker is enough here; the owner closes the descriptor immediately and releases the
 * marker in finally. A dead owner's marker is renamed away before a new one is created,
 * so two cleaners cannot delete a replacement lock.
 */
export function acquireIntegrationLock(state, { pid = process.pid, token = `${pid}-${Date.now()}-${randomUUID()}`, isAlive = processAlive } = {}) {
  mkdirSync(state, { recursive: true });
  const path = join(state, INTEGRATION_LOCK);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      try { writeFileSync(fd, JSON.stringify({ pid, token, startedAt: new Date().toISOString() })); }
      finally { closeSync(fd); }
      return Object.freeze({ path, token });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    let owner;
    try { owner = json(path); } catch (error) {
      // An owner writes and closes the marker synchronously. A transient unreadable or
      // malformed marker is safer to treat as busy than to steal from a live process.
      if (error.code === 'ENOENT') continue;
      return null;
    }
    if (processAliveOwner(owner, isAlive)) return null;
    const retired = `${path}.${pid}.${Date.now()}.${attempt}.stale`;
    try {
      renameSync(path, retired);
      rmSync(retired, { force: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
  }
  return null;
}

function processAliveOwner(owner, isAlive) {
  return owner && Number.isSafeInteger(owner.pid) && owner.pid > 0 && isAlive(owner.pid);
}

export function releaseIntegrationLock(lock) {
  if (!lock?.path || !lock.token) return;
  try {
    const owner = json(lock.path);
    if (owner?.token === lock.token) rmSync(lock.path, { force: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function selectRuns(list, ref, sha) {
  return [...core, ...broad].map(name => {
    const matches = list.filter(r => r.event === 'push' && r.headSha === sha && r.headBranch === ref && r.workflowName === name);
    const latest = matches.sort((a, b) => b.databaseId - a.databaseId)[0];
    return latest || { workflowName: name, status: 'missing' };
  });
}

// Artifact names use the zero-based index in the run's own matrix. Only the
// two reviewed layouts are valid. Never infer a smaller matrix from missing files.
function enduranceGroups(source) {
  const lanes = Array.from(source.matchAll(/^\s*- \{ group: (\w+), shard: (\d+\/\d+) \}\s*$/gm),
    ([, group, shard]) => group + ':' + shard);
  const campaign = lanes.length - 3;
  const expected = Array.from({ length: campaign }, (_, i) => 'campaign:' + (i + 1) + '/' + campaign);
  expected.push('visual:1/2', 'visual:2/2', 'residency:1/1');
  assert((campaign === 5 || campaign === 6) && lanes.every((lane, i) => lane === expected[i]),
    'Unrecognized endurance matrix');
  return { campaign, visual: 2 };
}

// Keep exact case identities and reasons. Duplicate failures count. A missing shard is never a pass.
export function failures(dir, workflow, enduranceSource = '') {
  const result = [];
  if (workflow === 'all-tests') {
    for (let i = 1; i <= 14; i++) {
      const file = join(dir, 'failures-' + i, 'failures-' + i + '.jsonl');
      const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
      const end = lines.pop();
      assert(end?.finished === true && end.failed === lines.length, 'Incomplete test shard ' + i);
      for (const row of lines) {
        assert(row.file && row.name && row.message && !row.message.includes('(unreadable)'), 'Unidentified failure in ' + file);
        result.push([row.file, row.name, row.message, row.stderr || '']);
      }
    }
  } else {
    const groups = workflow === 'check' ? { static: 3, sim: 4, browser: 8, feel: 1 } : enduranceGroups(enduranceSource);
    let index = 0;
    let soaks = 0;
    for (const [group, count] of Object.entries(groups)) {
      for (let i = 1; i <= count; i++) {
        const folder = workflow === 'check' ? 'check-report-' + group + (count > 1 ? '-' + i : '') : 'endurance-' + group + '-' + index++;
        const root = join(dir, folder);
        const reports = readdirSync(root).map(id => join(root, id, 'report.json')).filter(existsSync);
        assert(reports.length === 1, 'Missing or ambiguous report for ' + folder);
        const r = json(reports[0]);
        assert(r.group === group && (count === 1 || (r.shard.index === i && r.shard.total === count))
          && r.results.length > 0 && r.results.length === r.commandCount
          && r.results.filter(x => !x.ok).length === r.failingCount, 'Incomplete ' + folder);
        if (group === 'campaign') soaks += r.results.filter(x => x.id === 'check-save-growth-dock-trade').length;
        for (const item of r.results) if (!item.ok) {
          result.push([group, item.id, item.reason, item.classification?.category || '']);
        }
      }
    }
    if (groups.campaign === 6) assert(soaks === 1, 'Missing or duplicate dock/trade campaign');
  }
  return result;
}

export function newFailures(before, after) {
  const counts = new Map();
  for (const row of before) {
    const k = JSON.stringify(row);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return after.filter(row => {
    const key = JSON.stringify(row);
    if (!counts.get(key)) return true;
    counts.set(key, counts.get(key) - 1);
    return false;
  });
}

export function routeCases(log, step) {
  const lines = log.split(/\r?\n/).filter(line => {
    const at = Date.parse(line.split(' ', 1)[0]);
    return at >= Date.parse(step.startedAt) && at < Date.parse(step.completedAt) + 1000;
  });
  // GitHub truncates step times to seconds. The prior job step may finish in
  // the same second this one opens. Bound by the actual runner commands too.
  const command = line => /^\S+ ##\[group\]Run /.test(line);
  const first = lines.findIndex(command);
  const tap = lines.slice(first + 1);
  const end = tap.findIndex(command);
  if (end >= 0) tap.length = end;
  const cases = tap.map(line => line.match(/^\S+ not ok \d+ - (.+)$/)?.[1]).filter(Boolean);
  const totals = tap.filter(line => /^\S+ # fail /.test(line));
  assert(cases.length && totals.length === 1 && totals[0].endsWith(' # fail ' + cases.length)
    && tap.some(line => line.endsWith(' # cancelled 0')), 'Incomplete route results for ' + step.name);
  return cases;
}

export function assessJobs(workflow, jobs, getLog) {
  const extra = [];
  for (const j of jobs) {
    let log;
    if (j.conclusion === 'skipped' && j.name === 'focused' && workflow === 'all-tests') continue;
    if (j.conclusion === 'success') continue;
    const failed = j.steps.filter(s => s.conclusion === 'failure');
    assert(j.conclusion === 'failure' && failed.length, 'Incomplete job ' + j.name);
    for (const s of failed) {
      if (workflow === 'all-tests' && /^(Run shard \d+ of 14|Name every unfinished shard and failing file)$/.test(s.name)) continue;
      if (workflow === 'check' && /^(Run .* check group|Require every check group)/.test(s.name)) continue;
      if (workflow === 'endurance' && s.name.startsWith('Run node scripts/check-ci-report.mjs ')) continue;
      // These TAP suites run outside the check reports, in separate steps of the same job.
      assert(workflow === 'check' && ['Validate planar physics and attachment residency',
        'Validate native restore transactions', 'Validate Orchard worker Continue',
        'Validate Ceres physical workfleet and Continue'].includes(s.name), 'Unexpected failing step ' + s.name);
      log ??= getLog(j.databaseId);
      for (const name of routeCases(log, s)) extra.push([workflow, j.name, s.name, name]);
    }
  }
  return extra;
}

function runs(ref, sha) {
  return selectRuns(JSON.parse(gh('run', 'list', '--branch', ref, '--event', 'push', '--commit', sha,
    '--limit', '50', '--json', 'workflowName,headBranch,headSha,event,status,conclusion,databaseId,attempt')), ref, sha);
}

// A completed run can briefly have no jobs or logs. Retry the individual
// read once, never the evidence checks or a write to GitHub.
function readResult(read, missing) {
  let value;
  try {
    value = read();
  } catch (error) {
    const why = [error.code, error.stderr || error.message].join(' ');
    if (error.status === 4 || /HTTP (401|403|429)|rate[-_ ]?limit|too many requests|authenticat|auth login|bad credentials/i.test(why)) throw error;
    const network = /ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|timeout|timed out|deadline exceeded/i.test(why)
      || /connection (reset|refused)|error connecting|could not resolve host|unexpected EOF/i.test(why);
    const unavailable = /HTTP 5\d\d|logs? not (available|found)|no artifacts found/i.test(why)
      || (error.status === 1 && error.stderr === '' && !error.stdout);
    if (!network && !unavailable) throw error;
  }
  if (value == null) value = read();
  assert(value != null, missing);
  return value;
}

export function evidence(folder, row, request = gh) {
  const id = String(row.databaseId);
  const name = row.workflowName;
  const cache = join(folder, id + '-' + row.attempt + '.json');
  if (existsSync(cache)) return json(cache);
  const jobs = readResult(() => {
    const rows = JSON.parse(request('run', 'view', id, '--json', 'jobs') || '{}')?.jobs;
    return Array.isArray(rows) && rows.length ? rows : null;
  }, 'No jobs for ' + id);
  const extra = assessJobs(name, jobs, jobId => readResult(() => {
    const path = 'repos/' + repo + '/actions/jobs/' + jobId + '/logs';
    return request('api', path, '--allow-escape-sequences') || null;
  }, 'No log for job ' + jobId));
  const temp = mkdtempSync(join(tmpdir(), 'sf-artifacts-'));
  let cases;
  try {
    const pattern = { check: 'check-report-*', 'all-tests': 'failures-*', endurance: 'endurance-*' }[name];
    const dir = readResult(() => {
      // A failed download can leave a subset of the shards behind.
      const target = mkdtempSync(join(temp, 'attempt-'));
      request('run', 'download', id, '--pattern', pattern, '--dir', target);
      return readdirSync(target).length ? target : null;
    }, 'No artifacts for ' + id);
    const source = name === 'endurance' ? git('show', row.headSha + ':.github/workflows/endurance.yml') : '';
    cases = failures(dir, name, source);
    assert((cases.length > 0 || extra.length > 0) === (row.conclusion === 'failure'), 'Unexplained result ' + id);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  const data = { cases, extra };
  writeFileSync(cache, JSON.stringify(data));
  return data;
}

export function compare(reference, candidate) {
  const added = newFailures(reference.cases, candidate.cases);
  const extra = newFailures(reference.extra, candidate.extra);
  return [...extra, ...added];
}

// Keep the last actionable failures visible while the next candidate is in
// flight. A busy checkout may otherwise erase them before an owner sees them.
export function statusText(value, previous = '') {
  const prior = previous.indexOf('\nPrevious batch: ');
  if (prior >= 0 && value.startsWith('wait |') && !value.includes('\nPrevious batch: ')) {
    return value + previous.slice(prior).trimEnd();
  }
  return value;
}

export function inspect(folder, reference, candidate, read = evidence) {
  const blocked = [];
  for (const row of candidate) {
    const name = row.workflowName;
    const id = row.databaseId;
    if (row.status !== 'completed' || !['failure', 'success'].includes(row.conclusion)) {
      blocked.push(name + ' ' + (row.conclusion || row.status));
    } else if (core.includes(name)) {
      if (row.conclusion !== 'success') blocked.push(name + ' failed ' + id);
    } else try {
      const before = reference.find(r => r.workflowName === name);
      const now = read(folder, row);
      if (!now.cases.length && !now.extra.length) continue;
      assert(before.status === 'completed' && ['failure', 'success'].includes(before.conclusion),
        'Missing previous ' + name + ' result');
      const prior = read(folder, before);
      const delta = compare(prior, now);
      console.log(name, id, prior.cases.length, '->', now.cases.length, 'failures, new or different:', delta.length);
      if (delta.length) {
        const locations = new Set(delta.map(x => x[0] === 'check' ? x.slice(2).join(' — ') :
          x[0]?.startsWith('test/') ? x[0] : x.slice(0, 2).join(' ')));
        blocked.push(name + ' ' + id + ': ' + delta.length + ' differences\n' +
          [...locations].join('\n'));
      }
    } catch (error) {
      blocked.push('Could not verify ' + name + ' ' + id + ': ' + error.message.split('\n')[0].slice(0, 220));
    }
  }
  return blocked;
}

const masterRef = 'refs/heads/master';
const stageRef = 'refs/heads/' + branch;
function remote() {
  const refs = new Map(git('ls-remote', '--heads', 'origin', masterRef, stageRef)
    .split('\n').map(line => line.split(/\s+/).reverse()));
  const master = refs.get(masterRef);
  assert(master && /^[a-f0-9]{40}$/.test(master), 'No published master');
  return { master, staged: refs.get(stageRef) };
}

export function nextAction({ local, master, staged, status }) {
  if (master === local) return 'current';
  if (!staged || staged === master) return 'stage';
  if (status === 'pending') return 'wait';
  if (status === 'clean') return 'promote';
  return staged === local ? 'hold' : 'stage';
}

export function verifyCensus(read) {
  const expected = read('src/data/modelTruth.js').toString().match(/const CENSUS_SHA256 = '([a-f0-9]{64})'/)?.[1];
  const digest = createHash('sha256').update(read('src/data/modelTruthCensus.json')).digest('hex');
  assert(expected === digest, 'Commit the model census and its matching modelTruth.js digest together');
}

export function verifyReviewedMerges(merges, reviewed = '') {
  const approved = new Set(reviewed.split(/\r?\n/).filter(id => /^[a-f0-9]{40}$/.test(id)));
  for (const id of merges.split('\n').filter(Boolean)) {
    assert(approved.has(id), 'Review merge ' + id + ' before staging');
  }
}

export function workflowRevisions(range, merges, invoke = git) {
  // A merge can discard a side branch's workflow edits. Still review those
  // commits, but don't count joins that kept the first parent's workflows.
  const joins = new Set(merges.split('\n'));
  return invoke('rev-list', '--full-history', range, '--', '.github/workflows').split('\n')
    .filter(id => id && (!joins.has(id) || invoke('diff', '--name-only', id + '^1', id, '--', '.github/workflows')))
    .join('\n');
}

function permittedRange(from, to, folder) {
  git('merge-base', '--is-ancestor', from, to);
  const range = from + '..' + to;
  verifyCensus(file => execFileSync('git', ['--no-replace-objects', 'show', to + ':' + file], { maxBuffer: 16 << 20, windowsHide: true }));
  const reviewed = join(folder, 'reviewed-merges.txt');
  const merges = git('rev-list', '--merges', range);
  verifyReviewedMerges(merges, existsSync(reviewed) ? readFileSync(reviewed, 'utf8') : '');
  // Workflow and merge approvals always cover the complete range, even on a cache hit.
  const revisions = workflowRevisions(range, merges);
  if (revisions) {
    const approved = join(folder, 'reviewed-workflows.txt');
    assert(existsSync(approved) && revisions === readFileSync(approved, 'utf8').trim().replaceAll('\r', ''),
      'Review workflow changes before staging');
  }
  screenHistory(range, folder);
}

const privatePath = /(^|\/)(?:\.env(?:\.|$)|\.gitmodules$|\.devshots\/|id_rsa$|credentials\.json$)|\.(?:pfx|pem|key)$/i;
const credentials = 'BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY|gh[pousr]_[a-zA-Z0-9_]{25}|github_pat_[a-zA-Z0-9_]{20}|AKIA[A-Z0-9]{16}|(^|[^a-zA-Z0-9_-])sk-[a-zA-Z0-9_-]{30}';

// Each commit fixes its own tree and first parent. Only cache successful
// content checks, never the permission to publish a range. Batches also
// bound command length on Windows and preserve progress after a timeout.
export function screenHistory(range, folder, invoke = git) {
  const options = ['--no-walk=unsorted', '--diff-merges=first-parent', '--no-renames'];
  const policy = createHash('sha256').update(JSON.stringify([String(privatePath), credentials, options, screenHistory.toString()])).digest('hex');
  const file = join(folder, 'screened-' + policy + '.txt');
  const clean = new Set(existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : []);
  const log = (...args) => invoke('--no-replace-objects', ...args);
  const ids = log('rev-list', '--reverse', '--topo-order', range).split('\n').filter(Boolean);
  assert(ids.every(id => /^[a-f0-9]{40,64}$/.test(id)), 'Invalid commit list');
  const pending = ids.filter(id => !clean.has(id));
  for (let i = 0; i < pending.length; i += 64) {
    const batch = pending.slice(i, i + 64);
    const names = log('log', ...options, '--format=', '--name-only', '-z', ...batch, '--');
    assert(!names.split('\0').some(name => privatePath.test(name)), 'Review private paths manually');
    assert(!log('log', ...options, '--format=%H', '-G', credentials, ...batch, '--'),
      'Review possible credentials manually');
    appendFileSync(file, batch.join('\n') + '\n');
  }
  return pending.length;
}

function main(args) {
  const replace = args[0] === '--stage' && args.length === 2 && /^[a-f0-9]{40}$/.test(args[1]);
  const review = args[0] === '--review' && args.length === 2 && /^[a-f0-9]{40}$/.test(args[1]);
  assert(replace || review || (args.length === 1 && ['--tick', '--status', '--check'].includes(args[0])),
    'Use --status, --check, --tick, --review <full commit> or --stage <full commit>');
  const state = resolve(git('rev-parse', '--git-common-dir'), 'integration');
  const summary = join(state, 'status.txt');
  const head = git('rev-parse', masterRef);
  const local = replace ? args[1] : head;
  if (replace) git('merge-base', '--is-ancestor', local, head);
  if (args[0] === '--status') {
    console.log('Local master', local);
    console.log(existsSync(summary) ? readFileSync(summary, 'utf8').trim() : 'No completed integration check yet.');
    return;
  }
  const write = replace || args[0] === '--tick';
  mkdirSync(state, { recursive: true });
  const publish = value => {
    console.log(value);
    if (write) {
      const prior = existsSync(summary) ? readFileSync(summary, 'utf8') : '';
      writeFileSync(summary, new Date().toISOString() + ' ' + statusText(value, prior) + '\n');
    }
  };
  let lock = null;
  try {
    if (write) {
      lock = acquireIntegrationLock(state);
      if (!lock) {
        // Another runner owns the remote snapshot and status file. This is an expected
        // skip, not a failed integration result; leave the last actionable status intact.
        console.log('Busy: another integration runner is active');
        return;
      }
    }
    assert(git('remote', 'get-url', '--push', '--all', 'origin') === 'https://github.com/' + repo + '.git', 'Unexpected push destination');
    const { master, staged } = remote();
    if (review) {
      const issues = inspect(state, runs('master', master), runs(branch, args[1]));
      if (issues.length) process.exitCode = 1;
      return publish(issues.join('\n') || 'Passed ' + args[1]);
    }
    if (local === master) return publish('Current ' + master);
    git('merge-base', '--is-ancestor', master, local);
    if (staged) git('merge-base', '--is-ancestor', staged, local);
    let status = 'pending', issues = [];
    if (replace && staged === local) return publish('Already testing ' + staged);
    if (!replace && staged && staged !== master && !isAncestor(staged, master)) {
      git('merge-base', '--is-ancestor', master, staged);
      const checks = runs(branch, staged);
      if (checks.every(c => c.status === 'completed')) {
        // A failed standalone job or missing artifact must block promotion, but a
        // later commit can repair it. Keep the path to staging that fix open.
        try { issues = inspect(state, runs('master', master), checks); }
        catch (error) { issues = ['Could not verify ' + staged + ': ' + error.message.split('\n')[0].slice(0, 220)]; }
        status = issues.length ? 'blocked' : 'clean';
      } else issues = checks.filter(c => c.status !== 'completed' || c.conclusion !== 'success')
        .map(c => c.workflowName + ' ' + (c.conclusion || c.status) + ' ' + (c.databaseId || ''));
    }
    const action = replace ? 'stage' : nextAction({ local, master, staged: staged && isAncestor(staged, master) ? master : staged, status });
    const line = action + ' | master ' + master + ' | candidate ' + (staged || '-') + ' | local ' + local;
    if (action === 'wait' || action === 'hold') return publish([line, ...issues].join('\n'));
    const promote = action === 'promote';
    const sha = promote ? staged : local;
    permittedRange(master, sha, state);
    const ref = promote ? masterRef : stageRef;
    if (write) {
      const latest = remote();
      assert(master === latest.master && staged === latest.staged, 'Remote advanced during checks. Retry next tick.');
      git('push', 'origin', sha + ':' + ref);
      publish((promote ? 'Published ' : 'Testing ') + sha + ' on ' + ref + (issues.length ? '\nPrevious batch: ' + issues.join('\n') : ''));
    } else publish(['Would ' + line, ...issues].join('\n'));
  } catch (error) {
    publish('Held: ' + error.message.split('\n')[0].slice(0, 240));
    process.exitCode = 1;
  } finally {
    releaseIntegrationLock(lock);
  }
}

function isAncestor(from, to) {
  return git('merge-base', from, to) === from;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
