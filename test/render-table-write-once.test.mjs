// Old writer (reference fillRow below, copied from the pre-change writer) vs the live
// writer over 120 scripted steps: every row cell must match bit for bit (Object.is,
// so NaN and -0 count), including cells the pose writer never writes (slot history).
// Scenario: births, deaths, a reused id, a teleport (moved origin), hull hits with
// and without dirty marks, shield regen, a dying-flag time flip, a visual-change
// archetype flip, a refit (body revision bump), a marked team flip, and sleep/wake.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createRenderTable, createRenderTableReader, createRenderTableWriter,
  RENDER_ROW, RENDER_ROW_STRIDE, RENDER_FLAG,
} from '../src/core/renderTable.js';
import { clamp01, finite } from '../src/core/math.js';
import { beginDirtyTick, markDirty, DIRTY } from '../src/core/dirtyJournal.js';
import { createRenderVitalEvents } from '../src/runtime/entityVitals.js';

const PRESENT = {
  HULL_VALUE: 1 << 0, HULL_MAX: 1 << 1, SHIELD_VALUE: 1 << 2, SHIELD_MAX: 1 << 3,
  RADIUS: 1 << 4, TEAM: 1 << 5, CAP: 1 << 6, CAP_MAX: 1 << 7,
  FUEL: 1 << 8, FUEL_MAX: 1 << 9, HEAT: 1 << 10, HEAT_MAX: 1 << 11,
  MASS: 1 << 12, TTL: 1 << 13, BOOST_ENERGY: 1 << 14, BOOST_MAX: 1 << 15,
  COLLIDES: 1 << 16, PLAYER: 1 << 17, SLEEPING: 1 << 18, REMOTE: 1 << 19,
};

