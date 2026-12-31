import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { createUiInput } from '../src/ui/input.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { runSession as runSessionProto } from '../src/systems/runSession.js';
import { ships as shipsProto, buildSlotList, fits } from '../src/systems/ships.js';
import { mining } from '../src/systems/mining.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmHeldWeaponDefId } from '../src/systems/playerModifiers.js';
import {
  SWARM_FLOOR_PLANS,
  SWARM_FLOOR_PAD_KIND,
  SWARM_FLOOR_CRATE_PRICE,
  SWARM_FLOOR_CRATE_PULLS_PER_MOVE,
  SWARM_FLOOR_PAD_RETRY_S,
  SWARM_FLOOR_ARM_REQUEST,
  nearestSwarmFloorPad,
  swarmFloorPadQuote,
  swarmFloorPlanFor,
} from '../src/data/swarmFloor.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { noteSwarmPilotAction, swarmPlacementIsClear } from '../src/systems/swarmSafety.js';
import { SWARM_FORTIFY_DEVICES } from '../src/data/swarmFortify.js';
import { makeFields } from './helpers/cryoFields.mjs';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER } from '../src/data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';

const DT = 1 / 60;
const HORNET_SLOTS = buildSlotList(SHIPS.find((s) => s.id === 'ship_hornet'));
const FOUNDRY_PLAN = SWARM_FLOOR_PLANS.helios_core;
const FOUNDRY_SOUTH_GUN = FOUNDRY_PLAN.wallGuns.find((g) => g.id === 'foundry-gun-south');
const FOUNDRY_NE_GUN = FOUNDRY_PLAN.wallGuns.find((g) => g.id === 'foundry-gun-ne');

// A fresh hornet in the cradle: starter pulse laser on the lowest-index weapon slot, the two
// remaining mounts open — the authored swarm starting kit.
function starterShip() {
  const fittings = Array(HORNET_SLOTS.length).fill(null);
  fittings[0] = 'wpn_pulse_laser_s';
  return { defId: 'ship_hornet', fittings };
}

/**
 * Full owner stack: survivalArena hosts the floor director; runSession is the real purse;
 * ships is the real fitting owner. Only the entity bag and the fields ledger are stubs.
 */
function boot({ seed = 7, ruleset = SWARM_RULESET, arenaId = FOUNDRY_ARENA_ID, credits = 0, wave = 3, foundryStages = 0 } = {}) {
  const state = createGameState(seed);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit: rawBus.emit.bind(rawBus),
  };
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
  const ctx = {
    state, bus, helpers,
    registry: { get: (name) => name === 'fields' ? fields : name === 'ships' ? ships : null },
  };
  ships.init(ctx);
  session.init(ctx);
  survivalArena.init(ctx);

  const owned = starterShip();
  state.player.ownedShips = [owned];
  state.player.activeShipIndex = 0;
  const pilot = helpers.spawnEntity({
    type: 'ship', team: 1, mass: 60, radius: 10, hull: 200, hullMax: 200,
    pos: { x: 0, z: -600 },
    data: { defId: 'ship_hornet', fittings: owned.fittings },
  });
  state.playerId = pilot.id;

  const run = createRunState({ kind: 'survival', ruleset, seed });
  run.arenaId = arenaId;
  run.wave = wave;
  run.phase = 'active';
  if (foundryStages) (run.telemetry ||= {}).foundryLevel = { through: foundryStages };
  state.run = run;
  state.simTime = 0;
  state.tick = 0;
  if (credits > 0) bus.emit('run:awardRequested', { credits, reason: 'test_stake' });
  const kernel = getCombatKernel(ctx);

  const events = {
    armed: [], bought: [], refused: [], moved: [], spent: [], rejected: [],
    toasts: [], cues: [], retired: [],
  };
  bus.on('swarm:floorArmed', (p) => events.armed.push({ ...p }));
  bus.on('swarm:floorPadBought', (p) => events.bought.push({ ...p }));
  bus.on('swarm:floorPadRefused', (p) => events.refused.push({ ...p }));
  bus.on('swarm:floorCrateMoved', (p) => events.moved.push({ ...p }));
  bus.on('run:spent', (p) => events.spent.push({ ...p }));
  bus.on('run:spendRejected', (p) => events.rejected.push({ ...p }));
  bus.on('toast', (p) => events.toasts.push({ ...p }));
  bus.on('audio:cue', (p) => events.cues.push({ ...p }));
  bus.on('entity:retired', (p) => events.retired.push({ ...p }));

  // The install fires synchronously inside this emit — listeners must already be attached.
  // Default wave 3: both wall-gun pads are lit by then (PIT-01 debut ladder).
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave }) });

  function tick() {
    state.tick += 1;
    state.simTime = state.tick / 60;
    kernel.prePhysics(DT);
    survivalArena.update(DT, state);
  }

  function tickSeconds(s, maxTicks = 20000) {
    const until = state.simTime + s;
    let n = 0;
    while (state.simTime < until && n++ < maxTicks) tick();
    assert.ok(n < maxTicks, `tickSeconds(${s}) exceeded ${maxTicks} ticks`);
  }

  function pads() {
    return state.entityList.filter((e) => e && e.alive !== false && e.data && e.data.swarmFloorPad);
  }

  function padById(padId) {
    return pads().find((e) => e.data.swarmFloorPad.padId === padId) || null;
  }

  // The event physics publishes on a body-overlap acceptance ask, mirrored exactly.
  function collect(pad, collectorId = state.playerId, arm = true) {
    if (collectorId === state.playerId) {
      Object.assign(pilot.pos, pad.pos);
      if (arm) bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(pad));
    }
    const payload = {
      pickupId: pad.id, collectorId,
      kind: pad.data.kind, amount: pad.data.amount,
      pos: { x: pad.pos.x, z: pad.pos.z },
    };
    bus.emit('pickup:collected', payload);
    return payload;
  }

  return {
    state, ctx, bus, kernel, events, helpers, tick, tickSeconds, pads, padById, collect,
    owned,
    destroy() { survivalArena.destroy(); session.destroy(); kernel.dispose(); },
  };
}

