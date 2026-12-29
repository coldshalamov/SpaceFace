// PRI-11b — each Brood family's first course wave fields exactly one member first, beside
// the piece of the room that beats it (the recipe's one geometric check); the family's
// remaining share follows on that member's death or at its ceiling. A room that cannot
// satisfy the recipe gets the ordinary arrival — never a stall, never moved scenery.
//
// Drives the REAL wave owner and the REAL arena (with the real Brood engine) on a real
// seed — the same room() fixture swarm-opening-first-three drives — so the arrivals
// asserted here are the same materialization path the game runs, not a stub of it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { resetSwarmPressureState } from '../src/data/swarmMode.js';
import { swarmBroodPlan, swarmBroodPopulation } from '../src/data/swarmBrood.js';
const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 7;

// One wave's live room: a real swarm run state, the real wave owner, the real arena
// and its real Brood engine — the wavePlanned/waveStarted pair the phase machine
// emits, scripted straight onto the bus.
function room(seed = SEED, wave = 1, { retireToken = 1 } = {}) {
  resetSwarmPressureState();
  const state = createGameState(seed);
  state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { wave, phase: 'active', retireToken, arenaId: ARENA, arenaMutators: [] },
  );
  state.mode = 'flight';
  const bus = createBus();
  const events = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => { events.push({ event, payload }); emit(event, payload); };
  const player = {
    id: state.nextEntityId++, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, rot: 0, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id, p && p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = {
        ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...(spec.pos || { x: 0, z: 0 }) }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  };
  const waveSys = Object.create(survivalWave);
  const ctx = {
    state,
    bus,
    helpers,
    registry: { get: (name) => (name === 'survivalWave' ? waveSys : null) },
  };
  waveSys.init(ctx);
  const arena = Object.create(swarmArena);
  arena.init(ctx);
  return { state, bus, helpers, events, budget, player, waveSys, arena, ctx };
}

function beginWave(h, wave = h.state.run.wave, seed = h.state.run.seed, plan = null) {
  const resolved = plan || planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  assert.ok(resolved && resolved.ok !== false, `wave ${wave} plans clean`);
  h.bus.emit('run:wavePlanned', { wave, plan: resolved });
  h.bus.emit('run:waveStarted', { wave });
  return resolved;
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.arena.update();
    h.waveSys.update();
  }
}

function engine(h) {
  return h.arena && h.arena._brood;
}

// Live brood count for one family — a real buffer read, the renderer's own view.
function aliveOf(h, familyId) {
  const b = engine(h).census().body;
  let n = 0;
  for (let i = 0; i < b.alive.length; i++) {
    if (b.alive[i] && b.liveFamilyId[b.family[i]] === familyId) n++;
  }
  return n;
}

// A real solid body in the room — the same entity shape the arena's own debris and the
// physics authority's normalization read: authored radius/mass, a material that is not a
// ghost, a velocity the still-body filter can measure.
function anchor(h, { x, z, radius = 6, mass = 40, material = 'rock', dynamic = true,
  debris = false, type = 'asteroid' } = {}) {
  const entity = {
    id: h.state.nextEntityId++, type, alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius, mass,
    physicsBody: { schemaVersion: 1, dynamic, radius, mass, material },
    data: debris ? { swarmArenaDebris: true, terrainAnchor: true } : {},
  };
  h.state.entities.set(entity.id, entity);
  h.state.entityList.push(entity);
  return entity;
}

function debutPos(h) {
  const d = engine(h).census().debut;
  if (!d) return null;
  const b = engine(h).census().body;
  return { x: b.px[d.slot], z: b.pz[d.slot] };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// ---------------------------------------------------------------------------
// first appearance: one member, its recipe satisfied, the rest of the family held
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// the held share follows — on the member's death, or at the family's ceiling
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// honest rooms: unsatisfiable geometry falls back; later rounds keep no debut
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// determinism and the population law
// ---------------------------------------------------------------------------

