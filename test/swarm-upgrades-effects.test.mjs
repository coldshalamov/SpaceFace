// META-01: what the five lasting upgrades do to a ship, measured in the running systems.
// Every launch goes the way a player's does: the saved profile, the door's request, the new-game
// request, the simulation's own preparation, then flight. Limits have a floor and a ceiling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { MAGNET_RANGE, playerPickupMagnetRange } from '../src/systems/mining.js';
import { SWARM_TAP_RECORD_KIND } from '../src/data/swarmMods.js';
import { SWARM_RANK_PLATING_ID, SWARM_RANK_RAPID_ID } from '../src/data/swarmRanks.js';
import { SWARM_UPGRADES } from '../src/data/swarmUpgrades.js';
import { crucibleHullSetupFor, requestCrucibleRun, buildSwarmAgainRequest, swarmResumeSetup } from '../src/ui/crucibleLaunch.js';
import { applyPreparedCrucibleSetup } from '../src/ui/sandbox/sandboxSetup.js';
import {
  buyCrucibleUpgrade, dailySeedForDateKey, emptyCrucibleProfile, loadCrucibleMeta, resetCrucibleMetaForTests,
  saveCrucibleMeta,
} from '../src/systems/survivalRecords.js';
import { normalizeSwarmResume } from '../src/systems/crucibleProfile.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';

await preloadBattleCore();

const DT = 1 / 60;
const SEED = 4242;
const FULL = Object.fromEntries(SWARM_UPGRADES.map((row) => [row.id, row.costs.length]));

function between(value, low, high, what) {
  assert.ok(value >= low && value <= high, `${what}: ${value} must be ${low} to ${high}`);
}

/** A saved pilot who has bought these steps at the listed prices. */
function own(steps = {}) {
  resetCrucibleMetaForTests();
  const profile = emptyCrucibleProfile();
  profile.scrap.earned = 1_000_000;
  for (const [id, count] of Object.entries(steps)) {
    profile.scrap.paid[id] = SWARM_UPGRADES.find((row) => row.id === id).costs.slice(0, count);
  }
  assert.ok(saveCrucibleMeta(profile));
}

function launch(extras = {}, seed = SEED) {
  const sent = [];
  const setup = { ...crucibleHullSetupFor({ hullId: 'ship_kestrel', seed }).value, ...extras };
  assert.equal(requestCrucibleRun({ emit: (name, payload) => sent.push({ name, payload }) }, setup, 'swarm'), true);
  // What crosses to the simulation is plain data.
  return structuredClone(sent.find((event) => event.name === 'game:new').payload.crucibleSetup);
}

function prepare(carried) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: carried.seed });
  const { state, bus } = runtime;
  state.mode = 'loading';
  state.ui.screenStack = [];
  const hullId = carried.survivalSetup.hullId;
  runtime.getSystem('ships').buyShip({ defId: hullId, setActive: true, grant: true });
  const player = runtime.spawn(makeShipEntitySpec(hullId, { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } }));
  state.playerId = player.id;
  const prepared = applyPreparedCrucibleSetup(
    { state, bus, registry: { get: (name) => runtime.getSystem(name) }, helpers: runtime.getHelpers() }, carried);
  assert.equal(prepared.ok, true, prepared.reason);
  return { runtime, state, bus, player: state.entities.get(state.playerId) };
}

function fly(carried) {
  const h = prepare(carried);
  h.state.mode = 'flight';
  h.bus.emit('run:loadoutReady', {});
  for (let tick = 0; tick < 900 && h.state.run.phase !== 'active'; tick += 1) {
    if (h.state.run.phase === 'wave_intro') h.bus.emit('run:waveIntroComplete', {});
    h.runtime.step(DT);
  }
  assert.equal(h.state.run.phase, 'active');
  h.runtime.step(DT);
  h.player = h.state.entities.get(h.state.playerId);
  return h;
}

