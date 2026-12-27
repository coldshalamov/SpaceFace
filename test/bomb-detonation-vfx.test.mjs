import { bombScenario } from './helpers/bombScenario.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BOMB_DEFS } from '../src/data/bombs.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { mines } from '../src/systems/mines.js';
import { ActionVfx } from '../src/render/actionVfx.js';
import { BombDetonationVfx, createBombDetonationPrecompileMesh } from '../src/render/vfx/bombDetonationVfx.js';
import { createActionPrimitivePrecompileMesh } from '../src/render/vfx/actionPrimitives.js';

function fixture(){
  const ship={id:1,alive:true,type:'ship',pos:{x:-24,z:0},vel:{x:0,z:0},rot:0,radius:7};
  const target={id:2,alive:true,type:'asteroid',pos:{x:32,z:8},prevPos:{x:32,z:8},rot:.4,radius:8};
  const other={id:3,alive:true,type:'ship',pos:{x:-13,z:28},prevPos:{x:-13,z:28},rot:-.5,radius:6};
  return {simTime:1,playerId:1,entities:new Map([[1,ship],[2,target],[3,other]]),
    settings:{video:{}},render:{interpolationAlpha:1}};
}
function receipt(payloadId,id=19){return {schemaVersion:2,bombId:id,payloadId,ownerId:1,
  pos:{x:0,z:0},vel:{x:9,z:2},radius:BOMB_DEFS[payloadId].radius,trigger:'proximity',
  hits:[2,3],shoves:[{id:2,dx:.94,dz:.34,mag:500},{id:3,dx:-.25,dz:.97,mag:180}]};}
function pieces(owner){
  const list=[];for(let i=0;i<owner.batch.count;i++){
    const values=[];for(const attribute of owner.batch.attributes)
      for(let j=0;j<4;j++)values.push(attribute.array[i*4+j]);
    list.push(values);
  }return list;
}
function disposeWarm(mesh){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose();}

function assertBridge(row, from, to) {
  // iMotion.zw is the pitch delta applied before yaw in actionPoint.
  const run = row[6] * (1 + row[18]);
  const endpoint = [row[0] + Math.cos(row[3]) * run, row[1] + row[19] * row[6], row[2] + Math.sin(row[3]) * run];
  assert.ok(Math.hypot(row[0] - from.x, row[1] - from.y - 1.25, row[2] - from.z) < 1e-4);
  assert.ok(Math.hypot(endpoint[0] - to.x, endpoint[1] - to.y - 1.25, endpoint[2] - to.z) < 1e-4);
}

test('a worker-delivered EMP leaves the dead capsule and follows the raised receiver', () => {
  const t = bombScenario(), owner = new BombDetonationVfx(new THREE.Scene());
  try {
    const bomb = t.drop('bomb_emp');
    t.player.pos.x = 900;
    bomb.pos.y = 12;
    const victim = t.spawn({ pos: { x: bomb.pos.x + 18, z: bomb.pos.z }, radius: 4 });
    victim.pos.y = 44;
    t.tick(44);
    const p = projectBridgeEvent('bombs:detonated', t.events('detonated')[0]).flat;
    assert.deepEqual(p.hits, [victim.id]);
    assert.equal(p.pos.y, 12);
    t.state.settings.accessibility.motionPreference = 'reduce';
    owner.emit('bombs:detonated', p, t.state);
    t.tick(10);
    for (const y of [44, 0, -9]) {
      victim.pos.y = y;
      owner.update(t.state);
      const forks = pieces(owner).filter(row => row[4] === 5);
      assert.equal(forks.length, 2);
      for (const row of forks) assertBridge(row, p.pos, { x: victim.pos.x - 4, y, z: victim.pos.z });
    }
    assert.equal(owner.batch.material.uniforms.uMotion.value, 0);
    assert.equal(owner.particles.live, 0);
    // The shared composer must clear EMP pitch before its next local weld.
    const composer = owner.composer;
    composer.piece(5, 1, 2, 0, 0, 8, 1, .5, 0, 0, 0, 0, 1);
    assert.equal(composer.d[18], 0);
    assert.equal(composer.d[19], 0);
  } finally { owner.dispose(); t.close(); }
});

