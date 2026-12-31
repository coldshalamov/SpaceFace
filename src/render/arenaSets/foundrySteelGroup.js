import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4 } from 'three';
import { createRowPublisher } from '../dynamicBufferRanges.js';
import { withSteelIslands } from './foundrySteelSheet.js';
import { freezeStaticMatrix } from './stageDeckUtils.js';

const NO_TINT = new Float32Array(3).fill(1);
const seat = new Matrix4();

/** Copies rows into place and queues only the ones that differ. */
function copyRows(array, publisher, at, count, itemSize, source, from = 0) {
  const start = at * itemSize, end = start + count * itemSize;
  let first = start, last = end;
  while (first < end && array[first] === source[from + first - start]) first++;
  if (first === end) return;
  while (array[last - 1] === source[from + last - 1 - start]) last--;
  for (let i = first; i < last; i++) array[i] = source[from + i - start];
  const row = Math.floor(first / itemSize);
  publisher.mark(row, Math.ceil(last / itemSize) - row);
}

/**
 * One draw for the hall parts that wear one steel and one shape. The machinery, doors, presses and crane
 * each keep their own mesh, which their own code still poses, tints, hides and packs. Those meshes sit on
 * no layer: only this carrier is drawn, and it takes a part's rows again only when that part changed.
 * Rows go in the order the parts were added, which is the order their own draws had. `reach` is a sphere
 * around everywhere the parts can go; without one the parts span the hall and the group is always drawn.
 */
export function createFoundrySteelGroup(root, name, geometry, capacity, { receiveShadow, reach = null }) {
  const view = withSteelIslands(geometry, Array(capacity).fill([]));
  const islands = view.attributes.foundryIsland;
  const mesh = freezeStaticMatrix(new InstancedMesh(view, null, capacity));
  mesh.name = name;
  mesh.receiveShadow = receiveShadow;
  mesh.boundingSphere = reach;
  mesh.frustumCulled = reach !== null;
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.count = 0;
  mesh.visible = false;
  const { instanceMatrix, instanceColor } = mesh;
  for (const attribute of [islands, instanceMatrix, instanceColor]) attribute.setUsage(DynamicDrawUsage);
  const matrices = createRowPublisher(instanceMatrix), colors = createRowPublisher(instanceColor);
  const finishes = createRowPublisher(islands);
  const parts = [];
  root.add(mesh);

  function take(part, at, count) {
    const { mesh: { instanceMatrix: pose, instanceColor: tint, geometry: shape, matrix }, still } = part;
    if (still) copyRows(instanceMatrix.array, matrices, at, count, 16, pose.array);
    else for (let i = 0; i < count; i++) {
      seat.fromArray(pose.array, i * 16).premultiply(matrix);
      copyRows(instanceMatrix.array, matrices, at + i, 1, 16, seat.elements);
    }
    if (tint) copyRows(instanceColor.array, colors, at, count, 3, tint.array);
    else for (let i = 0; i < count; i++) copyRows(instanceColor.array, colors, at + i, 1, 3, NO_TINT);
    copyRows(islands.array, finishes, at, count, 4, shape.attributes.foundryIsland.array);
  }

  return {
    mesh,
    add(part, still = true) {
      const reserved = parts.reduce((sum, { mesh: { instanceMatrix: { count } } }) => sum + count, 0);
      if (reserved + part.instanceMatrix.count > capacity) throw new RangeError(`${name} has no room for ${part.name}`);
      part.layers.disableAll();
      parts.push({ mesh: part, still, at: -1, count: -1, pose: -1, tint: -1, finish: -1, matrix: new Matrix4() });
    },
    /** After the hall has posed, packed and cut away its parts for this picture. */
    publish() {
      let at = 0;
      for (const part of parts) {
        const source = part.mesh, count = source.visible ? source.count : 0;
        const pose = source.instanceMatrix.version, tint = source.instanceColor?.version ?? -1;
        const finish = source.geometry.attributes.foundryIsland.version;
        if (count && (part.at !== at || part.count !== count || part.pose !== pose || part.tint !== tint
          || part.finish !== finish || (!part.still && !part.matrix.equals(source.matrix)))) {
          take(part, at, count);
          part.pose = pose; part.tint = tint; part.finish = finish;
          part.matrix.copy(source.matrix);
          part.count = count;
        }
        part.at = count ? at : -1; // another part's rows lie there now
        at += count;
      }
      mesh.material = parts[0].mesh.material;
      if (mesh.count !== at) mesh.count = at;
      mesh.visible = at > 0;
      matrices.flush(); colors.flush(); finishes.flush();
    },
  };
}
