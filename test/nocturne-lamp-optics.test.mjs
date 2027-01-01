import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Scene, SpotLight, Vector3, Vector4 } from 'three';
import { LOOK_HEADLIGHT } from '../src/data/lookMoods.js';
import { attend } from '../src/render/arenaSets/cryoBloom.js';
import { NocturneHeadlightSources } from '../src/render/nocturne/headlightSources.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

test('the breach responds to a pitched beam, not a matching floor bearing', t => {
  const lamp = new SpotLight(LOOK_HEADLIGHT.colorHex, LOOK_HEADLIGHT.intensity);
  t.after(() => lamp.dispose());
  const root = new Vector3(1500, 0, -1140);
  const iris = new Vector3(-130, 5, -110);
  const aim = root.clone().add(iris);
  const signal = new Vector4(0,0,0,0);
  const advance = (frames, reduced = false) => {
    for (let i = 0; i < frames; ++i) attend(signal, lamp, root, iris, 1/60, reduced);
  };
  lamp.position.copy(aim).add(new Vector3(0, 50, 95));
  lamp.target.position.copy(aim);
  lamp.target.position.y = lamp.position.y + 30;
  advance(60);
  assert.equal(signal.lengthSq(), 0, 'an upward sweep across the roof leaves the pupil alone');
  lamp.target.position.copy(aim);
  advance(24);
  assert.ok(signal.x > .95 && signal.w > .08 && signal.z < signal.x);
  lamp.position.y = aim.y - 21;
  advance(45);
  assert.ok(signal.w < -.03, 'the pupil follows the descending lamp');
  advance(1, true);
  assert.deepEqual(signal.toArray(), [.38,0,.38,0]);
  lamp.intensity = 0;
  advance(1, true);
  assert.equal(signal.lengthSq(), 0);
});

test('a pilot without a mountable bow still sweeps the lamp through a dive and climb', t => {
  const lamps = new NocturneHeadlightSources(new NocturneRegistry());
  t.after(() => lamps.dispose());
  const root = new Group(), hull = new Group(), scene = new Scene();
  scene.add(root);
  root.add(hull);
  root.userData.hull = hull;
  root.position.set(23, 41, -38);
  root.rotation.y = .61;
  const pilot = { id: 7, type: 'ship', pos: { x: 23, y: 41, z: -38 }, radius: 12 };
  const state = { playerId: 7, camera: { zoomView: 'racing' }, entities: new Map([[7, pilot]]) };
  const options = { meshes: new Map([[7, root]]), npcLamps: false };
  const frame = () => lamps.update(state, .1, { toLocal: (p, out) => Object.assign(out, p) }, options);
  const { aimDistance, aimHeight, height, noseFactor } = LOOK_HEADLIGHT;
  const row = lamps.rows[0];
  for (const pitch of [-.7, .51, Math.PI / 2]) {
    hull.rotation.z = pitch;
    frame();
    assert.equal(row.lampSize, 0);
    const beam = row.source.target.clone().sub(row.source.position);
    const expectedRise = aimDistance * Math.sin(pitch) + (aimHeight - height) * Math.cos(pitch);
    assert.ok(Math.abs(beam.y - expectedRise) < 1e-6);
    assert.ok(Math.abs(row.source.position.distanceTo(root.position) - Math.hypot(height, 12*noseFactor)) < 1e-6);
  }
  pilot.presentation = { tumble: { mode: 'tumbling' } };
  frame();
  assert.equal(row.source.target.y - row.source.position.y, aimHeight - height);
});

test('a split prow seats the projector on a real shoulder and keeps it through a dive', t => {
  const lamps = new NocturneHeadlightSources(new NocturneRegistry());
  const root = new Group(), hull = new Group(), scene = new Scene();
  root.userData.hull = hull;
  root.add(hull);
  scene.add(root);
  const material = new MeshStandardMaterial(), geometry = new BoxGeometry(20,6,4);
  t.after(() => { lamps.dispose(); geometry.dispose(); material.dispose(); });
  for (const z of [-6,6]) {
    const panel = new Mesh(geometry, material);
    panel.position.z = z;
    hull.add(panel);
  }
  const pilot = { id:1, type:'ship', pos:{x:0,z:0} };
  const traffic = { id:2, type:'ship', pos:{x:40,z:0} };
  const state = { playerId:1, camera:{zoomView:'racing'}, entities:new Map([[1,pilot],[2,traffic]]),
    get entityList() { return assert.fail('scanned suppressed traffic'); } };
  const options = { meshes:new Map([[1,root]]), npcLamps:false };
  const membrane = { toLocal: (p,out) => Object.assign(out,p) };
  lamps.update(state,.25,membrane,options);
  const row = lamps.rows[0], seat = row.lampSeat;
  assert.ok(row.lampSize > 0 && seat.x > 10 && Math.abs(seat.z)>4 && Math.abs(seat.z)<8);
  for (const panel of hull.children) panel.raycast = () => assert.fail('refitted on motion');
  hull.rotation.set(.39,0,-.7,'ZYX');
  root.rotation.y = 1.2;
  root.position.set(21,33,-57);
  lamps.update(state,.25,membrane,options);
  assert.ok(hull.localToWorld(seat.clone()).distanceTo(row.source.position)<1e-6);
  assert.ok(row.source.target.y < row.source.position.y - 68);
  delete state.entityList;
  options.npcLamps = true;
  lamps.update(state,0,membrane,options);
  assert.ok(lamps.rows.some(r => r.entity === traffic && r.source.enabled), 'rebind immediately on leaving the Foundry');
});
