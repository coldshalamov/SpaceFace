// OVH-14 — the three sector-scale stage killers (sinkhole / planet limb / star corona)
// with dry room-kill lines and 2.5x player-attributed bounty, plus the Tumbler Prototype
// Vault Heist end-to-end (stealth vs loud, clamps, unseal, grantModule, radio, town notice).
import test from 'node:test';
import assert from 'node:assert/strict';

import { carryBodies } from './helpers/plantPhysics.mjs';
import { STAGE_KILLERS } from '../src/data/stageKillers.js';
import { updateStageKillers } from '../src/systems/stageKillers.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createDamageRouter, DAMAGE_TYPE_CHANNELS, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { tumblerVaultHeistPlant, TUMBLER_VAULT_TUNING as TV } from '../src/systems/plants/tumblerVaultHeist.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';
import { makeCraft } from './helpers/contactRecovery.mjs';

function makeState(sectorId) {
  return {
    simTime: 0, tick: 0, mode: 'flight', playerId: 1,
    meta: { seed: 4242 }, player: {},
    world: { currentSectorId: sectorId },
    entities: new Map(), entityList: [], run: null, ui: {},
    combat: { attachments: { byId: {} } }, input: {},
  };
}

function spawn(state, spec) {
  const e = {
    id: spec.id ?? state.entityList.length + 100,
    alive: true, type: spec.type || 'ship', team: spec.team ?? 1,
    mass: spec.mass || 60, radius: spec.radius || 9,
    pos: { x: spec.pos.x, z: spec.pos.z },
    vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
    hull: spec.hull ?? 80, hullMax: spec.hullMax ?? 80,
    data: { ...(spec.team == null ? { ai: { archetype: 'pirate', spawnContext: 'ambush' } } : null), ...spec.data },
  };
  state.entities.set(e.id, e);
  state.entityList.push(e);
  return e;
}

/** The player's shot, throw or shove, as every one of those verbs records it. */
function playerPushed(state, body) {
  recordImpulseProvenance(body, { actorId: state.playerId, tag: 'line_throw',
    appliedTick: Math.round(state.simTime * 60), at: state.simTime, magnitude: 1 });
  return body;
}

function realRouter(state, bus) {
  state.combat = { trace: [], entities: {} };
  return { routeCombatDamage: createDamageRouter({ state, bus, catalog: createCombatCatalog(), helpers: {} }, { schedule() {} }) };
}

function bootPlayer(state, pos) {
  const player = spawn(state, {
    id: 1, type: 'ship', team: 0, pos, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200,
  });
  state.entities.set(1, player);
  return player;
}

function tickKiller(state, bus, seconds, helpers) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    state.tick += 1;
    updateStageKillers(state, bus, 1 / 60, helpers || {});
  }
}

const K = Object.fromEntries(STAGE_KILLERS.map((k) => [k.id, k]));

// ── Sinkhole ─────────────────────────────────────────────────────────────────
test('sinkhole consumes a player-attributed hostile for 2.5x bounty and the dry line', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: K.sinkhole.center.x + 400, z: K.sinkhole.center.z + 400 }); // outside outer radius
  const hostile = spawn(state, {
    pos: { x: K.sinkhole.center.x + 40, z: K.sinkhole.center.z }, // inside killRadius 85
    data: { bountyCr: 200, thrownByPlayerUntil: 10 },
  });
  tickKiller(state, bus, 1);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills.length, 1, 'one room kill');
  assert.equal(kills[0].payload.killerId, 'sinkhole');
  assert.equal(kills[0].payload.line, 'Off the edge of the world.');
  assert.equal(kills[0].payload.playerCredited, true);
  assert.equal(kills[0].payload.bountyCr, 500, '200 x 2.5');
  const grants = bus.find('economy:grantCredits');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].payload.amount, 500);
  const toasts = bus.find('toast').filter((t) => t.payload.text === 'Off the edge of the world.');
  assert.equal(toasts.length, 1, 'the dry line fires once per kill');
  assert.equal(hostile.alive, false, 'the hostile is dead');
  assert.equal(state.world.stageKillers.kills.sinkhole, 1, 'kill tally recorded');
});

