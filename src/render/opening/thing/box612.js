import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const path='./assets/opening/612/';

// Use Three's standard lighting and shadow chunks, including the room's fog.
// The packed mill sheet holds cavity, roughness and exposed substrate.
function skin(maps,state,pane=false,lamp=false) {
  const [oxide,mill,hammer]=maps;
  const uniforms=T.UniformsUtils.clone(T.ShaderLib.standard.uniforms);
  Object.assign(uniforms,state,{mill:{value:mill},map:{value:oxide},normalMap:{value:hammer}});
  uniforms.normalScale.value.set(.51,-.51);
  uniforms.metalness.value=pane?.14:.51;
  const shader=T.ShaderLib.standard;
  const material=new T.ShaderMaterial({
    lights:true,fog:true,vertexColors:true,uniforms,transparent:pane,depthWrite:!pane,
    side:T.DoubleSide,forceSinglePass:true,
    defines:{PORT:pane?1:0,HEADLAMP:lamp?1:0},
    vertexShader:'varying vec3 casting;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncasting=position;'),
    fragmentShader:`
      varying vec3 casting;
      uniform sampler2D mill;
      uniform float ice, loose, gain, pool, breath;
    `+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      // A split shackle slips out of the open jaws at release.
      if(loose>.5 && casting.z>1.33 && casting.x>1.39 && vColor.b>.37)discard;
      vec3 wear=texture2D(mill,vMapUv).rgb;
      vec3 q=abs(casting);
      float lip=min(abs(q.y-.58),abs(q.z-.99));
      float joint=min(abs(casting.x+.17),abs(casting.x+1.92));
      float rim=1.-smoothstep(.012,.118,min(joint,lip));
      #if PORT == 1
        vec2 halfSize=casting.x>0.?vec2(.687,.227):vec2(.512,.205);
        vec2 edge=halfSize-abs(casting.zy-vec2(0.,casting.x>0.?.164:.194));
        rim=1.-smoothstep(.0,.246,min(edge.x,edge.y));
      #endif
      float chipped=smoothstep(.42,.97,wear.b+rim*.48);
      float rime=smoothstep(.63,.92,ice*(.72+.44*rim+wear.b*.32+wear.g*.14));
      float roughnessFactor=mix(wear.g,.88,rime);
      vec3 paint=diffuseColor.rgb;
      paint=mix(paint,vec3(.27,.205,.15),chipped*.81);
      paint*=wear.r*(1.-.32*rim);
      #if PORT == 1
        diffuseColor.a=.18+.68*rime;
        roughnessFactor=.14+.64*rime;
      #endif
      diffuseColor.rgb=mix(paint,vec3(.53,.65,.69)*wear.r,rime);
    `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      totalEmissiveRadiance+=diffuseColor.rgb*gain;
      #if PORT == 1
        if(casting.x<0. && breath>=0.){
          vec2 p=(casting.zy-vec2(0.,.194))*vec2(2.58,2.44);
          float pulse=1.-exp(-.85*breath);
          float beat=.5+.5*cos(18.*pulse);
          totalEmissiveRadiance+=vec3(.009,.19,.68)*beat*
            exp(-8.*length(p-vec2(.28*sin(pulse*7.),.03)));
          diffuseColor.a=max(diffuseColor.a,.72);
        }
      #else
        // The nineteen inset counters disappear in order, right to left.
        if(breath>=0. && casting.x< -2.2 && abs(casting.y+.042)<.018 && q.z<.405){
          float units=19.*(1.-smoothstep(0.,3.13,breath));
          float lit=step(floor(casting.z/.043+9.5)+1.,floor(units));
          diffuseColor.rgb*=.08+lit;
          totalEmissiveRadiance=lit*vec3(1.3,.47,.083);
        }
      #endif
      #if HEADLAMP == 1
        float bulb=step(.373,vColor.r)*step(.3,vColor.g)*step(.03,casting.x);
        totalEmissiveRadiance+=vec3(1.,.72,.32)*pool*(1.-loose)*bulb;
      #endif`),
  });
  material.map=oxide;
  material.normalMap=hammer;
  material.normalMapType=T.TangentSpaceNormalMap;
  return material;
}

export async function box612({far=false,nose=false,twin=false,side=false,numbered=true}={}) {
  const loader=new GLTFLoader(),images=new T.TextureLoader();
  const [{scene:root},...maps]=await Promise.all([
    loader.loadAsync(path+(far?'far.glb':'box.glb')),
    ...['oxide','mill','hammer'].map(name=>images.loadAsync(path+name+'.webp')),
  ]);
  if(nose||twin||side){
    const {scene}=await loader.loadAsync(path+'swaps.glb');
    for(const [use,key,part] of [[nose,'MOTION_DRONE_DRUM','Bit'],[twin,'Lamp','Pair'],[side,'Air','Tanks']]){
      const replacement=scene.getObjectByName(part);
      if(use){
        const mesh=root.getObjectByName(key);
        mesh.geometry.dispose();
        mesh.geometry=replacement.geometry;
      }else replacement.geometry.dispose();
      replacement.material.dispose();
    }
  }
  for(const t of maps){
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.flipY=false;
    t.anisotropy=4;
  }
  maps[0].colorSpace=T.SRGBColorSpace;
  const state={breath:{value:-1},ice:{value:0},loose:{value:0},gain:{value:.095},pool:{value:2.1}};
  const metal=skin(maps,state),glass=skin(maps,state,true),bulb=skin(maps,state,false,true);
  const lamp=root.getObjectByName('Lamp'),drum=root.getObjectByName('MOTION_DRONE_DRUM');
  const hoses=root.getObjectByName('Hoses');
  for(const m of root.children){
    m.material.dispose();
    m.material=m===lamp?bulb:m.name==='Pane'?glass:metal;
  }
  // Bake the chosen stationary kit into a single draw before rehearsal.
  const hull=root.getObjectByName('Hull'),mark=root.getObjectByName('Mark'),air=root.getObjectByName('Air');
  const fixed=numbered?[hull,air,mark]:[hull,air];
  const joined=mergeGeometries(fixed.map(m=>m.geometry));
  for(const m of [hull,air,mark])m.geometry.dispose();
  root.remove(air,mark);
  hull.geometry=joined;
  return {
    root,lamp,drum,
    condition(frost=0,cut=false,breath=-1){
      state.breath.value=breath;
      state.ice.value=T.MathUtils.clamp(frost,0,1);
      state.loose.value=cut?1:0;
    },
    light(fill,beam=2.1){
      state.gain.value=fill;
      state.pool.value=beam;
    },
    update(time,pressure=0,tilt=0,drilling=false){
      lamp.rotation.z=T.MathUtils.clamp(tilt,-1,1)*Math.PI/6;
      drum.rotation.x=drilling?time*7:0;
      // The two ends of the loop stay on their ferrules.
      hoses.quaternion.setFromAxisAngle(axis,(.095+.11*pressure)*Math.sin(time*3.4));
    },
    dispose(){
      root.removeFromParent();
      for(const m of root.children)m.geometry.dispose();
      for(const item of [metal,glass,bulb,...maps])item.dispose();
    },
  };
}
const axis=new T.Vector3(.883,-.191,.406).normalize();
