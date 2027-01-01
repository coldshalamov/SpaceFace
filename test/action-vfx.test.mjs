import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ActionVfx, ACTION_VFX_EVENTS } from '../src/render/actionVfx.js';
import { ACTION_PRIMITIVES, createActionPrimitivePrecompileMesh } from '../src/render/vfx/actionPrimitives.js';
import { ADDITIONAL_ACTION_VFX_RECIPES } from '../src/render/vfx/actionEventRecipes.js';
import { vfx } from '../src/render/vfx.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import { DistortionField, DISTORTION_MODE } from '../src/render/weapons/distortionField.js';


function fixture(){
  const player={id:1,alive:true,pos:{x:0,z:0},vel:{x:6,z:2},radius:7};
  const target={id:2,alive:true,pos:{x:20,z:30},vel:{x:5,z:10},radius:6};
  return {simTime:1,playerId:1,entities:new Map([[1,player],[2,target]]),settings:{video:{}},
    // Skim keeps the folded-surface transport; Pull's well is drawn by the VFX kit.
    fields:{active:[{id:'well',kind:'sheet',center:{x:0,z:0},radius:150,dir:{x:1,z:0},halfWidth:40}]}};
}
const payload={targetId:2,victimId:2,entityId:2,sourceId:1,ownerId:1,wellId:'well',fieldId:'well',pos:{x:20,z:30}};

test('all action receipts are wired on the live bus; original 19 render finite, retiring geometry',()=>{
  const handlers=new Map(),s=fixture(),scene=new THREE.Scene();
  const system=Object.create(vfx);system.state=s;system._scene=scene;system._subs=[];
  // Keep the FIRST handler registered per name: the ACTION_VFX_EVENTS loop subscribes before the
  // dedicated adds, and this test asserts the shared action batch answers each receipt. An event
  // like bombs:detonated legitimately has a second subscriber (_onBombDetonated's own pool), and
  // a last-wins map would call that handler and never touch _actionVfx.
  system.bus={on(name,fn){if(!handlers.has(name))handlers.set(name,fn);return ()=>{};}};
  system._combatBeamLocalizer=(x,z,out)=>Object.assign(out,{x,z});system._subscribe();
  for(const name of ACTION_VFX_EVENTS){
    assert.ok(handlers.has(name),name);
    // Additional receipts have their own production-shaped resolver fixtures.
    // A single invented generic payload must not substitute for those contracts.
    if(Object.hasOwn(ADDITIONAL_ACTION_VFX_RECIPES,name))continue;
    if(name==='salvageWatch:repairWork'){
      s.mode='flight';s.world={currentSectorId:'sector_helios_prime'};
      for(const body of s.entities.values()){body.type='ship';body.occupantGeneration=body.id;}
      handlers.get(name)({...payload,encounterId:'watch:fixture',sectorId:s.world.currentSectorId,
        sourceGeneration:1,targetGeneration:2,simTime:s.simTime});
    }else handlers.get(name)(payload);
    s.simTime+=.09;system._actionVfx.update(s);
    assert.ok(system._actionVfx.mesh.count>0||system._actionVfx.contacts.count>0,name);
    assert.ok(system._actionVfx.batch.attributes.every(a=>a.array.every(Number.isFinite)));
    s.simTime+=2;system._actionVfx.update(s);assert.equal(system._actionVfx.mesh.count,0);assert.equal(system._actionVfx.contacts.count,0);
  }
  system._actionVfx.dispose();assert.equal(scene.children.length,0);
});

test('six action families use different geometric constructions and the cook retains their exact shader',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),warm=createActionPrimitivePrecompileMesh();
  const events=['salvage:reactorVented','beam:transferred','beam:repaired','well:fling','fields:specialistDisrupt','well:capture'];
  const codes=new Set();
  try{
    for(const event of events){
      out.clear();out.emit(event,payload,s);s.simTime+=.2;out.update(s);
      if(event==='salvage:reactorVented')codes.add('volume');
      else {
        const {stream,count,mesh}=out.contacts;
        assert.ok(count>0&&mesh.visible&&out.mesh.visible,event);
        assert.equal(mesh.geometry.instanceCount,count);
        assert.equal(out.batch.count,0,'old folded surfaces are retired for '+event);
        const points=stream.array.subarray(0,count*stream.stride);
        assert.ok(points.every(Number.isFinite));
        codes.add(Array.from({length:count},(_,j)=>points[j*stream.stride+7]).join(','));
      }
      assert.ok(Object.hasOwn(ACTION_PRIMITIVES,out.inspect().instances[0].primitive));
    }
    assert.equal(codes.size,6,'family identity is real construction, not color alone');
    assert.equal(out.batch.material.vertexShader,warm.material.vertexShader);
    assert.equal(out.batch.material.fragmentShader,warm.material.fragmentShader);
    assert.equal(out.batch.geometry.getAttribute('position').count,warm.geometry.getAttribute('position').count);
  }finally{out.dispose();warm.geometry.dispose();warm.material.dispose();warm.dispose();}
});

