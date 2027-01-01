import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../../masslineCableSurface.js';
import { at } from './kit.js';

export function restraints(root) {
  const steel = new T.MeshStandardMaterial({ metalness: .64, roughness: .43 });
  function pool(g, m, count, coloured = true) {
    const batch = at(root, new T.InstancedMesh(g, m, count));
    // Rehearse the same instance-colour variant used by the first catch.
    if (coloured) {
      batch.setColorAt(0,new T.Color());
      batch.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    batch.count = 0;
    batch.visible = false;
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
  const collar = pool(new T.CylinderGeometry(.76, .76, .29, 9), new T.MeshBasicMaterial(), 64);
  const flakes = pool(new T.IcosahedronGeometry(1, 0), new T.MeshBasicMaterial({ color: 0xbf6131 }), 180, false);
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
  function castBack(site, age, time) {
    const pilot = site.pilot.pos;
    const rise = T.MathUtils.smoothstep(age,0,.42);
    const flight = T.MathUtils.smoothstep(age,.5,.81);
    const taut = T.MathUtils.smoothstep(age,.81,.94);
    axis.set(pilot.x-70, 0, pilot.z+300).normalize();
    const y = -10+rise*21;
    from.set(70,-10,-300);
    for (let i=1; i<=26; i++) {
      const u = i/26;
      const travel = flight*u;
      const sag = 4*u*(1-u)*(1-taut)*flight*13;
      to.set(70+(pilot.x-70)*travel, -10+(y+10)*u+(2-y)*travel-sag,
        -300+(pilot.z+300)*travel);
      axis.subVectors(to,from);
      const len = axis.length();
      if (len > .001) {
        pose.position.lerpVectors(from,to,.5);
        pose.quaternion.setFromUnitVectors(up,axis.normalize());
        pose.scale.set(.89,len/.29+.24,.89);
        put(collar,tint.setRGB(2.6+taut, .21+.3*taut, .018));
        pose.scale.set(.97,.64,.97);
        put(wire,tint.setHex(0x592916));
      }
      from.copy(to);
    }
    axis.set(pilot.x-70,0,pilot.z+300).normalize();
    pose.quaternion.setFromUnitVectors(up,axis);
    pose.position.copy(to);
    pose.scale.setScalar(2.4);
    put(clamp,tint.setHex(0xf1ad77));
    pose.position.addScaledVector(axis,2.6);
    put(collar,tint.setRGB(4,1+.21*Math.sin(time*37),.07));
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
    if (site.recall && !site.hall) castBack(site,now-site.recall.at,time);
    for (const batch of batches) {
      batch.visible = batch.count > 0;
      if (!batch.visible) continue;
      batch.instanceMatrix.clearUpdateRanges();
      batch.instanceMatrix.addUpdateRange(0,batch.count*16);
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) {
        batch.instanceColor.clearUpdateRanges();
        batch.instanceColor.addUpdateRange(0,batch.count*3);
        batch.instanceColor.needsUpdate = true;
      }
    }
  };
}
