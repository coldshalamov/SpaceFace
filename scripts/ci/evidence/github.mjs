import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { doors } from './catalog.mjs';

const repo = 'coldshalamov/SpaceFace';
export const branches = ['foundation/integration', 'master'];
const sha = /^[0-9a-f]{40}$/;
const id = value => Number.isSafeInteger(value) && value > 0;
const minute = 60_000;
const maxAge = 5 * minute;

function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      windowsHide: true, timeout: 90_000, maxBuffer: 16 << 20 });
  } catch (error) {
    if (error.code === 'ENOENT') throw Error('GitHub CLI is missing. Use --offline for a previously cached sample.');
    // Never replay job log text or control sequences in a terminal.
    const reason = error.stderr?.match(/HTTP \d{3}/)?.[0] || error.code || 'check gh auth status';
    throw Error('GitHub ' + args[0] + ' failed (' + reason + ').');
  }
}

export const github = {
  api: path => JSON.parse(gh(['api', 'repos/' + repo + '/actions/' + path])),
  log: job => gh(['api', 'repos/' + repo + '/actions/jobs/' + job + '/logs', '--allow-escape-sequences']),
  download: (run, name, dir) => gh(['run', 'download', String(run), '--repo', repo, '--name', name, '--dir', dir]),
};

function allowedBranch(slot, branch, selected) {
  if (selected) return branches.includes(selected) && selected === branch;
  return branches.includes(branch) || (slot.workflow === 'motion-sheets' && branch?.startsWith('motion-sheets/'));
}

export function accepts(slot, run, branch) {
  return id(run?.id) && sha.test(run.head_sha) && run.head_repository?.full_name === repo
    && run.path === '.github/workflows/' + slot.workflow + '.yml'
    && ['push', 'workflow_dispatch'].includes(run.event) && allowedBranch(slot, run.head_branch, branch);
}

export function bootLog(log) {
  const results = [];
  for (const mode of doors) {
    const line = log.split(/\r?\n/).find(s => s.includes('ok   ' + mode + ': title to flight in '));
    const m = line?.match(/in (\d+) s, no page errors, (\d+) shader programs, (\d+) textures, (\d+) requests/);
    if (m) results.push({ mode, status: 'pass', seconds: +m[1], programs: +m[2], textures: +m[3], requests: +m[4] });
  }
  const input = log.match(/Swarm input \(software graphics\): (\{[^\r\n]+\})/);
  const swarm = results.find(d => d.mode === 'swarm');
  if (swarm && input) {
    try { swarm.input = JSON.parse(input[1]); } catch { /* A truncated log proves no latency. */ }
  }
  return results;
}

export function checkoutSha(log) {
  const matches = [...log.matchAll(/^\S+Z \[command\][^\r\n]*\/git log -1 --format=%H\r?\n\S+Z ([0-9a-f]{40})\r?$/gm)];
  return matches.length === 1 ? matches[0][1] : null;
}

function jobLog(client, run, name) {
  const jobs = client.api('runs/' + run.id + '/jobs?per_page=100').jobs;
  const job = jobs.find(j => j.name === name && id(j.id) && j.run_attempt === run.run_attempt);
  return job ? client.log(job.id) : '';
}

function available(art, name) {
  return id(art?.id) && art.name === name && art.expired === false && art.size_in_bytes > 0;
}

