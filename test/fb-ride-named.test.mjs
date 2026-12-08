// FB-006 hitchhiking ride, kept from the retired fb-hitchhiking-named file (its FB-007 draw-to-fly
// cases went with that feature): ride entry within RIDE_ENTER_S of taut plus the one-time hint, the
// release kept-speed grade, a stationary latch never riding, and the RIDE chip in the HUD signature.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  tetherGameplay,
  RIDE_ENTER_S,
  RIDE_SPEED_MARGIN_WU_S,
  rateRelease,
} from '../src/systems/tetherGameplay.js';
import { releaseVerdictCopy, masslineHudInputsUnchanged } from '../src/ui/masslineHud.js';
import { FIRST_USE_LINE } from '../src/ui/hudAttention.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

const DT = 1 / 60;

// ── shared stubs ───────────────────────────────────────────────────────────────────────────────

function entity(id, type, x, z, overrides = {}) {
  return {
    id, type, alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    thrust: 0, brake: false, maxSpeed: 120, radius: 8, mass: 50, hull: 100, hullMax: 100,
    team: 2, data: {}, ...overrides,
  };
}

/** A taut-aware fake physics: the mirror's phase comes from the live separation vs restLength.
 * The attachment authority assigns its own id, so the spec (not the id) is the identity. */
function ridePhysics(h) {
  return {
    createAttachment(spec) {
      h.spec = structuredClone(spec);
      return { id: spec.attachmentId };
    },
    cutAttachment() { return true; },
    getAttachmentTelemetry({ attachmentId } = {}) {
      if (!h.spec || attachmentId !== h.spec.attachmentId) {
        return { tension: 0, impulse: 0, yank: 0, phase: 'slack' };
      }
      const a = h.state.entities.get(h.spec.ownerId);
      const b = h.state.entities.get(h.spec.targetId);
      const dist = a && b ? Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) : 0;
      const rest = h.spec.restLength || 1;
      const phase = dist >= rest ? 'loaded' : dist >= rest * 0.8 ? 'capture' : 'slack';
      return { tension: 0, impulse: 0, yank: 0, phase, distance: dist, relativeSpeed: 0, stretch: 0 };
    },
    setAttachmentReel() { return true; },
  };
}

function rideHarness({ anchorVel = { x: 0, z: 0 }, playerVel = { x: 0, z: 0 }, gap = 90 } = {}) {
  const player = entity(1, 'ship', 0, 0, {
    team: 0, vel: { ...playerVel }, physicsBody: { dynamic: true, mass: 40 }, data: { derived: {} },
  });
  const liner = entity(2, 'ship', gap, 0, {
    team: 1, mass: 30, vel: { ...anchorVel }, data: { name: 'Express Liner' },
    physicsBody: { dynamic: true, mass: 30 },
  });
  const entities = new Map([[player.id, player], [liner.id, liner]]);
  const state = {
    mode: 'flight',
    tick: 4242,
    simTime: 5,
    playerId: player.id,
    player: {},
    input: {
      aimWorld: { ...liner.pos }, aimAngle: 0, turnIntent: 0, moveX: 0, moveZ: 0,
      actions: {}, tetherMode: null,
    },
    runtime: { features: {} },
    world: { currentSectorId: 'sector_test' },
    entities,
    entityList: [...entities.values()],
  };
  const events = [];
  const listeners = new Map();
  const bus = {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) {
      events.push({ type, payload });
      for (const fn of listeners.get(type) || []) fn(payload);
    },
  };
  const physics = ridePhysics({ state });
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const attachments = createAttachmentService({ state, catalog, helpers: { combatPhysics: physics }, bus });
  const registry = { get(id) { return id === 'actions' ? { kernel: { attachments, catalog } } : null; } };
  const system = Object.create(tetherGameplay);
  system.init({ state, bus, helpers: { combatPhysics: physics }, registry });
  return { state, player, liner, events, bus, system };
}

function stepTether(h, { aim = null, latch = false, cut = false } = {}) {
  h.state.tick += 1;
  h.state.simTime += DT;
  h.state.input.aimIntentActive = !!aim;
  if (aim) {
    h.state.input.aimWorld.x = aim.x;
    h.state.input.aimWorld.z = aim.z;
  }
  h.state.input.actions = {
    tetherFire: latch, tetherCut: cut,
    massline: latch || cut ? { latch, cut, lineControl: false, lineLength: 0 } : null,
  };
  h.state.input.tetherMode = null;
  h.system.update(DT, h.state);
}

const count = (events, type) => events.filter((e) => e.type === type).length;

// ── FB-006 — the ride is a named state ─────────────────────────────────────────────────────────

