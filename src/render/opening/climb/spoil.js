import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at } from '../well/kit.js';

function chair() {
  const bar=(x,y,w,h,z,d)=>new T.BoxGeometry(w,h,d).translate(x,y,z);
  const iron=[bar(0,0,1,.12,0,1),bar(0,.6,1,.7,-.52,.09)];
  for(const x of [-.43,.43]) for(const z of [-.43,.43])
    iron.push(bar(x,-.4,.075,.86,z,.075));
  return mergeGeometries(iron);
}

export async function spoil(root,kit) {
  const group=at(root,new T.Group());
  const [drawer,tug,bag]=await Promise.all(['flightDrawerFar','flightBusFar','flightPack'].map(n=>kit.steel.part(n)));
  const cable=new T.CatmullRomCurve3(Array.from({length:15},(_,i)=>
    new T.Vector3(Math.cos(i)*1.4,Math.sin(i),i*.29)));
  const shapes=[drawer.geometry,new T.DodecahedronGeometry(1.3),new T.TubeGeometry(cable,26,.07,4),
    chair(),bag.geometry,tug.geometry,new T.IcosahedronGeometry(.34)];
  const pose=new T.Object3D();
  const batches=shapes.map((g,i)=>{
    const material=[0,4,5].includes(i)?kit.steel.distant:
      new T.MeshStandardMaterial({color:[0,0x716052,0xc27e42,0xbaa379,0,0,0x938d87][i],roughness:.72});
    const m=at(group,new T.InstancedMesh(g,material,100));
    m.frustumCulled=false;
    return m;
  });
  return (b,now)=>{
    group.visible=!!b?.caught && !b.parted;
    if(!group.visible) return;
    const travel=b.origin-b.bus.pos.z;
    for(const m of batches) m.count=0;
    for(const q of b.spoil) {
      const d=q.d-travel;
      if(d>390) break;
      if(d< -100) continue;
      const m=batches[q.type], age=now-(q.hit??now);
      const size=q.size*T.MathUtils.smoothstep(390-d,0,100);
      pose.position.set(q.x+(q.side||0)*age*36,q.y+age*14,b.origin-q.d);
      pose.rotation.set(q.d+now*.28+age*7,q.x+now*.17,q.y+age*4);
      pose.scale.set(size,size*([0,1,4].includes(q.type)?.32:1),size);
      pose.updateMatrix();
      m.setMatrixAt(m.count++,pose.matrix);
    }
    for(const m of batches) m.instanceMatrix.needsUpdate=true;
  };
}
