// Draws the solid things of a room twice: first only how far away they are, which costs next to nothing, then what they
// look like, and by then the chip knows which of them nobody sees. It pays where many things stand behind each other
// (furnace hall: 36 ms to 21) and costs where they do not (tunnel, climb: 2 to 5 ms lost). Measure before adding a room.
import * as T from 'three';

const look = side => new T.MeshBasicMaterial({ side, colorWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });

/** Call once, when the room is built and before it is rehearsed. What is added later is drawn as usual. */
export function depthFirst(root) {
  const looks = [], solid = [];
  root.traverse(o => {
    const m = o.material;
    if (o.isMesh && !o.isSkinnedMesh && m?.isMeshStandardMaterial && !m.transparent && !m.alphaTest && m.depthWrite) solid.push(o);
  });
  for (const of of solid) {
    const side = of.material.side, twin = of.isInstancedMesh ? new T.InstancedMesh(of.geometry, null, 1) : new T.Mesh(of.geometry);
    twin.material = looks[side] ??= look(side);
    // It is the same thing: whatever its room does to it, swaps, hides or moves, happens here too.
    for (const key of ['geometry', 'layers', 'frustumCulled', ...of.isInstancedMesh ? ['count', 'instanceMatrix', 'boundingSphere'] : []]) {
      Object.defineProperty(twin, key, { get: () => of[key], set(v) { if (key === 'boundingSphere') of[key] = v; } });
    }
    twin.renderOrder = -1000;
    twin.name = 'depth';
    of.add(twin);
  }
  return solid.length;
}
