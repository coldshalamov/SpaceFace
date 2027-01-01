import * as T from 'three';
import { shafts } from './shafts.js';
import { fallStone, dust } from './fall.js';
import { quarry, floor, join } from './quarry.js';
import { dies, punches } from './type.js';
import { at } from '../well/kit.js';
import { morningTin } from '../cabinet/rackDrones.js';
import { stallParts } from '../stallParts.js';

const {smoothstep,clamp}=T.MathUtils;
export async function returnNine(scene,kit,site,drawer) {
  const n=site.nine, p=site.pilot;
  const root=at(scene,new T.Group());
  const s=await stallParts(kit);
  const pose=new T.Object3D(), tint=new T.Color();
  const batches=[];
  function batch(g,m,count) {
    const mesh=at(root,new T.InstancedMesh(g,m,count));
    mesh.frustumCulled=false;
    mesh.setColorAt(0,tint);
    batches.push(mesh);
    return mesh;
  }
  const frustum=new T.Frustum(), clip=new T.Matrix4(), bounds=new T.Sphere();
  function put(mesh,x,y,z,color=0xffffff,size=1,rx=0,ry=0,rz=0) {
    bounds.center.set(x,y,z);
    bounds.radius=(mesh===benches?14:mesh===posts||mesh===tubs?6:3)*size;
    if(!frustum.intersectsSphere(bounds))return;
    pose.position.set(x,y,z);
    pose.rotation.set(rx,ry,rz,'YXZ');
    pose.scale.setScalar(size);
    pose.updateMatrix();
    mesh.setColorAt(mesh.count,tint.setHex(color));
    mesh.setMatrixAt(mesh.count++,pose.matrix);
  }
  const tin=morningTin(drawer.root,true);
  const beams=shafts(root);
  const workers=batch(tin.geometry,tin.material,24);
  const [gravel,crags,boulders]=await fallStone(batch), roll=dust(root);
  const posts=batch(s.post.geometry,s.post.material,21);
  const flaps=batch(s.flap.geometry,s.flap.material,21);
  const tubs=batch(s.tub.geometry,s.tub.material,21);
  const slab=batch(s.lumps[9].geometry,s.lumps[9].material,3);
  const walls=batch(s.lumps[0].geometry,s.lumps[0].material,32);
  const light=batch(new T.SphereGeometry(.41,10,7),new T.MeshBasicMaterial(),64);
  const grains=batch(new T.OctahedronGeometry(.082),new T.MeshBasicMaterial(),1400);
  function close(x,y,z,r,a=0) {
    for(let j=0;j<44;j++) {
      const u=j*Math.PI/22+a;
      put(grains,x+Math.cos(u)*r,y+Math.sin(u)*r,z+.12*Math.sin(3*u+a),j%4?0x359bff:0xd2efff,1.1+r*.18);
    }
  }
  const patrol=n.patrol.map(()=>at(root,new T.Group()));
  const fleet=[];
  s.patrol.updateMatrixWorld(true);
  s.patrol.traverseVisible(m=>{
    if(m.isMesh)fleet.push(batch(m.geometry.clone().applyMatrix4(m.matrixWorld),m.material,3));
  });
  // A projecting cab on the starboard flank carries the enamel plate.
  const cab=at(patrol[0],new T.Group(),2,0,4.35);
  const fittings=[];
  function part(g,color,x,y,z,sx,sy,sz){
    const mesh=new T.Mesh(g,new T.MeshBasicMaterial({color}));
    mesh.position.set(x,y,z);
    mesh.scale.set(sx,sy,sz);
    fittings.push(mesh);
    return mesh;
  }
  const round=new T.SphereGeometry(1,12,9);
  const box=new T.BoxGeometry();
  part(box,0x453d2e,0,0,0,8,4.9,2.3);
  part(box,0x191b17,0,.5,1.15,7.45,3.3,.19);
  part(box,0xd8ae61,-1.95,.42,1.32,3.1,2.66,.16);
  part(round,0x785136,1,.18,1.59,1.13,.94,.6);
  part(round,0xe5b478,1,1.19,1.61,.71,.74,.66);
  part(round,0x191712,1,1.1,1.86,.68,.41,.58);
  part(box,0x907853,1,-.79,1.98,5.1,.21,.65);
  part(new T.CylinderGeometry(.4,.27,.72,12),0xf8c998,2.9,-.36,2,1,1,1);
  for(let j=-1;j<=1;j++)part(round,0x96b540,2.9+j*.29,.37,2,.19,.57,.14).rotation.z=-j*.72;
  for(const m of fittings){
    if(m.geometry.index)m.geometry=m.geometry.toNonIndexed();
    m.geometry=m.geometry.clone();
    const color=new T.BufferAttribute(new Float32Array(m.geometry.attributes.position.count*3),3);
    for(let i=0;i<color.count;i++)color.setXYZ(i,...m.material.color.toArray());
    m.geometry.setAttribute('color',color);
  }
  at(cab,new T.Mesh(join(fittings),new T.MeshStandardMaterial({vertexColors:true})));
  const number=punches(cab,32,0x231709);
  number.stamp('04',-1.95,.42,1.42,2.75,2.15);
  number.finish();
  const search=at(root,new T.PointLight(0xffbb65,0,26));
  const lens=new T.Vector3();
  const paint=paintLetters(crags);
  const brass=batch(new T.CylinderGeometry(.55,.34,1,10),kit.iron,32);
  const film=at(root,new T.Mesh(new T.PlaneGeometry(1.43,.88,6,3),
    new T.MeshStandardMaterial({color:0xf8f5e4,side:T.DoubleSide,transparent:true,opacity:.67})));
  const deck=quarry(root,kit,s,true);
  const benches=batch(join(s.lumps.slice(4,8)),s.lumps[0].material,18);
  const marks=batch(s.chalk.geometry,s.chalk.material,20);
  const flash=at(root,new T.PointLight(0xfff9e4,0,39));
  const shards=batch(new T.BoxGeometry(.27,.14,1.1),new T.MeshStandardMaterial({
    roughness:.23,metalness:.58,emissive:0x432311,
  }),48);
  const rim=at(root,new T.PointLight(0x388eff,550,31));
  const red=at(root,new T.PointLight(0xff3414,670,29),9,4,-21);
  let lean=0, last=0;
  const fill=at(root,new T.HemisphereLight(0xffe1b9,0x4d4c47,.81));
  const sun=at(root,new T.DirectionalLight(0xffba79,1.34),12,38,22);
  function step(camera) {
    const t=n.time||0, lift=1-smoothstep(t,.25,2.35);
    deck(p.pos,t);
    const dt=clamp(t-last,0,.1);
    last=t;
    const target=site.state.input?.aimWorld;
    const x=p.pos.x,z=Math.max(-107,p.pos.z);
    lean=T.MathUtils.damp(lean,clamp(((target?.x??x)-x)/28,-1,1),4,dt);
    const far=n.flight ? Math.sin(Math.PI*clamp((t-n.flight)/1.4,0,1)) : 0;
    camera.position.set(x-lean*2.3,5.35+7*lift+6*far,z+16+6*lift+4*far);
    camera.lookAt(x+lean*6,.35+lift,z-13);
    const hit=n.impact, age=hit?t-hit.at:Infinity;
    if(age<.6){
      const kick=Math.exp(-7*age);
      camera.position.y+=1.5*kick*Math.cos(44*age);
      camera.rotateZ(.051*kick*Math.cos(35*age));
    }
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const breath=Math.sin(3.8*t)+.23*Math.sin(9*t);
    rim.position.set(x+3*Math.sin(t),2.8,z-6+breath);
    rim.intensity=565+98*breath;
    red.intensity=110+590*lift;
    sun.intensity=1.14-.53*smoothstep(t,3,7);
    fill.intensity=.68;
    beams.clear();
    for(const m of batches)m.count=0;
    for(const side of n.sides)if(side.at===null){
      put(walls,side.x,0,side.z,0x787977,2.6,0,side.z);
      put(walls,side.x,7,side.z,0x656865,2.8,0,side.x);
    }
    for(const q of n.slabs) {
      if(t<24 || (q.lifted && t-q.lifted>2))continue;
      const y=2.7+33*(1-smoothstep(t,24,25))+(q.lifted ? 27*(t-q.lifted) : 0);
      pose.position.set(q.x,y,q.z);
      pose.rotation.set(0,0,q.lifted?(t-q.lifted)*.6:0);
      pose.scale.set(5.5,1.88,3.35);
      pose.updateMatrix();
      slab.setMatrixAt(slab.count++,pose.matrix);
      if(!q.lifted && t>=25) for(let j=0;j<11;j++)
        put(light,q.x+j*1.78-8.9,.1,q.z+6,0xffb448,.41+.5*Math.sin(17*t+j)**2);
    }
    if(n.own.joint.at===null)put(tubs,n.own.x,-3,n.own.z);
    for(let j=0;j<21;j++){
      const a=j*2*Math.PI/21;
      put(crags,6+6.7*Math.sin(a),-3.1,-21+6.7*Math.cos(a),0x9a9995,.72,j,a);
    }
    for(let j=0;j<9;j++) {
      const age=(t+j*1.89)%12;
      put(boulders,62*Math.sin(j*3.42),68-.55*age*age,-48-j*8,0x939490,1.35+j%3,age*.31,j+age*.4);
    }
    // Beyond the broken benches the old line has empty sockets.
    if(n.yard.events.some(e=>e.make==='basalt'&&e.z<-40)) {
      for(let i=0;i<8;i++)if(i!==2&&i!==6)put(workers,-67,0,-43-i*8,0x605952,1,0,i);
    }
    search.intensity=0;
    paint.array.fill(-1);
    for (const [i,ship] of patrol.entries()) {
      const q=n.patrol[i];
      ship.visible=t>=12 && q.joint.at===null;
      if(!ship.visible)continue;
      ship.position.set(q.x,q.high ? 6 : 3,q.z);
      const caught=q===n.held;
      const turn=smoothstep(t,14.15,15);
      ship.rotation.set(0,-Math.PI/2+(i===0?turn*Math.PI/2:0)+(q.turn||0),caught?.12*Math.sin(5*t):0,'YXZ');
      ship.updateMatrix();
      for(const part of fleet)part.setMatrixAt(part.count++,ship.matrix);
      if(!i){
        ship.position.y+=turn*1.1;
        lens.set(2,-1.76,6).applyQuaternion(ship.quaternion).add(ship.position);
        put(light,lens.x,lens.y,lens.z,0xfff1ac,1.7);
        beams.cast(lens.x,lens.y,lens.z,x+10*Math.sin(4*t),-2,z,4,32);
        search.position.copy(lens);
        search.position.z+=2;
        search.intensity=310;
        if(caught){
          rim.position.set(x+2,4,q.z+11);
          rim.intensity=1110+180*breath;
        }
      }
      if(t<15){
        const u=(t*1.37+i*.37)%1;
        const x=q.x+(p.pos.x-q.x)*u,z=q.z+(p.pos.z-q.z)*u;
        if(u<.78)put(light,x,2,z,u<.45?0xffb359:0xaaa89d,.79);
        else for(const side of [-1,1])put(brass,x+side*(u-.78)*9,1-(u-.87)**2*86,z,0x888888,.57,t*16,i);
      }
    }
    if(n.pod){
      const {x,z,at}=n.pod;
      const u=clamp(t-at,0,3);
      put(brass,x-u,2,z,0xeeeeea,1.7,0,0,1.5);
      put(brass,x+u,3,z,0xb28d61,.84,0,t);
      put(light,x+u,3.62,z,0xd2e68c,.79);
    }
    const pick=n.held||n.target;
    if(pick)close(pick.x,2,pick.z+pick.r,pick.r+1,t*2);
    for(const [i,d] of n.people.entries()){
      const wick=d===n.wick;
      const shake=wick ? .15*Math.sin(t*26):0;
      const x=d.x+shake;
      put(workers,x,0,d.z,d.lit?0xffffff:0x757575,1,0,wick?-p.rot:Math.atan2(x-p.pos.x,d.z-p.pos.z));
      if(d.lit){
        const eye=1.15+(wick?.14*Math.sin(34*t):0);
        put(light,x,eye,d.z+1.7,0xffefb0,1.32);
        beams.cast(x,eye,d.z+1.7,p.pos.x+shake*9,shake*5,p.pos.z,2.35,18);
      }
      put(marks,d.homeX,floor,d.homeZ+6.5,0xb0a496,1,0,Math.PI);
      if(d.post.joint.at===null){
      put(posts,d.post.x,floor,d.post.z);
      put(flaps,d.post.x,floor+3.65,d.post.z+.32,0xffffff,1,0,Math.PI*(1-smoothstep(t,3+i*.176,3.26+i*.176)+smoothstep(d.returning||0,.72,1)));
      }
      if(d.tub.joint.at===null)put(tubs,d.tub.x,floor,d.tub.z);
      if(d.wall.joint.at===null)put(benches,d.wall.x,floor,d.wall.z,0xc8bda8,1,0,Math.PI);
      for(const q of d.rocks)if(q.joint.at===null){
        const slot=crags.count;
        put(crags,q.x,q===n.held?2:-.58,q.z,0xffffff,1.55,0,q.id<10?0:q.id);
        if(q.id<10 && crags.count>slot)paint.setX(slot,q.id);
      }
      const u=d.returning;
      if(u>0&&u<1)close(p.pos.x+(d.x+5-p.pos.x)*u,5*Math.sin(Math.PI*u)+.65,p.pos.z+(d.z-3-p.pos.z)*u,2-u,t*3);
    }
    const peel=smoothstep(t,9.8,11.38);
    film.position.set(n.wick.x+peel*6,1+peel*5,n.wick.z+2.15);
    film.rotation.set(t*peel,.15,peel*4);
    film.visible=t<13;
    if(t>9.1&&t<11.38)close(film.position.x,film.position.y,film.position.z,.92,t);
    if(t>11.38) {
      film.position.x+=(t-11.38)*5;
      film.rotation.z+=t*3;
    }
    if(peel===1)close(n.wick.x,.72,n.wick.z+1.12,.44,t*.6);
    roll.clear();
    roll(6,-1,-21,t/8,7);
    flash.intensity=0;
    if(age<6){
      const {x,y,z}=hit;
      flash.position.set(x,y+2,z+5);
      flash.intensity=24000*(1-smoothstep(age,.075,.29));
      if(age<.14)put(light,x,y,z+2,0xfffdfa,15*(1-age/.14));
      const u=Math.max(0,age-.085);
      if(u<1.85)for(let i=0;i<48;i++){
        const radius=(8+i%17)*u;
        const height=y+u*(i%18)-16*u*u;
        if(height>floor)put(shards,x+radius*Math.cos(i*7),height,z+radius*Math.sin(i*7),
          i%6?0xece3c9:0xff7818,1+i%3*.48,u*i,i,19*u);
      }
      roll(x,y,z,age/3,6);
      roll(x,0,z-6,(age-.34)/5,12);
    }
    for(const q of n.yard.pieces){
      if(q.y < -6 || q.z>camera.position.z+3)continue;
      const tier=q.index%9;
      put(tier<6?gravel:tier<8?crags:boulders,q.x,q.y,q.z,0xffffff,tier<6?.29:tier<8?.76:1.62,q.ax,q.ay,q.az);
    }
    paint.needsUpdate=true;
    for(const m of batches){
      m.visible=!!m.count;
      if(!m.visible)continue;
      for(const attr of [m.instanceMatrix,m.instanceColor]){
        attr.clearUpdateRanges();
        attr.addUpdateRange(0,m.count*attr.itemSize);
        attr.needsUpdate=true;
      }
    }
  }
  return {root,step,dispose:s.dispose};
}

