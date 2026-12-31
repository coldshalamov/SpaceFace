import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { battle } from '../src/systems/battle.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { weapons } from '../src/systems/weapons.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import { createLightTable } from '../src/core/battle/lightTable.js';
import { createPackFront } from '../src/core/battle/packFront.js';
import * as L from '../src/core/battle/battleLayout.js';

function close(a, b, tolerance = 1e-4) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} expected ${b} ± ${tolerance}`);
}

// Real starter fits, pointer input, weapon service, swept contact and Blood
// or Rapier settlement. No director or secondary guns.
async function duel(t, { hull = 'ship_mule', kind = 'wasp_swarmer', full = false,
  vx = 0, vz = 0, nodes = [], x = 190, z = 0, aimX = x, aimZ = 0, drifting = true, shielded = false,
  rot = 0, targetRot = 0, targetY = 0, cover = false, lock = false, runUp = 0, targetVz = 0, stick = false, gun = null, limit = 65 } = {}) {
  const seed = 638;
  const sim = createSimulation({ seed, systems: [input, actions, flightV3, autoTargetAssist, weapons,
    tumbleStates, collisionConsequences, physics, combat, battle] });
  const { registry, state } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { phase: 'active', wave: 3, pilot: { nodes } });
  Object.assign(state.settings.gameplay, { lightSwarm: true, physicsBackend: 'rapier-dynamic' });
  state.player.combatProfile = 'crucible';
  const starter = NEW_GAME_STARTERS.find(s => s.shipId === hull);
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot, fittings: swarmDoorFittings(starter, gun) }));
  state.playerId = ship.id;
  Object.assign(ship.vel, { x: vx, z: vz });
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const helm = registry.get('input');
  if (runUp) {
    for (const code of ['KeyW', 'ShiftLeft']) applyFlightKeyEvent(helm, { code, pressed: true });
    sim.runTicks(runUp);
    for (const code of ['KeyW', 'ShiftLeft']) applyFlightKeyEvent(helm, { code, pressed: false });
  }
  const start = { x: ship.pos.x, z: ship.pos.z, vx: ship.vel.x, vz: ship.vel.z };
  x += start.x;
  z += start.z;
  const host = registry.get('battle');
  const table = host._ensureTable();
  table.follow(start.x, start.z);
  const { body, k, mark } = table.world;
  let enemy, i;
  if (full) {
    const spec = makeEnemySpawnSpec(kind, 1, { x, z });
    spec.data.ai.huntPlayer = true;
    spec.rot = targetRot;
    spec.pos.y = targetY;
    enemy = sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(state)));
    enemy.vel.z = targetVz;
  } else {
    i = table.spawn(host.kinds().indexOf(kind, true), L.ENEMY, x, z, 0, 0, -1, 0);
    if (drifting) table.tumble(i, 5, 0); // no steering, a kick must not reset the clock
    if (shielded) mark.FLAGS[i] |= L.FLAG_SHIELDED;
  }
  const block = cover ? sim.spawn({ type: 'asteroid', collides: true, radius: 16, mass: 110,
    pos: { x: start.x + 70, z: start.z }, hull: 220, data: { material: 'rock' } }) : null;
  const shots = [], hits = [];
  const read = () => full ? { mass: enemy.mass, hull: enemy.hull, shield: enemy.shield, ...enemy.vel }
    : { mass: k[mark.KIND[i] * L.K_W + L.K_MASS], shield: body.SHIELD[i], hull: body.HULL[i],
      x: body.VX[i], z: body.VZ[i], spin: body.SPIN[i], tumble: body.TUMBLE[i], claimed: table.claimed(i) };
  const before = read();
  sim.bus.on('combat:fire', e => {
    if (e.ownerId !== ship.id) return;
    const shot = state.entityIndex.projectiles.at(-1);
    shots.push({ gun: e.weaponId, slot: e.hardpointIdx, dir: e.dir, muzzle: { ...e.origin },
      pos: { ...shot.pos }, vx: shot.vel.x, vy: shot.vel.y, vz: shot.vel.z, ttl: shot.ttl, impulse: shot.data.damagePacket.impulse.magnitude });
  });
  sim.bus.on('projectile:hit', e => {
    if (e.ownerId !== ship.id) return;
    hits.push({ id: e.targetId, tick: state.tick, impulse: e.impulse, vel: e.targetVelocity, pos: { ...e.pos }, contact: read() });
  });
  const aim = { x: start.x + aimX, z: start.z + aimZ, active: true };
  if (lock) state.input.autoFire = true;
  if (stick) {
    helm.gamepad = {
      axes: { leftX: 0, leftY: 0, rightX: 1, rightY: 0, l2: 0, r2: 1 },
      actions: { fire: { held: true, pressed: true } },
      isConnected: () => true, tick() {}, lastActiveTick: 0, lastActiveSeq: 0,
    };
    sim.step();
    assert.equal(state.input.aimFromStick, true);
    helm.gamepad.actions.fire = {};
    helm.gamepad.axes.r2 = 0;
  } else {
    helm.ingestLaneDomEvent({ type: 'cursorProjection', ...aim });
    helm.ingestLaneDomEvent({ type: 'mousedown', button: 0, cursorWorld: aim });
    sim.step();
    helm.ingestLaneDomEvent({ type: 'mouseup', button: 0, cursorWorld: aim });
  }
  const recoil = { ...ship.vel };
  const locked = state.input.autoAim?.targetId;
  const bolt = state.entityIndex.projectiles.at(-1);
  const heights = [bolt?.pos.y];
  for (let tick = 0; tick < limit && !hits.length; tick++) {
    sim.step();
    if (bolt?.alive) heights.push(bolt.pos.y);
  }
  sim.runTicks(3);
  assert.equal(shots.length, 1);
  return { before, after: read(), shot: shots[0], hits, recoil, start, heights, locked, enemyId: enemy?.id, coverId: block?.id };
}

for (const [kind, full] of [['wasp_swarmer', false], ['reaver_pirate', false], ['reaver_pirate', true]]) {
  test(`Mule's first concussion transfers its kick to a ${full ? 'full' : 'light'} ${kind}`, async t => {
    const { before, after, shot, hits, recoil } = await duel(t, { kind, full });
    assert.equal(shot.gun, 'wpn_concussion_cannon_s');
    assert.equal(shot.slot, 0);
    close(shot.muzzle.x, shot.pos.x);
    close(shot.muzzle.y, shot.pos.y);
    assert.ok(recoil.x < -3, 'the player pays the recoil');
    assert.equal(hits.length, 1);
    const { impulse } = hits[0];
    close(Math.hypot(impulse.x, impulse.z), 1100);
    close(impulse.x, shot.impulse * Math.cos(shot.dir));
    close(impulse.z, shot.impulse * Math.sin(shot.dir));
    close(Math.hypot(after.x, after.z), 1100 / before.mass, full ? 0.1 : 1e-4);
    if (before.shield) {
      assert.ok(after.shield < before.shield);
      assert.equal(after.hull, before.hull, 'ordinary shield absorption still transfers momentum');
    }
    if (!full) {
      assert.equal(before.hull + before.shield - after.hull - after.shield, 5);
      assert.equal(after.claimed, true);
      assert.equal(after.spin, 0, 'no second tumble while already flying');
      close(after.tumble, before.tumble - (hits[0].tick + 3) / 60);
    }
  });
}

