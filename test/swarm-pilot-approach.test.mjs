// Control decisions from the worker routes. These checks own no simulation
// state and never advance a clock. The cloud pilots still have to hit and pay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLISION_PROXY_SCHEMA_VERSION } from '../src/data/collisionProxyManifests.js';
import { FOUNDRY_PRESS_TRAP } from '../src/data/foundryMachineCycle.js';
import { salvoImpulse, telekinesisDirection, telekinesisImpulse } from '../src/data/telekinesis.js';
import { cutIntoCharge, firstHit } from './helpers/swarmBruiserFight.mjs';
import { chargeRepeat, finishRaiders } from './helpers/swarmChargeFight.mjs';
import { throwLine } from './helpers/swarmAcePressFight.mjs';

test('a slow present touch on the Rope differs from a new interception after F', () => {
  const disc = { id: 'pilot-round', schemaVersion: COLLISION_PROXY_SCHEMA_VERSION,
    primitives: [{ id: 'hull', kind: 'circle', x: 0, z: 0, r: 1 }] };
  const body = (id, type, x, vx, radius) => ({
    id, type, radius, alive: true, collides: true, pos: { x, z: 0 }, vel: { x: vx, z: 0 },
    physicsBody: { dynamic: true, collisionProxyManifest: disc },
  });
  const pilot = body(1, 'ship', 15, 76, 10), core = body(2, 'asteroid', 0, 100, 9);
  const enemy = body(3, 'ship', 40, 0, 5);
  const state = { playerId: 1, haul: { shape: { reach: 9, manifest: disc } }, entityList: [pilot, core, enemy] };
  const release = () => firstHit(state, core, enemy);
  assert.equal(release()?.id, enemy.id, '24 WU/s existing touch');
  pilot.vel.x = 10;
  assert.equal(release(), undefined, 'hard contact still matters');
  pilot.vel.x = 76;
  pilot.pos.x = 23;
  assert.equal(release(), undefined, 'a later slow contact can intercept');
  pilot.pos.x = -50;
  const cell = body(4, 'payload', 24, 0, 4);
  state.entityList.push(cell);
  assert.equal(release(), undefined, 'a real intervening cell');
  assert.equal(firstHit(state, core, cell)?.id, cell.id, 'early throw goes to that cell');

  // Same plan view. The physics owner sees a box on the deck below
  // the seats, then an airborne one directly across their path.
  cell.quat = { x: 0, y: 0, z: 0, w: 1 };
  cell.pos.y = -21;
  const physics = { sweepFloorBody(out, e, a, b, r) {
    assert.equal(e, cell);
    assert.equal(r, 9);
    if (e.pos.y + e.radius < a.y - r) return false;
    const x = e.pos.x - e.radius - r;
    if (x < a.x || x > b.x) return false;
    Object.assign(out, { t: (x - a.x) / (b.x - a.x), nx: -1, nz: 0 });
    return true;
  } };
  const cast = target => firstHit(state, core, target, null, physics);
  assert.equal(cast(cell), undefined, 'the deck drop cannot be the first hit');
  assert.equal(cast(enemy)?.id, enemy.id, 'the load passes above it');
  cell.pos.y = 0;
  assert.equal(cast(cell)?.id, cell.id, 'an elevated cell can take the first hit');
  assert.equal(cast(enemy), undefined, 'a lifted cell still intercepts the throw');
});

test('keep the pull through the turn, release before the Bruiser hits', () => {
  // The long, oblique coast reached the right hull but closed at 36 WU/s.
  assert.equal(cutIntoCharge({ when: 0.282153, closing: 61.6 }), false);
  assert.equal(cutIntoCharge({ when: 4 / 60, closing: 36 }), false);
  assert.equal(cutIntoCharge({ when: 4 / 60, closing: 96 }), true);
  assert.equal(cutIntoCharge({ when: 1 / 60, closing: 96 }), false,
    'the next physics solve precedes the Rope cut');
});

