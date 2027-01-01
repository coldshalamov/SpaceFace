import * as T from 'three';
import { at } from '../well/kit.js';

export function customs(ship) {
  ship.updateMatrixWorld(true);
  const v=new T.Vector3(), color=new T.Color();
  ship.traverse(m=>{
    if (!m.isMesh || !/Hull|Mechanical/.test(m.material.name)) return;
    const g=m.geometry=m.geometry.clone(), a=g.attributes.position;
    const tint=new T.BufferAttribute(new Float32Array(a.count*3),3);
    const paint=m.material=m.material.clone();
    paint.vertexColors=true;
    paint.roughness=.84;
    for(let i=0;i<a.count;i++) {
      v.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld);
      const wing=Math.abs(v.z);
      color.setHex(v.x < -3.3 ? 0x54382e : wing>2.5 ? 0xffa031 : wing>1.4 ? 0x343f4b : 0xa54021);
      color.multiplyScalar(.77+.21*Math.cos(v.x*4+v.y*7));
      tint.setXYZ(i,color.r,color.g,color.b);
    }
    g.setAttribute('color',tint);
  });
}

// A hot throat and a taper of cooling gas. Coordinates are local to each drive.
export function drives(parent,kit) {
  const haze=at(parent,new T.InstancedMesh(new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:kit.map,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),96));
  haze.frustumCulled=false;
  haze.setColorAt(0,new T.Color());
  const pose=new T.Object3D(), color=new T.Color();
  const sight=new T.Vector3(), axis=new T.Vector3();
  return {
    begin(){ haze.count=0; },
    put(matrix,camera,x,y,z,size,power) {
      axis.set(0,0,1).transformDirection(matrix);
      sight.set(x,y,z).applyMatrix4(matrix).sub(camera.position).normalize();
      const flare=Math.max(0,-axis.dot(sight))**12;
      for(let k=0;k<4;k++) {
        const r=size*(k===0 ? .44 : .58+.19*k);
        pose.position.set(x,y,z+size*k*.31*power).applyMatrix4(matrix);
        pose.quaternion.copy(camera.quaternion);
        pose.scale.set(r*(k===1 ? 1+flare : 1),r,1);
        pose.updateMatrix();
        haze.setMatrixAt(haze.count,pose.matrix);
        const glow=power*(k===0 ? .68 : (.025+.29*flare)/k);
        haze.setColorAt(haze.count++,color.setRGB(4*glow,1.75*glow,.56*glow));
      }
    },
    finish(){
      haze.instanceMatrix.needsUpdate=true;
      if(haze.instanceColor) haze.instanceColor.needsUpdate=true;
    },
  };
}