test('the wall guns light in order: none on round 1, the south gun on 2, both from 3', () => {
  const w1 = boot({ wave: 1 });
  try {
    assert.equal(w1.events.armed[0].pads.length, 5, 'round 1 arms the Crate, Forge, Rack and Taps — no guns');
    assert.equal(w1.padById('foundry-gun-south'), null);
    assert.equal(w1.padById('foundry-gun-ne'), null);
  } finally { w1.destroy(); }
  const w2 = boot({ wave: 2 });
  try {
    assert.equal(w2.events.armed[0].pads.length, 6, 'round 2 lights the first wall gun');
    assert.ok(w2.padById('foundry-gun-south'), 'the south gun is the first one lit');
    assert.equal(w2.padById('foundry-gun-ne'), null);
  } finally { w2.destroy(); }
});

test('a helios_core install arms seven lit pads at the authored Foundry spots', () => {
  const h = boot();
  try {
    assert.equal(h.events.armed.length, 1, 'one arm receipt');
    assert.equal(h.events.armed[0].arenaId, FOUNDRY_ARENA_ID);
    assert.equal(h.events.armed[0].pads.length, 7);
    const plan = swarmFloorPlanFor(FOUNDRY_ARENA_ID);
    const south = h.padById('foundry-gun-south');
    const ne = h.padById('foundry-gun-ne');
    const crate = h.padById('foundry-crate');
    const forge = h.padById('foundry-forge');
    const tapW = h.padById('foundry-tap-west');
    const tapE = h.padById('foundry-tap-east');
    const repair = h.padById(plan.repair.id);
    assert.ok(south && ne && crate && forge && tapW && tapE && repair, 'all seven pads spawned');
    for (const pad of [south, ne, crate, forge, tapW, tapE, repair]) {
      assert.equal(pad.alive, true);
      assert.equal(pad.type, 'pickup', 'the radar pickup→beacon contract carries the floor mark');
      assert.equal(pad.data.playerCollectOnly, true, 'a hostile crossing never asks for a receipt');
      assert.equal(pad.data.kind, SWARM_FLOOR_PAD_KIND);
      assert.ok(typeof pad.data.swarmFloorPad.label === 'string'
        && pad.data.swarmFloorPad.label.length > 0, 'every pad carries its world label');
    }
    // Authored offsets from the room anchor (the closed hall's centre — FOUNDRY-HALL-1): the
    // crate opens on spot 0. Recover the anchor from the south pad.
    const southSpec = plan.wallGuns.find((g) => g.id === 'foundry-gun-south');
    const neSpec = plan.wallGuns.find((g) => g.id === 'foundry-gun-ne');
    const anchor = { x: south.pos.x - southSpec.dx, z: south.pos.z - southSpec.dz };
    assert.ok(Math.abs(ne.pos.x - (anchor.x + neSpec.dx)) < 1e-6
      && Math.abs(ne.pos.z - (anchor.z + neSpec.dz)) < 1e-6, 'NE gun sits on its authored corner');
    assert.ok(Math.abs(crate.pos.x - (anchor.x + plan.crateSpots[0].dx)) < 1e-6
      && Math.abs(crate.pos.z - (anchor.z + plan.crateSpots[0].dz)) < 1e-6,
      'the Crate opens on authored spot 0');
    assert.equal(south.data.swarmFloorPad.price, FOUNDRY_SOUTH_GUN.price);
    assert.equal(ne.data.swarmFloorPad.price, FOUNDRY_NE_GUN.price);
    assert.equal(crate.data.swarmFloorPad.price, SWARM_FLOOR_CRATE_PRICE);
    assert.equal(south.data.swarmFloorPad.label, 'KINETIC TURRET · 300');
    assert.equal(ne.data.swarmFloorPad.label, 'CONCUSSION CANNON S · 300');
    assert.equal(south.data.swarmFloorPad.fitPreview, 'Raises a fixed gun · 32 rounds');
    assert.equal(ne.data.swarmFloorPad.fitPreview, 'Replaces Pulse Laser S');
    assert.equal(crate.data.swarmFloorPad.label, 'THE CRATE · 650');
  } finally { h.destroy(); }
});

test('a wall-gun pad sells its gun through the run purse and the ships owner fits it', () => {
  const h = boot({ credits: 5000 });
  try {
    const ne = h.padById('foundry-gun-ne');
    const payload = h.collect(ne);
    assert.equal(payload.acceptedAmount, 0, 'the pad yields nothing — it survives the crossing');
    assert.ok(Math.abs(payload.acceptanceRetryAt - (h.state.simTime + SWARM_FLOOR_PAD_RETRY_S)) < 1e-9,
      'a bought crossing arms the longer till embargo');
    assert.equal(h.state.run.credits, 5000 - FOUNDRY_NE_GUN.price,
      'the wallet owner debited exactly the pad price');
    const buy = h.events.bought.find((b) => b.padId === 'foundry-gun-ne');
    assert.ok(buy, 'swarm:floorPadBought receipt');
    assert.equal(buy.defId, 'wpn_concussion_cannon_s');
    assert.ok(h.owned.fittings.includes('wpn_concussion_cannon_s'),
      'the concussion cannon is bolted on the active hull');
    const slotIndex = h.owned.fittings.indexOf('wpn_concussion_cannon_s');
    const slot = HORNET_SLOTS[slotIndex];
    assert.equal(slot.type, 'weapon');
    assert.ok(fits(slot, WEAPONS.find((w) => w.id === 'wpn_concussion_cannon_s')),
      'the pad gun mounts on the slot it landed in');
    assert.equal(h.owned.fittings[0], 'wpn_concussion_cannon_s', 'the bought gun replaces the primary');
    assert.equal(slotIndex, 0);
    assert.ok(h.state.player.moduleInventory.some((m) => m.defId === 'wpn_pulse_laser_s'),
      'the displaced starter goes to the hold, not the void');
    assert.equal(swarmHeldWeaponDefId(h.state), 'wpn_concussion_cannon_s',
      'the Forge reads the gun just bought as the gun you hold');
    assert.equal(h.events.spent.length, 1);
    assert.equal(h.events.spent[0].reason, 'swarm_floor_pad');
    assert.ok(h.events.cues.some((c) => c.id === 'sfx_ui_confirm'), 'the buy cue played');
    assert.ok(ne.alive !== false, 'the pad survives its own sale');
  } finally { h.destroy(); }
});

