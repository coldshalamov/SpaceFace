// What a ship hit by the pilot's bow does next: it leaves as fast as it was hit, it is his, and what comes off it
// goes the way of the blow. Real physics, ordinary keys.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { resolveCollisionLaw } from '../src/combat/impulseKernel.js';
import { PHYSICAL_BREAKUP_LAW } from '../src/systems/hullFracture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { haul } from '../src/systems/haul.js';
import { mining } from '../src/systems/mining.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';

const speed = b => Math.hypot(b.vel.x, b.vel.z);

/** The pilot flies up +X with boost held; `bodies` are [kind, x, z, friend?] and sit still, engines and guns off. */
async function charge(t, { hull, swarm = false, from = 330, bodies, seconds = 2 }) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, flightV3, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, haul, mining] });
  const { state, registry, bus } = sim, system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', controlScheme: 'pilot' });
  if (swarm) {
    state.player.combatProfile = 'crucible';
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  }
  const pilot = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, player: state.player,
    fittings: fittingsFromDefaultModules(hull, NEW_GAME_STARTERS.find(s => s.shipId === hull)?.fittedModules || []) }));
  pilot.vel.x = from;
  state.playerId = pilot.id;
  state.bounds = null;
  const ships = bodies.map(([kind, x, z, friend]) => {
    let spec = makeEnemySpawnSpec(kind, 1, { x, z });
    spec.vel = { x: 0, z: 0 };
    spec.data.weapons = [];
    if (friend) { spec.team = 3; spec.data.ai = null; }
    else spec.data.ai = { hostileTeams: [0], forcePlayerTarget: true, huntPlayer: true };
    if (swarm && !friend) spec = applySwarmFeelSpec(Object.assign(spec, { data: { ...spec.data, runCohort: 'survival', runWave: 1 } }), kind, swarmFeel(state));
    return sim.spawn(spec);
  });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const out = { state, pilot, ships, kills: [], hits: [], pieces: [], mostLive: 0, first: null, after: [] };
  bus.on('entity:killed', p => { if (p.type === 'ship' || p.victimClass === 'ship') out.kills.push(p); });
  bus.on('combat:collisionConsequence', p => out.hits.push(p));
  bus.on('entity:spawned', ({ entity: e }) => { if (e?.type === 'wreck') out.pieces.push({ e, life: e.occupantGeneration, at: state.tick }); });
  const send = code => registry.get('input').ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => null));
  send('KeyW');
  send('ShiftLeft');
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(SIM_DT);
    if (out.hits.some(h => h.otherId === pilot.id)) {
      out.first ??= speed(ships[0]);
      out.after.push(speed(pilot));
    }
    for (const p of out.pieces) if (state.tick - p.at === 3 && p.e.alive !== false && p.e.occupantGeneration === p.life) {
      p.course = Math.atan2(p.e.vel.z, p.e.vel.x) * 180 / Math.PI;
      p.speed = speed(p.e);
    }
    out.mostLive = Math.max(out.mostLive, out.pieces.filter(p => p.e.alive !== false && p.e.occupantGeneration === p.life
      && (p.e.data.collisionTearOff || p.e.data.fracturePiece)).length);
  }
  return out;
}

for (const swarm of [false, true]) {
  const mode = swarm ? 'Swarm' : 'Adventure';
  test(`a 60 t ship struck at speed is away in the same step, and the pilot pays for one blow (${mode})`, async t => {
    // Lighter than the Reaver, so no blade throws it: this is the bare hit.
    const g = await charge(t, { hull: 'ship_kestrel', swarm, from: 390, bodies: [['reaver_pirate', 160, 0]], seconds: 1 });
    const blow = g.hits.find(h => h.otherId === g.pilot.id);
    assert.ok(blow.feelDeltaV > 380, `met at ${blow.feelDeltaV}`);
    assert.ok(g.first > 200, `it left at ${g.first}`);
    // The old limit left it in the way, and the second meeting cost the pilot again.
    assert.ok(g.after[3] >= g.after[0], `the pilot kept ${g.after}`);
  });

  test(`what the struck ship goes on to kill is the pilot's, once each, and so is its own end (${mode})`, async t => {
    const g = await charge(t, { hull: 'ship_kestrel', swarm, from: 390,
      bodies: [['reaver_pirate', 160, 0], ['wasp_swarmer', 260, 0], ['wasp_swarmer', 340, 4]], seconds: 2 });
    const ids = g.ships.map(s => s.id), dead = g.kills.filter(k => ids.includes(k.id));
    assert.equal(dead.length, 3);
    assert.equal(new Set(dead.map(k => k.id)).size, 3, 'nobody is counted twice');
    for (const k of dead) assert.equal(k.killerId, g.pilot.id);
  });
}

test('pieces go the way of the blow, and never more of them than the limit', async t => {
  for (const hull of ['ship_ironback', 'ship_atlas']) {
    const g = await charge(t, { hull, from: 390, seconds: 1,
      bodies: Array.from({ length: 5 }, (_, i) => ['reaver_pirate', 160 + i * 55, 0]) });
    const flown = g.pieces.filter(p => p.course !== undefined && p.speed > 60);
    assert.ok(flown.length >= 4, `${hull}: ${flown.length} pieces`);
    const along = flown.filter(p => Math.abs(p.course) <= 35).length;
    assert.ok(along / flown.length > 0.7, `${hull}: ${along} of ${flown.length} within 35 degrees`);
    assert.ok(g.mostLive <= PHYSICAL_BREAKUP_LAW.livePieceCap, `${g.mostLive} at once`);
  }
});

test('a ship that breaks on the plow is thrown like one that does not', async t => {
  const g = await charge(t, { hull: 'ship_atlas', from: 390, bodies: [['reaver_pirate', 160, 0]], seconds: 0.8 });
  assert.equal(g.ships[0].alive, false);
  const main = g.pieces.filter(p => p.speed !== undefined);
  assert.ok(main.length >= 2);
  for (const p of main) assert.ok(p.speed > 380, `a piece leaves at ${p.speed}`);
});

test('a rammed ship that lands on a merchant is an accident: a scrape, no kill and nobody to blame', async t => {
  const g = await charge(t, { hull: 'ship_hornet', from: 300, bodies: [['reaver_pirate', 160, 0], ['reaver_pirate', 240, 0, true]], seconds: 1.5 });
  const [struck, merchant] = g.ships;
  const hit = g.hits.find(h => h.targetId === merchant.id && h.otherId === struck.id);
  assert.ok(hit, 'it did land on the merchant');
  assert.equal(hit.uncaused, true);
  assert.equal(hit.targetKilled, false);
  assert.ok(hit.hullDamage <= 0.15 * hit.targetHullMax + 1e-6, `it cost ${hit.hullDamage}`);
});

test('weight above 150 t counts, for the pilot only, and never makes a blow weaker', () => {
  const ram = (otherMass, mass, closingSpeed, fullWeight) => resolveCollisionLaw({
    closingSpeed, solverDeltaV: 40, mass, otherMass, surface: 'craft', fullWeight }).damage;
  assert.ok(ram(200, 60, 400, true) > 1.5 * ram(120, 60, 400, true), 'an Atlas hits harder than a Mule');
  for (const mass of [16, 60, 70, 180, 400]) for (const v of [100, 199, 200, 300, 500]) {
    assert.ok(ram(200, mass, v, true) >= ram(200, mass, v, false), `${mass} t at ${v}`);
  }
  assert.equal(ram(200, 60, 199, true), ram(200, 60, 199, false), 'a slow shove is as before');
});