function refIsCloaked(state, e) {
  const runtime = e.id === state.playerId
    ? (state.massline2 && state.massline2.cloak)
    : (e.data && e.data.cloak && typeof e.data.cloak === 'object' ? e.data.cloak : null);
  return !!(runtime && runtime.active === true);
}
function refIsDying(state, e) {
  if (e.alive === false || e.type !== 'wreck') return false;
  const byId = state.dyingHullRuntime && state.dyingHullRuntime.byWreckId;
  const rec = byId ? byId[e.id] : null;
  if (!rec || rec.ruptured === true) return false;
  if ((e.data && e.data.killedAt) !== rec.killedAt) return false;
  const markerId = e.data && e.data.markerId;
  if (rec.markerId != null && markerId != null && markerId !== rec.markerId) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : (Number.isFinite(state.tick) ? state.tick / 60 : 0);
  return now < rec.ruptureAt;
}
function refReverse(state, e, frame) {
  if (state.playerId == null || e.id === state.playerId) {
    const act = state.flightRuntime && state.flightRuntime.telemetry && state.flightRuntime.telemetry.actuators;
    if (act) return Number.isFinite(act.reverse) && act.reverse > 0 ? act.reverse : 0;
  }
  if (!frame) return 0;
  const act = frame.actuators;
  if (act && Number.isFinite(act.reverse)) return act.reverse > 0 ? act.reverse : 0;
  const acc = frame.acceleration;
  if (!acc) return 0;
  const rot = finite(e.rot);
  const forward = finite(acc.x) * Math.cos(rot) + finite(acc.z) * Math.sin(rot);
  return forward < 0 ? -forward : 0;
}
// The pre-change fillRow, verbatim in computation.
function refFillRow(rows, o, state, e, generation, archetype, remoteThrottle) {
  const {
    hull, hullMax, shield, shieldMax, fuel, fuelMax, heat, heatMax, cap, capMax,
    mass, ttl, radius, team, scale, boost, pos, vel, quat, physicsBody, collides,
    isPlayer, physicsSleeping, occupantGeneration, flags: bodyFlags,
  } = e;
  const energy = boost?.energy, maxBoost = boost?.max;
  const free = !!quat;
  let flags = 0;
  if (e.alive !== false) flags |= RENDER_FLAG.ALIVE;
  if (bodyFlags?.docked) flags |= RENDER_FLAG.DOCKED;
  if (refIsDying(state, e)) flags |= RENDER_FLAG.DYING;
  if (refIsCloaked(state, e)) flags |= RENDER_FLAG.CLOAKED;
  if (physicsSleeping === true) flags |= RENDER_FLAG.SLEEPING;
  if (free) flags |= RENDER_FLAG.FREE_ATTITUDE;
  if (physicsBody?.dynamic === false) flags |= RENDER_FLAG.FIXED;
  if (collides) flags |= RENDER_FLAG.COLLIDES;
  if (isPlayer) flags |= RENDER_FLAG.PLAYER;
  if (bodyFlags?.noInterp) flags |= RENDER_FLAG.NO_INTERPOLATION;
  if (typeof e.activity?.pinnedExact === 'boolean') {
    flags |= RENDER_FLAG.CLASSIFIED;
    if (e.activity.pinnedExact) flags |= RENDER_FLAG.PINNED_EXACT;
  }
  rows[o] = e.id;
  rows[o + RENDER_ROW.GENERATION] = generation;
  rows[o + RENDER_ROW.OCCUPANT] = Number.isSafeInteger(occupantGeneration) ? occupantGeneration : 0;
  rows[o + RENDER_ROW.FLAGS] = flags;
  rows[o + RENDER_ROW.X] = pos ? finite(pos.x) : 0;
  rows[o + RENDER_ROW.Y] = pos ? finite(pos.y) : 0;
  rows[o + RENDER_ROW.Z] = pos ? finite(pos.z) : 0;
  if (free) {
    rows[o + RENDER_ROW.QX] = finite(quat.x); rows[o + RENDER_ROW.QY] = finite(quat.y);
    rows[o + RENDER_ROW.QZ] = finite(quat.z); rows[o + RENDER_ROW.QW] = finite(quat.w);
  } else {
    rows[o + RENDER_ROW.QX] = 0; rows[o + RENDER_ROW.QY] = 0; rows[o + RENDER_ROW.QZ] = 0; rows[o + RENDER_ROW.QW] = 0;
  }
  rows[o + RENDER_ROW.ROT] = finite(e.rot);
  rows[o + RENDER_ROW.BANK] = finite(e.bank);
  rows[o + RENDER_ROW.PITCH] = finite(e.pitch);
  rows[o + RENDER_ROW.SCALE] = Number.isFinite(scale) && scale > 0 ? scale : 1;
  rows[o + RENDER_ROW.VX] = vel ? finite(vel.x) : 0;
  rows[o + RENDER_ROW.VZ] = vel ? finite(vel.z) : 0;
  rows[o + RENDER_ROW.ANG] = finite(e.angVel);
  rows[o + RENDER_ROW.HULL] = hullMax > 0 ? clamp01(finite(hull) / hullMax) : 1;
  rows[o + RENDER_ROW.SHIELD] = shieldMax > 0 ? clamp01(finite(shield) / shieldMax) : 0;
  const frame = e._flightFrame;
  const cmd = Number.isFinite(frame?.throttle) ? frame.throttle
    : Number.isFinite(frame?.commandedThrottle) ? frame.commandedThrottle
    : e.data?.propulsionRuntime?.cmdThrottle;
  const playerForward = e.id === state.playerId && Number.isFinite(state.input?.moveZ)
    && state.input.moveZ > 0 ? Math.min(1.15, state.input.moveZ) : 0;
  let throttle = finite(cmd);
  if (playerForward > 0) throttle = Math.max(throttle, playerForward);
  rows[o + RENDER_ROW.THROTTLE] = throttle < 0 ? 0 : (throttle > 1.15 ? 1.15 : throttle);
  rows[o + RENDER_ROW.BOOST] = bodyFlags?.boosting ? 1 : 0;
  rows[o + RENDER_ROW.REVERSE] = refReverse(state, e, frame);
  rows[o + RENDER_ROW.TEAM] = finite(team);
  rows[o + RENDER_ROW.ARCHETYPE] = archetype;
  rows[o + RENDER_ROW.VY] = finite(vel?.y);
  rows[o + RENDER_ROW.HULL_VALUE] = finite(hull);
  rows[o + RENDER_ROW.HULL_MAX] = finite(hullMax);
  rows[o + RENDER_ROW.SHIELD_VALUE] = finite(shield);
  rows[o + RENDER_ROW.SHIELD_MAX] = finite(shieldMax);
  rows[o + RENDER_ROW.RADIUS] = finite(radius);
  rows[o + RENDER_ROW.VISUAL_KEY] = 0;
  rows[o + RENDER_ROW.CAP] = finite(cap);
  rows[o + RENDER_ROW.CAP_MAX] = finite(capMax);
  rows[o + RENDER_ROW.FUEL] = finite(fuel);
  rows[o + RENDER_ROW.FUEL_MAX] = finite(fuelMax);
  rows[o + RENDER_ROW.HEAT] = finite(heat);
  rows[o + RENDER_ROW.HEAT_MAX] = finite(heatMax);
  rows[o + RENDER_ROW.MASS] = finite(mass);
  rows[o + RENDER_ROW.TTL] = finite(ttl);
  rows[o + RENDER_ROW.BOOST_ENERGY] = finite(energy);
  rows[o + RENDER_ROW.BOOST_MAX] = finite(maxBoost);
  const nativeMass = physicsBody?.mass;
  rows[o + RENDER_ROW.BODY_MASS] = nativeMass > 0 && nativeMass !== mass ? finite(nativeMass) : 0;
  const remote = remoteThrottle(e, state);
  rows[o + RENDER_ROW.REMOTE_THROTTLE] = remote ?? -1;
  rows[o + RENDER_ROW.VITALS] =
    (hull !== undefined ? PRESENT.HULL_VALUE : 0)
    | (hullMax !== undefined ? PRESENT.HULL_MAX : 0)
    | (shield !== undefined ? PRESENT.SHIELD_VALUE : 0)
    | (shieldMax !== undefined ? PRESENT.SHIELD_MAX : 0)
    | (radius !== undefined ? PRESENT.RADIUS : 0)
    | (team !== undefined ? PRESENT.TEAM : 0)
    | (cap !== undefined ? PRESENT.CAP : 0)
    | (capMax !== undefined ? PRESENT.CAP_MAX : 0)
    | (fuel !== undefined ? PRESENT.FUEL : 0)
    | (fuelMax !== undefined ? PRESENT.FUEL_MAX : 0)
    | (heat !== undefined ? PRESENT.HEAT : 0)
    | (heatMax !== undefined ? PRESENT.HEAT_MAX : 0)
    | (mass !== undefined ? PRESENT.MASS : 0)
    | (ttl !== undefined ? PRESENT.TTL : 0)
    | (energy !== undefined ? PRESENT.BOOST_ENERGY : 0)
    | (maxBoost !== undefined ? PRESENT.BOOST_MAX : 0)
    | (collides !== undefined ? PRESENT.COLLIDES : 0)
    | (isPlayer !== undefined ? PRESENT.PLAYER : 0)
    | (physicsSleeping !== undefined ? PRESENT.SLEEPING : 0)
    | (remote !== undefined ? PRESENT.REMOTE : 0);
}

