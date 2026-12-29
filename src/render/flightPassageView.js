import * as THREE from 'three';
import { PASSAGE_BY_SECTOR, PASSAGE_ENTRY, PASSAGE_EXIT } from '../data/flightPassages.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { readFrameOrigin } from './frameCoordinates.js';
import { activeAuthoredRace } from '../systems/racingSteer.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';

// A pair of gold studs marks the next bend, two blue rails descend to
// the belly of the hull. All lamps are local to one set, with no per-lamp
// scene nodes, updates, point lights, transparent layers or shadow passes.
const GOLD = 0xffba43;
const BLUE = 0x42caff;
const LAMP = 0xe6faff;
const DARK = 0x28506c;

// Keep the rig's own zoom spring and all manual controls. The entrance gets
// a longer sightline to the first turn in the default Adventure composition.
export function passageApproach(state, pilot) {
  const id = state.world?.currentSectorId;
  const site = PASSAGE_BY_SECTOR[id];
  if (!site || !pilot?.pos || state.mode !== 'flight' || state.ui?.docked
    || (state.run?.kind === 'survival' && state.run.phase !== 'inactive')) return 0;
  const sector = sectorGlobalOrigin(id);
  const x = pilot.pos.x - sector.x - site.center[0];
  const z = pilot.pos.z - sector.z - site.center[1];
  const d2 = x * x + z * z;
  if (d2 >= 650 ** 2 || isRacingCorridorSession(state) || activeAuthoredRace(state)) return 0;
  const t = Math.min(1, (650 - Math.sqrt(d2)) / 360);
  return t * t * (3 - 2 * t);
}

// Keep the stern eye below the structure on a committed dive. Pitch and
// height still follow the actual ship. At deck height custom rigs are intact.
export function lowPassageEye(pose, shipY, mix, approach) {
  if (!(approach > 0) || !(shipY < -20) || !(mix > 0)) return;
  const t = Math.min(1, (-shipY - 20) / 26) * approach * mix ** 3;
  pose.eyeY += Math.min(0, shipY + 11 - pose.eyeY) * t;
}

function mountLights(root, site) {
  const m = new THREE.Matrix4(), color = new THREE.Color();
  let count = 0;
  function bar(x, y, z, w, h, d, yaw, tint) {
    m.makeRotationY(-yaw);
    m.scale(size.set(w, h, d));
    m.setPosition(x, y, z);
    root.setMatrixAt(count, m);
    root.setColorAt(count++, color.setHex(tint));
  }
  const size = new THREE.Vector3();
  const first = site.spans[0][2], last = site.spans[site.spans.length - 1][2];
  for (const sign of [-1, 1]) {
    const mouth = sign < 0 ? PASSAGE_ENTRY : PASSAGE_EXIT;
    const edge = sign < 0 ? first : last;
    for (const side of [-1, 1]) {
      // Wide white threshold, open through the centre. Dots get closer
      // to the keel and descend with the approach, in either direction.
      bar(side * 46, 0, mouth, 19, 1.8, 2, 0, LAMP);
      bar(side * 37, -3, mouth, 2, 7, 2, 0, BLUE);
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        bar(side * (37 - 9 * t), -8 - 51 * t, mouth + (edge - mouth) * t,
          2.2, 1.8, 10, 0, BLUE);
      }
    }
  }
  for (const [, , z] of site.spans) {
    for (const side of [-1, 1]) {
      bar(side * 34, -60, z, 2.5, 2, 27, 0, BLUE);
      for (const end of [-1, 1]) {
        bar(side * 34, -53, z + end * 14, 2, 12, 2, 0, DARK);
        bar(side * 34, -46, z + end * 14, 2.6, 4, 2.6, 0, LAMP);
      }
    }
  }
  const path = [[0, PASSAGE_ENTRY], ...site.flank, [0, PASSAGE_EXIT]];
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i], [px, pz] = path[i - 1];
    const yaw = Math.atan2(z - pz, x - px);
    const n = Math.ceil(Math.hypot(z - pz, x - px) / 46);
    for (let j = 1; j < n; j++) {
      bar(px + (x - px) * j / n, -9, pz + (z - pz) * j / n, 9, 1.6, 2, yaw, GOLD);
    }
    if (i === path.length - 1) continue;
    for (const side of [-1, 1]) {
      bar(x - Math.sin(yaw) * side * 15, -8, z + Math.cos(yaw) * side * 15, 7, 4, 3, yaw, GOLD);
    }
  }
  root.count = count;
  root.instanceMatrix.needsUpdate = true;
  root.instanceColor.needsUpdate = true;
  root.computeBoundingSphere();
  root.rotation.y = -site.rot;
}

export function createPassageView(scene, state) {
  const origin = {};
  let root, current;
  return {
    frame() {
      const site = PASSAGE_BY_SECTOR[state.world?.currentSectorId];
      const pilot = site && state.entities?.get(state.playerId);
      if (!pilot?.pos || state.mode !== 'flight' || state.ui?.docked
        || (state.run?.kind === 'survival' && state.run.phase !== 'inactive')) {
        if (root) root.visible = false;
        return;
      }
      const sector = sectorGlobalOrigin(site.sectorId);
      const x = sector.x + site.center[0], z = sector.z + site.center[1];
      if ((pilot.pos.x - x) ** 2 + (pilot.pos.z - z) ** 2 > 1050 ** 2
          || isRacingCorridorSession(state) || activeAuthoredRace(state)) {
        if (root) root.visible = false;
        return;
      }
      if (site !== current) {
        if (!root) {
          root = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshBasicMaterial({ toneMapped: false }), 128);
          root.name = 'Passage running lights';
          root.raycast = () => {};
          scene.add(root);
        }
        mountLights(root, site);
        current = site;
      }
      readFrameOrigin(state, origin);
      root.position.set(x - origin.x, 0, z - origin.z);
      root.visible = true;
    },
    dispose() {
      if (!root) return;
      root.removeFromParent();
      root.geometry.dispose();
      root.material.dispose();
      root.dispose();
      root = current = null;
    },
  };
}