test('prism flash follows just the admitted world-space ray headings; a spent hit has no outgoing burst', t=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  t.after(()=>out.dispose());
  for (const n of [8,3,0]) {
    out.clear();
    assert.ok(out.emit('optic:contact',{...payload,pos:{x:14,z:30},kind:n?'prism':'absorb',rays:n},s));
    s.simTime+=.09;
    out.update(s);
    assert.equal(out.batch.count,n||1);
    const [base,path,shape]=out.batch.attributes;
    for(let i=0;i<out.batch.count;i++) {
      assert.equal(base.getX(i),n?20:14,'fire at the centre; absorb on the struck face');
      if (n) assert.ok(Math.abs(base.getW(i)-Math.PI*2*i/n)<1e-5);
      assert.ok(shape.getX(i)<.54 && path.getZ(i)>path.getY(i));
    }
    assert.equal(out.particles.live,0);
    s.simTime+=.4;out.update(s);
    assert.equal(out.batch.count,0);
  }
});

test('only confirmed player-tool receipts infer a player source; unrelated world actions never borrow it',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  try{
    assert.equal(out.emit('salvage:reactorVented',{},s),false);
    assert.ok(out.emit('well:capture',{victimId:2},s));
    assert.equal(out.slots[0].sourceId,null);assert.equal(out.slots[0].hasSource,false);
    out.clear();assert.ok(out.emit('beam:repaired',{targetId:2},s));
    assert.equal(out.slots[0].sourceId,1);assert.equal(out.slots[0].provenance,'body-surface');
    const target=s.entities.get(2);assert.ok(Math.hypot(out.slots[0].x-target.pos.x,out.slots[0].z-target.pos.z)>0);
  }finally{out.dispose();}
});

test('rotating bodies carry local ports and source sockets while receipted contacts remain exact',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),target=s.entities.get(2);
  target.rot=0;
  try{
    out.emit('ship:boostPreKick',{shipId:2},s);s.simTime+=.08;out.update(s);
    const dx=out.slots[0].x-target.pos.x,dz=out.slots[0].z-target.pos.z;
    target.rot=Math.PI/2;target.pos.x+=10;s.simTime+=.05;out.update(s);
    assert.ok(Math.abs(out.slots[0].x-(target.pos.x-dz))<1e-8);
    assert.ok(Math.abs(out.slots[0].z-(target.pos.z+dx))<1e-8);
    assert.ok(Math.abs(out.slots[0].angle-Math.PI*1.5)<1e-8);
    out.clear();
    const source=s.entities.get(1),root=new THREE.Group(),socket=new THREE.Object3D();
    socket.name='action-test-port';socket.position.set(3,2,-4);root.add(socket);source.view={root};
    root.position.set(40,0,50);root.updateMatrixWorld(true);
    out.emit('beam:transferred',{targetId:2,sourceId:1,sourceSocketName:socket.name,contactPoint:{x:76,y:3,z:81},normal:{x:0,z:-1}},s);
    s.simTime+=.08;out.update(s);
    assert.deepEqual([out.slots[0].sx,out.slots[0].sy,out.slots[0].sz],[43,2,46]);
    assert.deepEqual([out.slots[0].x,out.slots[0].y,out.slots[0].z],[76,3,81]);
    root.rotation.y=Math.PI/2;root.position.y=13;root.updateMatrixWorld(true);target.pos.x=900;s.simTime+=.04;out.update(s);
    const world=socket.getWorldPosition(new THREE.Vector3());
    assert.deepEqual([out.slots[0].sx,out.slots[0].sy,out.slots[0].sz],[world.x,world.y,world.z]);
    assert.deepEqual([out.slots[0].x,out.slots[0].z],[76,81]);
  }finally{out.dispose();}
});