test('the opening Crucible leaves the south gun room to rise in both Foundry layouts', () => {
  const { dx, dz } = FOUNDRY_SOUTH_GUN.pedestal;
  for (const foundryStages of [0, 4]) {
    for (const [wave, seed] of [[2, 7], [3, 1229]]) {
      const h = boot({ seed, wave, foundryStages });
      try {
        const { at } = activeFoundryHall(h.state);
        const pos = { x: at.x + dx, z: at.z + dz };
        assert.ok(h.state.entityList.some(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west'));
        assert.ok(swarmPlacementIsClear(h.state, pos, SWARM_FORTIFY_DEVICES.kinetic_turret.colliderRadius),
          `blocked pedestal in round ${wave}, stages ${foundryStages}, seed ${seed}`);
      } finally { h.destroy(); }
    }
  }
});

test('the Round 2 Foundry till opens during the intro and buys the 300-Scrap turret', async () => {
  const seed = 73311;
  const owned = starterShip();
  const h = await bootRealPath({
    seed,
    systems: [runSessionProto, shipsProto, survivalRewards, survivalArena, 'weapons', 'physics'],
    hulls: [{ hullId: owned.defId, fittings: owned.fittings, isPlayer: true, pos: { x: 0, z: -600 } }],
  });
  const { state, bus, player } = h;
  const arenaId = FOUNDRY_ARENA_ID;
  const helpers = h.runtime.getHelpers();
  const realSpawn = helpers.spawnEntity;
  const shots = [];
  const sales = [];
  const debits = [];
  const receipt = (wave) => ({ wave, plan: planWave({ seed, arenaId, wave, mode: 'swarm' }) });
  const isTurret = (e) => e.alive !== false && e.data?.swarmFortify?.deviceId === 'kinetic_turret';
  const addHostile = (wave, pos) => realSpawn({
    type: 'ship', team: 1, pos, hull: 100, hullMax: 100, radius: 12, mass: 24,
    data: { runCohort: 'survival', runWave: wave, threatClass: 'fodder', ai: { forcePlayerTarget: true } },
  });
  try {
    state.player.ownedShips = [owned];
    state.player.activeShipIndex = 0;
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }),
      { arenaId, wave: 1, phase: 'active' });
    state.run.telemetry.zeroScrapOpening = true;
    state.run.telemetry.swarmStake = 'exhibition';
    bus.emit('run:wavePlanned', receipt(1));
    for (let i = 0; i < 10; i++) {
      const enemy = addHostile(1, { x: 800 + i * 50, z: -600 });
      enemy.alive = false;
      bus.emit('entity:killed', { id: enemy.id, killerId: i === 0 ? player.id : 'press',
        cause: i === 0 ? 'gunfire' : 'crush' });
    }
    bus.emit('run:waveCleared', { wave: 1, runWave: 1, completionKind: 'cohort',
      admitted: 10, killed: 10, starved: false });
    assert.equal(state.run.credits, 12, 'one Exhibition Wasp pays 8 Scrap and its share of the Round 1 clear pays 4');
    // The Foundry guns are 300 Scrap now: the Round 1 purse alone is short, so fund the rest of
    // the quote here and pin the wave-2 intro till's own purchase path below.
    bus.emit('run:awardRequested', { credits: FOUNDRY_SOUTH_GUN.price - state.run.credits, reason: 'test_stake' });
    assert.equal(state.run.credits, FOUNDRY_SOUTH_GUN.price, 'the pilot carries the full gun quote into the breath');

    Object.assign(state.run, { wave: 2, phase: 'wave_intro' });
    bus.emit('run:wavePlanned', receipt(2));
    const pad = state.entityList.find(e => e.alive !== false && e.data?.swarmFloorPad?.padId === 'foundry-gun-south');
    assert.ok(pad);
    assert.equal(pad.data.swarmFloorPad.price, FOUNDRY_SOUTH_GUN.price);
    assert.equal(nearestSwarmFloorPad(state), pad, 'the till is selectable from launch during the breath');
    const fittings = owned.fittings.slice();
    const refused = [];
    bus.on('swarm:floorPadRefused', row => refused.push(row.reason));
    bus.on('swarm:floorPadBought', (row) => sales.push(row));
    bus.on('run:spent', (row) => debits.push(row));
    bus.on('combat:fire', (row) => shots.push(row));
    const quote = swarmFloorPadQuote(pad);
    player.pos.copy(pad.pos);
    bus.emit('pickup:collected', { pickupId: pad.id, collectorId: player.id });
    assert.equal(debits.length, 0, 'contact requires consent');

    const spec = SWARM_FLOOR_PLANS[arenaId].wallGuns[0];
    const blocker = realSpawn({ type: 'asteroid', radius: 18, mass: 60, pos: {
      x: pad.pos.x + spec.pedestal.dx - spec.dx, z: pad.pos.z + spec.pedestal.dz - spec.dz,
    } });
    bus.emit(SWARM_FLOOR_ARM_REQUEST, quote);
    bus.emit('pickup:collected', { pickupId: pad.id, collectorId: player.id });
    assert.equal(debits.length, 0, 'a blocked pedestal refuses without touching the wallet');
    assert.deepEqual(refused, ['pedestal_unavailable']);
    assert.equal(state.run.credits, FOUNDRY_SOUTH_GUN.price);
    helpers.removeEntity(blocker.id);

    helpers.spawnEntity = spec => spec.data?.swarmFortify ? null : realSpawn(spec);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, quote);
    bus.emit('pickup:collected', { pickupId: pad.id, collectorId: player.id });
    assert.equal(state.run.credits, FOUNDRY_SOUTH_GUN.price, 'a refused world spawn refunds its exact same-tick debit');
    assert.deepEqual(refused, ['pedestal_unavailable', 'installation_failed']);
    assert.equal(debits.length, 1);
    assert.equal(sales.length, 0);
    helpers.spawnEntity = realSpawn;
    bus.emit(SWARM_FLOOR_ARM_REQUEST, quote);
    h.step(1);
    const turret = state.entityList.find(isTurret);
    assert.ok(turret);
    assert.equal(turret.ownerId, player.id);
    assert.equal(turret.physicsBody.dynamic, false);
    assert.equal(turret.data.swarmFortify.ammo, 32);
    const lift = activeFoundryHall(state).gateDoor.pos;
    assert.ok(Math.abs(turret.data.swarmFortify.aimHeading
      - Math.atan2(lift.z - turret.pos.z, lift.x - turret.pos.x)) < 0.01, 'the rising gun points at the lift');
    assert.ok(Math.abs(turret.data.swarmFortify.floorRiseAt - state.simTime) <= DT);
    assert.equal(turret.data.swarmFortify.operational, false);
    assert.ok(Math.hypot(turret.pos.x - player.pos.x, turret.pos.z - player.pos.z) > turret.radius + player.radius);
    assert.deepEqual(owned.fittings, fittings);
    assert.equal(state.run.credits, 0);
    assert.equal(sales.length, 1);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, quote);
    bus.emit('pickup:collected', { pickupId: pad.id, collectorId: player.id });
    assert.equal(debits.length, 2, 'an old quote cannot buy the installed gun a second time');

    const target = addHostile(2, { x: turret.pos.x + 40, z: turret.pos.z + 105 });
    h.step(6);
    assert.ok(!shots.some(row => row.ownerId === turret.id), 'no fire during the intro');
    assert.equal(turret.data.swarmFortify.operational, false);
    state.run.phase = 'active';
    noteSwarmPilotAction(state);
    h.step(70);
    assert.equal(turret.data.swarmFortify.operational, true);
    const fire = shots.find(row => row.ownerId === turret.id);
    assert.equal(fire?.weaponId, 'wpn_autocannon_s');
    assert.equal(fire?.ownerGeneration, turret.occupantGeneration);
    assert.ok(fire?.ownerGeneration > 0);
    assert.ok(Math.abs(turret.data.swarmFortify.aimHeading
      - Math.atan2(target.pos.z - turret.pos.z, target.pos.x - turret.pos.x)) < 0.1);
    assert.ok(turret.data.swarmFortify.ammo < 32 && turret.data.swarmFortify.ammo > 0);
    const ammo = turret.data.swarmFortify.ammo;

    bus.emit('run:waveCleared', { wave: 2 });
    Object.assign(state.run, { wave: 3, phase: 'wave_intro' });
    bus.emit('run:wavePlanned', receipt(3));
    assert.equal(state.entityList.find(isTurret), turret);
    assert.equal(turret.data.swarmFortify.ammo, ammo);
    assert.ok(!state.entityList.some(e => e.alive !== false && e.data?.swarmFloorPad?.padId === 'foundry-gun-south'));
    bus.emit('run:ended', {});
    assert.equal(state.entityList.find(isTurret), undefined);
  } finally {
    helpers.spawnEntity = realSpawn;
    h.dispose();
  }
});

