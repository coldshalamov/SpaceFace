// FAIR START (fh2-x-fair-start): nobody accuses a new pilot of a crash they did not cause.
//
// A fresh New Game installs the background 47-A contract through the live missions owner, the
// contact comes from the real SG-02 rapier-dynamic physics owner (its causal actor and pre-solve
// closing speed), and blame, grace and heat are read by the live collision, law and heat systems.
//   * The story-installed 47-A job is not a job the pilot took: the opening grace holds.
//   * A hauler that drifts into a parked, towing pilot is nobody's ram: no heat packet, no
//     incident, no "Rammed ..." suspicion line, in the opening or after it.
//   * A pilot who drives into a parked hauler still rams it, and the law prices it after the opening.
//
// Run: node --test test/fair-start.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';
import { factions } from '../src/systems/factions.js';
import { missions, CONTRACT_47A_B0_TAG } from '../src/systems/missions.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { openingHostileQuiet, openingContactGrace, STORY_INSTALLED_MISSION_SOURCE } from '../src/onboarding/openingQuiet.js';
import { suspicionLineText } from '../src/ui/wantedReason.js';
import { applyFeatureConfigToMaps, PRODUCTION_FEATURES, restoreFeatureMaps, snapshotFeatureMaps } from '../src/data/featureFlags.js';

const SECTOR = 'sector_helios_prime';
const OPENING = () => ({ active: true, finished: false, currentBeat: 0, beatDoneAt: {} });
const AFTER_DOCK = () => ({ active: false, finished: true, currentBeat: 4, beatDoneAt: { rope: 5, raider: 10, dock: 20, ticket: 25 } });

async function boot(t, { onboarding = OPENING(), towing = true, pilotVel = 0, pelicanVel = -40 } = {}) {
  const previous = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(previous));
  const sim = createSimulation({
    seed: 4747, bus: createBus(),
    runtimeConfig: { profileId: 'production', features: PRODUCTION_FEATURES },
    systems: [physics, combat, collisionConsequences, lawSecurity, heat, factions, missions],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.world.currentSectorId = SECTOR;
  const pilot = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, collides: true, isPlayer: true,
    vel: { x: pilotVel, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200, mass: 16,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 10, mass: 16, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = pilot.id;
  state.player.heat = 0;
  state.onboarding = onboarding;
  // New Game: the live missions owner installs the background 47-A contract.
  sim.registry.get('missions').newGame({ campaign: true });
  // A lawful patrol close enough to witness: only the blame and the grace can spare the pilot.
  sim.spawn({ type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: -140, z: 60 }, hull: 80, hullMax: 80, radius: 8,
    data: { ai: { lawful: true } } });
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.equal(await sim.registry.get('physics').prepareBackend(state), true, 'SG-02 rapier-dynamic owner runs headless');
  t.after(() => sim.dispose());
  const pelican = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 70, z: 0 }, radius: 14, collides: true,
    vel: { x: pelicanVel, z: 0 }, rot: Math.PI, angVel: 0, hull: 120, hullMax: 120, mass: 60, flags: {},
    physicsBody: { schemaVersion: 1, radius: 14, mass: 60, inertiaY: 400, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { shipClass: 'pelican', trafficRole: 'hauler', ai: { archetype: 'fleeing_trader' }, combatProfileId: 'combat_profile_standard_ship' },
  });
  // The pilot is towing: the line's own record sits on the pilot's hull (the rope root the evidence
  // journal names), which used to turn any hauler that touched a towing pilot into the pilot's ram.
  if (towing) recordImpulseProvenance(pilot, { actorId: pilot.id, tag: 'massline', appliedTick: state.tick, magnitude: 400 });
  const run = { sim, state, bus, pilot, pelican, heatPackets: [], incidents: [], impacts: [], damage: [] };
  bus.on('heat:changed', (p) => run.heatPackets.push(p));
  bus.on('law:reportIncidentReceipt', (p) => run.incidents.push(p));
  bus.on('physics:impact', (p) => run.impacts.push(p));
  bus.on('combat:damage', (p) => run.damage.push(p));
  return run;
}

