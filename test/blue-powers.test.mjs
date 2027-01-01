import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { createPointerFrame } from '../src/render/livingPointer.js';
import { createEverywhere } from '../src/render/alien/everywhere.js';
import { FLIGHT_GROUPS, GROUP, GROUPS } from '../src/render/alien/bell.js';
import { createFriendWorks } from '../src/render/friendWorks.js';
import { createHaul } from '../src/render/friendPull.js';
import { createGrip } from '../src/render/friendGrip.js';
import { oneFeelPhaseTable } from '../src/data/swarmFeelProfile.js';
import { shovePunchAt } from '../src/combat/hullTopple.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';

function scene(t) {
  const f = createPointerFrame(), bell = createEverywhere(), camera = new PerspectiveCamera();
  t.after(() => bell.dispose());
  camera.position.y = 400;
  camera.updateMatrixWorld();
  f.dt = 1/60;
  f.core.on = f.ship.on = true;
  const grain = bell.mesh.children[1];
  function draw(swarm, works) {
    bell.update(f, camera, swarm, works);
    assert.equal(bell.wants.reduce((a,b) => a+b), FLIGHT_GROUPS);
    assert.equal(grain.geometry.instanceCount, GROUP*GROUPS);
    assert.ok(grain.material.uniforms.book.value.image.data.every(Number.isFinite));
    return bell.rings.filter((r,i) => i>=8 && bell.wants[i]);
  }
  draw();
  return { draw, f, bell, grain };
}
const local = (x,z,o) => Object.assign(o,{x,z});
const ship = (id,x) => ({id,type:'ship',alive:true,radius:12,occupantGeneration:3,pos:{x,y:0,z:0},vel:{x:0,z:0}});
const game = (...entityList) => ({playerId:1,simTime:10,entityList,entities:new Map(entityList.map(e=>[e.id,e]))});

test('Shove crosses each hull on the pressure tick and stops at the field edge', t => {
  const {draw,bell} = scene(t), p = oneFeelPhaseTable('repulsor'), dt = 1/60;
  const v = {on:true,reach:FIELD_DEFS.repulsor.radius*1.4,centre:{x:5,z:6},impacts:new Map()};
  const at = age => { v.age = age; return draw({volleys:[v]}); };
  const before = bell.wants.slice(0,2);
  v.impacts.set(8,{id:8,x:5+.5*v.reach,z:6,r:9,at:null,side:Math.PI});
  assert.equal(at(.2*p.punchS).length,1);
  assert.equal(at(.5*p.punchS).length,2);
  v.impacts.clear();
  for (const fraction of [.2,.5,.93]) {
    const d = fraction*v.reach, age = fraction*p.punchS;
    assert.equal(shovePunchAt(p,age-dt*2,dt,d,v.reach),0);
    assert.ok(shovePunchAt(p,age-dt*.5,dt,d,v.reach)>0);
    assert.ok(Math.abs(at(age)[0].r-d)<1e-6);
  }
  assert.ok(before.every((n,i)=>bell.wants[i]<n));
  v.impacts.set(7,{id:7,x:45,z:3,r:9,at:p.punchS,side:Math.PI});
  const [front,hit] = at(p.punchS+.01);
  assert.equal(front.r,v.reach);
  assert.equal(hit.x,45);
  assert.equal(hit.a,Math.PI);
  assert.deepEqual(at(.8),[]);
});

test('Pin flies to the stake, locks there while the hull moves and unwinds on world time', t => {
  const {draw} = scene(t), w = createFriendWorks(null,true), foe = ship(7,102), state = game(foe);
  const at = time => { state.simTime=time; w.read(state,local); return draw(null,w); };
  w.note('massSeed:stakeCast',{targetId:7,targetGeneration:3,ownerId:1,from:{x:0,z:0},to:{x:102,z:0},startAt:10.1,endAt:14.1},state);
  assert.ok(Math.abs(at(10.05)[0].x-45)<1e-6);
  at(10.1);
  w.note('massSeed:staked',{targetId:7,pos:foe.pos,endAt:14.1},state);
  foe.pos.x += 19;
  const [body,lock,line] = at(12.1);
  assert.equal(body.x,121);
  assert.equal(lock.x,102);
  assert.equal(line.a,-19);
  assert.ok(Math.abs(lock.whole-.5)<1e-6);
  w.note('massSeed:stakeReleased',{targetId:7},state);
  assert.deepEqual(at(12.2),[]);
});

test('Bomb marks only hulls in reach, then opens three rings inside the stamped radius', t => {
  const {draw} = scene(t), w = createFriendWorks(null,true), reach = IMPULSE_CHARGES.charge_standard.radius*1.4;
  const c = {...ship(40,0),type:'charge',data:{ownerId:1,chargeId:'charge_standard',radiusScale:1.4,spawnedAt:10,armed:true}};
  const state = game(c,ship(7,reach-1),ship(8,reach+1));
  w.read(state,local);
  const rings = draw(null,w);
  assert.equal(rings.filter(r=>r.mode===1)[0].r,reach);
  assert.deepEqual(rings.filter(r=>r.mode===2).map(r=>r.x),[reach-1]);
  c.alive=false;
  w.note('charge:detonated',{id:40,pos:c.pos,radius:reach,hits:[7]},state);
  state.simTime += .16;
  w.read(state,local);
  const burst = draw(null,w);
  assert.equal(burst.length,3);
  assert.ok(burst.every(r=>r.r<=reach));
  assert.ok(burst[0].r>burst[1].r && burst[1].r>burst[2].r);
});

test('Thirty Pull threads tighten, Plow keeps its width and only thrown rings follow the throw', t => {
  const {draw,grain,f} = scene(t), v = createHaul(true), g = createGrip();
  v.begin({gx:0,gz:0,reach:190});
  for(let i=0;i<30;i++) {
    v.take({id:i,gx:50+i,gz:0,mass:16,r:5});
    v.x[i]=50+i; v.closing[i]=40;
  }
  const env = {hand:f.core,scale:1,wpp:.5};
  v.advance(env);
  const slack = draw({hauls:[v]}).filter(r=>r.mode===4);
  assert.equal(slack.length,30);
  for(let i=1;i<=18;i++) { v.age=i/60; v.advance(env); }
  const taut = draw({hauls:[v]}).filter(r=>r.mode===4);
  assert.ok(taut.every((r,i)=>r.c<slack[i].c));
  const {radius,originGap,halfAngleRad} = FIELD_DEFS.cone;
  const jaws = {on:true,shut:-1,fold:-1,age:1,reach:radius,half:halfAngleRad,full:.8,dx:1,dz:0,ax:originGap,az:0};
  const [dish] = draw(null,{jaws,hands:[]});
  assert.equal(dish.r,(radius+2*originGap)*Math.tan(halfAngleRad));
  assert.equal(dish.d,.8);
  g.aim(); g.seat(0,60,-10,12,10);
  for(const id of [1,2]) g.hold(id,1,id*20,0,0,6,false,100);
  g.sealed(1);
  const box = draw({lift:g}).find(r=>r.mode===5);
  assert.equal(box.x-box.a,12);
  assert.equal(box.x+box.a,60);
  g.release(true,1,0); g.went(g.slot(2));
  const thrown = draw({lift:g});
  assert.equal(thrown.length,1);
  assert.ok(thrown[0].sx>0 && thrown[0].x>40);
  for(let i=0;i<40;i++) draw();
  const data = grain.material.uniforms.book.value.image.data;
  for(let i=0;i<FLIGHT_GROUPS;i++) assert.ok(data[i*28+20]<8 && data[i*28+21]<8);
});