function withShip(steps, use, extras) {
  own(steps);
  const h = fly(launch(extras));
  try { return use(h); } finally { h.runtime.dispose(); }
}

const elites = (h) => h.runtime.getSystem('swarmElites').update(DT, h.state);
const tap = (h, offerId) => h.bus.emit('run:modifierRecordRequested', {
  record: { kind: SWARM_TAP_RECORD_KIND, offerId, wave: 1 }, wave: 1,
});

/** Hold the trigger for a minute of the weapons system's own time and count the shots. */
function shotsPerMinute(h) {
  const weapons = h.runtime.getSystem('weapons');
  let shots = 0;
  const off = h.bus.on('combat:fire', (p) => { if (p.ownerId === h.player.id) shots += 1; });
  h.state.input.fire = true;
  for (let i = 0; i < 3600; i += 1) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.player.cap = h.player.capMax;
    weapons.update(DT, h.state);
  }
  h.state.input.fire = false;
  if (typeof off === 'function') off();
  return shots;
}

/** Cast through the held action and read when the power is ready again. */
function wait(h, action, kind) {
  const fields = h.runtime.getSystem('fields');
  h.state.simTime += 60;
  h.player.cap = h.player.capMax;
  h.state.input.actions[action] = true;
  fields.update(DT, h.state);
  const ready = h.state.fields.cooldowns[kind];
  assert.ok(ready > h.state.simTime, `${kind} was cast`);
  return ready - h.state.simTime;
}

function mended(h) {
  h.player.hull = h.player.hullMax * 0.4;
  const before = h.player.hull;
  const cell = h.runtime.spawn({
    type: 'pickup', alive: true, pos: { ...h.player.pos }, vel: { x: 0, z: 0 }, radius: 5,
    data: { kind: 'swarm_repair', amount: 1, swarmRepair: true },
  });
  h.bus.emit('pickup:collected', { pickupId: cell.id, collectorId: h.player.id });
  return (h.player.hull - before) / h.player.hullMax;
}

test('Thicker Hull: a step is a few bolts on the Hitch, the full set a third more hull', () => {
  const hull = (steps) => withShip({ hull: steps }, (h) => {
    assert.equal(h.player.hull, h.player.hullMax, 'the ship launches whole');
    return { max: h.player.hullMax, own: h.player.data.derived.hullMax };
  });
  const none = hull(0);
  assert.equal(none.max, none.own, 'no steps, no change');
  between(hull(1).max - none.max, 20, 30, 'one step');
  between(hull(6).max / none.max, 1.30, 1.40, 'the full set');
});

test('Thicker Hull survives a refit, another ship, Plating and Glass Cannon in either order', () => {
  const steps = { hull: 6 };
  const expected = (h, cards = 0, scale = 1) => {
    const base = h.player.data.derived.hullMax;
    return (base + Math.round(base * 0.36) + cards) * scale;
  };
  withShip(steps, (h) => {
    const ships = h.runtime.getSystem('ships');
    const fittings = ships.ownedShip().fittings.slice();
    const empty = fittings.findIndex((id, i) => !id && i > 0);
    const bare = h.player.hullMax;
    fittings[empty] = 'mod_hull_patch_kit_s';
    h.player.hull = h.player.hullMax / 2;
    ships.recomputeEntity(h.player.id, fittings);
    elites(h);
    assert.ok(h.player.hullMax > bare, 'the fitted plate counts');
    assert.equal(h.player.hullMax, expected(h));
    fittings[empty] = null;
    ships.recomputeEntity(h.player.id, fittings);
    elites(h);
    assert.equal(h.player.hullMax, bare, 'and comes off cleanly');
    between(h.player.hull / h.player.hullMax, 0.45, 0.55, 'a refit does not mend the ship');

    // Another ship gets its own third, not the first ship's.
    const first = h.player.data.derived.hullMax;
    assert.ok(ships.buyShip({ defId: 'ship_bastion', setActive: true, grant: true }));
    h.player = h.state.entities.get(h.state.playerId);
    assert.equal(h.player.data.defId, 'ship_bastion');
    elites(h);
    elites(h);
    assert.ok(h.player.data.derived.hullMax > first);
    assert.equal(h.player.hullMax, expected(h));
  });
  const ordered = (acts) => withShip(steps, (h) => {
    for (const act of acts) { act(h); elites(h); elites(h); }
    return h.player.hullMax;
  });
  const glass = (h) => tap(h, 'glass_cannon');
  const plating = (h) => h.state.run.pilot.nodes.push(SWARM_RANK_PLATING_ID);
  const one = ordered([glass, plating]);
  assert.equal(one, ordered([plating, glass]));
  withShip(steps, (h) => assert.equal(one, expected(h, 40, 0.5)));
});

