import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dirs = ['src/systems', 'src/combat', 'src/ai', 'src/audio', 'src/ui', 'src/render', 'src/runtime',
  'src/world', 'src/presentation', 'src/missions', 'src/nemesis'];
// The exclusions are other things with the same spelling: the plan id in the wave planner, the
// unrelated swarm: strings in the manifest, the run session and the teaching table. A boss check
// is never allow-listed here: move it to data.boss.
const exclude = ['src/systems/capitalBossRecord.js', 'src/systems/survivalWavePlanner.js',
  'src/render/contentManifest.js', 'src/systems/runSession.js', 'src/ui/swarmTeaching.js'];

function grep(pattern, paths = dirs, skip = exclude) {
  const result = spawnSync('git', ['grep', '-n', '-E', pattern, '--', ...paths, ...skip.map((f) => `:!${f}`)],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 });
  if (result.status === 1) return [];
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split('\n').filter(Boolean);
}

test('no code checks a wave or fight-id literal, or reads a private boss mark', () => {
  // swarm:w<digit> is a fight id; swarm:word is the impact-words event, a different string.
  const hits = grep("swarm:w\\d|:w\\(\\d|startsWith\\('(swarm|gauntlet):'\\)|SWARM_FIGHT_PREFIX|\\b(swarmChampion|circuitCommander|arenaBossName)\\b"
    + '|\\b(d|data|vd|bossData)\\??\\.(isBoss|missionBoss|bossId)\\b');
  assert.deepEqual(hits, [], 'wave and fight-id literals live only in capitalBossRecord.js and swarmMode.js; a boss is data.boss');
});

// Deliberate wave-keyed beats, each also carrying the Maw's own identity (name, fight record
// or arena) or a non-boss meaning, so none of them is a generic "is this the boss wave" check:
// the Maw opening beats and greeting at round 5, the first-boss (bossBy/bossLast) dares, and
// the walk-or-stay checkpoint label for a run of ten rounds.
const WAVE_KEYED_BEATS = /openingMaw|iron maw|bossLast|'maw' : 'boss'|Ten rounds\./i;

test('no code compares a bare boss wave number', () => {
  const hits = grep('\\b(wave|round|_wave|w) ?(===|==) ?(5|10|15|20|25|30)\\b',
    ['src/systems', 'src/combat', 'src/ai', 'src/audio', 'src/ui', 'src/render', 'src/presentation'], [])
    .filter((line) => !WAVE_KEYED_BEATS.test(line));
  assert.deepEqual(hits, [], 'boss waves are authored in swarmMode.js (isSwarmBossWave); everything else asks data.boss');
});