test('sinkhole kill without attribution pays no bounty and says nothing', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: K.sinkhole.center.x + 400, z: K.sinkhole.center.z + 400 });
  spawn(state, { pos: { x: K.sinkhole.center.x + 30, z: K.sinkhole.center.z }, data: { bountyCr: 200 } });
  tickKiller(state, bus, 1);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills.length, 1);
  assert.equal(kills[0].payload.playerCredited, false);
  assert.equal(kills[0].payload.bountyCr, 0);
  assert.equal(bus.find('economy:grantCredits').length, 0, 'no credits without attribution');
  assert.equal(bus.find('toast').filter((t) => t.payload.text === 'Off the edge of the world.').length, 0);
});

test('sinkhole: minimum bounty 450 when the hostile carries no bounty of its own', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: K.sinkhole.center.x + 400, z: K.sinkhole.center.z + 400 });
  playerPushed(state, spawn(state, { pos: { x: K.sinkhole.center.x + 30, z: K.sinkhole.center.z } }));
  tickKiller(state, bus, 1);
  const grants = bus.find('economy:grantCredits');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].payload.amount, 450, 'unset base bounty pays the 450 floor');
});

test('sinkhole: the player inside the core takes crush damage and one warning, no instant death', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  const player = bootPlayer(state, { x: K.sinkhole.center.x + 20, z: K.sinkhole.center.z });
  tickKiller(state, bus, 1);
  assert.ok(player.hull < 200, `crush damage applied (hull ${player.hull})`);
  assert.ok(player.hull > 0, 'heavy crush, not instant collapse');
  const warns = bus.find('toast').filter((t) => /the room is killing you/.test(t.payload.text));
  assert.equal(warns.length, 1, 'exactly one warning');
});

test('sinkhole: bodies outside the outer radius are untouched, docked is safe', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const far = spawn(state, { pos: { x: 0, z: 0 }, data: {} });
  tickKiller(state, bus, 1);
  assert.equal(bus.find('stageKiller:kill').length, 0);
  assert.equal(far.alive, true);
  // Docked safety: even inside the core nothing acts while docked.
  state.ui.docked = true;
  const inside = spawn(state, { pos: { x: K.sinkhole.center.x + 20, z: K.sinkhole.center.z }, data: {} });
  tickKiller(state, bus, 1);
  assert.equal(inside.alive, true, 'docked-safe: no kills while docked');
});

test('a protected ship refuses the room: no pay, no message, and the room still has it afterwards', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const helpers = realRouter(state, bus);
  const ship = spawn(state, {
    pos: { x: K.sinkhole.center.x + 30, z: K.sinkhole.center.z }, data: { thrownByPlayerUntil: 10 },
  });
  ship.flags = { invuln: true };
  tickKiller(state, bus, 0.5, helpers);
  assert.equal(ship.alive, true);
  assert.equal(bus.find('stageKiller:kill').length, 0);
  assert.equal(bus.find('economy:grantCredits').length, 0);
  assert.equal(state.world.stageKillers.kills.sinkhole, undefined);

  ship.flags.invuln = false;
  tickKiller(state, bus, 0.5, helpers);
  assert.equal(ship.alive, false);
  assert.equal(bus.find('stageKiller:kill').length, 1);
  assert.equal(bus.find('economy:grantCredits').length, 1);
});

test('a civilian thrown into the room dies on the player\'s account and pays nothing', () => {
  for (const team of [0, 2]) {
    const state = makeState(K.sinkhole.sectorId);
    const bus = makeBus();
    bootPlayer(state, { x: 0, z: 0 });
    const helpers = realRouter(state, bus);
    const civilian = playerPushed(state, spawn(state, {
      team, pos: { x: K.sinkhole.center.x + 30, z: K.sinkhole.center.z },
      data: { bountyCr: 200, thrownByPlayerUntil: 10 },
    }));
    tickKiller(state, bus, 0.5, helpers);
    assert.equal(civilian.alive, false);
    assert.equal(bus.find('entity:killed')[0].payload.killerId, 1, 'the law still hears who did it');
    assert.equal(bus.find('stageKiller:kill')[0].payload.bountyCr, 0);
    assert.equal(bus.find('economy:grantCredits').length, 0);
    assert.equal(bus.find('toast').length, 0);
  }
});

test('a throw older than its window earns nothing', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const hostile = playerPushed(state, spawn(state, {
    pos: { x: K.sinkhole.center.x + 30, z: K.sinkhole.center.z },
    data: { bountyCr: 200, thrownByPlayerUntil: 4, lastThrowerId: 1 },
  }));
  state.simTime = 60;
  tickKiller(state, bus, 0.5);
  assert.equal(hostile.alive, false);
  assert.equal(bus.find('stageKiller:kill')[0].payload.playerCredited, false);
  assert.equal(bus.find('economy:grantCredits').length, 0);
});

