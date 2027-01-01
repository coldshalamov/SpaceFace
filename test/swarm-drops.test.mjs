// A01-03 — the eight Swarm drops. Payload shapes here are the ones the game sends:
//   massline:throw       masslineThrow.js runtime.lastThrow ({ payloadId, ... })
//   tether:whipImpact    masslineImpacts.js ({ targetId: the mass, victimId, slung, rating })
//   pickup:collected     mining.js ({ pickupId, collectorId, kind, ... })
//   run:awardRequested   survivalRewards / swarmBrood ({ credits, reason, wave })
//   weapon mounts        ships.js makeWeaponRuntime ({ defId, _cooldown, _heat, ... })
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState, validateRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { runSession } from '../src/systems/runSession.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_TAP_RECORD_KIND } from '../src/data/swarmMods.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { buildWeaponList } from '../src/systems/shipSpec.js';
import { weapons } from '../src/systems/weapons.js';
import { normalizeDamagePacket } from '../src/combat/damage.js';
import { mining, swarmDropMagnetRange } from '../src/systems/mining.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import {
  PRODUCTION_INIT_ORDER,
  PRODUCTION_UPDATE_ORDER,
  getSystemClock, getSystemModeScope,
} from '../src/runtime/authoritativeSystemManifest.js';
import {
  SWARM_DROP_KIND,
  SWARM_DROP_INTERVAL,
  SWARM_DROP_TTL_S,
  SWARM_DROP_DEFS,
  SWARM_DROP_BY_ID,
  SWARM_DROP_ARENA_RADIUS,
} from '../src/data/swarmDrops.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';

const SEED = 4242;
const WEAPON_DEF = WEAPON_BY_ID.get('wpn_autocannon_s');

function boot({ seed = SEED, registryStub = {} } = {}) {
  const state = createGameState(seed);
  const bus = createBus();
  const emitted = [];
  const wrapped = {
    on: bus.on.bind(bus),
    off: bus.off.bind(bus),
    once: bus.once.bind(bus),
    emit(event, payload) {
      emitted.push({ event, payload });
      bus.emit(event, payload);
    },
  };
  const damage = [];
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { ...spec.pos } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      wrapped.emit('entity:spawned', { id, type: entity.type, entity });
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return false;
      entity.alive = false;
      state.entities.delete(id);
      const idx = state.entityList.indexOf(entity);
      if (idx !== -1) state.entityList.splice(idx, 1);
      wrapped.emit('entity:destroyed', { id, entity });
      return true;
    },
    routeCombatDamage(request) { damage.push(request); return { ok: true }; },
  };
  const player = {
    id: state.nextEntityId++,
    alive: true,
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    type: 'ship',
    hull: 200,
    hullMax: 200,
    data: {
      weapons: [
        // The real mount shape: it names its def by defId, and has no impulsePerHit of its own.
        { defId: 'wpn_autocannon_s', dmg: 10, _heat: 45, _cooldown: 1.2, _lockUntil: 105 },
        // A mount that carries its own knockback override (ships.js: mount-margin hulls).
        { defId: 'wpn_autocannon_s', dmg: 10, _heat: 80, _cooldown: 2, impulsePerHit: 21, _lockUntil: 105 },
      ],
      _weaponVenting: true,
    },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 100;
  state.tick = 6000;
  const registry = { get: (id) => id === 'swarmDrops' ? swarmDrops : registryStub[id] || null };
  const ctx = { state, bus: wrapped, helpers, registry };
  runSession.init(ctx);
  swarmDrops.init(ctx);
  wrapped.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId: 'helios_core' });
  return { state, bus: wrapped, emitted, helpers, player, damage };
}

function body(h, { team = 3, mass = 20, hull = 50, pos = { x: 40, z: 0 } } = {}) {
  const id = h.state.nextEntityId++;
  const e = {
    id, alive: true, type: 'ship', team, mass, hull, hullMax: hull, shield: 0,
    pos: { ...pos }, vel: { x: 0, z: 0 },
    data: { runCohort: SURVIVAL_COHORT_TAG, combat: { targetId: h.state.playerId } },
  };
  h.state.entities.set(id, e);
  h.state.entityList.push(e);
  return e;
}

