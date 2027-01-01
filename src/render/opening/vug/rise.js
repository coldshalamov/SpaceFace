import * as T from 'three';
import { collar } from './collar.js';
import { strata } from './strata.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function rise(root,rock,v) {
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/face/stall.glb');
  const shaft=new T.Group(), floor=new T.Group();
  shaft.visible=false;
  root.add(shaft);
  shaft.add(floor);
  floor.add(collar(rock.lump.material));
  for(const key of ['post','flap','tub','rail','chalk','carpet']){
    const m=scene.getObjectByName(key);
    m.rotation.y=Math.PI;
    m.position.x=-m.position.x-3;
    m.position.z=13-m.position.z+(key==='rail'?2:0);
    floor.add(m);
  }
  const cut=strata(rock.passage.material);
  shaft.add(cut);
  const chunks=Array.from({length:4},(_,i)=>{
    const source=scene.getObjectByName('lump'+i);
    const mesh=new T.InstancedMesh(source.geometry,source.material,32);
    mesh.frustumCulled=false;
    shaft.add(mesh);
    return mesh;
  });
  const grit=new T.BufferGeometry();
  const dust=new Float32Array(97*12*3);
  grit.setAttribute('position',new T.BufferAttribute(dust,3));
  const fines=new T.Points(grit,new T.PointsMaterial({size:.052,color:0xcfb198,transparent:true,opacity:.53}));
  fines.frustumCulled=false;
  shaft.add(fines);
  const steel=new T.MeshStandardMaterial({color:0x927969,metalness:.66,roughness:.48});
  const grate=new T.InstancedMesh(new T.BoxGeometry(.17,.33,10),steel,23);
  grate.frustumCulled=false;
  shaft.add(grate);
  const red=new T.Color(0xff3919);
  const o=new T.Object3D();
  return (p,t,warm,camera,rehearsal=false)=>{
    shaft.visible=t>=19;
    if(!shaft.visible) return;
    const up=rehearsal ? 34 : v.up;
    shaft.position.set(p.x,0,p.z);
    floor.position.y=34-up;
    const jolt=Math.sin(up*9)*.24*Math.min(1,up)*(1-up/34);
    camera.position.x+=jolt;
    camera.position.y+=jolt*.43;
    camera.updateMatrixWorld();
    if(up>3) rock.cave.visible=false;
    warm.position.set(p.x+2,6,p.z+4);
    const hall=T.MathUtils.smoothstep(up,27,34);
    warm.color.setHex(0xffdf9e).lerp(red,hall);
    warm.intensity=220+hall*465;
    warm.distance=15+hall*11;
    warm.position.z-=hall*1.4;
    warm.position.y-=hall*1.6;
    cut.position.y=-up;
    for(const m of chunks) m.count=0;
    let lid, grains=0;
    for(const q of v.ceiling?.pieces??[]){
      if(q.name==='grating'){lid=q;continue;}
      if(Math.abs(q.y-up)>14) continue;
      const m=chunks[q.index%4];
      const scale=.056+.51*((q.index*7+q.source*3)%13/12)**3;
      o.position.set(q.x-p.x,q.y-up,q.z-p.z);
      o.scale.set(scale,scale*.64,scale);
      o.rotation.set(q.ax,q.ay,q.az);
      o.updateMatrix();
      m.setMatrixAt(m.count,o.matrix);
      m.count++;
      for(let i=0;i<12;i++){
        const r=.18+q.age*(i+1)*.24;
        dust[grains++]=o.position.x+r*Math.sin(i*27+q.index);
        dust[grains++]=o.position.y+r*Math.cos(i*3)-q.age*q.age;
        dust[grains++]=o.position.z+r*Math.sin(i*11);
      }
    }
    if(rehearsal) {
      o.rotation.set(0,0,0);
      o.position.set(0,1,4);
      o.scale.setScalar(.4);
      o.updateMatrix();
      for(const m of chunks) {
        m.count=1;
        m.setMatrixAt(0,o.matrix);
      }
    }
    grit.setDrawRange(0,rehearsal ? dust.length/3 : grains/3);
    grit.attributes.position.needsUpdate=true;
    for(const m of chunks) m.instanceMatrix.needsUpdate=true;
    for(let i=0;i<23;i++){
      const kick=lid ? T.MathUtils.smoothstep(lid.age,0,.1) : 0;
      const angle=kick*1.64;
      const arm=(i-22)*.47;
      o.position.set(5.17+arm*Math.cos(angle)+kick*3,34-up-arm*Math.sin(angle)+kick*2,0);
      o.scale.setScalar(1);
      o.rotation.set(0,0,-angle);
      o.updateMatrix();
      grate.setMatrixAt(i,o.matrix);
    }
    grate.instanceMatrix.needsUpdate=true;
  };
}
