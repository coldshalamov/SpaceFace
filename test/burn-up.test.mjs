// A hull thrown into an atmosphere burns up. One that flew there on its own engines does not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { BURN_UP, burnUp, burnUpShare, burnsUp } from '../src/combat/burnUp.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { PLANET_SITE } from '../src/data/planets.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { planetRuntime } from '../src/systems/planetRuntime.js';

function boot() {
  const state = createGameState(4);
  state.mode = 'flight';
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: { x: 0, z: 0 } }), id: 1, alive: true };
  const foe = { ...makeEnemySpawnSpec('reaver_pirate', 1, { x: 780, z: 0 }), id: 2, alive: true, vel: { x: 0, z: 0 } };
  state.entities.set(1, pilot); state.entities.set(2, foe);
  state.playerId = 1;
  const kills = [];
  const kernel = getCombatKernel(ctx);
  kernel.setKillHandler((victim, killerId) => { victim.alive = false; kills.push({ id: victim.id, killerId }); });
  return { state, bus, pilot, foe, kernel, kills };
}
const throwIt = (state, foe) => recordImpulseProvenance(foe, { actorId: state.playerId, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });

test('only a hull the pilot threw burns up, and never the pilot', () => {
  const { state, pilot, foe } = boot();
  assert.equal(burnsUp(state, foe), false, 'it flew in under its own power');
  throwIt(state, foe); throwIt(state, pilot);
  assert.equal(burnsUp(state, foe), true);
  assert.equal(burnsUp(state, pilot), false);
});

test('a thrown raider dies in the planet\'s fire in under two seconds, and the pilot gets the kill', () => {
  const { state, bus, foe, kernel, kills } = boot();
  planetRuntime.init({ state, bus, helpers: {}, registry: { get: name => (name === 'combat' ? { kernel } : null) } });
  const rt = { siteId: PLANET_SITE.id, entityId: 99, center: { x: 0, z: 0 }, ships: {}, aftermath: [],
    telemetry: { inBands: 0, dragImpulses: 0, burnsRouted: 0 }, player: {} };
  const rec = { region: 'outside', regionRank: 0, r: Infinity, heat: 0, stage: null, stageAt: 0, outwardS: 0, burnNextAt: 0, bandFirsts: null };
  throwIt(state, foe);
  let ticks = 0;
  for (; ticks < 120 && foe.alive; ticks++) {
    state.tick++; state.simTime += 1 / 60;
    planetRuntime._tickOneShip(1 / 60, state, rt, PLANET_SITE, foe, rec, state.simTime, false);
  }
  assert.equal(foe.alive, false, `still ${foe.hull} hull after ${ticks} ticks`);
  assert.ok(ticks > 30, `it should be seen to burn, not vanish: ${ticks} ticks`);
  assert.deepEqual(kills, [{ id: 2, killerId: 1 }]);
});

test('real tonnage outlasts the fall', () => {
  assert.equal(burnUpShare(36), BURN_UP.share);
  assert.ok(burnUpShare(240) < BURN_UP.share / 3);
  const { state, foe, kernel } = boot();
  foe.mass = 240;
  if (foe.physicsBody) foe.physicsBody.mass = 240;
  throwIt(state, foe);
  for (let i = 0; i < 60; i++) { state.tick++; burnUp(kernel, state, foe, { kind: 'planet_reentry', id: 99 }); }
  assert.equal(foe.alive, true);
  assert.ok(foe.hull < foe.hullMax || foe.shield < foe.shieldMax || foe.armorHp < foe.armorMax);
});
