import * as THREE from 'three';
import { DEG, PASSAGE_BY_SECTOR, PASSAGE_ENTRY, PASSAGE_EXIT } from '../data/flightPassages.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { SHIP_SILHOUETTES } from '../data/shipSilhouettes.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { readFrameOrigin } from './frameCoordinates.js';
import { activeAuthoredRace, RACING_RIG_DEFAULT, resolveSteeringView } from '../systems/racingSteer.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';

// A pair of gold studs marks the next bend, two blue rails descend to
// the belly of the hull. All lamps are local to one set, with no per-lamp
// scene nodes, updates, point lights, transparent layers or shadow passes.
const GOLD = 0xffb453;
const BLUE = 0x53ccff;
const LAMP = 0xe6faff;
const DARK = 0x365777;
const SALVAGE = 0xce94ff;
const BANK = 0xff6276;
const CREST = 0x9dff72;

function nearestSquare(site, x, z) {
  const vault = VAULT_BY_SECTOR[site.sectorId];
  const d = x * x + z * z;
  if (!vault) return d;
  return Math.min(d, (x - vault.offset * site.cos) ** 2 + (z - vault.offset * site.sin) ** 2);
}

// Keep the rig's own zoom spring and all manual controls. The entrance gets
// a longer sightline to the first turn in the default Adventure composition.
export function passageApproach(state, pilot, framing) {
  const id = state.world?.currentSectorId;
  const site = PASSAGE_BY_SECTOR[id];
  if (!site || !pilot?.pos || state.mode !== 'flight' || state.ui?.docked
    || (state.run?.kind === 'survival' && state.run.phase !== 'inactive')) return 0;
  const sector = sectorGlobalOrigin(id);
  const x = pilot.pos.x - sector.x - site.center[0];
  const z = pilot.pos.z - sector.z - site.center[1];
  const d2 = nearestSquare(site, x, z);
  if (d2 >= 650 ** 2 || isRacingCorridorSession(state) || activeAuthoredRace(state)) return 0;
  const t = Math.min(1, (650 - Math.sqrt(d2)) / 360);
  const mix = t * t * (3 - 2 * t);
  if (framing) {
    // Bias the ordinary look-ahead spring down the deck. Both adjoining
    // rooms use the same axis, so passing between them never flips focus.
    const run = Math.max(-300, Math.min(300, x * site.sin - z * site.cos));
    framing.passageX = -site.sin * run * .32 * mix;
    framing.passageZ = site.cos * run * .32 * mix;
  }
  return mix;
}

// From the default stern rig the top of a crest would start above the
// windscreen. Ease the rig back and sight along the deck at either mouth.
// Steering, pitch, pointer and the solid-clearance solver keep their owners.
export function frameCrest(state, p, rig) {
  const site = PASSAGE_BY_SECTOR[state.world?.currentSectorId];
  if (!site?.crest || !p?.pos || p.pos.y < -45 || state.settings?.gameplay?.racingRigCustom
      || rig.distance !== RACING_RIG_DEFAULT.distance || rig.height !== RACING_RIG_DEFAULT.height
      || rig.lookAhead !== RACING_RIG_DEFAULT.lookAhead || !passageApproach(state, p)) return;
  const sector = sectorGlobalOrigin(site.sectorId);
  const dx = p.pos.x - sector.x - site.center[0], dz = p.pos.z - sector.z - site.center[1];
  const x = dx * site.cos + dz * site.sin, z = dz * site.cos - dx * site.sin;
  const align = -Math.sign(z) * Math.sin(p.rot - site.rot);
  const t = Math.min(1, (Math.abs(z) - 35) / 182, (505 - Math.abs(z)) / 172,
    (125 - Math.abs(x)) / 91, (align - 0.6) * 3, 1 + (p.pos.y || 0) / 45);
  if (!(t > 0)) return;
  const ease = t * t * (3 - 2 * t);
  rig.distance += 45 * ease;
  rig.lookAhead += 130 * ease;
}

// Keep the stern eye below the structure on a committed dive. Pitch and
// height still follow the actual ship. At deck height custom rigs are intact.
export function lowPassageEye(pose, shipY, mix, approach) {
  if (!(approach > 0) || !(shipY < -20) || !(mix > 0)) return;
  const t = Math.min(1, (-shipY - 20) / 26) * approach * mix ** 3;
  pose.eyeY += Math.min(0, shipY + 11 - pose.eyeY) * t;
}

