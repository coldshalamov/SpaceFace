import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { strike } from '../src/render/opening/vug/view.js';
import { buildVug, stepVug } from '../src/features/tare/vug.js';

test('the beam can reach the wall, leave a fading stroke, then find Pell from the lip', () => {
  const site = { pilot:{ pos:{},vel:{},mass:1.9 }, state:{ simTime:8, entities:new Map(), nextEntityId:1 } };
  buildVug(site);
  const v = site.vug;
  const camera = new T.PerspectiveCamera(64,16/9,.08,110);
  camera.position.set(6,9.5,14.6);
  camera.lookAt(6,1,31);
  camera.updateMatrixWorld();
  function hold(x,y,seconds) {
    const ray = new T.Vector3(x/800-1,1-y/450,.5).unproject(camera).sub(camera.position).normalize();
    const aimWorld = strike(camera.position,ray,new T.Vector3());
    for (let i=0; i<seconds*60; i++) {
      site.state.simTime += 1/60;
      stepVug(site,1/60,{aimWorld,moveX:0,moveZ:0,pointer:{x,y}});
    }
    return aimWorld;
  }
  assert.ok(hold(800,185,1).y > 0);
  assert.ok(v.lamps.every(l => !l.lit));
  hold(800,185,2);
  const stroke = v.lamps.filter(l => l.lit>.9);
  assert.ok(stroke.length);
  hold(420,420,3);
  assert.ok(stroke.every(l => !l.lit));
  hold(1200,310,17);
  assert.equal(v.phase,'pell');
  assert.ok(v.lamps.every(l => l.lit>.9));
  assert.equal(v.nodded,undefined);
  const hit = hold(659,454,1);
  assert.ok(Math.hypot(hit.x-10,hit.z-32.7)<.1);
  assert.ok(v.nodded);
});