// ── Planet limb ──────────────────────────────────────────────────────────────
test('planet limb: re-entry heat accumulates and the streak cue fires once', () => {
  const state = makeState(K.planet_limb.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const body = spawn(state, {
    pos: { x: K.planet_limb.center.x + 300, z: K.planet_limb.center.z }, // outer band, outside burn band
    vel: { x: 100, z: 0 }, data: {},
  });
  tickKiller(state, bus, 1);
  assert.ok(body.data.reentryHeat > 0, 're-entry heat accumulates');
  assert.equal(body.data.reentryStreaked, true, 'streak cue threshold crossed');
  const streaks = bus.find('presentation:vfxCue').filter((v) => v.payload.id === 'thermal.mark');
  assert.equal(streaks.length, 1, 'the streak cue fires exactly once');
  assert.equal(body.alive, true, 'slow drift in the outer band does not burn up');
});

test('planet limb: the atmosphere slows a body the physics solver owns', async () => {
  const state = makeState(K.planet_limb.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const { x, z } = K.planet_limb.center;
  const body = makeCraft(2, { x: x + 250, z, vx: 40 });
  state.entities.set(body.id, body);
  state.entityList.push(body);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: 1 / 60 });
  try {
    for (let i = 0; i < 60; i++) {
      tickKiller(state, bus, 1 / 60);
      owner.syncFromEntities([body]);
      owner.step(1 / 60);
    }
    const kept = Math.exp(-K.planet_limb.dragPerS);
    assert.ok(Math.abs(body.vel.x / 40 - kept) < 0.02, `a second of drag keeps ${kept} of the speed, not ${body.vel.x / 40}`);
  } finally { owner.dispose(); }
});

test('planet limb: a hostile thrown into the kill radius burns up for the dry line', () => {
  const state = makeState(K.planet_limb.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const hostile = spawn(state, {
    pos: { x: K.planet_limb.center.x + 60, z: K.planet_limb.center.z },
    data: { bountyCr: 300 },
  });
  playerPushed(state, hostile);
  tickKiller(state, bus, 1);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills.length, 1);
  assert.equal(kills[0].payload.line, 'Burned up on entry.');
  assert.equal(kills[0].payload.bountyCr, 750, '300 x 2.5');
  assert.equal(hostile.alive, false);
});

test('planet limb: a fast hostile crossing the burn band ignites outside the kill radius', () => {
  const state = makeState(K.planet_limb.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  // killRadius 115 x 1.6 = 184 burn band; at 150 WU out with speed 80 the body burns.
  const hostile = spawn(state, {
    pos: { x: K.planet_limb.center.x + 150, z: K.planet_limb.center.z },
    vel: { x: 80, z: 0 },
  });
  playerPushed(state, hostile);
  tickKiller(state, bus, 1);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills.length, 1, 'speed in the burn band ignites');
  assert.equal(kills[0].payload.bountyCr, 450);
});

// ── Star corona ──────────────────────────────────────────────────────────────
test('star corona: heat accumulates on the 14 s flare cadence and cooks a hostile out', () => {
  const state = makeState(K.star_corona.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const hostile = spawn(state, {
    pos: { x: K.star_corona.center.x + 300, z: K.star_corona.center.z }, // outer band, outside killRadius
  });
  tickKiller(state, bus, 2);
  playerPushed(state, hostile);
  assert.ok(hostile.data.coronaHeat > 0, 'cook heat accumulates');
  assert.equal(hostile.alive, true, 'two seconds is not yet cooked');
  // Halfway down the band it gains 18 a second after cooling: the cook threshold 100 takes about 5.6 s.
  tickKiller(state, bus, 4);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills.length, 1, 'cooked to threshold');
  assert.equal(kills[0].payload.line, 'Cooked in the corona.');
  assert.equal(kills[0].payload.playerCredited, true);
  assert.equal(kills[0].payload.bountyCr, 450);
});

