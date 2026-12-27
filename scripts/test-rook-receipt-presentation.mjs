// Drive one Rook sale through the real event subscriptions and Three geometry.
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createBus } from '../src/core/eventBus.js';
import { rookPadPosition } from '../src/characters/rookRules.js';
import { createRookBooth } from '../src/systems/rookBooth.js';
import { ActionVfx } from '../src/render/actionVfx.js';
import { vfx } from '../src/render/vfx.js';
import { installCombatVerbCueDispatch } from '../src/audio/combatVerbCues.js';

const pad = rookPadPosition();
const player = { id: 1, type: 'ship', alive: true, pos: { x: pad.x + 150, z: pad.z }, radius: 6 };
const wreck = { id: 2, type: 'wreck', alive: true, mass: 1800, radius: 9,
  pos: { ...pad }, vel: { x: 0, z: 0 }, data: {} };
const state = {
  playerId: player.id, simTime: 1, tick: 60, mode: 'flight', story: { flags: {} }, settings: { video: {} },
  world: { currentSectorId: 'sector_charon_expanse' },
  entities: new Map([[player.id, player], [wreck.id, wreck]]), entityList: [player, wreck],
};
let nextId = 3;
const helpers = {
  spawnEntity(spec) {
    const entity = { ...spec, id: nextId++, alive: true };
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  },
  removeEntity(id) {
    state.entities.get(id).alive = false;
    state.entities.delete(id);
  },
};

const bus = createBus();
const scene = new Scene();
const batch = new ActionVfx(scene);
const presenter = Object.assign(Object.create(vfx), { state, bus, _scene: scene, _actionVfx: batch, _subs: [] });
presenter._subscribe();
const receipts = [];
bus.on('salvage:completed', p => receipts.push({ payload: p, present: state.entities.get(p.wreckId) === wreck }));
const played = [];
installCombatVerbCueDispatch({ state, play(id, options) { played.push({ id, options }); return true; } }, bus);

const booth = createRookBooth();
booth.init({ state, bus, helpers });
booth.update(1 / 60, state);
assert.equal(wreck.alive, false);
assert.equal(state.entities.has(wreck.id), false);
assert.equal(receipts.length, 1);
assert.ok(receipts[0].present, 'the sale receipt precedes hull removal');
const { payload } = receipts[0];
assert.equal(payload.source, 'rook:booth');
assert.equal(payload.wreckId, wreck.id);
assert.equal(batch.live, 1);
const slot = batch.slots.find(s => s.alive);
assert.equal(slot.recipe.verb, 'harvest');
assert.equal(slot.recipe.primitive, 'deposition');
assert.equal(slot.recipe.life, 1.2);
assert.equal(slot.x, pad.x);
assert.equal(slot.z, pad.z);
assert.equal(slot.radius, wreck.radius);
assert.equal(slot.attached, false);
assert.equal(slot.provenance, 'receipt');
const payment = played.filter(sound => sound.id === 'sfx_cash_register');
assert.equal(payment.length, 1);
assert.equal(payment[0].options.position.x, pad.x);
assert.equal(payment[0].options.position.z, pad.z);
assert.equal(batch.emit('salvage:completed', payload, state), false, 'same tick duplicate is debounced');
booth.update(1 / 60, state);
assert.equal(receipts.length, 1);
assert.equal(batch.update(state), 1);
assert.ok(batch.inspect().surfaces > 0, 'the receipt produces geometry after the wreck has gone');
state.simTime += slot.recipe.life + 0.01;
assert.equal(batch.update(state), 0, 'the sale effect retires on time');
assert.equal(batch.inspect().surfaces, 0);
const { capacity } = batch.inspect();
assert.equal(capacity, 32);
for (let i = 0; i < capacity; i++) {
  assert.ok(batch.emit('salvage:completed', { ...payload, wreckId: 100 + i }, state));
}
assert.equal(batch.emit('salvage:completed', { ...payload, wreckId: 999 }, state), false);
assert.equal(batch.live, capacity);
batch.dispose();
console.log('PASS Rook sale, positioned cash cue, 1.2s harvest geometry and bounded receipt pool');
