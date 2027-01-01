import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';
import { concrete } from './haulLight.js';
import { stock, lights } from './stock.js';

export const floor = -2.2;

export function join(parts) {
  const pieces=parts.map(m=>{
    m.updateMatrix();
    return m.geometry.clone().applyMatrix4(m.matrix);
  });
  const g=mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return g;
}

// Both shifts occupy the same excavation. Cut the broken collar only after the fall.
export function quarry(root,kit,s,broken) {
  const ground=new T.Shape();
  ground.moveTo(-76,-62);
  ground.lineTo(-76,55);
  ground.lineTo(-15,55);
  ground.lineTo(-15,97);
  ground.lineTo(15,97);
  ground.lineTo(15,55);
  ground.lineTo(76,55);
  ground.lineTo(76,-62);
  ground.closePath();
  if(broken){
    const hole=new T.Path();
    for(let j=0;j<36;j++){
      const u=j*Math.PI/18,r=6.2+Math.sin(j*21)*.79;
      const x=6+Math.cos(u)*r,y=-49+Math.sin(u)*r;
      if(!j)hole.moveTo(x,y);
      else hole.lineTo(x,y);
    }
    hole.closePath();
    ground.holes.push(hole);
  }
  const engine=new T.Vector4();
  const wet=new T.ShaderMaterial({
    uniforms:{rockColor:{value:kit.rock.map},rockHeight:{value:kit.rock.normalMap},
      engine:{value:engine},broken:{value:broken}},
    vertexShader:`
      varying vec3 yard;
      void main(){
        yard=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(yard,1.);
      }`,
    fragmentShader:`
      varying vec3 yard;
      uniform sampler2D rockColor,rockHeight;
      uniform vec4 engine;
      uniform bool broken;
      ${concrete}
      void main(){
        vec3 eye=normalize(cameraPosition-yard);
        vec2 bay=mod(yard.xz+vec2(7.,40.),vec2(14.,32.))-vec2(7.,16.);
        vec3 base=roadway(yard,bay.x,fwidth(yard.xz)*.027,eye,vec3(.17,.13,.09));
        vec2 delta=yard.xz-engine.xz;
        vec3 tint=broken?vec3(.11,.38,1.):vec3(1.,.62,.28);
        float pool=1./(1.+dot(delta,delta)*.033);
        float sodium=1./(1.+dot(bay,bay)*.086);
        vec3 light=vec3(.42,.34,.27)+tint*pool*engine.w*4.+vec3(2.,1.13,.51)*sodium;
        // Contact under the tub and the narrow shadow thrown by the number post.
        float grit=texture2D(rockHeight,yard.xz*.63).g;
        vec2 local=bay;
        if(yard.z< -40.)local.x=mod(yard.x,14.)-7.;
        vec2 tub=(local+vec2(5.2,3.4))/vec2(2.62,1.72);
        float shade=smoothstep(.56,1.3,dot(tub,tub)+.18*grit);
        float post=abs(local.x+6.+.4*(local.y+5.5));
        float stripe=(1.-smoothstep(.12,.62,post))*(1.-smoothstep(1.2,2.6,abs(local.y+6.6)));
        light*=mix(.29,1.,shade)*(1.-.74*stripe);
        gl_FragColor=vec4(base*light*(.71+.64*grit),1.);
      }`
  });
  const deck=at(root,new T.Mesh(new T.ShapeGeometry(ground),wet),0,floor-.025,-70);
  deck.rotation.x=-Math.PI/2;
  const steel=stock(root,kit.iron), lamps=[];
  for(let z=-19;z>=-125;z-=17){
    steel.box(0,0,15,z,153,1.5,.78);
    steel.box(0,0,14.21,z,153,.18,1.42);
    for(const x of [-70,-42,-14,14,42,70]){
      steel.box(0,x,13.77,z,4.32,.63,1.45);
      lamps.push([x,13.4,z,3.85,.19,1.08]);
    }
  }
  // Low service run over the working row, with chains hung from the crosshead.
  const pipe=at(root,new T.InstancedMesh(new T.CylinderGeometry(1,1,1,14),kit.iron,64));
  const chain=at(root,new T.InstancedMesh(new T.TorusGeometry(.15,.041,5,10),kit.iron,256));
  const drop=at(root,new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshBasicMaterial({color:0xffdb98}),18));
  drop.frustumCulled=false;
  pipe.count=chain.count=0;
  const frame=new T.Object3D();
  function set(mesh,x,y,z,w,h,d,rx,ry=0){
    frame.position.set(x,y,z);
    frame.rotation.set(rx,ry,0);
    frame.scale.set(w,h,d);
    frame.updateMatrix();
    mesh.setMatrixAt(mesh.count++,frame.matrix);
  }
  for(const x of [-9,-7.9,7.9,9]){
    set(pipe,x,10,-71,.39,112,.39,Math.PI/2);
    for(let z=-18;z>=-120;z-=9)set(pipe,x,10,z,.49,.27,.49,Math.PI/2);
  }
  for(let i=-4;i<=4;i++){
    const x=i*14;
    steel.box(1,x,10.58,-22,14,.74,.7);
    for(const side of [-1,1]){
      for(let j=0;j<13;j++)set(chain,x+side*1.72,10.12-j*.27,-22,1,1.36,1,0,j%2*1.39);
    }
    steel.box(2,x,6.63,-22,4.16,.42,1.21);
    lamps.push([x,6.37,-22,3.77,.18,.9]);
  }
  steel.finish();
  lights(root,0xffb759,lamps);
  const wall=at(root,new T.InstancedMesh(s.lumps[7].geometry,s.lumps[7].material,44));
  const pose=new T.Object3D();
  wall.count=0;
  for(const side of [-1,1]){
    for(let i=0;i<11;i++){
      pose.position.set(side*78,7,-15-i*11);
      pose.rotation.set(0,side*Math.PI/2,.12*Math.sin(i));
      pose.scale.set(3.7,7,3);
      pose.updateMatrix();
      wall.setMatrixAt(wall.count++,pose.matrix);
    }
    for(let i=0;i<5;i++){
      pose.position.set(side*(23+i*13),7,-131);
      pose.rotation.set(0,Math.PI,.09*Math.cos(i));
      pose.updateMatrix();
      wall.setMatrixAt(wall.count++,pose.matrix);
    }
  }
  const roof=at(root,new T.Mesh(new T.PlaneGeometry(158,140),kit.rock),0,16.3,-70);
  roof.rotation.x=Math.PI/2;
  return (p,now)=>{
    engine.set(p.x,2,p.z,broken?1+.23*Math.sin(now*3.8):.86);
    drop.count=0;
    for(let i=0;i<18;i++){
      const age=(now*.72+i*.618)%1;
      set(drop,i%2?7.9:-7.9,9.5-age*age*11.65,-18-4*i,.025,.035+.25*age,.025,0);
    }
    drop.instanceMatrix.needsUpdate=true;
  };
}