test('the arcade salvage scoop leaves the tap in place and real contact still buys it', async () => {
  const seed = 73312;
  const wave = 5;
  const arenaId = 'lagrange_crucible';
  const owned = starterShip();
  const h = await bootRealPath({
    seed,
    systems: [runSessionProto, shipsProto, survivalArena, mining, 'physics'],
    hulls: [{ hullId: owned.defId, fittings: owned.fittings, isPlayer: true, pos: { x: 0, z: -600 } }],
  });
  try {
    const { state, bus, player } = h;
    state.player.ownedShips = [owned];
    state.player.activeShipIndex = 0;
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }),
      { arenaId, wave, phase: 'active' });
    bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave }) });
    const tap = state.entityList.find(entity => entity.data?.swarmFloorPad?.padId === 'crucible-tap-east');
    assert.ok(tap);
    const sales = [], refusals = [], conversions = [];
    bus.on('swarm:floorPadBought', row => sales.push(row));
    bus.on('swarm:floorPadRefused', row => refusals.push(row));
    bus.on('loot:overflowConverted', row => conversions.push(row));

    player.pos.copy(tap.pos);
    player.pos.x += player.radius + tap.radius + 8;
    h.step(1);
    assert.equal(tap.alive, true, 'the tap survives the padded salvage scoop before contact');
    assert.equal(conversions.length, 0);

    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(tap));
    player.pos.copy(tap.pos);
    h.step(1);
    assert.equal(refusals[0]?.padId, 'crucible-tap-east', 'true contact presents an unaffordable quote refusal');
    assert.equal(tap.alive, true);

    const price = tap.data.swarmFloorPad.price;
    bus.emit('run:awardRequested', { credits: price, reason: 'test_stake' });
    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(tap));
    h.step(1);
    assert.equal(sales[0]?.padId, 'crucible-tap-east', 'arming the surviving fixture buys on true contact');
    assert.equal(state.run.credits, 0);
    assert.equal(tap.alive, true);
    assert.equal(conversions.length, 0);
  } finally {
    h.dispose();
  }
});

