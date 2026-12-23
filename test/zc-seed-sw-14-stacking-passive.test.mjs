// SEED-SW-14, retired by fh2-feel-swarm-curve-06: the Bench's stacking passive shelf
// (plated_hull copies on the run ledger) is gone. Plating is a ranked hand card now — the
// weld reads the pilot node count, and the shelf sells no passive row. This file pins the
// replacement: no passive offer, and each Plating rank welds its plate exactly once.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RANK_PLATING_HULL } from '../src/data/swarmRanks.js';
import { fields } from '../src/systems/fields.js';
import { runSession } from '../src/systems/runSession.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { swarmElites } from '../src/systems/swarmElites.js';

const SEED = 4242;
const ARENA = 'helios_core';
// The per-rank grant is the ranked card's authored number — the pin follows it, never a second copy.
const PER_RANK = SWARM_RANK_PLATING_HULL;

function makeHarness() {
  const state = createGameState(SEED);
  const raw = createBus();
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { raw.emit(event, payload); },
  };
  const helpers = {
    spawnBudget: makeBudgetApi(state),
    combatPhysics: { applyImpulse() { return true; } },
    routeCombatDamage() { return { ok: true }; },
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? state.nextEntityId++, alive: true, collides: true,
        flags: {}, data: { ...(spec.data || {}) },
        pos: { ...(spec.pos || {}) }, vel: { ...(spec.vel || {}) },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const systems = {};
  const registry = { get: (name) => systems[name] || null };
  const ctx = { state, bus, helpers, registry };
  systems.ships = { fitModule() { return true; }, unfitModule() { return true; }, moduleFitBlocker() { return null; }, grantModule(s) { return s; }, setActiveShip() { return true; } };
  systems.fields = fields;
  systems.swarmArena = swarmArena;
  systems.survivalDraft = survivalDraft;
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  fields.init(ctx);
  survivalDraft.init(ctx);
  swarmArena.init(ctx);
  swarmElites.init(ctx);
  survivalArena.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 20, hull: 200, hullMax: 200, rot: 0, data: { runCohort: 'survival' },
  });
  state.playerId = player.id;
  return { state, bus, helpers, player };
}

function openDraft(h, wave = 5, credits = 5000) {
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  h.bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0 });
  h.state.run.wave = 10;
  h.state.run.phase = 'refit';
  h.bus.emit('run:transitioned', { phase: 'refit', wave: 10 });
  h.state.run.credits = credits;
  return survivalDraft.currentOffers();
}

test('SW-14 retired: the shelf sells no passive, and Plating ranks weld once each', () => {
  const h = makeHarness();
  const offers = openDraft(h);
  assert.ok(!offers.some((r) => r.id === 'passive_plated_hull' || r.service === 'passive'),
    'the passive shelf is gone from the Bench');
  const baseHull = h.player.hullMax;

  // The effect host welds the rank record on the arena tick: one rank, one plate.
  h.state.run.pilot = h.state.run.pilot || { points: {}, nodes: [], banked: 0, offer: null };
  h.state.run.pilot.nodes = [...(h.state.run.pilot.nodes || []), 'juggernaut_plating'];
  h.state.run.phase = 'active';
  h.state.mode = 'flight';
  swarmElites.update(1 / 60);
  assert.equal(h.player.hullMax, baseHull + PER_RANK, 'one Plating rank, one plate of hull');

  h.state.run.pilot.nodes.push('juggernaut_plating');
  swarmElites.update(1 / 60);
  assert.equal(h.player.hullMax, baseHull + PER_RANK * 2, 'the second rank welds a second plate');
  swarmElites.update(1 / 60);
  assert.equal(h.player.hullMax, baseHull + PER_RANK * 2, 'the weld holds steady, never double-applies');
  assert.ok(h.player.hull <= h.player.hullMax, 'the hull never reads above its plated frame');
  assert.ok(!h.state.run.modifiers.some((r) => r.kind === 'swarm_passive'),
    'no passive copy was ever written to the run ledger');
});
