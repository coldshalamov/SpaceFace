// The run's dare, watched and answered: the real survivalAnnounce (which owns the watch) on a bus,
// fed the events the game emits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { KILN_DARE_LINES, SWARM_DARE_BY_ID } from '../src/data/swarmDares.js';
import { masteryFeatById } from '../src/data/achievements.js';
import { installAchievements, resetAchievementsForTests } from '../src/systems/achievements.js';
import { SWARM_MASTERY_STAMPS } from '../src/systems/swarmJuice.js';
import { dareIsWatched } from '../src/systems/swarmDares.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { crucibleHullSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';

function boot(dare) {
  const state = createGameState(7);
  const bus = createBus();
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  Object.assign(state.run, { phase: 'draft', arenaId: 'helios_core', wave: 3 });
  state.run.telemetry = dare ? { swarmTerms: { dare } } : {};
  state.playerId = 1;
  survivalAnnounce.init({ state, bus, helpers: {} });
  survivalDraft.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const heard = [];
  bus.on('swarm:dareBroken', (p) => heard.push(['broken', p.dareId, p.missed === true]));
  bus.on('swarm:dareKept', (p) => heard.push(['kept', p.dareId]));
  const said = [];
  bus.on('voice:say', (p) => { if (p.id === 'kiln:dare') said.push(p.text); });
  bus.emit('run:started', {});
  const facts = (wave, more = {}) => bus.emit('swarm:roundFacts', { wave, facts: { gunKills: 0, ordnanceKills: 0, killOrder: [], ...more } });
  const breath = () => bus.emit('run:transitioned', { phase: 'draft', previousPhase: 'cleanup' });
  return { state, bus, heard, said, facts, breath };
}

test('No guns: the pilot’s shot breaks it, an enemy’s does not, and Kiln says so at the break', () => {
  const h = boot('no_guns');
  h.bus.emit('combat:fire', { ownerId: 2 });
  assert.equal(h.heard.length, 0);
  h.bus.emit('combat:fire', { ownerId: 1 });
  h.bus.emit('combat:fire', { ownerId: 1 });
  assert.deepEqual(h.heard, [['broken', 'no_guns', false]]);
  assert.equal(h.said.length, 0, 'nothing is said over the fight');
  h.breath();
  h.breath();
  assert.equal(h.said.length, 1);
  assert.ok(KILN_DARE_LINES.broke.includes(h.said[0]));
});

test('a kept dare is paid at its round; a short count is a miss', () => {
  const quiet = boot('quiet_five');
  quiet.facts(5);
  quiet.breath();
  assert.deepEqual(quiet.heard, [['kept', 'quiet_five']]);
  assert.deepEqual(quiet.said, [KILN_DARE_LINES.kept]);
  const freight = boot('freight_five');
  freight.facts(9, { freightKills: 3 });
  freight.facts(10, { freightKills: 1 });
  assert.deepEqual(freight.heard, [['broken', 'freight_five', true]]);
});

test('a resumed run goes on counting, and a settled dare stays settled', () => {
  const h = boot('freight_five');
  h.facts(6, { freightKills: 3 });
  h.state.run.telemetry = structuredClone(h.state.run.telemetry);
  h.bus.emit('run:started', {});
  h.facts(10, { freightKills: 2 });
  assert.deepEqual(h.heard, [['kept', 'freight_five']]);
  h.state.run.telemetry = structuredClone(h.state.run.telemetry);
  h.bus.emit('run:started', {});
  h.facts(10, { freightKills: 9 });
  assert.equal(h.heard.length, 1);
});

test('a kept dare pays its mark: stamped once, saved, and named for Run Over', (t) => {
  const h = boot('quiet_five');
  resetAchievementsForTests();
  t.after(resetAchievementsForTests);
  installAchievements({ bus: h.bus, state: h.state, storage: null, shell: null, voice: false });
  const feats = [];
  h.bus.on('feat:earned', (p) => feats.push(p.id));
  h.facts(5);
  assert.deepEqual(feats, ['dare_quiet_five']);
  assert.equal(masteryFeatById(feats[0]).name, 'Five without firing');
  assert.equal(SWARM_MASTERY_STAMPS[feats[0]].text, 'FIVE WITHOUT FIRING');
});

test('one tap allows one, no repeats breaks on two of a branch, no dare says nothing', () => {
  const tap = boot('one_tap');
  tap.bus.emit('swarm:floorPadBought', { kind: 'crate' });
  tap.bus.emit('swarm:floorPadBought', { kind: 'tap' });
  assert.equal(tap.heard.length, 0);
  tap.bus.emit('swarm:floorPadBought', { kind: 'tap' });
  assert.equal(tap.heard.length, 1);
  const cards = boot('no_repeats');
  for (const branch of [null, null, 'gunner']) cards.bus.emit('run:pilotCardChosen', { branch });
  assert.equal(cards.heard.length, 0);
  cards.bus.emit('run:pilotCardChosen', { branch: 'gunner' });
  assert.equal(cards.heard.length, 1);
  const none = boot(null);
  none.bus.emit('combat:fire', { ownerId: 1 });
  none.facts(10);
  assert.equal(none.heard.length, 0);
});

test('only dares this build can judge are offered', () => {
  assert.equal(dareIsWatched(SWARM_DARE_BY_ID.no_guns), true);
  assert.equal(dareIsWatched(SWARM_DARE_BY_ID.mule_thirty), true);
  assert.equal(dareIsWatched(SWARM_DARE_BY_ID.sling_three), false);
  assert.equal(dareIsWatched(SWARM_DARE_BY_ID.fast_lane), false);
});

test('the dare off the slip reaches the run the real launch begins, where the watch arms it', () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  try {
    const { state, bus } = runtime;
    state.mode = 'loading'; state.ui.screenStack = [];
    const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: 4242 }).value;
    runtime.getSystem('ships').buyShip({ defId: setup.hullId, setActive: true, grant: true });
    state.playerId = runtime.spawn(makeShipEntitySpec(setup.hullId,
      { isPlayer: true, player: state.player, pos: { x: 0, z: 0 } })).id;
    const broken = [];
    bus.on('swarm:dareBroken', (p) => broken.push(p.dareId));
    applySandboxSetup({ state, bus, registry: { get: (name) => runtime.getSystem(name) }, helpers: runtime.getHelpers() },
      crucibleLaunchConfig(setup, 'swarm', { swarmTerms: { dare: 'no_guns' } }));
    assert.deepEqual(state.run.telemetry.swarmTerms, { dare: 'no_guns' });
    bus.emit('combat:fire', { ownerId: state.playerId });
    assert.deepEqual(broken, ['no_guns']);
  } finally { runtime.dispose(); }
});
