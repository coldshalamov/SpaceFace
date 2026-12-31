// Read-only. No boot, workflow dispatch, checkout change or evaluation of downloaded content.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { catalog, checks, lookup, checkGroups } from './evidence/catalog.mjs';
import { branches, resolveSample } from './evidence/github.mjs';
import { compareToLocal, describe, formatReport } from './evidence/report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cache = join(root, '.devshots', 'game-evidence');
const usage = [
  'node scripts/ci/look.mjs <question or shot> [--json] [--refresh | --offline]',
  'node scripts/ci/look.mjs --find=rope     (also searches checks and suite file names)',
  'node scripts/ci/look.mjs test/haul.test.mjs     (pass counts, failures or unknown)',
  'node scripts/ci/look.mjs check-gameplay-core    (one named check and its output)',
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
  if (positionals.length > 1 || (values.find != null && positionals.length)) throw Error(usage);
  if (values.refresh && values.offline) throw Error('Choose either --refresh or --offline.');
  if (values.branch != null && !branches.includes(values.branch)) throw Error('Choose master or foundation/integration.');
  if (values.run != null && (!/^[1-9]\d*$/.test(values.run) || !Number.isSafeInteger(+values.run))) throw Error('Expected --run=<GitHub run ID>.');
  const slot = positionals.length ? lookup(positionals[0]) : null;
  // A CI command can move between jobs. Defer its exact id lookup until the
  // local matrix is available. Never turn a search term into a GitHub path.
  const check = slot ? undefined : positionals[0];
  if (!slot && positionals.length && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(check)) throw Error(usage);
  if (values.attempt != null && (slot?.kind !== 'boot' || !/^[1-5]$/.test(values.attempt))) {
    throw Error('Use --attempt=1..5 with doors, adventure, swarm or continue.');
  }
  return { ...values, slot, check, run: values.run ? +values.run : undefined, attempt: +(values.attempt || 1) };
}

export async function look(args, services = {}) {
  const options = parseOptions(args);
  if (options.help) return usage;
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
  return options.json ? JSON.stringify(data, null, 2) : formatReport(data);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await look(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
