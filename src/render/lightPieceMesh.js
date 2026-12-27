// A wreck piece taken by the Rope or telekinesis is an ordinary wreck body; this draws it with the same lump the
// light renderer drew, so grabbing one does not change what the player sees.
import * as THREE from 'three';
import { createLightHulls, createLightHullMaterial, lightHullBytes } from './lightHulls.js';
import { LIGHT_SKIN, LIGHT_SKIN_NAMES } from '../data/lightSkins.js';

/** lightSwarm's flying height. */
const BODY_Y = 0.6;
let hulls = null;

/** null until the hull file is read, or for anything that is not a grabbed piece: draw the usual wreck. */
export function lightPieceMesh(entity) {
  const slot = entity?.data?.lightRow?.slot;
  const bytes = lightHullBytes();
  if (!(slot >= 0) || !bytes) return null;
  hulls ||= createLightHulls(bytes, createLightHullMaterial());
  const hull = hulls.get(LIGHT_SKIN_NAMES[LIGHT_SKIN.piece0 + (slot % 3)]);
  if (!hull) return null;
  const mesh = new THREE.Mesh(hull.geometry, hull.material);
  mesh.position.y = BODY_Y;
  mesh.scale.setScalar(entity.radius);
  mesh.receiveShadow = true;
  // Borrowed by every piece: removing one body must not free the shape under the others.
  mesh.userData.spacefaceSharedAsset = true;
  const group = new THREE.Group().add(mesh);
  group.name = 'sf-light-grabbed-piece';
  return group;
}
