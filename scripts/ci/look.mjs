// Read-only. No boot, workflow dispatch, checkout change or evaluation of downloaded content.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { catalog, checks, lookup, checkGroups } from './evidence/catalog.mjs';
import { branches, github, olderPictures, resolveSample } from './evidence/github.mjs';
import { compareToLocal, describe, formatReport } from './evidence/report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cache = join(root, '.devshots', 'game-evidence');
const usage = [
  'node scripts/ci/look.mjs <question or shot> [--json] [--refresh | --offline]',
  'node scripts/ci/look.mjs overview       (live starts, worker results, UI and world pictures)',
  'node scripts/ci/look.mjs hold aim delay rope  (compare pilots from one capture)',
  'node scripts/ci/look.mjs --find=rope     (also searches checks and suite file names)',
  'node scripts/ci/look.mjs test/haul.test.mjs     (pass counts, failures or unknown)',
  'node scripts/ci/look.mjs check-gameplay-core    (one named check and its output)',
  'node scripts/ci/look.mjs continue --run=ID --attempt=all    (five flights on one build)',
  'Optional  --branch=master | --branch=foundation/integration   --run=ID   --attempt=1..5 (boot)',
  'Evidence is tied to its checkout. See docs/GAME_EVIDENCE.md for coverage and how to add a question.',
].join('\n');

export async function findQuestions(query) {
  const match = s => s.toLowerCase().includes(query.toLowerCase());
  const results = catalog.filter(s => match([s.id, s.question, s.workflow, ...(s.shots || [])].join(' ')));
  if (!query) return results;
  // Resolve the actual command→job mapping; don't maintain a second list of hundreds of tests.
  const { buildCommandMatrix, campaignFlights, selectGroup, selectShard } = await import('../check-ci-report.mjs');
  const { ciMatrixSourceCommand } = await import('../lib/ciGateGraph.mjs');
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const commands = buildCommandMatrix(ciMatrixSourceCommand(scripts), scripts);
  for (const [group] of checkGroups) {
    let selected = selectGroup(commands, group, scripts);
    if (group === 'campaign') selected = await campaignFlights(selected);
    for (const slot of checks.filter(c => c.group === group)) {
      const matches = selectShard(selected, slot).filter(c => match(c.id + ' ' + c.command)).map(c => c.id);
      if (!matches.length) continue;
      const existing = results.findIndex(s => s.id === slot.id);
      const row = { ...slot, matches };
      if (existing >= 0) results[existing] = row;
      else results.push(row);
    }
  }
  // A regular unit test may never have had its own named check. A file's
  // shard can change on the next commit, so query the combined report by path.
  const { allTests } = await import('./test-lanes.mjs');
  const tests = allTests().filter(match);
  if (tests.length) {
    const row = { ...lookup('failures'), tests };
    const existing = results.findIndex(s => s.id === row.id);
    if (existing >= 0) results[existing] = row;
    else results.push(row);
  }
  return results;
}

export function parseOptions(args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    json: { type: 'boolean' }, offline: { type: 'boolean' }, refresh: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    find: { type: 'string' }, branch: { type: 'string' }, run: { type: 'string' }, attempt: { type: 'string' },
  } });
  if (values.find != null && positionals.length) throw Error(usage);
  if (values.refresh && values.offline) throw Error('Choose either --refresh or --offline.');
  if (values.branch != null && !branches.includes(values.branch)) throw Error('Choose master or foundation/integration.');
  if (values.run != null && (!/^[1-9]\d*$/.test(values.run) || !Number.isSafeInteger(+values.run))) throw Error('Expected --run=<GitHub run ID>.');
  let slot = positionals.length ? lookup(positionals[0]) : null;
  if (positionals.length > 1) {
    if (!positionals.every(id => lookup(id)?.kind === 'pilots' && lookup(id).part === id)) {
      throw Error('Compare named pilots from one capture, e.g. hold aim delay rope. For other topics use one name at a time.');
    }
    const parts = [...new Set(positionals)];
    slot = { ...lookup('pilots'), id: parts.join(' / '), question: 'Pilot comparisons from one run', parts };
  }
  // A CI command can move between jobs. Defer its exact id lookup until the
  // local matrix is available. Never turn a search term into a GitHub path.
  const check = slot ? undefined : positionals[0];
  if (!slot && positionals.length && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(check)) throw Error(usage);
  if (values.attempt === 'all') {
    if (slot?.id !== 'continue' || !values.run) throw Error('Use continue --run=ID --attempt=all for a five-flight run.');
    return { ...values, slot, run: +values.run };
  }
  if (values.attempt != null && (slot?.kind !== 'boot' || !/^[1-5]$/.test(values.attempt))) {
    throw Error('Use --attempt=1..5 with doors, adventure, swarm or continue.');
  }
  return { ...values, slot, check, run: values.run ? +values.run : undefined, attempt: +(values.attempt || 1) };
}

