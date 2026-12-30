// A boss callout that names a side must name the side its guns, or its plate, are really on.
import test from 'node:test';
import assert from 'node:assert/strict';

import { CAPITAL_BOSS_ENCOUNTERS } from '../src/data/encounters/capital-boss.js';
import { resolveBossShapes } from '../src/combat/capitalBossGeometry.js';

const BOSS = { pos: { x: 0, z: 0 }, rot: 0 };
const TARGET = { pos: { x: 400, z: 0 } };

// At rot 0 the bow is +X and starboard is +Z.
const sideOf = (z) => (Math.abs(z) < 1e-6 ? null : z > 0 ? 'starboard' : 'port');
const sidesNamed = (text) => [...new Set(String(text || '').toLowerCase().match(/\b(?:port|starboard)\b/g) || [])];

function sidesFired(beat) {
  const sides = resolveBossShapes(beat, BOSS, TARGET)
    .map((s) => sideOf(s.kind === 'lane' ? s.b.z : Math.sin(s.heading)))
    .filter(Boolean);
  return [...new Set(sides)];
}

const scores = Object.values(CAPITAL_BOSS_ENCOUNTERS);

test('a beat whose title or counter names one side fires on that side', () => {
  const checked = [];
  for (const encounter of scores) {
    for (const beat of encounter.score.beats) {
      for (const words of [beat.title, beat.counter]) {
        const named = sidesNamed(words);
        if (named.length !== 1) continue;
        assert.deepEqual(sidesFired(beat), named, `${encounter.id}/${beat.id}: "${words}"`);
        checked.push(`${encounter.id}/${beat.id}`);
      }
    }
  }
  for (const id of ['port_battery', 'starboard_battery', 'last_port', 'last_starboard']) {
    assert.ok(checked.includes(`capital_boss_hulk/${id}`), `${id} names its side`);
  }
});

test("Iron Maw's opening call names the battery it then fires", () => {
  const { acts, beats } = CAPITAL_BOSS_ENCOUNTERS.capital_boss_hulk.score;
  const byId = new Map(beats.map((beat) => [beat.id, beat]));
  const named = sidesNamed(acts[0].bark);
  assert.equal(named.length, 1);
  assert.deepEqual(sidesFired(byId.get(acts[0].opening[0])), named);
  assert.deepEqual(sidesFired(byId.get(acts[0].pattern[0])), named);
});

test('the Hive-hulk rake hits the flank it warns about and spares the one it offers', () => {
  const rake = CAPITAL_BOSS_ENCOUNTERS.capital_boss_hive_hulk.score.beats.find((beat) => beat.id === 'armour_rake');
  assert.match(rake.counter, /rakes the starboard flank.*port quarter.*open/);
  assert.deepEqual(sidesFired(rake), ['starboard']);
});

test('a plate whose label names a side is mounted on that side', () => {
  let checked = 0;
  for (const encounter of scores) {
    for (const plate of encounter.plates || []) {
      const named = sidesNamed(plate.label);
      if (!named.length) continue;
      assert.deepEqual([sideOf(plate.anchor.z)], named, `${encounter.id}/${plate.id}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `${checked} sided plates checked`);
});
