import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createChaseCamera } from '../src/render/camera.js';
import { createRacingCourseView } from '../src/render/racingCourseView.js';
import { NpcCableFx } from '../src/render/combat/npcCableFx.js';
import { racingOfferFor, raceGateGlobals } from '../src/data/raceLevels.js';
import { circuitPacePoint, gateApproach } from '../src/systems/racingGeometry.js';
import { createRacingDraftView } from '../src/render/racingDraftView.js';
import { racingPaceSpeed } from '../src/systems/racingSteer.js';

function chaseHarness(view = 'racing') {
  const player = { id:1,type:'ship',alive:true,pos:{x:0,z:0},prevPos:{x:0,z:0},vel:{x:0,z:0},
    rot:0,bank:0,radius:6,mass:24,flags:{boosting:false},maxSpeed:320 };
  const state = { mode:'flight',settings:{video:{fov:50,motionReduce:false},gameplay:{steeringView:view}},
    camera:{zoom:144,tilt:60,lerp:18,lookAhead:0},input:{actions:{}},entities:new Map([[1,player]]),
    playerId:1,player:{tether:null},render:{interpolationAlpha:1},combat:{},missions:{active:[]} };
  const cam = createChaseCamera(state,{innerWidth:1280,innerHeight:720});
  return {state,player,cam};
}

test('live chase owner settles behind the presented hull without writing FOV or player state',()=>{
  const {state,player,cam}=chaseHarness();
  const before=JSON.stringify(player),anchor={x:7,z:9};
  for(let i=0;i<300;i++)cam.follow({ gameDt: 1/60, wallDt: 1/60, steerDt: 1/60 },1,anchor);
  assert.ok(Math.abs(cam.obj.position.x-(anchor.x-45))<.1,`stern x ${cam.obj.position.x}`);
  assert.ok(Math.abs(cam.obj.position.z-anchor.z)<.1);
  assert.ok(Math.abs(cam.obj.position.y-18)<.1);
  assert.equal(cam.obj.fov,50);assert.equal(JSON.stringify(player),before);
  state.settings.gameplay.steeringView='overhead';
  for(let i=0;i<300;i++)cam.follow({ gameDt: 1/60, wallDt: 1/60, steerDt: 1/60 },1,anchor);
  assert.ok(cam.obj.position.y>100,'returns to overhead framing');
});

test('live stern rig consults solid roofs instead of bypassing camera clearance',()=>{
  const {cam}=chaseHarness();
  let calls=0;const roof=()=>{calls++;return 180;};
  const clearance=()=>180;clearance.roofAt=roof;
  for(let i=0;i<300;i++){
    cam.follow({ gameDt: 1/60, wallDt: 1/60, steerDt: 1/60 },1,undefined,clearance);
    assert.ok(cam.obj.position.y>=180-1e-3,`inside roof at frame ${i}: ${cam.obj.position.y}`);
  }
  assert.ok(calls>0);
});

test('phase-scoped mission view restores the preference in the real camera owner',()=>{
  const {state,cam}=chaseHarness('overhead');
  const mission={status:'active',phase:'run',params:{steerLock:'racing',steerLockPhases:['run']}};
  state.missions.active=[mission];
  for(let i=0;i<300;i++)cam.follow({ gameDt: 1/60, wallDt: 1/60, steerDt: 1/60 },1);
  assert.ok(cam.obj.position.y<30);
  mission.phase='handoff';
  for(let i=0;i<300;i++)cam.follow({ gameDt: 1/60, wallDt: 1/60, steerDt: 1/60 },1);
  assert.ok(cam.obj.position.y>100);
  assert.equal(state.settings.gameplay.steeringView,'overhead');
});