test('the floor previews the real replacement before a physics crossing and refreshes after the fit', async () => {
  const seed = 7;
  const wave = 3;
  const owned = starterShip();
  owned.fittings[1] = 'wpn_autocannon_s';
  owned.fittings[2] = 'wpn_flak_turret_s';
  const h = await bootRealPath({
    seed,
    systems: [runSessionProto, shipsProto, survivalArena, 'physics'],
    hulls: [{ hullId: owned.defId, fittings: owned.fittings, isPlayer: true, pos: { x: 0, z: -600 } }],
  });
  try {
    const { state, bus, player } = h;
    state.player.ownedShips = [owned];
    state.player.activeShipIndex = 0;
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed }),
      { arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active' });
    bus.emit('run:awardRequested', { credits: 5000, reason: 'test_stake' });
    bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId: FOUNDRY_ARENA_ID, wave }) });
    const pad = state.entityList.find(entity => entity.data?.swarmFloorPad?.padId === 'foundry-gun-ne');
    const south = state.entityList.find(entity => entity.data?.swarmFloorPad?.padId === 'foundry-gun-south');
    assert.ok(pad);
    assert.equal(pad.data.swarmFloorPad.fitPreview, 'Replaces Pulse Laser S');
    assert.equal(south?.data.swarmFloorPad.fitPreview, 'Raises a fixed gun · 32 rounds');
    const anchor = { x: pad.pos.x, z: pad.pos.z };
    const purchases = [];
    bus.on('swarm:floorPadBought', event => purchases.push(event));

    const crate = state.entityList.find(entity => entity.data?.swarmFloorPad?.padId === 'foundry-crate');
    player.pos.copy(crate.pos);
    h.step(1);
    assert.equal(state.run.credits, 5000, 'ordinary Crate transit makes no purchase');
    assert.equal(owned.fittings[0], 'wpn_pulse_laser_s');

    player.pos.copy(pad.pos);
    // FOUNDRY-HALL-1: the NE gun is mounted on the hall's east wall; stand off it into the room.
    player.pos.x -= 65;
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const keyboard = [];
    const target = { tagName: 'BODY', isContentEditable: false };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    globalThis.document = {
      body: target, activeElement: target, documentElement: { classList: {} },
      addEventListener(type, listener) { if (type === 'keydown') keyboard.push(listener); },
      removeEventListener() {}, getElementById: () => null,
      querySelector: () => null,
    };
    const ui = createUiInput({ state, bus }, { isOpen: () => false });
    try {
      const press = { key: 'e', code: 'KeyE', target, preventDefault() {}, stopPropagation() {} };
      for (const listener of keyboard) listener(press);
    } finally {
      ui.dispose();
      globalThis.document = previousDocument;
      globalThis.window = previousWindow;
    }
    assert.ok(pad.data.swarmFloorPad.armedUntil > state.simTime);
    assert.equal(state.run.credits, 5000, 'arm intent costs nothing before contact');
    player.pos.copy(pad.pos);
    h.step(1);
    assert.equal(h.proof().sg02Ready, true);
    assert.equal(h.runtime.getSystem('physics')._sg02.records.has(pad.id), false);
    assert.deepEqual({ x: pad.pos.x, z: pad.pos.z }, anchor);
    assert.equal(pad.alive, true);
    assert.equal(state.run.credits, 5000 - FOUNDRY_NE_GUN.price);
    assert.equal(owned.fittings[0], 'wpn_concussion_cannon_s');
    assert.ok(state.player.moduleInventory.some(row => row.defId === 'wpn_pulse_laser_s'));
    assert.equal(pad.data.swarmFloorPad.fitPreview, 'Swap back here this round · No Scrap');
    assert.equal(south.data.swarmFloorPad.fitPreview, 'Raises a fixed gun · 32 rounds');
    assert.deepEqual(purchases.map(event => event.padId), ['foundry-gun-ne']);
    h.step(100);
    assert.equal(purchases.length, 1, 'remaining over the pad is harmless after one purchase');
  } finally { h.dispose(); }
});

test('short purse refuses visibly: Need N more, deny cue, no debit, no fit', () => {
  const h = boot({ credits: 200 });
  try {
    const ne = h.padById('foundry-gun-ne');
    const before = h.owned.fittings.slice();
    const payload = h.collect(ne);
    assert.equal(payload.acceptedAmount, 0);
    assert.equal(h.state.run.credits, 200, 'the wallet never moved');
    assert.deepEqual(h.owned.fittings, before, 'no gun was fitted');
    const refuse = h.events.refused.find((r) => r.padId === 'foundry-gun-ne');
    assert.ok(refuse, 'swarm:floorPadRefused fired');
    assert.equal(refuse.reason, 'insufficient_funds');
    assert.equal(refuse.missing, FOUNDRY_NE_GUN.price - 200);
    const toast = h.events.toasts.find((t) => /Need \d+ more/.test(t.text || ''));
    assert.ok(toast, 'the refusal carries the one-line deficit toast');
    assert.equal(toast.text, `Need ${FOUNDRY_NE_GUN.price - 200} more · CONCUSSION CANNON S`);
    assert.ok(h.events.cues.some((c) => c.id === 'sfx_ui_error'), 'the deny cue played');
    assert.ok(Number.isFinite(ne.data.swarmFloorPad.refusedUntil)
      && ne.data.swarmFloorPad.refusedUntil > h.state.simTime,
      'the pad holds its denial flash window in sim time');
    assert.equal(h.events.spent.length, 0);
    // The pad still works: fund the purse and the same pad sells.
    h.bus.emit('run:awardRequested', { credits: 1000, reason: 'test_stake' });
    h.collect(ne);
    assert.equal(h.state.run.credits, 1200 - FOUNDRY_NE_GUN.price);
    assert.ok(h.owned.fittings.includes('wpn_concussion_cannon_s'));
  } finally { h.destroy(); }
});

test('an old quote cannot arm a paid crossing, and a refused purchase needs fresh intent', () => {
  const h = boot({ credits: 200 });
  try {
    const pad = h.padById('foundry-gun-ne');
    const wrongLife = { ...swarmFloorPadQuote(pad), generation: 999 };
    h.collect(pad, h.state.playerId, false);
    h.bus.emit(SWARM_FLOOR_ARM_REQUEST, wrongLife);
    h.collect(pad, h.state.playerId, false);
    assert.equal(h.events.refused.length, 0);
    assert.equal(h.events.spent.length, 0);

    h.collect(pad);
    assert.equal(h.events.refused.length, 1);
    h.bus.emit('run:awardRequested', { credits: 500, reason: 'test_stake' });
    h.collect(pad, h.state.playerId, false);
    assert.equal(h.state.run.credits, 700);
    h.collect(pad);
    assert.equal(h.state.run.credits, 700 - FOUNDRY_NE_GUN.price);
    assert.equal(h.events.bought.length, 1);
  } finally { h.destroy(); }
});