function findSample(slot, options, client) {
  const { branch, run: requested } = options;
  const name = slot.artifact;
  // Successful older boot runs had no artifact. Read the newest completed push first,
  // otherwise a much older failure picture could masquerade as the current game.
  if (requested || slot.kind === 'boot') {
    let run;
    let pending;
    if (requested) {
      run = client.api('runs/' + requested);
      if (run?.id !== requested || !accepts(slot, run, branch)) throw Error('Run belongs to another source or workflow.');
    } else {
      const runs = client.api('workflows/boot.yml/runs?event=push&per_page=20' + (branch ? '&branch=' + encodeURIComponent(branch) : ''))
        .workflow_runs.filter(r => r.event === 'push' && accepts(slot, r, branch));
      run = runs.find(r => r.status === 'completed' && r.conclusion !== 'cancelled');
      if (runs.length && run?.id !== runs[0].id) pending = runs[0].id;
    }
    if (!run) throw Error('No trusted boot push is complete yet.');
    const artifacts = client.api('runs/' + run.id + '/artifacts?per_page=100').artifacts;
    const art = artifacts.find(a => available(a, name));
    if (!art && slot.kind !== 'boot') throw Error('No unexpired ' + name + ' in run ' + run.id + '.');
    return { run, art, pending };
  }
  // Asking by name is cheap even when a single build has dozens of other archives.
  const list = client.api('artifacts?name=' + encodeURIComponent(name) + '&per_page=24').artifacts;
  for (const art of list) {
    const wr = art.workflow_run;
    if (!available(art, name) || !id(wr?.id) || wr.repository_id !== wr.head_repository_id
      || !allowedBranch(slot, wr.head_branch, branch)) continue;
    const run = client.api('runs/' + wr.id);
    if (accepts(slot, run, branch) && run.id === wr.id && run.head_sha === wr.head_sha && run.head_branch === wr.head_branch) {
      return { run, art };
    }
  }
  throw Error('No current ' + name + ' artifact for ' + slot.workflow + '.yml. Check publication or retention in docs/GAME_EVIDENCE.md.');
}

