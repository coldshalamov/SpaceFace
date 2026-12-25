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
    // The vertex stage turns the card about +Y by this yaw; the loop below applies the same turn.
    assert.match(material.vertexShader,/float yaw = -aGp3\.z - 1\.5707963267948966;/);
    for(const [ax,az] of axes) {
      // Motion differs from the supplied trail axis, as it does for propelled exhaust.
      const {slot}=system._spawnProjectileTrailStreak(10,0,20,1,.3,5,.6,'#88aaff',3,-2,ax,az);
      const record=evaluateGpuRecord('streak',family.data,slot,pool.clock-pool.epoch);
      const yaw=-Math.atan2(record.az,record.ax)-Math.PI/2;
      const dir=card.clone().applyAxisAngle(new THREE.Vector3(0,1,0),yaw),len=Math.hypot(ax,az);
      assert.ok(Math.hypot(dir.x-ax/len,dir.z-az/len)<1e-5,
        `UV 0 to 1 (${dir.x},${dir.z}) differs from supplied axis (${ax/len},${az/len})`);
    }
  } finally {system.destroy();}
});