test('repeat the hard held hit before the wreck comes off the Rope', () => {
  const hits = [
    { tick: 3384, id: 362, held: true, closing: 29, hull: 199 },
    { tick: 3426, id: 415, held: true, closing: 77, hull: 233 },
    { tick: 3447, id: 415, held: false, closing: 160, hull: 233 },
    { tick: 3509, id: 362, held: true, closing: 120, hull: 0 },
  ];
  assert.equal(chargeRepeat({ hits }), undefined);
  hits.push({ tick: 3606, id: 362, held: true, closing: 127, hull: 199 });
  assert.deepEqual(chargeRepeat({ hits }), { tick: 3601, target: 362, impact: 3606 });
});

test('after bowling a Raider load, change flank for repeated cover and stay when shots land', () => {
  let tick = 0;
  const pilot = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const foe = { id: 376, pos: { x: 180, z: 0 }, vel: { x: 0, z: 0 }, hull: 120, shield: 0 };
  const wall = { id: 77, type: 'station', data: { foundryHallPieceId: 'column' } };
  const state = { playerId: 1, entities: new Map([[77, wall]]), entityList: [wall] };
  const handlers = {}, keys = new Set(), result = {};
  const pass = finishRaiders({ pilot, state, bus: { on: (name, fn) => { handlers[name] = fn; } },
    hold: key => keys.add(key), up: key => keys.delete(key), aimAt: p => p, send() {}, tap() {},
  }, () => tick, result);
  const hit = (ownerId, targetId) => handlers['projectile:hit']({ ownerId, targetId });
  pass(foe);
  assert.ok(keys.has('KeyD'));
  for (let i = 0; i < 5; i++) hit(3, 77);
  tick = 150;
  pass(foe);
  assert.equal(result.follow.turns.length, 0, 'another gun hit the wall');
  for (let i = 0; i < 5; i++) hit(1, 77);
  tick = 156;
  pass(foe);
  assert.ok(keys.has('KeyA') && !keys.has('KeyD'));
  assert.equal(result.follow.stoppedBy.column, 5);
  tick = 250;
  hit(1, foe.id);
  tick = 360;
  pass(foe);
  assert.equal(result.follow.turns.length, 1, 'stay on the clear side');
  tick = 432;
  pass(foe);
  assert.ok(keys.has('KeyD'), 'leave a second long dry spell even without a wall receipt');
});

test('Raiders swapping range do not hide three hits on the same wall', () => {
  let now = 0, onHit;
  const pilot = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const a = { id: 10, pos: { x: 140, z: 0 }, vel: { x: 0, z: 0 }, hull: 30, shield: 0 };
  const b = { ...a, id: 11, pos: { x: 150, z: 0 } };
  const wall = { id: 20, type: 'prop' };
  const state = { playerId: 1, player: {}, entities: new Map([[20, wall]]), entityList: [wall] };
  const result = {};
  const pass = finishRaiders({ pilot, state,
    bus: { on(name, fn) { if (name === 'projectile:hit') onHit = fn; } },
    hold() {}, up() {}, aimAt: p => p, send() {}, tap() {},
  }, () => now, result);
  pass(a, [a, b]);
  for (const distance of [130, 150, 130]) {
    onHit({ ownerId: pilot.id, targetId: wall.id });
    b.pos.x = distance;
    now += 32;
    pass(distance < 140 ? b : a, [a, b]);
  }
  assert.deepEqual(result.follow.turns.map(t => t.id), [a.id]);
  now = 120;
  pass(b, [b]);
  assert.equal(result.follow.last.id, b.id, 'retired targets lose focus immediately');
});

