// Hostile deck shots through real passages, using the game's outside writer and native shot grid.
import assert from 'node:assert/strict';
import test from 'node:test';
import { consumePhysicsCommand } from '../../src/core/physicsAuthority.js';
import { heightSweep } from '../../src/core/physics/projectileSweep.js';
import { resolveCollisionProxyManifest } from '../../src/data/collisionProxyManifests.js';
import { PASSAGE_BY_SECTOR } from '../../src/data/flightPassages.js';
import { battle } from '../../src/systems/battle.js';
import { dropDressingRow, insertDressingRow } from '../../src/world/dressingTable.js';
import { passageBarSpec } from '../../src/world/flightPassageLayout.js';
import { newRoom } from './broodNew.mjs';
import { L, open, room, shoot, step } from './sim.mjs';

const radius = 2;

function lane(offset, site = PASSAGE_BY_SECTOR.sector_nereid_shoal, index = 2) {
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, radius: 8, mass: 40, vel: { x: 0, z: 0 } };
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, pilot]]), entityList: [pilot],
    world: { currentSectorId: site.sectorId }, nextEntityId: 2 };
  const rows = site.bars.map((_, i) => insertDressingRow(state, passageBarSpec(site, i)));
  const stone = rows[index], origin = stone.pos;
  assert.ok(stone.data.passageStoneScale);
  // Shoot at a heading of 117 degrees. Positive offsets move the line northeast.
  const angle = 27 * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  const at = (d, y) => ({ x: origin.x + c * offset - s * d, z: origin.z + s * offset + c * d, y });
  pilot.pos = at(78, 0);
  const host = Object.assign(Object.create(battle), { state, _outside: [] });
  const local = d => { const p = at(d, 0); return [p.x - origin.x, p.z - origin.z]; };
  const world = room(open(), { at: local(78) });
  // Independent contact oracle. Include every bar so these lanes cannot accidentally cross a second wall.
  function crossings(y) {
    const hits = [];
    for (const row of [...state.world.dressing.rows, ...state.entityList.slice(1)]) {
      const hit = {};
      if (heightSweep(hit, row, resolveCollisionProxyManifest(row), at(-78, y), at(78, y),
        radius, row.radius + radius, false)) hits.push({ id: row.id, distance: 156 * hit.t });
    }
    return hits;
  }
  function fire() {
    const [x, z] = local(-78);
    host._writeOutside({ world, origin }, state, pilot, pilot);
    shoot(world, { X: x, Z: z, VX: -900 * s, VZ: 900 * c, TEAM: 1, R: radius, DAMAGE: 5, LIFE: 1 });
    const hits = [];
    for (let i = 0; i < 12; i++) {
      for (const e of step(world)) if (e[0] === L.E_SHOTHIT) {
        hits.push({ id: host._outside[e[5]].id, slot: e[5], distance: Math.hypot(e[3] - x, e[4] - z) });
      }
    }
    assert.equal(hits.length, 1);
    assert.equal(world.h[L.H_QN], 0, 'first contact consumed the round');
    return hits[0];
  }
  function beam() {
    // The authored turret reaches 130. Both endpoints fit outside the slag and within beam range.
    const r = newRoom('beam_turret', { at: [local(-56)], world, pilotRadius: pilot.radius });
    pilot.pos = at(56, 0);
    [r.pilot.x, r.pilot.z] = local(56);
    host._writeOutside({ world, origin }, state, pilot, pilot);
    r.step(8);
    return r.hurts().length;
  }
  function replaceWithRock() {
    const rock = { id: stone.id, type: 'asteroid', alive: true, collides: true, pos: at(25, 0), radius: 8,
      physicsBody: { dynamic: false, material: 'rock', radius: 8 }, data: {} };
    state.entities.set(rock.id, rock);
    state.entityList.push(rock);
  }
  function isolateStone() {
    for (const row of rows) if (row !== stone) dropDressingRow(state, row.id);
  }
  return { pilot, stone, crossings, fire, beam, replaceWithRock, isolateStone, unload: () => dropDressingRow(state, stone.id) };
}