test('star corona: kill-radius hostile dies immediately with flare pushes outward', () => {
  const state = makeState(K.star_corona.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  const hostile = spawn(state, {
    pos: { x: K.star_corona.center.x + 60, z: K.star_corona.center.z },
  });
  tickKiller(state, bus, 0.5);
  assert.equal(hostile.alive, false);
  const kills = bus.find('stageKiller:kill');
  assert.equal(kills[0].payload.line, 'Cooked in the corona.');
});

/** Fly one body on a straight line through the corona, `closest` WU off its centre. */
function coronaPass(type, closest) {
  const state = makeState(K.star_corona.sectorId);
  const bus = makeBus();
  const { x, z } = K.star_corona.center;
  const flier = type === 'player' ? bootPlayer(state, { x: x - 600, z: z + closest })
    : spawn(state, { pos: { x: x - 600, z: z + closest } });
  if (type !== 'player') bootPlayer(state, { x: 0, z: 0 });
  for (let i = 0; i < 60 * 12 && flier.alive; i++) {
    flier.pos.x += 100 / 60;
    tickKiller(state, bus, 1 / 60);
  }
  return { state, bus, flier };
}

test('star corona: a pass along the rim is safe and a deep one is not', () => {
  assert.equal(coronaPass('ship', 420).flier.alive, true);
  assert.equal(coronaPass('ship', 160).flier.alive, false);
  const rim = coronaPass('player', 420).flier;
  assert.equal(rim.hull, 200);
  assert.ok(coronaPass('player', 160).flier.hull < 200);
});

test('star corona: the hull cools once it leaves, so the next rim pass starts cold', () => {
  const { state, bus, flier } = coronaPass('player', 160);
  assert.equal(state.world.stageKillers.corona.inside, false);
  assert.ok(state.world.stageKillers.corona.heat > 0, 'still hot on the way out');
  tickKiller(state, bus, 10);
  assert.equal(state.world.stageKillers.corona, null, 'cold and clear');
  flier.pos.z = K.star_corona.center.z + 420;
  flier.pos.x = K.star_corona.center.x;
  const hull = flier.hull;
  tickKiller(state, bus, 5);
  assert.equal(flier.hull, hull);
  assert.equal(state.world.stageKillers.corona.inside, true);
});

test('star corona: a flare comes on its 14 second beat, never because somebody arrived', () => {
  const state = makeState(K.star_corona.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: K.star_corona.center.x + 300, z: K.star_corona.center.z });
  state.simTime = 20;
  tickKiller(state, bus, 1);
  assert.equal(bus.find('presentation:vfxCue').length, 0);
  state.simTime = 27;
  tickKiller(state, bus, 2);
  assert.equal(bus.find('presentation:vfxCue').length, 1);
});

test('every damage type the game data names has its own channel split', async () => {
  const seen = new Set();
  const visited = new Set();
  const walk = (value) => {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    if (typeof value.damageType === 'string') seen.add(value.damageType);
    for (const child of Object.values(value)) walk(child);
  };
  for (const data of await Promise.all([
    import('../src/data/weapons.js'), import('../src/data/combatDefs.js'), import('../src/data/bombs.js'),
    import('../src/data/emergentPrimitives.js'), import('../src/data/hazardTotems.js'), import('../src/data/saucer.js'),
    import('../src/data/swarmBossTricks.js'), import('../src/data/stageKillers.js'),
    import('../src/data/encounters/705-the-nest.js'), import('../src/data/encounters/8305-countersign.js'),
  ])) walk({ ...data });
  assert.ok(seen.has('crush') && seen.has('energy'));
  for (const type of seen) assert.ok(Object.hasOwn(DAMAGE_TYPE_CHANNELS, type), type);
  assert.equal(scalarHitToDamagePacket({ damage: 10, damageType: 'crush' }).channels.kinetic, 10);
});

// ── Mode gating ──────────────────────────────────────────────────────────────
test('stage killers stay silent in Swarm and outside their sectors', () => {
  const state = makeState(K.sinkhole.sectorId);
  const bus = makeBus();
  bootPlayer(state, { x: 0, z: 0 });
  state.run = { kind: 'survival' };
  spawn(state, { pos: { x: K.sinkhole.center.x + 20, z: K.sinkhole.center.z } });
  tickKiller(state, bus, 1);
  assert.equal(bus.find('stageKiller:kill').length, 0, 'never in Swarm');
  // Wrong sector: nothing acts.
  const state2 = makeState('sector_helios_prime');
  const bus2 = makeBus();
  bootPlayer(state2, { x: 0, z: 0 });
  spawn(state2, { pos: { x: K.sinkhole.center.x + 20, z: K.sinkhole.center.z } });
  tickKiller(state2, bus2, 1);
  assert.equal(bus2.find('stageKiller:kill').length, 0, 'sector-matched only');
});