for (const aimZ of [-6, 6]) {
  test(`Mule topples an inbound Wasp at z=${aimZ} and keeps its transverse motion`, async t => {
    const { hits, after } = await duel(t, { x: 90, drifting: false, aimZ });
    assert.equal(hits.length, 1);
    const [{ vel, impulse }] = hits;
    const ux = impulse.x / 1100, uz = impulse.z / 1100;
    assert.ok(vel.x * ux + vel.z * uz < -5, 'a real approach');
    close(after.x * ux + after.z * uz, 1100 / after.mass);
    close(after.z * ux - after.x * uz, vel.z * ux - vel.x * uz);
    assert.ok(after.tumble > 0 && after.claimed);
    assert.equal(Math.sign(after.spin), -Math.sign(aimZ), 'strike side decides roll direction');
  });
}

test('Heavy Slugs transfers 30% more momentum without buying a point of damage', async t => {
  const { before, after } = await duel(t, { nodes: ['bruiser_heavy_slugs'] });
  close(Math.hypot(after.x, after.z), 1.3 * 1100 / before.mass);
  assert.equal(before.hull - after.hull, 5);
});

for (const shielded of [false, true]) {
  test(`a ${shielded ? 'link-shielded hit' : 'clean miss'} cannot kick or claim a Wasp`, async t => {
    const { before, after, hits } = await duel(t, { shielded, aimZ: shielded ? 0 : 45 });
    assert.equal(hits.length, shielded ? 1 : 0);
    assert.equal(hits[0]?.impulse ?? null, null);
    assert.equal(after.hull, before.hull);
    assert.equal(Math.hypot(after.x, after.z), 0);
    assert.equal(after.claimed, false);
  });
}