test('a vertical anchor link reaches both clamps on the presented receiver', () => {
  const state = fixture(), owner = new BombDetonationVfx(new THREE.Scene());
  try {
    const p = { ...receipt('bomb_anchor'), hits: [3], pos: { x: 0, y: -6, z: 0 } };
    const end = { x: 0, y: 21, z: 0 };
    state.render.frameRecord = { frame: 1, presented: (_, out) => Object.assign(out, end) };
    owner.emit('bombs:detonated', p, state);
    state.simTime += .3;
    owner.update(state);
    const rows = pieces(owner);
    assertBridge(rows.find(row => row[4] === 2), p.pos, end);
    assert.equal(rows.filter(row => row[4] === 6 && row[1] === end.y + 1.25).length, 2);
  } finally { owner.dispose(); }
});

test('thermite and goo leave sparks at the source and hot or wet deposits on the moving surface', () => {
  for (const payload of ['bomb_thermite', 'bomb_goo']) {
    const state = fixture(), owner = new BombDetonationVfx(new THREE.Scene());
    try {
      const p = { ...receipt(payload), hits: [3], pos: { x: 0, y: 29, z: 0 } };
      owner.emit('bombs:detonated', p, state);
      state.simTime += .24;
      for (const y of [-17, 0]) {
        state.entities.get(3).pos.y = y;
        owner.update(state);
        assert.ok(pieces(owner).some(row => row[4] === 3 && row[1] === y + 1.25));
        assert.ok(owner.particles.live > 0);
        assert.equal(owner.particles.system.particles[0].position.y, 29.8);
      }
    } finally { owner.dispose(); }
  }
});

test('enemy mine snap and detonation stay at the mine after removal, even above the victim', () => {
  const t = bombScenario(), owner = new ActionVfx(new THREE.Scene());
  try {
    const system = Object.assign(Object.create(mines), { bus: t.bus, helpers: t.helpers });
    const mine = t.spawn({ type: 'mine', data: { ownerId: 73 }, pos: { x: 37, z: -8 }, radius: 5 });
    mine.pos.y = 21;
    for (const event of ['mines:triggered', 'mines:detonated']) {
      t.bus.on(event, p => owner.emit(event, projectBridgeEvent(event, p).flat, t.state));
    }
    system._triggerMine(t.state, mine, mine.data, t.player);
    t.player.pos.y = -5;
    t.tick(6);
    owner.update(t.state);
    assert.deepEqual(owner.slots.filter(s => s.alive).map(s => [s.event, s.y]),
      [['mines:triggered', 21], ['mines:detonated', 21]]);
    assert.ok(pieces(owner).some(row => Math.abs(row[1] - 22.1) < 1e-4));
  } finally { owner.dispose(); t.close(); }
});

test('eight native payloads have different constructions and finish their own finite lifecycle',()=>{
  const signatures=new Set();
  for(const payloadId of Object.keys(BOMB_DEFS)){
    const state=fixture(),scene=new THREE.Scene(),owner=new BombDetonationVfx(scene);
    assert.equal(owner.emit('bombs:detonated',receipt(payloadId),state),true,payloadId);
    state.simTime=1.23;owner.update(state);
    const built=pieces(owner);assert.ok(built.length>0,payloadId);
    assert.ok(built.every(row=>row.every(Number.isFinite)),payloadId);
    // Geometry/path choice is distinct before palette: kind, reach, width and local phase.
    signatures.add(JSON.stringify(built.map(row=>row.slice(3,12))));
    state.simTime=5;owner.update(state);assert.equal(owner.live,0);assert.equal(owner.mesh.visible,false);
    assert.equal(owner.particles.live,0);owner.dispose();assert.equal(scene.children.length,0);
  }
  assert.equal(signatures.size,Object.keys(BOMB_DEFS).length);
});

