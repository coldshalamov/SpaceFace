import assert from 'node:assert/strict';
import { test } from 'node:test';

// Drive the player and NPC banks through live combat admission and firing.
const [
  { createBus }, { createGameState }, { NEW_GAME }, shipsModule, { combat }, { weapons },
] = await Promise.all([
  import('../src/core/eventBus.js'),
  import('../src/core/gameState.js'),
  import('../src/data/newGameDefaults.js'),
  import('../src/systems/ships.js'),
  import('../src/systems/combat.js'),
  import('../src/systems/weapons.js'),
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
  state.runtime = Object.freeze({ ...(state.runtime || {}), profileId: 'production' });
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
      isPlayer: false, team: 1,
      pos: { x: 200, z: 0 },
      rot: Math.PI,
      fittings,
    }));
  }
  state.input.fire = true;
  state.input.aimAngle = 0;

  const weaponSystem = { ...weapons };
  const combatSystem = { ...combat };
  weaponSystem.init({ state, bus, helpers });
  combatSystem.init({ state, bus, helpers });
  // The real spawn receipt enrolls non-player ships in the combat roster.
  if (npc) bus.emit('entity:spawned', { id: npc.id, entity: npc });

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
      combatSystem.kernel.prePhysics(DT);
      // AI refreshes this intent before each weapons tick in a live fight.
      if (npc) npc.data.intent = { fire: true, aimAngle: Math.PI };
      weaponSystem.update(DT, state);
      combatSystem.update(DT, state);
      state.tick += 1;
      state.simTime += DT;
    }
  }

  return { state, bus, player, npc, fireTimes, npcFireTimes, vents, tick };
}

// Wave B (fh2-refvid-01, owner ruling 2026-12-17): player heat is DELETED. The player gun
// fires at its cadence for as long as the trigger is held — no vent, no feathering, no
// capacitor starvation. These tests pin the NEW rule; the NPC tests below pin that enemy
// heat/vent behaviour is unchanged.
test('player Pulse Laser S fires continuously through a 30 s held trigger (owner acceptance)', () => {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  h.tick(60 * 30);
  let maxGap = 0;
  const times = h.fireTimes;
  assert.equal(times.length, 225, '7.5 shots per second for 30 seconds');
  for (let i = 1; i < times.length; i++) maxGap = Math.max(maxGap, times[i] - times[i - 1]);
  assert.ok(maxGap <= 8 * DT + 1e-9, 'no extra tick between shots');
  assert.deepEqual(h.vents, [], 'player gun never vents (no weapons:vent receipts)');
  assert.equal(mount._heat || 0, 0, 'player heat never accumulates');
  assert.ok(!(mount._lockUntil > h.state.simTime), 'player mount never carries a vent lockout');
});

test('a fractional firing interval carries across shots but never banks shots while idle', () => {
  const h = starterHarness();
  h.player.data.weapons[0].rof = 8;
  h.tick(60 * 3);
  assert.equal(h.fireTimes.length, 24);
  const gaps = h.fireTimes.slice(1).map((v,i) => Math.round((v-h.fireTimes[i])/DT));
  assert.deepEqual(gaps.slice(0,4), [8,7,8,7]);
  h.state.input.fire = false;
  h.tick(120);
  h.state.input.fire = true;
  h.tick(8);
  assert.equal(h.fireTimes.length, 25);
});

test('releasing and re-pressing the starter trigger refires within one interval', () => {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  h.tick(60 * 3);
  const shotsAtRelease = h.fireTimes.length;
  assert.ok(shotsAtRelease >= 18, `three seconds at 7.5/s should fire ~22 rounds, got ${shotsAtRelease}`);
  assert.equal(mount._heat || 0, 0, 'player heat stays zero while firing');
  h.state.input.fire = false;
  h.tick(60 * 2);
  assert.equal(h.fireTimes.length, shotsAtRelease, 'release never emits a stray shot');
  assert.deepEqual(h.vents, [], 'no vent receipts on the player path');

  h.state.input.fire = true;
  const refireStart = h.state.simTime;
  while (h.fireTimes.length === shotsAtRelease && h.state.simTime < refireStart + 1) h.tick();
  assert.ok(h.fireTimes.at(-1) - refireStart <= 0.35,
    `re-press should fire within one interval, got ${h.fireTimes.at(-1) - refireStart}s`);
});

test('ionized player is not shot-swallowed: cadence holds while status_ionized is active', () => {
  const h = starterHarness();
  h.tick(2);
  const runtime = h.state.combat && h.state.combat.entities && h.state.combat.entities[h.player.id];
  assert.ok(runtime && runtime.statuses, 'combat runtime exists after first ticks');
  runtime.statuses.status_ionized = { pending: false, expiresTick: h.state.tick + 60 * 20 };
  const before = h.fireTimes.length;
  h.tick(60 * 5);
  const during = h.fireTimes.length - before;
  assert.ok(during >= 30, `ionized player should still fire ~37 rounds in 5 s at 7.5/s, got ${during}`);
  assert.deepEqual(h.vents, [], 'ionized player gun never vents');
});