const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Windows indexing can retain a handle to the extracted directory briefly.
// Retry only the atomic handoff. Never expose half a download or re-fetch it.
export function publishSample(from, to, rename = renameSync) {
  for (let attempt = 0; ; attempt++) {
    try { rename(from, to); return; }
    catch (error) {
      if (attempt >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      pause(20 * 2 ** attempt);
    }
  }
}

// All topics from an archive share the same immutable id. A second reader
// joins the first download. An abandoned claim expires with the gh timeout.
function claimDownload(dir) {
  const claim = dir + '.fetching';
  const until = Date.now() + 92_000;
  for (;;) {
    if (existsSync(dir)) return null;
    try { writeFileSync(claim, String(process.pid), { flag: 'wx' }); return claim; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const lease = statSync(claim, { throwIfNoEntry: false });
    if (!lease) continue;
    if (Date.now() >= until || Date.now() - lease.mtimeMs >= 92_000) return false;
    pause(100);
  }
}

function download(client, run, art, cache) {
  if (art.size_in_bytes > 120 * 1024 * 1024) throw Error('Archive exceeds the 120 MiB orientation budget.');
  const dir = join(cache, String(art.id));
  const claim = claimDownload(dir);
  let staging;
  try {
    if (existsSync(dir)) return dir;
    staging = mkdtempSync(join(cache, '.fetch-'));
    client.download(run.id, art.name, staging);
    try { publishSample(staging, dir); }
    catch (error) { if (!existsSync(dir)) throw error; }
  } finally {
    if (claim) rmSync(claim, { force: true });
    if (staging) rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
  }
  return dir;
}

function readLocal(path, cache) {
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (data.artifactId != null) {
    if (!id(data.artifactId)) return null;
    data.dir = join(cache, String(data.artifactId));
    if (!existsSync(data.dir)) return null;
  }
  return data;
}

// Orientation only. A fresh but incomplete capture still owns the result.
// Look for earlier downloads without another round trip to GitHub.
export function olderPictures(cache, artifact, branch, before) {
  if (!existsSync(cache)) return [];
  const rows = new Map();
  for (const file of readdirSync(cache)) {
    if (!file.startsWith(artifact + '-') || !/^(?:any|master|foundation-integration)-(?:latest|[0-9]+)\.json$/.test(file.slice(artifact.length + 1))) continue;
    let sample;
    try { sample = readLocal(join(cache, file), cache); } catch { continue; }
    if (sample?.artifact === artifact && sample.branch === branch && sample.dir
        && id(sample.run) && sample.run < before) rows.set(sample.artifactId, sample);
  }
  return [...rows.values()].sort((a, b) => b.run - a.run || b.runAttempt - a.runAttempt);
}

export function resolveSample(slot, options, { cache, client = github, now = Date.now() }) {
  const { branch, run: requested, offline, refresh, attempt = 1 } = options;
  if ((branch && !branches.includes(branch)) || (requested != null && !id(requested))) throw Error('Invalid branch or run.');
  if (slot.kind === 'boot') slot = { ...slot, artifact: 'title-to-flight-' + attempt };
  if (!/^[a-z0-9-]+$/.test(slot.artifact)) throw Error('Invalid artifact name');
  const key = [slot.artifact, branch?.replace('/', '-') || 'any', requested || 'latest'].join('-');
  const path = join(cache, key + '.json');
  let local = readLocal(path, cache);
  // A colleague may have pinned the same run or fetched it as latest.
  // Only search aliases when offline, never let them obscure a newer push.
  if (offline && existsSync(cache) && (!local || !requested)) {
    const prefix = slot.artifact + '-';
    for (const file of readdirSync(cache)) {
      if (!file.startsWith(prefix) || !/^(any|master|foundation-integration)-(latest|[0-9]+)\.json$/.test(file.slice(prefix.length))) continue;
      const other = readLocal(join(cache, file), cache);
      if (!other || other.artifact !== slot.artifact || (requested && other.run !== requested)
          || !allowedBranch(slot, other.branch, branch)) continue;
      // A pinned Continue-only dispatch must not replace the three
      // title routes from a push in a colleague's offline overview.
      if (!requested && slot.kind === 'boot' && local && (other.event === 'push') !== (local.event === 'push')) {
        if (other.event === 'push') local = other;
        continue;
      }
      if (!local || other.run > local.run || (other.run === local.run && other.runAttempt > local.runAttempt)) local = other;
    }
  }
  if (offline && !local) throw Error('No local copy of ' + slot.artifact + '. Omit --offline to fetch one.');
  if (local && (offline || (!refresh && now - Date.parse(local.checkedAt) < maxAge))) return { ...local, cached: true };
  mkdirSync(cache, { recursive: true });
  const { run, art, pending } = findSample(slot, options, client);
  const dir = art ? download(client, run, art, cache) : null;
  // A dispatch can check out a commit other than the one that defines its workflow.
  let source = run.event === 'push' ? run.head_sha : null;
  let logged;
  if (slot.kind === 'boot' && (!dir || !existsSync(join(dir, 'manifest.json')))) {
    try { logged = bootLog(jobLog(client, run, 'boot (' + attempt + ')')); }
    catch { logged = []; }
    if (!dir && !logged.length) throw Error('Run ' + run.id + ' has no pictures or readable flight result for attempt ' + attempt + '.');
  }
  if (slot.kind === 'motion' && !source) {
    try { source = checkoutSha(jobLog(client, run, 'draw (' + slot.id.slice('motion-'.length) + ')')); }
    catch { /* Retain an unknown checkout instead of attributing it to the workflow ref. */ }
  }
  const sample = {
    checkedAt: new Date(now).toISOString(), artifact: art?.name, artifactId: art?.id, expiresAt: art?.expires_at,
    capturedAt: art?.created_at || run.updated_at, run: run.id, runAttempt: run.run_attempt,
    url: 'https://github.com/' + repo + '/actions/runs/' + run.id, event: run.event, branch: run.head_branch,
    runSha: run.head_sha, sha: source, conclusion: run.conclusion || run.status, logged, pending,
  };
  const tmp = path + '.' + randomUUID();
  try {
    writeFileSync(tmp, JSON.stringify(sample));
    publishSample(tmp, path);
    // Keep a pointer to the same downloaded folder after latest moves on.
    if ((slot.kind === 'scenes' || slot.kind === 'boot') && !requested && dir) {
      writeFileSync(tmp, JSON.stringify(sample));
      publishSample(tmp, join(cache, key.replace(/latest$/, run.id) + '.json'));
    }
  } finally { rmSync(tmp, { force: true }); }
  return { ...sample, dir, cached: false };
}
