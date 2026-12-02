import assert from 'node:assert/strict';
import { test } from 'node:test';

// The forced heat vent used to be gated on `typeof window`, so this file defined a window before
// importing weapons.js to reach the same path as Browser/Electron. Commit 7a8a0c78 ("fix(lab):
// holistic FIX2 — close remaining open/partial holes + N1/N2") replaced that host sniff with the
// explicit runtime profile: `isWeaponVentEnabled` now reads the `weaponHeatVent` combat flag, whose
// process default is the legacy47a profile (OFF, to keep the 47-A goldens byte-stable) while the
// production profile — the default route — is ON. Defining `window` therefore no longer selects
// anything; seeding the production feature config in starterHarness() does, and that is what
// Browser/Electron actually run.

const [
  { createBus }, { createGameState }, { NEW_GAME }, shipsModule, { combat }, { weapons },
  { PRODUCTION_FEATURES },
] = await Promise.all([
  import('../src/core/eventBus.js'),
  import('../src/core/gameState.js'),
  import('../src/data/newGameDefaults.js'),
  import('../src/systems/ships.js'),
  import('../src/systems/combat.js'),
  import('../src/systems/weapons.js'),
  import('../src/runtime/runtimeProfiles.js'),
]);

const { fittingsFromDefaultModules, makeShipEntitySpec } = shipsModule;
const DT = 1 / 60;

function rebuildIndex(state) {
  state.entityList = [...state.entities.values()];
  state.entityIndex = {
    ships: state.entityList.filter((entity) => entity.type === 'ship'),
    weaponShips: state.entityList.filter((entity) => entity.type === 'ship' && entity.data?.weapons),
  };
}

function helpersFor(state) {
  return {
    getEntity: (id) => state.entities.get(id),
    spawnEntity: (spec) => {
      const entity = {
        id: state.nextEntityId++,
        alive: true,
        flags: {},
        collides: true,
        vel: { x: 0, z: 0 },
        ...spec,
      };
      entity.pos ||= { x: 0, z: 0 };
      entity.data ||= {};
      state.entities.set(entity.id, entity);
      rebuildIndex(state);
      return entity;
    },
    despawnEntity: (id) => {
      state.entities.delete(id);
      rebuildIndex(state);
    },
    mulberry32: () => () => 0.5,
    hash32: () => 1,
  };
}

function starterHarness(options = {}) {
  const state = createGameState(47);
  // Same shape createSimulation binds (src/core/sim.js): the profile's frozen feature config on
  // state.runtime.features. Production is the default route, and production runs the heat vent.
  state.runtime = Object.freeze({ ...(state.runtime || {}), profileId: 'production', features: PRODUCTION_FEATURES });
  state.mode = 'flight';
  state.entities.clear();
  state.entityList.length = 0;
  state.nextEntityId = 1;
  const bus = createBus();
  const helpers = helpersFor(state);
  const fittings = fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules);
  const player = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true,
    pos: { x: 0, z: 0 },
    rot: 0,
    fittings,
  }));
  state.playerId = player.id;
  let npc = null;
  if (options.withNpc) {
    npc = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
      isPlayer: false,
      pos: { x: 200, z: 0 },
      rot: Math.PI,
      fittings,
    }));
    npc.data.intent = { fire: true, aimAngle: Math.PI };
  }
  state.input.fire = true;
  state.input.aimAngle = 0;

  const weaponSystem = { ...weapons };
  const combatSystem = { ...combat };
  weaponSystem.init({ state, bus, helpers });
  combatSystem.init({ state, bus, helpers });

  const fireTimes = [];
  const npcFireTimes = [];
  const vents = [];
  bus.on('combat:fire', (payload) => {
    if (payload?.weaponId !== 'wpn_pulse_laser_s') return;
    if (payload.ownerId === player.id) fireTimes.push(state.simTime);
    if (npc && payload.ownerId === npc.id) npcFireTimes.push(state.simTime);
  });
  bus.on('weapons:vent', (payload) => vents.push(payload));

  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      rebuildIndex(state);
      weaponSystem.update(DT, state);
      combatSystem.update(DT, state);
      state.tick += 1;
      state.simTime += DT;
    }
  }

  return { state, player, npc, fireTimes, npcFireTimes, vents, tick };
}