test('vents follow the presented hull, keep a local port, and freeze when the occupant changes',t=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),ship=s.entities.get(2);
  t.after(()=>out.dispose());
  ship.pos.y=24;ship.occupantGeneration=3;
  const drawn={x:20,y:19,z:30,rot:0};
  s.render={frameRecord:{presented:(_id,p)=>Object.assign(p,drawn)}};
  assert.ok(out.emit('salvage:reactorVented',{wreckId:2},s));
  s.simTime+=.09;out.update(s);
  assert.equal(out.slots[0].y,19);
  assert.ok(Math.hypot(out.slots[0].x-drawn.x,out.slots[0].z-drawn.z)<ship.radius*.5,
    'fallback vent starts inside the broadside of a narrow wreck');
  assert.equal(out.batch.count,1,'a single volume encloses the vent');
  assert.ok(out.batch.material.uniforms.uVent.value.isData3DTexture);
  assert.ok(Math.abs(out.batch.attributes[0].getY(0)-20.1)<1e-4);
  assert.ok(Math.abs(out.particles.event.y-20.3)<1e-4);
  out.clear();
  assert.ok(out.emit('salvage:reactorVented',{targetId:2,attachToTarget:true,
    contactPoint:{x:18,y:27,z:30}},s));
  drawn.y=0;ship.pos.y=8;s.simTime+=.08;out.update(s);
  assert.equal(out.slots[0].y,3,'a drawn zero is a real height');
  ship.occupantGeneration++;drawn.y=72;s.simTime+=.05;out.update(s);
  assert.equal(out.slots[0].y,3,'a replacement cannot inherit the old vent');
});

test('released actions and copied mine contacts retain their world height, including zero',t=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),ship=s.entities.get(1);
  t.after(()=>out.dispose());
  ship.pos.y=-13;
  assert.ok(out.emit('cargo:jettisoned',{},s));
  ship.pos.y=45;s.simTime+=.08;out.update(s);
  assert.equal(out.slots[0].y,-13);
  for(const y of [9,0,undefined]){
    out.clear();
    assert.ok(out.emit('mines:triggered',{targetId:1,mineId:8,pos:{x:3,y,z:5}},s));
    s.simTime+=.08;out.update(s);
    assert.equal(out.slots[0].y,y??0);
    assert.ok(Math.abs(out.batch.attributes[0].getY(0)-((y??0)+1.1))<1e-4);
  }
});

test('transfer grains run between both drawn ports, including vertical and tilted paths',t=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),source=s.entities.get(1),target=s.entities.get(2);
  t.after(()=>out.dispose());
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,`${a} near ${b}`);
  for(const [run,rise] of [[24,32],[0,-40],[40,0]]){
    out.clear();
    source.pos.y=5;target.pos.y=9;
    assert.ok(out.emit('beam:transferred',{sourceId:1,targetId:2,attachToTarget:true,
      sourcePos:{x:0,y:0,z:0},contactPoint:{x:run,y:11,z:0}},s));
    source.pos.y=12;target.pos.y=5+rise;
    s.simTime+=.12;out.update(s);
    const {stream,count}=out.contacts, b=stream.array;
    assert.ok(count>20);
    // The two contact lights are centred on the actual 3D ports.
    near((b[0]+b[4])/2,0);near(b[1],8.1);
    near((b[36]+b[40])/2,run);near(b[37],8.1+rise);
    let interior=0;
    for(let j=6;j<count;j++){
      const q=j*stream.stride;
      const along=((b[q]+b[q+4])*.5*run+((b[q+1]+b[q+5])*.5-8.1)*rise)/1600;
      if(along>.12&&along<.88)interior++;
    }
    assert.ok(interior>count*.48,'matter occupies the gap');
  }
});

test('countermeasure variants use their real diversion origin and only ECM follows the transmitting hull',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),ship=s.entities.get(1);
  ship.rot=0;ship.data={cm:{effect:{originX:-18,originZ:4}}};
  try{
    out.emit('countermeasure:deployed',{shipId:1,kind:'chaff',x:999,z:999},s);
    assert.deepEqual([out.slots[0].x,out.slots[0].z],[-18,4]);
    assert.equal(out.slots[0].recipe.primitive,'pressure');
    ship.pos.x=50;s.simTime+=.1;out.update(s);
    assert.deepEqual([out.slots[0].x,out.slots[0].z],[-18,4],'released chaff is independent of the moving hull');
    out.clear();ship.data.cm.effect={originX:50,originZ:0};
    out.emit('countermeasure:deployed',{shipId:1,kind:'ecm'},s);
    assert.equal(out.slots[0].recipe.primitive,'induction');
    ship.pos.x=60;s.simTime+=.1;out.update(s);
    assert.deepEqual([out.slots[0].x,out.slots[0].z],[60,0]);
    out.clear();out.emit('countermeasure:deployed',{shipId:1,kind:'decoy'},s);
    assert.equal(out.slots[0].recipe.primitive,'compression');
    assert.equal(out.slots[0].attached,false);
  }finally{out.dispose();}
});