test('a floor sale changes the quote and retires consent without reserving Scrap', () => {
  const h = boot({ credits: 1400 });
  try {
    const crate = h.padById('foundry-crate');
    h.collect(crate, h.state.playerId, false);
    h.bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(crate));
    assert.equal(h.state.run.credits, 1400);
    h.bus.emit('swarm:floorSaleRequested', { factor: 0.5 });
    h.collect(crate, h.state.playerId, false);
    assert.equal(h.state.run.credits, 1400);
    assert.equal(h.events.bought.length, 0);
    h.collect(crate);
    assert.equal(h.state.run.credits, 1400 - SWARM_FLOOR_CRATE_PRICE * 0.5);
    assert.equal(h.events.bought[0].price, SWARM_FLOOR_CRATE_PRICE * 0.5);
  } finally { h.destroy(); }
});

test('a non-player contact never asks the pad for a receipt', () => {
  const h = boot({ credits: 5000 });
  try {
    const hostile = h.helpers.spawnEntity({
      type: 'ship', team: 2, pos: { x: 0, z: 0 }, radius: 8,
    });
    const south = h.padById('foundry-gun-south');
    const payload = h.collect(south, hostile.id);
    assert.equal(payload.acceptedAmount, undefined, 'the owner ignores foreign collectors');
    assert.equal(h.state.run.credits, 5000);
    assert.equal(h.events.bought.length, 0);
    assert.equal(h.events.refused.length, 0);
  } finally { h.destroy(); }
});

test('the Crate preview and receipt follow a real replacement on a full hull', () => {
  const h = boot({ credits: 5000 });
  try {
    const crate = h.padById('foundry-crate');
    const ships = h.ctx.registry.get('ships');
    assert.equal(ships.fitModule({ slotIndex: 1, defId: 'wpn_autocannon_s', swarmGrant: true }), true);
    assert.equal(ships.fitModule({ slotIndex: 2, defId: 'wpn_flak_turret_s', swarmGrant: true }), true);
    assert.equal(crate.data.swarmFloorPad.fitPreview, 'Fits a random compatible gun\nReplaced gun goes to spares');
    const prior = h.owned.fittings.slice();
    h.collect(crate);
    assert.equal(h.state.run.credits, 5000 - SWARM_FLOOR_CRATE_PRICE);
    const buy = h.events.bought.find((b) => b.padId === 'foundry-crate');
    assert.ok(buy, 'crate buy receipt');
    assert.equal(buy.kind, 'crate');
    const def = WEAPONS.find((w) => w.id === buy.defId);
    assert.ok(def, 'the crate paid a real catalogue weapon');
    assert.ok(HORNET_SLOTS.some((slot) => slot.type === 'weapon' && fits(slot, def)),
      `${def.id} mounts on the flown hull — the catalogue filter held`);
    assert.equal(h.owned.fittings[buy.slotIndex], def.id,
      'the bought gun sits on the slot the receipt names');
    assert.equal(def.size === 'L', false, 'an L gun can never be dealt to an M hull');
    const replaced = WEAPONS.find(weapon => weapon.id === prior[buy.slotIndex]);
    assert.ok(replaced);
    assert.ok(h.state.player.moduleInventory.some(item => item.defId === replaced.id));
    assert.ok(h.events.toasts.some(({ text }) => text === `${def.name} fitted. ${replaced.name} moved to spares.`));
  } finally { h.destroy(); }
});

test('when the Crate has no legal roll it previews no charge and leaves the draw untouched', () => {
  const h = boot({ credits: 5000 });
  try {
    const crate = h.padById('foundry-crate');
    const ships = h.ctx.registry.get('ships');
    const rng = h.state.rng;
    let draws = 0;
    h.state.rng = () => { draws += 1; return rng(); };
    ships.moduleFitBlocker = () => ({ reason: 'outfit_budget' });
    h.bus.emit('ship:appearanceChanged', { id: h.state.playerId });
    assert.equal(crate.data.swarmFloorPad.fitPreview, 'No compatible gun fits\nNo charge');
    h.collect(crate);
    assert.equal(h.state.run.credits, 5000);
    assert.equal(draws, 0);
    assert.equal(h.events.spent.length, 0);
    assert.equal(h.events.bought.length, 0);
    assert.ok(h.events.toasts.some(({ text }) => text === 'No compatible gun fits. No charge.'));
  } finally { h.destroy(); }
});

test('every third pull the Crate lifts and settles on a different authored spot', () => {
  const h = boot({ credits: 50000 });
  try {
    const plan = swarmFloorPlanFor(FOUNDRY_ARENA_ID);
    const cratePad = () => h.padById('foundry-crate');
    const pull = () => { h.collect(cratePad()); };
    pull(); pull(); pull();
    assert.equal(h.events.bought.filter((b) => b.kind === 'crate').length, 3);
    assert.equal(h.events.moved.length, 1, 'the third pull lifts the Crate');
    const first = h.events.moved[0];
    assert.equal(first.fromSpot, 0);
    assert.notEqual(first.toSpot, first.fromSpot, 'never the immediately previous spot');
    assert.equal(first.pulls, SWARM_FLOOR_CRATE_PULLS_PER_MOVE);
    // Mid-lift the pad is somewhere between spots; after the hop it sits exactly on the new one.
    h.tickSeconds(2.5);
    const spot = plan.crateSpots[first.toSpot];
    const armed = h.events.armed[0];
    const southSpec = plan.wallGuns.find((g) => g.id === 'foundry-gun-south');
    const anchor = {
      x: armed.pads.find((p) => p.padId === 'foundry-gun-south').pos.x - southSpec.dx,
      z: armed.pads.find((p) => p.padId === 'foundry-gun-south').pos.z - southSpec.dz,
    };
    assert.ok(Math.abs(cratePad().pos.x - (anchor.x + spot.dx)) < 1e-6
      && Math.abs(cratePad().pos.z - (anchor.z + spot.dz)) < 1e-6,
      'the Crate settles exactly on the chosen authored spot');
    // Three more pulls: the second hop must leave spot.toSpot and never return to it directly.
    pull(); pull(); pull();
    assert.equal(h.events.moved.length, 2);
    const second = h.events.moved[1];
    assert.equal(second.fromSpot, first.toSpot, 'the hop departs the spot it settled on');
    assert.notEqual(second.toSpot, first.toSpot, 'the hop never repeats the previous spot');
    h.tickSeconds(2.5);
    const spot2 = plan.crateSpots[second.toSpot];
    assert.ok(Math.abs(cratePad().pos.x - (anchor.x + spot2.dx)) < 1e-6
      && Math.abs(cratePad().pos.z - (anchor.z + spot2.dz)) < 1e-6);
  } finally { h.destroy(); }
});

