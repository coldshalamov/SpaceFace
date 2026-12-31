// One street on the inner face of Sedna's ring. The survey post's filing
// and the scanner's last close return drive it on the shared world clock.
import * as THREE from 'three';
import { RINGWORLD_GRID_READING as grid } from '../data/landmarkMissions.js';
import { readFrameOrigin } from './frameCoordinates.js';

// Source coordinates of the RingworldCityGrid decks and RingworldArcShell.
// The inner face is at r=0.460 from y=-0.040 to +0.040. Leave a gap
// between the buildings so the original surface still catches headlights.
const COUNT = 18;
const step = 4.1 / COUNT;
const bearing = i => (i - 8.5) * step;
const radius = i => (i % 2 ? 0.68 : 0.56);
const AMBER = 0xffae4d, WARM = 0xffdf94, ICE = 0x77dff9, BLUE = 0x4797ce;

function makeStreet(scene) {
  // One box mesh for the whole neighbourhood, with baked face shading.
  // Only window colours change. The unlit architecture is already present
  // when the pilot first comes to identify the Arc.
  const geometry = new THREE.BoxGeometry();
  const normals = geometry.attributes.normal, tint = [];
  for (let i = 0; i < normals.count; i++) {
    const shade = normals.getY(i) > 0 ? 1 : normals.getX(i) < 0 ? 0.87 : normals.getZ(i) < 0 ? 0.62 : 0.42;
    tint.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({
    toneMapped: false, vertexColors: true,
  }), COUNT * 64);
  mesh.name = 'The answering street';
  mesh.raycast = () => {};
  const pose = new THREE.Matrix4(), local = new THREE.Matrix4(), block = new THREE.Matrix4();
  const ink = new THREE.Color(), piers = [];
  let count = 0;
  function box(color, x, y, z, w, h, d) {
    block.multiplyMatrices(pose, local.makeScale(w, h, d).setPosition(x, y, z));
    mesh.setMatrixAt(count, block);
    mesh.setColorAt(count, ink.setHex(color));
    return count++;
  }
  for (let i = 0; i < COUNT; i++) {
    const a = bearing(i), r = radius(i), lights = [];
    const x = r * Math.cos(a), z = r * Math.sin(a);
    pose.makeRotationY(-a).setPosition(x, 0, z);
    const lit = (color, ...shape) => {
      const slot = box(0x102a33, ...shape);
      ink.setHex(color);
      lights.push({ slot, r: ink.r, g: ink.g, b: ink.b });
    };
    // Stepped towers and a lift facing the hollow. The staggered crown
    // breaks the skyline when the pilot banks across the inner rim.
    const side = i % 2 ? -1 : 1;
    const accent = i % 3 === 0 ? WARM : ICE;
    lit(ICE, -0.012, 0.086, 0, 0.004, 0.002, 0.088);
    lit(accent, -0.041, 0.086, 0, 0.063, 0.002, 0.003);
    box(0x285161, -0.072, 0.064, 0, 0.006, 0.045, 0.010);
    lit(ICE, -0.076, 0.067, 0, 0.002, 0.041, 0.002);
    for (const s of [-1, 1]) {
      const stories = 2 + ((i * 3 + s + 1) % 5);
      const ht = stories * 0.006, offset = 0.022 * s;
      box(0x254655, 0.026, 0.085 + ht / 2, offset, 0.042, ht, 0.027);
      box(0x46717c, 0.028, 0.088 + ht, offset, 0.024, 0.006, 0.013);
      lit(s === side ? WARM : ICE, 0.028, 0.092 + ht, offset, 0.016, 0.002, 0.004);
      for (let k = 0; k < stories; k++) {
        lit(k % 3 === 1 ? BLUE : accent, 0.004, 0.088 + k * 0.006, offset, 0.002, 0.0017, 0.021);
      }
      for (let k = 0; k < 3; k++) {
        const along = s * (0.012 + k * 0.011);
        lit(k === 1 ? AMBER : WARM, -0.047, 0.086, along, 0.029 - 0.006 * k, 0.003, 0.004);
        lit(k === 1 ? AMBER : WARM, -0.071, 0.068, along, 0.003, 0.009, 0.004);
      }
    }
    // Three buildings hang from the inner lip of each pier. Switch the
    // tall side and interrupt the windows at maintenance floors.
    const wall = 0.46 - r;
    box(0x45747b, wall - 0.002, 0.038, 0, 0.012, 0.004, 0.092);
    for (let j = -1; j <= 1; j++) {
      const floors = 4 + ((i * 3 + side * j * 2 + 2) % 5);
      const h = floors * 0.008, front = wall - (j === 0 ? 0.017 : 0.012);
      const bay = j * 0.028;
      box(j === 0 ? 0x203c50 : 0x153942, front + 0.009, 0.036 - h / 2, bay, 0.018, h, 0.024);
      box(0x336477, front + 0.004, 0.035 - h, bay, 0.010, 0.003, 0.026);
      lit(j === 0 ? accent : BLUE, front - 0.001, 0.036 - h / 2, bay + side * 0.010, 0.002, h, 0.001);
      for (let k = 0; k < floors; k++) {
        if ((k + i + j) % 4 === 2) continue;
        const light = (k + j + i) % 3 === 0 ? WARM : j === 0 ? ICE : AMBER;
        lit(light, front - 0.001, 0.032 - k * 0.008, bay - side * 0.002, 0.002, 0.0015, 0.016);
      }
    }
    if (i === 0) {
      // A service lift stops at the exposed end of the wall. Its landing
      // answers on the first street circuit, dark until the reading returns.
      const cut = -2.147;
      pose.makeRotationY(-cut).setPosition(.46*Math.cos(cut), 0, .46*Math.sin(cut));
      box(0x304456, -.021,.007,0, .056,.008,.052);
      box(0x536266, -.008,.031,0, .017,.046,.028);
      box(0x162331, -.027,.015,.017, .034,.013,.012);
      lit(AMBER, -.05,.011,0, .002,.004,.05);
      lit(WARM, -.017,.04,0, .003,.005,.019);
    }
    piers.push({ x, z, lights, brightness: 0 });
  }
  mesh.count = count;
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  return { mesh, piers, origin: {} };
}