test('ordinary Swarm defers racing resources until an authored race becomes active',()=>{
  const state={mode:'flight',simTime:2,ui:{},world:{currentSectorId:'sector_swarm',frameOrigin:{x:0,z:0}},missions:{active:[]}};
  const scene=new THREE.Scene(),view=createRacingCourseView(scene,state);
  view.frame();
  assert.equal(view.root,null,'no authored race means no course root or race-only materials');
  assert.equal(scene.children.length,0,'ordinary Swarm does not join the hidden racing cohort to its scene');

  const offer=racingOfferFor('contract_junction_draft');offer.status='active';offer.params.phase='chase';offer.params.raceStartSimS=0;
  state.world.currentSectorId=offer.params.courseSectorId;
  state.missions.active.push(offer);
  view.frame();
  assert.equal(view.root.visible,true,'the active race builds before its frame is drawn');
  assert.equal(view.root.getObjectByName('Next checkpoint')?.isMesh,true);
  assert.equal(view.root.getObjectByName('Draft pace beacon')?.isMesh,true);
  assert.equal(view.root.getObjectByName('Massline anchors and crossing refuges')?.isInstancedMesh,true);
  assert.equal(view.root.children.filter((o)=>o.name==='Rival Massline core').length,3);
  assert.equal(view.root.children.filter((o)=>o.name==='Rival Massline strand').length,3);
  view.dispose();
  assert.equal(scene.children.length,0,'disposal removes the admitted race cohort');
});

test('a live race strand alone draws the rival tow, then returns it to the fleet', t => {
  const race = racingOfferFor('contract_junction_draft');
  race.status = 'active';
  race.params.phase = 'chase';
  const { x, z } = raceGateGlobals(race.params)[0];
  const scene = new THREE.Scene();
  const owner = { id: 2, alive: true, pos: { x, y: 9, z }, rot: 0, pitch: .3,
    data: { raceOpponent: { missionId: race.id } } };
  const target = { id: 3, alive: true, pos: { x: x + 50, y: -4, z } };
  const link = { id: 17, ownerId: 2, targetId: 3, state: 'active', defId: 'tether_standard',
    sourceAnchorLocal: { x: 5, y: 0, z: 0 } };
  const state = { mode: 'flight', simTime: 2, ui: {}, playerId: 1, render: { scene, interpolationAlpha: 1 },
    world: { currentSectorId: race.params.courseSectorId, frameOrigin: { x, z } }, missions: { active: [race] },
    entities: new Map([[2, owner], [3, target]]), combat: { attachments: { byId: { 17: link } } } };
  const course = createRacingCourseView(scene, state);
  const fleet = new NpcCableFx(scene, (a, b, out) => { out.x = a - x; out.z = b - z; },
    () => ({ animateMotion: false, radianceScale: 1, opacityScale: 1 }));
  t.after(() => { course.dispose(); fleet.dispose(); });
  course.frame();
  fleet.update(state);
  assert.equal(fleet.count, 0);
  for (const name of ['Rival Massline core', 'Rival Massline strand']) {
    const mesh = course.root.getObjectByName(name);
    assert.ok(mesh.visible);
    const a = mesh.localToWorld(new THREE.Vector3(0, -.5, 0));
    const b = mesh.localToWorld(new THREE.Vector3(0, .5, 0));
    assert.ok(a.distanceTo(new THREE.Vector3(5 * Math.cos(.3), 9 + 5 * Math.sin(.3), 0)) < 1e-5);
    assert.ok(b.distanceTo(new THREE.Vector3(50, -1.5, 0)) < 1e-5);
  }
  course.dispose();
  fleet.update(state);
  assert.equal(fleet.count, 1);
  assert.equal(fleet.lines[0], link);
});

