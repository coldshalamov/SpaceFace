// A rock is the same rock after a trip away: its seams, rich core and volatile pocket are rolled
// from its field and slot, never from the entity id a sector hands out afresh on every visit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { mulberry32 } from '../src/core/rng.js';
import { hasLivePocket, hasVolatilePocket, rockIdentityKey } from '../src/data/mining.js';
import { targetInteractionClass } from '../src/ui/targetPanel.js';
import { mining, richCorePlan } from '../src/systems/mining.js';
import { world } from '../src/systems/world.js';
import { promoteAsteroidFieldRock } from '../src/world/asteroidField.js';

const CERES = 'sector_ceres_belt';
const FAR = 'sector_sedna_dark';
const slotOf = (rock) => `${rock.data.fieldId}|${rock.data.asteroidSlotId}`;

function boot(seed = 4242) {
  const sim = createSimulation({ seed, systems: [mining, world] });
  const { state } = sim;
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 });
  state.playerId = player.id;
  return { sim, state, world: sim.registry.get('world'), mining: sim.registry.get('mining') };
}

function ceresRocks(state) {
  const all = [...state.world.asteroidField.rocks, ...state.entityList.filter((e) => e.type === 'asteroid')];
  return new Map(all.filter((r) => r.alive !== false && r.data.asteroidSlotId != null
    && (r.homeSectorId || r.data.homeSectorId) === CERES).map((r) => [slotOf(r), r]));
}

function leaveAndReturn(t) {
  t.world.enterSector(FAR);
  assert.equal(ceresRocks(t.state).size, 0, 'Ceres was evicted');
  t.world.enterSector(CERES);
}

const readings = (state) => new Map([...ceresRocks(state)].map(([slot, r]) => [slot, {
  id: r.id,
  seams: structuredClone(r.data.seams),
  core: richCorePlan(state.meta.seed, r),
  pocket: hasLivePocket(state.meta.seed, r),
}]));

test('a revisited rock keeps its seams, rich core and volatile pocket', () => {
  const t = boot();
  t.world.enterSector(CERES);
  const before = readings(t.state);
  leaveAndReturn(t);
  const after = readings(t.state);
  assert.ok(before.size > 100, 'a stocked belt');
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  let reissued = 0;
  for (const [slot, was] of before) {
    const { id, ...now } = after.get(slot);
    if (id !== was.id) reissued++;
    assert.deepEqual(now, { seams: was.seams, core: was.core, pocket: was.pocket }, slot);
  }
  assert.ok(reissued > before.size / 2, 'the visit really did hand out new entity ids');
  t.sim.dispose();
});

test('a spent pocket stays spent after a trip away', () => {
  const t = boot();
  t.world.enterSector(CERES);
  const row = [...ceresRocks(t.state).values()].find((r) => t.state.world.asteroidField.byId.has(r.id)
    && hasLivePocket(t.state.meta.seed, r));
  const rock = promoteAsteroidFieldRock(t.state, row.id, t.world.helpers, 'test');
  t.mining.applyMining(rock.id, 1, 1 / 60, t.state.playerId);
  assert.equal(t.mining._spendPocket(rock, 'cracked'), true);
  assert.equal(t.mining._spendPocket(rock, 'cracked'), false);
  const slot = slotOf(rock);
  leaveAndReturn(t);
  const back = ceresRocks(t.state).get(slot);
  assert.notEqual(back, rock);
  assert.equal(hasLivePocket(t.state.meta.seed, back), false);
  assert.equal(t.mining._spendPocket(back, 'cracked'), false);
  t.sim.dispose();
});

test('the world seed decides which rocks hold pockets, and the target panel agrees with the beam', () => {
  const rocks = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, type: 'asteroid',
    data: { typeId: 'ast_crystalline', fieldId: 'f_test', asteroidSlotId: String(i) } }));
  const pocketed = (seed) => rocks.filter((r) => hasVolatilePocket(seed, rockIdentityKey(r), r.data.typeId)).map((r) => r.id);
  assert.notDeepEqual(pocketed(7), pocketed(4242));
  for (const seed of [7, 4242]) {
    const state = { meta: { seed }, rng: mulberry32(seed), world: {}, player: {} };
    const shown = rocks.filter((r) => /Volatile Pocket/.test(targetInteractionClass(r, state))).map((r) => r.id);
    assert.deepEqual(shown, pocketed(seed));
  }
});

test('a rock breaks into the same number of pieces whatever number it wears on this visit', () => {
  const t = boot();
  t.world.enterSector(CERES);
  const pieces = (row) => {
    const rock = promoteAsteroidFieldRock(t.state, row.id, t.world.helpers, 'test');
    let count = 0;
    const off = t.sim.bus.on('asteroid:chunked', (p) => { if (p.parentId === rock.id) count += 1; });
    t.mining._fractureAsteroid(rock, null, null);
    off();
    return count;
  };
  const slots = [...ceresRocks(t.state)].filter(([, r]) => t.state.world.asteroidField.byId.has(r.id)).slice(0, 12);
  // The same slots cracked in two worlds whose bodies are numbered differently.
  const first = slots.map(([, row]) => pieces(row));
  t.sim.dispose();
  const again = boot();
  for (let i = 0; i < 7; i++) again.sim.spawn({ type: 'fx', pos: { x: 0, z: 9000 } });
  t.sim = again.sim; t.state = again.state; t.world = again.world; t.mining = again.mining;
  t.world.enterSector(CERES);
  const rocks = ceresRocks(t.state);
  assert.ok(slots.some(([slot, row]) => rocks.get(slot).id !== row.id), 'the rocks really wear other numbers');
  assert.deepEqual(slots.map(([slot]) => pieces(rocks.get(slot))), first);
  assert.ok(first.includes(2) && first.includes(3), `both cuts are in the sample: ${first}`);
  t.sim.dispose();
});