for (const [hull, gun, vx, vz, speed, momentum] of [
  ['ship_wasp', 'wpn_autocannon_s', 0, 150, 440, 56],
  ['ship_kestrel', 'wpn_pulse_laser_s', 125, 0, 480, 84],
]) {
  test(`${gun} launches from the fitted socket at cruise and nudges the same target`, async t => {
    const { shot, hits, after } = await duel(t, { hull, kind: 'reaver_pirate', vx, vz });
    assert.equal(shot.gun, gun);
    assert.equal(shot.slot, 0);
    close(shot.pos.z, shot.muzzle.z);
    if (hull === 'ship_wasp') assert.ok(shot.pos.z < -3, 'left wing, no phantom second battery');
    close(Math.hypot(shot.vx - vx, shot.vz - vz), speed);
    assert.equal(hits.length, 1);
    close(Math.hypot(after.x, after.z), momentum / after.mass);
  });
}

test('a committed hit can move only its original projectile and hull lives, once', async () => {
  await preloadBattleCore();
  const t = createLightTable({ kinds: { rows: [{ MASS: 16, SPEED: 120, RADIUS: 12, HULL: 16 }] } });
  t.follow(0, 0);
  const bolt = { type: 'projectile', id: 9, ownerId: 1, occupantGeneration: 0 };
  const pack = createPackFront({ table: () => t, credited: id => id === 1,
    getEntity: id => id === bolt.id ? bolt : { mass: 53 } });
  const strike = () => {
    const i = t.spawn(0, L.ENEMY, 100, 0, 0, 0, -1, 0);
    const contact = pack.commit({ kind: 'light', slot: i, life: t.world.mark.GEN[i], x: 88, z: 0 },
      { projectileId: bolt.id, ownerId: bolt.ownerId, damage: 1 });
    assert.equal(contact.ok, true);
    return { i, kick: () => pack.kickShot(bolt, contact.target, { x: 1100, z: 0 }, contact.pos) };
  };
  const a = strike();
  assert.equal(a.kick(), true);
  assert.equal(a.kick(), false);
  close(t.world.body.VX[a.i], 1100 / 16);
  const b = strike();
  t.free(b.i);
  const replacement = t.spawn(0, L.ENEMY, 100, 0, 0, 0, -1, 0);
  assert.equal(replacement, b.i);
  assert.equal(b.kick(), false);
  assert.equal(t.world.body.VX[replacement], 0);
  const c = strike();
  bolt.occupantGeneration++;
  assert.equal(c.kick(), false);
  assert.equal(t.world.body.VX[c.i], 0);
});