// Recess a glass tube between two chamfered collars. The six facets take
// different amounts of bounce light. The exposed filament catches a bright
// streak from above and both sides, even when there is no local light.
function navigationLamp() {
  const profile = [
    [-0.5, 0, 0.23], [-0.49, 0.33, 0.72], [-0.45, 0.5, 0.18], [-0.36, 0.5, 0.08],
    [-0.33, 0.41, 0.48], [-0.31, 0.32, 0.07], [-0.3, 0.32, 1.15],
  ];
  for (let i = profile.length - 1; i >= 0; i--) {
    const [x, r, l] = profile[i];
    profile.push([-x, r, l]);
  }
  const pos = [], colors = [], indices = [];
  for (let j = 0; j < 6; j++) {
    const shade = [0.78, 1.8, 0.78, 0.43, 0.65, 0.43][j];
    for (let i = 0; i < profile.length; i++) {
      const [x, r, l] = profile[i];
      for (const angle of [j * Math.PI / 3, (j + 1) * Math.PI / 3]) {
        pos.push(x, r * Math.sin(angle), r * Math.cos(angle));
        const light = shade * l;
        colors.push(light * 0.91, light, light * 1.12);
      }
      if (i) {
        const b = pos.length / 3 - 4;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

function mountLights(root, site) {
  const m = new THREE.Matrix4(), color = new THREE.Color();
  const size = new THREE.Vector3();
  let count = 0;
  function bar(x, y, z, w, h, d, yaw, tint) {
    if (d > w && d > h) m.makeRotationY(-yaw - Math.PI / 2).scale(size.set(d, h, w));
    else if (h > w) m.makeRotationZ(Math.PI / 2).scale(size.set(h, w, d));
    else m.makeRotationY(-yaw).scale(size.set(w, h, d));
    m.setPosition(x, y, z);
    root.setMatrixAt(count, m);
    root.setColorAt(count++, color.setHex(tint));
  }
  const first = site.spans[0][2], last = site.spans[site.spans.length - 1][2];
  for (const sign of [-1, 1]) {
    const mouth = sign < 0 ? PASSAGE_ENTRY : PASSAGE_EXIT;
    const edge = sign < 0 ? first : last;
    for (const side of [-1, 1]) {
      // Wide white threshold, open through the centre. Dots get closer
      // to the keel and descend with the approach, in either direction.
      bar(side * 46, 0, mouth, 19, 1.8, 2, side * sign * 0.21, LAMP);
      bar(side * 37, -3, mouth, 2, 7, 2, 0, BLUE);
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        bar(side * (37 - 9 * t), -8 - 51 * t, mouth + (edge - mouth) * t,
          1.75, 1.7, 10, 0, BLUE);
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
      bar(px + (x - px) * j / n, -6, pz + (z - pz) * j / n, 9, 1.7, 1.8, yaw, GOLD);
    }
    if (i === path.length - 1) continue;
    for (const side of [-1, 1]) {
      bar(x - Math.sin(yaw) * side * 16, -6, z + Math.cos(yaw) * side * 16, 10, 2.7, 2.7, yaw - side * 0.42, GOLD);
    }
  }
  const vault = VAULT_BY_SECTOR[site.sectorId];
  if (vault) {
    for (const side of [-1, 1]) {
      bar(vault.offset + side * 54, 0, PASSAGE_ENTRY, 26, 3, 3, -side * 0.32, SALVAGE);
      bar(vault.offset + side * 43, -5, PASSAGE_ENTRY + 4, 3, 11, 3, 0, LAMP);
    }
    for (const [, x, z, length, yaw, low] of vault.bars) {
      if (!low) continue;
      for (const side of [-1, 1]) {
        const along = side * Math.min(length * 0.24, 33);
        bar(vault.offset + x + along * Math.cos(yaw * DEG), -48, z + along * Math.sin(yaw * DEG),
          2.8, 2.8, 28, yaw * DEG, BLUE);
      }
    }
  }
  if (site.bank) {
    const [, x, z, length, yaw] = site.bars[site.bank.index];
    const a = yaw * DEG;
    // Pink chevrons on the two ends, facing the centre of the bank.
    for (const sign of [-1, 1]) {
      const along = sign * length * 0.38;
      for (const side of [-1, 1]) {
        const across = side * 4;
        // The conveyor's top rail sits at 7.5 over its 28.15 WU reference span.
        bar(x + along * Math.cos(a) - across * Math.sin(a), 0.28 * length,
          z + along * Math.sin(a) + across * Math.cos(a), 13, 2.6, 2.6, a + sign * side * 0.8, BANK);
      }
    }
  }
  // In Chase the green line rises above the blue dive and returns toward
  // the deck. Leave gaps between the lights so the pilot can aim through
  // them. Keep these last so the overhead rig can omit them in one count.
  const levelCount = count;
  for (const [z, altitude, radius] of site.crest || []) {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      m.makeRotationZ(a + Math.PI / 2).scale(size.set(radius * 0.52, 2.3, 2.3));
      m.setPosition(Math.cos(a) * radius, altitude + Math.sin(a) * radius, z);
      root.setMatrixAt(count, m);
      root.setColorAt(count++, color.setHex(CREST));
    }
  }
  root.count = count;
  root.instanceMatrix.needsUpdate = true;
  root.instanceColor.needsUpdate = true;
  root.computeBoundingSphere();
  root.rotation.y = -site.rot;
  return { levelCount, chaseCount: count };
}

// Only paint the pixels hidden by something nearer than the hull. The
// ordinary ship still shows through the slats in a rail, and the solid never
// changes position, material, or targetability when the pilot swaps views.
function hullEcho(path) {
  const canvas = document.createElement('canvas');
  canvas.width = 288;
  canvas.height = 168;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(6, 6);
  ctx.lineJoin = 'round';
  const shapes = [...path.matchAll(/ d="([^"]+)"/g)].map(m => new Path2D(m[1]));
  const silhouette = shapes[0];
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = '#09192e';
  ctx.stroke(silhouette);
  ctx.fillStyle = '#063b56e0';
  ctx.fill(silhouette, 'evenodd');
  ctx.save();
  ctx.clip(silhouette, 'evenodd');
  ctx.fillStyle = '#2f97b9';
  for (let i = 0; i < 28; i += 2.25) ctx.fillRect(0, i, 48, 0.55);
  ctx.restore();
  ctx.fillStyle = '#65d8ff';
  for (const inset of shapes.slice(1)) ctx.fill(inset, 'evenodd');
  ctx.lineWidth = 0.93;
  ctx.strokeStyle = '#b4faff';
  ctx.stroke(silhouette);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false,
    depthWrite: false, depthFunc: THREE.GreaterDepth });
  const echo = new THREE.Mesh(new THREE.PlaneGeometry(48, 28).rotateX(-Math.PI / 2), material);
  echo.name = 'Underpass hull echo';
  echo.frustumCulled = false;
  echo.raycast = () => {};
  return echo;
}

export function createPassageView(scene, state, renderer) {
  const origin = {};
  let root, current, echo, hull, lights;
  const eye = new THREE.Vector3(), center = new THREE.Vector3(), size = new THREE.Vector3();
  function releaseEcho() {
    if (!echo) return;
    echo.removeFromParent();
    echo.material.map.dispose();
    echo.material.dispose();
    echo.geometry.dispose();
    echo = null;
  }
  function underCover(_renderer, _scene, camera) {
    const pilot = state.entities.get(state.playerId);
    const ship = renderer._meshes?.get(state.playerId);
    if (!ship?.visible || !pilot) { echo.matrixWorld.makeScale(0, 0, 0); return; }
    center.setFromMatrixPosition(ship.matrixWorld);
    eye.setFromMatrixPosition(camera.matrixWorld);
    // Bring the projection just ahead of the ship's own depth, shrinking
    // about the eye to keep its screen footprint fixed at every zoom.
    const t = Math.min(0.35, pilot.radius / Math.max(1, center.distanceTo(eye)));
    center.lerp(eye, t);
    const unit = pilot.radius * 1.84 / 45 * (camera.isPerspectiveCamera ? 1 - t : 1);
    echo.matrixWorld.makeRotationY(ship.rotation.y).scale(size.setScalar(unit)).setPosition(center);
  }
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
      if (nearestSquare(site, pilot.pos.x - x, pilot.pos.z - z) > 1050 ** 2
          || isRacingCorridorSession(state) || activeAuthoredRace(state)) {
        if (root) root.visible = false;
        return;
      }
      if (site !== current) {
        if (!root) {
          root = new THREE.InstancedMesh(navigationLamp(),
            new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true }), 128);
          root.name = 'Passage running lights';
          root.raycast = () => {};
          scene.add(root);
        }
        lights = mountLights(root, site);
        current = site;
      }
      readFrameOrigin(state, origin);
      root.position.set(x - origin.x, 0, z - origin.z);
      const chase = (site.crest || pilot.pos.y < -19) && resolveSteeringView(state) === 'racing';
      root.count = chase ? lights.chaseCount : lights.levelCount;
      root.visible = true;
      if (echo) echo.visible = false;
      if (!renderer || !(pilot.pos.y < -19) || chase) return;
      const id = pilot.data?.defId;
      if (hull !== id) {
        releaseEcho();
        hull = id;
        if (SHIP_SILHOUETTES[id] && typeof Path2D === 'function' && typeof document !== 'undefined') {
          echo = hullEcho(SHIP_SILHOUETTES[id]);
          if (echo) {
            root.add(echo);
            echo.onBeforeRender = underCover;
          }
        }
      }
      if (echo) echo.visible = true;
    },
    dispose() {
      if (!root) return;
      releaseEcho();
      hull = null;
      root.removeFromParent();
      root.geometry.dispose();
      root.material.dispose();
      root.dispose();
      root = current = null;
    },
  };
}