test('FB-006: a latch to a faster anchor enters ride within 0.5 s of taut, and speaks once', () => {
  const h = rideHarness({ anchorVel: { x: 80, z: 0 }, playerVel: { x: 20, z: 0 } });
  stepTether(h, { aim: h.liner.pos });
  stepTether(h, { aim: h.liner.pos, latch: true });
  stepTether(h); // the tick after the press paints the active mirror
  assert.ok(h.state.player.tether.active, 'the line latched to the liner');

  // The mirror has run; taut + faster begins the ride window. 0.5 s of continuous advantage
  // must name the ride by the very next tick after the window — within 0.5 s of taut, not 1 s.
  const tautTick = h.state.tick;
  let enteredAt = null;
  for (let i = 0; i < Math.ceil(RIDE_ENTER_S / DT) + 2; i += 1) {
    stepTether(h);
    if (h.state.player.tether.ride && h.state.player.tether.ride.active) { enteredAt = h.state.tick; break; }
  }
  assert.ok(enteredAt, 'the ride state is published on the tether mirror');
  assert.ok((enteredAt - tautTick) * DT <= RIDE_ENTER_S + DT + 1e-9,
    `ride entered ${(enteredAt - tautTick) * DT}s after taut`);
  assert.equal(h.state.player.tether.ride.anchorId, h.liner.id);
  assert.ok(h.state.player.tether.ride.anchorSpeed > h.state.player.tether.ride.playerSpeed + RIDE_SPEED_MARGIN_WU_S - 1e-9,
    'the ride measured the anchor outpacing the player');

  assert.equal(count(h.events, 'massline:rideStarted'), 1, 'the ride start is one receipt');
  const lines = h.events.filter((e) => e.type === 'hud:firstUse' && e.payload.verbId === 'masslineHitchhiking');
  assert.equal(lines.length, 1, 'exactly one first-use hint, on the ride');
  assert.equal(lines[0].payload.text, FIRST_USE_LINE.masslineHitchhiking);
  assert.equal(h.state.player.hints.masslineHitchhiking, true, 'the once-only store is marked');
});

test('FB-006: a release out of the ride grades kept speed over anchor speed', () => {
  const h = rideHarness({ anchorVel: { x: 80, z: 0 }, playerVel: { x: 20, z: 0 } });
  stepTether(h, { aim: h.liner.pos });
  stepTether(h, { aim: h.liner.pos, latch: true });
  stepTether(h);
  for (let i = 0; i < 40; i += 1) stepTether(h);
  assert.ok(h.state.player.tether.ride && h.state.player.tether.ride.active, 'riding');

  stepTether(h, { cut: true });
  const rated = h.events.filter((e) => e.type === 'tether:releaseRated');
  assert.ok(rated.length >= 1, 'the release was rated');
  const rideGrade = rated.map((e) => e.payload.ride).find(Boolean);
  assert.ok(rideGrade, 'the rating carries the ride grade');
  assert.ok(rideGrade.keptFraction > 0 && rideGrade.keptFraction < 1,
    `kept fraction is a real share, got ${rideGrade.keptFraction}`);
  assert.ok(Math.abs(rideGrade.keptFraction - 0.25) < 0.05,
    '20 of 80 wu/s kept reads as ~25%');
  assert.equal(rideGrade.anchorSpeed, 80);
  assert.equal(
    releaseVerdictCopy({ classification: 'clean', ride: rideGrade }),
    'CLEAN · KEPT 25%',
    'the verdict pill names the kept share',
  );
  // The generic grammar still answers for non-ride releases.
  assert.equal(releaseVerdictCopy({ classification: 'razor', releasedAtApex: true }), 'RAZOR · AT THE APEX');
});

test('FB-006: a stationary latch never rides and never speaks', () => {
  const h = rideHarness({ anchorVel: { x: 0, z: 0 }, playerVel: { x: 0, z: 0 } });
  stepTether(h, { aim: h.liner.pos });
  stepTether(h, { aim: h.liner.pos, latch: true });
  stepTether(h);
  for (let i = 0; i < 90; i += 1) stepTether(h);
  assert.ok(h.state.player.tether.active, 'the latch itself still works');
  assert.equal(h.state.player.tether.ride ?? null, null, 'no ride state without a faster anchor');
  assert.equal(count(h.events, 'massline:rideStarted'), 0);
  assert.equal(count(h.events, 'hud:firstUse'), 0, 'the hint is not fired on a stationary latch');
});

test('FB-006: the RIDE chip is inside the HUD signature, so the DOM repaints with the ride', () => {
  const state = {
    mode: 'flight', tick: 10, simTime: 1, playerId: 1, meta: { seed: 4242 },
    player: { tether: { active: true, targetId: 2, strain: 0.3, phase: 'loaded', ride: { active: true, speedGained: 4, anchorSpeed: 80 } } },
    massline2: {}, camera: { zoom: 1, tilt: 0 }, input: {},
    settings: { video: {}, accessibility: {} },
    entities: new Map([[1, entity(1, 'ship', 0, 0)], [2, entity(2, 'ship', 90, 0)]]),
    entityList: [],
  };
  assert.equal(masslineHudInputsUnchanged(state, state.entities.get(1)), false, 'first paint');
  assert.equal(masslineHudInputsUnchanged(state, state.entities.get(1)), true, 'a held ride is quiet');
  state.player.tether.ride.speedGained = 7;
  assert.equal(masslineHudInputsUnchanged(state, state.entities.get(1)), false,
    'the chip repaints when the gained speed moves a step');
  state.player.tether.ride = null;
  assert.equal(masslineHudInputsUnchanged(state, state.entities.get(1)), false,
    'the chip repaints when the ride ends');
});