test('course view uses vertical apertures and the same pace sampler, survives rebases, disposes idempotently',()=>{
  const offer=racingOfferFor('contract_junction_draft');offer.status='active';offer.params.phase='chase';offer.params.raceStartSimS=0;
  const state={mode:'flight',simTime:2,ui:{},world:{currentSectorId:offer.params.courseSectorId,frameOrigin:{x:0,z:0}},missions:{active:[offer]}};
  const scene=new THREE.Scene(),view=createRacingCourseView(scene,state);view.frame();
  assert.equal(view.root.visible,true);
  const rings=view.root.getObjectByName('Checkpoint apertures'),pace=view.root.getObjectByName('Draft pace beacon');
  assert.equal(rings.count,offer.params.gates.length-1,'one start/finish aperture');
  const matrix=new THREE.Matrix4();rings.getMatrixAt(0,matrix);
  const normal=new THREE.Vector3(0,0,1).transformDirection(matrix),a=gateApproach(offer.params.gates,0);
  assert.ok(Math.abs(normal.x-a.nx)<1e-6&&Math.abs(normal.z-a.nz)<1e-6&&Math.abs(normal.y)<1e-6);
  const globals=raceGateGlobals(offer.params),point=circuitPacePoint(globals,2*racingPaceSpeed(offer.params)+70);
  assert.ok(Math.abs(pace.position.x+view.root.position.x-point.x)<1e-6);
  assert.ok(Math.abs(pace.position.z+view.root.position.z-point.z)<1e-6);
  const initial=view.root.position.clone();state.world.frameOrigin={x:5000,z:-3000};view.frame();
  assert.equal(view.root.position.x,initial.x-5000);assert.equal(view.root.position.z,initial.z+3000);
  offer.params.phase='handoff';view.frame();assert.equal(view.root.visible,false);
  let geometries=0;view.root.traverse(o=>{if(o.geometry)o.geometry.addEventListener('dispose',()=>geometries++);});
  view.dispose();const count=geometries;view.dispose();assert.equal(geometries,count);assert.ok(count>=3);
  assert.equal(scene.children.length,0);
});

test('stationary course markers avoid repeated GPU uploads but moved or removed anchors update immediately',()=>{
  const race=racingOfferFor('contract_textile_qual');race.status='active';
  const gate=raceGateGlobals(race.params)[1];
  const cue={kind:'anchor',phase:'ready',pos:{...gate}};race.params.raceSetPieces=[cue];
  const state={mode:'flight',simTime:1,ui:{},world:{currentSectorId:race.params.courseSectorId},missions:{active:[race]}};
  const scene=new THREE.Scene(),view=createRacingCourseView(scene,state);view.frame();
  const markers=view.root.getObjectByName('Massline anchors and crossing refuges');
  const initial=markers.instanceMatrix.version,color=markers.instanceColor.version;
  for(let i=0;i<144;i++){state.simTime+=1/144;view.frame();}
  assert.equal(markers.instanceMatrix.version,initial);assert.equal(markers.instanceColor.version,color);
  cue.pos.x+=23;view.frame();assert.equal(markers.instanceMatrix.version,initial+1);
  const matrix=new THREE.Matrix4();markers.getMatrixAt(0,matrix);
  assert.ok(Math.abs(matrix.elements[12]+view.root.position.x-cue.pos.x)<0.01);
  cue.phase='clear';view.frame();assert.equal(markers.count,0);
  console.log('Stationary marker uploads across144frames:0; moved anchor uploads:1');
  view.dispose();
});

test('draft envelope uses fixed buffers at simulation cadence and survives rebasing and cleanup',()=>{
  const scene=new THREE.Scene(),race={params:{courseSectorId:'test',raceDraft:{leaderId:2},raceDraftWakes:[
    {leaderId:2,x:1000,z:2000,nx:1,nz:0,near:52,far:352,widthNear:34,widthFar:54} ]}};
  const state={mode:'flight',simTime:1,world:{currentSectorId:'test',frameOrigin:{x:0,z:0}}};
  const view=createRacingDraftView(scene,state);view.frame(race);
  const position=view.root.geometry.getAttribute('position'),array=position.array;
  const version=position.version;assert.equal(view.root.geometry.drawRange.count,8);
  for(let i=0;i<144;i++)view.frame(race);
  assert.equal(position.version,version);assert.equal(position.array,array);
  state.world.frameOrigin={x:1000,z:2000};view.frame(race);
  assert.equal(view.root.position.x,-1000);assert.equal(position.version,version);
  state.simTime+=1/60;race.params.raceDraftWakes[0].x+=5;view.frame(race);
  assert.equal(position.version,version+1);assert.equal(position.array,array);
  state.mode='menu';view.frame(race);assert.equal(view.root.visible,false);
  let disposed=0;view.root.geometry.addEventListener('dispose',()=>disposed++);
  view.dispose();view.dispose();assert.equal(disposed,1);assert.equal(scene.children.length,0);
});
