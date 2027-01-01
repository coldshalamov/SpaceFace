import { keeperBooth, gateLamps, tollPlate } from '../gateParts.js';
import * as T from 'three';
import { at,mesh } from '../well/kit.js';

export async function tally(wheel,kit) {
  const box=(mat,x,y,z,width,height,depth)=>
    mesh(wheel,new T.BoxGeometry(width,height,depth),mat,x,y,z);
  const clerk=await keeperBooth(wheel);
  box(kit.iron,0,-42,6,17,9,3);
  box(kit.dark,0,-44,8,16,3.2,1);
  const notice=at(wheel,new T.Group(),0,1.75,0);
  await tollPlate(notice);
  const light=await gateLamps(wheel);
  const grains=new T.BufferGeometry();
  const xyz=new T.BufferAttribute(new Float32Array(720*3),3);
  grains.setAttribute('position',xyz);
  const sparks=at(wheel,new T.Points(grains,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      gl_PointSize=clamp(122./-p.z,1.6,6.);
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`void main(){
      float d=length(gl_PointCoord-.5)*4.2;
      float core=1.-smoothstep(.55,1.05,d);
      float halo=exp(-2.2*d*d)*.34;
      gl_FragColor=vec4(.01,.24,1.32,.47*(core+halo));
    }`
  })));
  sparks.frustumCulled=false;
  return (s,now)=>{
    const age=now-(s.arrival??now);
    const drop=T.MathUtils.smoothstep(now-(s.blind??now),0,.41);
    clerk(age,drop);
    const n=s.load===2 ? Math.min(s.count.lamps,1+Math.floor(age*1.2)) : s.count.lamps;
    light(n,now);
    sparks.visible=!!s.arrival && !s.blind;
    if(!sparks.visible) return;
    const fan=T.MathUtils.smoothstep(age,2,3.35)*(1-T.MathUtils.smoothstep(age,4,5.3));
    for(let i=0;i<720;i++) {
      const seed=Math.sin(i*481.23)*4231.4, u=seed-Math.floor(seed);
      const a=i*2.39996+age*1.16;
      const phase=age-1.65*u;
      const land=T.MathUtils.smoothstep(phase,6.4,8.2);
      const appeal=T.MathUtils.smoothstep(phase,10.6,12.1);
      const radius=T.MathUtils.lerp(3+fan*34,.79*Math.sqrt(u),land);
      const bend=4*land*(1-land);
      xyz.setXYZ(i,radius*Math.cos(a)+bend*Math.sin(phase*5)*1.3+.07*Math.sin(age*9+i),
        radius*Math.sin(a)-44*land+4*appeal,2+7.92*land+.14*Math.sin(i+now*4));
    }
    xyz.needsUpdate=true;
  };
}