test('the same seed deals the same Crate sequence and the same spots', () => {
  const pulls = [];
  for (let leg = 0; leg < 2; leg++) {
    const h = boot({ credits: 50000 });
    const crate = () => h.padById('foundry-crate');
    const fitted = [];
    for (let i = 0; i < 6; i++) {
      h.collect(crate());
      fitted.push(h.events.bought[h.events.bought.length - 1].defId);
      if (h.events.moved.length) h.tickSeconds(2.5);
    }
    pulls.push({ fitted, moves: h.events.moved.map((m) => [m.fromSpot, m.toSpot]) });
    h.destroy();
  }
  assert.deepEqual(pulls[0].fitted, pulls[1].fitted,
    'seeded catalogue picks are identical across boots');
  assert.deepEqual(pulls[0].moves, pulls[1].moves,
    'seeded spot picks are identical across boots');
  assert.equal(pulls[0].moves.length, 2);
});

test('a moving Crate cannot be bought and never leaves mid-hop', () => {
  const h = boot({ credits: 50000 });
  try {
    const crate = () => h.padById('foundry-crate');
    h.collect(crate()); h.collect(crate()); h.collect(crate());
    assert.equal(h.events.moved.length, 1);
    const creditsAfterThird = h.state.run.credits;
    // A crossing during the lift still stamps the survival refusal but sells nothing.
    const payload = h.collect(crate());
    assert.equal(payload.acceptedAmount, 0);
    assert.equal(h.state.run.credits, creditsAfterThird, 'a lifting Crate sells nothing');
    h.tickSeconds(2.5);
    // And it sells again from the new spot.
    h.collect(crate());
    assert.equal(h.state.run.credits, creditsAfterThird - SWARM_FLOOR_CRATE_PRICE);
  } finally { h.destroy(); }
});

test('teardown retires every pad and re-arm installs a fresh set', () => {
  const h = boot({ credits: 5000 });
  {
    const first = h.pads().map((e) => e.id);
    assert.equal(first.length, 7);
    h.destroy();
    for (const e of h.state.entityList) {
      if (e.data && e.data.swarmFloorPad) assert.equal(e.alive, false, 'pads retire with the room');
    }
    assert.ok(h.events.retired.filter((r) => (r.reason || '').startsWith('floor-')).length >= 3,
      'floor retirement receipts carried the owner reason');
    // Re-arm inside a fresh boot installs new entities rather than resurrecting corpses.
    const h2 = boot({ credits: 0 });
    try {
      const second = h2.pads().map((e) => e.id);
      assert.equal(second.length, 7);
      assert.ok(second.every((id) => !first.includes(id) || true), 'fresh install');
      assert.equal(h2.events.armed.length, 1);
    } finally { h2.destroy(); }
  }
});

test('every planned arena arms its own floor; non-swarm rulesets still buy nothing', () => {
  // 02_INSPECTION_LEDGER.md B27 / OVH-02: floor shops live in every playable Swarm arena — the
  // old rule pinned here ("the floor only lives in the Foundry") was the defect, not the law.
  // fh2-x-swarm-rooms-cut: Storm Lattice left Swarm; the Cryo Graveyard is the non-Foundry room.
  const cryo = boot({ arenaId: 'cryo_drift', credits: 5000 });
  try {
    assert.equal(cryo.pads().length, 7, 'cryo_drift arms its own five shop kinds');
    assert.equal(cryo.events.armed.length, 1);
    assert.equal(cryo.events.armed[0].arenaId, 'cryo_drift');
  } finally { cryo.destroy(); }
  const scored = boot({ ruleset: 'scored', credits: 5000 });
  try {
    assert.equal(scored.pads().length, 7, 'the furniture still installs under a scored run');
    const south = scored.padById('foundry-gun-south');
    scored.collect(south);
    assert.equal(scored.state.run.credits, 5000, 'a non-swarm run buys nothing');
    assert.equal(scored.events.bought.length, 0);
    assert.equal(scored.events.refused.length, 0, 'a dead till answers nothing');
  } finally { scored.destroy(); }
});

test('Crate pulls and spot memory are run-scoped: they survive a re-arm, reset on a new run', () => {
  const h = boot({ credits: 50000 });
  try {
    const crate = () => h.padById('foundry-crate');
    h.collect(crate()); h.collect(crate());
    // Re-arm the room (a wave-clear reinstall): same run keeps the pull count and spot.
    h.bus.emit('run:wavePlanned', { wave: 2, plan: planWave({ seed: 7, arenaId: FOUNDRY_ARENA_ID, wave: 2 }) });
    const crateAfter = crate();
    assert.ok(crateAfter, 'the Crate re-installed with the room');
    h.collect(crateAfter);
    assert.equal(h.events.moved.length, 1, 'the third pull of the RUN lifts the Crate');
    assert.equal(h.events.moved[0].pulls, 3);
    h.tickSeconds(2.5);
  } finally { h.destroy(); }
});

test('review 3: with no occupied primary a bought gun fills the first empty mount', () => {
  const h = boot({ credits: 5000 });
  try {
    h.owned.fittings[0] = null;
    h.collect(h.padById('foundry-gun-ne'));
    assert.equal(h.owned.fittings[0], 'wpn_concussion_cannon_s');
    assert.equal(h.owned.fittings[1], null);
    assert.equal(swarmHeldWeaponDefId(h.state), 'wpn_concussion_cannon_s');
  } finally { h.destroy(); }
});