export function disposeSednaStreet(renderer) {
  const street = renderer._sednaStreet;
  if (!street) return;
  const { mesh } = street;
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
  renderer._sednaStreet = null;
}

function arcMarker(row) { return row.poiId === grid.poiId; }

export function presentSednaStreet(renderer, now) {
  const { state, scene } = renderer;
  const w = state?.world;
  if (w?.currentSectorId !== grid.sectorId || state.mode !== 'flight') return disposeSednaStreet(renderer);
  const id = w.activeSector?.pois?.find(arcMarker)?.id;
  const arc = state.entities.get(id), p = state.entities.get(state.playerId);
  const model = renderer._meshes?.get(id);
  const deck = model?.getObjectByName('GLTFKit_place_sedna_ringworld_arc');
  if (!scene || !p?.alive || !arc?.alive || arc.data?.poiId !== grid.poiId || !model?.visible
      || !deck?.visible || model.userData.authoredAssetState !== 'authored'
      || state.ui?.docked || Math.hypot(arc.pos.x - p.pos.x, arc.pos.z - p.pos.z) > 1050) {
    if (renderer._sednaStreet) renderer._sednaStreet.mesh.visible = false;
    return;
  }
  const street = renderer._sednaStreet ||= makeStreet(scene);
  const { mesh, piers, origin } = street;
  readFrameOrigin(state, origin);
  const rot = arc.rot || 0, scale = arc.data.placeTargetRadius;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  // The loader recentres this asymmetric slice. Keep that offset on
  // the street too or it floats west of the towers after a frame rebase.
  const { x: dx, y: dy, z: dz } = deck.position;
  mesh.position.set(arc.pos.x - origin.x + dx * cos - dz * sin,
    (arc.pos.y || 0) + dy, arc.pos.z - origin.z + dx * sin + dz * cos);
  mesh.rotation.y = -rot;
  mesh.scale.setScalar(scale);
  mesh.visible = true;
  const artifact = w.discovery?.[grid.sectorId]?.pois?.[grid.poiId]?.landmarkArtifact;
  const filed = artifact?.id === grid.artifact.id && artifact.sourceRef === grid.targetRef
    && Number.isFinite(artifact.returnedAt) && now >= artifact.returnedAt;
  if (!filed && !street.awake) return;
  street.awake = filed;
  const reduced = state.settings?.video?.motionReduce || state.settings?.video?.flashReduce
    || state.settings?.accessibility?.flashReduce;
  const scan = state.signalInvestigation?.records?.['signal:poi:poi_sedna_ringworld'];
  const again = filed && scan?.sectorId === grid.sectorId && scan.stage === 3 && scan.distance <= grid.maxRangeWu
    && scan.lastScanAt > artifact.returnedAt && scan.lastScanAt <= now;
  const elapsed = filed ? now - (again ? scan.lastScanAt : artifact.returnedAt) : 0;
  // After the sweep the nearest blocks wake as the pilot follows the bend.
  // Reduced motion retains a steady road without a traveling pulse.
  const x = (p.pos.x - origin.x - mesh.position.x) / scale, z = (p.pos.z - origin.z - mesh.position.z) / scale;
  let changed = false;
  for (let i = 0; i < COUNT; i++) {
    const pier = piers[i];
    const distance = Math.hypot(x * cos + z * sin - pier.x, z * cos - x * sin - pier.z);
    const nearby = Math.max(0, 1 - distance * 2.6);
    const age = elapsed - (again ? COUNT - 1 - i : i) * 0.26;
    const wake = Math.max(0, Math.min(1, age / 0.6, (22 - age) / 8));
    const light = !filed ? 0 : reduced ? 0.84 : 0.035 + Math.max(1.4 * wake, 2.2 * nearby * nearby);
    if (pier.brightness === light) continue;
    pier.brightness = light;
    for (const lamp of pier.lights) {
      mesh.instanceColor.setXYZ(lamp.slot, 0.005 + lamp.r * light, 0.023 + lamp.g * light, 0.033 + lamp.b * light);
    }
    changed = true;
  }
  if (changed) mesh.instanceColor.needsUpdate = true;
}
