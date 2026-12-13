// The player's guns hit, damage and kill enemies on the live production sim host.
//
// Owner, 2026-12-13: "bullets are not hitting enemies ... it's completely unplayable". This drives the
// same producer the game does: the production lane simulation service (the sim worker's host) is booted
// through its newGameBoot RPC for a Swarm launch (the title door's crucibleSetupFor + crucibleLaunchConfig)
// and for an Adventure New Game, and the player's trigger and cursor go in as device events through the
// input system's lane reducer (mousedown/mouseup + the world-plane cursor projection the main thread
// sends). Nothing sets damage, hit or health fields: the weapon system spawns the rounds, the flight
// and sweep owners move and test them, and the combat owner applies damage and kills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { BotInputBridge } from '../src/testing/bots/harness.js';
import { crucibleSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { DOOR_PUBLIC_STARTERS } from '../src/data/survivalUnlocks.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { isPlayerCreditedKill } from '../src/combat/impulseKernel.js';

function hostFacade(simHost) {
  return { state: simHost.state, bus: simHost.bus, getSystem: (name) => simHost.registry.get(name) };
}

function watchPlayerCombat(state, bus) {
  const tally = { byWeapon: Object.create(null), playerDamage: 0, playerKills: 0, victims: new Set(), damaged: new Set() };
  const offDamage = bus.on('combat:damage', (p) => {
    if (!p || p.attackerId !== state.playerId || !(p.applied > 0)) return;
    tally.playerDamage += p.applied;
    tally.damaged.add(p.targetId);
    const key = p.weaponId || p.damageType || p.type || 'unnamed';
    tally.byWeapon[key] = Math.round(((tally.byWeapon[key] || 0) + p.applied) * 10) / 10;
  });
  const offKilled = bus.on('entity:killed', (p) => {
    if (!p) return;
    if (isPlayerCreditedKill(state, p, state.entities.get(p.id))) { tally.playerKills++; tally.victims.add(p.id); }
  });
  tally.dispose = () => {
    if (typeof offDamage === 'function') offDamage();
    if (typeof offKilled === 'function') offKilled();
  };
  return tally;
}

function nearestHostile(state) {
  const me = state.entities.get(state.playerId);
  let best = null;
  let bestD = Infinity;
  for (const e of state.entityList) {
    if (!e.alive || e.id === state.playerId || (e.type !== 'ship' && e.type !== 'drone')) continue;
    if (e.data?.runCohort !== 'survival' || e.team === me.team) continue;
    const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
    if (d < bestD) { bestD = d; best = e; }
  }
  return { best, bestD };
}

/** One live frame: the pilot holds (or releases) the trigger with the cursor on `aim`. */
async function frame(simHost, bridge, { fire, aim }) {
  bridge.apply({ keys: new Set(), fire, aim });
  await simHost.step(1);
  bridge.drainActionReceipts();
}

async function bootSwarm(starterId, seed) {
  const setup = crucibleSetupFor({ starterId, arenaId: 'helios_core', ruleset: 'swarm', seed });
  assert.equal(setup.ok, true, `${starterId}: ${JSON.stringify(setup.issues || null)}`);
  const launch = crucibleLaunchConfig(setup.value, 'swarm', { openArmoryBeforeRound1: false });
  const simHost = await bootSimHost({ seed, boot: { kind: 'swarm', opts: { seed, crucibleLaunch: true, crucibleSetup: launch } } });
  await simHost.enterFlight({ steps: 0 });
  return simHost;
}

const SWARM_STARTERS = DOOR_PUBLIC_STARTERS.filter((id) => COMBAT_LAB_STARTER_PACKAGES.some((p) => p.id === id));

test('every public Swarm starter kit is a real package', () => {
  assert.ok(SWARM_STARTERS.length >= 1);
  assert.deepEqual(SWARM_STARTERS, [...DOOR_PUBLIC_STARTERS], 'each door kit resolves to a combat package');
});

for (const starterId of SWARM_STARTERS) {
  test(`Swarm, the Foundry: the ${starterId} kit's guns kill the opening pack`, { timeout: 180_000 }, async (t) => {
    const simHost = await bootSwarm(starterId, 4242);
    t.after(() => simHost.dispose());
    const rt = hostFacade(simHost);
    const { state, bus } = rt;
    assert.equal(state.run?.kind, 'survival');
    assert.equal(state.run?.phase, 'active', 'round one is live');
    const guns = (state.entities.get(state.playerId).data.weapons || []).map((w) => w.defId || w.id);
    assert.ok(guns.length >= 1, `${starterId} launches with guns fitted`);
    const bridge = new BotInputBridge(rt);
    const tally = watchPlayerCombat(state, bus);
    t.after(() => tally.dispose());
    // The pilot sits still, puts the cursor on the nearest hostile and holds the trigger once it is in reach.
    for (let i = 0; i < 20 * 60 && tally.playerKills < 2; i++) {
      const self = state.entities.get(state.playerId);
      if (!self || self.alive === false) break;
      const { best, bestD } = nearestHostile(state);
      await frame(simHost, bridge, { fire: !!best && bestD < 420, aim: best ? { x: best.pos.x, z: best.pos.z } : null });
    }
    const detail = `${starterId} [${guns.join(', ')}] damage by weapon ${JSON.stringify(tally.byWeapon)}`;
    assert.ok(tally.playerDamage > 0, `the player's rounds damage the pack: ${detail}`);
    assert.ok(tally.playerKills >= 1, `the player's rounds kill a hull of the pack: ${detail}`);
  });
}

test('Adventure, the opening sector: the starter gun kills a raider in front of the ship', { timeout: 180_000 }, async (t) => {
  const seed = 47;
  const simHost = await bootSimHost({ seed, boot: { kind: 'adventure' } });
  t.after(() => simHost.dispose());
  await simHost.enterFlight({ steps: 0 });
  const rt = hostFacade(simHost);
  const { state, bus } = rt;
  const bridge = new BotInputBridge(rt);
  for (let i = 0; i < 30; i++) await frame(simHost, bridge, { fire: false, aim: null });
  const me = state.entities.get(state.playerId);
  const guns = (me.data.weapons || []).map((w) => w.defId || w.id);
  assert.ok(guns.includes('wpn_pulse_laser_s'), `the New Game Kestrel carries the starter gun (${guns.join(', ')})`);
  // The raider waits on open water: the bearing with the most clearance from the home station and
  // nearby rocks, so nothing stands between the muzzle and its hull.
  const blockers = state.entityList.filter((e) => e.alive && e.id !== me.id && (e.type === 'station' || e.type === 'asteroid')
    && Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z) < 900);
  let bearing = 0;
  let bestClear = -Infinity;
  for (let k = 0; k < 72; k++) {
    const a = (k / 72) * Math.PI * 2;
    let clear = Infinity;
    for (const b of blockers) {
      const rx = b.pos.x - me.pos.x;
      const rz = b.pos.z - me.pos.z;
      const along = rx * Math.cos(a) + rz * Math.sin(a);
      if (along < -60 || along > 420) continue;
      clear = Math.min(clear, Math.abs(-rx * Math.sin(a) + rz * Math.cos(a)) - (b.radius || 0));
    }
    if (clear > bestClear) { bestClear = clear; bearing = a; }
  }
  const spot = { x: me.pos.x + Math.cos(bearing) * 200, z: me.pos.z + Math.sin(bearing) * 200 };
  const spec = makeEnemySpawnSpec('wasp_swarmer', undefined, spot, { startedTick: state.tick });
  spec.data = spec.data || {};
  spec.data.missionPinned = true;
  spec.flags = { ...(spec.flags || {}), missionPinned: true };
  const enemy = simHost.runtime.spawn(spec);
  assert.notEqual(enemy.team, me.team, 'the raider flies for the other side');
  const tally = watchPlayerCombat(state, bus);
  t.after(() => tally.dispose());
  for (let i = 0; i < 15 * 60 && enemy.alive !== false; i++) {
    me.hull = me.hullMax; // the pilot is not under test; only the guns are
    await frame(simHost, bridge, { fire: true, aim: { x: enemy.pos.x, z: enemy.pos.z } });
  }
  const detail = `damage by weapon ${JSON.stringify(tally.byWeapon)}, raider hull ${enemy.hull}/${enemy.hullMax} shield ${enemy.shield}`;
  assert.ok(tally.damaged.has(enemy.id), `the starter gun's rounds damage the raider: ${detail}`);
  assert.equal(enemy.alive, false, `the raider dies under the starter gun: ${detail}`);
  assert.ok(tally.victims.has(enemy.id), `the kill is credited to the player: ${detail}`);
});