test('typed cloak, snare, and shunt receipts preserve their owning body and direction',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  const anchor={id:3,alive:true,pos:{x:-30,z:80},vel:{x:0,z:0},radius:4,rot:0};s.entities.set(3,anchor);
  try{
    out.emit('cloak:engaged',{reason:'power'},s);
    assert.equal(out.slots[0].id,1,'cloak is explicitly a player-only publisher');
    assert.equal(out.slots[0].sourceId,null);
    out.clear();out.emit('massline:snareCaught',{anchorId:3,targetId:2,pos:{x:22,z:31}},s);
    assert.equal(out.slots[0].sourceId,3);assert.deepEqual([out.slots[0].x,out.slots[0].z],[22,31]);
    assert.ok(Math.hypot(out.slots[0].sx-anchor.pos.x,out.slots[0].sz-anchor.pos.z)<=anchor.radius);
    out.clear();out.emit('weapons:inertialShunt',{shunterId:3,targetId:2,targetImpulseAccepted:true,targetDeltaV:100,momentumTransferred:1600},s);
    assert.equal(out.slots[0].sourceId,3);assert.equal(out.slots[0].provenance,'body');
    assert.equal(out.slots[0].angle,Math.atan2(30-80,20-(-30)));
  }finally{out.dispose();}
});

test('rapid repair ticks coalesce, pause holds, floating-origin shifts preserve world anchors',()=>{
  const s=fixture();let ox=0;
  const out=new ActionVfx(new THREE.Scene(),(x,z,p)=>Object.assign(p,{x:x-ox,z}));
  assert.ok(out.emit('beam:repaired',payload,s));
  for(let i=0;i<20;i++)assert.equal(out.emit('beam:repaired',payload,s),false);
  s.simTime+=.1;out.update(s);
  const stream=out.contacts.stream;
  const initial=stream.array.slice(0,out.contacts.count*stream.stride);
  assert.ok(initial.length>0);
  out.update(s);assert.deepEqual(stream.array.slice(0,initial.length),initial);
  ox=100;out.update(s);
  assert.ok(Math.abs(stream.array[0]-(initial[0]-100))<1e-5);
  assert.equal(out.slots[0].x,20,'stored anchor remains global');
  out.clear();assert.equal(out.mesh.visible,false);out.dispose();
});

test('a hull skim leaves a short cut at the face and filings opposite the relative slide',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  const ship=s.entities.get(1),face=s.entities.get(2);
  ship.radius=14;ship.vel={x:32,z:6};face.pos={x:0,z:21};face.vel={x:0,z:0};
  const hit={shipId:1,contactId:2,active:true,sliding:true,contactDistance:1};
  function skim(){
    assert.ok(out.emit('flight:sweptHull',hit,s));
    s.simTime+=.09;out.update(s);
    const [origin,path,shape,tint]=out.batch.attributes;
    for(let i=0;i<out.batch.count;i++){
      assert.equal(origin.getX(i),0);assert.equal(origin.getZ(i),15);
      assert.equal(path.getX(i),ACTION_PRIMITIVES.deposition);
      assert.ok(Math.abs(path.getY(i))<7&&Math.abs(path.getZ(i))<7);
      assert.ok(shape.getX(i)<=.35&&shape.getZ(i)===0,'narrow strokes, no expanding wall');
      assert.ok(tint.getX(i)>tint.getZ(i));
    }
    return Math.cos(origin.getW(0));
  }
  try{
    assert.ok(skim()<-.99);assert.equal(out.batch.count,4);
    s.simTime+=.15;out.update(s);assert.equal(out.batch.count,0);
    face.vel.x=64;assert.ok(skim()>.99,'faster obstacle reverses the tangential slide');
    out.clear();s.settings.video.motionReduce=true;
    skim();assert.equal(out.batch.count,1,'stationary glint with reduced motion');
    assert.equal(out.particles.live,0);
  }finally{out.dispose();}
});

