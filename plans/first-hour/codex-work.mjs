// Read-only triage. Never fetch artifacts, run the game, change a gate or write a save.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../../scripts/ci/integration.mjs';

const [command, base, current, ...words] = process.argv.slice(2);
if (command === 'again') {
  const { createBus } = await import('../../src/core/eventBus.js');
  const { buildSwarmAgainRequest, swarmResumeSetup, swarmPlaySetup, requestCrucibleRun } =
    await import('../../src/ui/crucibleLaunch.js');
  const fresh = swarmPlaySetup({ seed: 4242 });
  const resume = swarmResumeSetup({ seed: fresh.seed, arenaId: fresh.arenaId, wave: 3,
    ship: { defId: fresh.hullId, loadout: fresh.loadout } });
  if (fresh.wave !== 1 || resume?.wave !== 3 || !requestCrucibleRun(createBus(), resume, 'swarm')) {
    throw new Error('Could not set up an ordinary resumed Swarm launch');
  }
  const again = buildSwarmAgainRequest()?.setup;
  console.log({ fresh: fresh.wave, resumed: resume.wave, again: again?.wave, resumePayload: !!again?.resume });
  if (again?.wave !== fresh.wave || again.resume) process.exitCode = 1;
} else if (command === 'diff' && base && current) {
  const folder = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
  function load(id) {
    if (!/^\d+(?:-\d+)?$/.test(id)) throw new Error('Expected RUN or RUN-ATTEMPT');
    const file = join(folder, 'integration', (id.includes('-') ? id : id + '-1') + '.json');
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  const before = load(base);
  const delta = compare(before, load(current));
  const needle = words.join(' ').toLowerCase();
  const hits = delta.filter(row => row.join(' ').toLowerCase().includes(needle));
  const groups = Map.groupBy(hits, ([file, name]) => file.startsWith('test/') ? file : file + ' ' + name);
  console.log(base, '->', current, '|', delta.length, 'different results,', hits.length, 'matched');
  for (const [key, rows] of groups) {
    if (!needle) console.log(rows.length, key);
    else for (const [file, name, reason, detail] of rows) {
      const prior = [...before.cases, ...before.extra].some(r => r[0] === file && r[1] === name);
      console.log(prior ? 'changed' : 'new', file, name, [reason, detail].join(' ').replace(/\s+/g, ' ').slice(0, 270));
    }
  }
} else {
  console.log('Use again, or diff BASE_RUN CANDIDATE_RUN [search text] for two cached runs of the same workflow.');
  process.exitCode = 2;
}