const CAP = 16;
function body(id, occ, type, extra = {}) {
  return {
    id, occupantGeneration: occ, type, team: 1, alive: true,
    pos: { x: id * 10, y: 1, z: id * 5 }, vel: { x: 1, y: 2, z: 3 },
    rot: 0.5, bank: 0.1, pitch: -0.2, angVel: 0.3,
    hull: 80, hullMax: 100, shield: 40, shieldMax: 50,
    cap: 10, capMax: 20, fuel: 5, fuelMax: 9, heat: 1, heatMax: 7,
    mass: 12, radius: 6, scale: 2, ttl: Infinity,
    collides: true, isPlayer: false, physicsSleeping: false,
    physicsBody: { dynamic: true, mass: 12, revision: 1 },
    flags: {}, boost: { energy: 3, max: 8 }, data: {},
    ...extra,
  };
}

test('120 steps: live writer rows match the old writer bit for bit in every column', () => {
  const archetypeOf = (state, e) => e.__arch ?? 0;
  const remoteThrottle = (e) => e.__remote;
  const table = createRenderTable({ capacity: CAP, shared: false });
  const writer = createRenderTableWriter(table, { archetypeOf, vitals: { visit() {}, remoteThrottle } });
  const reader = createRenderTableReader(table);
  const refSlots = new Float64Array(8 * CAP * RENDER_ROW_STRIDE);
  let refPublish = 0;

  const ship = body(1, 11, 'ship', { isPlayer: true, __arch: 3, __remote: undefined });
  const rock = body(3, 7, 'asteroid', { ttl: 200, __arch: 0 });
  const prop = body(6, 4, 'prop', { vel: { x: 0, y: 0, z: 0 } });
  const mine = body(7, 2, 'mine', {});
  mine.data.armed = false;
  const pickup1 = body(5, 9, 'pickup', {});
  const state = {
    entities: new Map([[1, ship], [3, rock], [6, prop], [7, mine], [5, pickup1]]),
    tick: 0, simTime: 0, playerId: 1, input: { moveZ: 0 },
    flightRuntime: { telemetry: { actuators: { reverse: 0 } } },
    dyingHullRuntime: null,
  };
  let wreck = null, pickup2 = null;
  const out = {};

  for (let t = 1; t <= 120; t++) {
    state.tick = t;
    state.simTime = t / 60;
    beginDirtyTick(state, t);
    // --- scripted owners ---
    ship.pos.x += 1; ship.rot += 0.01;
    if (t % 2) markDirty(state, 1, DIRTY.POSE);
    if (t === 30) { ship.hull = 55; markDirty(state, 1, DIRTY.COMBAT); }
    if (t >= 40 && t < 50) ship.shield = Math.min(50, ship.shield + 1); // regen, no mark
    state.input.moveZ = (t % 3) * 0.4;
    rock.pos.x += 0.5; rock.ttl -= 1 / 60;
    markDirty(state, 3, DIRTY.POSE);
    if (t === 20) { rock.hull = 70; markDirty(state, 3, DIRTY.COMBAT); }
    if (t === 45) rock.hull = 69.5; // unmarked hull write: dynamic column, must track
    if (t === 50) { rock.physicsSleeping = true; rock.vel.x = 0; rock.vel.z = 0; }
    if (t >= 50 && t < 70) { /* asleep: pose frozen */ } else if (t < 50) {}
    if (t === 65) rock.__arch = 7; // visual change, same occupant, no dirty mark
    if (t === 70) { rock.physicsSleeping = false; rock.vel.x = 3; rock.pos.x += 100; rock.pos.z -= 40; }
    if (t === 85) { // refit: owner rebuilds the body (revision bump) and mirrors radius/mass
      rock.physicsBody = { dynamic: true, mass: 30, revision: 2 };
      rock.radius = 11; rock.mass = 30;
    }
    if (t === 86) { // in-place revision bump on the same body object, radius follows
      rock.physicsBody.revision = 3;
      rock.radius = 13;
    }
    if (t === 90) { rock.team = 2; markDirty(state, 3, DIRTY.MEMBERSHIP); }
    if (t === 33) prop.hull = 1; // unmarked dynamic write on a static-copy body
    if (t === 25) mine.data.armed = true;
    if (t === 10) {
      wreck = body(4, 6, 'wreck', { data: { killedAt: 5, markerId: 6 } });
      state.dyingHullRuntime = { byWreckId: { 4: { killedAt: 5, markerId: 6, ruptureAt: 0.75 } } };
      state.entities.set(4, wreck);
    }
    if (wreck && t > 10 && t < 90) markDirty(state, 4, DIRTY.POSE);
    if (t === 55) state.entities.delete(5);
    if (t === 56) {
      pickup2 = body(5, 21, 'pickup', { team: 3, pos: { x: -50, y: 0, z: 80 } });
      state.entities.set(5, pickup2);
    }
    if (t === 90) { state.entities.delete(4); wreck = null; }

    // --- old writer (reference) ---
    refPublish++;
    const refBase = (refPublish % 8) * CAP * RENDER_ROW_STRIDE;
    let refCount = 0;
    for (const e of state.entities.values()) {
      const g = e.occupantGeneration;
      const generation = Number.isSafeInteger(g) && g > 0 ? g : 0;
      const a = archetypeOf(state, e);
      refFillRow(refSlots, refBase + refCount * RENDER_ROW_STRIDE, state, e, generation,
        Number.isSafeInteger(a) && a > 0 ? a : 0, remoteThrottle);
      refCount++;
    }

    // --- live writer ---
    writer.writeTick(state, t, state.simTime, 0);
    reader.latest(out);
    const slot = out.slot;
    assert.ok(slot, `tick ${t}: newest slot readable`);
    assert.equal(slot.rowCount, refCount, `tick ${t}: row count`);
    for (let i = 0; i < refCount * RENDER_ROW_STRIDE; i++) {
      const a = slot.rows[i], b = refSlots[refBase + i];
      assert.ok(Object.is(a, b), `tick ${t} cell ${i} (row ${Math.floor(i / RENDER_ROW_STRIDE)}, col ${i % RENDER_ROW_STRIDE}): live=${a} old=${b}`);
    }
  }
});

