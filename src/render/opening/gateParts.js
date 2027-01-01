import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const finishes=new WeakMap();
function steel(){
  const shader=new T.ShaderMaterial({
    ...T.ShaderLib.standard,uniforms:T.UniformsUtils.clone(T.ShaderLib.standard.uniforms),
    lights:true,fog:true,vertexColors:true,transparent:true,
  });
  shader.uniforms.metalness.value=.42;
  {
    shader.vertexShader='attribute vec3 finishData; varying vec3 wear; varying vec3 localP;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nwear=finishData;localP=position;');
    shader.fragmentShader='varying vec3 wear; varying vec3 localP;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec3 grain=fract(localP*vec3(71.,182.,59.));
        float grit=fract(dot(grain,grain.yzx+11.));
        roughnessFactor=clamp(wear.x+.16*grit,.08,1.);
        diffuseColor.rgb*=.84+.25*grit;
        diffuseColor.a=wear.y;
        if(wear.y<.3){
          float swipe=length(localP.xy*vec2(.63,1.)+vec2(.2,1.15));
          float arc=smoothstep(.47,.54,swipe)*(1.-smoothstep(1.48,1.66,swipe));
          diffuseColor.a*=1.+.61*grit-arc*(.94+.16*sin(swipe*180.));
        }`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        totalEmissiveRadiance+=wear.z*diffuseColor.rgb;`);
  };
  return shader;
}

export async function gatePart(wheel,name,y,z){
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/gate/'+name+'.glb');
  if(!finishes.has(wheel))finishes.set(wheel,steel());
  const metal=finishes.get(wheel);
  const parts={};
  for(const mesh of scene.children){
    parts[mesh.name]=mesh;
    mesh.material=metal;
    const g=mesh.geometry;
    g.setAttribute('finishData',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3));
    finish(mesh,.57,1,.089);
  }
  wheel.add(scene);
  scene.position.set(0,y,z);
  return parts;
}
export function finish(mesh,rough,alpha,heat){
  const f=mesh.geometry.attributes.finishData;
  for(let i=0;i<f.count;i++)f.setXYZ(i,rough,alpha,heat);
  f.needsUpdate=true;
}

export async function keeperBooth(wheel){
  const p=await gatePart(wheel,'booth',-39.78,7.62);
  const person=new T.MeshStandardMaterial({vertexColors:true,roughness:.86});
  for(const m of [p.face,p.reach,p.jacket])m.material=person;
  finish(p.pane,.12,.17,0);
  p.pane.renderOrder=2;
  finish(p.meter,.31,1,1.4);
  const room=p.room.geometry.attributes;
  for(let i=0;i<room.color.count;i++){
    const x=room.position.getX(i),y=room.position.getY(i),z=room.position.getZ(i);
    if(room.color.getX(i)>.72&&y>.77&&Math.abs(x)<.9 || (y>-.94&&x>-.92&&x<.02&&room.color.getZ(i)>.36)){
      room.finishData.setXYZ(i,.32,1,1.2);
    }else if(z>1.9)room.finishData.setX(i,.34);
  }
  const ease=T.MathUtils.smoothstep;
  return (age,drop)=>{
    const look=ease(age,8.9,10.2),reach=ease(age,12.7,13.95);
    const pull=ease(drop,0,.43);
    p.face.rotation.set(.32-.39*look+.12*reach,.07*Math.sin(age*.74)+reach*.49,-.09+.15*look);
    p.reach.rotation.z=-.098+.388*reach+.35*pull-.28*drop;
    p.reach.position.y=-1.122+.117*pull;
    p.pull.scale.y=1+.17*drop;
    const ticks=Math.max(0,age)*1.08;
    p.meter.rotation.x=-(Math.floor(ticks)+ease(ticks%1,.83,1))*Math.PI/5;
    for(let i=0;i<11;i++){
      const m=p['slat'+i];
      if(!m)continue;
      m.rotation.z=-.036*drop+.004*Math.sin(i);
      m.position.y=1.46-i*(.025+.26*drop);
      m.position.z=1.748+i*.008;
    }
  };
}

export async function gateLamps(wheel){
  const p=await gatePart(wheel,'lamps',-44,9.1);
  const strikes=new Float64Array(5).fill(Infinity);
  p.lens.renderOrder=1;
  const layers=[p.wicks,p.lens].map(mesh=>{
    const {position,finishData}=mesh.geometry.attributes;
    const row=position.count/5;
    const gain=Float32Array.from({length:position.count},(_,i)=>{
      const z=position.getZ(i);
      return mesh===p.wicks?1:.18+z*z*2.1;
    });
    return {finishData,row,gain};
  });
  return (n,now)=>{
    for(let i=0;i<5;i++){
      strikes[i]=i<n?Math.min(strikes[i],now):Infinity;
      const age=now-strikes[i];
      for(const [k,{finishData:f,row,gain}] of layers.entries()){
        const t=T.MathUtils.smoothstep(age,k?.098:0,k?.46:.067);
        for(let j=i*row;j<(i+1)*row;j++){
          f.setXYZ(j,k?.39-t*.26:.53,k?.41+t*.17:1,gain[j]*t*(k?2.86:7.8));
        }
        f.needsUpdate=true;
      }
    }
  };
}

export async function tollPlate(wheel){
  const {tariff}=await gatePart(wheel,'plate',-37.29,9.44);
  const {finishData,color}=tariff.geometry.attributes;
  for(let i=0;i<color.count;i++){
    if(color.getY(i)>.48)finishData.setXYZ(i,.43,1,.74);
  }
  return tariff;
}