test('Faster Guns: shots really leave the gun sooner, and the step adds to Rapid Fire', () => {
  const shots = (steps, cards = 0) => withShip({ guns: steps }, (h) => {
    for (let i = 0; i < cards; i += 1) h.state.run.pilot.nodes.push(SWARM_RANK_RAPID_ID);
    return shotsPerMinute(h);
  });
  const none = shots(0);
  assert.ok(none >= 200, `enough shots to judge (${none})`);
  between(shots(1) / none, 1.05, 1.07, 'one step');
  between(shots(6) / none, 1.30, 1.40, 'the full set');
  between(shots(6, 1) / none, 1.44, 1.52, 'one card on top adds, it does not multiply');
});

test('Faster Powers: Pull and Shove come back sooner', () => {
  const waits = (steps) => withShip({ powers: steps }, (h) => [
    wait(h, 'deployWell', 'well'), wait(h, 'deployRepulsor', 'repulsor'),
  ]);
  const [pull, shove] = waits(0);
  between(pull, 5.99, 6.01, 'Pull today');
  between(shove, 4.99, 5.01, 'Shove today');
  between(waits(1)[0], 5.4, 5.6, 'one step');
  const full = waits(4);
  between(full[0], 3.9, 4.3, 'Pull at full');
  between(full[1], 3.3, 3.5, 'Shove at full');
});

test('Repair Magnet: a cell mends more and is caught from farther away', () => {
  const at = (steps) => withShip({ repair: steps }, (h) => [
    mended(h), playerPickupMagnetRange(h.state, h.player),
  ]);
  const none = at(0), one = at(1), full = at(4);
  between(none[0], 0.215, 0.225, 'today');
  between(one[0], 0.245, 0.255, 'one step');
  between(full[0], 0.30, 0.36, 'the full set');
  assert.deepEqual([none[1], one[1], full[1]], [MAGNET_RANGE, MAGNET_RANGE + 60, MAGNET_RANGE + 240]);
});

/** Clear round 1 by its own seam and take every card dealt in the first break. */
function firstBreak(h) {
  let hands = 0;
  h.bus.on('run:pilotOffered', () => { hands += 1; });
  h.bus.emit('swarm:waveCleared', { wave: 1 });
  h.bus.emit('run:awardRequested', { xp: 0, credits: 0, reason: 'test' });
  const session = h.runtime.getSystem('runSession');
  if (h.state.run.phase === 'active') session.transition({ expectedPhase: 'active', nextPhase: 'cleanup' });
  if (h.state.run.phase === 'cleanup') session.transition({ expectedPhase: 'cleanup', nextPhase: 'draft' });
  assert.equal(h.state.run.phase, 'draft');
  for (let i = 0; i < 6 && h.state.run.pilot.offer; i += 1) session.choosePilotCard(h.state, 0);
  return hands;
}

