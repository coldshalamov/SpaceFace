// FAIR START (fh2-x-fair-start): nobody accuses a new pilot of a crash they did not cause.
//
// A fresh New Game installs the background 47-A contract through the live missions owner, the
// contact comes from the real SG-02 rapier-dynamic physics owner (its causal actor and pre-solve
// closing speed), and blame, grace and heat are read by the live collision, law and heat systems.
//   * The story-installed 47-A job is not a job the pilot took: the opening grace holds.
//   * A hauler that drifts into a parked, towing pilot is nobody's ram: no heat packet, no
//     incident, no "Rammed ..." suspicion line, in the opening or after it. In the opening the bump
//     keys no radio at all: the floor carries one voice (Kessler's), so a hail it would hold back
//     would only be a squelch with no words. The hauler apologises on comms instead, once.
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
import { scenarioRuntime } from '../src/systems/scenarioRuntime.js';
import { traffic, openingYieldFor } from '../src/systems/traffic.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { openingCourse } from '../src/systems/workerCourse.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { openingHostileQuiet, openingContactGrace, STORY_INSTALLED_MISSION_SOURCE } from '../src/onboarding/openingQuiet.js';
import { suspicionLineText } from '../src/ui/wantedReason.js';
import { readFileSync } from 'node:fs';

const SECTOR = 'sector_helios_prime';
const OPENING = () => ({ active: true, finished: false, currentBeat: 0, beatDoneAt: {} });
const AFTER_DOCK = () => ({ active: false, finished: true, currentBeat: 4, beatDoneAt: { rope: 5, raider: 10, dock: 20, ticket: 25 } });