function kill(h, n = 1) {
  for (let i = 0; i < n; i++) {
    const v = body(h);
    v.alive = false;
    h.bus.emit('entity:killed', { id: v.id, killerId: h.state.playerId, type: 'ship', pos: { ...v.pos }, victim: v });
  }
}

const liveDrops = (h) => h.state.entityList.filter(
  (e) => e.alive !== false && e.type === 'pickup' && e.data && e.data.kind === SWARM_DROP_KIND,
);

function forceDrop(h, dropId, index = 100) {
  return h.helpers.spawnEntity({
    type: 'pickup', pos: { x: 10, z: 10 },
    data: { kind: SWARM_DROP_KIND, dropId, swarmDrop: true, swarmDropIndex: index, amount: 1 },
  });
}

function scoop(h, drop) {
  h.bus.emit('pickup:collected', { pickupId: drop.id, collectorId: h.state.playerId, kind: drop.data.kind, amount: 1 });
}

function fire(h, w, shooter = h.player) {
  return weapons._spawnProjectile.call(h, shooter, w, WEAPON_BY_ID.get(w.defId), 0, null, false,
    h.state, { muzzle: shooter.pos }).data.damagePacket.impulse;
}

// ---- production route ---------------------------------------------------------------------

test('swarmDrops is in the production manifest, clocked, and initialised through the real runtime', () => {
  assert.ok(PRODUCTION_INIT_ORDER.includes('swarmDrops'), 'init order');
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('swarmDrops'), 'update order');
  assert.ok(getSystemClock('swarmDrops'), 'declared clock');
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: SEED });
  try {
    const owner = runtime.getSystem('swarmDrops');
    assert.ok(owner, 'the worker runtime materialises it');
    assert.deepEqual(getSystemModeScope('swarmDrops'), ['swarm']);
    assert.ok(owner._unsubs.length > 0, 'and init() ran against the bus');
  } finally {
    if (typeof runtime.dispose === 'function') runtime.dispose();
  }
});

// ---- cadence, caps, TTL, determinism ---------------------------------------------------------

const earned = h => h.emitted.filter(e => e.event === 'swarm:dropCollected' && e.payload.automatic);

test('one immediate bonus per 12 kills, no missed streaks or floor pickups', () => {
  const h = boot();
  kill(h, SWARM_DROP_INTERVAL - 1);
  assert.equal(earned(h).length, 0);
  kill(h);
  assert.equal(earned(h).length, 1);
  const bonus = earned(h)[0].payload;
  assert.equal(bonus.durationS, SWARM_DROP_BY_ID.get(bonus.dropId).durationS);
  assert.deepEqual(bonus.pos, { x: 40, z: 0 });
  assert.ok(h.emitted.some(e => e.event === 'toast' && e.payload.text.includes(bonus.name)));
  kill(h, SWARM_DROP_INTERVAL * 5);
  assert.equal(earned(h).length, 6, 'a hot streak cannot exhaust physical pickup slots');
  assert.equal(liveDrops(h).length, 0);
  assert.equal(h.emitted.some(e => e.event === 'swarm:dropDropped'), false);
});

test('a raised offer keeps its height from spawn through chime and collection, floor receipts stay planar', () => {
  const h = boot();
  for (const y of [-22, 0, 13]) {
    h.emitted.length = 0;
    h.bus.emit('swarm:dropRequested', { dropId: 'magnet', pos: { x: 20, y, z: 0 } });
    const [offer] = liveDrops(h);
    const expected = y ? { x: 20, y, z: 0 } : { x: 20, z: 0 };
    assert.deepEqual(offer.pos, expected);
    assert.deepEqual(h.emitted.find(e => e.event === 'swarm:dropDropped').payload.pos, expected);
    assert.deepEqual(h.emitted.find(e => e.event === 'audio:cue' && e.payload.id === 'sfx_vent_chime').payload.position, expected);
    h.bus.emit('pickup:collected', { pickupId: offer.id, collectorId: h.player.id, kind: SWARM_DROP_KIND });
    assert.deepEqual(h.emitted.find(e => e.event === 'swarm:dropCollected').payload.pos, expected);
  }
});

