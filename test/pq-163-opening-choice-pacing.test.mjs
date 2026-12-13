// OPENING-1b — the swing lesson ends on the first real throw of the loose rock.
//
// Drives the REAL onboarding rail over one bus on the rescue proof seed, with the REAL missions,
// lawSecurity and heat systems wired behind it: the rope beat stages its derelict, the swing opens
// behind it, and a single massline throw of the staged rock completes the lesson with no reel and no
// wreck contact.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { RESCUE_PROOF_SEED } from '../src/onboarding/rescueOpening.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';
import { missions as missionsProto } from '../src/systems/missions.js';
import { onboarding } from '../src/systems/onboarding.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';

// ── Minimal DOM stub (the system builds its status panel on the presentation route) ──────
function stubElement() {
  return {
    children: [], style: {}, dataset: {}, textContent: '', innerHTML: '',
    classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
    appendChild() {}, prepend() {}, remove() {},
    setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, removeAttribute() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
  };
}
globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

const SEED = RESCUE_PROOF_SEED;
const HELIOS = 'sector_helios_prime';

// ── Harness: real onboarding + real missions + real law + real heat on one bus ───────────
function makeState() {
  // Base the fixture on the real new-game state (wallet, cargo, settings, ui) so mission
  // acceptance reads the same player shape the live route hands missions.
  const state = createGameState(SEED);
  const player = makeEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
    data: {
      weapons: [{ defId: 'pulse_laser_s', _heat: 0, heatMax: 100 }],
      combat: {}, ai: {},
    },
  });
  player.id = 1;
  state.mode = 'flight';
  state.simTime = 10;
  state.tick = 40;
  state.playerId = 1;
  state.player.hints = {};
  state.player.targetId = null;
  state.player.heat = 0;
  state.player.credits = NEW_GAME.credits; // the live boot applies the starter bank on new game
  state.entities = new Map([[1, player]]);
  state.entityList = [player];
  state.nextEntityId = 10;
  state.nav = {};
  state.combat = { attachments: { byId: {} } };
  state.world.currentSectorId = HELIOS;
  if (!state.world.activeSector) state.world.activeSector = { stations: [], gates: [] };
  state.story = { beatIndex: 0 };
  if (!state.ui) state.ui = {};
  state.ui.dockedStationId = null;
  if (!state.input) state.input = {};
  state.settings.gameplay = Object.assign({}, state.settings.gameplay, { tutorialHints: true });
  return state;
}

function boot() {
  const bus = createBus();
  const state = makeState();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      stampOccupantGeneration(state, entity);
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
    hash32,
    mulberry32,
    voice: { say: () => true },
  };
  const systems = new Map();
  const registry = { get: (name) => systems.get(name) || null };

  const missions = Object.create(missionsProto);
  missions.init({ state, bus, helpers, registry });
  systems.set('missions', missions);

  const law = Object.create(lawSecurity);
  law.init({ state, bus, helpers, registry });
  systems.set('lawSecurity', law);

  const heatSys = Object.create(heat);
  heatSys.init({ state, bus, helpers, registry });
  systems.set('heat', heatSys);

  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers, registry });

  // Helios protection ring owns the opening's jurisdiction: a station_helios entity inside
  // the 1400 wu starter radius is what the real law intake resolves the report against.
  helpers.spawnEntity({
    type: 'station', team: 2, factionId: 'faction_scn',
    pos: { x: 620, z: 140 }, radius: 42,
    data: { stationId: 'station_helios', name: 'Helios Station', dockRadius: 80, factionId: 'faction_scn' },
  });

  return { bus, state, sys, helpers, registry, missions, law, heat: heatSys };
}

// ── Drive helpers (real events, real cadence; the state writes stand in for hands) ───────
// tick advances the sim clock by dt and steps the real onboarding + heat owners.
function tick(h, dt = 0.25) {
  h.state.simTime += dt;
  h.sys.update(dt, h.state);
  h.heat.update(dt, h.state);
}

function settle(h, seconds = 5) { // silence-gate wait, then one beat advance
  tick(h, seconds);
}

function rescueActor(h, slot) {
  const id = h.state.onboarding.rescue && h.state.onboarding.rescue.ids[slot];
  return id == null ? null : h.state.entities.get(id);
}

test('OPENING-1b: the first real throw of the loose rock completes the swing lesson even with no reel or wreck contact', () => {
  const h = boot();
  h.bus.emit('game:started', {});
  tick(h);
  const derelictId = h.sys._derelictId;
  h.state.player.targetId = derelictId;
  h.bus.emit('tether:latched', { targetId: derelictId });
  h.bus.emit('tether:released', { targetId: derelictId });
  tick(h);
  settle(h, 5);
  assert.equal(h.state.onboarding.rescue.current, 'swing', 'the swing is the current lesson');
  const rock = rescueActor(h, 'rock');
  h.bus.emit('massline:throw', { payloadId: rock.id, releaseId: 'first' });
  assert.equal(h.state.onboarding.rescue.beats.swing.state, 'done', 'the throw cleared beat 4');
  assert.equal(h.state.onboarding.firstThrowSeen, true);
});
