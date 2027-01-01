// Render-only bridge from world entities / authored model sockets into NOCTURNE.
// Census is bounded and runs at 4 Hz. Hierarchies are inspected only when a model is admitted or
// replaced; frame updates touch admitted sources and their socket parent chains, never the scene.
import { finite, clamp01Number } from '../../core/math.js';
import { Box3, Color, Matrix4, Object3D, Triangle, Vector3 } from 'three';
import { lampGain, lampPhaseForKey, resolveLampChannel } from '../../data/lampChannels.js';
import { LAMP_UNIFORMS } from '../lampBus.js';

const _mastBox = new Box3(), _mastSize = new Vector3();
import {
  NOCTURNE_COMPOSITIONS, NOCTURNE_CONTENT_LIMITS, NOCTURNE_LAYOUTS,
  NOCTURNE_LIGHT_PROFILES, NOCTURNE_PROFILE_ALIASES, NOCTURNE_LUMINOUS_ASTEROID_TYPES,
} from '../../data/nocturneLighting.js';
import { PICKUP_KIND, classifyPickupKind, isLargeLightPoolPickup } from '../../core/pickupKind.js';
import { NocturneProbes } from './probes.js';
import { VIGIL, vigilFor, vigilShadow } from './vigil.js';
import { mountWreckLighting } from './wreckLightField.js';
import { bindVigilField, releaseVigilField } from './vigilReceiver.js';
import { worldNowFor } from '../worldFrame.js';
import { hash32 } from '../../core/rng.js';