test('a Black Friday offer remains an optional floor item with its original TTL', () => {
  const h = boot();
  h.bus.emit('swarm:dropRequested', { dropId: 'magnet', pos: { x: 20, z: 0 } });
  const [offer] = liveDrops(h);
  assert.equal(offer.data.despawnAt, 100 + SWARM_DROP_TTL_S);
  h.state.simTime = 100 + SWARM_DROP_TTL_S + 0.1;
  swarmDrops.update(1 / 60);
  assert.equal(liveDrops(h).length, 0);
});

test('the same run seed deals the same drops; weights are equal with free_forge at a quarter', () => {
  const run = (seed) => {
    const h = boot({ seed });
    kill(h, SWARM_DROP_INTERVAL * 2);
    const ids = earned(h).map((e) => e.payload.dropId);
    assert.equal(ids.length, 2);
    return ids;
  };
  assert.deepEqual(run(777), run(777));
  assert.equal(SWARM_DROP_BY_ID.get('free_forge').weight, 0.25);
  assert.equal(SWARM_DROP_DEFS.filter((d) => d.weight === 1).length, 7);
  const h = boot();
  assert.equal(SWARM_DROP_DEFS.length, 8);
  void h;
});

test('ambient traffic (no run cohort mark) never drops', () => {
  const h = boot();
  for (let i = 0; i < 30; i++) {
    const v = body(h);
    delete v.data.runCohort;
    h.bus.emit('entity:killed', { id: v.id, killerId: h.state.playerId, victim: v, pos: { ...v.pos } });
  }
  assert.equal(liveDrops(h).length, 0);
  assert.equal(earned(h).length, 0);
});

test('earned bonuses tell the pilot what changed and how long it lasts', () => {
  const effects = {
    full_rack: /guns and powers ready/i,
    heavy_hands: /2× gun knockback/i,
    dead_weight: /throws kill.*heavies lose 60%/i,
    magnet: /pull loot.*\+50% kill Scrap/i,
    big_bang: /room-wide Shove/i,
    double_scrap: /2× Scrap/i,
    loose_cannon: /Rope.*auto-turret/i,
    free_forge: /next job on the house/i,
  };
  for (const def of SWARM_DROP_DEFS) {
    const h = boot();
    swarmDrops._applyDrop(def, h.player, null, h.state.run);
    const toast = h.emitted.find(e => e.event === 'toast' && e.payload.text.includes(def.name))?.payload;
    assert.ok(toast, def.id);
    assert.match(toast.text, effects[def.id]);
    if (def.durationS) assert.ok(toast.text.includes(`${def.durationS}s`), def.id);
    assert.equal(toast.ttl, 3);
  }
});

test('the eight floor pickup quips are exactly the spec, 2.5 s', () => {
  const lines = {
    full_rack: 'Reload, darling.', heavy_hands: "Oh, now you've done it.",
    dead_weight: 'Throw something. Anything.', magnet: 'Tidy.', big_bang: 'Everybody out.',
    double_scrap: 'The sponsors are generous.', loose_cannon: "It's not house-trained.",
    free_forge: 'On the house. Once.',
  };
  for (const [id, text] of Object.entries(lines)) {
    const h = boot({ registryStub: { fields: { deployOneOffShove() {} }, weapons: {} } });
    scoop(h, forceDrop(h, id));
    const toast = h.emitted.find((e) => e.event === 'toast');
    assert.equal(toast.payload.text, text, id);
    assert.equal(toast.payload.ttl, 2.5);
  }
});

test('a scooped drop cannot be claimed twice', () => {
  const h = boot();
  const d = forceDrop(h, 'magnet');
  scoop(h, d);
  const first = h.state.swarmDropMagnetUntil;
  h.state.swarmDropMagnetUntil = null;
  scoop(h, d);
  assert.equal(h.state.swarmDropMagnetUntil, null);
  assert.ok(first > 100);
});