function finishedScenes(data) {
  const ready = new Set(data.entries.flatMap(e => (e.frames || [])
    .filter(f => f.settled && f.fallbacks === 0).map(f => e.id + '/' + f.shot + '.png')));
  return data.pictures.filter(file => ready.has(file));
}

// Never fill a current result with an older frame. Give the previous pictures
// a separate location and date, without requesting an extra archive.
function earlierPictures(cacheDir, slot, data, choose) {
  for (const sample of olderPictures(cacheDir, slot.artifact, data.branch, data.run)) {
    let old;
    try { old = describe(slot, sample); } catch { continue; }
    if (!old.sha) continue;
    const examples = choose(old);
    if (examples.length) return { sha: old.sha, run: old.run, url: old.url, capturedAt: old.capturedAt, dir: old.dir, examples };
  }
}

const earlierLines = old => ['  Earlier pictures only · ' + old.sha.slice(0, 12) + ' · ' + old.capturedAt + ' · ' + old.url,
  '  ' + old.dir, ...old.examples.map(file => '    ' + file)];

// A quick read across independent Actions runs. Keep the source of each
// result visible even when a newer push has reached only one of the jobs.
function overview(options, services) {
  if (options.run) throw Error('Overview uses several workflows. Pin a single topic with --run instead.');
  const sources = [];
  const comparisons = new Map();
  for (const key of ['doors', 'pilots', 'screens', 'scenes']) {
    try {
      const slot = lookup(key);
      const data = describe(slot, resolveSample(slot, options, { cache, ...services }));
      const { sha, branch, url, run, runAttempt, capturedAt, checkedAt, cached, capture, pending, dir } = data;
      if (!comparisons.has(sha)) comparisons.set(sha, compareToLocal(sha, services.root || root));
      const info = { key, sha, branch, url, run, runAttempt, capturedAt, checkedAt, cached, capture,
        pending, dir, local: comparisons.get(sha) };
      if (data.doors) {
        info.routes = data.doors.map(d => {
          const shots = (d.shots || []).filter(s => data.pictures.includes(s.file));
          const last = shots.find(s => s.stage === 'flight') || shots.at(-1);
          return { mode: d.mode, status: d.status, stage: last?.stage ?? d.stage, picture: last?.file,
            missingFiles: d.missingFiles, missingShots: d.missingShots, key: d.proof?.key, wave: d.proof?.end?.wave || d.interrupted?.wave, stop: d.interrupted?.step };
        });
        const missing = info.routes.filter(r => r.stage !== 'flight' || !r.picture).map(r => r.mode);
        if (missing.length) {
          info.earlier = earlierPictures(services.cache || cache, slot, data, old => old.doors
            .filter(d => d.status === 'pass' && d.proof?.key && missing.includes(d.mode))
            .flatMap(d => (d.shots || []).filter(s => s.stage === 'flight' && old.pictures.includes(s.file)).map(s => s.file)));
        }
      } else {
        info.total = data.entries.length;
        info.passed = data.entries.filter(e => e.status === 'pass').length;
        info.incomplete = data.entries.filter(e => e.status !== 'pass').map(e => e.id);
        if (key === 'scenes') {
          // A killed scene job can still contain diagnostic frames. Only
          // point a new builder at the ones the renderer finished loading.
          info.examples = finishedScenes(data);
          if (!info.examples.length) info.earlier = earlierPictures(services.cache || cache, slot, data, finishedScenes);
          info.pictures = info.examples.length;
          info.diagnostic = data.pictures.length - info.pictures;
        } else if (key === 'screens') {
          info.pictures = data.pictures.length;
          info.examples = data.pictures.filter(file => /\/1280x720\/(title|swarm-roped-hit|pilot-cards-deal|flight|station-hub)\.png$/.test(file));
        } else info.rows = data.entries.reduce((n, e) => n + (e.results?.length || 0), 0);
      }
      sources.push(info);
    } catch (error) { sources.push({ key, unavailable: error.message }); }
  }
  if (options.json) return JSON.stringify(sources, null, 2);
  const lines = ['Latest available samples by job. Each describes its own checkout.'];
  for (const s of sources) {
    if (s.unavailable) { lines.push(s.key + ' · unavailable · ' + s.unavailable); continue; }
    lines.push([s.key, s.branch, s.sha?.slice(0, 12) || 'unknown checkout', s.capturedAt, s.local.relation,
      s.local.ahead || s.local.behind ? '(+' + s.local.ahead + ' / -' + s.local.behind + ')' : '',
      s.local.changed && s.local.changed + ' paths changed',
      s.local.modified && s.local.modified + ' tracked edits here', s.cached && 'cached'].filter(Boolean).join(' · '));
    lines.push('  ' + s.url);
    if (s.pending) lines.push('  Newer run ' + s.pending + ' is pending.');
    for (const d of s.routes || []) lines.push('  ' + [d.mode, d.status, d.key && 'moved with ' + d.key,
      d.wave && 'R' + d.wave, d.stop && 'waiting for ' + d.stop, d.stage, d.picture,
      d.missingFiles?.length && d.missingFiles.join(', '),
      d.missingShots?.length && 'missing ' + d.missingShots.join(', ')].filter(Boolean).join(' · '));
    if (s.total) lines.push('  ' + s.passed + '/' + s.total + ' groups passed · '
      + (s.rows != null ? s.rows + ' observations' : s.pictures + ' pictures')
      + (s.diagnostic ? ' · ' + s.diagnostic + ' diagnostic only' : '')
      + (s.incomplete.length ? ' · check ' + s.incomplete.join(', ') : ''));
    if (s.dir) lines.push('  ' + s.dir);
    if (s.examples?.length) lines.push(...s.examples.map(file => '    ' + file));
    if (s.earlier) lines.push(...earlierLines(s.earlier));
  }
  return lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}

