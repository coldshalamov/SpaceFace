import * as T from 'three';
import { vugLamps } from '../vugLamps.js';
import { VUG } from '../../../features/tare/vug.js';

// The roots of the high lamps go back into the wall. Move the foot in
// lamp space before projection, leaving the glass round as the head turns.
function rootInStone(mesh) {
  const root = new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3),3);
  mesh.geometry.setAttribute('rootOffset',root.setUsage(T.DynamicDrawUsage));
  mesh.material.vertexShader = 'attribute vec3 rootOffset;\n' + mesh.material.vertexShader
    .replace('#include <project_vertex>', `
      transformed += rootOffset * (1. - smoothstep(0.,.76,p.y/max(.01,n.w)));
      #include <project_vertex>
    `);
  return root;
}

export async function garden(scene, v) {
  const colony = await vugLamps(scene);
  const roots = colony.batches.map(rootInStone);
  const pose = new T.Object3D();
  const variants = new Map([[210,1],[213,2],[222,3],[224,4],[232,5],[245,6],[259,7],[260,8],[269,9]]);
  const order = v.lamps.map(l => {
    const dx = l.x-VUG.x, dz = -l.y+VUG.y;
    const wall = l.id < 210;
    const reach = wall ? 1.025/Math.hypot(dx/VUG.a,dz/VUG.b)-1 : 0;
    const shape = variants.get(l.id) ?? (l.id>=280 ? 8 : l.neck===4 ? 4 : 0);
    const size = wall ? .88+.055*l.neck : variants.has(l.id) ? 1 :
      T.MathUtils.clamp(l.h/(shape===8 ? .72 : 1.4),.55,1.36);
    return { l,shape,size,wall,dx:dx*reach/size,dz:dz*reach/size,distance2:0 };
  });
  function update(camera) {
    colony.begin();
    for (const slot of order) {
      const l = slot.l;
      slot.distance2 = (l.x-camera.x)**2 + (l.h-camera.y)**2 + (l.y+camera.z)**2;
    }
    order.sort((a,b) => a.distance2-b.distance2);
    let near = 0;
    for (const {l,shape,size,wall,dx,dz,distance2} of order) {
      if (-l.y < camera.z+2) continue;
      const far = distance2>22**2 || near>=48;
      if (!far) near++;
      const angle = Math.PI/2+l.yaw, c = Math.cos(angle), s = Math.sin(angle);
      pose.position.set(l.x,wall ? l.h-1.4*size : -.08,-l.y);
      pose.rotation.y = angle;
      pose.scale.setScalar(size);
      pose.updateMatrix();
      const batch = far ? 2 : 0;
      const i = colony.batches[batch].count;
      for (let j=batch;j<batch+2;j++) roots[j].setXYZ(i,c*dx-s*dz,0,s*dx+c*dz);
      const away = Math.cos(l.yaw-Math.atan2(l.y-v.me.y,l.x-v.me.x));
      const pitch = wall ? -.05-l.h*.024 : .06*(l.neck-2);
      colony.put(l.id,pose.matrix,shape,far,l.lit,pitch+.74*l.lean*(away<0 ? -1 : 1));
    }
    for (const root of roots) root.needsUpdate = true;
    colony.end();
  }
  return {
    update,
    visible(show) {
      for (const mesh of colony.batches) mesh.visible = show && mesh.count > 0;
    },
    dispose:colony.dispose,
  };
}