function collide(run, ticks = 90) {
  for (let i = 0; i < ticks; i++) run.sim.step();
  const contact = run.impacts.find((p) => (p.aId === run.pilot.id || p.bId === run.pilot.id)
    && (p.aId === run.pelican.id || p.bId === run.pelican.id));
  assert.ok(contact, 'the hulls really met');
  assert.equal(contact.backend, 'rapier-dynamic', 'the contact comes from the live physics owner');
  return contact;
}

function rammedLines(run) {
  return run.heatPackets.map((p) => suspicionLineText(p, run.state)).filter((line) => /Rammed/.test(line || ''));
}

test('New Game: the story-installed 47-A job does not end the opening grace', async (t) => {
  const run = await boot(t);
  const job = run.state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(job, 'New Game installs the background 47-A contract');
  assert.equal(job.source, STORY_INSTALLED_MISSION_SOURCE, 'the story marks the job it installed');
  assert.equal(openingHostileQuiet(run.state), true, 'no hunters and no hostiles while the pilot has taken no job');
  assert.equal(openingContactGrace(run.state, 'collision'), true, 'a bump in the opening is an accident');
  run.state.missions.active.push({ id: 'm_board', status: 'active', source: null });
  assert.equal(openingHostileQuiet(run.state), false, 'a job the pilot accepts ends the grace');
});

test('opening: a Pelican drifting into a parked, towing pilot raises no heat, files nothing and says no "Rammed"', async (t) => {
  const run = await boot(t);
  const contact = collide(run);
  assert.equal(contact.causalActorId, run.pelican.id, 'physics names the Pelican as the hull that closed');
  assert.deepEqual(run.heatPackets, [], 'no heat packet');
  assert.deepEqual(run.incidents, [], 'no incident');
  assert.deepEqual(rammedLines(run), [], 'no "Rammed Pelican" line');
});

test('after the dock beat the same drift-in is still not the pilot\'s ram', async (t) => {
  const run = await boot(t, { onboarding: AFTER_DOCK() });
  collide(run);
  const blamed = run.damage.filter((p) => p.attackerId === run.pilot.id && p.origin && p.origin.kind === 'collision');
  assert.deepEqual(blamed, [], 'no collision damage packet names the parked pilot as attacker');
  assert.equal(run.heatPackets.filter((p) => p.rammed === true).length, 0, 'no rammed heat packet');
  assert.deepEqual(rammedLines(run), []);
  assert.deepEqual(run.incidents, []);
});

test('after the dock beat a pilot who drives into a parked hauler still rams it', async (t) => {
  const run = await boot(t, { onboarding: AFTER_DOCK(), towing: false, pilotVel: 40, pelicanVel: 0 });
  const contact = collide(run);
  assert.equal(contact.causalActorId, run.pilot.id, 'physics names the pilot as the hull that closed');
  assert.ok(contact.preSolveClosingSpeed >= 18, 'at ram speed');
  assert.ok(run.damage.some((p) => p.attackerId === run.pilot.id && p.origin && p.origin.kind === 'collision'),
    'the ram names the pilot');
  assert.ok(run.heatPackets.some((p) => p.rammed === true), 'the heat ledger prices the ram');
});

test('a save from before the fair start keeps its grace: the cold-start job is restamped on load', async (t) => {
  const run = await boot(t);
  const owner = run.sim.registry.get('missions');
  const saved = JSON.parse(JSON.stringify(owner.serialize()));
  const row = saved.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  delete row.source; // the old save shape
  row.source = null;
  owner.deserialize(saved);
  const restored = run.state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  assert.equal(restored.source, STORY_INSTALLED_MISSION_SOURCE);
  assert.equal(openingHostileQuiet(run.state), true);
});
