import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The Hitch origin and axes survive the accident. +X nose, +Y up, -Z port.
// Call before rehearsal. The shot supplies the pendulum angle and ignition.
export async function tessera() {
  const {scene} = await new GLTFLoader().loadAsync('./assets/opening/tessera/tessera.glb');
  const root = new T.LOD(), frost = [], lights = [], lamps = [];
  root.name = 'Tessera';
  const tiers = ['near','mid','far'].map((prefix,i) => {
    const group = new T.Group(), stock = new Map();
    group.name = prefix;
    root.addLevel(group,[0,85,240][i],.08);
    for (const mesh of [...scene.children]) {
      if (!mesh.name.startsWith(prefix+'_')) continue;
      group.add(mesh);
      if (mesh.name.endsWith('_frost')) frost.push(mesh);
      else if (/_pendulum$|_lamp$/.test(mesh.name)) lamps.push(mesh);
      else if (/Lights_Cyan|DRIVE_CORE|Beacon|HOOK_NAV|Lights_Warm/.test(mesh.name)) lights.push(mesh);
      else {
        const key = mesh.material.uuid + Object.keys(mesh.geometry.attributes).sort().join();
        if (!stock.has(key)) stock.set(key,[]);
        stock.get(key).push(mesh);
      }
    }
    // Consolidate rigid stock only. The lamp and ice keep their own pivots.
    for (const pieces of stock.values()) {
      if (pieces.length < 2) continue;
      const list = pieces.map(m => {
        m.updateMatrix();
        return m.geometry.clone().applyMatrix4(m.matrix);
      });
      const merged = mergeGeometries(list);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const batch = new T.Mesh(merged,pieces[0].material);
      batch.name = prefix+'_'+batch.material.name;
      group.add(batch);
      for (const mesh of pieces) {
        group.remove(mesh);
        mesh.geometry.dispose();
      }
    }
    return group;
  });
  function pose(running, swing = 0) {
    for (const mesh of lights) mesh.visible = running;
    for (const mesh of frost) mesh.visible = !running;
    for (const mesh of lamps) mesh.rotation.z = swing;
  }
  pose(false);
  return {root,tiers,pose,dispose(){
    const owned = new Set();
    root.traverse(m => {
      if (!m.isMesh) return;
      owned.add(m.geometry);
      owned.add(m.material);
      for (const v of Object.values(m.material)) if (v?.isTexture) owned.add(v);
    });
    for (const item of owned) item.dispose();
  }};
}
