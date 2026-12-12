// fh2-floor-lifeline — the floor REPAIR RACK: a hurt pilot can risk a repair run.
// Fixed berth on the exposed outside line, public price, finite stock per round,
// paid from the Scrap purse through the ordinary fly-through till. Never a pity heal:
// crossing at full hull or at an empty rack charges nothing and heals nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { runSession as runSessionProto } from '../src/systems/runSession.js';
import { ships as shipsProto, buildSlotList } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';
import {
  SWARM_FLOOR_REPAIR_PRICE,
  SWARM_FLOOR_REPAIR_PER_ROUND,
  SWARM_FLOOR_ARM_REQUEST,
  swarmFloorPadQuote,
  swarmFloorPlanFor,
} from '../src/data/swarmFloor.js';
import { swarmRepairAmount } from '../src/systems/swarmSupply.js';
import { foundryHallFieldSpot, planFoundryHall } from '../src/data/foundryHall.js';
import { spaceLevelFor } from '../src/data/swarmSpaceLevels.js';

const HORNET_SLOTS = buildSlotList(SHIPS.find((s) => s.id === 'ship_hornet'));

test('every playable arena carries a repair berth on its outside line, clear of the other shops', () => {
  for (const arena of SURVIVAL_ARENAS) {
    const plan = swarmFloorPlanFor(arena.id);
    assert.ok(plan?.repair, `${arena.id} has no repair berth`);
    const { dx, dz } = plan.repair;
    const others = [
      ...plan.wallGuns.map((g) => [g.dx, g.dz]),
      ...plan.wallGuns.filter((g) => g.pedestal).map((g) => [g.pedestal.dx, g.pedestal.dz]),
      ...plan.crateSpots.map((c) => [c.dx, c.dz]),
      [plan.forge.dx, plan.forge.dz],
      ...plan.taps.map((t) => [t.dx, t.dz]),
    ];
    for (const [x, z] of others) {
      assert.ok(Math.hypot(dx - x, dz - z) >= 80, `${arena.id} rack stands ${Math.hypot(dx - x, dz - z).toFixed(0)} WU from another shop`);
    }
    const dist = Math.hypot(dx, dz);
    if (arena.id === 'helios_core') {
      assert.ok(foundryHallFieldSpot(planFoundryHall({ at: { x: 0, z: 0 } }), dx, dz, 14),
        'the Foundry rack stands on the hall floor');
    } else if (arena.id === 'lagrange_crucible' || arena.id === 'cryo_drift') {
      const space = spaceLevelFor(arena.id, { x: 0, z: 0 });
      assert.ok(Math.abs(dx) <= space.halfX && Math.abs(dz) <= space.halfZ,
        `${arena.id} rack stands inside its authored room`);
    } else {
      assert.ok(dist >= 240 && dist <= 350, `${arena.id} rack on the outer fight ring (${dist.toFixed(0)} WU)`);
    }
  }
});

function makeFields() {
  const live = new Map();
  return {
    registerEnvironmental(spec) { live.set(spec.id, spec); return spec; },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, patch) { const row = live.get(id); if (row) Object.assign(row, patch); return row || null; },
    hasExternal(id) { return live.has(id); },
  };
}

/** The live owner stack from swarm-floor.test.mjs: survivalArena hosts the floor
 *  director, runSession is the real Scrap purse, ships is the real fitting owner. */
function boot({ seed = 7, credits = 0, wave = 3 } = {}) {
  const state = createGameState(seed);
  const bus = createBus();
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const fields = makeFields();
  const ships = Object.assign({}, shipsProto);
  const session = Object.assign({}, runSessionProto);
  const ctx = { state, bus, helpers, registry: { get: (n) => n === 'fields' ? fields : n === 'ships' ? ships : null } };
  ships.init(ctx);
  session.init(ctx);
  survivalArena.init(ctx);

  const fittings = Array(HORNET_SLOTS.length).fill(null);
  fittings[0] = 'wpn_pulse_laser_s';
  state.player.ownedShips = [{ defId: 'ship_hornet', fittings }];
  state.player.activeShipIndex = 0;
  const pilot = helpers.spawnEntity({
    type: 'ship', team: 1, mass: 60, radius: 10, hull: 200, hullMax: 200,
    pos: { x: 0, z: -600 }, data: { defId: 'ship_hornet', fittings },
  });
  state.playerId = pilot.id;

  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed });
  run.arenaId = FOUNDRY_ARENA_ID;
  run.wave = wave;
  run.phase = 'active';
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  if (credits > 0) bus.emit('run:awardRequested', { credits, reason: 'test_stake' });

  const events = { bought: [], refused: [], spent: [] };
  bus.on('swarm:floorPadBought', (p) => events.bought.push({ ...p }));
  bus.on('swarm:floorPadRefused', (p) => events.refused.push({ ...p }));
  bus.on('run:spent', (p) => events.spent.push({ ...p }));

  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId: FOUNDRY_ARENA_ID, wave }) });

  const pads = () => state.entityList.filter((e) => e && e.alive !== false && e.data && e.data.swarmFloorPad);
  const rack = () => pads().find((e) => e.data.swarmFloorPad.kind === 'repair') || null;

  // The ordinary route: fly onto the pad, consent to the quoted price, cross it.
  function buy() {
    const pad = rack();
    assert.ok(pad, 'repair rack is armed');
    Object.assign(pilot.pos, pad.pos);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(pad));
    const payload = { pickupId: pad.id, collectorId: state.playerId, kind: pad.data.kind, amount: pad.data.amount, pos: { ...pad.pos } };
    bus.emit('pickup:collected', payload);
    return payload;
  }

  return {
    state, bus, pilot, events, rack, buy,
    destroy() { survivalArena.destroy(); session.destroy(); },
  };
}