test('Extra Card: one more hand at the first break, and never again on a resumed run', () => {
  const hands = (steps, banked) => withShip(steps, (h) => {
    assert.equal(h.state.run.pilot.banked, steps.card ? 1 : 0);
    // The round's own level-up pick.
    h.state.run.pilot.banked += banked;
    const dealt = firstBreak(h);
    return [dealt, h.state.run.pilot.nodes.length];
  });
  assert.deepEqual(hands({}, 1), [1, 1]);
  assert.deepEqual(hands({ card: 1 }, 1), [2, 2]);
  assert.deepEqual(hands({}, 3), [1, 1], 'spare picks still wait for later breaks');
  assert.deepEqual(hands({ card: 1 }, 3), [2, 2]);

  own({ card: 1 });
  const slot = resumeRow({ pilot: { points: {}, nodes: [], banked: 0 }, telemetry: { upgrades: { card: 1 } } });
  const h = prepare(launchResume(slot));
  assert.equal(h.state.run.pilot.banked, 0);
  assert.equal(h.state.run.telemetry.upgrades.card, 1);
  h.runtime.dispose();
});

test('Extra Card is handed back when the run turns into a Circuit', () => {
  own({ card: 1 });
  const h = prepare(launch());
  const session = h.runtime.getSystem('runSession');
  // An ordinary launch flies straight into round 1. The Circuit is offered at the armory before it.
  h.bus.emit('game:exitToMenu', { source: 'test' });
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core', upgrades: { card: 1 } });
  session.transition({ expectedPhase: 'loadout', nextPhase: 'draft' });
  assert.equal(h.state.run.pilot.offer, null, 'nothing is dealt before round 1');
  assert.equal(h.state.run.pilot.banked, 1);
  let answer = null;
  h.bus.on('run:circuitChoiceApplied', (p) => { answer = p; });
  h.bus.emit('run:circuitChoiceRequested', { offerId: 'circuit_start_w0_r1' });
  assert.equal(answer?.accepted, true, answer?.reason);
  assert.equal(h.state.run.pilot.banked, 0);
  h.state.run.wave = 1;
  h.state.run.pilot.banked = 1; // the round's own pick
  for (const [expectedPhase, nextPhase] of [['draft', 'wave_intro'], ['wave_intro', 'active']]) session.transition({ expectedPhase, nextPhase });
  assert.equal(firstBreak(h), 1);
  h.runtime.dispose();
});

function resumeRow(run = {}, extras = {}) {
  const row = normalizeSwarmResume({
    schemaVersion: 1, wave: 4, seed: SEED, arenaId: 'helios_core', ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] },
    run: { wave: 3, block: 0, act: 0, xp: 0, level: 1, score: 0, credits: 50, telemetry: {}, ...run },
    ...extras,
  });
  assert.ok(row, 'the slot can be resumed');
  return row;
}

function launchResume(row) {
  const setup = swarmResumeSetup(row);
  const sent = [];
  assert.equal(requestCrucibleRun({ emit: (name, payload) => sent.push({ name, payload }) }, setup, 'swarm'), true);
  return structuredClone(sent.find((event) => event.name === 'game:new').payload.crucibleSetup);
}

function stamped(carried) {
  const h = prepare(carried);
  const { upgrades, plainShip } = h.state.run.telemetry;
  h.runtime.dispose();
  return { upgrades: upgrades ?? null, plain: plainShip === true };
}

test('runs compared with other pilots fly plain; every other run flies upgraded', () => {
  own(FULL);
  const on = { upgrades: FULL, plain: false }, off = { upgrades: null, plain: true };
  const dateKey = '2026-12-30';
  assert.deepEqual(stamped(launch()), on);
  assert.deepEqual(stamped(launch({ swarmStake: 'exhibition', swarmThreats: ['thick_pack'] })), on);
  assert.deepEqual(stamped(launch({ challengeMutators: ['no_reroll'] })), on, "the pilot's own rule");
  assert.deepEqual(stamped(launch({ pastedCode: true })), off);
  assert.deepEqual(stamped(launch({ practice: true })), off);
  assert.deepEqual(stamped(launch({ dailyDateKey: dateKey }, dailySeedForDateKey(dateKey))), off);
  assert.deepEqual(stamped(launch({ weeklyMutatorId: 'weapons_cold', challengeMutators: ['weapons_cold'] })), off);
  assert.deepEqual(stamped(launch({ ghostHash: 77 })), off);
  // Again after a pasted code is a new seed of the pilot's own.
  launch({ pastedCode: true });
  assert.equal(buildSwarmAgainRequest().setup.pastedCode, undefined);
});

