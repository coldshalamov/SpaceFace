import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';

export function freedFleet(root,kit,cans) {
  const crowd=at(root,new T.Group());
  function batch(g,m,n) {
    const b=at(crowd,new T.InstancedMesh(g,m,n));
    b.frustumCulled=false;
    return b;
  }
  const near=cans.map(b=>batch(b.geometry,b.material,40));
  // The same stamped hulls, one paint and no material maps beyond the leaders.
  const far=cans.length && batch(mergeGeometries(cans.map(b=>b.geometry)),
    new T.MeshLambertMaterial({color:0xbf7956,emissive:0x261511}),360);
  const lamps=batch(new T.OctahedronGeometry(.27),kit.white,400);
  const glow=batch(new T.PlaneGeometry(3,3),new T.MeshBasicMaterial({
    map:kit.map,color:0xffbb62,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }),400);
  const cone=batch(new T.ConeGeometry(.97,8,7,1,true).translate(0,-4,0).rotateZ(Math.PI/2),
    new T.ShaderMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`varying float light;
        void main(){
          vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.);
          vec3 n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
          light=uv.y*uv.y*abs(dot(normalize(v.xyz),n));
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader:`varying float light;
        void main(){gl_FragColor=vec4(1.,.79,.49,.32*light);}`,
    }),400);
  const pose=new T.Object3D();
  const groups=Array.from({length:40},(_,k)=>{
    const lead=k<4;
    const depth=lead ? -22+18*k : 100+285*(k*.618%1);
    const x=lead ? [-24,29,-43,57][k] : Math.sin(k*7.4)*(.4*depth+15);
    const y=lead ? [8,18,-3,29][k] : depth*(.15+.21*Math.cos(k*17));
    return {depth,x,y};
  });
  return (c,p,now,camera)=>{
    crowd.visible=!!c.lamps;
    if(!crowd.visible) return;
    for(let i=0;i<c.lamps;i++) {
      const k=Math.floor(i/10), group=groups[k], j=i%10;
      const t=Math.max(0,now-c.quiet-2-i/30);
      const a=i*2.4, spread=Math.sqrt(j)*3.7;
      const ascent=1-Math.exp(-t*.56);
      const travel=T.MathUtils.smoothstep(t,0,k<4?14:7);
      // All flights cross the same physical throat before they fan out.
      pose.position.set(
        group.x*ascent+spread*Math.cos(a)+2*Math.sin(t*.51+k),
        -81+(81+group.y)*ascent+spread*Math.sin(a)+1.5*Math.sin(t+i),
        T.MathUtils.lerp(-2520+38*Math.sin(k*4),p.z+group.depth,travel)+j*4);
      pose.rotation.set(.12*Math.cos(t+i),Math.PI/2+.31*Math.sin(k+t*.33),.62*(1-ascent)+.16*Math.sin(t+i),'YXZ');
      pose.scale.setScalar(i<40?1.22:1.6);
      pose.updateMatrix();
      if(i<40) for(const b of near) b.setMatrixAt(i,pose.matrix);
      else if(far) far.setMatrixAt(i-40,pose.matrix);
      pose.translateX(1.9*pose.scale.x);
      pose.translateY(.68*pose.scale.x);
      pose.updateMatrix();
      lamps.setMatrixAt(i,pose.matrix);
      cone.setMatrixAt(i,pose.matrix);
      pose.quaternion.copy(camera.quaternion);
      pose.updateMatrix();
      glow.setMatrixAt(i,pose.matrix);
    }
    for(const b of crowd.children) {
      b.count=Math.min(b.instanceMatrix.count,Math.max(0,c.lamps-(b===far?40:0)));
      b.instanceMatrix.needsUpdate=true;
    }
  };
}
