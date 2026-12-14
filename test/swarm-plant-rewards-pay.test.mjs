// PLANT-REWARDS-1 — Swarm's side-event promises actually pay.
//
// Every check runs through the live seams: a real createRunState() Swarm envelope, the real
// plant update, the real physics/impact or tether/latch receipt, the real purchase receipt or
// the real swarm voice event. No game boot, no hand-set reward fields.
//
// Run: node --test test/swarm-plant-rewards-pay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';

import { pl69KilnsTip, PL69_CAUGHT_EVENT } from '../src/systems/plants/pl69KilnsTip.js';
import { pl93KilnSeven, PL93_SILENCED_EVENT } from '../src/systems/plants/pl93KilnSeven.js';
import { freeForgePlant, PLANTS_FREE_FORGE_EVENT } from '../src/systems/plants/freeForgePlant.js';
import { pl61Stowaway, PL61_DISLODGED_EVENT } from '../src/systems/plants/pl61Stowaway.js';
import { pl64TheHeckler, PL64_SILENCED_EVENT } from '../src/systems/plants/pl64TheHeckler.js';
import { pl70HadEnough, PL70_RETURNED_EVENT } from '../src/systems/plants/pl70HadEnough.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(event, handler) {
      const list = handlers.get(event) || [];
      list.push(handler);
      handlers.set(event, list);
      return () => {
        const arr = handlers.get(event) || [];
        const i = arr.indexOf(handler);
        if (i >= 0) arr.splice(i, 1);
      };
    },
    emit(event, payload) {
      events.push({ name: event, payload });
      for (const handler of [...(handlers.get(event) || [])]) handler(payload);
    },
    find(name) { return events.filter((e) => e.name === name); },
  };
}

function swarmRun(wave, seed = 4242) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  return Object.assign(run, { arenaId: 'helios_core', phase: 'active', wave });
}

function boot(plant, { run = null } = {}) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1, tick: 0,
    meta: { seed: 4242 },
    player: { heat: null, tether: null, lineHeadId: null, masslineTelemetry: {} },
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(),
    entityList: [],
    run,
    ui: {},
    settings: {},
    combat: null,
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: () => null } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 } });
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    state.tick += 1;
    inst.update(1 / 60, state);
  }
}

function refundChips(bus) {
  return bus.find(PLANTS_FREE_FORGE_EVENT).filter((e) => e.payload.kind === 'upgrade_free');
}

// ─── PL-69 → PL-331: the Wasp token is one real free upgrade ─────────────────────────────────

test('PL-69 → PL-331: catching the gold Wasp refunds exactly one accepted purchase, once', () => {
  const run = swarmRun(7);
  const h = boot(pl69KilnsTip, { run });
  tick(h.inst, h.state, 0.2);
  const wasp = h.state.entityList.find((e) => e.data && e.data.goldTipWasp);
  assert.ok(wasp, 'round seven fields the gold Wasp');
  h.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: wasp.id });
  assert.equal(h.bus.find(PL69_CAUGHT_EVENT).length, 1, 'the pilot caught the tip');
  assert.equal(run.telemetry.freeForgeCharges, 1, 'the token rides the run telemetry');

  // The Forge is on the floor; its plant is live beside the catch.
  h.helpers.spawnEntity({ type: 'prop', mass: 0, radius: 40, pos: { x: 60, z: 0 }, data: { roomKind: 'furnace' } });
  const forge = Object.assign(Object.create(Object.getPrototypeOf(freeForgePlant)), freeForgePlant);
  forge.init({ state: h.state, bus: h.bus, helpers: h.helpers, registry: { get: () => null } });
  try {
    h.bus.emit('run:purchaseResolved', { accepted: true, requestId: 9, reason: null, credits: 180, totalCredits: 0 });
    const paid = refundChips(h.bus);
    assert.equal(paid.length, 1, 'the next accepted purchase runs free');
    assert.equal(paid[0].payload.source, 'wasp_charge', 'the Wasp token pays it');
    assert.equal(paid[0].payload.requestId, 9);
    assert.equal(paid[0].payload.refundedCredits, 180);
    assert.equal(run.telemetry.freeForgeCharges, 0, 'one charge, one upgrade');
    const chips = h.state.entityList.filter((e) => e.data.plants && e.data.plants.pl331);
    assert.equal(chips.length, 4, 'the refund lands as floor chips');
    assert.equal(chips.reduce((sum, c) => sum + c.data.credits, 0), 180, 'the refund is exact');
    assert.ok(chips.every((c) => c.data.wallet === 'run' && c.data.kind === 'scrap'), 'run credit chips, never a wallet write');

    h.bus.emit('run:purchaseResolved', { accepted: true, requestId: 10, reason: null, credits: 90, totalCredits: 0 });
    assert.equal(refundChips(h.bus).length, 1, 'the spent token never pays twice');
    assert.equal(h.state.entityList.filter((e) => e.data.plants && e.data.plants.pl331).length, 4);
  } finally {
    forge.destroy();
    h.inst.destroy();
  }
});