test('a scrap receipt closes into the moving hull without towing a cable to the spent drop',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),ship=s.entities.get(1);
  const drop={pickupId:87,collectorId:ship.id,kind:'credits',amount:45,pos:{x:26,z:0}};
  ship.radius=18;ship.rot=0;
  try{
    assert.equal(out.emit('pickup:collected',{...drop,acceptedAmount:0},s),false);
    assert.ok(out.emit('pickup:collected',drop,s));
    ship.pos.x=80;ship.pos.z=50;ship.rot=Math.PI/2;
    s.simTime+=.07;out.update(s);
    const [origin,path,shape]=out.batch.attributes;
    assert.ok(out.batch.count>1&&out.batch.count<=4);
    for(let i=0;i<out.batch.count;i++){
      assert.equal(origin.getX(i),80);assert.equal(origin.getZ(i),68);
      assert.ok(Math.sin(origin.getW(i))<-.99,'the collector turns the inlet inward with it');
      assert.equal(path.getX(i),ACTION_PRIMITIVES.connection);
      assert.ok(Math.abs(path.getY(i))<=8&&Math.abs(path.getZ(i))<=8);
      assert.ok(shape.getX(i)<=.33&&shape.getY(i)<=.25,'fine intake filaments');
    }
    const early=path.getZ(1);
    s.simTime+=.04;out.update(s);
    assert.ok(path.getZ(1)>early,'the leading filament moves into the hold');
    s.simTime+=.10;out.update(s);
    assert.equal(out.batch.count,0);assert.equal(out.particles.live,0);
    s.settings.video.motionReduce=true;
    assert.ok(out.emit('pickup:collected',drop,s));
    s.simTime+=.07;out.update(s);
    assert.equal(out.batch.count,1,'a seated glint remains with reduced motion');
  }finally{out.dispose();}
});

test('action pool is bounded, rejects missing positions, and clears after a clock rewind',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  assert.equal(out.emit('well:capture',{},{}),false);
  for(let i=0;i<90;i++)out.emit('well:grind',{...payload,targetId:i},s);
  s.simTime+=.1;out.update(s);assert.equal(out.live,32);assert.ok(out.mesh.count<=192);
  s.simTime=0;out.update(s);assert.equal(out.live,0);assert.equal(out.mesh.count,0);out.dispose();
});

test('sling-bomb combo stays at the receipted detonation instead of snapping to its owner',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  out.emit('charge:combo',{combo:'slingBomb',chargeId:91,ownerId:1,anchorId:2,pos:{x:70,z:90}},s);
  s.simTime+=.1;s.entities.get(1).pos.x=600;out.update(s);
  assert.equal(out.slots[0].x,70);assert.equal(out.slots[0].z,90);out.dispose();
});

test('continuous repair preserves its phase and ignition while renewed, then cools and retires',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());out.emit('beam:repaired',payload,s);
  const seed=out.slots[0].seed,born=out.slots[0].born;
  for(let i=1;i<15;i++){s.simTime=1+i*.15;out.emit('beam:repaired',payload,s);out.update(s);
    assert.equal(out.slots[0].seed,seed);assert.equal(out.slots[0].born,born);assert.equal(out.live,1);}
  s.simTime+=1;out.update(s);assert.equal(out.mesh.count,0);out.dispose();
});

test('cut connection retains loaded geometry while a cutoff and separate parcels retire it',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());out.emit('fields:hitchCut',payload,s);
  s.simTime+=.1;out.update(s);
  const path=out.batch.attributes[1],finish=out.batch.attributes[5];
  const length=path.getZ(0)-path.getY(0),cutoff=finish.getY(0);
  s.simTime+=.3;out.update(s);
  assert.equal(path.getZ(0)-path.getY(0),length,'shutdown does not reverse the entire connection shape');
  assert.ok(finish.getY(0)>cutoff,'source cutoff overtakes existing matter');
  assert.ok(out.mesh.count>3,'independent received-end clamps remain distinct from conductors');
  out.dispose();
});

test('transfer tracks moving sockets, reprojects and clears even with no legacy surfaces',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  try{
    out.emit('beam:transferred',payload,s);s.simTime+=.15;out.update(s);
    const {stream,mesh}=out.contacts, b=stream.array;
    const before=b.slice(0,out.contacts.count*12);
    out.update(s);
    assert.deepEqual(b.slice(0,before.length),before,'paused time freezes all grains');
    out.reproject(18,-7);
    for(let i=0;i<before.length;i+=12){
      for(const k of [0,4])assert.ok(Math.abs(b[i+k]-before[i+k]-18)<.0001);
      for(const k of [2,6])assert.ok(Math.abs(b[i+k]-before[i+k]+7)<.0001);
    }
    s.simTime+=.09;out.update(s);
    assert.notDeepEqual(b.slice(72,108),before.slice(72,108),'grains move');
    out.clear();assert.equal(mesh.visible,false);assert.equal(mesh.geometry.instanceCount,0);
  }finally{out.dispose();}
});

test('crowded discharges share bounded storage, retire together and release the child draw',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  for(let id=3;id<35;id++){
    s.entities.set(id,{...s.entities.get(2),id,pos:{x:id*100,z:0}});
    assert.ok(out.emit('fields:specialistDisrupt',{sourceId:id},s));
  }
  s.simTime+=.2;out.update(s);
  const {count,stream,mesh}=out.contacts;
  assert.ok(count>0&&count<=stream.count);
  assert.ok(stream.array[(count-1)*12]>3300,'last emitter still gets a share');
  s.simTime+=1;out.update(s);assert.equal(mesh.visible,false);
  out.dispose();assert.equal(mesh.parent,null);
});