// One Continue reliability run has five independent machines. Do not combine
// builds, workflow reruns or the old "ok" line without its held-key endpoints.
function continueAttempts(options, services) {
  const remote = services.client || github, responses = new Map();
  const client = { ...remote, api(path) {
    if (!responses.has(path)) responses.set(path, remote.api(path));
    return responses.get(path);
  } };
  const attempts = [];
  let source;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const sample = resolveSample(options.slot, { ...options, attempt }, { cache, ...services, client });
      const data = describe(options.slot, sample, attempt);
      if (data.run !== options.run || data.capture === 'legacy' || !data.sha || data.doors.length !== 1
        || !Number.isInteger(data.runAttempt) || (options.branch && data.branch !== options.branch)) {
        throw Error('Missing Continue manifest for this run.');
      }
      source ??= { sha: data.sha, runAttempt: data.runAttempt, branch: data.branch, url: data.url };
      if (data.sha !== source.sha || data.runAttempt !== source.runAttempt || data.branch !== source.branch) {
        throw Error('Different checkout or rerun. Use --refresh.');
      }
      const [door] = data.doors, proof = door.proof, end = proof?.end;
      const distance = end && [proof.x, proof.z, end.x, end.z, proof.simTime, end.simTime].every(Number.isFinite)
        ? Math.hypot(end.x - proof.x, end.z - proof.z) : null;
      const moved = proof?.key === 'KeyW' && Number.isFinite(distance) && distance > 1 && end.simTime > proof.simTime;
      attempts.push({ attempt, status: door.status === 'fail' ? 'fail' : door.status === 'pass' && moved ? 'pass' : 'unknown',
        distance, backedAway: proof?.backedAway, missingFiles: door.missingFiles, stopped: door.interrupted?.step, dir: data.dir, pictures: data.pictures });
    } catch (error) { attempts.push({ attempt, status: 'unknown', reason: error.message }); }
  }
  const passed = attempts.filter(a => a.status === 'pass').length;
  const status = passed === 5 ? 'pass' : attempts.some(a => a.status === 'fail') ? 'fail' : 'unknown';
  const local = compareToLocal(source?.sha, services.root || root);
  if (options.json) return JSON.stringify({ run: options.run, ...source, status, passed, attempts, local }, null, 2);
  const lines = ['Continue · ' + status + ' · ' + passed + '/5 proved · run ' + options.run,
    source && [source.sha, source.branch, 'run attempt ' + source.runAttempt, local.relation, source.url].join(' · ')];
  for (const a of attempts) lines.push(['  ' + a.attempt, a.status,
    Number.isFinite(a.backedAway) && 'S ' + a.backedAway.toFixed(1) + ' WU',
    Number.isFinite(a.distance) && 'W ' + a.distance.toFixed(1) + ' WU', a.stopped, a.missingFiles?.join(', '), a.reason, a.dir].filter(Boolean).join(' · '));
  return lines.filter(Boolean).join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}