// The Foundry's bridge crane carries a billet down its rail beside the start pocket every round and
// hangs it at its clearance, above the ships' plane, before the latch trips. Rounds fly under a
// clamped load: a pilot under (or firing across) the crane's rail must still hit the pack.
// (12-13: every round the pilot fired from under the hanging billet ended on it for its whole hold.)
test('Swarm, the Foundry: rounds fired from under the crane\'s hanging billet fly on and hit the pack', { timeout: 180_000 }, async (t) => {
  const { placeEntity } = await import('../src/sim/runtime/simScenarioDriver.js');
  const setup = crucibleSetupFor({ starterId: 'ricochet_runner', arenaId: 'helios_core', ruleset: 'swarm', seed: 73311, startWave: 12 });
  const launch = crucibleLaunchConfig(setup.value, 'swarm', { openArmoryBeforeRound1: false });
  const simHost = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } } });
  t.after(() => simHost.dispose());
  await simHost.enterFlight({ steps: 0 });
  const rt = hostFacade(simHost);
  const { state, bus } = rt;
  const bridge = new BotInputBridge(rt);
  const clamped = () => state.entityList.find((e) => e.alive && e.data?.roomKind === 'billet' && e.data.craneHeld === true);
  // Wait for the trolley to bring a billet to the drop (it hangs there for the crane's hold).
  let billet = null;
  let clampedFor = 0;
  for (let i = 0; i < 20 * 60 && clampedFor < 150; i++) {
    state.entities.get(state.playerId).hull = state.entities.get(state.playerId).hullMax;
    await frame(simHost, bridge, { fire: false, aim: null });
    const b = clamped();
    if (b && b === billet) clampedFor++;
    else { billet = b || null; clampedFor = 0; }
  }
  assert.ok(billet, 'the crane hangs a billet over its drop');
  const me = state.entities.get(state.playerId);
  placeEntity(me, billet.pos.x + 12, billet.pos.z, 0);
  const tally = watchPlayerCombat(state, bus);
  t.after(() => tally.dispose());
  let onBillet = 0;
  let clearOfBillet = 0;
  bus.on('projectile:hit', (p) => {
    if (p && p.ownerId === state.playerId && p.targetId === billet.id && billet.data.craneHeld === true) onBillet++;
  });
  let heldFrames = 0;
  for (let i = 0; i < 8 * 60; i++) {
    const self = state.entities.get(state.playerId);
    self.hull = self.hullMax;
    const { best } = nearestHostile(state);
    await frame(simHost, bridge, { fire: !!best, aim: best ? { x: best.pos.x, z: best.pos.z } : null });
    if (billet.data.craneHeld !== true) continue;
    heldFrames++;
    for (const e of state.entityList) {
      if (e.alive && e.type === 'projectile' && e.ownerId === state.playerId
        && Math.hypot(e.pos.x - billet.pos.x, e.pos.z - billet.pos.z) > (billet.radius || 0) + 30) { clearOfBillet++; break; }
    }
  }
  assert.ok(heldFrames >= 30, `the pilot fires under the clamped billet for a while (${heldFrames} frames)`);
  assert.equal(onBillet, 0, 'no round ends on a billet hanging above the ships\' plane');
  assert.ok(clearOfBillet > 0, 'the pilot\'s rounds fly out from under the hanging billet');
  assert.ok(tally.playerDamage > 0, `and reach the pack: damage by weapon ${JSON.stringify(tally.byWeapon)}`);
});