test('cold vitals: visit emits accumulated fields only on owner changes', () => {
  const events = createRenderVitalEvents();
  const state = { tick: 1, simTime: 0, playerId: 99, entities: new Map(), run: null };
  const machine = {
    id: 1, occupantGeneration: 5, type: 'machine', alive: true,
    data: { machine: { repairing: true, working: false, interrogating: false, awakened: false, awake: true, sweepT: 0, collectId: null } },
  };
  const mine = { id: 2, occupantGeneration: 1, type: 'mine', alive: true, data: { armed: false } };
  const pickup = { id: 3, occupantGeneration: 2, type: 'pickup', alive: true, data: { dropId: 'x' } };
  const ship = { id: 4, occupantGeneration: 3, type: 'ship', alive: true, data: { ai: { fsm: 'patrol' } } };
  for (const e of [machine, mine, pickup, ship]) state.entities.set(e.id, e);

  events.visit(state, machine);
  let drained = events.drain(state);
  assert.equal(drained.length, 1);
  assert.equal(drained[0][1].machineRepairing, true);
  assert.equal(drained[0][1].machineVisualLife, 5);
  events.visit(state, machine);
  assert.deepEqual(events.drain(state), [], 'unchanged machine emits nothing');
  machine.data.machine.working = true;
  events.visit(state, machine);
  drained = events.drain(state);
  assert.equal(drained.length, 1);
  assert.equal(drained[0][1].machineWorking, true);

  events.visit(state, mine);
  drained = events.drain(state);
  assert.equal(drained.length, 1);
  assert.equal(drained[0][1].mineArmed, false);
  mine.data.armed = true;
  events.visit(state, mine);
  drained = events.drain(state);
  assert.equal(drained[0][1].mineArmed, true);

  // Inert body with no cold keys: never emits; a scan flip gained mid-life still emits.
  for (let i = 0; i < 3; i++) { events.visit(state, pickup); assert.deepEqual(events.drain(state), []); }
  pickup.data.scanned = true;
  events.visit(state, pickup);
  drained = events.drain(state);
  assert.equal(drained.length, 1);
  assert.equal(drained[0][1].dataScanned, true);

  // Label rewrite on a gated asteroid reopens the gate on that visit.
  const rock = { id: 5, occupantGeneration: 4, type: 'asteroid', alive: true, data: { scanLabel: 'ROCK' } };
  state.entities.set(5, rock);
  events.visit(state, rock);
  drained = events.drain(state);
  assert.equal(drained[0][1].dataScanLabel, 'ROCK');
  events.visit(state, rock);
  assert.deepEqual(events.drain(state), [], 'gated asteroid emits nothing while the label stands');
  rock.data.scanLabel = 'IRON ROCK';
  events.visit(state, rock);
  drained = events.drain(state);
  assert.equal(drained[0][1].dataScanLabel, 'IRON ROCK');

  // Blink runtime attached mid-life, then dropped: pose emits, then one null clear.
  events.visit(state, ship);
  drained = events.drain(state);
  assert.equal(drained[0][1].aiFsm, 'patrol');
  ship._phaseBlink = { aiming: true, active: false, charge: 0.5, dist: 3, x: 1, z: 2, rot: 0.4, readyAt: 9 };
  events.visit(state, ship);
  drained = events.drain(state);
  assert.deepEqual(drained[0][1].phaseBlink, { aiming: true, active: false, charge: 0.5, dist: 3, x: 1, z: 2, rot: 0.4, readyAt: 9 });
  ship._phaseBlink = undefined;
  events.visit(state, ship);
  drained = events.drain(state);
  assert.equal(drained[0][1].phaseBlink, null);
});