test('retired bomb matter stays idle and wakes for another receipt',()=>{
  const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene());
  try {
    owner.emit('bombs:detonated',receipt('bomb_frag'),state);
    state.simTime=1.2;owner.update(state);
    state.simTime=10;owner.update(state);
    assert.equal(owner.live,0);assert.equal(owner.particles.live,0);assert.equal(owner.mesh.visible,false);
    let begins=0,publishes=0;
    const begin=owner.batch.begin,publish=owner.particles.publish;
    owner.batch.begin=function(...args){begins++;return begin.apply(this,args);};
    owner.particles.publish=function(...args){publishes++;return publish.apply(this,args);};
    for(let i=0;i<100;i++){state.simTime+=.016;owner.update(state);}
    assert.equal(begins,0);assert.equal(publishes,0);
    owner.emit('bombs:detonated',receipt('bomb_frag',20),state);
    state.simTime+=.2;owner.update(state);
    assert.ok(owner.live>0);assert.ok(owner.mesh.visible);assert.ok(begins>0);assert.ok(publishes>0);
    assert.ok(owner.particles.live>0);
    owner.slots.find(s=>s.alive).life=.21;
    state.simTime+=.02;owner.update(state);
    assert.equal(owner.live,0);assert.ok(owner.particles.live>0,'transport can outlive the source');
    const beforeTail=publishes;state.simTime+=.01;owner.update(state);
    assert.ok(publishes>beforeTail,'a particle-only tail still updates');
    state.settings.video.motionReduce=true;state.simTime+=.01;owner.update(state);
    assert.equal(owner.particles.live,0,'reduced motion clears the remaining tail');
    state.simTime=0;owner.update(state);assert.equal(owner.time,0,'idle rewind still updates the clock');
  } finally {owner.dispose();}
});

test('bomb links track the presented frame and packet-only lives, retiring a reused contact', t=>{
  const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene());
  t.after(()=>owner.dispose());
  const actor={...state.entities.get(3),occupantGeneration:8,pos:{x:0,z:40},rot:0};
  state.entities.delete(3);
  state.render.combatActors={active:true,entities:new Map([[3,actor]]),
    owns(id,generation){return this.entities.get(id)?.occupantGeneration===generation;}};
  state.render.frameRecord={frame:1,presented(id,out){
    return id===2?Object.assign(out,{x:50,z:0,rot:0}):null;
  }};
  owner.emit('bombs:detonated',receipt('bomb_anchor'),state);
  state.simTime=1.25;owner.update(state);
  const slot=owner.slots[0];
  assert.equal(slot.targetCount,2);
  assert.equal(slot.targets[0].x,42);
  assert.equal(slot.targets[1].z,34);
  actor.occupantGeneration++;actor.pos.z=90;
  owner.update(state);
  assert.equal(slot.targetCount,1,'no residual link to the old or new life');
  assert.equal(pieces(owner).filter(row=>row[4]===2).length,1);
});

test('anchor links end on actual hit surfaces, follow local offsets, and invent no receivers',()=>{
  const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene());
  const p=receipt('bomb_anchor');owner.emit('bombs:detonated',p,state);
  state.simTime=1.26;owner.update(state);
  const s=owner.slots[0],links=pieces(owner).filter(row=>row[4]===2);
  assert.equal(links.length,2);assert.deepEqual(s.targets.slice(0,s.targetCount).map(t=>t.id),[2,3]);
  for(let i=0;i<links.length;i++){
    const row=links[i],end={x:row[0]+Math.cos(row[3])*row[6],z:row[2]+Math.sin(row[3])*row[6]};
    assert.ok(Math.hypot(end.x-s.targets[i].x,end.z-s.targets[i].z)<1e-4);
  }
  const t=s.targets[0],body=state.entities.get(2);body.pos={x:37,z:13};body.rot+=.7;
  owner.update(state);
  assert.ok(Math.abs(t.x-(37+Math.cos(body.rot)*t.ox-Math.sin(body.rot)*t.oz))<1e-8);
  const lastX=t.x,lastZ=t.z;
  state.entities.set(2,{...body,pos:{x:999,z:999}});owner.update(state);
  assert.equal(t.x,lastX);assert.equal(t.z,lastZ,'recycled ID cannot steal a contact');
  owner.clear();owner.emit('bombs:detonated',{...p,bombId:20,hits:[]},state);
  state.simTime+=.18;owner.update(state);
  assert.equal(pieces(owner).filter(row=>row[4]===2).length,0);
  assert.equal(owner.stats.contacts,0);assert.ok(owner.batch.count>0,'unloaded source still cools');
  owner.clear();state.entities.get(3).pos={x:0,z:0};
  owner.emit('bombs:detonated',{...p,bombId:21,hits:[3]},state);state.simTime+=.26;owner.update(state);
  assert.equal(pieces(owner).filter(row=>row[4]===2).length,0,'coincident source has no degenerate strand');
  assert.equal(pieces(owner).filter(row=>row[4]===6).length,3,'coincident victim still receives two visible clamps plus source');
  owner.dispose();
});

