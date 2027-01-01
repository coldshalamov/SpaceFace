import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mesh } from '../well/kit.js';

// Cut the web and both flanges on the same irregular line. Duplicate
// vertices of a crease must travel together when the beam buckles.
export function runner(parent,kit) {
  const stock=mergeGeometries([
    ...[-1,1].map(side=>new T.BoxGeometry(18,.23,1.88,36,2,16).translate(0,side*.82,0)),
    new T.BoxGeometry(18,1.42,.24,36,14,2)
  ]);
  const steel=kit.trim.clone();
  steel.color.setHex(0x706156);
  const beam=mesh(parent,stock,steel);
  const p=stock.attributes.position, bent=p.clone();
  const heat=new T.BufferAttribute(new Float32Array(p.count*3),3);
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const tip=Math.abs(x)/9;
    const tear=Math.sin(37*y+21*z)+.55*Math.cos(53*z-13*y);
    const split=tip**16;
    const curl=Math.max(0,(x-3)/6);
    bent.setXYZ(i,x-.64*split*tear-curl*curl*1.3,
      y+tip*tip*1.24+curl*curl*2.6+.33*tear*split,
      z+x*tip*.11+curl*y+.47*split*tear);
    const edge=tip**32*(.79+.26*tear);
    heat.setXYZ(i,edge,edge*.21,edge*.024);
  }
  stock.morphAttributes.position=[bent];
  beam.updateMorphTargets();
  const hot=new T.MeshBasicMaterial({vertexColors:true,blending:T.AdditiveBlending,
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  stock.setAttribute('color',heat);
  const cracks=mesh(parent,stock,hot);
  return t=>{
    const f=T.MathUtils.smoothstep(t,0,.24);
    cracks.visible=t>=0 && t<4;
    beam.morphTargetInfluences[0]=cracks.morphTargetInfluences[0]=f;
    hot.color.setScalar(4*(1-T.MathUtils.smoothstep(t,0,4))**3);
  };
}