function deterministicStarterCycle() {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  let maxHeat = 0;
  let minCap = h.player.cap;
  while (!h.vents.some((event) => event.phase === 'start') && h.state.simTime < 12) {
    h.tick();
    maxHeat = Math.max(maxHeat, mount._heat || 0);
    minCap = Math.min(minCap, h.player.cap);
  }
  const start = h.vents.find((event) => event.phase === 'start');
  const shotsAtVent = h.fireTimes.length;
  while (!h.vents.some((event) => event.phase === 'end') && h.state.simTime < 15) h.tick();
  const end = h.vents.find((event) => event.phase === 'end');
  const shotsAtEnd = h.fireTimes.length;
  const endTime = h.state.simTime;
  while (h.fireTimes.length === shotsAtEnd && h.state.simTime < endTime + 1) h.tick();
  return {
    shotsAtVent,
    shotsDuringVent: h.fireTimes.filter((time) => time > start.startedAt && time < end.endedAt).length,
    ventStart: Number((start?.startedAt ?? NaN).toFixed(6)),
    ventEnd: Number((end?.endedAt ?? NaN).toFixed(6)),
    resumedAfter: Number((h.fireTimes.at(-1) - (end?.endedAt ?? NaN)).toFixed(6)),
    maxHeat: Number(maxHeat.toFixed(6)),
    heatAfterVent: Number((mount._heat || 0).toFixed(6)),
    minCap: Number(minCap.toFixed(6)),
    startWeaponId: start?.weaponId ?? null,
  };
}

test('starter Pulse Laser S has a readable burst and a clearly bounded vent/recovery cycle', () => {
  const a = deterministicStarterCycle();
  const b = deterministicStarterCycle();
  assert.deepEqual(b, a, 'starter thermal cycle is deterministic across identical runs');
  // Ruling R5 (design/overhaul/00_RULINGS.md, 2026-11-18): heat 6/shot, dissipation 16/s — about six
  // seconds of steady fire, then the forced vent. Live numbers on this pin: 37 shots / ~6.2 s.
  assert.ok(a.shotsAtVent >= 30, `R5: guns trade damage for kick — the starter runs hot: starter must fire a real burst before vent, got ${a.shotsAtVent}`);
  assert.ok(a.shotsAtVent <= 44, `R5: guns trade damage for kick — the starter runs hot: starter must still vent before it grinds a room, got ${a.shotsAtVent} shots`);
  assert.ok(a.ventStart >= 5 && a.ventStart <= 7.5,
    `R5: guns trade damage for kick — the starter runs hot: starter vent should begin after a 5-7.5s burst, got ${a.ventStart}s`);
  assert.equal(a.shotsDuringVent, 0, 'vent lockout never leaks a projectile');
  // R5 / 03 §3.2: "hold through red and it locks out for 1.2 s" — the overheated gun alone.
  assert.ok(a.ventEnd - a.ventStart >= 1.15 && a.ventEnd - a.ventStart <= 1.3,
    `R5: the overheated gun locks for 1.2 s, got ${a.ventEnd - a.ventStart}s`);
  assert.ok(a.resumedAfter >= 0 && a.resumedAfter <= 0.35,
    `held trigger must resume within one firing interval after vent, got ${a.resumedAfter}s`);
  assert.equal(a.maxHeat, 100, 'the final accepted shot visibly pegs heat before venting');
  assert.equal(a.startWeaponId, 'wpn_pulse_laser_s', 'vent receipt identifies the locking weapon');
  assert.ok(a.minCap >= 2, `starter capacitor must not starve before thermal vent, minimum ${a.minCap}`);
});