test('receipt snapshots and contact budget do not mutate producers or expand with unordered duplicates',()=>{
  const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene(),{capacity:2});
  for(let id=4;id<16;id++)state.entities.set(id,{id,alive:true,pos:{x:id*3,z:8},rot:0,radius:2});
  const p=receipt('bomb_anchor');p.hits=[2,2,3,4,5,6,7,8,9,10];
  const before=JSON.stringify([...state.entities.values()]);owner.emit('bombs:detonated',p,state);
  assert.equal(owner.slots[0].targetCount,6);assert.equal(p.hits.length,10);
  p.pos.x=500;p.hits.length=0;p.shoves[0].dx=-50;
  state.simTime+=.2;owner.update(state);assert.equal(owner.slots[0].x,0);
  assert.equal(owner.slots[0].targetCount,6);assert.equal(JSON.stringify([...state.entities.values()]),before);
  owner.emit('bombs:detonated',receipt('bomb_emp',20),state);
  owner.emit('bombs:detonated',receipt('bomb_frag',21),state);
  owner.update(state);assert.equal(owner.live,2);assert.equal(owner.stats.dropped,1);
  assert.ok(owner.batch.count<=owner.batch.capacity);owner.dispose();
});

test('singularity opening, collapse and field end do not create a duplicate persistent field',()=>{
  const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene());
  const p=receipt('bomb_singularity');owner.emit('bombs:detonated',p,state);
  owner.emit('bombs:detonated',p,state);assert.equal(owner.live,1,'same receipt coalesces');
  state.simTime+=.22;owner.update(state);assert.equal(pieces(owner).filter(row=>row[4]===4).length,0);
  state.simTime+=1;owner.update(state);assert.equal(owner.live,0,'opening is only a short handoff');
  owner.emit('bombs:detonated',{...p,trigger:'collapse'},state);
  owner.emit('bombs:fieldEnded',{...p,trigger:'collapse'},state);assert.equal(owner.live,1);
  state.simTime+=.33;owner.update(state);assert.ok(pieces(owner).some(row=>row[4]===4),'collapse uses received shove directions');
  owner.dispose();
});

test('interruptions and goo expiry cool locally without detonating or spawning powered parcels',()=>{
  for(const event of ['bombs:fieldEnded','bombs:destroyed']){
    const state=fixture(),owner=new BombDetonationVfx(new THREE.Scene());
    owner.emit(event,receipt('bomb_goo'),state);state.simTime+=.2;owner.update(state);
    assert.equal(owner.batch.count,2);assert.equal(owner.particles.live,0);
    assert.ok(pieces(owner).every(row=>row[4]===3));
    state.simTime+=1;owner.update(state);assert.equal(owner.mesh.visible,false);owner.dispose();
  }
});

test('pause, accessibility, rebasing and rewind preserve time and anchor ownership',()=>{
  const state=fixture();let origin=0;
  const owner=new BombDetonationVfx(new THREE.Scene(),{toLocal:(x,z,out)=>{out.x=x-origin;out.z=z;}});
  owner.emit('bombs:detonated',receipt('bomb_emp'),state);state.simTime+=.19;owner.update(state);
  const initial=pieces(owner),particleAge=owner.particles.system.particles[0]?.age;
  owner.update(state);assert.deepEqual(pieces(owner),initial);
  assert.equal(owner.particles.system.particles[0]?.age,particleAge);
  origin=100;owner.reproject(-100,0);owner.update(state);
  assert.ok(Math.abs(pieces(owner)[0][0]-(initial[0][0]-100))<1e-6);
  assert.equal(owner.slots[0].x,0,'source snapshot stays global');
  state.settings.video={motionReduce:true,flashReduce:true};owner.update(state);
  assert.equal(owner.particles.live,0);assert.ok(owner.batch.count>0);
  assert.equal(owner.batch.material.uniforms.uMotion.value,0);assert.equal(owner.batch.material.uniforms.uFlash.value,.56);
  state.simTime=.3;owner.emit('bombs:detonated',receipt('bomb_frag',25),state);owner.update(state);
  assert.equal(owner.live,1,'receipt at rewound time survives next update');
  state.simTime=.4;owner.update(state);assert.ok(owner.batch.count>0);
  state.simTime=.1;owner.update(state);assert.equal(owner.live,0);
  owner.dispose();owner.dispose();assert.equal(owner.emit('bombs:detonated',receipt('bomb_frag'),state),false);
});

