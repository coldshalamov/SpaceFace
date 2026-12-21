// R412: tickFoldAberrant must not scan the full entityList for a scar every
// tick while the fold is pre-clear. The gate is now record-owned:
// `rec.foldCleared || rec.scarId != null`. tickScar keeps its own
// `live(...) || findRole(...)` discovery, so a cleared (or scarId-bearing)
// record still finds its scar through the roster when needed.
//
// Creation trace backing the gate (src/systems/foldAberrant.js):
// - The only `role: 'scar'` spawn in src is spawnScar (:271), which sets
//   `siteRec(state).scarId = ent.id` (:282) on the success path.
// - spawnScar's only callers run cleared-only: materializeFoldAberrant
//   (:807, inside `if (rec.foldCleared)`) and noteFoldAberrantKilled
//   (:874, after `rec.foldCleared = true` at :866). spawnScar's
//   already-existing early return (:250) therefore runs only with
//   foldCleared already set, so returning without setting scarId is safe.
// - tickScar's discovery sets `rec.scarId = scar.id` (:742).
// So pre-clear with scarId == null, no production path has created a scar
// that needs ticking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLD, foldPhase } from '../src/data/foldAberrant.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { tickFoldAberrant } from '../src/systems/foldAberrant.js';

function makeState(simTime = 3) {
  return {
    meta: { seed: 7 },
    simTime,
    tick: 1,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    world: {
      currentSectorId: FOLD.sectorId,
      sectorContents: { [FOLD.sectorId]: { dressing: [] } },
    },
  };
}

function makeWorld(state) {
  return {
    state,
    helpers: {
      spawnEntity: (spec) => {
        const e = {
          ...spec,
          alive: true,
          pos: { x: spec.pos.x, y: 0, z: spec.pos.z },
          vel: { x: (spec.vel && spec.vel.x) || 0, y: 0, z: (spec.vel && spec.vel.z) || 0 },
          data: spec.data,
        };
        e.id = state.entities.size + 10;
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
      removeEntity: (id) => {
        const e = state.entities.get(id);
        if (e) e.alive = false;
      },
    },
    bus: { emit: () => {} },
  };
}

function recOf(state) {
  return ensureAlienEcologyState(state).machineSites[FOLD.siteId];
}

// Player 40 units east of the scar, moving east at 30 (above scarFlipSpeed
// 20, inside scarRadius 70). A ticked scar zeroes its own vel, stamps its
// phase, and flips the player's radial velocity toward 3 (30 - 60 * 0.45).
function addPlayer(state, scarX, scarZ) {
  const p = {
    id: state.playerId,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: scarX + 40, z: scarZ },
    vel: { x: 30, z: 0 },
    mass: 80,
    hull: 280,
    hullMax: 280,
    radius: 8,
    data: {},
  };
  state.entities.set(p.id, p);
  state.entityList.push(p);
  return p;
}

function addScar(state, id, x, z) {
  const scar = {
    id,
    type: 'drone',
    team: 2,
    alive: true,
    pos: { x, y: 0, z },
    vel: { x: 5, y: 0, z: 7 },
    radius: 14,
    mass: 40,
    hull: 1,
    hullMax: 1,
    collides: false,
    physicsBody: false,
    data: {
      foldAberrant: {
        role: 'scar',
        siteId: FOLD.siteId,
        phase: 0.999,
        anchorX: x,
        anchorZ: z,
        nextFlipAt: 0,
      },
    },
  };
  state.entities.set(id, scar);
  state.entityList.push(scar);
  return scar;
}

function assertScarUnticked(state, scar, player) {
  assert.equal(scar.data.foldAberrant.phase, 0.999, 'scar phase untouched');
  assert.equal(scar.vel.x, 5, 'scar vel.x untouched');
  assert.equal(scar.vel.z, 7, 'scar vel.z untouched');
  assert.equal(scar.data.foldAberrant.nextFlipAt, 0, 'no flip cooldown stamped');
  assert.equal(player.vel.x, 30, 'player vel.x untouched');
  assert.equal(player.vel.z, 0, 'player vel.z untouched');
  assert.ok(recOf(state).scarId == null, 'record scarId stays null (no discovery)');
}

function assertScarTicked(state, scar, player) {
  assert.equal(scar.data.foldAberrant.phase, foldPhase(state.simTime), 'scar phase stamped');
  assert.equal(scar.vel.x, 0, 'scar vel.x zeroed');
  assert.equal(scar.vel.z, 0, 'scar vel.z zeroed');
  assert.equal(scar.data.foldAberrant.nextFlipAt, state.simTime + 8, 'flip cooldown stamped');
  assert.ok(Math.abs(player.vel.x - 3) < 1e-9, `player radial flipped, got ${player.vel.x}`);
  assert.equal(player.vel.z, 0, 'player vel.z untouched');
}

test('pre-clear with no owned scar: a stray scar-typed entity is not ticked or discovered', () => {
  const state = makeState(3);
  const world = makeWorld(state);
  const player = addPlayer(state, 0, 0);
  const scar = addScar(state, 42, 0, 0);
  // No body, foldCleared unset, scarId unset: no production scar can exist.
  tickFoldAberrant(world, 1 / 60);
  assertScarUnticked(state, scar, player);
});

test('cleared with scarId: the owned scar ticks as before', () => {
  const state = makeState(3);
  const world = makeWorld(state);
  const player = addPlayer(state, 0, 0);
  const scar = addScar(state, 42, 0, 0);
  const rec = ensureAlienEcologyState(state).machineSites;
  rec[FOLD.siteId] = { foldCleared: true, scarId: scar.id };
  tickFoldAberrant(world, 1 / 60);
  assertScarTicked(state, scar, player);
  assert.equal(recOf(state).scarId, scar.id);
});

test('pre-clear with scarId set: the scarId disjunct alone still ticks the scar', () => {
  const state = makeState(3);
  const world = makeWorld(state);
  const player = addPlayer(state, 0, 0);
  const scar = addScar(state, 42, 0, 0);
  const rec = ensureAlienEcologyState(state).machineSites;
  rec[FOLD.siteId] = { scarId: scar.id };
  tickFoldAberrant(world, 1 / 60);
  assertScarTicked(state, scar, player);
  assert.equal(recOf(state).scarId, scar.id);
});

test('cleared with scarId null: tickScar roster discovery still finds the scar', () => {
  const state = makeState(3);
  const world = makeWorld(state);
  const player = addPlayer(state, 0, 0);
  const scar = addScar(state, 42, 0, 0);
  const rec = ensureAlienEcologyState(state).machineSites;
  rec[FOLD.siteId] = { foldCleared: true, scarId: null };
  tickFoldAberrant(world, 1 / 60);
  assertScarTicked(state, scar, player);
  assert.equal(recOf(state).scarId, scar.id, 'discovery rebinds scarId');
});
