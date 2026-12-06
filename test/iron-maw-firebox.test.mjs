import test from 'node:test';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ironMawFireFade, ironMawFirePulse, updateIronMawFirebox } from '../src/render/ironMawFirebox.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

function mawState() {
  return {
    mode: 'flight',
    run: { kind: 'survival', phase: 'active', wave: 5 },
    capitalBossEncounters: {
      fights: {
        'swarm:w3': {
          fightId: 'swarm:w3', encounterId: 'capital_boss_hulk', bossId: 1, phase: 'recovery', suspended: false,
          clock: 10, recovery: { beatId: 'port_battery', startedAt: 0, durationTicks: 300 },
        },
      },
    },
    entities: new Map([[1, {
      id: 1, alive: true, radius: 100, pos: { x: 100, z: 200 }, rot: 0,
      data: { lootTableId: 'dreadnought_boss' },
    }]]),
  };
}

test('Iron Maw firebox pulse and fades stay inside their authored envelopes', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 240; i++) {
    const pulse = ironMawFirePulse(i / 60);
    min = Math.min(min, pulse);
    max = Math.max(max, pulse);
  }
  assert.ok(min >= 0.79 && min <= 0.81, `pulse floor ${min}`);
  assert.ok(max >= 0.99 && max <= 1.01, `pulse ceiling ${max}`);
  let alpha = 0;
  for (let i = 0; i < 12; i++) alpha = ironMawFireFade(alpha, true, 1 / 60);
  assert.equal(alpha, 1, 'fire fades in within 0.2 s');
  for (let i = 0; i < 24; i++) alpha = ironMawFireFade(alpha, false, 1 / 60);
  assert.equal(alpha, 0, 'fire fades out within 0.4 s');
});


const RULE = 'W-2 2026-12-06: the jaw is a depth-tested furnace in the bow plus one pool light; no card, no ring';

// A boss body: a hull box 200 long, 40 tall, centred on the root, so its bow deck is at y = 20.
function bossRoot(state, x = 0, z = 0) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.add(new THREE.Mesh(new THREE.BoxGeometry(200, 40, 100), new THREE.MeshStandardMaterial()));
  root.updateMatrixWorld(true);
  return root;
}

function makeOwner({ withRoot = true } = {}) {
  const state = mawState();
  const scene = new THREE.Scene();
  const requested = [];
  bindNocturneScene(scene, {
    createLight(id, type, options) {
      requested.push({ id, type, options });
      return { name: id, position: new THREE.Vector3(), intensity: 0, distance: options.range, dispose() {} };
    },
  });
  const root = bossRoot(state);
  const owner = { scene, state, _meshes: new Map(withRoot ? [[1, root]] : []), _frameMembrane: { toLocal: (p, out) => { out.x = p.x; out.z = p.z; return out; } } };
  return { owner, root, requested, scene };
}

test('the open jaw is one depth-tested furnace under the boss root, with no card and no ring', () => {
  const { owner, root, scene } = makeOwner();
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.alpha, 1);
  assert.equal(fx.furnace.parent, root, `${RULE}: the furnace moves and turns with the hull`);
  assert.equal(fx.furnace.visible, true);
  assert.equal(fx.furnace.material.depthTest, true, RULE);
  assert.equal(fx.furnace.material.depthWrite, true, RULE);
  assert.equal(fx.furnace.material.transparent, false, RULE);
  assert.equal(fx.furnace.renderOrder, 0, `${RULE}: ordinary opaque pass, no render-order lift`);
  assert.equal(fx.furnace.material.side, THREE.DoubleSide);
  assert.ok(fx.furnace.material.emissiveIntensity > 2, 'the furnace glows while open');
  let sprites = 0; let tori = 0; let depthOff = 0;
  const walk = (o) => {
    if (o.isSprite) sprites++;
    if (o.geometry && /Torus|Ring/.test(o.geometry.type)) tori++;
    if (o.material && o.material.depthTest === false) depthOff++;
  };
  scene.traverse(walk); root.traverse(walk);
  assert.equal(sprites, 0, `${RULE}: no Sprite`);
  assert.equal(tori, 0, `${RULE}: no torus or ring`);
  assert.equal(depthOff, 0, `${RULE}: nothing in the jaw draws with the depth test off`);
  assert.equal(scene.children.length, 0, 'nothing is added loose to the scene');
  assert.equal(scene.children.some((o) => o.isLight), false, 'the jaw never constructs a THREE light');
});

