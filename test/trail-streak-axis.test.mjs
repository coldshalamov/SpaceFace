import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {vfx} from '../src/render/vfx.js';
import {evaluateGpuRecord} from '../src/render/vfx/gpuParticlePool.js';

test('live projectile streak UV direction follows the supplied world axis for all headings',()=>{
  const scene=new THREE.Scene(),state={playerId:1,entities:new Map(),entityList:[],settings:{video:{particleQuality:'high'}},render:{scene}};
  const system=Object.create(vfx);system.init({state,bus:{on(){return()=>{};}},helpers:{}});
  const axes=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  try {
    const pool=system._leanEffects,family=pool.families.streak,{geometry,material}=family.mesh;
    assert.equal(material.side,THREE.DoubleSide);
    const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
    const end=uvY=>{
      const sum=new THREE.Vector3();let n=0;
      for(let i=0;i<p.count;i++)if(Math.abs(uv.getY(i)-uvY)<1e-6){sum.add(new THREE.Vector3().fromBufferAttribute(p,i));n++;}
      assert.ok(n);return sum.multiplyScalar(1/n);
    };
    for(let i=0;i<p.count;i++) assert.ok(Math.abs(p.getY(i))<1e-6,
      'streak geometry is a world-plane surface, independent of camera facing');
    const card=end(1).sub(end(0)).normalize();
    // The camera-facing width is perpendicular to the 3D axis. The card's
    // negative Z points down the shot, including a straight climb or dive.
    assert.ok(Math.abs(card.z+1)<1e-6);
    assert.match(material.vertexShader,/vec3\(cos\(aGp3\.z\) \* xzLen, aGp3\.y, sin\(aGp3\.z\) \* xzLen\)/);
    assert.match(material.vertexShader,/- axis \* \(position\.z \* len\)/);
    for(const [ax,az,ay=0] of [...axes,[0,0,1],[0,0,-1],[-1,1,.6],[1,-1,-.8]]) {
      // Motion differs from the supplied trail axis, as it does for propelled exhaust.
      const {slot}=system._spawnProjectileTrailStreak(10,0,20,1,.3,5,.6,'#88aaff',3,-2,ax,az,1,2,ay);
      const record=evaluateGpuRecord('streak',family.data,slot,pool.clock-pool.epoch);
      const dir=new THREE.Vector3(record.ax,record.ay,record.az).multiplyScalar(-card.z);
      const flat=Math.sqrt(1-ay*ay)/(Math.hypot(ax,az)||1);
      assert.ok(dir.distanceTo(new THREE.Vector3(ax*flat,ay,az*flat))<1e-5,
        `UV 0 to 1 (${dir.toArray()}) differs from supplied axis (${ax},${ay},${az})`);
    }
  } finally {system.destroy();}
});
