import { keeperBooth } from '../gateParts.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';
import { at,mesh } from '../well/kit.js';

export async function tally(wheel,kit) {
  const box=(mat,x,y,z,width,height,depth)=>
    mesh(wheel,new T.BoxGeometry(width,height,depth),mat,x,y,z);
  const clerk=await keeperBooth(wheel);
  box(kit.iron,0,-42,6,17,9,3);
  box(kit.dark,0,-44,8,16,3.2,1);
  box(kit.trim,0,-37.9,8.2,9,.45,2);
  const socket=new T.CylinderGeometry(1.19,1.24,.65,16).rotateX(Math.PI/2);
  const back=at(wheel,new T.InstancedMesh(socket,kit.trim,5));
  const dome=new T.MeshPhysicalMaterial({color:0xab8150,map:kit.trim.map,roughness:.29,
    metalness:.16,transparent:true,opacity:.36,depthWrite:false,clearcoat:1});
  const lens=new T.SphereGeometry(.98,40,24).scale(1,1,.6);
  const glass=at(wheel,new T.InstancedMesh(lens,dome,5));
  const ribs=[new T.TorusGeometry(.98,.089,8,44)];
  for(let i=-3;i<=3;i++) {
    const x=i*.23,r=Math.sqrt(1-x*x);
    ribs.push(new T.TorusGeometry(r,.02,5,20,Math.PI).rotateY(Math.PI/2)
      .rotateX(Math.PI/2).translate(x,0,0).scale(1,1,.6));
  }
  const cage=at(wheel,new T.InstancedMesh(mergeGeometries(ribs),kit.iron,5));
  const coil=new T.CatmullRomCurve3(Array.from({length:53},(_,i)=>
    new T.Vector3((i-26)*.024,.17*Math.sin(i),.19+.084*Math.cos(i))));
  const hot=new T.MeshBasicMaterial({color:new T.Color(4,1.64,.38)});
  const filaments=at(wheel,new T.InstancedMesh(new T.TubeGeometry(coil,64,.058,6),hot,5));
  filaments.frustumCulled=false;
  const crack=new T.CatmullRomCurve3([[-.68,.63,.23],[-.38,.27,.55],[-.41,.09,.58],
    [-.05,-.14,.62],[.14,-.63,.49],[.32,-.86,.26]].map(v=>new T.Vector3(...v)));
  mesh(wheel,new T.TubeGeometry(crack,18,.026,4),kit.dark,3,-44,9.1);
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
  const pose=new T.Matrix4(),color=new T.Color();
  for(let i=0;i<5;i++) {
    back.setMatrixAt(i,pose.makeTranslation((i-2)*3,-44,8.7));
    pose.makeTranslation((i-2)*3,-44,9.1);
    glass.setMatrixAt(i,pose);
    cage.setMatrixAt(i,pose);
    filaments.setMatrixAt(i,pose);
    glass.setColorAt(i,color);
  }
  return (s,now)=>{
    const age=now-(s.arrival??now);
    const drop=T.MathUtils.smoothstep(now-(s.blind??now),0,.41);
    clerk(age,drop);
    const n=s.load===2 ? Math.min(s.count.lamps,1+Math.floor(age*1.2)) : s.count.lamps;
    for(let i=0;i<5;i++) {
      color.setHex(i<n ? 0xffbf58 : 0x181e22);
      if(i<n) color.multiplyScalar(3);
      glass.setColorAt(i,color);
    }
    filaments.count=n;
    glass.instanceColor.needsUpdate=true;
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