test('the furnace front edge is on the mouth near edge and its top sits on the bow deck', () => {
  const { owner, root } = makeOwner();
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  root.updateMatrixWorld(true);
  const boss = owner.state.entities.get(1);
  const spec = IRON_MAW.swarmMouth;
  const front = new THREE.Vector3(0, 0, 0).applyMatrix4(fx.furnace.matrixWorld);
  const ahead = (front.x - boss.pos.x) * Math.cos(boss.rot) + (front.z - boss.pos.z) * Math.sin(boss.rot);
  // The root here sits at the origin, the boss entity at (100, 200): measure relative to the root's own frame.
  const aheadInRoot = front.x * Math.cos(boss.rot) + front.z * Math.sin(boss.rot);
  assert.ok(Math.abs(aheadInRoot - (spec.centerAhead - spec.radius)) <= 0.5, `${RULE}: front edge ${aheadInRoot} vs near edge ${spec.centerAhead - spec.radius} (${ahead})`);
  assert.ok(Math.abs(fx.deckY - 20) < 1e-6, `deck height is the hull's top at the bow, got ${fx.deckY}`);
  assert.ok(Math.abs(front.y - 20.3) < 1e-6, 'the furnace floor lies 0.3 WU over the deck');
  const bb = new THREE.Box3().setFromObject(fx.furnace);
  assert.ok(bb.min.x >= front.x - spec.radius * 0.8 - 1e-6 && bb.max.x <= front.x + 1e-6, 'it runs back from the front edge into the bow');
  assert.ok(Math.abs((bb.max.z - bb.min.z) - spec.radius * 0.9) < 1e-6, 'its width is 0.9 mouth radius');
});

