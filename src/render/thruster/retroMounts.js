// Ship-local manufactured bow retros. These are physical hull children, not an effect proxy: the
// sockets at the recessed mouths inherit the exact presented translation and yaw of their hull.
//
// Proportion guide: a brake/vernier jet is regulatory hardware — small chamber, small throat, so
// the nozzle is a short bell barely proud of the skin, mounted in a flush aperture plate on a low
// fairing blister. Real reaction-control packs (Draco, Apollo SM quads) read as a machined port
// with a stubby diverging nozzle inside, never as a tube running along the hull.
//
// Placement guide: the pack must sit ON the skin. Hull flanks taper inward toward the nose and
// differ per ship, so the station's lateral position is measured from the authored hull geometry
// at build time — a fixed halfSpan floats off a tapered bow or drowns inside a wide flank.
//
// Part contract: each side's pack is a self-contained thruster — one `Retro_Thruster_*` pivot
// owns ALL of its hardware plus its emitter socket. shipMicroMotion gimbals the pivot with
// steering demand, and because the socket is a child of the pivot the exhaust keeps firing out
// of the moving nozzle — VFX never chases a static anchor while the part swings. Authored parts
// that want the same coupling put their SOCKET_* emitter inside the articulating node the same
// way.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from '../geometryMerge.js';
import { addSocket } from '../ships/shipKit.js';
import { getEngineProfileBase, resolveEngineProfileId } from '../vfxProfiles.js';
import { retroProfileFor } from './retroProfiles.js';
import { buildSkinSeatIndex, flankSeat } from './retroSkinSeat.js';

// The throat iris. Cold, the mouth is a dark machined aperture; the retro spool runs it up to a
// lit point while the brake is held. Driven from vfx via socket.userData.retroIris.
export const RETRO_IRIS_IDLE = 0.1;
export const RETRO_IRIS_LIT = 2.4;

// The three opaque hardware buckets (fairing shell, nozzle body, trim rings) used to be one
// mesh per bucket per side: six direct draws for metal parts a few triangles across. They now
// bake into ONE vertex-coloured mesh per side — each bucket's grey is painted into a colour
// attribute at bake time and a single standard material (a compromise metalness/roughness,
// invisible at this size) draws the merged pack. Throat and iris stay separate meshes: the
// player's retro volume drives their emissiveIntensity on two different curves.
const RETRO_OPAQUE_COLOURS = ['#6e767c', '#2c3338', '#4a545c'];
const RETRO_OPAQUE_SHARED_INDEX = 3;

function createRetroOpaqueMaterial(shared = false) {
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff', vertexColors: true, metalness: 0.34, roughness: 0.48,
  });
  if (shared) {
    material.userData.spacefaceSharedAsset = true;
    material.userData.spacefaceSharedRetroHardware = true;
  }
  return material;
}

const RETRO_OPAQUE_MATERIALS = [null, null, null, createRetroOpaqueMaterial(true)];