test('an NPC collision leaves the perk available for the player to scoop once', () => {
  const sim = createSimulation({ seed: SEED, systems: [swarmDrops], updateOrder: [] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED }),
      { wave: 1, phase: 'active' });
    const pos = { x: 25, z: -10 };
    const player = sim.spawn({ type: 'ship', team: 1, pos, radius: 8 });
    const other = sim.spawn({ type: 'ship', team: 3, pos, radius: 8 });
    state.playerId = player.id;
    bus.emit('swarm:dropRequested', { dropId: 'magnet', pos });
    const [drop] = liveDrops({ state });
    assert.ok(drop?.alive, 'the Swarm owner spawned the perk');

    const contact = Object.assign(Object.create(physics), { state, bus, _diag: { pickupCollections: 0 } });
    const miner = Object.assign(Object.create(mining), { state, bus });
    const receipts = [];
    const perks = [];
    bus.on('pickup:collected', p => receipts.push([p.acceptedAmount, p.rejectedAmount]));
    bus.on('swarm:dropCollected', p => perks.push(p));

    assert.equal(contact._tryCollectPickup(drop, other), false, 'an NPC cannot claim a player perk');
    assert.equal(state.entities.get(drop.id), drop);
    assert.equal(drop.alive, true);
    assert.equal(drop.data.amount, 1);
    assert.equal(state.swarmDropMagnetUntil, null);
    assert.equal(perks.length, 0);

    assert.equal(miner._collectPickupViaEvent(drop, player).accepted, 1);
    assert.equal(drop.alive, false);
    assert.ok(state.swarmDropMagnetUntil > state.simTime);
    assert.deepEqual(receipts, [[0, 1], [1, 0]]);
    bus.emit('pickup:collected', { pickupId: drop.id, collectorId: player.id, amount: 1 });
    assert.deepEqual(perks.map(p => p.id), [drop.id]);
  } finally { sim.dispose(); }
});

// ---- Heavy Hands ------------------------------------------------------------------------------

test('Heavy Hands doubles each fired impulse without modifying mounts or enemy fire', () => {
  const h = boot();
  const [a, b] = h.player.data.weapons;
  const baseA = fire(h, a).magnitude;
  const baseB = fire(h, b).magnitude;
  assert.ok(baseA > 0 && baseB > 0, 'fixture guns have knockback');
  assert.equal(baseA, WEAPON_DEF.impulsePerHit);
  assert.equal(baseB, 21);
  scoop(h, forceDrop(h, 'heavy_hands'));
  assert.equal(fire(h, a).magnitude, baseA * 2, 'mount that inherits its def');
  assert.equal(fire(h, b).magnitude, 42, 'mount with its own override');
  assert.equal(fire(h, { ...a }, body(h)).magnitude, baseA);
  assert.equal('impulsePerHit' in a, false);
  assert.equal(b.impulsePerHit, 21);
  h.state.simTime = 120;
  assert.equal(fire(h, a).magnitude, baseA, 'expires even if weapons tick before drops');
  assert.equal(fire(h, b).magnitude, baseB);
  swarmDrops.update(1 / 60);
  assert.equal(fire(h, a).magnitude, baseA);
  assert.equal(b.impulsePerHit, 21);
  assert.equal(a._heavyHandsSaved, undefined);
});

test('earned Heavy Hands follows rebuilt and replacement guns, refreshes once and expires exactly', () => {
  const h = boot({ seed: 1 });
  const refit = id => {
    h.player.data.weapons = buildWeaponList(SHIP_BY_ID.get('ship_hornet'), [id], true, null, false);
    return h.player.data.weapons[0];
  };
  const gun = refit(WEAPON_DEF.id);
  const base = fire(h, gun).magnitude;
  kill(h, SWARM_DROP_INTERVAL);
  assert.equal(earned(h)[0].payload.dropId, 'heavy_hands');
  assert.equal(fire(h, gun).magnitude, base * 2);
  const rebuilt = refit(gun.defId);
  assert.notEqual(rebuilt, gun);
  assert.equal(fire(h, rebuilt).magnitude, base * 2);
  const replacement = refit('wpn_concussion_cannon_s');
  const normal = WEAPON_BY_ID.get(replacement.defId).impulsePerHit;
  const inFlight = fire(h, replacement);
  assert.equal(inFlight.magnitude, normal * 2);
  h.state.simTime = 110;
  scoop(h, forceDrop(h, 'heavy_hands'));
  h.state.simTime = 129.999;
  assert.equal(swarmDrops.isHeavyHandsActive(), true);
  assert.equal(fire(h, replacement).magnitude, normal * 2);
  h.state.simTime = 130;
  assert.equal(swarmDrops.isHeavyHandsActive(), false);
  assert.equal(fire(h, replacement).magnitude, normal);
  assert.equal(fire(h, refit(gun.defId)).magnitude, base);
  assert.equal(inFlight.magnitude, normal * 2);
});