test('stale heat/lockout from an old save is cleared and never silences player guns', () => {
  const h = starterHarness();
  const mount = h.player.data.weapons[0];
  mount._heat = 100;
  mount._lockUntil = h.state.simTime + 30;
  h.player.data._weaponVenting = true;
  h.tick(3);
  assert.equal(mount._heat || 0, 0, 'stale heat cleared on tick');
  assert.ok(!(mount._lockUntil > h.state.simTime), 'stale lockout cleared');
  assert.equal(h.player.data._weaponVenting, false, 'ship-wide vent flag cleared');
  const before = h.fireTimes.length;
  h.tick(60);
  assert.ok(h.fireTimes.length > before, 'player gun fires despite the stale lockout');
});

test('Continue from an old hot save: save:loaded clears player heat stamps only', () => {
  const h = starterHarness({ withNpc: true });
  h.state.input.fire = false;
  h.tick(2);
  const mount = h.player.data.weapons[0];
  const freshHeatMax = mount.heatMax;
  const now = h.state.simTime;
  // An old save: the player mount mid-vent with a Drum-inflated heat bar, half an interval
  // still to recover, and a missile lock building on the enemy beside it.
  Object.assign(mount, {
    _heat: 100, _lockUntil: now + 30, _feathering: true,
    _drumApplied: true, heatMax: freshHeatMax * 1.5, _cooldown: 4 * DT,
  });
  h.player.data._weaponVenting = true;
  h.player.data.combat.lockTarget = h.npc.id;
  h.player.data.combat.lockProgress = 0.6;
  const npcMount = h.npc.data.weapons[0];
  npcMount._heat = 42;
  npcMount._lockUntil = now + 1;
  h.npc.data._weaponVenting = true;

  h.bus.emit('save:loaded', {});

  assert.equal(mount._heat, 0, 'stale player heat cleared on load');
  assert.equal(mount._lockUntil, 0, 'stale player vent lockout cleared on load');
  assert.equal(mount._feathering, false);
  assert.equal(mount._drumApplied, undefined, 'old Drum stamp dropped');
  assert.equal(mount.heatMax, freshHeatMax, 'heat bar size back to the definition');
  assert.equal(h.player.data._weaponVenting, false);
  assert.equal(mount._cooldown, 4 * DT, 'the real shot recovery is kept');
  assert.equal(h.player.data.combat.lockTarget, h.npc.id, 'missile lock target kept');
  assert.equal(h.player.data.combat.lockProgress, 0.6, 'missile lock progress kept');
  assert.equal(npcMount._heat, 42, 'enemy heat untouched');
  assert.equal(npcMount._lockUntil, now + 1, 'enemy vent untouched');
  assert.equal(h.npc.data._weaponVenting, true, 'enemy vent flag untouched');

  // The next legal shot leaves on schedule: once the kept recovery has run out.
  h.state.input.fire = true;
  const shotsBefore = h.fireTimes.length;
  const pressAt = h.state.simTime;
  while (h.fireTimes.length === shotsBefore && h.state.simTime < pressAt + 1) h.tick();
  assert.ok(h.fireTimes.length > shotsBefore, 'player gun fires after Continue');
  assert.ok(h.fireTimes[shotsBefore] - pressAt <= 5 * DT + 1e-9,
    `first shot within the kept recovery, got ${h.fireTimes[shotsBefore] - pressAt}s`);
});

test('live NPC starter pulse retains its thermal lockout and announces each vent once, in its own name', () => {
  const h = starterHarness({ withNpc: true });
  // Keep the target alive while the enemy heats its own bank.
  h.state.input.fire = false;
  const npcLocked = () => (h.npc.data.weapons || []).some((w) => (w._lockUntil || 0) > h.state.simTime);
  while (!npcLocked() && h.state.simTime < 12) h.tick();
  assert.ok(npcLocked(),
    `NPC starter never locked. Shots ${h.npcFireTimes.length}, cap ${h.npc.cap}, alive ${h.npc.alive}, permissions ${JSON.stringify(h.state.combat?.entities?.[h.npc.id]?.capabilities)}`);
  const lockedUntil = Math.max(...h.npc.data.weapons.map(w => w._lockUntil || 0));
  const shotsAtVent = h.npcFireTimes.length;
  while (h.state.simTime < lockedUntil) h.tick();
  assert.equal(h.npcFireTimes.length, shotsAtVent, 'no NPC round fires during the vent');
  while (h.npcFireTimes.length === shotsAtVent && h.state.simTime < lockedUntil + 1) h.tick();
  assert.equal(npcLocked(), false);
  assert.equal(h.npc.data._weaponVenting, false);
  assert.ok(h.npcFireTimes.at(-1) >= lockedUntil, 'the NPC fires again after the lock expires');
  assert.deepEqual(h.vents, [{ phase: 'start', ownerId: h.npc.id, weaponId: h.npc.data.weapons[0].defId, until: lockedUntil }],
    'one receipt for the one vent, naming the enemy and never the pilot');
});

test('a cold NPC bank checks lock state once without resolving weapon definitions', () => {
  const state = { simTime: 10, playerId: 1 };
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