test('one scene light named iron-maw-throat is requested and follows the fade', () => {
  const { owner, requested } = makeOwner();
  for (let i = 0; i < 40; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(requested.length, 1, `${RULE}: exactly one light`);
  assert.equal(requested[0].id, 'iron-maw-throat');
  assert.equal(requested[0].type, 'point');
  assert.equal(requested[0].options.color, 0xff8a3a);
  assert.equal(requested[0].options.range, IRON_MAW.swarmMouth.radius * 2.5);
  assert.ok(requested[0].options.priority >= 3, 'high priority');
  const fx = owner._ironMawFirebox;
  assert.ok(fx.light.intensity > 0, 'the jaw is lit while open');
  owner.state.capitalBossEncounters.fights['swarm:w3'].phase = 'attack';
  for (let i = 0; i < 25; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(fx.alpha, 0);
  assert.equal(fx.light.intensity, 0, 'a closed jaw throws no light');
  assert.equal(fx.furnace.visible, true, `${RULE}: the closed jaw is a dark hatch, the trough stays`);
  assert.equal(fx.furnace.material.emissiveIntensity, 0, 'the closed hatch does not glow');
  assert.equal(requested.length, 1, 'closing and opening reuse the one light');
});

test('no boss root yet means nothing is drawn, never a card', () => {
  const { owner, scene } = makeOwner({ withRoot: false });
  for (let i = 0; i < 20; i++) assert.equal(updateIronMawFirebox(owner, 1 / 60), false);
  assert.equal(scene.children.length, 0);
  assert.equal(owner._ironMawFirebox.furnace.parent, null, RULE);
  owner._meshes.set(1, bossRoot(owner.state));
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  assert.equal(owner._ironMawFirebox.furnace.visible, true, 'it appears once the hull has loaded');
});

test('a steady open-jaw frame builds nothing new', () => {
  const { owner, root, scene } = makeOwner();
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  const keep = [fx, fx.furnace, fx.furnace.geometry, fx.furnace.material, fx.light];
  const kids = root.children.length;
  let geometries = 0;
  const orig = THREE.BufferGeometry.prototype.setAttribute;
  THREE.BufferGeometry.prototype.setAttribute = function (...a) { geometries++; return orig.apply(this, a); };
  try {
    for (let i = 0; i < 120; i++) updateIronMawFirebox(owner, 1 / 60);
  } finally { THREE.BufferGeometry.prototype.setAttribute = orig; }
  assert.equal(geometries, 0, `${RULE}: no geometry is built per frame`);
  assert.deepEqual([owner._ironMawFirebox, fx.furnace, fx.furnace.geometry, fx.furnace.material, fx.light], keep);
  assert.equal(root.children.length, kids);
  assert.equal(scene.children.length, 0);
});

test('a paused Iron Maw fight keeps its furnace lit and still', () => {
  const { owner } = makeOwner();
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  const glow = fx.furnace.material.emissiveIntensity;
  const lit = fx.light.intensity;
  owner.state.mode = 'paused';
  for (let i = 0; i < 30; i++) updateIronMawFirebox(owner, 0);
  assert.equal(fx.alpha, 1, 'pause does not put the fire out');
  assert.equal(fx.furnace.visible, true);
  assert.equal(fx.furnace.material.emissiveIntensity, glow, 'a held world does not pulse the fire');
  assert.equal(fx.light.intensity, lit, 'a held world does not pulse the light');
});

test('W-2 2026-12-06: where the deck rises behind the bow tip, the furnace sits on the highest deck under it, never buried', () => {
  const { owner, root } = makeOwner();
  const spec = IRON_MAW.swarmMouth;
  const front = spec.centerAhead - spec.radius;
  // A low prow at the tip and a tall superstructure starting just behind it, both inside the furnace's footprint.
  root.clear();
  const prow = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 20), new THREE.MeshStandardMaterial());
  prow.position.set(front - 2, 0, 0);
  // The tower stands 10-18 WU behind the tip: inside the 24 WU footprint, outside a bow-tip-only band.
  const tower = new THREE.Mesh(new THREE.BoxGeometry(8, 30, 20), new THREE.MeshStandardMaterial());
  tower.position.set(front - 14, 0, 0);
  // A mast well aft of the footprint is not under the furnace and must not lift it.
  const mast = new THREE.Mesh(new THREE.BoxGeometry(4, 60, 4), new THREE.MeshStandardMaterial());
  mast.position.set(front - 40, 0, 0);
  root.add(prow, tower, mast);
  root.updateMatrixWorld(true);
  for (let i = 0; i < 13; i++) updateIronMawFirebox(owner, 1 / 60);
  const fx = owner._ironMawFirebox;
  assert.ok(Math.abs(fx.deckY - 15) < 1e-6, `the trough rests on the tower top (15), not the prow (2) nor the aft mast (30): got ${fx.deckY}`);
});

test('W-2 2026-12-06: a held world (no game time) still attaches the furnace as soon as the hull has loaded', () => {
  const { owner, root } = makeOwner();
  const hull = root.children.slice();
  root.clear();
  updateIronMawFirebox(owner, 0);
  assert.equal(owner._ironMawFirebox.furnace.visible, false, 'no hull yet, no furnace');
  root.add(...hull);
  root.updateMatrixWorld(true);
  updateIronMawFirebox(owner, 0);
  assert.equal(owner._ironMawFirebox.furnace.parent, root, 'the furnace attaches on the next call, with zero game time');
  assert.ok(Math.abs(owner._ironMawFirebox.deckY - 20) < 1e-6);
});
