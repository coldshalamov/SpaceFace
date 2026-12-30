import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MasslineReleaseMatter } from '../src/render/vfx/masslineReleaseMatter.js';
import { vfx } from '../src/render/vfx.js';

const body=()=>({id:44,alive:true,pos:{x:120,z:-40},vel:{x:35,z:12},radius:7,rot:.4});
const snapshot=o=>o.batch.attributes.map(a=>Array.from(a.array));
test('apex follows the released mass and velocity, peels without expanding scale, then drains',()=>{
  const scene=new THREE.Scene(),b=body(),original=structuredClone(b),o=new MasslineReleaseMatter(scene);
  try{
    assert.ok(o.release(b,4,.8));o.updateRelease(4.16,b);assert.equal(o.mesh.count,6);
    const origin=o.batch.attributes[0],path=o.batch.attributes[1],shape=o.batch.attributes[2];
    for(let i=0;i<o.mesh.count;i++){
      assert.ok(Math.hypot(origin.getX(i)-b.pos.x,origin.getZ(i)-b.pos.z)<b.radius*1.2);
      assert.ok(Math.abs(path.getY(i))<=21&&Math.abs(path.getZ(i))<=21);
      assert.ok(shape.getX(i)<=3,'broad but bounded channel body');
    }
    const before=snapshot(o),cut=o.batch.attributes[5].getY(0);o.updateRelease(4.16,b);
    assert.deepEqual(snapshot(o),before,'paused sim clock preserves all descriptors');
    o.updateRelease(4.5,b);assert.ok(o.batch.attributes[5].getY(0)>cut,'source cutoff travels along the fold');
    assert.deepEqual(o.mesh.scale.toArray(),[1,1,1],'no whole-shape grow/shrink');
    assert.deepEqual(b,original,'presentation never changes the throw');
    const x=origin.getX(0);b.pos.x+=40;o.updateRelease(4.5,b);assert.ok(Math.abs(origin.getX(0)-x-40)<1e-4);
    b.vel={x:0,z:45};o.updateRelease(4.6,b);assert.equal(o.axis,Math.PI/2);
    o.updateRelease(4.9,b);assert.equal(o.active,false);assert.equal(o.mesh.visible,false);
  }finally{o.dispose();assert.equal(scene.children.length,0);}
});

test('reduced motion, rebase, recycled body, rewind and disposal stay bounded',()=>{
  const scene=new THREE.Scene(),b=body(),o=new MasslineReleaseMatter(scene);
  try{
    o.release(b,4,.6);o.updateRelease(4.2,b,true,true);
    assert.ok(o.mesh.count>0);assert.equal(o.batch.material.uniforms.uMotion.value,0);assert.equal(o.batch.material.uniforms.uFlash.value,.56);
    const x=o.batch.attributes[0].getX(0);o.reproject(-100,50);
    assert.ok(Math.abs(o.batch.attributes[0].getX(0)-(x-100))<1e-4);
    o.updateRelease(4.3,{...b});assert.equal(o.active,false,'same id on a new body cannot retain a released effect');
    o.release(b,5);o.updateRelease(4,b);assert.equal(o.mesh.count,0,'rewind clears stale matter');
    assert.equal(o.batch.capacity,12);o.dispose();o.dispose();assert.equal(scene.children.length,0);
  }finally{o.dispose();}
});

test('native rated receipt attaches apex matter to the thrown body, consumes its token and resets',()=>{
  const b=body(),o=Object.create(vfx),scene=new THREE.Scene(),cues=[];
  o.state={tick:7,settings:{},entities:new Map([[b.id,b]])};o._scene=scene;o._t=3;
  o._ent=id=>o.state.entities.get(id);o._isReduced=()=>false;
  o._toLocalXZ=(x,z,out)=>{out.x=x;out.z=z;return out;};
  o._spawnProjectileTrailStreak=()=>{};o.bus={emit:(...args)=>cues.push(args)};
  o._lastMasslineReleaseVfx={};
  o._masslineReleaseToken={active:true,targetId:b.id,sourceId:1,tick:7};o._initApexFlare();
  try{
    const receipt={targetId:b.id,sourceId:1,classification:'clean',releaseScore:.8,releasedAtApex:true};
    assert.equal(o._onTetherReleaseRated(receipt),true);assert.equal(o._apexFlare.body,b);
    assert.equal(o._onTetherReleaseRated(receipt),false);assert.equal(cues.length,1);
    o._t=3.18;assert.equal(o._updateApexFlare(.18),true);
    assert.equal(o._apexFlare.mesh.count,6);o._resetApexFlare();assert.equal(o._apexFlare.mesh.visible,false);
  }finally{o._apexFlare.dispose();}
});


test('a pooled rock cannot pass the departing wake to its next occupant', () => {
  const rock = { ...body(), occupantGeneration: 3 };
  const matter = new MasslineReleaseMatter(new THREE.Scene());
  try {
    matter.release(rock, 1, .7);
    matter.updateRelease(1.15, rock);
    rock.occupantGeneration++;
    matter.updateRelease(1.16, rock);
    assert.ok(!matter.active && !matter.mesh.visible && !matter.mesh.count);
  } finally { matter.dispose(); }
});

test('flash reduction leaves the velocity wake moving and motion reduction leaves its direction', () => {
  const rock = body(), matter = new MasslineReleaseMatter(new THREE.Scene());
  try {
    matter.release(rock, 1, .7);
    const u = matter.batch.material.uniforms;
    matter.updateRelease(1.15, rock, false, true);
    assert.deepEqual([u.uMotion.value, u.uFlash.value], [1, .56]);
    const slow = matter.batch.attributes[1].getZ(0);
    rock.vel.x *= 2;
    rock.vel.z *= 2;
    matter.updateRelease(1.16, rock, true, false);
    assert.ok(matter.batch.attributes[1].getZ(0) > slow);
    assert.deepEqual([u.uMotion.value, u.uFlash.value], [0, 1]);
    assert.equal(matter.axis, Math.atan2(rock.vel.z, rock.vel.x));
  } finally { matter.dispose(); }
});

test('the ship end of a let-go flash stays on the moving winch, the far end stays where it was', () => {
  const rock = body(), matter = new MasslineReleaseMatter(new THREE.Scene());
  const line = { segments: 2, x: [0, 40, 80], z: [0, 0, 0], along: [0, .5, 1], length: 80, ay: 3, dy: -3 };
  const cable = lastRemote => ({ lastRemote, centerline: line, mesh: { material: {} }, ropeFrame: { load: 1 },
    endpointScratch: { ax: 40, ay: 3, az: -40, bx: 120, by: 0, bz: -40 } });
  try {
    for (const remote of [false, true]) {
      const c = cable(remote);
      assert.ok(matter.unload(c, rock, 1, 'loaded'));
      matter.updateRelease(1.02, rock);
      const kick = matter.batch.attributes[0].getX(0);
      assert.ok(matter.unload(c, rock, 1, 'loaded'));
      c.endpointScratch.ax += 12;
      matter.updateRelease(1.02, rock);
      const moved = matter.batch.attributes[0].getX(0) - kick;
      assert.deepEqual(matter.ends.map(e => e.x), [remote ? 40 : 52, 120]);
      assert.ok(remote ? moved === 0 : moved > 9, `the first run of light leaves the winch too (${moved})`);
    }
  } finally { matter.dispose(); }
});