test('PL-331: buying before earning does not cancel the Wasp token', () => {
  const run = swarmRun(7);
  const h = boot(pl69KilnsTip, { run });
  h.helpers.spawnEntity({ type: 'prop', mass: 0, radius: 40, pos: { x: 60, z: 0 }, data: { roomKind: 'furnace' } });
  const forge = Object.assign(Object.create(Object.getPrototypeOf(freeForgePlant)), freeForgePlant);
  forge.init({ state: h.state, bus: h.bus, helpers: h.helpers, registry: { get: () => null } });
  try {
    // Shopping first with no feeds flips the Forge's own ledger closed.
    h.bus.emit('run:purchaseResolved', { accepted: true, requestId: 20, reason: null, credits: 90, totalCredits: 0 });
    assert.equal(refundChips(h.bus).length, 0, 'a plain purchase is not a gift');

    tick(h.inst, h.state, 0.2);
    const wasp = h.state.entityList.find((e) => e.data && e.data.goldTipWasp);
    h.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: wasp.id });
    assert.equal(run.telemetry.freeForgeCharges, 1);

    h.bus.emit('run:purchaseResolved', { accepted: true, requestId: 21, reason: null, credits: 120, totalCredits: 0 });
    const paid = refundChips(h.bus);
    assert.equal(paid.length, 1, 'the Wasp token survives the bought-before-earned rule');
    assert.equal(paid[0].payload.source, 'wasp_charge');
    assert.equal(paid[0].payload.refundedCredits, 120);
    assert.equal(run.telemetry.freeForgeCharges, 0);
  } finally {
    forge.destroy();
    h.inst.destroy();
  }
});

// ─── PL-93 → Kiln voice: the promised silent round ───────────────────────────────────────────

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.parentNode = null;
    this.className = '';
    this.hidden = false;
    this.dataset = {};
    this.style = {};
    this._textContent = '';
    this.attributes = new Map();
    this.isConnected = true;
  }
  get textContent() {
    return this.children.length ? this.children.map((child) => child.textContent).join('') : this._textContent;
  }
  set textContent(value) {
    this._textContent = String(value == null ? '' : value);
    this.children.length = 0;
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(child) {
    this.children = this.children.filter((x) => x !== child);
    child.parentNode = null;
    return child;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
}

function installDom() {
  const byId = new Map();
  const body = new El('body');
  const head = new El('head');
  const alerts = new El('div');
  alerts.id = 'alerts';
  byId.set('alerts', alerts);
  body.appendChild(alerts);
  globalThis.document = {
    body, head, documentElement: body,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new El(tag),
  };
  return { body, head, alerts };
}

test('PL-93 → Kiln voice: the delivered wreck mutes every Kiln line for the promised wave, and only Kiln', () => {
  const run = swarmRun(11);
  const h = boot(pl93KilnSeven, { run });
  const hall = ensureFoundryHall(h.state);
  assert.ok(hall, 'the Foundry hall exists for the run');
  tick(h.inst, h.state, 0.1);
  const wreck = h.state.entityList.find((e) => e.data && e.data.pl93KilnSeven);
  assert.ok(wreck, 'KILN 7 is in the Scrap Yard');
  const forge = SWARM_FLOOR_PLANS.helios_core.forge;
  wreck.pos.x = hall.at.x + forge.dx;
  wreck.pos.z = hall.at.z + forge.dz;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL93_SILENCED_EVENT).length, 1, 'the tow reaches the Forge');
  assert.equal(run.telemetry.kilnSilentUntilWave, 12, 'the run knows which round is silent');

  const dom = installDom();
  const hudBus = makeBus();
  swarmJuiceHud.init({ state: h.state, bus: hudBus, helpers: {} });
  try {
    // The next round's slam: Kiln's quote is gone; the round still speaks.
    hudBus.emit('swarm:roundSlam', { wave: 12, boss: null, newcomer: null });
    swarmJuiceHud.update(0.1, h.state);
    assert.equal(swarmJuiceHud._slam.kiln, null, 'no host quote on the slam');
    assert.ok(swarmJuiceHud._slam.sub, 'the round subtitle still speaks');
    assert.equal(swarmJuiceHud._dom.slamKiln.root.hidden, true, 'the plate is not painted');

    // The clear tally keeps its rows; the host quote is gone.
    hudBus.emit('swarm:roundClear', { wave: 12, tally: [{ label: 'KILLS', value: '5' }] });
    assert.equal(swarmJuiceHud._clear.kiln, null, 'no host quote on the clear');

    // The boss card still arrives with its own words; only her line is missing.
    hudBus.emit('swarm:bossIntro', { name: 'IRON MAW', line: 'The room is the weapon.', wave: 12 });
    assert.equal(swarmJuiceHud._card.kiln, null, 'no host quote on the boss card');
    assert.equal(swarmJuiceHud._card.title, 'IRON MAW', 'the boss still names itself');
    assert.equal(swarmJuiceHud._card.line, 'The room is the weapon.', 'the boss keeps its line');

    // The promise is bounded: past the silent wave she speaks again.
    h.state.run.wave = 13;
    hudBus.emit('swarm:roundSlam', { wave: 13, boss: null, newcomer: null });
    swarmJuiceHud.update(0.1, h.state);
    assert.ok(swarmJuiceHud._slam.kiln, 'Kiln speaks again after the silent round');
  } finally {
    swarmJuiceHud.destroy();
    h.inst.destroy();
  }
});

