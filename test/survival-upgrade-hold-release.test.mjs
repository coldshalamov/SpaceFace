// The first-flight upgrade hold parks leftover hull compiles while the opening picture is made. It once
// outlived that picture by 20 s, and a wasp reinforcement flew as its stand-in for about 16 s of it
// (seed 4242, 2026-09-22). Since 4c4cfbce11 the shaders are finished behind the loading card, so the hold
// ends for every route with the first accepted draw, not with the paint after it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import {
  describeAuthoredUpgradeQueue,
  prepareFirstQueuedAuthoredBoundaryForOpening,
  cancelAuthoredUpgradeQueue,
  resumeAuthoredUpgradeQueueAfterOpening,
  resumeAuthoredUpgradeQueueForLoadingHulls,
  enqueueBoundaryUpgrade,
  holdAuthoredUpgradeQueueForFirstFlight,
} from '../src/render/partsLibrary.js';
import {
  applyFirstPlayablePaintRelease, armSectorArrivalPublishRelease, releaseOpeningGraphPublication,
} from '../src/render/renderer.js';
import { getLoadSession } from '../src/core/loadSession.js';

// The renderer's own wiring, so a change to what it resumes is seen here.
const RENDERER = fs.readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const RESUME_FROM = RENDERER.indexOf('    state.render.resumeDeferredPipelineAdmissions = (options = {}) => {');
const RESUME = RENDERER.slice(RESUME_FROM, RENDERER.indexOf('\n    };\n', RESUME_FROM) + 7);

function owner(scene, run) {
  const o = {
    scene,
    state: {
      mode: 'flight', simTime: 0.1, run, contextRestoreSeq: 0,
      world: { currentSectorId: 'here', enterSerial: 1 },
      render: { admissionRunGeneration: 1 },
    },
    _deferNoncriticalMeshStreaming: true,
    _openingFirstPicturePrepared: true,
  };
  assert.ok(RESUME_FROM > 0, 'the renderer still owns the resume');
  new Function('state', 'scene', 'resumeAuthoredUpgradeQueueForLoadingHulls', 'resumeAuthoredUpgradeQueueAfterOpening',
    'releaseOpeningGraphPublication', 'flightPrograms', RESUME).call(o, o.state, scene,
    resumeAuthoredUpgradeQueueForLoadingHulls, resumeAuthoredUpgradeQueueAfterOpening, releaseOpeningGraphPublication, () => null);
  return o;
}

/** The first draw the loading requirement accepts, as the renderer's submit reports it. */
function firstDraw(o) {
  armSectorArrivalPublishRelease(o);
  const requirement = getLoadSession(o).currentRequirement();
  return () => requirement.noteSubmittedFrame({ ...requirement.snapshot().key, frame: 1 });
}

for (const [route, run] of [['a Swarm run', { kind: 'survival', phase: 'wave' }], ['Adventure', null]]) {
 for (const cooked of [false, true]) {
  test(`${route}: the first drawn picture ends a ${cooked?'cooked':'software cook-skipped'} opening's upgrade hold`, async()=>{
   const oldWindow=globalThis.window,oldRaf=globalThis.requestAnimationFrame;
   const frames=[];globalThis.requestAnimationFrame=fn=>frames.push(fn);
   const settle=async()=>{for(let turn=0;turn<6;turn++){for(const fn of frames.splice(0))fn();for(let i=0;i<40;i++)await Promise.resolve();}};
   const scene=new THREE.Scene(),o=owner(scene,run);
   const player={id:1,alive:true,pos:{x:0,z:0}};
   const reinforcement={id:2,type:'ship',alive:true,pos:{x:10,z:0},activity:{presentationTier:'R0_GLASS'}};
   Object.assign(o.state,{playerId:1,entities:new Map([[1,player],[2,reinforcement]]),camera:{zoom:144}});
   globalThis.window={SF:{state:o.state}};
   try {
    // The real opening cohort leaves a blanket hold, even when no queued body remains.
    const cohort=await prepareFirstQueuedAuthoredBoundaryForOpening(scene);assert.equal(cohort.prepared,false);
    assert.equal(describeAuthoredUpgradeQueue(scene).openingHeld,true);
    if(cooked)holdAuthoredUpgradeQueueForFirstFlight(scene);
    let runs=0;
    const boundary=new THREE.Group();boundary.visible=false;scene.add(boundary);
    const done=enqueueBoundaryUpgrade(scene,{boundary,entity:reinforcement,run:()=>{runs++;return true;},options:{deferBoundaryPublication:true}});
    const draw=firstDraw(o);
    await settle();
    assert.equal(runs,0,'the opening picture is made without it');
    assert.equal(describeAuthoredUpgradeQueue(scene).held,true);
    assert.equal(draw(),true);
    const q=describeAuthoredUpgradeQueue(scene);
    assert.equal(q.openingHeld,false);assert.equal(q.firstFlightHeld,false,'a mid-round ship does not wait out a window');
    await settle();
    assert.equal(runs,1);await done;
    applyFirstPlayablePaintRelease(o);
    assert.equal(describeAuthoredUpgradeQueue(scene).held,false,'the paint after it does not bring the hold back');
   }finally{cancelAuthoredUpgradeQueue(scene);if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldRaf===undefined)delete globalThis.requestAnimationFrame;else globalThis.requestAnimationFrame=oldRaf;}
  });
 }
}

test('nonflight first paint never arms a first-flight queue hold',async()=>{
 const scene=new THREE.Scene(),o=owner(scene,null);o.state.mode='menu';
 await prepareFirstQueuedAuthoredBoundaryForOpening(scene);
 applyFirstPlayablePaintRelease(o);
 assert.equal(describeAuthoredUpgradeQueue(scene).firstFlightHeld,false);
 cancelAuthoredUpgradeQueue(scene);
});

test('later paints and reset do not re-arm a released queue',async()=>{
 const scene=new THREE.Scene(),o=owner(scene,null);
 await prepareFirstQueuedAuthoredBoundaryForOpening(scene);applyFirstPlayablePaintRelease(o);
 resumeAuthoredUpgradeQueueAfterOpening(scene);applyFirstPlayablePaintRelease(o);
 assert.equal(describeAuthoredUpgradeQueue(scene).held,false);
 cancelAuthoredUpgradeQueue(scene,'continue-reset');applyFirstPlayablePaintRelease(o);
 assert.equal(describeAuthoredUpgradeQueue(scene).present,false);
});