for (const [move, options] of [
  ['close', { x: 70 }],
  ['right stick', { stick: true }],
  ['aft at range', { x: 310, rot: Math.PI, targetRot: Math.PI }],
  ['oblique', { x: 150, z: 140, aimZ: 140, rot: Math.PI / 4, targetRot: 3 * Math.PI / 4 }],
  ['forward boost', { x: 160, runUp: 92 }],
  ['broadside boost', { x: 200, rot: Math.PI / 2, runUp: 86 }],
  ['wing clip', { aimZ: 8 }],
  ['near pointer', { aimX: 50 }],
  ['distant pointer', { aimX: 500 }],
  ['G on a crossing Wasp', { lock: true, aimZ: 50, targetVz: 24 }],
]) {
  test(`Mule overhead rounds reach the actual unshielded Swarm hull — ${move}`, async t => {
    const { start, shot, hits, after, enemyId, heights, locked } = await duel(t, { full: true, ...options });
    if (options.runUp) assert.ok(Math.hypot(start.vx, start.vz) > 280);
    if (options.lock) assert.equal(locked, enemyId);
    close(shot.pos.y, shot.muzzle.y);
    assert.ok(shot.pos.y > 4 && shot.vy < 0, 'start at the fitted bore');
    assert.equal(shot.ttl, 16);
    assert.deepEqual(hits.map(h => h.id), [enemyId]);
    assert.ok(after.hull < 16 && after.hull > 0);
    assert.ok(heights.every((y, i) => y >= 0 && (!i || y <= heights[i - 1])));
    if (options.aimX === 50) assert.ok(heights.slice(-8).every(y => y === 0),
      'the round keeps flying level beyond a nearby pointer');
  });
}

test('a nearer rock takes the shot while the Wasp behind it is untouched', async t => {
  const { hits, coverId, after, before } = await duel(t, { full: true, cover: true });
  assert.deepEqual(hits.map(h => h.id), [coverId]);
  assert.ok(hits[0].pos.y > 0, 'the first contact is on the real descending segment');
  assert.equal(after.hull, before.hull);
});

for (const [name, options] of [['past a wing', { aimZ: 12 }], ['under a raised Wasp', { targetY: 55 }]]) {
  test(`a manual overhead miss ${name} stays a miss`, async t => {
    const { hits, after, before, heights } = await duel(t, { full: true, ...options });
    assert.equal(hits.length, 0);
    assert.equal(after.hull, before.hull);
    assert.equal(heights.at(-1), 0);
  });
}

test('explicit lock on a raised crossing Wasp keeps the spatial intercept', async t => {
  const { shot, hits, enemyId, locked } = await duel(t, { full: true, targetY: 55, lock: true, targetVz: 24 });
  assert.equal(locked, enemyId);
  assert.ok(shot.vy > 0);
  assert.deepEqual(hits.map(h => h.id), [enemyId]);
  assert.ok(hits[0].pos.y > 50);
});

for (const [scenario, extra] of [
  ['astern', {}],
  ['across the slide', { rot: Math.PI / 2 }],
  ['G against a crossing Reaver', { lock: true, targetVz: 24, aimZ: 60 }],
  ['into nearer cover', { cover: true }],
]) {
  test(`a boosted Hitch firing the selectable concussion cannon ${scenario}`, async t => {
    const { start, shot, hits, before, after, locked, enemyId, coverId } = await duel(t, {
      hull: 'ship_kestrel', gun: 'wpn_concussion_cannon_s', kind: 'reaver_pirate', full: true,
      rot: Math.PI, runUp: 118, limit: 100, ...extra,
    });
    assert.ok(Math.hypot(start.vx, start.vz) > 385, 'W and Shift reach the affected speed');
    assert.equal(shot.gun, 'wpn_concussion_cannon_s');
    close(Math.hypot(shot.vx, shot.vz), 400 / 3);
    assert.equal(shot.ttl, 16, 'no near-stationary round lingering past the flight budget');
    if (extra.lock) assert.equal(locked, enemyId);
    assert.deepEqual(hits.map(h => h.id), [extra.cover ? coverId : enemyId]);
    assert.ok(hits[0].tick - 118 <= 95);
    if (extra.cover) {
      assert.equal(after.shield, before.shield);
    } else {
      assert.ok(after.shield < before.shield);
      assert.equal(after.hull, before.hull);
      assert.ok(hits[0].impulse.x > 1000, 'impact still carries the slug on the original bearing');
    }
  });
}