function paintRetroGeometry(geometry, hex) {
  // These parts use vertex paint only. Keep the same position/normal/color
  // layout as the service plates so their instance rows can share a draw.
  geometry.deleteAttribute('uv');
  const colour = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colours[i * 3] = colour.r;
    colours[i * 3 + 1] = colour.g;
    colours[i * 3 + 2] = colour.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

const pairedNozzleGeometries = new WeakSet();

export function isPairedRetroNozzle(first, second) {
  if (!first || !second || first.geometry !== second.geometry
      || !pairedNozzleGeometries.has(first.geometry)) return false;
  const port = first.name.endsWith('_Port') ? first : second;
  const starboard = port === first ? second : first;
  return port.name.endsWith('_Port') && starboard.name === `${port.name.slice(0, -4)}Starboard`
    && port.parent?.name === 'Retro_Thruster_Port' && starboard.parent?.name === 'Retro_Thruster_Starboard'
    && port.parent.parent === starboard.parent.parent;
}

export function sharedRetroHardwareMaterial(mesh) {
  const index = mesh.userData.retroOpaqueMaterialIndex;
  if (!Number.isInteger(index) || mesh.isMesh !== true
    || mesh.geometry?.userData?.spacefaceSharedAsset !== true) return null;
  return RETRO_OPAQUE_MATERIALS[index] || null;
}

// The throat and iris glow only on the player's ship: playerRetroVolume is their one writer. On
// every other ship they sit at their idle values for life, yet each ship used to carry its own
// pair of materials for them, which put two material changes and four direct draws on every
// hostile for parts 8 and 16 triangles big. A swarm hostile's throat and iris now use one shared
// idle material per plume colour, so they can join the same cross-ship pool as the rest of the
// retro hardware (partsLibrary poolSwarmRetroHardware).
const RETRO_IDLE_HOT_MATERIALS = new Map();

export function sharedRetroIdleHotMaterial(mesh) {
  if (!mesh || mesh.isMesh !== true || mesh.geometry?.userData?.spacefaceSharedAsset !== true) return null;
  const match = /^Retro_(Throat|Iris)_/.exec(mesh.name || '');
  const own = mesh.material;
  if (!match || !own || !own.isMeshStandardMaterial || !own.emissive) return null;
  const key = match[1] + '|' + own.emissive.getHexString();
  let shared = RETRO_IDLE_HOT_MATERIALS.get(key);
  if (!shared) {
    const iris = match[1] === 'Iris';
    shared = new THREE.MeshStandardMaterial({
      color: iris ? '#04070b' : '#0a1016', emissive: own.emissive.clone(),
      emissiveIntensity: iris ? RETRO_IRIS_IDLE : 0.04,
      metalness: iris ? 0.2 : 0.55, roughness: iris ? 0.6 : 0.52, side: THREE.DoubleSide,
    });
    shared.userData.spacefaceSharedAsset = true;
    shared.userData.spacefaceSharedRetroHardware = true;
    RETRO_IDLE_HOT_MATERIALS.set(key, shared);
  }
  return shared;
}

function merged(parts) {
  const geometry = mergeCompatibleGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function placed(geometry, x, y, z, rotateZ = 0, rotateY = 0, scale = null) {
  geometry.rotateZ(rotateZ);
  if (scale) geometry.scale(scale[0], scale[1], scale[2]);
  geometry.rotateY(rotateY);
  geometry.translate(x, y, z);
  return geometry;
}

// A mesh's transform chain composed down to (excluding) the hull container — hull-local space,
// the same normalized frame the profile dimensions are authored in.
function matrixInHull(mesh, hull, out) {
  out.identity();
  let o = mesh;
  while (o && o !== hull) {
    o.updateMatrix();
    out.premultiply(o.matrix);
    o = o.parent;
  }
  return out;
}

// Triangle soup of the visible hull skin in hull-local normalized units, built once per attach.
// The authored record's primitives are the truth: the live tree mostly carries instance proxies
// whose geometry lives in static batches, so the tree scan below is only a fallback (lab pages,
// dedicated parts). getX/Y/Z dequantizes KHR_mesh_quantization positions, and primitive.matrix is
// GLB-scene-space — the partRoot scale (targetLength 1.72) normalizes it into hull-local units.
const SKIN_RAYCAST_MATERIAL = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

function collectHullSkinMesh(hull, hullRecord, scanRoot = null) {
  const soup = [];
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const bake = (geometry, matrix, scale) => {
    const pos = geometry && geometry.attributes && geometry.attributes.position;
    if (!pos) return;
    const index = geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      if (a >= pos.count || b >= pos.count || c >= pos.count) continue;
      for (const vi of [a, b, c]) {
        v.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(matrix);
        soup.push(v.x * scale, v.y * scale, v.z * scale);
      }
    }
  };
  if (hullRecord && Array.isArray(hullRecord.primitives)) {
    const sourceLength = Math.max(Number(hullRecord.bounds?.size?.[0]) || 1, 1e-6);
    const scale = 1.72 / sourceLength;
    for (const p of hullRecord.primitives) {
      const lod = p.tags && p.tags.lod;
      if (lod && lod !== 'lod0') continue;
      if (!p.geometry || !p.matrix) continue;
      if (p.matrix.elements) m.copy(p.matrix);
      else if (Array.isArray(p.matrix)) m.fromArray(p.matrix);
      else continue;
      bake(p.geometry, m, scale);
    }
  }
  if (!soup.length) {
    const local = new THREE.Matrix4();
    // scanRoot scopes the soup to the hull record's own instantiated subtree (the authored
    // body). Fitted mounts bolted on beside it are per-entity and must not feed a bake shared
    // across hulls. Matrix composition still walks to `hull` so soup units stay hull-local.
    (scanRoot || hull).traverse((o) => {
      if (!o.isMesh || o.visible === false) return;
      if (o.name && /LOD[12]/i.test(o.name)) return;
      if (o.userData && (o.userData.spacefaceSocket || o.userData.spacefaceRetroHardware)) return;
      matrixInHull(o, hull, local);
      bake(o.geometry, local, 1);
    });
  }
  if (!soup.length) return null;
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.Float32BufferAttribute(soup, 3);
  geometry.setAttribute('position', attribute);
  const mesh = new THREE.Mesh(geometry, SKIN_RAYCAST_MATERIAL);
  mesh.userData.skinSeatIndex = buildSkinSeatIndex(attribute.array);
  return mesh;
}

// The skin's lateral position on one side at a given (x, y): a ray cast inward from far outboard
// hits the outermost surface along that line — the exact face under the mount, which vertex
// sampling cannot give on hulls whose flanks are a few long wedge faces. flankSeat answers that
// analytically over the soup index (see retroSkinSeat.js) instead of 7 full-soup raycasts.
const RAY_FAR_Z = 4; // beyond any normalized hull half-width; ray ends at the centerline plane

// The surface a lateral-firing jet belongs on: the outermost skin point inside a tight vertical
// window around the ideal mount height. One bare line misses thin wedge rims and flank chines —
// the widest surface found is also where a side-firing plume clears the hull, so it is the
// physically correct seat for the port.
function flankSurfaceAt(skinMesh, x, y, side) {
  const index = skinMesh && skinMesh.userData && skinMesh.userData.skinSeatIndex;
  return index ? flankSeat(index, x, y, side, RAY_FAR_Z) : null;
}

// A soup is only needed to bake a missing pack. A record with url/assetId identity keeps its
// finished packs in retroPackCache, so its soup lives for one attach and is then freed. This
// cache holds the soup only for measurable records without that identity, whose packs cannot be
// cached: every ship built from one shares the walk.
const skinMeshCache = new WeakMap();

// The finished pack geometry too: seats are raycast against the same skin soup and the profile
// dimensions are fixed per engine profile, so a (hull file, engine profile, side) pack is one
// deterministic bake. Sharing it means the launch-warm exemplar's stamp uploads the buffers once
// and every in-round spawn draws resident geometry instead of paying mergeGeometries plus a
// first-draw bufferData per pack mesh. Keyed on the record's stable url identity, not the record
// object: a byte-pressure evict + re-decode mints a new record object for the same authored file,
// and the bake is still identical (the soup comes from the same primitives/subtree). Entries are
// bounded — hulls × profiles × sides — and disposal-proof like the other shared bakes: a retiring
// hull must not steal the buffers the next spawn still draws.
const retroPackCache = new Map(); // `${recordUrl}|${assetId}` -> Map<key, {geometries, pivot, socket}>

// Four short pressure shoes in a single fixed metal draw. Their mouths are
// measured on the same unadorned skin as the retros, before fittings join it.
function bakePressureShoes(skin) {
  if (!skin) return null;
  const parts = [], seats = [];
  for (const side of [-1, 1]) for (const x of [0.33, -0.39]) {
    const hit = flankSurfaceAt(skin, x, 0.035, side);
    if (!hit || Math.abs(hit.z) < 0.08) continue;
    const { y, z } = hit;
    const seat = [x, y, z + side * 0.016];
    const name = 'SOCKET_RCS_' + (x > 0 ? 'Bow_' : 'Stern_') + (side < 0 ? 'Port' : 'Starboard');
    seats.push({ name, seat, side });
    // Graphite heel, chamfered lip, dark recessed bore and pale retaining key.
    parts.push(paintRetroGeometry(new THREE.BoxGeometry(.084, .052, .046)
      .translate(x, y, z - side * .017), '#242b32'));
    parts.push(paintRetroGeometry(new THREE.CylinderGeometry(.029, .034, .013, 8, 1, true)
      .rotateX(side * Math.PI / 2).translate(x, y, z + side * .010), '#98a7ab'));
    parts.push(paintRetroGeometry(new THREE.RingGeometry(.019, .029, 8)
      .rotateY(side < 0 ? Math.PI : 0).translate(...seat), '#89949b'));
    parts.push(paintRetroGeometry(new THREE.CircleGeometry(.025, 8)
      .rotateY(side < 0 ? Math.PI : 0).translate(x, y, z + side * .007), '#060e18'));
    parts.push(paintRetroGeometry(new THREE.BoxGeometry(.012, .012, .011)
      .translate(x - .035, y + .018, z + side * .008), '#dea765'));
  }
  return seats.length ? { geometry: merged(parts), seats } : null;
}

function shareRetroPackGeometry(geometry) {
  geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true };
  geometry.dispose = () => {};
  return geometry;
}