test('bomb cook uses the already shared action program rather than a second shader engine',()=>{
  const bomb=createBombDetonationPrecompileMesh(),action=createActionPrimitivePrecompileMesh();
  assert.equal(bomb.material.vertexShader,action.material.vertexShader);
  assert.equal(bomb.material.fragmentShader,action.material.fragmentShader);
  assert.equal(bomb.material.transparent,true);assert.equal(bomb.material.depthWrite,false);
  disposeWarm(bomb);disposeWarm(action);
});

test('real fuze expiry transfers each rack payload once and only thermite ejects heat', () => {
  for (const def of Object.values(BOMB_DEFS)) {
    const t = bombScenario({ velocity: { x: 45, z: 0 } });
    const owner = new BombDetonationVfx(new THREE.Scene());
    try {
      const bomb = t.drop(def.id);
      t.tick(Math.ceil(def.fuzeS * 60) + 1);
      assert.equal(t.events('detonated').length, 1, def.id);
      const p = t.events('detonated')[0];
      assert.equal(p.trigger, 'fuze');
      assert.equal(p.bombId, bomb.id);
      owner.emit('bombs:detonated', p, t.state);
      owner.emit('bombs:detonated', p, t.state);
      t.tick(8);
      owner.update(t.state);
      assert.equal(owner.live, 1);
      assert.equal(owner.slots[0].x, p.pos.x);
      assert.equal(owner.slots[0].vx, p.vel.x);
      assert.equal(owner.particles.live > 0 && owner.burst.kind === 'heat', def.id === 'bomb_thermite');
      t.tick(120);
      owner.update(t.state);
      assert.equal(owner.mesh.visible, false);
    } finally { owner.dispose(); t.close(); }
  }
});

test('EMP has only paired terminals without routed hits and loses forks on receiver removal', () => {
  const t = bombScenario(), owner = new BombDetonationVfx(new THREE.Scene());
  try {
    const bomb = t.drop('bomb_emp');
    t.player.pos.x = 900;
    const target = t.spawn({ pos: { x: bomb.pos.x + 18, z: bomb.pos.z } });
    t.tick(44);
    const p = t.events('detonated')[0];
    assert.deepEqual(p.hits, [target.id]);
    owner.emit('bombs:detonated', p, t.state);
    t.tick(10);
    owner.update(t.state);
    assert.ok(pieces(owner).some(row => row[4] === 5));
    assert.equal(t.helpers.removeEntity(target.id), true);
    owner.update(t.state);
    assert.deepEqual(pieces(owner).map(row => row[4]), [6, 6]);
    assert.equal(owner.particles.live, 0);
  } finally { owner.dispose(); t.close(); }
});

test('sympathetic ignition joins the two receipted origins without another blast', () => {
  const t = bombScenario({ velocity: { x: 15, z: 0 } });
  const owner = new BombDetonationVfx(new THREE.Scene());
  try {
    t.bus.on('bombs:detonated', p => owner.emit('bombs:detonated', p, t.state));
    const first = t.drop('bomb_frag');
    first.pos.y = 19;
    t.tick(60);
    const second = t.drop('bomb_goo');
    second.pos.y = -7;
    t.tick(316);
    const [parent, child] = t.events('detonated');
    assert.equal(child.chainFrom, first.id);
    assert.equal(child.trigger, 'chain');
    owner.update(t.state);
    assert.equal(owner.live, 2);
    assert.deepEqual(owner.slots[1].parent, parent.pos);
    assert.equal(child.pos.y, -7);
    assertBridge(pieces(owner).find(row => row[4] === 2), parent.pos, child.pos);
  } finally { owner.dispose(); t.close(); }
});

test('a commanded EMP in empty space produces no electrical strand or current parcel', () => {
  const t = bombScenario(), owner = new BombDetonationVfx(new THREE.Scene());
  try {
    t.drop('bomb_emp');
    t.player.pos.x = 900;
    t.tick(31);
    t.system.commandDetonate(t.player.id);
    t.tick(12);
    const p = t.events('detonated')[0];
    assert.deepEqual(p.hits, []);
    owner.emit('bombs:detonated', p, t.state);
    t.tick(9);
    owner.update(t.state);
    assert.deepEqual(pieces(owner).map(row => row[4]), [6, 6]);
    assert.equal(owner.particles.live, 0);
  } finally { owner.dispose(); t.close(); }
});