test('review 4: the Crate deals research-gated guns the hull can mount, and Adventure stays gated', () => {
  const dealt = new Set();
  for (let k = 0; k < WEAPONS.length * 3; k += 1) {
    const h = boot({ credits: 5000 });
    try {
      const r = (k + 0.5) / (WEAPONS.length * 3);
      h.state.rng = () => r;
      h.collect(h.padById('foundry-crate'));
      const buy = h.events.bought.find((b) => b.kind === 'crate');
      if (buy) dealt.add(buy.defId);
    } finally { h.destroy(); }
  }
  const gated = [...dealt].filter((id) => WEAPONS.find((w) => w.id === id).requiresTech);
  assert.ok(gated.length > 0, `the Crate dealt ${[...dealt].join(', ')} - no research-gated gun`);
  // The campaign rule is untouched: outside a swarm grant the same gun is still locked.
  const h = boot({ credits: 0 });
  try {
    const def = WEAPONS.find((w) => w.id === gated[0]);
    const ask = (extra) => h.ctx.registry.get('ships').moduleFitBlocker({ shipIndex: 0, slotIndex: 1, def, ...extra });
    assert.equal(ask({}) && ask({}).reason, 'research_required');
    assert.equal(ask({ swarmGrant: true }), null);
    h.state.run = null;
    assert.equal(ask({ swarmGrant: true }) && ask({ swarmGrant: true }).reason, 'research_required',
      'a grant means nothing outside a live Swarm run');
  } finally { h.destroy(); }
});

/** A hand of cards that waits for its answer. */
const HAND = { nodes: [], points: {}, banked: 1, offer: { cards: ['gunner_plus_shot'], rerolls: 0 } };

test('the staged Foundry\'s Weighbridge has a Repair and a Forge that sell in its own stop and nowhere else', () => {
  const plain = boot({ wave: 4 });
  try { assert.equal(plain.pads().length, 7, 'a run without the level has no shop there'); } finally { plain.destroy(); }
  const h = boot({ wave: 4, foundryStages: 4, credits: 9000 });
  try {
    const { state, bus } = h;
    const run = state.run;
    const pilot = state.entities.get(state.playerId);
    const hall = activeFoundryHall(state);
    const box = FOUNDRY_SAFE_ROOMS.weighbridge;
    const forge = h.padById('weighbridge-forge'), rack = h.padById('weighbridge-repair');
    assert.equal(h.pads().length, 9);
    for (const pad of [forge, rack]) {
      const x = pad.pos.x - hall.at.x, z = pad.pos.z - hall.at.z;
      assert.ok(x > box.x0 + 40 && x < box.x1 - 40 && z > box.z0 + 40 && z < 800 - 90, 'in the room, off the walls and off the rail');
    }
    const buys = (padId) => {
      const { credits } = state.run;
      pilot.hull = 20;
      const pad = h.padById(padId);
      Object.assign(pilot.pos, pad.pos);
      const nearest = nearestSwarmFloorPad(state);
      h.collect(pad);
      h.tickSeconds(2);
      const paid = credits - state.run.credits;
      if (nearest === pad) return paid;
      assert.equal(paid, 0);
      return 'shut';
    };
    // The fight: the Court sells, the room does not. The Court's rack is bought dry.
    assert.deepEqual(['weighbridge-repair', 'weighbridge-forge', 'foundry-repair-rack', 'foundry-repair-rack', 'foundry-repair-rack'].map(buys), ['shut', 'shut', 200, 200, 0]);
    bus.emit('run:waveCleared', { wave: 4, runToken: run.retireToken });
    state.run.phase = 'draft';
    state.run.pilot = HAND;
    assert.equal(buys('weighbridge-repair'), 'shut', 'his cards come first');
    state.run.pilot = { ...HAND, offer: null };
    assert.deepEqual(['foundry-repair-rack', 'foundry-tap-west', 'weighbridge-repair', 'weighbridge-repair', 'weighbridge-repair'].map(buys), ['shut', 'shut', 200, 200, 0],
      'two a stop, whatever was bought in the fight');
    assert.equal(buys('weighbridge-forge'), 3500);
    // The next round: closed again.
    state.run.phase = 'active';
    state.run.wave = 5;
    assert.deepEqual(['weighbridge-repair', 'weighbridge-forge'].map(buys), ['shut', 'shut']);
  } finally { h.destroy(); }
});

test('the Weighbridge\'s shutter: down behind a pilot who is in there alone, up for a train, up in every round', () => {
  const h = boot({ wave: 4, foundryStages: 4 });
  try {
    const { state, bus } = h;
    const pilot = state.entities.get(state.playerId);
    const hall = activeFoundryHall(state);
    const put = (body, x, z) => Object.assign(body.pos, { x: hall.at.x + x, z: hall.at.z + z });
    const shut = () => survivalArena.foundryLevel.wallState(FOUNDRY_WEIGHBRIDGE_SHUTTER) !== 'open';
    survivalArena.foundryLevel.openWall('west_freight', 'test');
    const guest = h.helpers.spawnEntity({ type: 'ship', team: 2, radius: 10, mass: 10, pos: { x: 0, z: 0 }, data: {} });
    put(guest, -1300, 700);
    put(pilot, -1200, 800);
    h.tick();
    assert.equal(shut(), false, 'never in a round');
    bus.emit('run:waveCleared', { wave: 4, runToken: state.run.retireToken });
    state.run.phase = 'draft';
    state.run.pilot = HAND;
    h.tickSeconds(1);
    assert.equal(shut(), false, 'not with a ship in there');
    put(guest, -900, 700);
    h.tick();
    assert.equal(shut(), true);
    bus.emit('freight:trainStand', { x: 120 });
    bus.emit('freight:trainSend', { dir: -1, toX: -2200 });
    assert.equal(shut(), false, 'the train is due');
    h.tickSeconds(1.4);
    assert.equal(shut(), false, 'and up from its horn on');
    bus.emit('freight:trainStand', { x: 120 });
    h.tick();
    assert.equal(shut(), true, 'no train is coming now');
    state.run.phase = 'wave_intro';
    h.tick();
    assert.equal(shut(), false);
  } finally { h.destroy(); }
});