test('Heavy Hands stacks with Overbore and expiry leaves the purchased knockback alone', () => {
  const h = boot();
  const gun = h.player.data.weapons[1];
  const wave = h.state.run.wave;
  h.bus.emit('run:modifierRecordRequested', {
    record: { kind: SWARM_TAP_RECORD_KIND, offerId: 'overbore', wave }, wave,
  });
  assert.equal(fire(h, gun).magnitude, 42);
  scoop(h, forceDrop(h, 'heavy_hands'));
  assert.equal(fire(h, gun).magnitude, 84);
  h.state.simTime = 120;
  assert.equal(fire(h, gun).magnitude, 42);
});

test('reset clears Heavy Hands and repairs doubled mounts from old saves', () => {
  for (const event of ['save:loaded', 'run:ended', 'run:started']) {
    const h = boot();
    scoop(h, forceDrop(h, 'heavy_hands'));
    const [a, b] = h.player.data.weapons;
    assert.equal(fire(h, b).magnitude, 42);
    if (event === 'save:loaded') {
      Object.assign(a, { impulsePerHit: 112, _heavyHandsSaved: { own: false, value: null } });
      Object.assign(b, { impulsePerHit: 42, _heavyHandsSaved: { own: true, value: 21 } });
    }
    h.bus.emit(event, {});
    assert.equal(fire(h, b).magnitude, 21);
    assert.equal('_heavyHandsSaved' in b, false);
    assert.equal(h.player.data.weapons[1].impulsePerHit, 21, event);
    assert.equal('impulsePerHit' in h.player.data.weapons[0], false, event);
    assert.equal(swarmDrops.isHeavyHandsActive(), false);
  }
});

// ---- Full Rack --------------------------------------------------------------------------------

test('Full Rack refills guns and every power through their owners', () => {
  const h = boot();
  h.state.fields = { schemaVersion: 1, cooldowns: { well: 9, repulsor: 8 } };
  h.state.player.massSeed = { cooldownUntil: 150 };
  h.state.bombs = { cooldownUntil: 140, cooldowns: { frag: 8 } };
  h.state.player.cargo = { items: { cmdty_impulse_charge: 2 }, capVolume: 100 };
  scoop(h, forceDrop(h, 'full_rack'));
  for (const w of h.player.data.weapons) {
    assert.equal(w._cooldown, 0);
    assert.equal(w._heat, 0);
  }
  assert.ok(!(h.player.data.weapons || []).some((w) => (w._lockUntil || 0) > h.state.simTime), 'vent lockout cleared');
  assert.deepEqual(h.state.fields.cooldowns, { well: 0, repulsor: 0 });
  assert.equal(h.state.player.massSeed.cooldownUntil, 0);
  assert.equal(h.state.bombs.cooldownUntil, 0);
  assert.equal(h.state.bombs.cooldowns.frag, 0);
  assert.deepEqual(h.state.player.cargo.items, { cmdty_impulse_charge: 2 });
});

// ---- Dead Weight ------------------------------------------------------------------------------

test('Dead Weight: a thrown body kills a light ship and takes 60% off a heavy, through the combat route', () => {
  const h = boot();
  scoop(h, forceDrop(h, 'dead_weight'));
  const rock = body(h, { team: 0, mass: 30 });
  h.bus.emit('massline:throw', { payloadId: rock.id, tick: 6000 });

  const light = body(h, { mass: 20, hull: 50 });
  h.bus.emit('tether:whipImpact', { targetId: rock.id, victimId: light.id, slung: true, rating: 'solid' });
  assert.equal(h.damage.length, 1);
  const req = h.damage[0];
  assert.equal(req.targetId, light.id);
  assert.equal(req.attackerId, h.state.playerId);
  const norm = normalizeDamagePacket(req.packet);
  assert.ok(norm.channels.kinetic >= light.hull, 'the combat owner reads a lethal hit (channels, not a bare damage field)');

  const heavy = body(h, { mass: 200, hull: 500 });
  h.bus.emit('tether:whipImpact', { targetId: rock.id, victimId: heavy.id, slung: true, rating: 'crushing' });
  const hv = normalizeDamagePacket(h.damage[1].packet);
  assert.equal(Math.round(hv.channels.kinetic), 300);

  // The several receipts of one touch land once.
  h.bus.emit('physics:impact', { aId: rock.id, bId: heavy.id, dp: 900 });
  assert.equal(h.damage.length, 2);
});