test('weld light follows the working tip, moves with the origin and respects reduced flash',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  try{
    out.emit('beam:repaired',payload,s);
    s.simTime+=.1;out.update(s);
    const light=out.contacts.light;
    assert.ok(light.active&&light.g>light.r&&light.intensity>0);
    const {x,z}=light;
    out.reproject(17,-2);
    assert.equal(light.x,x+17);assert.equal(light.z,z-2);
    s.settings.video={flashReduce:true};s.simTime+=.01;out.update(s);
    assert.equal(light.active,false);
    out.clear();assert.equal(light.intensity,0);
  }finally{out.dispose();}
});

test('a fling distorts the world once, respects comfort settings and lets the field retire it',()=>{
  for(const video of [{},{motionReduce:true},{flashReduce:true}]){
    const scene=new THREE.Scene(),s=fixture(),out=new ActionVfx(scene);
    const field=new DistortionField({world:scene});
    try{
      s.settings.video=video;
      out.emit('well:fling',{victimId:2},s);
      s.simTime+=.04;out.update(s);out.update(s);
      assert.equal(field.live,video.motionReduce||video.flashReduce?0:1);
      if(field.live)assert.equal(field.slots.find(v=>v.alive).mode,DISTORTION_MODE.FRONT);
      field.update(.3,1.34);assert.equal(field.live,0);
    }finally{out.dispose();field.dispose();}
  }
});

test('well capture closes three solid yokes and releases their draw on clear',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  try{
    out.emit('well:capture',{victimId:2},s);
    const {mesh,stream}=out.contacts.jaws;
    s.simTime+=.05;out.update(s);
    assert.equal(mesh.geometry.instanceCount,3);
    assert.ok(stream.array[5]>0);
    assert.ok(mesh.geometry.getAttribute('normal').count>36);
    s.simTime+=.25;out.update(s);assert.equal(stream.array[5],0);
    const x=stream.array[0];out.reproject(-30,0);
    assert.ok(Math.abs(stream.array[0]-x+30)<1e-4);
    out.clear();assert.equal(mesh.visible,false);
  }finally{out.dispose();}
});

test('cargo catch contacts the drawn pod face and its members remain outside as the pod rotates',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),target=s.entities.get(2),source=s.entities.get(1);
  source.pos={x:-30,z:30};target.rot=0;
  const root=new THREE.Mesh(new THREE.BoxGeometry(18,8,12),new THREE.MeshBasicMaterial());
  root.position.set(20,0,30);target.view={root};
  try{
    out.emit('cargo:caughtByNet',{podId:2,netId:1},s);s.simTime+=.22;out.update(s);
    const slot=out.slots[0];
    assert.equal(slot.provenance,'model-bounds-surface');
    assert.deepEqual([slot.x,slot.z],[11,30],'contact is on the actual visible face, beyond the smaller physics radius');
    assert.ok(slot.y>=4,'contact clears the real pod roof at the normal flight camera');
    const verifyOutward=()=>{
      const origin=out.batch.attributes[0],shape=out.batch.attributes[2],path=out.batch.attributes[1];
      for(let i=0;i<3;i++){
        const outward=(origin.getX(i)-slot.x)*Math.cos(slot.angle)+(origin.getZ(i)-slot.z)*Math.sin(slot.angle);
        assert.ok(outward>shape.getX(i),'entire hook cross-section clears the opaque surface');
        assert.ok(path.getW(i)<0,'hook bow bends away from the pod');
      }
      for(let i=3;i<5;i++)assert.ok(path.getY(i)>0,'late bridges begin outward from the surface');
    };
    verifyOutward();
    target.pos.x=24;target.rot=Math.PI/2;s.simTime+=.1;out.update(s);
    assert.ok(Math.abs(slot.x-24)<1e-8);assert.ok(Math.abs(slot.z-21)<1e-8);verifyOutward();
    out.clear();out.emit('cargo:caughtByNet',{podId:2,netId:1,contactPoint:{x:7,y:3,z:9},normal:{x:0,z:1}},s);
    assert.deepEqual([out.slots[0].x,out.slots[0].y,out.slots[0].z],[7,3,9],'an authoritative contact remains exact');
    out.clear();out.emit('well:capture',{victimId:2},s);
    assert.equal(out.slots[0].y,0,'a recycled scratch anchor cannot leak cargo contact height');
  }finally{out.dispose();root.geometry.dispose();root.material.dispose();}
});