// Surveyed parallel lines one WU apart at the deck, plus the original overhanging ice face.
for (const [site, index, hit, gap] of [
  [PASSAGE_BY_SECTOR.sector_nereid_shoal, 2, 40, 43],
  [PASSAGE_BY_SECTOR.sector_vesta_forge, 6, 26, 27],
  [PASSAGE_BY_SECTOR.sector_pallas_drift, 5, 28, 29],
]) {
  test(`${site.name}: a hostile deck shot hits the pilot bolt's face and clears the lane beside it`, () => {
    const stop = lane(hit, site, index), clear = lane(gap, site, index);
    const hits = stop.crossings(0);
    assert.deepEqual(hits.map(h => h.id), [stop.stone.id]);
    assert.deepEqual(clear.crossings(0), []);
    if (site === PASSAGE_BY_SECTOR.sector_nereid_shoal)
      assert.deepEqual(clear.crossings(16).map(h => h.id), [clear.stone.id], 'the open lane runs under the ice');
    assert.equal(clear.fire().id, clear.pilot.id);
    const blocked = stop.fire();
    assert.equal(blocked.id, stop.stone.id, 'the solid face intercepts the hostile round');
    assert.ok(Math.abs(blocked.distance - hits[0].distance) < 0.01, 'the shot stops at the surveyed face');
  });
}

test('unloading ice opens the lane and the next ordinary rock reuses its slot without stale facets', () => {
  const r = lane(40);
  r.isolateStone(); // The first slot after the player will also receive the first asteroid.
  const ice = r.fire();
  assert.ok(r.unload());
  assert.deepEqual(r.crossings(0), []);
  assert.equal(r.fire().id, r.pilot.id);
  r.replaceWithRock();
  const hits = r.crossings(0), rock = r.fire();
  assert.deepEqual(hits.map(h => h.id), [r.stone.id]);
  assert.equal(rock.id, r.stone.id);
  assert.ok(Math.abs(rock.distance - hits[0].distance) < 0.01, 'only the new sphere stops the round');
  assert.equal(ice.id, r.stone.id);
  assert.equal(rock.slot, ice.slot);
  assert.ok(Math.abs(hits[0].distance - ice.distance) > 1);
});

test('the Slag Trench shields the pilot from a real turret sweep until the rock is gone', () => {
  const r = lane(0, PASSAGE_BY_SECTOR.sector_vesta_forge, 6);
  assert.deepEqual(r.crossings(0).map(h => h.id), [r.stone.id]);
  const damage = r.beam();
  assert.ok(r.unload());
  assert.ok(r.beam() > 0, 'the same firing line burns the pilot without cover');
  assert.equal(damage, 0);
});

test('fixed scenery absorbs repeated shots without accumulating undrained impulses', () => {
  const { stone } = lane(40);
  const rock = { id: 100, type: 'asteroid', mass: 2, alive: true, physicsBody: { dynamic: true } };
  const system = Object.assign(Object.create(battle), {
    state: { tick: 42, mode: 'flight' }, _outside: [stone, rock], _how: new Map(),
    kinds: () => ({ meta: [], broodFirst: 1 }), packs: { adventure: () => true },
  });
  system._drain({ origin: { x: 0, z: 0 }, world: { drain(tell) {
    for (let i = 0; i < 10; i++) tell(L.E_SHOTHIT, i, 1, 0, 0, 0, 1, 2, 0, 1, 0, 1);
    tell(L.E_SHOVE, 11, 1, 0, 0, 0, 1, 2, 0);
    tell(L.E_SHOTHIT, 12, 1, 0, 0, 1, 1, 2, 0, 1, 0, 1);
  } } });
  assert.equal(consumePhysicsCommand(stone), null);
  assert.ok(consumePhysicsCommand(rock), 'a movable rock still gets the hit');
});
