import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function rise(root,rock,v) {
  const {scene}=await new GLTFLoader().loadAsync('./assets/opening/face/stall.glb');
  const shaft=new T.Group(), floor=new T.Group();
  shaft.visible=false;
  root.add(shaft);
  shaft.add(floor);
  const slab=new T.Mesh(new T.RingGeometry(5.8,28,48).rotateX(-Math.PI/2),rock.lump.material.clone());
  slab.material.side=T.DoubleSide;
  floor.add(slab);
  for(const key of ['post','flap','tub','rail','chalk','carpet']){
    const m=scene.getObjectByName(key);
    m.rotation.y=Math.PI;
    m.position.x*=-1;
    m.position.z=8-m.position.z+(key==='rail'?2:0);
    floor.add(m);
  }
  const chunks=new T.InstancedMesh(rock.lump.geometry,rock.lump.material,300);
  chunks.frustumCulled=false;
  shaft.add(chunks);
  const steel=new T.MeshStandardMaterial({color:0x927969,metalness:.66,roughness:.48});
  const grate=new T.InstancedMesh(new T.BoxGeometry(.17,.33,10),steel,23);
  grate.frustumCulled=false;
  shaft.add(grate);
  const o=new T.Object3D();
  return (p,t,warm,camera)=>{
    shaft.visible=t>=19;
    if(!shaft.visible) return;
    const up=v.up;
    shaft.position.set(p.x,0,p.z);
    floor.position.y=34-up;
    const jolt=Math.sin(up*9)*.24*Math.min(1,up)*(1-up/34);
    camera.position.x+=jolt;
    camera.position.y+=jolt*.43;
    camera.updateMatrixWorld();
    if(up>3) rock.cave.visible=false;
    warm.position.set(p.x+2,6,p.z+4);
    warm.intensity=220;
    warm.distance=15;
    chunks.count=0;
    for(let i=0;i<144;i++){
      const a=i*2.4, y=i/4-up;
      const radius=8.7+.7*Math.sin(i);
      if(y< -5 || y>13 || Math.cos(a)<-.59) continue;
      o.position.set(radius*Math.sin(a),y,radius*Math.cos(a));
      o.scale.set(3.3,2.9,2.7);
      o.rotation.set(i,a,i*.32);
      o.updateMatrix();
      chunks.setMatrixAt(chunks.count++,o.matrix);
    }
    let lid;
    for(const q of v.ceiling?.pieces??[]){
      if(q.name==='grating'){lid=q;continue;}
      o.position.set(q.x-p.x,q.y-up,q.z-p.z);
      o.scale.setScalar(.44+.19*(q.index%5));
      o.rotation.set(q.ax,q.ay,q.az);
      o.updateMatrix();
      chunks.setMatrixAt(chunks.count++,o.matrix);
    }
    chunks.instanceMatrix.needsUpdate=true;
    for(let i=0;i<23;i++){
      const side=i<11?-1:1;
      const kick=lid ? T.MathUtils.smoothstep(lid.age,0,.11) : 0;
      o.position.set((i-11)*.47+side*kick*5.4,34-up+kick*1.25,0);
      o.scale.setScalar(1);
      o.rotation.set(0,0,side*kick*.64);
      o.updateMatrix();
      grate.setMatrixAt(i,o.matrix);
    }
    grate.instanceMatrix.needsUpdate=true;
  };
}
