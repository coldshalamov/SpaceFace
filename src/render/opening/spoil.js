import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {installTriplanarRock} from '../rockTriplanar.js';

const pieces=['Drawer','Cell','Drum','Chair','Door','Cable','Chain','Cage','Sack','Boot'];
const rocks=['rock_a','rock_b','rock_c','seamed'];
const limits=[16,250,1400,14,14,14,14];

export function spoilStone(){
  const material=new T.MeshStandardMaterial({color:0x88796c,roughness:.84});
  material.name='Material_Stone';
  installTriplanarRock(material,'silicate');
  return material;
}

// One strip per silhouette. Padding consists of zero-area faces, included
// in the budget. Both LODs and the glinting ice use this same material.
function castings(scene){
  const stock=key=>scene.getObjectByName(key).geometry;
  const rows=['near','far'].flatMap(prefix=>pieces.map(id=>stock(prefix+id)));
  const chip=new T.TetrahedronGeometry(1).scale(1,.32,.63);
  rows.push(chip);
  const width=Math.max(...rows.map(g=>g.attributes.position.count));
  const data=new Float32Array(width*rows.length*12);
  rows.forEach(({attributes:{position,normal,color}},i)=>{
    for(let j=0;j<position.count;j++){
      const k=(i*3*width+j)*4;
      for(const [slot,a] of [position,normal,color].entries()){
        if(a)data.set([a.getX(j),a.getY(j),a.getZ(j)],k+slot*width*4);
        else data.fill(1,k+slot*width*4,k+slot*width*4+3);
      }
    }
  });
  const sheet=new T.DataTexture(data,width,rows.length*3,T.RGBAFormat,T.FloatType);
  sheet.needsUpdate=true;
  const shader=T.ShaderLib.standard;
  const uniforms=T.UniformsUtils.clone(shader.uniforms);
  uniforms.cuts={value:sheet};
  uniforms.roughness.value=.57;
  uniforms.metalness.value=.39;
  const varying='varying vec4 scrapTint;\n';
  const material=new T.ShaderMaterial({lights:true,uniforms,
    vertexShader:varying+'uniform highp sampler2D cuts; attribute vec2 scrap;\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`
        ivec2 cell=ivec2(gl_VertexID,3*int(scrap.x));
        vec3 objectNormal=texelFetch(cuts,cell+ivec2(0,1),0).xyz;
        scrapTint=vec4(texelFetch(cuts,cell+ivec2(0,2),0).rgb,scrap.y);
      `).replace('#include <begin_vertex>','vec3 transformed=texelFetch(cuts,cell,0).xyz;'),
    fragmentShader:varying+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        diffuseColor.rgb*=scrapTint.rgb;`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(.84-.52*max(scrapTint.r,scrapTint.g),.135,scrapTint.a);`),
  });
  const meshes=limits.map((n,i)=>{
    const g=i>=3?stock(rocks[i-3]):new T.BufferGeometry();
    if(i<3){
      const count=i===2?12:Math.max(...rows.slice(i*10,i*10+10).map(g=>g.attributes.position.count));
      g.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3));
      g.setAttribute('scrap',new T.InstancedBufferAttribute(new Float32Array(n*2),2));
    }
    return g;
  });
  return {meshes,material,sheet};
}

// For shots without simulation contacts. Distance increases along the tow.
// The field is sorted, and compressed towards the last third of the flight.
export function river({seed=612,width=114,length=3950,density=.57,ringDensity=1.7}={}){
  let state=seed>>>0;
  const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  const n=Math.floor(length*density);
  return Array.from({length:n},(_,i)=>{
    const a=random()*Math.PI*2,r=Math.sqrt(random())*width*.5;
    return {x:r*Math.cos(a),y:r*Math.sin(a),d:length*(1-(1-i/n)**ringDensity),
      type:i%7,size:.35+random()*1.62};
  });
}

export async function spoil(root,kit,options={}){
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/spoil/river.glb');
  const {meshes,material,sheet}=castings(scene),stone=spoilStone();
  const group=new T.Group();
  root.add(group);
  const batches=meshes.map((g,i)=>{
    const m=new T.InstancedMesh(g,i<3?material:stone,limits[i]);
    m.frustumCulled=false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.count=0;
    m.setColorAt(0,new T.Color());
    group.add(m);
    return m;
  });
  // Both halves of the same closed seam fragment, borrowed from the count.
  const close=options.fragment?.children.map(({geometry,material})=>{
    const m=new T.InstancedMesh(geometry,material,8);
    m.frustumCulled=false;
    m.count=0;
    m.setColorAt(0,new T.Color());
    group.add(m);
    return m;
  });
  const cost=batches.reduce((sum,m,i)=>sum+limits[i]*m.geometry.attributes.position.count/3,0);
  if(cost>60000)throw Error('Spoil exceeds triangle budget');
  const pose=new T.Object3D(),color=new T.Color(),view=new T.Frustum(),vp=new T.Matrix4();
  const bounds=new T.Sphere(),eye=new T.Vector3(),forward=new T.Vector3(0,0,-1);
  const dir=(options.direction||forward).clone().normalize();
  const orient=new T.Quaternion().setFromUnitVectors(forward,dir);
  const field=river(options),seed=options.seed??612,speed=options.speed??0;
  const hash=i=>T.MathUtils.euclideanModulo(Math.sin((i+seed)*71.31)*43758.545,1);
  const varieties=[[0,0],[0],[5,6],[3,9],[8,8],[1,4],[7,9]];
  function stamp(index,row,tint,ice=0){
    const m=batches[index];
    if(m.count===limits[index])return;
    pose.updateMatrix();
    m.setMatrixAt(m.count,pose.matrix);
    m.setColorAt(m.count,color.setHex(tint));
    if(index<3)m.geometry.attributes.scrap.setXY(m.count,row,ice);
    m.count++;
  }
  function draw(b,now,camera){
    group.visible=!!b?.caught&&!b.parted;
    if(!group.visible)return;
    const contacts=b.spoil||field,origin=b.origin??0;
    const travel=b.bus?origin-b.bus.pos.z:now*speed;
    if(camera){
      view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      eye.setFromMatrixPosition(camera.matrixWorld);
    }else eye.set(0,8,origin-travel+21);
    for(const m of batches)m.count=0;
    if(close)for(const m of close)m.count=0;
    for(let i=0;i<contacts.length;i++){
      const q=contacts[i],ahead=q.d-travel;
      if(ahead>385)break;
      if(ahead< -115)continue;
      const age=q.hit==null?0:now-q.hit;
      pose.position.set(q.x+(q.side||0)*age*36,q.y+age*14,-q.d);
      if(!b.spoil)pose.position.applyQuaternion(orient);
      pose.position.z+=origin;
      const size=q.size*T.MathUtils.smoothstep(385-ahead,0,82);
      bounds.center.copy(pose.position);
      bounds.radius=2.3*size;
      if(camera&&!view.intersectsSphere(bounds))continue;
      pose.rotation.set(q.d+now*.28+age*7,q.x+now*.17,q.y+age*4);
      const range=pose.position.distanceTo(eye);
      // High flybys pass the camera, never the hull or cable. Keep the lens clear.
      const pass=Math.abs(q.y)>2?size*T.MathUtils.smoothstep(range,.52,3.9):size;
      if(q.type===1){
        if(close && range<44 && close[0].count<8){
          pose.scale.set(pass*.27,pass*(.19+.12*hash(i)),pass*.26);
          pose.updateMatrix();
          for(const m of close){
            m.setMatrixAt(m.count,pose.matrix);
            m.setColorAt(m.count++,color.setHex(0x968577));
            m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true;
          }
          continue;
        }
        pose.scale.setScalar(pass*1.46);
        stamp(3+Math.floor(hash(i)*4),0,0x968577);
      }else{
        const type=varieties[q.type][hash(i)>.5?1:0]??0;
        const tier=range<32&&batches[0].count<limits[0]?0:1;
        pose.scale.setScalar(pass);
        stamp(tier,type+10*tier,i%3?0xffeee1:0xc7ada0);
      }
    }
    // Independent, world-locked grains. An integer slice enters at the dark end.
    for(let j=Math.floor(travel)-63;j<Math.floor(travel)+287;j++)for(let k=0;k<4;k++){
      const id=j*4+k,x=hash(id),y=hash(id+3107),a=hash(id+9341);
      pose.position.set((x-.5)*(options.width??114)*.53,(y-.5)*27,-j-a);
      if(!b.spoil)pose.position.applyQuaternion(orient);
      pose.position.z+=origin;
      const ice=a>.63;
      pose.rotation.set(j+now*(x+.3),k+now*(y+.2),a*10+now);
      pose.scale.setScalar((.026+.148*x*y)*T.MathUtils.smoothstep(travel+287-j,0,58));
      stamp(2,20,ice?0xe5edf4:0x645445,ice?1:0);
    }
    for(const m of batches){
      m.visible=m.count>0;
      m.instanceMatrix.needsUpdate=m.instanceColor.needsUpdate=true;
      if(m.geometry.attributes.scrap)m.geometry.attributes.scrap.needsUpdate=true;
    }
  }
  return Object.assign(draw,{group,field,cost,dispose(){
    root.remove(group);
    if(close)for(const m of close)m.dispose();
    for(const m of batches){m.dispose();m.geometry.dispose();}
    sheet.dispose();material.dispose();stone.dispose();
  }});
}
