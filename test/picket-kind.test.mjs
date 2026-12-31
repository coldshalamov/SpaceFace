import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA, room, tick, kill, liveHostiles } from './helpers/swarmCourse.mjs';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCastFirstWaveFor, swarmCastFor } from '../src/data/swarmCourseCast.js';
import { swarmCastNewcomerFor } from '../src/data/swarmMode.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';
import { swarmCharacterFor } from '../src/data/swarmCharacter.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { ordinaryWholeShipVisualForEntity } from '../src/data/wholeShipVisualIdentity.js';

function course(seed, wave, big) {
  const h = room(seed, wave), { state, helpers, bus } = h;
  const light = [];
  if (big) {
    state.settings.gameplay.lightSwarm = true;
    helpers.pack = { count: () => light.length, spawn: e => { light.push(e.enemyId); return true; } };
  }
  const plan = planWave({ seed, wave, ruleset: 'swarm', arenaId: ARENA });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  return { h, plan, light };
}

test('the Picket arrives alone in round twelve with its own rack and the exposed engine on the back', () => {
  assert.equal(swarmCastFirstWaveFor('picket'), 12);
  assert.equal(swarmCastNewcomerFor(12).enemyId, 'picket');
  assert.equal(swarmCastNewcomerFor(8).enemyId, 'mine_layer_jackal');
  assert.ok(!swarmCastFor(8).packages.some(e => e.enemyId === 'picket'));
  assert.equal(swarmCharacterFor('picket').silhouette, 'missile_rack');
  const spec = makeEnemySpawnSpec('picket', 1, { x: 0, z: 0 });
  applySwarmFeelSpec(spec, 'picket', SWARM_FEEL_PROFILE);
  assert.equal(ordinaryWholeShipVisualForEntity(spec).assetId, 'SF_SWARM_PICKET');
  assert.deepEqual([spec.shield, spec.mass, spec.radius, spec.maxSpeed], [0, 30, 15, 55]);
  assert.deepEqual(spec.data.directionalArmor, { frontArcDeg: 160, frontMult: 0.5, rearArcDeg: 120, rearMult: 3 });
  assert.deepEqual(spec.data.weapons.map(w => w.defId), ['wpn_missile_rack_m']);
});

for (const big of [false, true]) {
  test('one real Picket joins the arena on its own beat, Big Swarm ' + big, () => {
    const { plan, h, light } = course(41, 12, big);
    assert.equal(plan.schedule.reduce((sum, row) => sum + row.count, 0), 15);
    assert.deepEqual(plan.schedule.filter(e => e.enemyId === 'picket').map(e => [e.count, e.atTick, e.debut]), [[1, 240, true]]);
    assert.equal(plan.swarm.newcomer.enemyId, 'picket');
    assert.deepEqual(plan.schedule.filter(e => e.rideFreight).map(e => [e.enemyId, e.count]),
      [['reaver_pirate', 3]], 'Delivery keeps every freight rider');
    const racks = () => liveHostiles(h).filter(e => e.data.lootTableId === 'picket');
    tick(h, 238);
    assert.equal(racks().length, 0);
    for (let n = 0; n < 420 && !racks().length; n++) {
      const target = liveHostiles(h).at(-1);
      if (target && n % 30 === 0) kill(h, target);
      tick(h);
    }
    assert.equal(racks().length, 1);
    assert.equal(racks()[0].data.swarmCharacter.tellId, 'rack_open');
    assert.equal(racks()[0].data.runRole, 'elite');
    assert.equal(light.length > 0, big);
    assert.ok(!light.includes('picket'));
  });
}

test('a Swarm Reaver, Jackal or Zealot leaves its occasional missile rack in Adventure', () => {
  for (const kind of ['reaver_pirate', 'mine_layer_jackal', 'choir_zealot']) {
    const build = () => makeEnemySpawnSpec(kind, 4, { x: 0, z: 0 });
    const ids = spec => spec.data.weapons.map(w => w.defId);
    const original = ids(build());
    assert.ok(original.includes('wpn_missile_rack_m'));
    assert.deepEqual(ids(applySwarmFeelSpec(build(), kind, SWARM_FEEL_PROFILE)), original.filter(id => id !== 'wpn_missile_rack_m'));
    assert.deepEqual(ids(build()), original);
  }
});
