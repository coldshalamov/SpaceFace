import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// Individual templates for Nine Face. Dimensions in metres, floor y=0, front +Z.
// Place the face with a half turn about Y at (0, floor, -STALL.seam).
export async function stallParts(kit) {
  const {scene} = await new GLTFLoader().loadAsync('./assets/opening/face/stall.glb');
  const items = {};
  for (const mesh of scene.children) items[mesh.name] = mesh;
  const lumps = Array.from({length:12}, (_,i) => items['lump'+i]);
  const bits = Array.from({length:6}, (_,i) => items['bit'+i]);
  const {post,flap,tub,needle,rail,carpet,chalk,patrolKit,clawL,clawR} = items;
  // Keep all local animation pivots in the castings. The bench layout is
  // only for inspection. Own the extra stock, leave the Wasp with the kit.
  const stock = Object.values(items);
  scene.clear();
  for (const m of [post,flap,tub,needle,rail,carpet,chalk,patrolKit]) m.position.setScalar(0);
  for (const bit of bits) bit.position.sub(new T.Vector3(4.22,0,2));
  flap.position.set(0,3.65,.32);
  needle.position.set(0,1.42,1.84);
  const patrol = new T.Group();
  kit.hull(patrol,'guard');
  const guard=patrol.children[0];
  guard.traverse(m=>{
    if (/Lights|Beacon|NAV_|DRIVE_CORE/i.test(m.name)) m.visible=false;
  });
  patrolKit.position.copy(guard.position);
  for (const jaw of [clawL,clawR]) {
    jaw.position.y-=11;
    jaw.position.add(guard.position);
  }
  patrol.add(patrolKit,clawL,clawR);
  return {post,flap,tub,needle,rail,bits,carpet,chalk,lumps,patrol,clawL,clawR,
    setReadings(present,tonnes){
      flap.rotation.y=present?Math.PI:0;
      needle.rotation.z=2.25*(1-T.MathUtils.clamp(tonnes,0,2));
    },
    dispose(){
      for (const g of new Set(stock.map(m=>m.geometry))) g.dispose();
      for (const m of new Set(stock.map(m=>m.material))) m.dispose();
    },
  };
}
