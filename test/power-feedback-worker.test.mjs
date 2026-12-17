import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { vfx } from '../src/render/vfx.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';
import { hitFactPipeline, powerOutcome } from '../src/systems/powerVerbs.js';
import { createHitFactPipeline, defineAbilityModifier } from '../src/data/runModifiers.js';

function fixture(t) {
  const ship = { id: 1, alive: true, type: 'ship', radius: 10, pos: { x: 0, z: 0 }, rot: 0 };
  const actor = { id: 2, alive: true, type: 'ship', occupantGeneration: 5, radius: 9,
    pos: { x: 1040, z: 500 }, vel: { x: 0, z: 130 }, rot: 0 };
  const actors = { active: true, coverageTick: 60, entities: new Map([[actor.id, actor]]),
    owns(id, life) { return this.entities.get(id)?.occupantGeneration === life; } };
  const state = { tick: 60, simTime: 1, playerId: 1, entityList: [ship], entities: new Map([[1, ship]]),
    fields: { active: [] }, render: { combatActors: actors }, settings: {} };
  const bus = createBus();
  const fx = new PowerFx(new THREE.Scene(), { wuPerPx: () => 1.5,
    toLocal(x, z, out) { out.x = x - 1000; out.z = z - 500; return out; } });
  const owner = Object.assign(Object.create(vfx), { bus, state, _powerFx: fx, _subs: [] });
  owner._subscribe();
  t.after(() => { bus.clear(); fx.dispose(); });
  function deliver(type, data) {
    const receipt = projectBridgeEvent(type, data);
    assert.equal(receipt.dropped, false);
    bus.emit(type, receipt.flat);
  }
  function step(tick) {
    state.tick = actors.coverageTick = tick;
    state.simTime = tick / 60;
    fx.update(1 / 60, state);
  }
  function deploy(kind) {
    const field = { id: kind, kind, center: { x: 1000, z: 500 }, radius: 120 };
    deliver('fields:deployed', { fieldId: kind, kind, center: field.center, radius: field.radius, expireAt: 3 });
    state.fields.active.push(field);
  }
  step(60);
  return { state, fx, actor, bus, deliver, step, deploy };
}

test('one worker outcome strokes the chosen life along the accepted impulse, even in a crowd', t => {
  const { fx, actor, deliver } = fixture(t);
  const contacts = Array.from({ length: 24 }, (_, i) => ({
    targetId: i ? i + 10 : actor.id, targetGeneration: 5, dx: 3, dz: 4, effect: 'impulse',
    x: actor.pos.x, z: actor.pos.z,
  }));
  const receipt = { power: 'bomb', result: 'hit', accepted: true, targetId: actor.id, ownerId: 1, contacts };
  const before = fx.sparks.emitted;
  deliver('presentation:powerOutcome', receipt);
  deliver('presentation:powerOutcome', { ...receipt, power: 'shove' });
  assert.equal(fx.sparks.emitted, before + 2, 'the existing field contact owner alone draws Shove');
  const velocity = fx.sparks.attrs[1];
  assert.ok(Math.abs(velocity.getX(before) / velocity.getZ(before) - 0.75) < 1e-5);
  actor.occupantGeneration++;
  deliver('presentation:powerOutcome', receipt);
  deliver('massSeed:staked', { targetId: actor.id, targetGeneration: 5, pos: actor.pos, endAt: 4 });
  assert.equal(fx.sparks.emitted, before + 2);
  assert.equal(fx.activeStakes.size, 0);
});

test('Shove follows the Swarm packet once at the visible hull, across a stale structural mirror', t => {
  const { state, fx, actor, deploy, step, deliver } = fixture(t);
  const mirror = { ...actor, pos: { x: 1020, z: 500 }, vel: { x: 0, z: 0 } };
  state.entityList.push(mirror); state.entities.set(mirror.id, mirror);
  deploy('repulsor');
  const before = fx.sparks.emitted;
  actor.vel.x = 20; mirror.vel.x = 70; step(61);
  assert.equal(fx.sparks.emitted, before);
  const packet = { tick: 61, contacts: [{ fieldId: 'repulsor', kind: 'repulsor',
    targetId: actor.id, generation: actor.occupantGeneration, dx: 20, dz: 0 }] };
  deliver('fields:contacts', packet);
  assert.equal(fx.sparks.emitted - before, 2);
  const [position, velocity, size] = fx.sparks.attrs;
  for (const i of [before, before + 1]) {
    assert.equal(position.getX(i), 40);
    assert.ok(Math.abs(position.getZ(i)) > actor.radius);
    assert.ok(velocity.getX(i) > 0 && velocity.getZ(i) === 0, 'pressure points outwards despite lateral drift');
    assert.ok(size.getX(i) >= 3.5);
  }
  actor.occupantGeneration++; actor.vel.x = 100; step(68);
  deliver('fields:contacts', packet);
  assert.equal(fx.sparks.emitted - before, 2, 'a new occupant does not inherit the old force receipt');
});

test('Pull grips a packet-only target on accepted contact, independently of velocity', t => {
  const { fx, actor, deliver, deploy, step } = fixture(t);
  deploy('well');
  deliver('fields:pullMarked', { fieldId: 'well', targetId: actor.id });
  deliver('fields:contacts', { tick: 60, contacts: [{ fieldId: 'well', kind: 'well',
    targetId: actor.id, generation: actor.occupantGeneration, dx: -2, dz: 0 }] });
  step(60);
  const [position, velocity, , color] = fx.sparks.attrs;
  let streaks = 0;
  for (let i = 0; i < fx.sparks.highWater; i++) if (color.getW(i) === SPARK_SHAPE.STREAK) {
    assert.equal(position.getX(i), 40); assert.ok(velocity.getX(i) < 0);
    streaks++;
  }
  assert.equal(streaks, 2);
  const count = fx.sparks.emitted;
  step(60);
  assert.equal(fx.sparks.emitted, count, 'a held frame does not replay the mark');
});