/**
 * Add one paired retro assembly to an already normalized flyable hull. Idempotent on rebuild.
 * `skinRoot` is the hull record's own instantiated subtree — passing it lets package records
 * (no `primitives`) join the shared bake: the soup then measures only the authored body, so
 * the seats stay record-determined regardless of this entity's fitted mounts.
 */
export function attachRetroMounts(
  hull, entity, palette = {}, engineUrl = null, hullRecord = null, skinRoot = null,
) {
  if (!hull || hull.getObjectByName('SOCKET_Retro_Port')) return null;
  const defId = entity?.data?.defId || null;
  const engineProfileId = resolveEngineProfileId({
    defId,
    driveId: entity?.data?.driveId,
    slots: engineUrl ? { engine: [engineUrl] } : null,
  }, defId);
  const profile = retroProfileFor(engineProfileId);
  const engine = getEngineProfileBase(engineProfileId);
  // Neutral machinery greys, not faction palette: authored hulls carry baked paint while the
  // palette can run saturated (teal faction hulls paint every procedural part cyan). The fairing
  // stays a plated grey close to hull plating; nozzle and gland are darker machined metal. Keep
  // metalness low — glossy skins mirror the teal environment and glow.
  const opaqueMaterial = createRetroOpaqueMaterial(false);
  const throat = new THREE.MeshStandardMaterial({
    color: '#0a1016', emissive: engine.plumeCore || '#36c8ff', emissiveIntensity: 0.04,
    metalness: 0.55, roughness: 0.52, side: THREE.DoubleSide,
  });
  const iris = new THREE.MeshStandardMaterial({
    color: '#04070b', emissive: engine.plumeCore || '#36c8ff', emissiveIntensity: RETRO_IRIS_IDLE,
    metalness: 0.2, roughness: 0.6, side: THREE.DoubleSide,
  });
  // Material buckets per side. Bucket mesh names deliberately avoid the micro-motion bell scan's
  // words (nozzle|bell|drive|engine|plume|thruster|exhaust|rcs): the pivot is the articulated
  // node, and a mesh that also matched would rotate a second time about the pivot origin.
  const MESH_PARTS = [
    ['Opaque', opaqueMaterial], // fairing + aperture plate + gland + bell + lip/collar rings, merged by vertex colour
    ['Throat', throat], // recessed funnel
    ['Iris', iris],     // aperture cap
  ];
  const assembly = new THREE.Group();
  // Name stays free of the micro-motion bell words even though the id contains 'engine' —
  // only the two pack pivots articulate; a bell entry on the wrapper would double the swing.
  assembly.name = 'Retro_Bow_Assembly';
  assembly.userData.spacefaceRetroHardware = true;
  assembly.userData.engineProfileId = engineProfileId;
  const mountY = 0.055;
  const splay = 0.349; // match the reaction-jet resolver: exhaust clears the two bow flanks
  const axisX = Math.cos(splay);
  let skin = null;
  let skinOwned = false;
  // The pack bake is shareable whenever its seats are measured from record-determined soup:
  // record.primitives, or the record's own instantiated subtree (skinRoot). Without either,
  // the tree-scan skin walks the whole hull — per-hull fittings included — so that path must
  // keep baking per attach.
  const recordPrimitives = !!(
    hullRecord && Array.isArray(hullRecord.primitives) && hullRecord.primitives.length
  );
  const measuredScanRoot = skinRoot && skinRoot.isObject3D ? skinRoot : null;
  const packCacheable = !!(hullRecord && (recordPrimitives || measuredScanRoot));
  const recordIdentity = packCacheable && (hullRecord.url || hullRecord.assetId)
    ? `${hullRecord.url || ''}|${hullRecord.assetId || ''}`
    : null;
  let portGeometry = null;
  // Built on the first side that has no cached pack. The tree-scan path is safe to run from
  // inside the side loop: the assembly joins the hull only after it.
  let skinResolved = false;
  const skinForSeats = () => {
    if (skinResolved) return skin;
    skinResolved = true;
    if (!packCacheable) {
      skin = collectHullSkinMesh(hull, null);
      skinOwned = true;
    } else if (recordIdentity) {
      skin = collectHullSkinMesh(hull, hullRecord, measuredScanRoot);
      skinOwned = true;
    } else if (skinMeshCache.has(hullRecord)) {
      skin = skinMeshCache.get(hullRecord);
    } else {
      skin = collectHullSkinMesh(hull, hullRecord, measuredScanRoot);
      skinMeshCache.set(hullRecord, skin);
    }
    return skin;
  };
  for (const side of [-1, 1]) {
    const axisZ = side * Math.sin(splay);
    const r = profile.bell;
    const x = profile.station;
    const mouthX = x + 0.05 * axisX;
    const sideName = side < 0 ? 'Port' : 'Starboard';
    const packKey = `${engineProfileId}|${side < 0 ? 'P' : 'S'}`;
    const shareNozzle = side > 0 && portGeometry !== null;
    let packs = recordIdentity ? retroPackCache.get(recordIdentity) : null;
    let baked = packs ? packs.get(packKey) : null;
    // The gimbal pivot stands on the jet axis at the fairing's root — steering the pack swings
    // the mouth around the mount point like a vectored nozzle, and the socket (a pivot child)
    // carries the plume with it.
    const pivot = new THREE.Group();
    pivot.name = `Retro_Thruster_${sideName}`;
    // Declare the articulating pivot on the hull — shipMicroMotion gimbals declared nodes before
    // its name scan, so a socket-owning pack always gets its slot. This is the part-owned
    // emitter contract: the part owns the swing, the swing owns the socket, the socket owns the
    // exhaust.
    (hull.userData.spacefaceArticulatingNodes
      || (hull.userData.spacefaceArticulatingNodes = []))
      .push({ node: pivot, demandScale: 0.55 });
    if (!baked) {
      // Seat the pack on the measured skin: raycast the flank at the mouth and at the fairing's
      // midpoint, take the tighter one — the pack embeds aft into the wider skin and its lip plane
      // sits a hair inside the skin surface, like a flush port cut into a sloped flank. The
      // halfSpan cap keeps the pack off appendage tips (fins, antennae) outboard of the body.
      // Unmeasured hulls keep the authored halfSpan and height.
      const skinMesh = skinForSeats();
      const seatMouth = skinMesh ? flankSurfaceAt(skinMesh, mouthX, mountY, side) : null;
      const seatMid = skinMesh ? flankSurfaceAt(skinMesh, x - r * 2.5, mountY, side) : null;
      const seat = seatMouth && seatMid
        ? (Math.abs(seatMouth.z) < Math.abs(seatMid.z) ? seatMouth : seatMid)
        : (seatMouth || seatMid);
      const packY = seat ? seat.y : mountY;
      const span = seat
        ? Math.max(0.08, Math.min(profile.halfSpan + 0.10, Math.abs(seat.z) - 0.01))
        : profile.halfSpan;
      const z = side * span;
      const mouthZ = z + 0.05 * axisZ;
      const px = mouthX - axisX * r * 2.9;
      const py = packY;
      const pz = mouthZ - axisZ * r * 2.9;
      // Positions along the jet axis, measured aft of the lip plane at the mouth.
      const aftX = (t) => mouthX - axisX * t;
      const aftZ = (t) => mouthZ - axisZ * t;
      const parts = [[], [], [], [], []];
      const bucket = { Shell: 0, Body: 1, Trim: 2, Throat: 3, Iris: 4 };

      // A low wedge fairing grows out of the flank — a shallow tapering blister the size of the
      // port it carries, its aft end buried in the hull. It stays hull-aligned; only the nozzle
      // hardware carries the splay. Roughly 3 bell radii long, i.e. a fitting, not a spine.
      parts[bucket.Shell].push(placed(
        new THREE.CylinderGeometry(r * 1.05, r * 1.8, r * 3.3, 7, 1),
        mouthX - axisX * r * 3.4, packY - r * 0.34, z - side * r * 0.35, -Math.PI / 2, 0, [1, 0.42, 1.1]));
      // The aperture plate the jet fires through: a thin chamfered ring flush on the fairing's
      // forward face, normal to the jet axis — the port surround, not a shroud.
      parts[bucket.Shell].push(placed(
        new THREE.CylinderGeometry(r * 1.55, r * 1.95, r * 0.22, 8, 1),
        aftX(r * 2.55), packY, aftZ(r * 2.55), -Math.PI / 2, -side * splay));
      // The gland: a short collar the bell bolts to — the visible valve body between plate and bell.
      parts[bucket.Body].push(placed(
        new THREE.CylinderGeometry(r * 0.70, r * 0.82, r * 1.0, profile.segments, 1),
        aftX(r * 2.05), packY, aftZ(r * 2.05), -Math.PI / 2, -side * splay));
      // The nozzle itself: a real diverging bell — narrow at the chamber joint, flaring to the lip.
      // Total protrusion past the plate is about one bell diameter, like a Draco at the skin.
      parts[bucket.Body].push(placed(
        new THREE.CylinderGeometry(r * 1.0, r * 0.56, r * 1.7, profile.segments, 1, true),
        aftX(r * 0.85), packY, aftZ(r * 0.85), -Math.PI / 2, -side * splay));
      // Machined edges: the exit lip ring and the collar where the bell meets the gland.
      parts[bucket.Trim].push(placed(
        new THREE.TorusGeometry(r * 1.0, r * 0.08, 5, profile.segments),
        mouthX + axisX * 0.004, packY, mouthZ + axisZ * 0.004, 0, Math.PI / 2 - side * splay));
      parts[bucket.Trim].push(placed(
        new THREE.TorusGeometry(r * 0.60, r * 0.07, 5, profile.segments),
        aftX(r * 1.66), packY, aftZ(r * 1.66), 0, Math.PI / 2 - side * splay));
      if (!shareNozzle) {
        // Inside is a dark funnel that narrows to the iris — a designed aperture, not a glowing disc.
        parts[bucket.Throat].push(placed(
          new THREE.CylinderGeometry(r * 0.96, r * 0.26, r * 1.7, profile.segments, 1, true),
          aftX(r * 0.86), packY, aftZ(r * 0.86), -Math.PI / 2, -side * splay));
        parts[bucket.Iris].push(placed(
          new THREE.CircleGeometry(r * 0.26, profile.segments),
          aftX(r * 1.7), packY, aftZ(r * 1.7), 0, Math.PI / 2 - side * splay));
      }

      // Pivot-local bake: the translate makes the geometry owned by the pivot origin. Shell,
      // body and trim merge into the single vertex-coloured opaque mesh; throat and iris keep
      // the port-bake sharing across sides (starboard reuses them under its own pivot pose).
      const opaqueGeometry = merged([
        ...parts[bucket.Shell].map((geometry) => paintRetroGeometry(geometry, RETRO_OPAQUE_COLOURS[0])),
        ...parts[bucket.Body].map((geometry) => paintRetroGeometry(geometry, RETRO_OPAQUE_COLOURS[1])),
        ...parts[bucket.Trim].map((geometry) => paintRetroGeometry(geometry, RETRO_OPAQUE_COLOURS[2])),
      ]);
      opaqueGeometry.translate(-px, -py, -pz);
      if (recordIdentity) shareRetroPackGeometry(opaqueGeometry);
      const hotGeometries = [bucket.Throat, bucket.Iris].map((bucketIndex, hotIndex) => {
        if (shareNozzle) return portGeometry[hotIndex + 1];
        const geometry = merged(parts[bucketIndex]);
        geometry.translate(-px, -py, -pz);
        if (recordIdentity && side < 0) pairedNozzleGeometries.add(geometry);
        return recordIdentity ? shareRetroPackGeometry(geometry) : geometry;
      });
      const geometries = [opaqueGeometry, ...hotGeometries];
      baked = {
        geometries,
        pivot: [px, py, pz],
        socket: [mouthX + axisX * 0.01 - px, 0, mouthZ + axisZ * 0.01 - pz],
      };
      if (recordIdentity) {
        if (!packs) {
          packs = new Map();
          retroPackCache.set(recordIdentity, packs);
        }
        packs.set(packKey, baked);
      }
    }
    if (recordIdentity && side < 0) portGeometry = baked.geometries;
    pivot.position.set(baked.pivot[0], baked.pivot[1], baked.pivot[2]);
    for (let i = 0; i < MESH_PARTS.length; i++) {
      const mesh = new THREE.Mesh(baked.geometries[i], MESH_PARTS[i][1]);
      mesh.name = `Retro_${MESH_PARTS[i][0]}_${sideName}`;
      // The Opaque mesh is baked per side in hull space. Throat and iris lie on the nozzle axis
      // and share the port pool geometry, mirrored onto starboard by this rotation.
      if (shareNozzle && i > 0) mesh.rotation.y = -2 * splay;
      if (i === 0) mesh.userData.retroOpaqueMaterialIndex = RETRO_OPAQUE_SHARED_INDEX;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    const socket = addSocket(pivot, `SOCKET_Retro_${sideName}`,
      baked.socket, 'retro', [axisX, 0, axisZ]);
    socket.userData.engineProfileId = engineProfileId;
    // Driven hardware channels: the vfx owner raises the throat's heat emissive with spool and
    // the iris with live demand, and cools both on reset — the part carries its own heat sink.
    socket.userData.retroIris = {
      material: iris, idle: RETRO_IRIS_IDLE, lit: RETRO_IRIS_LIT,
      heatMaterial: throat, heatIdle: 0.04, heatLit: 0.6,
    };
    assembly.add(pivot);
  }
  if (entity?.isPlayer && (defId === 'ship_kestrel' || defId === 'ship_mule')
      && !hull.getObjectByName('SOCKET_RCS_Bow_Port')) {
    const cache = recordIdentity && retroPackCache.get(recordIdentity);
    let shoes = cache?.get('pressure');
    if (!shoes) {
      shoes = bakePressureShoes(skinForSeats());
      if (shoes && cache) {
        shareRetroPackGeometry(shoes.geometry);
        cache.set('pressure', shoes);
      }
    }
    if (shoes) {
      const metal = new THREE.Mesh(shoes.geometry, opaqueMaterial);
      metal.name = 'Pressure_Shoes';
      assembly.add(metal);
      for (const { name, seat, side } of shoes.seats) addSocket(assembly, name, seat, 'rcs', [0, 0, side]);
    }
  }
  if (skinOwned && skin) skin.geometry.dispose();
  hull.add(assembly);
  return assembly;
}
