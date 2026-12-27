import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMasslineCenterline, writeMasslineCenterline } from '../src/render/masslineCableSurface.js';
import { createMasslineRopeSurface, writeMasslineRope } from '../src/render/masslineRope.js';
import { createMasslineSwingTrace, pushMasslineSwingSample, swingOrbitSpeed,
  createMasslineSwingTraceGeometry, writeMasslineSwingTraceGeometry } from '../src/render/masslineSwingTrace.js';
import { createMasslineReleaseArcPlan, resolveMasslineReleaseArcPlan } from '../src/render/masslineReleaseArc.js';
import { MasslineReleaseMatter } from '../src/render/vfx/masslineReleaseMatter.js';

const near = (a, b, e = .0001) => assert.ok(Math.abs(a - b) < e, a + ' vs ' + b);
const rising = () => ({ id: 4, radius: 8, pos: {x: 100, y: 24, z: 10}, vel: {x: 0, y: 150, z: 0} });
const vertical = () => writeMasslineCenterline(createMasslineCenterline(),
  {ax: 0, az: 0, ay: -24, by: 24, dx: 0, dz: 0, px: 1, pz: 0, segments: 18});

test('upward swing keeps its lit spine and width from a dive through zero, straight tow stays quiet', () => {
  const body = rising(), ship = {pos: {x: 100, y: -20, z: 10}};
  assert.equal(swingOrbitSpeed(ship,body), 0);
  ship.pos.x = 0;
  ship.pos.y = 24;
  near(swingOrbitSpeed(ship,body),150);
  const trace = createMasslineSwingTrace(), draw = createMasslineSwingTraceGeometry();
  for (let i=0;i<=6;i++) pushMasslineSwingSample(trace,100,10,i/30,1,1,0,0,-15+i*5,150);
  const view = new THREE.Matrix4().makeRotationX(.35);
  for (const eye of [null,view.elements]) {
    writeMasslineSwingTraceGeometry(draw,trace,{eye, nowS:.2, lifeS:1, width:8, fade:1, y:1.35});
    assert.ok(draw.indexCount>=72);
    const p=draw.positions;
    near(p[4],16.35); near(p[draw.indexCount*2-2],-13.65);
    near(Math.hypot(p[0]-p[3],p[1]-p[4],p[2]-p[5]),4);
    for (let i=0;i<draw.indexCount*2;i+=12) {
      near(p[i+3],100); near(p[i+5],10);
      assert.ok(p[i+10] < p[i+4]);
    }
  }
});

test('a vertical cable retains its opposing windings, working grains and sloped frays', () => {
  const path=vertical(), strip=createMasslineRopeSurface();
  const eye=new THREE.Matrix4().setPosition(0,0,100).elements;
  writeMasslineRope(strip,path,{halfWidth:.7,load:.8,fray:1,drift:3,travel:.12},eye);
  const p=strip.positions, a=strip.along;
  let outer=0,grains=0,ends=0;
  for(let i=0;i<strip.vertexCount;i+=2) {
    const o=i*3, x=(p[o]+p[o+3])/2, y=(p[o+1]+p[o+4])/2, z=(p[o+2]+p[o+5])/2;
    assert.ok(Number.isFinite(x+y+z));
    if(a[i]>=10)outer=Math.max(outer,Math.hypot(x,z));
    if(a[i]===3 && a[i-2]===2 && y>p[o-5])grains++;
    if(a[i]===5 && a[i-2]<5 && y>p[o-5])ends++;
  }
  assert.ok(outer>1);
  assert.equal(grains,4);
  assert.equal(ends,6);
  strip.geometry.dispose();
});

test('a cut sends one impulse up the saved line and sheds its wake behind the actual rising body', t => {
  const wake=new MasslineReleaseMatter(new THREE.Scene()), body=rising(), centerline=vertical();
  t.after(()=>wake.dispose());
  const cable={centerline,endpointScratch:{ax:100,az:10,ay:-24,bx:100,bz:10,by:24},
    ropeFrame:{load:1},mesh:{material:{}}};
  assert.ok(wake.unload(cable,body,1,'loaded'));
  centerline.ay=800;
  const [origin,path,,,motion] = wake.batch.attributes;
  let crest=-25, seen=0, max=0;
  for(let i=0;i<=210;i++){
    const now=1+i/1000;
    body.pos.y=24+i*.15;
    wake.updateRelease(now,body);
    assert.equal(wake.batch.dropped,0);
    max=Math.max(max,wake.mesh.count);
    if(i>=25 && i<=80) {
      assert.ok(origin.getY(0)>crest && origin.getY(0)<24);
      near(motion.getW(0),1);
      crest=origin.getY(0); seen++;
    }
  }
  assert.equal(seen,56);assert.equal(max,12);
  assert.equal(wake.mesh.count,6);
  assert.equal(path.getX(0),1); near(motion.getW(0),-1);
  near(origin.getY(0),body.pos.y+2.1-.4*body.radius);
  assert.ok(wake.unload(cable,body,2,'snap'));
  wake.updateRelease(2.04,body);
  assert.equal(wake.mesh.count,6);
  for(let i=0;i<6;i++)near(origin.getY(i),i<3?-24:24);
  assert.ok(wake.unload(cable,body,3,'loaded'));
  wake.updateRelease(3.04,body,true,true);
  for(let i=0;i<wake.mesh.count;i++)assert.ok(origin.getY(i)<100);
});

test('the receiver tracks a falling mount, then keeps its accepted altitude and size through slot reuse', t => {
  const matter=new MasslineReleaseMatter(new THREE.Scene()), body=rising();
  t.after(()=>matter.dispose());
  const p=createMasslineReleaseArcPlan(), input={active:true,liveTarget:body,predictor:{valid:true}};
  const origin=matter.batch.attributes[0];
  for (const y of [11,0,-18]) {
    body.pos.y=y;
    matter.receiver(resolveMasslineReleaseArcPlan(p,input),body,3);
    near(origin.getY(0),y+2.6);
  }
  input.releaseTarget={targetId:body.id, pos:{...body.pos}, radius:body.radius,rot:.5};
  input.classification='clean';
  body.radius=180;body.rot=2;body.pos.y=43;
  matter.receiver(resolveMasslineReleaseArcPlan(p,input),null,3.05);
  near(origin.getY(0),-15.4); near(origin.getW(0),.5);
  near(p.radius,11);
});