test('Dead Weight ignores unthrown bodies, friendlies and the player, and expires after 20 s', () => {
  const h = boot();
  scoop(h, forceDrop(h, 'dead_weight'));
  const rock = body(h, { team: 0 });
  const foe = body(h);
  h.bus.emit('physics:impact', { aId: rock.id, bId: foe.id, dp: 900 });
  assert.equal(h.damage.length, 0, 'not thrown');
  h.bus.emit('massline:throw', { payloadId: rock.id });
  const ally = body(h, { team: 1 });
  h.bus.emit('physics:impact', { aId: rock.id, bId: ally.id, dp: 900 });
  h.bus.emit('physics:impact', { aId: rock.id, bId: h.state.playerId, dp: 900 });
  assert.equal(h.damage.length, 0);
  h.state.simTime = 120.1;
  swarmDrops.update(1 / 60);
  h.bus.emit('physics:impact', { aId: rock.id, bId: foe.id, dp: 900 });
  assert.equal(h.damage.length, 0, 'window closed');
});

// ---- Magnet -----------------------------------------------------------------------------------

test('Magnet opens mining’s vacuum window for ordinary pickups and closes it', () => {
  const h = boot();
  assert.equal(swarmDropMagnetRange(h.state), 0);
  scoop(h, forceDrop(h, 'magnet'));
  assert.ok(swarmDropMagnetRange(h.state) > 1200, 'whole floor is inside the vacuum');
  h.state.simTime += 6;
  assert.equal(swarmDropMagnetRange(h.state), 0);
});

// ---- Big Bang ---------------------------------------------------------------------------------

test('Magnet and Double Scrap price direct kills once, expire in sim time and never inflate a returned purse', () => {
  const h = boot();
  const pay = (reason, expected) => {
    const before = h.state.run.credits;
    const killReward = { pos: { x: 1, y: 0, z: 0 }, vel: { x: 0, z: 0 }, count: 1, tier: 1, victimId: 3 };
    const mark = h.emitted.length;
    h.bus.emit('run:awardRequested', { credits: 10, reason, killReward });
    assert.equal(h.state.run.credits - before, expected);
    const payments = h.emitted.slice(mark).filter(e => e.event === 'combat:rewardPaid');
    assert.equal(payments.length, 1);
    assert.equal(payments[0].payload.credits, expected);
  };
  scoop(h, forceDrop(h, 'magnet', 101));
  pay('kill', 15);
  scoop(h, forceDrop(h, 'double_scrap', 102));
  pay('brood', 30);
  pay('swarm:theft', 10);
  h.state.simTime += 5;
  pay('kill', 20);
  h.state.simTime += 25;
  pay('kill', 10);
});

test('Big Bang asks the fields owner for one Shove of arena radius', () => {
  const calls = [];
  const h = boot({ registryStub: { fields: { deployOneOffShove: (r) => { calls.push(r); return 'f'; } } } });
  scoop(h, forceDrop(h, 'big_bang'));
  assert.deepEqual(calls, [SWARM_DROP_ARENA_RADIUS]);
  // 9a276345dd: the camera shakes for the pilot's own hull blow and hero beats only.
  assert.equal(h.emitted.some((e) => e.event === 'camera:shake'), false);
});

// ---- Double Scrap -----------------------------------------------------------------------------

test('Double Scrap doubles earnings through runSession for 30 s, and never refunds or sell-backs', () => {
  const h = boot();
  scoop(h, forceDrop(h, 'double_scrap'));
  const credits = () => h.state.run.credits;
  const c0 = credits();
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'chip_scooped', wave: 1 });
  assert.equal(credits() - c0, 200);
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'brood', wave: 1 });
  assert.equal(credits() - c0, 400);
  const c1 = credits();
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'swarm:sellBack' });
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'crucible:purchaseRefund' });
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'crucible:pact' });
  assert.equal(credits() - c1, 300, 'one copy each');
  h.state.simTime = 130.1;
  swarmDrops.update(1 / 60);
  const c2 = credits();
  h.bus.emit('run:awardRequested', { credits: 100, reason: 'chip_scooped' });
  assert.equal(credits() - c2, 100, 'expired');
});

