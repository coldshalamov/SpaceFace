import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../../masslineCableSurface.js';
import { at } from './kit.js';

export function restraints(root) {
  const steel = new T.MeshStandardMaterial({ metalness: .64, roughness: .43 });
  function pool(g, m, count) {
    const batch = at(root, new T.InstancedMesh(g, m, count));
    batch.frustumCulled = false;
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    return batch;
  }
  const wire = pool(new T.CylinderGeometry(1, 1, 1, 5, 1, true), steel, 2700);
  const casting = mergeGeometries([
    new T.TorusGeometry(.82, .31, 6, 14),
    new T.BoxGeometry(1.54, 1, 1.48).translate(0, 1.12, 0),
    new T.CylinderGeometry(.62, .62, 2.4, 8).rotateX(Math.PI/2),
    new T.CylinderGeometry(.61, .84, 1.6, 9).translate(0, 2, 0),
  ]);
  const clamp = pool(casting, steel, 14);
  const collar = pool(new T.CylinderGeometry(.76, .76, .29, 9), new T.MeshBasicMaterial(), 14);
  const flakes = pool(new T.IcosahedronGeometry(1, 0), new T.MeshBasicMaterial({ color: 0xbf6131 }), 180);
  const batches = [wire, clamp, collar, flakes];
  const pose = new T.Object3D(), up = new T.Vector3(0,1,0), axis = new T.Vector3();
  const from = new T.Vector3(), to = new T.Vector3(), tint = new T.Color();
  const curve = createMasslineCenterline(64);
  const stays = new Map();
  function put(batch, color) {
    if (batch.count >= batch.instanceMatrix.count) return;
    pose.updateMatrix();
    if (color) batch.setColorAt(batch.count, color);
    batch.setMatrixAt(batch.count++, pose.matrix);
  }
  function span(a, b, age, release, end, time) {
    const dx = b.x-a.x, dz = b.z-a.z, d = Math.hypot(dx,dz);
    if (d < 1) return;
    const load = T.MathUtils.smoothstep(age, .03, .39);
    const split = Math.min(1, release*7);
    const recoil = Math.max(0, release-.1)*1.9;
    const n = Math.min(64, Math.max(12, Math.ceil(d/3)));
    writeMasslineCenterline(curve, { ax:a.x, az:a.z, dx, dz, segments:n, px:-dz/d, pz:dx/d, slackBow:0 });
    axis.set(dx/d, 0, dz/d);
    pose.quaternion.setFromUnitVectors(up, axis);
    pose.scale.setScalar(1);
    pose.position.set(a.x, 2, a.z).addScaledVector(axis, end ? 2.6 : 0);
    put(clamp, tint.setHex(0xada498));
    pose.position.addScaledVector(axis, 1.8);
    put(collar, tint.setRGB(.28+2.4*load, .14+.28*load, .05));
    const burst = release || age-.28;
    if (burst > 0 && burst < .48) for (let i=0; i<12; i++) {
      const r = burst*(5+i);
      pose.position.set(a.x+r*Math.sin(i*8), 2+r*.65-30*burst**2, a.z+r*Math.cos(i*8)).addScaledVector(axis, 4);
      pose.scale.setScalar(.19*(1-burst/.48));
      put(flakes);
    }
    for (let j=0; j<3; j++) {
      tint.setHex([0xd5cabb,0x887f74,0xaea6a1][j]);
      for (let i=0; i<=n; i++) {
        const u = i/n, bow = 4*u*(1-u);
        const phase = i*.97+j*2.094;
        const loose = Math.max(0,1-i/6)*split;
        const r = .28 + 3.8*loose + (j===1 && i===4 ? .61 : 0);
        const side = r*Math.cos(phase) + bow*load*.16*Math.sin(time*54-i*.61);
        const sag = bow*Math.min(15,d*.14)*(1-.98*load);
        const shift = recoil*(1-u);
        to.set(curve.x[i]+dx*shift-side*dz/d, 2+r*Math.sin(phase)-sag-6*shift, curve.z[i]+dz*shift+side*dx/d);
        if (i) {
          axis.subVectors(to,from);
          const width = i===3 || i===6 ? .42 : .265;
          pose.scale.set(width, axis.length()+.16, width);
          pose.position.lerpVectors(from,to,.5);
          pose.quaternion.setFromUnitVectors(up,axis.normalize());
          put(wire,tint);
        }
        from.copy(to);
      }
    }
  }
  return (site, now, time) => {
    for (const batch of batches) batch.count = 0;
    for (const g of site.guards) if (g.tied && !g.broken && (!stays.has(g) || stays.get(g).end != null)) stays.set(g,{ start:now });
    for (const [g, state] of stays) {
      if (!g.tied || g.broken) state.end ??= now;
      const release = now-(state.end ?? now);
      if (release > .53 || site.hall) { stays.delete(g); continue; }
      span(site.pilot.pos,g.pos,now-state.start,release,true,time);
      span(g.pos,g.eye,now-state.start,release,false,time);
    }
    if (site.returning && !site.hall) span(site.pilot.pos,{x:70,z:-300},1,0,true,time);
    for (const batch of batches) {
      batch.visible = batch.count > 0;
      if (!batch.visible) continue;
      batch.instanceMatrix.clearUpdateRanges();
      batch.instanceMatrix.addUpdateRange(0,batch.count*16);
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  };
}