// ─── The three RESET-1 leftovers ─────────────────────────────────────────────────────────────

test('PL-61: a live preSolveClosingSpeed ram knocks the stowaway loose early', () => {
  const run = swarmRun(2);
  const h = boot(pl61Stowaway, { run });
  const container = h.helpers.spawnEntity({
    type: 'container', pos: { x: -200, z: 0 }, vel: { x: 40, z: 0 },
    data: { freightContainer: true },
  });
  tick(h.inst, h.state, 0.2);
  const wasp = h.state.entityList.find((e) => e.data && e.data.pl61Stowaway);
  assert.ok(wasp, 'a stowaway rides the freight');
  // The live physics receipt names the closing speed preSolveClosingSpeed.
  h.bus.emit('physics:impact', { aId: h.state.playerId, bId: container.id, preSolveClosingSpeed: 15 });
  assert.equal(h.bus.find(PL61_DISLODGED_EVENT).length, 1, 'the ram dislodges it early');
  assert.ok(Math.hypot(wasp.vel.x, wasp.vel.z) > 10, 'it spins outward');
  h.inst.destroy();
});

test('PL-64: a knocked-out heckler stays off the rail for the rest of the round', () => {
  const run = swarmRun(2);
  const h = boot(pl64TheHeckler, { run });
  ensureFoundryHall(h.state);
  tick(h.inst, h.state, 0.2);
  const drone = h.state.entityList.find((e) => e.data && e.data.pl64Heckler);
  assert.ok(drone, 'heckler on the rail');
  const enemy = h.helpers.spawnEntity({ type: 'ship', team: 2, pos: { x: drone.pos.x - 5, z: drone.pos.z } });
  h.bus.emit('physics:impact', { aId: drone.id, bId: enemy.id, preSolveClosingSpeed: 12 });
  assert.equal(h.bus.find(PL64_SILENCED_EVENT).length, 1, 'silenced');
  assert.equal(drone.alive, false);

  tick(h.inst, h.state, 1.0);
  assert.equal(h.state.entityList.filter((e) => e.alive && e.data?.pl64Heckler).length, 0,
    'no taped-up drone pops back in the same round');

  h.state.run.wave = 3;
  tick(h.inst, h.state, 0.2);
  const back = h.state.entityList.find((e) => e.alive && e.data?.pl64Heckler);
  assert.ok(back, 'it returns next round');
  assert.equal(back.data.tapedUp, true, 'and it is taped up');
  h.inst.destroy();
});

test('PL-70: a fresh Swarm run may return the scarf survivor on the same boss wave again', () => {
  const first = swarmRun(5, 777);
  first.telemetry.pl70ScarfSurvivor = { name: 'Soot', scarf: true, escapedWave: 2 };
  const h = boot(pl70HadEnough, { run: first });
  ensureFoundryHall(h.state);
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL70_RETURNED_EVENT).length, 1, 'the scarf returns on this run’s boss wave');

  // A new Swarm run reuses the same live plant instance and the same boss wave number.
  const second = swarmRun(5, 777);
  second.telemetry.pl70ScarfSurvivor = { name: 'Soot', scarf: true, escapedWave: 2 };
  h.state.run = second;
  h.bus.emit('run:started', {});
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL70_RETURNED_EVENT).length, 2, 'a new run gets its own return');
  h.inst.destroy();
});