test('three shots into cover let the Raider pilot turn on an exposed flank', () => {
  let now = 0, hit;
  const pilot = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const foe = { ...pilot, id: 10, pos: { x: 140, z: 0 } };
  const flank = { ...foe, id: 11, pos: { x: 0, z: 235 } };
  const wall = { id: 20, type: 'station' }, result = {};
  const state = { playerId: 1, player: {}, entities: new Map([[20, wall]]), entityList: [wall] };
  const pass = finishRaiders({ pilot, state, bus: { on(name, fn) { if (name === 'projectile:hit') hit = fn; } },
    hold() {}, up() {}, aimAt: p => p, send() {}, tap() {},
  }, () => now, result);
  pass(foe, [foe, flank]);
  for (let i = 0; i < 3; i++) hit({ ownerId: 1, targetId: 20 });
  now = 60;
  pass(foe, [foe, flank]);
  now = 120;
  pass(foe, [foe, flank]);
  assert.equal(result.follow.last.id, flank.id);
  assert.deepEqual(result.follow.switches, [{ tick: 60, from: 10, to: 11, blocked: 3 }]);
});

test('a second blocked pass reels a caught Raider into range without cutting it again', () => {
  let now = 0, shot;
  const pilot = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const foe = { id: 426, pos: { x: 188, z: 0 }, vel: { x: 0, z: 0 }, hull: 8, shield: 0 };
  const wall = { id: 77, type: 'prop' };
  const state = { playerId: 1, player: {}, entities: new Map([[77, wall]]), entityList: [wall] };
  const keys = new Set(), taps = [];
  const pass = finishRaiders({ pilot, state,
    bus: { on(name, fn) { if (name === 'projectile:hit') shot = fn; } },
    hold: key => keys.add(key), up: key => keys.delete(key), aimAt: p => p, send() {}, tap: key => taps.push(key),
  }, () => now, {});
  pass(foe);
  const screened = () => {
    for (let i = 0; i < 3; i++) shot({ ownerId: pilot.id, targetId: wall.id });
    now += 90;
    pass(foe);
  };
  screened();
  state.player.tether = { active: true, targetId: foe.id };
  screened();
  assert.deepEqual(taps, ['KeyF']);
  assert.ok(keys.has('BracketLeft'));
  foe.pos.x = 65;
  pass(foe);
  assert.ok(!keys.has('BracketLeft'));
  foe.pos.x = 188;
  pass(foe);
  state.player.tether.targetId = wall.id;
  pass(foe);
  assert.ok(!keys.has('BracketLeft'));
});

test('one ace needs lead, two in one box already cancel their drift', () => {
  const throat = { pos: { x: 0, z: 0 }, halfX: 46, halfZ: 38 };
  const ace = { id: 342, alive: true, type: 'ship', mass: 36, radius: 18,
    pos: { x: -98, z: -188 }, vel: { x: 45, z: 15 } };
  const state = { playerId: 1, player: {}, entityList: [ace] };
  const box = { x0: -114, z0: -204, x1: -82, z1: -172 };
  const launch = (aim, impulse) => {
    const dir = telekinesisDirection(ace.pos, aim);
    const kick = impulse(1, [box], ace, dir, {});
    const vx = ace.vel.x + kick.x / ace.mass, vz = ace.vel.z + kick.z / ace.mass;
    return ace.pos.x - ace.pos.z * vx / vz;
  };
  const single = throwLine(state, ace, throat, box);
  assert.ok(single.x < -20);
  assert.ok(Math.abs(launch(single, telekinesisImpulse)) < 0.001);
  state.entityList.push({ ...ace, id: 345, pos: { x: -136, z: -188 }, vel: { x: 120, z: 0 } });
  assert.equal(throwLine(state, ace, throat, box, null, { solo: true }), undefined,
    'a companion can enter the box during the two drags');
  state.entityList.pop();
  state.entityList.push({ ...ace, id: 345, pos: { x: -98, z: -158 } });
  const pair = throwLine(state, ace, throat, box);
  assert.deepEqual(pair, throat.pos);
  assert.equal(throwLine(state, ace, throat, box, null, { solo: true }), undefined,
    'save the press attempt while a second ace is in the box');
  assert.ok(Math.abs(launch(pair, salvoImpulse)) < 0.001);
  assert.ok(Math.abs(launch(single, salvoImpulse)) > 20, 'double correction misses the lane');
  // A third ship crossed this otherwise centred throw about half a
  // second after release. Its current position alone is off the line.
  const escort = { ...ace, id: 351, radius: 10, pos: { x: -110, z: -94 }, vel: { x: 110, z: 0 } };
  state.entityList.push(escort);
  let stopped;
  assert.equal(throwLine(state, ace, throat, box, e => { stopped = e.id; }), undefined);
  assert.equal(stopped, escort.id);
  escort.vel.x = -110;
  assert.deepEqual(throwLine(state, ace, throat, box), throat.pos, 'the escort is leaving the lane');
  escort.pos = { x: 35, z: 67 };
  escort.vel.x = 0;
  assert.deepEqual(throwLine(state, ace, throat, box), throat.pos, 'the escort is beyond the press');
  const grazing = { ...ace, pos: { x: -81, z: -108 }, vel: { x: 52, z: 8 } };
  assert.equal(throwLine(state, grazing, throat, box), undefined, 'second route clips a post');
});

