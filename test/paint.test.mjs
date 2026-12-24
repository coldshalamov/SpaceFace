import test from 'node:test';
import assert from 'node:assert/strict';
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');

function rig() {
  const pen = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) };
  const drawn = [], heard = new Map();
  const renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, getClearAlpha: () => 1, getClearColor: (c) => c, setClearColor() {}, clear() {},
    render: (scene) => drawn.push(scene.children[0].geometry.instanceCount) };
  const bus = { on: (n, f) => { heard.set(n, f); return () => heard.delete(n); } };
  const ship = { id: 7, type: 'ship', pos: { x: 40, z: 0 }, vel: { x: 300, z: 0 }, radius: 16, data: { enemyId: 'reaver_pirate' } };
  const state = { mode: 'flight', playerId: 1, entities: new Map([[7, ship]]), player: {}, settings: {} };
  return { renderer, bus, heard, state, drawn, scene: new THREE.Scene() };
}

test('a ship that blows is painted on the deck once, and the deck costs nothing after', async () => {
  const { createPaintSystem } = await import('../src/render/paint.js');
  const r = rig(), paint = createPaintSystem(r.scene, { renderer: r.renderer });
  paint.bindBus(r.bus, r.state);
  const deck = { active: true, hallCenter: { x: 0, z: 0 }, floorY: -24, frameOrigin: null };
  paint.update(1 / 60, deck);
  const kill = { id: 7, type: 'ship', pos: { x: 40, z: 0 }, radius: 16 };
  r.heard.get('entity:killed')(kill);
  paint.update(1 / 60, deck);
  assert.equal(r.drawn.length, 0, 'the paint waits for the ship to let go');
  paint.kill(kill);
  paint.update(1 / 60, deck);
  assert.ok(r.drawn[0] >= 2, 'a splat and the streak the way it was going');
  for (let i = 0; i < 300; i++) paint.update(1 / 60, deck);
  const after = r.drawn.length;
  assert.ok(after > 3, 'the drops landed');
  for (let i = 0; i < 300; i++) paint.update(1 / 60, deck);
  assert.equal(r.drawn.length, after, 'dry paint is never drawn into the picture again');
  paint.kill(kill);
  paint.update(1 / 60, deck);
  assert.equal(r.drawn.length, after, 'one ship bursts once');
  paint.dispose();
  assert.equal(r.scene.children.length, 0);
});

test('open space has no floor to paint: the burst hangs instead', async () => {
  const { createPaintSystem } = await import('../src/render/paint.js');
  const r = rig(), paint = createPaintSystem(r.scene, { renderer: r.renderer });
  paint.bindBus(r.bus, r.state);
  paint.update(1 / 60, { active: false });
  const kill = { id: 7, type: 'ship', pos: { x: 40, z: 0 }, radius: 16 };
  r.heard.get('entity:killed')(kill);
  paint.kill(kill);
  for (let i = 0; i < 60; i++) paint.update(1 / 60, { active: false });
  assert.equal(r.drawn.length, 0);
  assert.equal(paint.root.children.filter((m) => m.visible).length, 1, 'the drops are still in the air');
  paint.dispose();
});

test('hits, slams and pickups each leave their own paint, and the player\'s own ship never bleeds', async () => {
  const { createPaintSystem } = await import('../src/render/paint.js');
  const r = rig(), paint = createPaintSystem(r.scene, { renderer: r.renderer });
  r.state.entities.set(1, { id: 1, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, data: {} });
  paint.bindBus(r.bus, r.state);
  const deck = { active: true, hallCenter: { x: 0, z: 0 }, floorY: -24, frameOrigin: null };
  const settle = () => { const was = r.drawn.length; for (let i = 0; i < 200; i++) paint.update(1 / 60, deck); return r.drawn.length - was; };
  settle();
  r.heard.get('combat:damage')({ targetId: 1, attackerId: 7, hullDamage: 40, pos: { x: 0, z: 0 } });
  assert.equal(settle(), 0);
  r.heard.get('combat:damage')({ targetId: 7, attackerId: 1, hullDamage: 40, pos: { x: 40, z: 0 } });
  assert.ok(settle() > 0, 'a hit chips paint');
  r.heard.get('combat:collisionConsequence')({ targetId: 7, pos: { x: 40, z: 0 }, normal: { x: -1, z: 0 }, exchangedMomentum: 8000 });
  assert.ok(settle() > 0, 'a slam leaves its shape');
  r.heard.get('haul:grew')({ memberId: 7, x: 40, z: 0, radius: 14 });
  assert.ok(settle() > 0, 'a pickup marks the deck');
  paint.dispose();
});
