import { BufferGeometry, BufferAttribute, Matrix3, Matrix4, Vector3 } from 'three';
import { BEDROCK } from './rescueBoulderMesh.generated.js';

const shapes = new WeakMap();

// The source package owns the scale, transforms, pooling keys and lifetime.
// Replace only the three exterior material groups of the throwable. Staging
// a flight never clips stone or recomputes fracture surfaces on the CPU.
function cut(source, level, layer, local) {
  if (shapes.has(source)) return shapes.get(source);
  const [vertices, elements, encoded] = BEDROCK[level * 3 + layer];
  const raw = atob(encoded);
  let i = 0, v = 0, e = 0;
  const component = () => ((raw.charCodeAt(i++) << 24) >> 24) / 127;
  const position = () => {
    const low = raw.charCodeAt(i++);
    return ((low | (raw.charCodeAt(i++) << 8)) << 16 >> 16) / 32767;
  };
  const p = new Vector3(), n = new Vector3(), face = new Vector3();
  const coords = new Float32Array(vertices * 3), normals = new Int8Array(vertices * 3);
  const indices = new Uint16Array(elements);
  const normalMatrix = new Matrix3().getNormalMatrix(local);
  while (i < raw.length) {
    const base = v, count = raw.charCodeAt(i++);
    face.set(component(), component(), component());
    for (let j = 0; j < count; j++, v++) {
      p.set(position(), position(), position());
      n.copy(face);
      if (layer !== 1) n.addScaledVector(p, 0.32);
      n.applyNormalMatrix(normalMatrix).multiplyScalar(127).round().toArray(normals, v * 3);
      p.applyMatrix4(local).toArray(coords, v * 3);
      if (j > 1) {
        indices[e++] = base;
        indices[e++] = v - 1;
        indices[e++] = v;
      }
    }
  }
  const geo = new BufferGeometry().setIndex(new BufferAttribute(indices, 1));
  geo.setAttribute('position', new BufferAttribute(coords, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3, true));
  geo.name = 'RescueCleavage_' + level + '_' + layer;
  geo.userData.spacefaceBatchKey = source.userData.spacefaceBatchKey + '|cleaved:' + level + ':' + layer;
  geo.userData.spacefaceSharedAsset = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  shapes.set(source, geo);
  source.addEventListener('dispose', function retire() {
    source.removeEventListener('dispose', retire);
    shapes.delete(source);
    geo.dispose();
  });
  return geo;
}

export function fitRescueBoulder(root, bounds, scale) {
  const local = new Matrix4().makeScale(...bounds.size).setPosition(...bounds.center).premultiply(
    new Matrix4().makeScale(scale, scale, scale));
  root.updateMatrixWorld(true);
  local.premultiply(root.matrixWorld);
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material?.userData?.spacefaceRescueRock) return;
    const label = mesh.material.userData.spacefaceAuthoredMaterialName;
    if (!['Material_Stone', 'Material_Stone_deep', 'Material_Stone_strata'].includes(label)) return;
    const layer = /deep/i.test(label) ? 1 : /strata/i.test(label) ? 2 : 0;
    const lod = mesh.userData.spacefaceTags?.lod;
    mesh.geometry = cut(mesh.geometry, lod === 'lod2' ? 2 : lod === 'lod1' ? 1 : 0, layer,
      mesh.matrixWorld.clone().invert().multiply(local));
  });
}
