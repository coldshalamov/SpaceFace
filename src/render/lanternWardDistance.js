// At the far end of the harbour most fittings occupy a fraction of a pixel.
// Keep the authored plates and pipes in their own pivot, batched by vertex
// colour. The live lamps, household marks, workers and damage stay independent.
import * as THREE from 'three';
import { projectedWidthPx } from './lod.js';

const mounted = new WeakMap();

const GROUPS = new Set([
  'Shore_Service_Spine', 'Service_Cut_Cheek', 'Fallen_Mast',
  'Utility_Shutter_Fixed', 'Repair_Shutter', 'Family_Receiver_Fixed',
  'Family_Lamp_Cage', 'Retainer', 'Swivel_Brace',
]);

/** Build the same broad shapes from their authored dimensions, before merging. */
export function wardSilhouette(prefix, materials) {
  if (!GROUPS.has(prefix)) return null;
  const plates = [];
  let count = 0, indices = 0;
  // Keep the original dark seat under the three exposed family strokes.
  const seat = prefix === 'Family_Receiver_Fixed' || prefix === 'Family_Lamp_Cage';
  const replaces = finish => finish !== 'warm' && !(seat && finish === 'dark');
  return {
    take(g, finish, transform, length, height, width) {
      if (!replaces(finish)) return;
      let geometry;
      if (length > 0) {
        if (Math.max(length, height, width) < 1.25) return;
        geometry = new THREE.BoxGeometry(length, height, width);
      } else if (g.type === 'CylinderGeometry') {
        const p = g.parameters;
        if (Math.max(2 * p.radiusTop, 2 * p.radiusBottom, p.height) < 1.25) return;
        geometry = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, 8);
      } else if (g.type === 'TorusGeometry') {
        const p = g.parameters;
        if (p.radius < 1.25) return;
        geometry = new THREE.TorusGeometry(p.radius, p.tube, 3, 12, p.arc);
      } else if (g.parameters?.shapes?.holes?.length) {
        // The open annulus is the docking target, including at distance.
        geometry = g.clone();
      } else return;
      geometry.applyMatrix4(transform);
      plates.push({ geometry, color: materials[finish].color });
      count += geometry.attributes.position.count;
      indices += geometry.index?.count ?? geometry.attributes.position.count;
    },
    replaces,
    finish() {
      if (!count) return null;
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const size = name === 'uv' ? 2 : 3;
        geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size));
      }
      const { position, normal, uv, color } = geometry.attributes;
      const index = new Uint16Array(indices);
      let offset = 0, cursor = 0;
      for (const part of plates) {
        const src = part.geometry.attributes;
        const elements = part.geometry.index?.array;
        const length = elements?.length ?? src.position.count;
        for (let i = 0; i < length; ++i) index[cursor++] = offset + (elements ? elements[i] : i);
        position.array.set(src.position.array, offset * 3);
        normal.array.set(src.normal.array, offset * 3);
        uv.array.set(src.uv.array, offset * 2);
        const { r, g, b } = part.color;
        const end = offset + src.position.count;
        for (; offset < end; offset++) color.setXYZ(offset, r, g, b);
        part.geometry.dispose();
      }
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      return geometry;
    },
  };
}

// The generic view resolver supplies a projected radius in CSS pixels.
// Select by the largest omitted fitting, so the portable lamp and the much
// longer pier both recover their fittings at the same approach distance.
export function attachWardDistance(root, radius) {
  const near = [], far = [];
  root.traverse(node => {
    if (node.userData.wardDetail === 'near') near.push(node);
    if (node.userData.wardDetail === 'far') far.push(node);
  });
  if (!far.length) return;
  root.userData.lod = {
    level: 'lod0', lastPx: Infinity, radius,
    resolve(px) {
      this.lastPx = px;
      // Promote immediately on approach. The gap prevents camera bob from
      // alternating levels. LOD1 keeps the live service-motion callback.
      if (!(px > 0) || px > radius * 2.6) this.level = 'lod0';
      else if (px < radius * 2.05) this.level = 'lod1';
      return this.level;
    },
  };
  root.userData.updateLod = level => {
    const full = level === 'lod0';
    for (const part of near) part.visible = full;
    for (const part of far) part.visible = !full;
  };

  // Only live scene roots participate. A warm holder, retired body or root
  // transferred between scenes cannot leave an entry in its former scene.
  let residents = null;
  function unmount() {
    if (!residents) return;
    const at = residents.indexOf(root);
    if (at >= 0) {
      residents[at] = residents[residents.length - 1];
      residents.pop();
    }
    residents = null;
  }
  function mount() {
    unmount();
    const scene = root.parent;
    if (!scene?.isScene) return;
    residents = mounted.get(scene);
    if (!residents) mounted.set(scene, residents = []);
    residents.push(root);
  }
  root.addEventListener('added', mount);
  root.addEventListener('removed', unmount);
  return () => {
    unmount();
    root.removeEventListener('added', mount);
    root.removeEventListener('removed', unmount);
  };
}

// The chase camera can still see a parked pier outside the pose query's
// tabletop bounds. Resolve those roots from the camera about to draw them,
// before the crowd borrows any visible leaves. Do not scan the whole scene.
export function resolveParkedWard(scene, camera, viewport, frame) {
  const roots = mounted.get(scene);
  if (!roots?.length || !camera || !viewport) return;
  for (let i = 0; i < roots.length; ++i) {
    const root = roots[i], data = root.userData;
    // geometryPending tracks the upload queue. Parked roots outside the
    // query can still draw while queued. Switch only leaves of the visible
    // root, leaving admission, root visibility and residency to their owners.
    if (!root.visible || root.parent !== scene || data.pipelinesPending) continue;
    const record = frame?.byId?.get(data.presentationEntityId);
    if (record?.mesh === root && record.seenFrame === frame.frameId && record.inView
        && data._appliedLodLevel != null) continue;
    const level = data.lod.resolve(projectedWidthPx(root.position, data.lod.radius, camera, viewport));
    if (data._appliedLodLevel === level) continue;
    data.updateLod(level);
    data._appliedLodLevel = level;
  }
}