test('movement, salvage and cargo receipts resolve their actual payload body and retire transport',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  const receipts=[['ship:boostPreKick',{shipId:2}],['salvage:reactorVented',{targetId:2}],
    ['cargo:caughtByNet',{podId:2,netId:1}],['presentation:cue',{id:'mining.rich_core.completed',sourceId:1,targetId:2}],
    ['presentation:cue',{id:'mining.rich_core.fizzle',sourceId:1,targetId:2}]];
  for(const [name,p]of receipts){
    assert.ok(out.emit(name,p,s));s.simTime+=.09;out.update(s);
    const slot=out.slots.find(x=>x.event===name&&x.alive);assert.equal(slot.id,2);
    assert.ok(Math.hypot(slot.x-20,slot.z-30)<=slot.radius,'response is attached to the actual body or its surface');
    assert.ok(out.particles.live>0,name+' has transported aftermath');
    s.simTime+=3;out.update(s);assert.equal(out.particles.live,0);assert.equal(out.mesh.visible,false);
  }
  out.dispose();
});

test('live force transport freezes at the same simulation time and clears on rewind/reduced motion',()=>{
  const s=fixture(),out=new FieldForcePresentation(new THREE.Scene());out.update(0,s);
  s.simTime+=.2;out.update(.2,s);assert.ok(out.particles.live>0);
  const age=out.particles.system.particles[0].age,live=out.particles.live;
  out.update(1,s);assert.equal(out.particles.live,live);assert.equal(out.particles.system.particles[0].age,age);
  s.settings.video.motionReduce=true;s.simTime+=.1;out.update(.1,s);
  assert.equal(out.particles.live,0);assert.ok(out.mesh.count>0);
  s.settings.video.motionReduce=false;s.simTime=0;out.update(0,s);assert.equal(out.particles.live,0);
  out.dispose();
});

test('mine arming resolves the mine and detonation keeps its receipted point after removal',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene());
  out.emit('weapons:mineArmed',{mineId:2,ownerId:1,pos:{x:20,z:30}},s);
  s.simTime+=.15;out.update(s);
  assert.equal(out.slots[0].id,2);assert.equal(out.inspect().instances[0].primitive,'capture');
  assert.ok(out.mesh.count>=5,'separate jaws and later load-bearing matter');
  s.entities.delete(2);
  out.emit('weapons:mineDetonated',{mineId:2,ownerId:1,pos:{x:20,z:30},blastRadius:150},s);
  s.entities.get(1).pos.x=500;s.simTime+=.2;out.update(s);
  const detonation=out.slots.find(x=>x.recipe?.verb==='shove');
  assert.equal(detonation.x,20);assert.equal(detonation.z,30);assert.ok(Math.abs(detonation.radius-21)<1e-9);
  s.settings.video.motionReduce=true;out.update(s);assert.equal(out.particles.live,0);
  s.simTime+=2;out.update(s);assert.equal(out.mesh.visible,false);out.dispose();
});


test('gravity deployments vary consistently while steady fields need no new descriptor uploads',()=>{
  const s=fixture(),a=new FieldForcePresentation(new THREE.Scene()),b=new FieldForcePresentation(new THREE.Scene());
  a.update(0,s);b.update(0,s);
  assert.deepEqual(a.batch.attributes.map(x=>Array.from(x.array)),b.batch.attributes.map(x=>Array.from(x.array)));
  s.simTime=2;a.update(.016,s);const versions=a.batch.attributes.map(x=>x.version);
  s.simTime=2.5;a.update(.016,s);assert.deepEqual(a.batch.attributes.map(x=>x.version),versions);
  const phase=a.batch.attributes[4].getY(4);
  s.fields.active[0].id='different-well';a.update(0,s);
  const newSlot=a.slots.find(x=>x.id==='different-well');
  assert.notEqual(newSlot.character,b.slots[0].character);assert.ok(Number.isFinite(phase));
  a.dispose();b.dispose();
});