test('a plain ship and the Circuit measure exactly like a ship with no upgrades', () => {
  const figures = (h) => [h.player.hullMax, wait(h, 'deployWell', 'well'), mended(h),
    playerPickupMagnetRange(h.state, h.player), shotsPerMinute(h)];
  const bare = withShip({}, figures);
  assert.deepEqual(withShip(FULL, figures, { pastedCode: true }), bare);
  assert.deepEqual(withShip(FULL, (h) => {
    h.state.run.telemetry.circuit = { status: 'running' };
    elites(h);
    return figures(h);
  }), bare, 'steps stop counting the moment a Circuit starts');
});

test('a resumed run uses the steps owned now, and a plain run stays plain', () => {
  own({ hull: 2 });
  const resumed = (run, extras) => stamped(launchResume(resumeRow(run, extras)));
  assert.deepEqual(resumed({ telemetry: { upgrades: { hull: 1, guns: 6 } } }), { upgrades: { hull: 2 }, plain: false });
  assert.deepEqual(resumed({}), { upgrades: { hull: 2 }, plain: false }, 'an ordinary run from before the update');
  const off = { upgrades: null, plain: true };
  assert.deepEqual(resumed({ telemetry: { plainShip: true } }), off);
  assert.deepEqual(resumed({ telemetry: { ghostHash: 77 } }), off);
  assert.deepEqual(resumed({ arenaMutators: ['weapons_cold'] }), off, 'an old weekly run is known by its rule');
  assert.deepEqual(resumed({ arenaMutators: ['weapons_cold'], telemetry: { upgrades: {} } }).plain, false,
    'the same rule picked by the pilot is not');
  assert.deepEqual(resumed({}, { practice: true }), off);
});

test('buy, then Play again at once: the new step is on the ship though the simulation has an old profile', () => {
  own({ guns: 1 });
  launch();
  assert.equal(buyCrucibleUpgrade('guns').ok, true);
  const again = buildSwarmAgainRequest();
  const carried = launch({ ...again.setup });
  own({}); // the simulation's own copy has not caught up
  assert.deepEqual(stamped(carried).upgrades, { guns: 2 });
});

test('the same seed and the same steps fly the same run twice', () => {
  const trace = () => withShip({ hull: 3, guns: 2, card: 1 }, (h) => {
    h.state.input.fire = true;
    for (let i = 0; i < 240; i += 1) h.runtime.step(DT);
    const { retireToken, ...run } = h.state.run;
    return JSON.stringify([run, h.state.entityList.map((e) => [e.type, e.pos, e.vel, e.hull])]);
  });
  assert.equal(trace(), trace());
});

test('a finished run files how many steps it flew with, outside the record rules', () => {
  const row = (steps, extras) => withShip(steps, (h) => {
    h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'destroyed' });
    h.runtime.step(DT);
    return loadCrucibleMeta().history.at(-1);
  }, extras);
  const flown = row({ hull: 6, guns: 3 });
  const plain = row({});
  assert.equal(flown.upgradeSteps, 9);
  assert.equal(plain.upgradeSteps, undefined);
  assert.deepEqual(flown.recordRules, plain.recordRules, 'old bests stay comparable');
  assert.equal(row({ hull: 6 }, { pastedCode: true }).upgradeSteps, undefined);
});
