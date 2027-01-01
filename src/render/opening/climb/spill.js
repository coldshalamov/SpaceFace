import * as T from 'three';
import { at } from '../well/kit.js';

// Trace the exposed lips of the actual torn plates in local coordinates.
export function spill(lane,kit,halves) {
  const heat=halves.map(h=>{
    const source=h.children[0].geometry;
    const pos=source.attributes.position;
    const indices=[];
    for(let i=0;i<source.index.count;i+=3) {
      const a=source.index.getX(i), b=source.index.getX(i+1), c=source.index.getX(i+2);
      if(Math.max(Math.abs(pos.getZ(a)),Math.abs(pos.getZ(b)),Math.abs(pos.getZ(c)))<1.45)
        indices.push(a,b,c);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',pos);
    g.setIndex(indices);
    const m=at(lane,new T.InstancedMesh(g,new T.ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
      blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:`varying vec3 q; varying float burn;
        void main(){q=position;burn=instanceColor.r;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(q,1.);}`,
      fragmentShader:`varying vec3 q; varying float burn;
        void main(){float h=burn*(.6+.4*sin(q.x*4.+q.y*3.))*exp(-abs(q.z)*2.);
          gl_FragColor=vec4(5.,.53+.67*h,.042,h);}`,
    }),5));
    m.setColorAt(0,new T.Color());
    m.frustumCulled=false;
    return m;
  });
  const cloud=at(lane,new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,map:kit.map,
  }),240));
  cloud.frustumCulled=false;
  const pose=new T.Object3D(), tint=new T.Color();
  cloud.setColorAt(0,tint);
  return {
    begin(){ cloud.count=0; for(const m of heat) m.count=0; },
    rim(i,matrix,t){
      if(t<=0 || t>4) return;
      const m=heat[i];
      m.setMatrixAt(m.count,matrix);
      m.setColorAt(m.count++,tint.setScalar(Math.exp(-t*.85)));
    },
    dust(b,t,camera,spots){
      if(t<=0 || t>=7) return;
      for(let i=0;i<48;i++) {
        const age=t-i/27;
        if(age<=0) continue;
        const side=Math.sign(b.x);
        pose.position.set(b.x-side*age*(5+9*(i*.618%1)),Math.sin(i*7)*(3+age*2),b.z+Math.cos(i*3)*9-age*6);
        pose.quaternion.copy(camera.quaternion);
        pose.scale.setScalar(5+age*7);
        pose.updateMatrix();
        const f=(1-t/7)/(1+age);
        let lit=0;
        for(const s of spots) {
          const d=pose.position.distanceTo(s.target.position);
          lit+=Math.max(0,1-d/19)*s.intensity/22000;
        }
        cloud.setMatrixAt(cloud.count,pose.matrix);
        cloud.setColorAt(cloud.count++,tint.setRGB(f*(.58+lit),f*(.26+lit),f*(.09+lit)));
      }
    },
    finish(){
      for(const m of [...heat,cloud]) m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true;
    },
  };
}