async function boot(t, { onboarding = OPENING(), towing = true, pilotVel = 0, pelicanVel = -40 } = {}) {
  const sim = createSimulation({
    seed: 4747, bus: createBus(),
    runtimeConfig: { profileId: 'production' },
    systems: [physics, combat, collisionConsequences, lawSecurity, heat, factions, missions, traffic],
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
    data: { combatProfileId: 'combat_profile_standard_ship', defId: 'ship_kestrel' },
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
  const run = { sim, state, bus, pilot, pelican, heatPackets: [], incidents: [], impacts: [], damage: [], comms: [], radio: [] };
  bus.on('comms:popup', (p) => run.comms.push(p));
  bus.on('barkDirector:voice', (p) => run.radio.push(p));
  bus.on('heat:changed', (p) => run.heatPackets.push(p));
  bus.on('law:reportIncidentReceipt', (p) => run.incidents.push(p));
  bus.on('physics:impact', (p) => run.impacts.push(p));
  bus.on('combat:damage', (p) => run.damage.push({ ...p }));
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
  // The opening floor admits only Kessler's teaching and danger (voiceArbiter tutorialProtect):
  // the bump keys no radio voice. The one thing on the band is the hauler's apology.
  assert.deepEqual(run.comms.map((p) => [p.sender, p.text]),
    [['Harbour traffic', 'Sorry Hitch, my fault.']], 'the bump apologises once on comms');
  assert.deepEqual(run.radio, [], 'the bump keys no radio voice');
});

test('opening: the apologising hull says sorry once, and a second bump says nothing more', async (t) => {
  const run = await boot(t);
  collide(run);
  const apologies = () => run.comms.filter((p) => p.id.startsWith('opening-sorry:'));
  assert.equal(apologies().length, 1, 'the drift-in emits exactly one apology');
  assert.equal(apologies()[0].sender, 'Harbour traffic');
  assert.equal(apologies()[0].text, 'Sorry Hitch, my fault.');
  const impactsBefore = run.impacts.length;
  // The first contact leaves the hulls overlapped with no fresh impact event, and the native
  // bodies own their velocities from here: send the same hull clear of the parked pilot on
  // its body and back in for a genuine second bump.
  const sg02 = run.sim.registry.get('physics')._sg02;
  const pelicanBody = sg02.records.get(run.pelican.id)?.body;
  const pilotBody = sg02.records.get(run.pilot.id)?.body;
  assert.ok(pelicanBody && pilotBody, 'both hulls ride native bodies');
  pilotBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
  pelicanBody.setLinvel({ x: 40, y: 0, z: 0 }, true);
  for (let i = 0; i < 600 && run.pelican.pos.x - run.pilot.pos.x < 50; i++) run.sim.step();
  pelicanBody.setLinvel({ x: -40, y: 0, z: 0 }, true);
  for (let i = 0; i < 600 && run.impacts.length === impactsBefore; i++) run.sim.step();
  assert.ok(run.impacts.length > impactsBefore, 'the same hull really bumps the pilot again');
  assert.equal(apologies().length, 1, 'a second bump by the same hull emits no second apology');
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

test('after the dock beat a rock the pilot threw into a hauler is still the pilot\'s hit', async (t) => {
  const run = await boot(t, { onboarding: AFTER_DOCK(), towing: false, pelicanVel: 0 });
  const rock = run.sim.spawn({
    type: 'asteroid', pos: { x: 70, z: 110 }, radius: 12, collides: true, vel: { x: 0, z: -70 }, rot: 0, angVel: 0,
    hull: 240, hullMax: 240, mass: 220, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 220, inertiaY: 900, dynamic: true, ccd: true, material: 'asteroid', revision: 0 },
    data: { typeId: 'ast_rock' },
  });
  // The rope root the evidence journal names on a thrown body: the pilot is its actor.
  recordImpulseProvenance(rock, { actorId: run.pilot.id, tag: 'massline', appliedTick: run.state.tick, magnitude: 4000 });
  for (let i = 0; i < 90; i++) run.sim.step();
  const contact = run.impacts.find((p) => (p.aId === rock.id || p.bId === rock.id)
    && (p.aId === run.pelican.id || p.bId === run.pelican.id));
  assert.ok(contact, 'the rock really met the hauler');
  assert.ok(run.damage.some((p) => p.targetId === run.pelican.id && p.attackerId === run.pilot.id),
    'thrown mass keeps the pilot as the attacker: blame follows the throw');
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

function bootScenario() {
  const contract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
  const sim = createSimulation({
    seed: 47, bus: createBus(), systems: [scenarioRuntime],
    helpers: { scenarioContract: contract, scenarioContractPath: 'src/data/scenarios/47a.scenario.json', scenarioContractHash: 'fair-start' },
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, data: {} });
  state.playerId = pilot.id;
  const lines = [];
  bus.on('scenario:dialogueLine', (p) => lines.push(p.text));
  const kessler = () => lines.filter((text) => /pulse is the job|Rope it|Scavengers/.test(text));
  return { sim, state, bus, pilot, lines, kessler };
}

test('47-A speaks on the beat it describes, not on the clock: undock, first rope, first tow', () => {
  const run = bootScenario();
  try {
    // A pilot who sits still through the old 75 s of timed lines hears nothing from the job.
    for (let i = 0; i < 90 * 60; i += 30) { run.state.simTime = i / 60; run.sim.registry.get('scenarioRuntime').update(1 / 60, run.state); }
    assert.deepEqual(run.kessler(), [], 'no Kessler line over the opening while the pilot sits still');
    // The tutorial's first rope is not the job's: the job speaks after the pilot leaves Helios.
    run.bus.emit('tether:attached', { actorId: run.pilot.id, targetId: 99 });
    run.bus.emit('tether:strain', { ratio: 0.0001 });
    assert.deepEqual(run.kessler(), []);
    // The station's Launch lands while the sim is still held for the dock; the line speaks on the
    // first flight tick after it.
    run.state.mode = 'paused';
    run.bus.emit('dock:undocked', { stationId: 'station_helios' });
    assert.deepEqual(run.kessler(), [], 'held while the dock pause is still on');
    run.state.mode = 'flight';
    run.sim.registry.get('scenarioRuntime').update(1 / 60, run.state);
    assert.deepEqual(run.kessler(), ['Hitch, that pulse is the job. Tag the sealed mass. Do not open it.']);
    run.bus.emit('tether:strain', { ratio: 0.0001 });
    run.bus.emit('dock:undocked', { stationId: 'station_helios' });
    assert.equal(run.kessler().length, 1, 'each line waits for its own beat, in order, once');
    run.bus.emit('tether:attached', { actorId: 4242, targetId: 99 });
    assert.equal(run.kessler().length, 1, 'somebody else\'s rope is not the pilot\'s');
    run.bus.emit('tether:attached', { actorId: run.pilot.id, targetId: 99 });
    assert.equal(run.kessler().at(-1), 'Rope it. If the gauge lies, trust the strain.', 'the F verb is Rope');
    run.bus.emit('tether:strain', { ratio: 0.0002 });
    assert.match(run.kessler().at(-1), /^Scavengers are shadowing the wreck/);
    // The spoken set rides the save: a reload never repeats a line.
    const saved = JSON.parse(JSON.stringify(run.sim.registry.get('scenarioRuntime').serialize()));
    run.sim.registry.get('scenarioRuntime').deserialize(saved);
    run.bus.emit('dock:undocked', {});
    run.bus.emit('tether:attached', { actorId: run.pilot.id, targetId: 99 });
    run.bus.emit('tether:strain', { ratio: 0.0003 });
    assert.equal(run.kessler().length, 3);
  } finally { run.sim.dispose(); }
});

test('harbour traffic gives the new pilot the lane: it steers round, and stops when the pilot is close ahead', () => {
  const pilot = { pos: { x: 0, z: 0 }, radius: 10 };
  const hull = (x, z, rot) => ({ pos: { x, z }, rot, radius: 14 });
  const far = openingYieldFor(hull(-220, 0, 0), pilot);
  assert.equal(far.brake, false, 'far ahead: steer off the line');
  assert.ok(far.thrust > 0 && far.aim !== 0, 'turned off the route, still moving');
  const near = openingYieldFor(hull(-80, 0, 0), pilot);
  assert.deepEqual([near.brake, near.thrust], [true, 0], 'close ahead: stand on the brakes');
  const left = openingYieldFor(hull(-200, -30, 0), pilot);
  assert.equal(left.strafe, -1, 'it strafes away from the side the pilot is on');
  assert.equal(openingYieldFor(hull(-200, 120, 0), pilot), null, 'a hull whose lane misses the pilot flies on');
  assert.equal(openingYieldFor(hull(60, 0, 0), pilot), null, 'a hull past the pilot flies on');
});

test('a ship on a job goes round the new pilot: close by, no contact, then back on its way', () => {
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 14, data: {} };
  // The tanker's real starts on seeds 2718 and 11, the same lane the other way, and a fast patrol.
  for (const [x, z, aim, pace] of [[127, -86, 2.543, 24], [114, -96, 2.543, 24], [-127, 86, 2.543 - Math.PI, 24], [380, 10, Math.PI, 73]]) {
    const hull = { id: 2, type: 'ship', alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 14, rot: aim, data: { jobId: 'job' } };
    const rock = { id: 3, type: 'asteroid', alive: true, pos: { x: 42, z: 40 }, radius: 18, data: {} };
    const state = { playerId: 1, entities: new Map([[1, pilot], [2, hull], [3, rock]]), simTime: 5, settings: {},
      onboarding: { ...OPENING(), openingCast: { rock: 3 } } };
    const end = { x: x + Math.cos(aim) * 2000, z: z + Math.sin(aim) * 2000 };
    let near = Infinity, rockNear = Infinity;
    for (let i = 0; i < 60 * 1500 / pace; i++) {
      const route = Math.atan2(end.z - hull.pos.z, end.x - hull.pos.x);
      npcJobsRuntime._writeIntent.call({ state, helpers: {} }, hull, 0, 0.2, false, route);
      // It turns at under a radian a second, and its way follows the nose half a second behind.
      const turn = hull.data.intent.aimAngle - hull.rot;
      hull.rot += Math.max(-0.015, Math.min(0.015, Math.atan2(Math.sin(turn), Math.cos(turn))));
      hull.vel.x += (Math.cos(hull.rot) * pace - hull.vel.x) / 30;
      hull.vel.z += (Math.sin(hull.rot) * pace - hull.vel.z) / 30;
      hull.pos.x += hull.vel.x / 60; hull.pos.z += hull.vel.z / 60;
      near = Math.min(near, Math.hypot(hull.pos.x, hull.pos.z) - hull.radius - pilot.radius);
      rockNear = Math.min(rockNear, Math.hypot(hull.pos.x - rock.pos.x, hull.pos.z - rock.pos.z) - hull.radius - rock.radius);
    }
    assert.ok(rockNear > 5, `it leaves the lesson's rock alone: ${rockNear.toFixed(1)} from ${x}, ${z}`);
    assert.ok(near > 15 && near < 90, `passes in sight and clear: ${near.toFixed(1)} from ${x}, ${z}`);
    assert.ok(Math.hypot(hull.pos.x - end.x, hull.pos.z - end.z) < 700, 'it is still on its way');
    hull.pos = { x, z };
    state.onboarding = AFTER_DOCK();
    assert.equal(openingCourse(state, hull, aim), aim, 'after the opening it flies its own line');
  }
});

test('the yield is the opening\'s and the harbour\'s only, flown by the traffic owner', async (t) => {
  const run = await boot(t, { pelicanVel: 0 });
  const owner = run.sim.registry.get('traffic');
  run.pelican.pos = { x: -200, z: 0 };
  run.pelican.rot = 0;
  const helios = { id: 777, type: 'station', alive: true, pos: { x: 300, z: 0 }, radius: 60, data: { stationId: 'station_helios' } };
  const rec = { id: run.pelican.id, role: 'hauler' };
  assert.equal(owner._yieldToOpeningPilot(run.pelican, rec, [helios], run.state, run.pilot), true, 'inside the harbour, in the opening: yield');
  assert.equal(run.pelican.data.intent.moveZ, 0.5);
  assert.equal(owner._yieldToOpeningPilot(run.pelican, rec, [{ ...helios, pos: { x: 90000, z: 0 } }], run.state, run.pilot), false,
    'outside any harbour the lane is ordinary');
  run.pelican.pos = { x: -80, z: 0 };
  assert.equal(owner._yieldToOpeningPilot(run.pelican, rec, [helios], run.state, run.pilot), true);
  assert.equal(run.pelican.data.intent.brake, true, 'close ahead it holds');
  run.state.onboarding = AFTER_DOCK();
  assert.equal(owner._yieldToOpeningPilot(run.pelican, rec, [helios], run.state, run.pilot), false, 'after the opening, ordinary traffic');
  assert.equal(run.pelican.data.intent.brake, false, 'the hull leaves the yield without its brake');
  assert.equal(run.pelican.data.openingYieldBrake, undefined);
});