// ── Tumbler Vault Heist ──────────────────────────────────────────────────────
function bootHeist() {
  const state = makeState(TV.sector);
  const bus = makeBus();
  let nextId = 100;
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
  const inst = Object.assign(
    Object.create(Object.getPrototypeOf(tumblerVaultHeistPlant)), tumblerVaultHeistPlant);
  inst.init({ state, bus, helpers, registry: { get: () => null } });
  const player = spawn(state, { id: 1, type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 200 });
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function heistTick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 6);   // the plant door's six turns a second
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 6;
    carryBodies(state, 1 / 6);
    inst.update(1 / 6, state);
  }
}

function spawnTheVault(h) {
  h.player.pos.x = TV.anchor.x + 100;
  h.player.pos.z = TV.anchor.z;
  heistTick(h.inst, h.state, 0.2);
  assert.ok(h.inst._spawned, 'vault set piece lazy-spawned');
  assert.ok(h.inst._vaultId != null, 'the vault exists');
  assert.equal(h.inst._clampIds.length, 2, 'two clamps');
  assert.equal(h.inst._sentryIds.length, 2, 'two sentries');
}

test('tumbler heist: cold drift keeps sentries calm; a loud approach wakes them', () => {
  const h = bootHeist();
  // Cold approach: speed zero. Spawn happens inside activation radius.
  spawnTheVault(h);
  assert.equal(h.bus.find('tumblerVault:sentriesAlerted').length, 0, 'cold drift stays calm');
  // Boost loud right next to the vault.
  h.player.vel.x = 60;
  heistTick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find('tumblerVault:sentriesAlerted').length, 1, 'loud approach wakes them');
  const alertToast = h.bus.find('toast').filter((t) => /sentries wake/.test(t.payload.text));
  assert.equal(alertToast.length, 1);
});

test('tumbler heist: cloaked approach stays quiet even at speed', () => {
  const h = bootHeist();
  h.state.massline2 = { cloak: { active: true } };
  spawnTheVault(h);
  h.player.vel.x = 60;
  heistTick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find('tumblerVault:sentriesAlerted').length, 0, 'cloak holds the patrol calm');
});

test('tumbler heist end-to-end: clamps, unseal, prototype, grantModule, radio key, town notice', () => {
  const h = bootHeist();
  spawnTheVault(h);
  const granted = [];
  h.bus.on('ships:grantModule', (p) => granted.push(p));

  // Latch clamp 0 and drag it free: the player winches it off the anchor.
  const clamp0 = h.state.entities.get(h.inst._clampIds[0]);
  const clamp1 = h.state.entities.get(h.inst._clampIds[1]);
  h.state.combat.attachments.byId.a1 = { targetId: clamp0.id, ownerId: 1 };
  h.player.pos.x = TV.anchor.x - 200; // haul west — clamp 0 sits on the west flank
  h.player.pos.z = TV.anchor.z;
  heistTick(h.inst, h.state, 3);
  assert.equal(h.bus.find('tumblerVault:clampPulled').length, 1, 'first clamp ripped free');
  delete h.state.combat.attachments.byId.a1;

  assert.equal(h.bus.find('tumblerVault:unsealed').length, 0, 'one clamp is not enough');

  h.state.combat.attachments.byId.a2 = { targetId: clamp1.id, ownerId: 1 };
  h.player.pos.x = TV.anchor.x + 200; // haul east — clamp 1 on the east flank
  heistTick(h.inst, h.state, 3);
  assert.equal(h.bus.find('tumblerVault:clampPulled').length, 2, 'both clamps free');
  assert.equal(h.bus.find('tumblerVault:unsealed').length, 1, 'the vault unseals');
  const unsealToast = h.bus.find('toast').filter((t) => /Tumbler ejects free/.test(t.payload.text));
  assert.equal(unsealToast.length, 1);
  assert.ok(h.inst._prototypeId != null, 'the prototype crate ejects');
  const proto = h.state.entities.get(h.inst._prototypeId);
  assert.equal(proto.data.scanLabel, 'TUMBLER PROTOTYPE');
  assert.equal(proto.data.tetherable, true);

  // Fly to the prototype and collect it.
  h.player.pos.x = proto.pos.x;
  h.player.pos.z = proto.pos.z;
  heistTick(h.inst, h.state, 0.2);
  assert.equal(h.state.world.tumblerVaultClaimed, true, 'claimed once');
  assert.equal(granted.length, 1, 'exactly one module grant');
  assert.equal(granted[0].defId, 'wpn_tumbler_m');
  assert.equal(h.bus.find('tumblerVault:claimed').length, 1);
  const claimToast = h.bus.find('toast').filter((t) => /ready to fit at any Shipyard/.test(t.payload.text));
  assert.equal(claimToast.length, 1);

  // Duplicate-claim guard: hovering longer grants nothing more.
  heistTick(h.inst, h.state, 1);
  assert.equal(granted.length, 1, 'no duplicate grant');

  // Static radio: the exact Lane Nine key.
  assert.deepEqual(deriveBandEventKeys('tumblerVault:claimed', {}, h.state), ['player.tumbler_vault_heist']);

  // Next town notices on the next dock, once.
  assert.equal(h.bus.find('tumblerVault:townNoticed').length, 0);
  h.bus.emit('dock:docked', { stationId: 'station_x' });
  assert.equal(h.bus.find('tumblerVault:townNoticed').length, 1);
  const noticeToast = h.bus.find('toast').filter((t) => /word of the Sedna Tumbler/.test(t.payload.text));
  assert.equal(noticeToast.length, 1);
  h.bus.emit('dock:docked', { stationId: 'station_y' });
  assert.equal(h.bus.find('tumblerVault:townNoticed').length, 1, 'town notice fires once only');
});