test('the press throw accounts for an inbound ace losing speed along the drag', () => {
  const throat = { pos: { x: 0, z: 0 }, halfX: 46, halfZ: 38 };
  const ace = { id: 342, alive: true, type: 'ship', mass: 36, radius: 18,
    pos: { x: -105, z: -196 }, vel: { x: -56, z: -41 } };
  const box = { x0: -121, z0: -212, x1: -89, z1: -180 };
  const aim = throwLine({ playerId: 1, player: {}, entityList: [ace] }, ace, throat, box);
  const dir = telekinesisDirection(ace.pos, aim);
  const kick = telekinesisImpulse(1, [box], ace, dir);
  const inbound = ace.vel.x * dir.x + ace.vel.z * dir.z;
  assert.ok(inbound < 0);
  const vx = ace.vel.x - inbound * dir.x + kick.x / ace.mass;
  const vz = ace.vel.z - inbound * dir.z + kick.z / ace.mass;
  assert.ok(Math.abs(ace.pos.x - ace.pos.z * vx / vz) < 0.001, 'cross the anvil centre');
  const bite = (-throat.halfZ - ace.pos.z) / vz + FOUNDRY_PRESS_TRAP.tellS;
  assert.ok(Math.abs(ace.pos.x + vx * bite) + ace.radius < throat.halfX,
    'clear the opposite column through the warning');
});

test('feed the press after the escort wreck falls clear of the Corsair', () => {
  const throat = { pos: { x: 0, z: 0 }, halfX: 46, halfZ: 38 };
  const ace = { id: 342, alive: true, type: 'ship', mass: 36, radius: 18,
    pos: { x: -95, z: -187 }, vel: { x: -3, z: -10 } };
  const wreck = { id: 366, alive: true, type: 'wreck', radius: 9, mass: 16,
    pos: { x: -47, y: 0, z: -93 }, vel: { x: 0, y: 0, z: 0 }, quat: { w: 1 } };
  const state = { playerId: 1, player: {}, entityList: [ace, wreck] };
  const box = { x0: -111, z0: -203, x1: -79, z1: -171 };
  const physics = { sweepFloorBody(out, body, start, end, radius) {
    assert.equal(body, wreck);
    assert.equal(start, ace.pos);
    assert.ok(Math.abs(end.x) < 0.001 && Math.abs(end.z) < 0.001);
    return body.pos.y + 3 >= -radius;
  } };
  const shot = () => throwLine(state, ace, throat, box, null, { solo: true, physics });
  assert.equal(shot(), undefined);
  wreck.pos.y = -21;
  assert.ok(shot());
});