test('releasing the starter trigger produces predictable cooling and reliable refire', () => {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  h.tick(60 * 3);
  const heatAtRelease = mount._heat || 0;
  const shotsAtRelease = h.fireTimes.length;
  h.state.input.fire = false;
  h.tick(60 * 2);
  const heatAfterCooling = mount._heat || 0;
  assert.ok(heatAtRelease >= 40 && heatAtRelease <= 60,
    `R5: guns trade damage for kick — the starter runs hot: a three-second burst fills about half the heat bar, got ${heatAtRelease}`);
  assert.ok(heatAtRelease - heatAfterCooling >= 20,
    `two-second release should shed at least 20 heat, shed ${heatAtRelease - heatAfterCooling}`);
  assert.equal(h.fireTimes.length, shotsAtRelease, 'release never emits a stray shot');
  assert.deepEqual(h.vents, [], 'ordinary burst discipline avoids forced vent');

  h.state.input.fire = true;
  const refireStart = h.state.simTime;
  while (h.fireTimes.length === shotsAtRelease && h.state.simTime < refireStart + 1) h.tick();
  assert.ok(h.fireTimes.at(-1) - refireStart <= 0.35,
    `re-press should fire within one interval, got ${h.fireTimes.at(-1) - refireStart}s`);
});

test('live NPC starter pulse obeys the same thermal lockout without claiming player presentation', () => {
  const h = starterHarness({ withNpc: true });
  // The NPC keeps the pre-R5 heat (npcWeaponDef), so its lockout opens before the player's R5 vent does.
  const npcLocked = () => (h.npc.data.weapons || []).some((w) => (w._lockUntil || 0) > h.state.simTime);
  while (!npcLocked() && h.state.simTime < 12) h.tick();
  assert.ok(npcLocked(),
    'NPC pulse enters the same live thermal lockout as the player');
  const lockedUntil = Math.max(...h.npc.data.weapons.map(w => w._lockUntil || 0));
  const shotsAtVent = h.npcFireTimes.length;
  while (h.state.simTime < lockedUntil) h.tick();
  assert.equal(h.npcFireTimes.length, shotsAtVent, 'no NPC round fires during the vent');
  while (h.npcFireTimes.length === shotsAtVent && h.state.simTime < lockedUntil + 1) h.tick();
  assert.equal(npcLocked(), false);
  assert.equal(h.npc.data._weaponVenting, false);
  assert.ok(h.npcFireTimes.at(-1) >= lockedUntil, 'the NPC fires again after the lock expires');
  assert.equal(h.vents.filter((event) => event.ownerId === h.npc.id).length, 0,
    'NPC thermal timer does not emit player HUD/audio vent receipts');
});

test('a cold NPC bank checks lock state once without resolving weapon definitions', () => {
  const state = { simTime: 10, playerId: 1, runtime: { features: PRODUCTION_FEATURES } };
  let lockReads = 0;
  let defReads = 0;
  const mounts = [1, 2].map(id => ({
    defId: `cold-${id}`, _heat: 0,
    get _lockUntil() { lockReads++; return 9; },
  }));
  const npc = { id: 2, data: { weapons: mounts, _weaponVenting: true } };
  const system = { ...weapons, state, _byId: { get() { defReads++; return { heatMax: 10 }; } } };

  system._tickVent(npc, DT, state);

  assert.equal(lockReads, mounts.length);
  assert.equal(defReads, 0);
  assert.equal(npc.data._weaponVenting, false, 'an expired lock clears the live vent flag');
  assert.ok(mounts.every(mount => mount._heat === 0));
});

test('R5 heat is rhythm: let go in the amber band and the gun cools at once', () => {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  // Fire until the bar is in amber (>= 60 % of heatMax) but short of red.
  while ((mount._heat || 0) < 65 && h.state.simTime < 10) h.tick();
  assert.ok(mount._heat >= 60 && mount._heat < 100, `reached the amber band (${mount._heat})`);
  h.state.input.fire = false;
  h.tick(30);
  assert.ok((mount._heat || 0) <= 5,
    `03 §3.2: "let go of the trigger while the heat bar is in its amber band and the gun cools at once" (heat ${mount._heat} after 0.5 s)`);
  assert.deepEqual(h.vents, [], 'feathering never trips the lockout');
});
