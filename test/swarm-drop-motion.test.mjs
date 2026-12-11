import test from 'node:test';
import assert from 'node:assert/strict';
import {createVisualFactory, setFactoryPresentationNow} from '../src/render/visualFactory.js';
import {SWARM_DROP_WOBBLE_RAD} from '../src/render/pickupMotionPresentation.js';
import {createPickupMotionTracker} from './helpers/pickupMotionHarness.mjs';

test('Swarm drop draw callback respects reduced motion, pause and per-drop state', () => {
  const makeEntity = (id) => ({id,type:'pickup',radius:3,pos:{x:600,z:600},data:{kind:'swarm_drop',dropId:'magnet'}});
  const entity=makeEntity(41), other=makeEntity(42), factory=createVisualFactory();
  const root=factory.build(entity), sibling=factory.build(other), tracker=createPickupMotionTracker();
  const body=root.getObjectByName('SwarmDropCartridge');
  const siblingBody=sibling.getObjectByName('SwarmDropCartridge');
  assert.ok(body,'cartridge exists');
  assert.notEqual(root.userData.lensMaterial,sibling.userData.lensMaterial,'each lens pulses independently');
  assert.equal(body.material[0],siblingBody.material[0],'dark shell material stays shared');
  const draw=(time, reducedMotion) => {
    tracker.updatePickupMotion(entity,root,time,0.05,null,{reducedMotion});
    setFactoryPresentationNow(time);
    body.onBeforeRender();
    return body.rotation.y;
  };
  try {
    draw(1,false);
    const paused=draw(1,false);
    assert.equal(draw(1,false),paused,'unchanged simulation clock freezes draw callback');
    const quiet=draw(2,true);
    assert.equal(draw(3,true),quiet,'reduced motion keeps the cartridge still');
    tracker.updatePickupMotion(other,sibling,3,0.05,null,{reducedMotion:false});
    setFactoryPresentationNow(3); siblingBody.onBeforeRender();
    const siblingAngle=siblingBody.rotation.y;
    setFactoryPresentationNow(4); siblingBody.onBeforeRender();
    assert.notEqual(siblingBody.rotation.y,siblingAngle,'one reduced drop does not freeze another');
    assert.notEqual(draw(4,false),quiet,'normal motion resumes');
  } finally { setFactoryPresentationNow(null); }
});

test('a Swarm drop wobbles lens-up instead of tumbling its lit core away from the camera', () => {
  const factory=createVisualFactory(), tracker=createPickupMotionTracker();
  for (const reducedMotion of [false,true]) {
    for (let id=100; id<130; id++) {
      const entity={id,type:'pickup',radius:3,pos:{x:600,z:600},data:{kind:'swarm_drop',dropId:'magnet'}};
      const root=factory.build(entity);
      const body=root.getObjectByName('SwarmDropCartridge');
      for (let frame=0; frame<240; frame++) {
        tracker.updatePickupMotion(entity,root,frame/60,1/60,null,{reducedMotion});
        assert.ok(Math.abs(body.rotation.x)<=SWARM_DROP_WOBBLE_RAD+1e-9&&Math.abs(body.rotation.z)<=SWARM_DROP_WOBBLE_RAD+1e-9,
          `drop ${id} tipped its lens away (x ${body.rotation.x.toFixed(2)}, z ${body.rotation.z.toFixed(2)}, reduced ${reducedMotion})`);
      }
    }
  }
});