const LIMIT = NOCTURNE_CONTENT_LIMITS;
const EMPTY = Object.freeze({});
const ZERO3 = Object.freeze([0, 0, 0]);
const TAU = Math.PI * 2;
const DARK_POWER = new Set(['off', 'offline', 'failed', 'destroyed', 'unpowered']);
function idHash(id) {
  return hash32(String(id));
}
function activeReactor(data) {
  if (data.reactorActive === true) return true;
  const reactor = data.unstableReactor;
  return reactor === true || !!(reactor && !reactor.vented && !reactor.burst && !reactor.towedClear);
}
function positionValid(entity) { return entity?.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z); }
function distanceSquared(a, b) {
  const dx = a.x - b.x, dy = finite(a.y) - finite(b.y), dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

// Until a mesh is available, use the same flight height as the eventual root.
// The membrane only translates XZ. Independent lighting fixtures may lack it.
function atBody(out, pos, membrane, scratch, offset = ZERO3) {
  if (membrane?.toLocal) membrane.toLocal(pos, scratch);
  else scratch = pos;
  out.set(scratch.x + offset[0], finite(pos.y) + offset[1], scratch.z + offset[2]);
}

function worldRecordAlive(state, entity) {
  return entity?.alive !== false && (!state?.entities?.get || state.entities.get(entity.id) === entity);
}

/** Explicit metadata wins. Ordinary dark wrecks and rocks do not become luminous by proximity. */
export function resolveNocturneArchetype(entity) {
  if (!entity || entity.alive === false) return null;
  const data = entity.data || EMPTY;
  const declared = data.nocturne ?? entity.nocturne;
  if (declared === false || data.lightFixture === false || entity.lightFixture === false) return null;
  if (declared && typeof declared === 'object' && declared.enabled === false) return null;
  const override = typeof declared === 'string' ? declared : declared?.profile;
  if (override != null) return NOCTURNE_LAYOUTS[override] ? override : NOCTURNE_PROFILE_ALIASES[override] || null;
  const fixture = data.lightFixture ?? entity.lightFixture;
  if (typeof fixture === 'string') return NOCTURNE_LAYOUTS[fixture] ? fixture : NOCTURNE_PROFILE_ALIASES[fixture] || null;
  const type = entity.type;
  const name = String(data.archetypeGlb || data.stationTypeId || data.stationType || data.kind || entity.defId || data.defId || entity.kind || data.stationId || entity.id || '').toLowerCase();
  if (type === 'station' || type === 'structure' || type === 'poi') {
    const stationId = String(data.stationId || '').toLowerCase();
    // Native sector anchors use place_station_fab for factories, and Sker's physical package
    // is classed blackmarket. Preserve its authored industrial identity despite that package.
    if (/refiner|foundry|forge|smelt|industrial|factory|shipyard|sker|yard|(?:^|_)fab(?:_|$)/.test(name)
      || stationId === 'station_sker' || stationId === 'station_forge' || stationId === 'station_vesta_outlying_yard') return 'industrial';
    if (/research|laborator|science/.test(name)) return 'research';
    if (/military|security|patrol|customs/.test(name)) return 'security';
    if (/gate|transit/.test(name)) return 'gate';
    if (/alien|organism|infest|hive|biolumin/.test(name)) return data.luminous === false ? null : 'alien';
    return type === 'station' ? 'dock' : null;
  }
  if (type === 'gate') return 'gate';
  if (type === 'wreck' || type === 'derelict' || data.derelict === true) {
    return activeReactor(data) || data.emergencyLight === true
      || data.lightFixture === 'warning' || data.lightFixture === 'reactor' ? 'derelict' : null;
  }
  if (type === 'asteroid') return data.oreGlow === true || data.luminous === true
    || NOCTURNE_LUMINOUS_ASTEROID_TYPES.includes(entity.defId || data.defId) ? 'ore' : null;
  if (type === 'pickup' && data.ventedCore === true) return 'core';
  if ((type === 'pickup' || type === 'payload') && isLargeLightPoolPickup(entity)) {
    const pickupKind = classifyPickupKind(entity);
    if (pickupKind === PICKUP_KIND.REPAIR_CANISTER) return 'pickup_repair';
    if (pickupKind === PICKUP_KIND.POWER_CHARGE) return 'pickup_charge';
    if (pickupKind === PICKUP_KIND.CARGO) return 'pickup_cargo';
  }
  if (type === 'anomaly' || type === 'fauna' || type === 'organism') {
    if (data.ecology?.disguised === true || data.luminous === false) return null;
    return data.luminous === true || data.bioluminescent === true || /hive|infest|biolumin/.test(name)
      || type === 'fauna' && typeof data.ecology?.speciesId === 'string' ? 'alien' : null;
  }
  if (type === 'ship' && !entity.docked && !entity.derelict && !data.derelict) return 'ship';
  return null;
}

/** Bounded validation for authoring tools. Errors mean reject the entry, not invent defaults. */
export function validateNocturneLightMetadata(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['light descriptor must be an object'];
  if (typeof value.profile !== 'string' || !NOCTURNE_LIGHT_PROFILES[value.profile]) errors.push('unknown light profile');
  if (value.id != null && (typeof value.id !== 'string' || !value.id.trim())) errors.push('id must be a non-empty string');
  if (value.socket != null && (typeof value.socket !== 'string' || !value.socket.trim())) errors.push('socket must be a non-empty node name');
  for (const field of ['offset', 'aim']) {
    if (value[field] != null && (!Array.isArray(value[field]) || value[field].length !== 3
      || value[field].some((n) => !Number.isFinite(n) || Math.abs(n) > 10000))) errors.push(`${field} must contain three bounded finite coordinates`);
  }
  for (const [key, min, max] of [['intensity', 0, 1000000], ['range', 0, 4000], ['priority', 0, 4]]) {
    if (value[key] != null && (!Number.isFinite(value[key]) || value[key] < min || value[key] > max)) errors.push(`${key} outside authoring bounds`);
  }
  if (value.range != null && value.range === 0) errors.push('range must be greater than zero');
  if (value.priority != null && !Number.isInteger(value.priority)) errors.push('priority must be an integer');
  for (const field of ['enabled', 'shadow', 'requiresOcclusion', 'critical']) {
    if (value[field] != null && typeof value[field] !== 'boolean') errors.push(`${field} must be boolean`);
  }
  return errors;
}

export function validateNocturneMediumMetadata(value) {
  if (value === false) return [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['medium descriptor must be an object or false'];
  const errors = [];
  if (!Array.isArray(value.radii) || value.radii.length !== 3
    || value.radii.some((n) => !Number.isFinite(n) || n <= 0 || n > 20)) errors.push('medium radii must be three positive radius multipliers at most 20');
  if (!Number.isFinite(value.density) || value.density < 0 || value.density > 0.05) errors.push('medium density outside authoring bounds');
  if (value.anisotropy != null && (!Number.isFinite(value.anisotropy) || value.anisotropy < -0.5 || value.anisotropy > 0.7)) errors.push('medium anisotropy outside authoring bounds');
  return errors;
}

function attachmentVisible(node, root) {
  if (!node) return true;
  let reached = false;
  for (let p = node; p; p = p.parent) {
    if (p === root) { reached = true; break; }
    // Empty socket markers may deliberately hide themselves; hidden LOD parents may not.
    if (p.visible === false && (p !== node || p.isMesh)) return false;
  }
  return reached;
}

function bindingsVisible(record) {
  for (const entry of record.lights) if (entry.socket && !attachmentVisible(entry.socket, record.root)) return false;
  return true;
}

// Lighting runs before the scene matrix pass. Resolve the live parent chain once
// for sibling lamps, still using Three's explicit query for frozen/static nodes.
function prepareLampMatrix(node, batch) {
  if (batch.seen.get(node) === batch.serial) return true;
  const native = Object3D.prototype;
  if (node.updateWorldMatrix !== native.updateWorldMatrix || node.updateMatrix !== native.updateMatrix
    || node.sfQueryLocalClean !== native.sfQueryLocalClean) return false;
  if (node.parent && !prepareLampMatrix(node.parent, batch)) return false;
  node.updateWorldMatrix(false, false);
  batch.seen.set(node, batch.serial);
  return true;
}

function lampToWorld(node, point, batch) {
  if (batch && node.localToWorld === Object3D.prototype.localToWorld && prepareLampMatrix(node, batch)) {
    point.applyMatrix4(node.matrixWorld);
  } else {
    // An overridden query can animate even a previously visited ancestor.
    if (batch) batch.serial++;
    node.localToWorld(point);
  }
}

function emissiveMaterial(node) {
  const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : null;
  if (!materials) return null;
  for (const material of materials) {
    if (material?.emissive && finite(material.emissiveIntensity, 1) > 0.05
      && material.emissive.r + material.emissive.g + material.emissive.b > 0.03) return material;
    if (material?.isMeshBasicMaterial && material.color && /emissive|lamp|light|glow|drive.core/i.test(node.name || material.name || '')) return material;
  }
  return null;
}

function navigationSide(node, material) {
  const channel = material.userData?.spacefaceLampChannel || resolveLampChannel(material.name, { slot: 'hull' });
  if (channel === 'nav_port' || channel === 'nav_starboard') return channel;
  if (node.name === 'HOOK_NAV_PORT' || node.name === 'SOCKET_Nav_Port') return 'nav_port';
  if (node.name === 'HOOK_NAV_STARBOARD' || node.name === 'SOCKET_Nav_Starboard') return 'nav_starboard';
  if (node.userData?.damageRole !== 'navLight') return null;
  if (/nav(?:light|_lights)?_port$/i.test(node.name)) return 'nav_port';
  if (/nav(?:light|_lights)?_starboard$/i.test(node.name)) return 'nav_starboard';
  if (node.name.startsWith('Concord_FormLight_')) return node.position.z < 0 ? 'nav_port' : 'nav_starboard';
  return null;
}

// A single navigation material can include both a mast beacon and a wingtip
// (Kestrel). Seat the point on a real outboard face, never between the two.
// Pick once in hull space (+Z starboard), retain the centre in mesh space.
function seatNavigationLight(root, emitter) {
  const { node, center, side } = emitter;
  const vertices = node.geometry?.attributes?.position;
  if (!vertices || node.isInstancedMesh) return;
  node.updateWorldMatrix(true, false);
  const m = new Matrix4().copy(root.matrixWorld).invert().multiply(node.matrixWorld).elements;
  const sign = side === 'nav_port' ? -1 : 1;
  const index = node.geometry.index;
  const count = index?.count ?? vertices.count;
  let best = -Infinity;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const x = (vertices.getX(a) + vertices.getX(b) + vertices.getX(c)) / 3;
    const y = (vertices.getY(a) + vertices.getY(b) + vertices.getY(c)) / 3;
    const z = (vertices.getZ(a) + vertices.getZ(b) + vertices.getZ(c)) / 3;
    const outward = sign * (m[2] * x + m[6] * y + m[10] * z);
    if (outward > best) { best = outward; center.set(x, y, z); }
  }
}

// Windows and jump collars wrap around open space. Crossing all three
// centre planes still leaves the pilot flying through an empty ring.
// Keep the optical centre of a small lens, otherwise find the emitting
// face nearest the layout's intended mount once, in world units.
const fixtureFace = new Triangle(), fixtureAim = new Vector3(), fixturePoint = new Vector3();
function seatFixture(record, { node, center }, offset) {
  const geometry = node.geometry;
  const position = geometry?.attributes?.position;
  if (!position || node.isInstancedMesh || node.isSkinnedMesh || Array.isArray(node.material)) return;
  // Procedural bulbs may not have been drawn (or culled) yet.
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (geometry.boundingSphere) center.copy(geometry.boundingSphere.center);
  const { index, drawRange } = geometry;
  const end = Math.min(index?.count ?? position.count, drawRange.start + drawRange.count);
  const { a, b, c } = fixtureFace;
  const { root, radius } = record;
  node.updateWorldMatrix(true, false);
  fixtureAim.fromArray(offset).multiplyScalar(radius).applyQuaternion(root.quaternion).add(root.position);
  if (geometry.boundingSphere && geometry.boundingSphere.radius * node.matrixWorld.getMaxScaleOnAxis() <= radius * .035) return;
  let best = Infinity;
  let x, y, z;
  for (let i = drawRange.start; i + 2 < end; i += 3) {
    a.fromBufferAttribute(position, index ? index.getX(i) : i);
    b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
    c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
    if (!fixtureFace.getArea()) continue;
    fixtureFace.getMidpoint(fixturePoint);
    const px = fixturePoint.x, py = fixturePoint.y, pz = fixturePoint.z;
    const d = fixturePoint.applyMatrix4(node.matrixWorld).distanceToSquared(fixtureAim);
    if (d < best) { best = d; x = px; y = py; z = pz; }
  }
  if (best < Infinity) center.set(x, y, z);
}

function inspectRoot(root, ship) {
  const nodes = new Map(); const emitters = []; const declared = [];
  if (root?.traverse) root.traverse((node) => {
    if (!attachmentVisible(node, root)) return;
    if (node.name) nodes.set(node.name, node);
    const metadata = node.userData?.nocturneLight;
    if (metadata) {
      const descriptor = typeof metadata === 'string' ? { profile: metadata } : metadata;
      if (validateNocturneLightMetadata(descriptor).length === 0) declared.push({ ...descriptor, node, authored: true });
    }
    if (node.isMesh && emissiveMaterial(node)) {
      const material = emissiveMaterial(node);
      const center = new Vector3();
      if (node.geometry?.boundingSphere) center.copy(node.geometry.boundingSphere.center);
      else if (node.geometry?.boundingBox) node.geometry.boundingBox.getCenter(center);
      emitters.push({ node, center, material, side: ship ? navigationSide(node, material) : null,
        baseIntensity: finite(material.emissiveIntensity, 1), color: material.emissive || material.color });
    }
  });
  return { nodes, emitters, declared };
}

function profileFor(archetype) {
  if (archetype === 'industrial') return NOCTURNE_COMPOSITIONS.industrial;
  if (archetype === 'derelict') return NOCTURNE_COMPOSITIONS.derelict;
  if (archetype === 'alien') return NOCTURNE_COMPOSITIONS.alien;
  return null;
}

// The opening descriptors predate the remastered GLBs. Existing saves
// carry the same two fractional wreck offsets and the spindle's warm mark.
// Bind the visible LOD without changing those saved gameplay descriptors.
function openingLens(actor, id, emitters) {
  const name = actor === 'carrier_wreck_bourse'
    ? id === 'warning_fore' ? 'HOOK_NAV_PORT' : id === 'warning_aft' ? 'Beacon_Amber' : null
    : actor === 'evidence_spindle_47a' && id === 'mark' ? 'Beacon_Amber' : null;
  if (!name) return null;
  for (const emitter of emitters) {
    if (emitter.node.name === name || emitter.node.name.endsWith('_' + name)) return emitter;
  }
  return null;
}

export class NocturneContent {
  constructor(registry, options = EMPTY) {
    if (!registry?.register || !registry?.unregister) throw new TypeError('NocturneContent requires a source registry');
    this.registry = registry;
    this.maxOwners = Math.max(1, Math.min(LIMIT.maxOwners, options.maxOwners || LIMIT.maxOwners));
    this.maxSources = Math.max(1, Math.min(LIMIT.maxSources, options.maxSources || LIMIT.maxSources));
    this.records = new Map();
    this.sourceCount = 0;
    this._candidateEntity = new Array(this.maxOwners).fill(null);
    this._candidateRoot = new Array(this.maxOwners).fill(null);
    this._candidateArchetype = new Array(this.maxOwners).fill(null);
    this._candidateDistance = new Float64Array(this.maxOwners);
    this._candidateCount = 0;
    this._pilot = this._pilotRoot = this._pilotSockets = null;
    this._clock = LIMIT.censusSeconds;
    this._time = 0;
    this._generation = 0;
    this._local = { x: 0, z: 0 };
    this._direction = new Vector3();
    this._center = new Vector3();
    this._radii = new Vector3();
    this._sourcePosition = new Vector3();
    this._sourceTarget = new Vector3();
    this._lampMatrices = { seen: new WeakMap(), serial: 0 };
    this.probes = new NocturneProbes();
    this.media = [];
    this._mediaPool = Array.from({ length: Math.min(LIMIT.maxMedia, options.maxMedia || LIMIT.maxMedia) }, (_, i) => ({
      id: `nocturne-medium-${i}`, center: new Vector3(), radii: new Vector3(1, 1, 1),
      density: 0, color: new Color(), anisotropy: 0, extinction: 1, noise: 0,
    }));
    this.compositionId = 'vacuum';
    this.exposureTarget = 1;
    this.exposureRange = [0.85, 1.05];
    this.casterEpoch = 0;
    this._casterHash = 0;
    this.diagnostics = { owners: 0, sources: 0, invalidDescriptors: 0, missingEmitters: 0, rejectedCapacity: 0, census: 0 };
  }

  _remove(record, options = EMPTY) {
    record.shade?.release();
    if (record.wreck) {
      releaseVigilField(record.wreck);
      record.wreck.dispose(options);
    }
    for (const entry of record.lights) this.registry.unregister(entry.id);
    this.sourceCount -= record.lights.length;
    this.records.delete(record.entity.id);
    if (record.root) this.probes.unbindReflection(record.root, options);
  }

  _admit(entity, root, archetype) {
    const data = entity.data || EMPTY;
    const meta = root?.userData?.nocturne ?? data.nocturne ?? vigilFor(root, data) ?? EMPTY;
    if (meta === false || meta.enabled === false) return null;
    const inspected = inspectRoot(root, archetype === 'ship');
    let definitions = Array.isArray(meta.lights) ? meta.lights : NOCTURNE_LAYOUTS[archetype];
    if (inspected.declared.length) definitions = inspected.declared;
    const explicit = Array.isArray(meta.lights) || inspected.declared.length > 0;
    const mediumValid = meta.medium == null || validateNocturneMediumMetadata(meta.medium).length === 0;
    if (!mediumValid) this.diagnostics.invalidDescriptors++;
    const record = { entity, root, archetype, generation: this._generation, lights: [], mediumId: `nocturne-medium:${entity.id}`,
      composition: profileFor(archetype), radius: Math.max(LIMIT.minimumFixtureRadius, finite(entity.radius, 20)),
      phase: (idHash(entity.id) % 4096) / 4096, medium: mediumValid ? meta.medium ?? null : false,
      children: root?.children?.length || 0, socketCache: root?.userData?.__socketCache ?? null };
    if (meta === VIGIL) {
      record.radius = 360;
      record.shade = vigilShadow();
      record.wreck = mountWreckLighting(this, 'vigilant', root);
      bindVigilField(record.wreck);
    }
    const usedEmitters = new Set();
    for (let i = 0; i < (definitions?.length || 0) && i < LIMIT.maxLightsPerOwner; i++) {
      const definition = definitions[i];
      if (validateNocturneLightMetadata(definition).length) { this.diagnostics.invalidDescriptors++; continue; }
      if (this.sourceCount >= this.maxSources) { this.diagnostics.rejectedCapacity++; break; }
      const profile = NOCTURNE_LIGHT_PROFILES[definition.profile];
      let socket = definition.node || null;
      if (!socket && definition.socket) socket = inspected.nodes.get(definition.socket) || null;
      if (!socket && definition.sockets) {
        for (const name of definition.sockets) { socket = inspected.nodes.get(name); if (socket) break; }
      }
      // A declared named socket must resolve exactly. Never place it silently at the hull origin.
      if (definition.socket && !socket) { this.diagnostics.missingEmitters++; continue; }
      let emitter = null, radiusOffset = false;
      if (explicit && !socket && !definition.sockets && data.scenarioActorId) {
        emitter = openingLens(data.scenarioActorId, definition.id, inspected.emitters);
        if (emitter) {
          socket = emitter.node;
          if (definition.offset) seatFixture(record, emitter, definition.offset);
        } else if (data.scenarioActorId === 'carrier_wreck_bourse' && definition.condition === 'emergency') {
          // While the package streams, use the stock layout in radius
          // units. Two sub-unit offsets would pulse inside the same rib.
          radiusOffset = true;
        }
      }
      if (socket && !explicit) {
        // A named socket can be the actual lamp mesh. Reserve it so a later fallback cannot
        // duplicate that same bulb, and observe its authored material power/color changes.
        for (const candidate of inspected.emitters) {
          if (candidate.node === socket) emitter = candidate;
          for (let node = candidate.node; node && node !== root; node = node.parent) {
            if (node === socket) { usedEmitters.add(candidate); break; }
          }
        }
      }
      if (!socket && !explicit) {
        const desired = new Color(profile.color);
        let best = Infinity, bestDistance = Infinity;
        const gate = archetype === 'gate' && definition.offset && root;
        const station = entity.type === 'station' && archetype !== 'security';
        if (gate) fixtureAim.fromArray(definition.offset).multiplyScalar(record.radius).applyQuaternion(root.quaternion).add(root.position);
        for (const candidate of inspected.emitters) {
          if (usedEmitters.has(candidate)) continue;
          // A station's process heat must not pulse on its red navigation
          // marker. Likewise, the blue work light belongs on the tool,
          // not on a thruster, billboard or berth's dedicated floodlamp.
          const name = candidate.node.name;
          if (station && (/HOOK_NAV_|HOOK_DRIVE_CORE|_floodlamp$|StationInformationArtwork/.test(name)
            || (candidate.material.userData?.spacefaceAuthoredMaterialName || candidate.material.name) === 'Material_StationInformationArtwork')) continue;
          // A drive cannot borrow a nav lens. Nor can a red exhaust or a
          // green instrument panel stand in for an absent wing light.
          if (archetype === 'ship' && candidate.side !== (profile.rhythm === 'navigation' ? definition.profile : null)) continue;
          const c = candidate.color;
          const total = Math.max(0.01, c.r + c.g + c.b);
          const target = Math.max(0.01, desired.r + desired.g + desired.b);
          let difference = Math.abs(c.r / total - desired.r / target)
            + Math.abs(c.g / total - desired.g / target) + Math.abs(c.b / total - desired.b / target);
          // Prefer the moving scan head or wrist over identically painted
          // windows. The ordinary socket transform then tracks its sweep.
          if (station && definition.profile === 'work_cyan' && /MOTION_.*(?:SCAN|WRIST|SURVEY)_Lights_Cyan$/.test(name)) difference -= .1;
          if (difference > best) continue;
          // The twelve moving tips use one cyan paint. Export order
          // must not put both lights on the same side of the opening.
          let distance = 0;
          if (gate) {
            candidate.node.updateWorldMatrix(true, false);
            distance = fixturePoint.copy(candidate.center).applyMatrix4(candidate.node.matrixWorld).distanceToSquared(fixtureAim);
          }
          if (difference < best || distance < bestDistance) {
            best = difference; bestDistance = distance; emitter = candidate;
          }
        }
        // Automatic profiles never invent bulbs on dark geometry - with one exception: a dock STATION's
        // approach floodlight (a spot fixture) hangs at its authored radius-fraction offset, because a yard lamp is a
        // lamp on a mast, not an emissive mesh, and the owner wants stations to throw pools onto their own hull.
        if (!emitter) {
          if (entity.type === 'station' && archetype === 'dock' && profile.type === 'spot' && root) {
            radiusOffset = true;
            if (!record.mastRadius) {
              // The drawn hull is bigger than the collision radius; hang the mast on the drawn hull.
              root.updateWorldMatrix(true, true); _mastBox.setFromObject(root); _mastBox.getSize(_mastSize);
              record.mastRadius = Math.max(record.radius, 0.5 * Math.max(_mastSize.x, _mastSize.z));
            }
          }
          else { this.diagnostics.missingEmitters++; continue; }
        } else {
          usedEmitters.add(emitter);
          socket = emitter.node;
          if (definition.offset && (archetype === 'gate' || entity.type === 'station' || entity.type === 'structure'
              || entity.type === 'wreck' || entity.type === 'derelict')) seatFixture(record, emitter, definition.offset);
        }
      }
      if (!root && !explicit) continue;
      if (emitter?.side && profile.rhythm === 'navigation') seatNavigationLight(root, emitter);
      const id = `nocturne:entity:${entity.id}:${definition.id || i}`;
      const source = this.registry.register(id, {
        ...profile, ...(explicit ? definition : EMPTY), type: profile.type,
        priority: definition.priority ?? profile.priority, enabled: false,
        stationary: entity.type !== 'ship', damage: 0, power: 1,
        // Content writes already interpolated frame-local socket poses, so the registry must
        // not also transform an owner/socket a second time.
      });
      if (!source) { this.diagnostics.rejectedCapacity++; continue; }
      // Registration resolves color and colorHex. Untinted lamps can
      // follow the live glass, even when it changes during flight.
      const tinted = explicit && (definition.color != null || definition.colorHex != null);
      // The original 47-A mark lit the lid from high above the can.
      // From the lens itself that power bleaches the painted straps.
      const onLid = explicit && emitter && data.scenarioActorId === 'evidence_spindle_47a'
        && definition.id === 'mark';
      const entry = { id, source, definition, profile, socket, emitter, explicit, radiusOffset,
        lampPhase: emitter?.side && emitter.material.userData?.spacefaceLampChannel === emitter.side
          ? lampPhaseForKey(emitter.material.uuid) : null,
        glass: !tinted && emitter ? emitter.material : null,
        baseColor: !tinted && emitter ? emitter.color : source.color.clone(), hotColor: new Color(0xff5a23),
        intensity: finite(definition.intensity, profile.intensity) * (onLid ? .1 : 1),
        range: finite(definition.range, profile.range) };
      record.lights.push(entry);
      this.sourceCount++;
    }
    if (meta.reflection?.texture?.isTexture && root) this.probes.bindReflection(root, meta.reflection.texture, meta.reflection.intensity);
    this.records.set(entity.id, record);
    return record;
  }

  _census(state, meshes, center) {
    // A death camera can outlive the player. Keep the last bounded roster
    // updating until a new centre exists, including retiring swept owners.
    const list = state.entityList || state.entities?.values?.();
    if (!list || !center) return;
    this.diagnostics.census++;
    this._generation++;
    this._candidateCount = 0;
    let casterHash = 2166136261;
    const reach2 = LIMIT.reach * LIMIT.reach;
    for (const entity of list) {
      if (!positionValid(entity) || entity.alive === false) continue;
      const d2 = distanceSquared(entity.pos, center);
      if (d2 > reach2) continue;
      if (entity.collides !== false && /^(ship|station|asteroid|wreck|structure|gate)$/.test(entity.type)) {
        casterHash = Math.imul(casterHash ^ idHash(entity.id), 16777619);
        casterHash = Math.imul(casterHash ^ Math.round(entity.pos.x * 4), 16777619);
        casterHash = Math.imul(casterHash ^ Math.round(finite(entity.pos.y) * 4), 16777619);
        casterHash = Math.imul(casterHash ^ Math.round(entity.pos.z * 4), 16777619);
        if (entity.type === 'ship') {
          casterHash = Math.imul(casterHash ^ Math.round(finite(entity.pitch) * 100), 16777619);
          casterHash = Math.imul(casterHash ^ Math.round(finite(entity.bank) * 100), 16777619);
        }
        casterHash = Math.imul(casterHash ^ Math.round(finite(entity.rot) * 100), 16777619);
      }
      const root = meshes?.get?.(entity.id) || null;
      const rootMeta = root?.userData?.nocturne ?? vigilFor(root, entity.data);
      if (rootMeta === false || rootMeta?.enabled === false || root?.visible === false) continue;
      // Automatic fixtures need a visible lens or a station mast. A cloud
      // of still-loading bodies must not evict the yard that surrounds it.
      // Explicit position-only lamps can still run ahead of their models.
      if (!root && !Array.isArray(entity.data?.nocturne?.lights)) continue;
      const archetype = typeof rootMeta?.profile === 'string'
        ? NOCTURNE_PROFILE_ALIASES[rootMeta.profile] || (NOCTURNE_LAYOUTS[rootMeta.profile] ? rootMeta.profile : null)
        : resolveNocturneArchetype(entity);
      if (!archetype && !rootMeta?.lights && !entity.data?.nocturne?.lights) continue;
      // The player's primary drive is already declared by the live plume's event owner.
      // Nav lights still belong here; filter only its drive descriptor below during update.
      let at = this._candidateCount;
      // At a berth or a gate the origin can be hundreds of units behind
      // the nearest wall. Rank the approach by clearance, keeping a small
      // distance term inside a ring so the pilot still wins a crowded slot.
      const landmark = entity.type === 'station' || entity.type === 'gate'
        || entity.type === 'structure' || entity.type === 'wreck' || entity.type === 'derelict';
      const score = landmark
        ? Math.max(d2 * .01, Math.max(0, Math.sqrt(d2) - Math.max(0, finite(entity.radius))) ** 2)
        : d2 * (archetype === 'ship' ? 1.7 : 1);
      while (at > 0 && this._candidateDistance[at - 1] > score) at--;
      if (at >= this.maxOwners) continue;
      for (let j = Math.min(this._candidateCount, this.maxOwners - 1); j > at; j--) {
        this._candidateEntity[j] = this._candidateEntity[j - 1]; this._candidateRoot[j] = this._candidateRoot[j - 1];
        this._candidateArchetype[j] = this._candidateArchetype[j - 1]; this._candidateDistance[j] = this._candidateDistance[j - 1];
      }
      this._candidateEntity[at] = entity; this._candidateRoot[at] = root;
      this._candidateArchetype[at] = archetype || 'dock'; this._candidateDistance[at] = score;
      if (this._candidateCount < this.maxOwners) this._candidateCount++;
    }
    if (casterHash !== this._casterHash) { this.casterEpoch++; this._casterHash = casterHash; }
    // Remove vacancies before admissions so a moving camera never starves at the capacity limit.
    for (const record of this.records.values()) {
      let retained = false;
      for (let i = 0; i < this._candidateCount; i++) if (this._candidateEntity[i] === record.entity
        && this._candidateRoot[i] === record.root && this._candidateArchetype[i] === record.archetype
        && (record.root?.children?.length || 0) === record.children
        && (record.root?.userData?.__socketCache ?? null) === record.socketCache
        && bindingsVisible(record)) { retained = true; break; }
      if (!retained) this._remove(record);
    }
    for (let i = 0; i < this._candidateCount; i++) {
      const entity = this._candidateEntity[i];
      if (!this.records.has(entity.id)) this._admit(entity, this._candidateRoot[i], this._candidateArchetype[i]);
    }
    for (let i = this._candidateCount; i < this.maxOwners; i++) { this._candidateEntity[i] = null; this._candidateRoot[i] = null; }
    this.diagnostics.owners = this.records.size;
    this.diagnostics.sources = this.sourceCount;
  }

  _power(entity) {
    const data = entity.data || EMPTY;
    if (entity.alive === false || data.disabled === true || data.powered === false || DARK_POWER.has(data.powerState)) return 0;
    return clamp01Number(finite(data.lightPower, finite(data.powerLevel, 1)));
  }

  _pose(record, entry, membrane, batch = null) {
    const { source, definition, socket, emitter } = entry;
    const root = record.root;
    const origin = socket || root;
    if (origin && origin.localToWorld !== Object3D.prototype.localToWorld) {
      if (batch) batch.serial++;
      batch = null;
      origin.updateWorldMatrix?.(true, false);
    }
    if (socket) {
      if (emitter) this._sourcePosition.copy(emitter.center);
      else if (entry.explicit && definition.offset) this._sourcePosition.fromArray(definition.offset);
      else this._sourcePosition.set(0, 0, 0);
      if (socket.localToWorld) lampToWorld(socket, this._sourcePosition, batch);
      else this._sourcePosition.copy(socket.position);
    } else {
      const offset = definition.offset || ZERO3;
      if (root) {
        this._sourcePosition.fromArray(offset);
        // Automatic layouts give fractions of the physical radius in the root's yaw frame (not model units).
        if (entry.radiusOffset) this._sourcePosition.multiplyScalar(record.mastRadius || record.radius).applyQuaternion(root.quaternion).add(root.position);
        else lampToWorld(root, this._sourcePosition, batch);
      } else {
        atBody(this._sourcePosition, record.entity.pos, membrane, this._local, entry.radiusOffset ? ZERO3 : offset);
        if (entry.radiusOffset) {
          const yaw = finite(record.entity.rot), c = Math.cos(yaw), s = Math.sin(yaw);
          this._sourcePosition.x += record.radius * (offset[0] * c - offset[2] * s);
          this._sourcePosition.y += record.radius * offset[1];
          this._sourcePosition.z += record.radius * (offset[0] * s + offset[2] * c);
        }
      }
    }
    source.position.copy(this._sourcePosition);
    const aim = definition.aim;
    if (aim && root) {
      // Automatic layouts use physical-radius aims in the root's yaw frame. Authored aims use
      // model-local WU and the complete transform so scale/animation is respected.
      if (entry.explicit) { this._sourceTarget.fromArray(aim); lampToWorld(root, this._sourceTarget, batch); }
      else {
        this._sourceTarget.fromArray(aim).multiplyScalar(record.mastRadius || record.radius).applyQuaternion(root.quaternion).add(root.position);
      }
    } else if (socket && (source.type === 'spot' || source.type === 'area')) {
      this._sourceTarget.set(1, -0.35, 0);
      this._sourceTarget.transformDirection(socket.matrixWorld).multiplyScalar(100).add(source.position);
    } else this._sourceTarget.copy(source.position).add(this._direction.set(0, -1, 0));
    source.target.copy(this._sourceTarget);
  }

  update(state, dt, membrane, options = EMPTY) {
    const step = Math.max(0, Math.min(0.25, finite(dt)));
    this._time += step;
    this._clock += step;
    const player = state?.entities?.get?.(state.playerId);
    const center = player?.pos || options.center || null;
    const root = player ? options.meshes?.get?.(player.id) : null;
    const sockets = root?.userData?.__socketCache;
    // Rebind the pilot's lights on the first frame of a new life or hull,
    // including an authored model grafted into a retained boundary.
    if (this._clock >= LIMIT.censusSeconds || player !== this._pilot || root !== this._pilotRoot
        || sockets !== this._pilotSockets) {
      this._pilot = player; this._pilotRoot = root; this._pilotSockets = sockets;
      this._clock = 0;
      this._census(state, options.meshes, center);
    }
    const time = finite(worldNowFor(state), this._time);
    const reduced = options.reducedFlash === true;
    let dominant = state?.run?.phase === 'active' ? NOCTURNE_COMPOSITIONS.combat : NOCTURNE_COMPOSITIONS.vacuum;
    let dominantDistance = Infinity;
    this.media.length = 0;
    this.probes.begin(options.camera);
    for (let ownerIndex = 0; ownerIndex < this._candidateCount; ownerIndex++) {
      const record = this.records.get(this._candidateEntity[ownerIndex]?.id);
      if (!record) continue;
      const entity = record.entity;
      if (!worldRecordAlive(state, entity)) {
        this._remove(record);
        this._candidateEntity[ownerIndex] = this._candidateRoot[ownerIndex] = null;
        continue;
      }
      const data = entity.data || EMPTY;
      const power = this._power(entity);
      const damage = entity.hullMax > 0 ? clamp01Number(1 - finite(entity.hull, entity.hullMax) / entity.hullMax) : 0;
      const visible = !record.root || record.root.visible !== false && record.root.parent != null;
      if (record.shade) record.shade.update(record.root.position, visible && this.probes.enabled !== false);
      if (record.wreck) record.wreck.restored =
        data.worldSitePresentation?.componentStatuses?.emergency_relay_clock === 'synchronized';
      const batch = record.lights.length > 1 ? this._lampMatrices : null;
      if (batch) batch.serial++;
      for (const entry of record.lights) {
        const source = entry.source;
        const definition = entry.definition;
        const profile = entry.profile;
        this._pose(record, entry, membrane, batch);
        let active = visible && power > 0 && definition.enabled !== false;
        if (entry.socket && !attachmentVisible(entry.socket, record.root)) active = false;
        if (definition.condition === 'emergency') active &&= data.emergencyLight === true || data.lightFixture === 'warning'
          || data.powerState === 'emergency' || data.emergency === true;
        if (definition.condition === 'reactor') active &&= activeReactor(data) || data.lightFixture === 'reactor';
        if (entity.id === state.playerId && definition.id === 'drive' && !entry.explicit) active = false;
        if (record.archetype === 'ship' && (entity.docked || entity.derelict || data.derelict)) active = false;
        if (record.archetype === 'alien' && data.ecology?.disguised === true) active = false;
        let level = 1;
        // A repaired clock retires the red distress light and powers the far bay.
        if (record.wreck) {
          if (definition.id === 'evacuation') active &&= !record.wreck.restored;
          if (definition.id === 'relay') active &&= record.wreck.restored;
        }
        const response = definition.response || profile.response;
        if (response === 'cooling') active &&= finite(data.cooledAt, Infinity) > time;
        if (response === 'thrust') {
          const thrust = finite(data.thrust, finite(entity.thrust, Math.hypot(finite(entity.vel?.x), finite(entity.vel?.z)) / 120));
          level = 0.2 + 0.8 * clamp01Number(thrust);
        } else if (response === 'growth') level = 0.35 + 0.65 * clamp01Number(finite(data.growth, finite(data.biomassFraction, 1)));
        else if (response === 'process') level = data.productionPaused === true || data.operational === false ? 0 : 1;
        const heat = clamp01Number(finite(data.heatFraction, entity.heatMax > 0 ? finite(entity.heat) / entity.heatMax : data.overheating === true ? 1 : 0));
        if (response === 'heat') level *= 0.75 + 0.65 * heat;
        const phase = record.phase + finite(definition.phase, finite(profile.phase));
        if (!reduced && profile.rhythm === 'emergency') level *= 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (time * 0.8 + phase)), 4);
        if (entry.lampPhase != null) {
          level *= lampGain(entry.emitter.side, LAMP_UNIFORMS.sfLampTime.value, entry.lampPhase,
            reduced || LAMP_UNIFORMS.sfLampMotion.value < 0.5);
        } else if (!reduced && profile.rhythm === 'navigation' && !entry.emitter) {
          level *= 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(TAU * (time * 0.7 + phase)), 8);
        }
        if (!reduced && profile.rhythm === 'breath') level *= 0.76 + 0.24 * Math.sin(TAU * (time * 0.16 + phase));
        source.enabled = active;
        source.power = power;
        // Emergency batteries retain their authored warning output as the main hull fails.
        source.damage = definition.condition === 'emergency' ? 0 : damage * 0.8;
        if (entry.emitter?.material?.emissive && entry.emitter.baseIntensity > 0) {
          level *= Math.max(0, finite(entry.emitter.material.emissiveIntensity, 1)) / entry.emitter.baseIntensity;
        }
        source.intensity = entry.intensity * level;
        source.range = entry.range;
        source.color.copy(entry.glass?.emissive || entry.baseColor);
        if (heat > 0.7 && response !== 'growth' && profile.rhythm !== 'navigation') source.color.lerp(entry.hotColor, (heat - 0.7) * 0.75);
      }
      const composition = record.composition;
      // Authored atmosphere follows actual industrial/biological geometry; wreck smoke requires
      // a live reactor or explicit smoke/medium tag. No blanket sector fog, including combat.
      let hasEmission = false;
      for (const entry of record.lights) if (entry.source.enabled && entry.source.intensity > 0
        && entry.source.power > 0 && entry.source.damage < 1) { hasEmission = true; break; }
      if (!composition || !visible || !hasEmission) continue;
      if (record.root) this._center.copy(record.root.position);
      else atBody(this._center, entity.pos, membrane, this._local);
      const d2 = center ? distanceSquared(entity.pos, center) : Infinity;
      if (d2 < dominantDistance && d2 < (record.radius * 2.5 + 100) ** 2) { dominantDistance = d2; dominant = composition; }
      const mediumProfile = record.medium != null ? record.medium : composition.medium;
      const allowedMedium = (record.archetype !== 'derelict' || data.smoke === true || activeReactor(data) || record.medium)
        && (entity.type !== 'fauna' || data.smoke === true || data.gas === true || data.sporeDensity > 0 || record.medium);
      if (mediumProfile && allowedMedium && this.media.length < this._mediaPool.length) {
        const medium = this._mediaPool[this.media.length];
        medium.id = record.mediumId;
        medium.center.copy(this._center);
        if (mediumProfile.radii) medium.radii.fromArray(mediumProfile.radii).multiplyScalar(record.radius);
        else medium.radii.setScalar(record.radius);
        medium.density = Math.max(0, finite(mediumProfile.density)) * (record.archetype === 'alien' ? 0.5 + 0.5 * clamp01Number(finite(data.growth, 1)) : 1);
        medium.color.set(mediumProfile.color ?? 0xffffff);
        medium.anisotropy = Math.max(-0.5, Math.min(0.7, finite(mediumProfile.anisotropy)));
        medium.extinction = Math.max(0, finite(mediumProfile.extinction, 1));
        medium.noise = clamp01Number(finite(mediumProfile.noise));
        this.media.push(medium);
      }
      const probe = composition.probe;
      if (probe) {
        this._radii.fromArray(probe.radii).multiplyScalar(record.radius);
        this._direction.fromArray(probe.direction);
        if (record.root) this._direction.applyQuaternion(record.root.quaternion);
        this.probes.write(this._center, this._radii, probe, power * (1 - damage), this._direction);
      }
    }
    this.probes.end();
    this.wreck?.present(step, options.camera, reduced || state?.settings?.video?.motionReduce,
      this.wreck.restored, player, options.meshes?.get(player?.id) || player?.view?.root);
    this.compositionId = dominant.id;
    this.exposureTarget = dominant.exposure;
    this.exposureRange[0] = dominant.exposureRange[0]; this.exposureRange[1] = dominant.exposureRange[1];
    this.diagnostics.owners = this.records.size; this.diagnostics.sources = this.sourceCount;
    return this;
  }

  /** Model streaming/replacement can invalidate an admitted root without a scene-wide walk. */
  invalidateRoot(root) {
    for (const record of this.records.values()) if (record.root === root) this._remove(record);
    this._clock = LIMIT.censusSeconds;
    this.casterEpoch++;
  }
  clear(options = EMPTY) {
    for (const record of this.records.values()) this._remove(record, options);
    this._candidateEntity.fill(null); this._candidateRoot.fill(null);
    this._candidateCount = 0;
    this._pilot = this._pilotRoot = this._pilotSockets = null;
    this.media.length = 0; this.probes.clear(); this._clock = LIMIT.censusSeconds;
    this.compositionId = 'vacuum'; this.exposureTarget = 1;
    this.exposureRange[0] = 0.85; this.exposureRange[1] = 1.05;
    this.casterEpoch++;
  }
  dispose(options = EMPTY) { this.clear(options); this.probes.dispose(options); }
}
