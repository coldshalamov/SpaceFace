import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';

import { escapeFleet } from '../escapeFleet.js';

export async function freedFleet(root,kit,cans) {
  const crowd=at(root,new T.Group());
  function batch(g,m,n) {
    const b=at(crowd,new T.InstancedMesh(g,m,n));
    b.frustumCulled=false;
    return b;
  }
  const fleet=await escapeFleet(crowd,kit);
  // The same stamped hulls, one paint and no material maps beyond the leaders.
  const far=cans.length && batch(mergeGeometries(cans.map(b=>b.geometry)),
    new T.MeshLambertMaterial({color:0x312f32,emissive:0x070607}),360);
  const lamps=batch(new T.OctahedronGeometry(.27),kit.white,400);
  const glow=batch(new T.PlaneGeometry(3,3),new T.MeshBasicMaterial({
    map:kit.map,color:0xffbb62,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }),400);
  const tint=new T.Color();
  for(let i=0;i<400;i++) {
    tint.setScalar(i<40?1:.44+.52*(i*.618%1));
    lamps.setColorAt(i,tint);
    glow.setColorAt(i,tint);
  }
  const cone=batch(new T.ConeGeometry(.97,8,7,1,true).translate(0,-4,0).rotateZ(Math.PI/2),
    new T.ShaderMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`varying float light;
        void main(){
          vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
          vec3 n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
          light=(gl_InstanceID<40?1.:.333)*uv.y*uv.y*abs(dot(normalize(v.xyz),n));
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader:`varying float light;
        void main(){gl_FragColor=vec4(1.,.79,.49,.32*light);}`,
    }),400);
  const pose=new T.Object3D();
  const groups=Array.from({length:40},(_,k)=>{
    const lead=k<4;
    const depth=lead ? 4+14*k : 48+13.7*k+9*Math.sin(k*5);
    const x=lead ? [-16,21,-24,28][k] : 8*Math.sin(k*.31)+6*Math.cos(k*4.2);
    const y=lead ? [8,18,-3,29][k] : 13-depth*.148+5*Math.cos(k*.65);
    return {depth,x,y};
  });
  const draw=(c,p,now,camera)=>{
    const elapsed=c.tow ? now-c.tow.start : 0;
    crowd.visible=!!c.lamps && elapsed<10;
    if(!crowd.visible) return;
    fleet.begin(camera);
    for(let i=0;i<c.lamps;i++) {
      const k=Math.floor(i/10), group=groups[k], j=i%10;
      const t=Math.max(0,now-c.quiet-2-i/30);
      const a=i*2.4, spread=Math.sqrt(j)*3.7;
      const ascent=1-Math.exp(-t*.48);
      const fray=T.MathUtils.smoothstep(t,1,11);
      const travel=T.MathUtils.smoothstep(t,0,k<4?14:7);
      // All flights cross the same physical throat before they fan out.
      pose.position.set(
        group.x*fray+spread*(.38+.62*fray)*Math.cos(a)+2*Math.sin(t*.51+k),
        -81+(81+group.y)*ascent+spread*Math.sin(a)+1.5*Math.sin(t+i),
        T.MathUtils.lerp(-2520+38*Math.sin(k*4),(c.tow ? c.tow.origin-8*elapsed : p.z)+group.depth,travel)+j*4);
      pose.rotation.set(.12*Math.cos(t+i),Math.PI/2+.31*Math.sin(k+t*.33),.62*(1-ascent)+.16*Math.sin(t+i),'YXZ');
      if(i===0) pose.rotation.y+=1.56*T.MathUtils.smoothstep(elapsed,.4,1.6);
      pose.scale.setScalar(i<40?1.22:.54+.51*(i*.37%1));
      pose.updateMatrix();
      if(i<40) fleet.put(i,pose.matrix);
      else if(far) far.setMatrixAt(i-40,pose.matrix);
      pose.translateX(1.9*pose.scale.x);
      pose.translateY(.68*pose.scale.x);
      pose.updateMatrix();
      if(i>=40) {
        pose.scale.setScalar(1.13+.27*Math.sin(i));
        pose.updateMatrix();
      }
      lamps.setMatrixAt(i,pose.matrix);
      cone.setMatrixAt(i,pose.matrix);
      pose.quaternion.copy(camera.quaternion);
      pose.updateMatrix();
      glow.setMatrixAt(i,pose.matrix);
    }
    fleet.end();
    for(const b of crowd.children) {
      if(!b.isInstancedMesh) continue;
      b.count=Math.min(b.instanceMatrix.count,Math.max(0,c.lamps-(b===far?40:0)));
      b.instanceMatrix.needsUpdate=true;
    }
  };
  return Object.assign(draw,{dispose:fleet.dispose});
}