// ---- Loose Cannon -----------------------------------------------------------------------------

test('Loose Cannon is a tetherable body that fires through the weapons owner, then expires at 60 s', () => {
  const shots = [];
  const weapons = { _spawnProjectile: (owner, mount, def, angle, target) => shots.push({ owner, mount, def, angle, target }) };
  const h = boot({ registryStub: { weapons } });
  scoop(h, forceDrop(h, 'loose_cannon'));
  assert.equal(swarmDrops.activeTurretCount(), 1);
  const turret = h.state.entityList.find((e) => e.data && e.data.looseCannon);
  assert.equal(turret.tetherable, true);
  assert.equal(turret.data.masslineTetherable, true);
  assert.equal(turret.physicsBody.dynamic, true);
  const foe = body(h, { pos: { x: turret.pos.x + 100, z: turret.pos.z } });
  swarmDrops.update(1 / 60);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].owner.id, turret.id);
  assert.equal(shots[0].target.id, foe.id);
  assert.equal(shots[0].def.id, 'wpn_autocannon_s');
  // Out of reach: it holds fire.
  foe.pos.x += 5000;
  h.state.simTime += 1;
  swarmDrops.update(1 / 60);
  assert.equal(shots.length, 1);
  h.state.simTime = 160.1;
  swarmDrops.update(1 / 60);
  assert.equal(swarmDrops.activeTurretCount(), 0);
  assert.equal(h.state.entities.get(turret.id), undefined, 'turret removed');
});

test('run end retires a live Loose Cannon', () => {
  const h = boot({ registryStub: { weapons: { _spawnProjectile() {} } } });
  scoop(h, forceDrop(h, 'loose_cannon'));
  const turret = h.state.entityList.find((e) => e.data && e.data.looseCannon);
  h.bus.emit('run:ended', {});
  assert.equal(h.state.entities.get(turret.id), undefined);
  assert.equal(swarmDrops.activeTurretCount(), 0);
});

// ---- Free Forge -------------------------------------------------------------------------------

test('Free Forge flags the run without invalidating it, and the purse still works afterwards', () => {
  const h = boot();
  scoop(h, forceDrop(h, 'free_forge'));
  assert.equal(h.state.run.telemetry.freeForge, true);
  assert.equal(validateRunState(h.state.run).ok, true, 'the run envelope stays valid');
  const c0 = h.state.run.credits;
  h.bus.emit('run:awardRequested', { credits: 50, reason: 'chip_scooped' });
  assert.equal(h.state.run.credits - c0, 50);
  assert.equal(h.state.run.telemetry.freeForge, true, 'the flag survives the owner’s run clone');
});

// ---- Swarm only -------------------------------------------------------------------------------

test('outside a Swarm run nothing is claimed', () => {
  const h = boot();
  h.bus.emit('run:ended', {});
  h.state.run = { kind: 'adventure' };
  const d = forceDrop(h, 'magnet', 5);
  scoop(h, d);
  assert.ok(!h.state.swarmDropMagnetUntil);
});

// ---- Big Bang on the real fields owner -------------------------------------------------------

test('the real fields owner deploys a free Shove at arena radius and leaves the player’s cooldown alone', () => {
  const rt = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: SEED });
  try {
    const fields = rt.getSystem('fields');
    const st = fields.state;
    const p = rt.spawn({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, team: 1, hull: 100, hullMax: 100, data: {} });
    st.playerId = p.id;
    st.mode = 'flight';
    st.simTime = 5;
    st.tick = 300;
    const id = fields.deployOneOffShove(SWARM_DROP_ARENA_RADIUS);
    assert.ok(id, 'deployed');
    const rec = st.fields.deployed[id];
    assert.equal(rec.kind, 'repulsor');
    const emitter = st.entities.get(rec.emitterId);
    assert.equal(emitter.data.radius, SWARM_DROP_ARENA_RADIUS);
    assert.equal(st.fields.cooldowns.repulsor, 0, 'a free Shove starts no cooldown');
  } finally {
    if (typeof rt.dispose === 'function') rt.dispose();
  }
});