test('NPC tells stay on their owning ship and formation failure never borrows the player',()=>{
  const state=fixture(),owner=new ActionVfx(new THREE.Scene());
  state.entities.get(2).data={squadId:'wing'};
  for(const kind of ['engine_flare','attach_spool','weapon_charge']){
    assert.equal(owner.emit('ai:telegraph',{entityId:2,targetId:1,kind,durationTicks:30},state),true);
    const slot=owner.slots.find(s=>s.kind===kind);assert.equal(slot.id,2);assert.equal(slot.sourceId,2);
    assert.equal(slot.recipe.life,.6);
  }
  assert.equal(owner.emit('ai:formationBroken',{leaderId:99,squadId:'wing'},state),true);
  assert.equal(owner.slots.find(s=>s.event==='ai:formationBroken').id,2);
  assert.equal(owner.emit('ai:formationBroken',{leaderId:99,squadId:'absent'},state),false);
  assert.equal(owner.emit('ai:formationBroken',{},state),false);
  assert.equal(owner.emit('heat:changed',{value:.6,wantedCrossed:false},state),false);
  assert.equal(owner.emit('heat:changed',{value:.6,wantedCrossed:true},state),true);
  state.simTime+=.3;owner.update(state);assert.ok(owner.batch.count>0);
  state.simTime+=2;owner.update(state);assert.equal(owner.live,0);owner.dispose();
});

// NXI-201: a world-space hit normal is converted to a body-relative offset exactly once.
// After the hull rotates, the mark's normal must differ from its emitted angle by exactly the
// hull's delta rotation — a mirrored or double-applied rotation would land on a different angle.
test('a receipted hit normal follows a rotated hull exactly once',()=>{
  const s=fixture(),out=new ActionVfx(new THREE.Scene()),target=s.entities.get(2);
  target.rot=0;target.prevRot=0;
  try{
    // World normal +z (angle π/2) receipted onto an attached surface mark.
    assert.ok(out.emit('hull:fractured',{victimId:2,pos:{x:20,z:34},normal:{x:0,z:1}},s));
    s.simTime+=.05;out.update(s);
    const slot=out.slots[0];
    assert.equal(slot.attached,true,'a surfaceWork fracture mark welds to the hull');
    assert.ok(Math.abs(slot.angle-Math.PI/2)<1e-8,`emitted normal must land at π/2, got ${slot.angle}`);
    // Rotate the hull by −π/4: the mark's world normal must move by exactly −π/4.
    target.rot=-Math.PI/4;target.prevRot=-Math.PI/4;s.simTime+=.05;out.update(s);
    assert.ok(Math.abs(slot.angle-Math.PI/4)<1e-8,
      `rotated hull must carry the mark normal once (expected π/4, got ${slot.angle})`);
    // The welded position moves with the same single rotation — mirror it off-axis to check.
    const rx=slot.x-target.pos.x,rz=slot.z-target.pos.z;
    assert.ok(rx>0&&rz>0,'a −45° rotation must swing the +z contact toward +x');
    // Neighboring success: a fresh receipt on the unrotated hull still lands on its own normal.
    out.clear();target.rot=0;
    assert.ok(out.emit('hull:fractured',{victimId:2,pos:{x:20,z:34},normal:{x:1,z:0}},s));
    s.simTime+=.05;out.update(s);
    assert.ok(Math.abs(out.slots[0].angle)<1e-8,'a +x world normal keeps its own 0 heading');
  }finally{out.dispose();}
});


test('shunt secondary presentation requires positive admitted delivery, never planned or legacy guesses',()=>{
  const state=fixture(),out=new ActionVfx(new THREE.Scene());
  const admitted={shunterId:1,targetId:2,targetImpulseAccepted:true,targetDeltaV:5,momentumTransferred:80,
    plannedTargetDeltaV:200,plannedMomentumTransferred:3200,blastRadius:10000};
  try{
    for(const bad of [
      {shunterId:1,targetId:2},
      {...admitted,targetImpulseAccepted:undefined},
      {...admitted,targetImpulseAccepted:false},
      {...admitted,targetDeltaV:0,momentumTransferred:0},
      {...admitted,targetDeltaV:NaN},
      {...admitted,targetDeltaV:Infinity},
      {...admitted,targetDeltaV:'5'},
      {...admitted,momentumTransferred:undefined},
      {...admitted,momentumTransferred:NaN},
      {...admitted,momentumTransferred:-1},
    ]){
      assert.equal(out.emit('weapons:inertialShunt',bad,state),false);
      assert.equal(out.slots.filter(slot=>slot.alive).length,0,'no fabricated target shove');
    }
    assert.equal(out.emit('weapons:inertialShunt',admitted,state),true);
    const protectedRadius=out.slots.find(slot=>slot.alive).radius;
    assert.equal(protectedRadius,8,'admitted nudge uses the authored minimum, not supplied/planned amplitude');
    out.clear();
    assert.equal(out.emit('weapons:inertialShunt',{...admitted,targetDeltaV:200,momentumTransferred:3200},state),true);
    assert.ok(out.slots.find(slot=>slot.alive).radius>protectedRadius,'full admitted launch reads larger');
  }finally{out.dispose();}
});