export async function look(args, services = {}) {
  const options = parseOptions(args);
  if (options.help) return usage;
  if (options.attempt === 'all') return continueAttempts(options, services);
  if (options.check === 'overview') return overview(options, services);
  let slot = options.slot;
  if (options.check) {
    const matches = (await findQuestions(options.check)).filter(s => s.matches?.includes(options.check));
    if (matches.length !== 1) {
      throw Error('Expected one matching check. Try node scripts/ci/look.mjs --find=' + options.check);
    }
    slot = { ...matches[0], id: options.check, check: options.check, question: 'What did ' + options.check + ' report?' };
  }
  if (!slot) {
    const items = await findQuestions(options.find || '');
    if (options.json) return JSON.stringify(items, null, 2);
    const lines = [usage, ''];
    if (options.find) lines.push('Check groups follow the local matrix. Pass a check name for the matching report and output.');
    for (const item of items) {
      if (!options.find && ((item.total && item.total > 1 && item.index > 1)
        || (item.kind === 'motion' && item.id !== 'motion-blood'))) continue;
      let key = item.id;
      if (!options.find && item.total > 1) key += '…' + item.total;
      lines.push('  ' + key.padEnd(22) + item.question + (item.matches ? ' · ' + item.matches.join(', ') : ''));
      if (options.find && item.shots) lines.push('    ' + item.shots.join(', '));
      if (item.tests) {
        lines.push('    ' + item.tests.length + ' local test files. Pass a path to look.mjs for its result.');
        lines.push(...item.tests.slice(0, 16).map(file => '    ' + file));
        if (item.tests.length > 16) lines.push('    See all matches with --json.');
      }
    }
    if (!items.length) lines.push('No match. Add a repeatable question as described in docs/GAME_EVIDENCE.md.');
    if (!options.find) lines.push('  motion-*              Find chase, strafe, minigun and topple views with --find=motion');
    return lines.join('\n');
  }
  const sample = resolveSample(slot, options, { cache, ...services });
  if (slot.kind === 'tests' && (sample.artifact !== slot.artifact || (options.run && sample.run !== options.run)
    || (options.branch && sample.branch !== options.branch))) {
    throw Error('The cached suite does not match this request. Use --refresh.');
  }
  const data = describe(slot, sample, options.attempt);
  data.local = compareToLocal(data.sha, services.root || root, slot.testFile);
  // The newest run may have lost the one picture that was asked for, while an older download still holds it.
  if (slot.shots && !options.run && data.pictures?.length === 0) {
    data.earlier = earlierPictures(services.cache || cache, slot, data, slot.kind === 'scenes' ? finishedScenes : old => old.pictures || []);
  }
  if (options.json) return JSON.stringify(data, null, 2);
  return [formatReport(data), ...(data.earlier ? earlierLines(data.earlier) : [])].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await look(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
