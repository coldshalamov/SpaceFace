// FX-BOSS-HULL-ROUTE: a Pit (Swarm) capital boss can wear the hull its score names via a
// top-level `dressing` kind, without reskinning the same enemy def in Adventure.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CAPITAL_BOSS_ENCOUNTERS } from '../src/data/encounters/capital-boss.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import {
  createRepresentativeCombatActorWriter, makeSwarmStockVisualSpec,
} from '../src/runtime/representativeCombatActors.js';
import { swarmScoreDressing } from '../src/systems/waveMaterialization.js';

const FLAG_DETAIL_RADIX = 65536;

// The live consumer of a dressing kind: a stock hostile carrying it must earn a
// representative row whose FLAGS detail (the dressing code over the wire) is non-zero.
function dressingCodeOnWire(dressing) {
  const ship = {
    ...makeSwarmStockVisualSpec('wasp_swarmer'), id: 9101, occupantGeneration: 9101, alive: true,
  };
  ship.pos = { x: 0, y: 0, z: 0 };
  ship.vel = { x: 0, y: 0, z: 0 };
  ship.data.bossDressing = dressing;
  const state = { tick: 1, entityList: [ship], entities: new Map([[ship.id, ship]]) };
  const append = createRepresentativeCombatActorWriter();
  const rows = new Float64Array(4 * ROW.STRIDE);
  const count = append(state, { rows, capacity: 4 });
  return { count, code: Math.floor(rows[ROW.FLAGS] / FLAG_DETAIL_RADIX) };
}

test('an Adventure capital request never takes the score dressing', () => {
  let consulted = false;
  const lookup = () => { consulted = true; return { dressing: 'yardmaster_crane' }; };
  assert.equal(
    swarmScoreDressing({ bossMode: 'adventure', capitalBoss: true, capitalEncounterId: 'x' }, lookup),
    null,
  );
  assert.equal(consulted, false);
});

test('a non-capital Swarm request never takes the score dressing', () => {
  let consulted = false;
  const lookup = () => { consulted = true; return { dressing: 'yardmaster_crane' }; };
  assert.equal(
    swarmScoreDressing({ bossMode: 'swarm', capitalBoss: false, capitalEncounterId: 'x' }, lookup),
    null,
  );
  assert.equal(
    swarmScoreDressing({ bossMode: 'swarm', capitalBoss: true, capitalEncounterId: null }, lookup),
    null,
  );
  assert.equal(consulted, false);
});

test('a capital encounter with no dressing yields null', () => {
  assert.equal(
    swarmScoreDressing(
      { bossMode: 'swarm', capitalBoss: true, capitalEncounterId: 'x' },
      () => ({}),
    ),
    null,
  );
  // The real lookup, on a registered encounter that carries no dressing today.
  const plain = Object.values(CAPITAL_BOSS_ENCOUNTERS)
    .find((encounter) => typeof encounter.dressing !== 'string');
  assert.ok(plain, 'expected at least one registered encounter without a dressing');
  assert.equal(
    swarmScoreDressing({ bossMode: 'swarm', capitalBoss: true, capitalEncounterId: plain.id }),
    null,
  );
});

test('a stub encounter carrying a dressing yields its kind for a Swarm capital request', () => {
  let seenId = null;
  const lookup = (id) => { seenId = id; return { dressing: 'yardmaster_crane' }; };
  assert.deepEqual(
    swarmScoreDressing(
      { bossMode: 'swarm', capitalBoss: true, capitalEncounterId: 'capital_boss_crane' },
      lookup,
    ),
    { kind: 'yardmaster_crane' },
  );
  assert.equal(seenId, 'capital_boss_crane');
});

test('every dressing on a registered encounter has a non-zero code in the representative table', () => {
  // Probe control: a kind already in the table crosses the worker with a real code,
  // so the loop below cannot pass vacuously through a broken probe.
  const control = dressingCodeOnWire({ kind: 'forge_crown' });
  assert.equal(control.count, 1);
  assert.notEqual(control.code, 0, 'forge_crown must carry a non-zero dressing code');

  // Negative control: an unregistered kind earns no representative row at all.
  assert.equal(dressingCodeOnWire({ kind: 'no_such_dressing_kind' }).count, 0);

  for (const [id, encounter] of Object.entries(CAPITAL_BOSS_ENCOUNTERS)) {
    if (typeof encounter.dressing !== 'string') continue;
    const { count, code } = dressingCodeOnWire({ kind: encounter.dressing });
    assert.equal(count, 1, `${id} dressing '${encounter.dressing}' must earn a representative row`);
    assert.notEqual(code, 0, `${id} dressing '${encounter.dressing}' must have a non-zero code`);
  }
});