test('crossing at full hull charges nothing and heals nothing', () => {
  const h = boot({ credits: 1000 });
  try {
    const before = h.state.run.credits;
    h.buy();
    assert.equal(h.pilot.hull, 200);
    assert.equal(h.state.run.credits, before, 'Scrap purse untouched at full hull');
    assert.equal(h.events.bought.filter((e) => e.kind === 'repair').length, 0);
    assert.equal(h.events.refused.at(-1)?.reason, 'hull_full');
    assert.equal(h.rack().data.swarmFloorPad.stock, SWARM_FLOOR_REPAIR_PER_ROUND, 'no unit spent on a full hull');
  } finally { h.destroy(); }
});

test('a hurt pilot buys the rack dry: price is public, stock is finite, then it stays empty that round', () => {
  const h = boot({ credits: 1000 });
  try {
    const rec = h.rack().data.swarmFloorPad;
    assert.equal(rec.label, `REPAIR RACK · ${SWARM_FLOOR_REPAIR_PRICE} · ${SWARM_FLOOR_REPAIR_PER_ROUND} LEFT`);

    const heal = swarmRepairAmount(200);
    h.pilot.hull = 100;
    const purse0 = h.state.run.credits;
    h.buy();
    assert.equal(h.pilot.hull, 100 + heal, 'one paid top-up of the ordinary repair-cell size');
    assert.equal(h.state.run.credits, purse0 - SWARM_FLOOR_REPAIR_PRICE, 'paid from Scrap through the till');
    assert.equal(h.events.bought.at(-1)?.kind, 'repair');
    assert.equal(h.events.bought.at(-1)?.restored, heal);
    assert.equal(h.rack().data.swarmFloorPad.stock, SWARM_FLOOR_REPAIR_PER_ROUND - 1);

    // Circle back for the final unit.
    h.pilot.hull = 50;
    h.buy();
    assert.equal(h.pilot.hull, 50 + heal);
    assert.equal(h.rack().data.swarmFloorPad.stock, 0);
    assert.equal(h.rack().data.swarmFloorPad.label, 'REPAIR RACK · EMPTY');

    // And again: the rack stays empty for the rest of the round — no charge, no heal.
    h.pilot.hull = 40;
    const purse1 = h.state.run.credits;
    h.buy();
    assert.equal(h.pilot.hull, 40, 'an empty rack never spawns a pity heal');
    assert.equal(h.state.run.credits, purse1);
    assert.equal(h.events.refused.at(-1)?.reason, 'sold_out');
    assert.equal(h.events.bought.filter((e) => e.kind === 'repair').length, SWARM_FLOOR_REPAIR_PER_ROUND);
  } finally { h.destroy(); }
});

test('short of the price the rack refuses and takes nothing', () => {
  const h = boot({ credits: SWARM_FLOOR_REPAIR_PRICE - 1 });
  try {
    h.pilot.hull = 80;
    h.buy();
    assert.equal(h.pilot.hull, 80);
    assert.equal(h.events.refused.at(-1)?.reason, 'insufficient_funds');
    assert.equal(h.events.refused.at(-1)?.missing, 1);
    assert.equal(h.rack().data.swarmFloorPad.stock, SWARM_FLOOR_REPAIR_PER_ROUND);
  } finally { h.destroy(); }
});

test('the next round refills the rack', () => {
  const h = boot({ credits: 5000 });
  try {
    h.pilot.hull = 20;
    h.buy();
    h.pilot.hull = 20;
    h.buy();
    assert.equal(h.rack().data.swarmFloorPad.stock, 0, 'rack dry in round 3');

    h.bus.emit('run:wavePlanned', { wave: 4, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave: 4 }) });
    assert.equal(h.rack().data.swarmFloorPad.stock, SWARM_FLOOR_REPAIR_PER_ROUND, 'round 4 restocks');
    h.pilot.hull = 20;
    h.buy();
    assert.equal(h.pilot.hull, 20 + swarmRepairAmount(200));
  } finally { h.destroy(); }
});