test('Pin uses remaining world flight time and ignores the previous anchor’s delayed collapse', t => {
  const { state, fx, deliver, step } = fixture(t);
  const cast = { spawnPos: { x: 1000, z: 500 }, lockPos: { x: 1090, z: 500 }, lockAt: 1.1, expireAt: 10 };
  deliver('massSeed:deployed', { ...cast, seedId: 31 });
  assert.ok(Math.abs(fx.sparks.attrs[0].getW(12) - 0.1) < 1e-5);
  deliver('massSeed:deployed', { ...cast, seedId: 32 });
  deliver('massSeed:collapsed', { seedId: 31 });
  deliver('massSeed:locked', { seedId: 32, pos: cast.lockPos });
  state.entities.set(32, { id: 32, pos: cast.lockPos, occupantGeneration: 1 });
  state.render.frameRecord = { frame: 1, presented(id, out) {
    return id === 32 ? Object.assign(out, { x: 1088, z: 501 }) : null;
  } };
  step(66);
  assert.equal(fx.pin.seedId, 32);
  assert.equal(fx.pin.phase, 'held');
  assert.equal(fx.pin.x, 88); assert.equal(fx.pin.z, 1);
  deliver('massSeed:collapsed', { seedId: 32 });
  assert.equal(fx.pin, null);
});

test('A delayed stake does not replay its four-second hold as flight or bind a recycled ID', t => {
  const { fx, actor, deliver, step } = fixture(t);
  deliver('massSeed:stakeCast', { targetId: 2, from: { x: 1000, z: 500 }, to: actor.pos, startAt: 0.98, endAt: 4.98 });
  assert.ok(fx.sparks.attrs[0].getW(12) < 0.02);
  deliver('massSeed:staked', { targetId: 2, pos: actor.pos, endAt: 4.98 });
  step(61);
  assert.equal(fx.sheets.sustainedCursor, 2);
  actor.occupantGeneration++; step(62);
  assert.equal(fx.sheets.sustainedCursor, 0);
  assert.equal(fx.activeStakes.size, 0);
});

test('Plow keeps packet-only cargo arcs and its launch wake until the receipt expires', t => {
  const { state, fx, actor, deliver, step } = fixture(t);
  actor.type = 'asteroid';
  state.fields.active.push({ id: 'cone', kind: 'cone', ownerId: 1, center: { x: 10, z: 0 }, radius: 220 });
  state.fields.plow = { held: [{ id: actor.id }] };
  step(61);
  assert.equal(fx.stats.plowArcSegments, 8);
  deliver('fields:plowLaunched', { count: 1, ids: [actor.id], dir: { x: 1, z: 0 }, energisedUntil: 4 });
  state.fields.active.length = 0;
  state.fields.plow.held.length = 0;
  step(62);
  assert.equal(fx.stats.plowTrailBodies, 1);
  step(240);
  assert.equal(fx.stats.plowTrailBodies, 0);
});

test('one power hit fact strokes the worker once; resetting or removing the card clears its feedback', t => {
  const { state, fx, actor, deliver } = fixture(t);
  const captureBus = createBus();
  const receipts = [];
  captureBus.on('presentation:powerOutcome', (payload) => receipts.push(payload));
  const contacts = [{ targetId: actor.id, targetGeneration: actor.occupantGeneration,
    dx: 3, dz: 4, effect: 'impulse', x: actor.pos.x, z: actor.pos.z }];
  const before = fx.sparks.emitted;
  powerOutcome(captureBus, state, 'bomb', 'hit', { contacts });
  powerOutcome(captureBus, state, 'bomb', 'hit', { contacts });
  assert.equal(receipts.length, 1, 'the same power hit fact publishes one receipt');
  deliver('presentation:powerOutcome', receipts[0]);
  const stroked = fx.sparks.emitted - before;
  assert.ok(stroked > 0, 'the accepted outcome stroked its chosen life');
  hitFactPipeline(state).reset();
  powerOutcome(captureBus, state, 'bomb', 'hit', { contacts });
  assert.equal(receipts.length, 2, 'starting over gives the fact a fresh ledger');
  deliver('presentation:powerOutcome', receipts[1]);
  assert.equal(fx.sparks.emitted - before, stroked * 2, 'the fresh fact strokes once, not twice');

  const cards = createHitFactPipeline();
  let feedback = 0;
  const chosen = defineAbilityModifier({
    id: 'chosen_card', kind: 'ability', order: 1,
    apply: () => { feedback += 1; return 'applied'; },
  });
  cards.queue({ kind: 'power', tick: 60, actorId: 1, targetId: actor.id, effect: 'hit' },
    { owner: 'test' });
  cards.flush([], { owner: 'test', isCurrent: true });
  assert.equal(feedback, 0, 'a removed card emits no feedback for its queued fact');
  cards.queue({ kind: 'power', tick: 60, actorId: 1, targetId: actor.id, effect: 'hit' },
    { owner: 'test' });
  cards.flush([chosen], { owner: 'test', isCurrent: true });
  assert.equal(feedback, 1, 'the active card applies its feedback once');
  cards.reset();
});