// Lay the same punch strokes directly in the stone's diffuse channel.
// Letter coordinates travel with the fracture, including while held.
function paintLetters(mesh){
  const id=new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count),1);
  mesh.geometry.setAttribute('letter',id);
  const bytes=new Uint8Array(480*64);
  for(const [i,char] of Array.from('HELLODORIS').entries()){
    for(const path of dies[char].split(' '))for(let j=2;j<path.length;j+=2){
      for(let k=0;k<=64;k++){
        const x=8+Math.round(8*T.MathUtils.lerp(+path[j-2],+path[j],k/64));
        const y=8+Math.round(8*T.MathUtils.lerp(+path[j-1],+path[j+1],k/64));
        for(let a=-4;a<=4;a++)for(let b=-4;b<=4;b++)
          if(a*a+b*b<=15)bytes[(y+b)*480+i*48+x+a]=255;
      }
    }
  }
  const map=new T.DataTexture(bytes,480,64,T.RedFormat);
  map.needsUpdate=true;
  const shader=T.ShaderLib.standard;
  const uniforms=T.UniformsUtils.clone(shader.uniforms);
  uniforms.paint={value:map};
  uniforms.roughness.value=.74;
  mesh.material=new T.ShaderMaterial({
    lights:true,fog:true,vertexColors:true,defines:{FLAT_SHADED:1},uniforms,
    vertexShader:'attribute float letter; varying vec4 mark;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n mark=vec4(position,letter);'),
    fragmentShader:'uniform sampler2D paint; varying vec4 mark;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
      vec2 st=mark.xy*vec2(.92,-.74)+.5;
      if(mark.w>=0. && mark.z>0. && all(lessThan(abs(st-.5),vec2(.5)))){
        float coat=texture2D(paint,vec2((st.x+mark.w)*.1,st.y)).r;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.89,.57,.18),coat*(.85+.13*sin(mark.y*98.)));
      }`),
  });
  mesh.material.addEventListener('dispose',()=>map.dispose());
  return id;
}