test('tumbler heist: towing the prototype 220 clear claims it too', () => {
  const h = bootHeist();
  spawnTheVault(h);
  // Rip both clamps via the rated-release burst path.
  h.bus.emit('tether:releaseRated', { targetId: h.inst._clampIds[0] });
  h.bus.emit('tether:releaseRated', { targetId: h.inst._clampIds[1] });
  heistTick(h.inst, h.state, 0.2);
  assert.ok(h.inst._unsealed, 'burst snaps count as clamp pulls');
  const proto = h.state.entities.get(h.inst._prototypeId);
  // Drag the crate far clear of the vault, player staying behind.
  proto.pos.x = TV.anchor.x + 260;
  proto.pos.z = TV.anchor.z;
  h.player.pos.x = TV.anchor.x;
  h.player.pos.z = TV.anchor.z;
  heistTick(h.inst, h.state, 0.2);
  assert.equal(h.state.world.tumblerVaultClaimed, true, 'towed clear counts as a claim');
});

test('tumbler heist: a claimed vault never respawns', () => {
  const h = bootHeist();
  h.state.world.tumblerVaultClaimed = true;
  h.player.pos.x = TV.anchor.x + 100;
  h.player.pos.z = TV.anchor.z;
  heistTick(h.inst, h.state, 0.5);
  assert.equal(h.inst._spawned, false, 'no set piece once claimed');
});

test('tumbler heist: ships.js grantModule seam really lands wpn_tumbler_m in moduleInventory', async () => {
  // The canonical seam: bus.emit('ships:grantModule') -> ships.grantModule -> moduleInventory.
  const { ships } = await import('../src/systems/ships.js');
  const inst = Object.create(ships);
  const state = { player: { moduleInventory: [] }, entities: new Map() };
  const bus = makeBus();
  inst.state = state;
  inst.bus = bus;
  inst.nextInstanceId = (() => { let n = 1; return () => `inst-${n++}`; })();
  bus.on('ships:grantModule', (p) => inst.grantModule({
    defId: p && p.defId,
    reason: (p && p.reason) || 'reward',
    provenance: p && p.provenance,
    condition: p && p.condition,
  }));
  bus.emit('ships:grantModule', {
    defId: 'wpn_tumbler_m', reason: 'tumbler_vault_heist',
    provenance: { label: 'Tumbler — cracked out of the Sedna prototype vault', source: 'tumbler_vault_heist' },
  });
  assert.equal(state.player.moduleInventory.length, 1, 'the prototype lands in the inventory');
  assert.equal(state.player.moduleInventory[0].defId, 'wpn_tumbler_m');
  assert.equal(state.player.moduleInventory[0].provenance.source, 'tumbler_vault_heist');
});
