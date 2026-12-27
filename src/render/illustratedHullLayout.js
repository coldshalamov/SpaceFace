// Paint layouts use the model's coordinate frame, not its texture atlas or world position.
// One additional vertex attribute; no texture, draw, per-frame traversal or shader variant.
import { BufferAttribute, Matrix4, Vector3 } from 'three';
import { CAVITY_DIGITS, cavityKey } from './hullCavity.js';
import { HULL_CAVITIES } from './hullCavities.generated.js';

const coordinates = new WeakMap();
const point = new Vector3();
const identity = new Matrix4();
// Each byte is two signed visibility values. A direct lookup avoids repeated
// string searches and division on the main thread when a sector is admitted.
const evenSky = new Float32Array(128), oddSky = new Float32Array(128);
for (let i = 0; i < CAVITY_DIGITS.length; i++) {
  const code = CAVITY_DIGITS.charCodeAt(i);
  evenSky[code] = -(i & 7) / 7;
  oddSky[code] = -(i >> 3) / 7;
}

// SHIFT-31: an outlaw-patched hull is the generic-ship grammar (kind 1) with the side stripe
// broken at one repaired panel seam. It needs its own kind value because the kind is the only
// layout parameter the surface hook forwards to the shader; every other kind keeps straight
// paint, and the player's own hull (kind 1, low strength) is never patched.
export const HULL_LAYOUT_KIND_OUTLAW_PATCHED = 10;
// These uniforms are selected on the mounted hostile only. The Lancer
// flies the same airframe as the player's Wasp.
export const LANCER_PAINT = Object.freeze({ kind: 11, strength: 0.96, accent: '#cee8dd' });
export const CORSAIR_PAINT = Object.freeze({ kind: 12, strength: 0.90, accent: '#c4743f' });
const FREIGHT_BANDS = Object.freeze({ kind: 13, strength: 0.88, accent: '#f3cb79' });
const REAVER_FINS = Object.freeze({ kind: 14, strength: 0.25, accent: '#8d1821' });
const PATROL_BANDS = Object.freeze({ kind: 15, strength: 0.92, accent: '#e5f3fa' });

/** Mount only on the authored panels. These ship IDs come from the
 * released part, so a faction kit keeps its own identity across LODs. */
export function fittedHullPaint(data, threatPaint) {
  if (!data?.spacefaceHullBounds || data.spacefaceMaterialRole !== 'hull') return null;
  const ship = data.forgeShip;
  if (ship === 'helios_span_mts' || ship === 'helios_span') {
    return data.spacefaceAuthoredMaterialName === 'Material_Armor_box' || data.forgeFinish === 'paint'
      ? FREIGHT_BANDS : null;
  }
  if (data.forgeFinish !== 'paint') return null;
  if (ship === 'ashline_rig') return REAVER_FINS;
  if (ship === 'hornet_scn_interdictor' || ship === 'wasp_scn_patrol') {
    return data.spacefaceHullStencils?.decalId === 'concord' ? PATROL_BANDS : null;
  }
  return ship === 'wasp' || ship === 'ashline_rig_corsair_blade' ? threatPaint : null;
}
// Normalised hull x (`sfLong`) of the repaired seam: panel-grid seam n = 3, i.e.
// (x + 0.51) * 7 = 3 exactly, where the grid already draws a seam. It sits well aft of the
// nose band (0.22..0.30), so the break can never touch the nose mark.
export const HULL_LAYOUT_REPAIR_SEAM_LONG = 3 / 7 - 0.51;

/** True only for the outlaw-patched layout (kind 10, or an explicit `seamBreak: 1` param). */
export function hullLayoutHasSeamBreak(layout) {
  return !!layout && (layout.seamBreak === 1 || layout.kind === HULL_LAYOUT_KIND_OUTLAW_PATCHED);
}

/** JS mirror of the GLSL repair-seam mask: 1 on the seam, 0 a panel away (and at the nose band). */
export function repairSeamMask(longPos) {
  if (!Number.isFinite(longPos)) return 0;
  const d = Math.abs(longPos - HULL_LAYOUT_REPAIR_SEAM_LONG);
  const t = Math.min(1, Math.max(0, (0.024 - d) / (0.024 - 0.010)));
  return t * t * (3 - 2 * t);
}

export function hullLayoutForAsset(assetId = '') {
  const id = String(assetId).toLowerCase();
  if (id === 'place_habitat_pod_derelict') return { kind: 9, strength: 0.65, accent: '#cbaa79' };
  if (/aftermath|dead_hulk|debris_chunk/.test(id)) return { kind: 8, strength: 0.96, accent: '#b69b72' };
  if (/weapon_/.test(id)) return { kind: 5, strength: 0.85, accent: '#efba68' };
  if (/gate_jump/.test(id)) return { kind: 7, strength: 0.9, accent: '#ddb878' };
  if (/station_military|support_gantry/.test(id)) return { kind: 6, strength: 0.9, accent: '#d7d7b9' };
  if (/station/.test(id)) return { kind: 4, strength: 0.9, accent: '#dda877' };
  if (/yard_tug|cradle|ore_barge|prospector|repair_tender|scrap_sweeper/.test(id)) return { kind: 2, strength: 0.95, accent: '#eedeb0' };
  if (/bastion|wasp|hornet|inspection_cutter/.test(id)) return { kind: 3, strength: 0.92, accent: '#dec793' };
  // Outlaw-patched: the authored hulls the raider livery dresses (illustratedLivery.js:
  // helios_span_reach, ashline_rig). Same strength/accent as the generic helios grammar below;
  // `seamBreak` marks the stripe break the shader applies for kind 10 only.
  if (/helios_span_reach|ashline_rig/.test(id)) return { kind: HULL_LAYOUT_KIND_OUTLAW_PATCHED, strength: 0.86, accent: '#e6d5ae', seamBreak: 1 };
  if (/kestrel|borrowed_time/.test(id)) return { kind: 1, strength: 0.46, accent: '#afd3c9' };
  if (/helios_|ashline_rig|survey_pin|rescue_lifter|apron_shuttle|salvage_cutter|express_liner|volatiles_tanker|drifter/.test(id)) return { kind: 1, strength: 0.86, accent: '#e6d5ae' };
  if (/aftermath|dead_hulk|debris|pod_|rescue_capsule|lane_|tally|claim_mark|cold_locker|ash_pin|whistle|memorial|mining_drone/.test(id)) return { kind: 2, strength: 0.65, accent: '#cbaa79' };
  return null;
}

export function prepareHullLayoutGeometry(geometry, matrix, assetId) {
  // Procedural hulls request coordinates directly and keep their source primitives shared.
  const procedural = assetId == null;
  const source = geometry?.attributes?.position;
  if (!source) return geometry;
  const bake = HULL_CAVITIES[assetId];
  // Package-local visibility lives beside the indexed primitive that owns
  // it. Only single-placement rigid parts carry this stream. No new sampler.
  const packed = geometry.userData?.spacefaceCavity;
  const cavity = typeof packed === 'string' && packed.length === Math.ceil(source.count / 2)
    ? packed : bake && source.count ? bake[cavityKey(source, matrix)] : null;
  if (!cavity && !procedural && !hullLayoutForAsset(assetId)) return geometry;
  const key = matrix.elements.join(',');
  const prior = coordinates.get(geometry);
  if (prior?.key === key) return geometry;
  if (prior?.variants.has(key)) return prior.variants.get(key);
  // Reused meshes can occupy different places in a source assembly. Only that case needs a clone.
  const target = prior || procedural ? geometry.clone() : geometry;
  if (procedural) target.userData = { ...target.userData, spacefaceSharedAsset: true };
  if (!cavity && matrix.equals(identity)) {
    // Compiled hull batches are already in asset space. Alias their existing GPU buffer.
    target.setAttribute('sfHullPosition', source);
  } else {
    const width = cavity ? 4 : 3;
    const array = new Float32Array(source.count * width);
    const data = source.isInterleavedBufferAttribute ? source.data.array : source.array;
    const stride = source.isInterleavedBufferAttribute ? source.data.stride : source.itemSize;
    const offset = source.isInterleavedBufferAttribute ? source.offset : 0;
    const e = matrix.elements;
    const supported = data instanceof Int16Array || data instanceof Float32Array;
    const affine = source.itemSize === 3 && e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1;
    if (affine && source.normalized && data instanceof Int16Array && e[1] === 0 && e[2] === 0
        && e[4] === 0 && e[6] === 0 && e[8] === 0 && e[9] === 0) {
      // Static package plates already face the right way. Preserve the
      // signed-short endpoint and Three's operation order at paint seams.
      const sx = e[0], sy = e[5], sz = e[10], tx = e[12], ty = e[13], tz = e[14];
      for (let i = 0, j = offset, k = 0; i < source.count; i++, j += stride, k += width) {
        array[k] = sx * Math.max(data[j] / 32767, -1) + tx;
        array[k + 1] = sy * Math.max(data[j + 1] / 32767, -1) + ty;
        array[k + 2] = sz * Math.max(data[j + 2] / 32767, -1) + tz;
      }
    } else if (supported && affine
        && (!source.normalized || data instanceof Int16Array)) {
      // Release meshes use affine transforms and quantized positions. Decode once per
      // component without the generic accessor/vector dispatch, keeping its exact arithmetic.
      const normalized = source.normalized;
      for (let i = 0, j = offset, k = 0; i < source.count; i++, j += stride, k += width) {
        const x = normalized ? Math.max(data[j] / 32767, -1) : data[j];
        const y = normalized ? Math.max(data[j + 1] / 32767, -1) : data[j + 1];
        const z = normalized ? Math.max(data[j + 2] / 32767, -1) : data[j + 2];
        array[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
        array[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        array[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    } else {
      // Other encodings and projective matrices retain Three's general decoding path.
      for (let i = 0; i < source.count; i++) {
        point.fromBufferAttribute(source, i).applyMatrix4(matrix).toArray(array, i * width);
      }
    }
    if (cavity) {
      // Only negative w denotes blocked sky. A three-component buffer supplies
      // +1 in GL and a blank merged attribute supplies zero, both fully open.
      for (let i = 0, k = 3; i < cavity.length; i++, k += 8) {
        const code = cavity.charCodeAt(i);
        array[k] = evenSky[code];
        if (k + 4 < array.length) array[k + 4] = oddSky[code];
      }
    }
    target.setAttribute('sfHullPosition', new BufferAttribute(array, width));
  }
  coordinates.set(target, { key, variants: new Map() });
  if (prior) prior.variants.set(key, target);
  else if (procedural) coordinates.set(geometry, { variants: new Map([[key, target]]) });
  return target;
}

export const HULL_LAYOUT_GLSL = /* glsl */`
  // The broad paint blocks survive the flight camera. Fine seams disappear through fwidth
  // instead of sparkling; they complement the source model's normal map and real geometry.
  vec3 sfP = (vSfHullPosition - sfHullCenter) / max(sfHullSize, vec3(0.001));
  vec3 sfFace = cross(dFdx(vSfHullPosition), dFdy(vSfHullPosition));
  float sfDeck = smoothstep(0.24, 0.70, abs(sfFace.y) / max(length(sfFace), 0.00001));
  float sfSpan = abs(sfP.z);
  float sfLong = sfP.x;
  float sfSpine = (1.0 - smoothstep(0.16, 0.21, sfSpan)) * (1.0 - smoothstep(0.14, 0.26, sfLong));
  float sfShoulder = smoothstep(0.31, 0.35, sfSpan);
  vec2 sfGrid = vec2((sfLong + 0.51) * 7.0, (sfP.z + 0.52) * 5.0);
  vec2 sfCell = fract(sfGrid);
  vec2 sfAA = max(fwidth(sfGrid) * 1.2, vec2(0.006));
  vec2 sfSeamAxes = 1.0 - smoothstep(vec2(0.012), vec2(0.012) + sfAA, min(sfCell, 1.0 - sfCell));
  float sfFineVisibility = 1.0 - smoothstep(0.12, 0.35, max(sfAA.x, sfAA.y));
  float sfSeam = max(sfSeamAxes.x, sfSeamAxes.y) * sfDeck * sfFineVisibility;
  vec2 sfPanelId = floor(sfGrid);
  float sfPanelHash = fract(sin(dot(sfPanelId, vec2(127.1, 311.7))) * 43758.5453);
  vec3 sfPanelTemp = mix(vec3(0.97, 0.985, 1.03), vec3(1.03, 1.01, 0.97), sfPanelHash);
  // Micro-fastener relief: subtle fastener impressions spaced along panel seams.
  vec2 sfFastenerPhase = fract(sfGrid * 4.0) - 0.5;
  float sfFastenerDist = length(sfFastenerPhase);
  float sfFastener = (1.0 - smoothstep(0.14, 0.28, sfFastenerDist)) * sfSeam * sfFineVisibility;
  float sfFastenerHead = (1.0 - smoothstep(0.06, 0.16, sfFastenerDist)) * sfSeam * sfFineVisibility;
  sfSurfaceRelief = (-sfSeam * 0.00095 + sfFastener * 0.00045) * max(sfHullSize.x, sfHullSize.z)
    * sfLayoutStrength;
  sfSurfaceRoughnessDelta += ((sfPanelHash - 0.5) * 0.14 + sfSeam * 0.38) * sfDeck * sfLayoutStrength;
  float sfPanel = mod(floor(sfGrid.x) + floor(sfGrid.y) * 3.0, 4.0) / 3.0;
  float sfLeading = (1.0 - smoothstep(0.026, 0.026 + sfAA.x, sfCell.x)) * (1.0 - sfSeamAxes.x) * sfDeck * sfFineVisibility;
  float sfNoseBand = smoothstep(0.22, 0.23, sfLong) * (1.0 - smoothstep(0.29, 0.30, sfLong));
  float sfSternBand = smoothstep(-0.36, -0.35, sfLong) * (1.0 - smoothstep(-0.27, -0.26, sfLong));
  float sfStripe = 1.0 - smoothstep(0.013, 0.013 + fwidth(sfSpan), abs(sfSpan - 0.30));
  // Outlaw-patched hulls only (kind 10): the stripe is broken at the repaired panel seam
  // (grid seam n = 3, sfLong -0.08143 - the JS HULL_LAYOUT_REPAIR_SEAM_LONG). The mask cuts
  // sfStripe alone, before sfMark is built, so the nose-band mark beside it is never covered
  // and every clean hull keeps its stripe straight.
  float sfOutlaw = (sfLayoutKind > 9.5 && sfLayoutKind < 10.5) ? 1.0 : 0.0;
  float sfRepairSeam = 1.0 - smoothstep(0.010, 0.024 + fwidth(sfLong), abs(sfLong - (-0.08143)));
  sfStripe *= 1.0 - sfOutlaw * sfRepairSeam * 0.92;
  float sfMark = sfNoseBand * (0.32 + 0.68 * sfDeck) + sfStripe * 0.5;
  float sfUndercoat = 0.80 + sfPanel * 0.16 + (sfPanelHash - 0.5) * 0.06 - sfSpine * 0.52 - sfShoulder * 0.23;
  // Two recessed equipment wells inside the central service deck. A wide bevel and louvres
  // describe manufacture at useful play distances, then fade together before becoming noise.
  float sfWellX = abs(fract((sfLong + 0.38) * 5.0) - 0.5) * 0.20;
  float sfWellEdge = max(sfWellX / 0.070, abs(sfP.z) / 0.115);
  float sfWellArea = sfDeck * smoothstep(-0.37, -0.35, sfLong)
    * (1.0 - smoothstep(0.015, 0.035, sfLong));
  float sfWellAA = max(fwidth(sfWellEdge), 0.025);
  float sfWell = (1.0 - smoothstep(0.85, 0.92 + sfWellAA, sfWellEdge)) * sfWellArea;
  float sfWellRim = (smoothstep(0.72, 0.82, sfWellEdge)
    - smoothstep(0.95, 1.02 + sfWellAA, sfWellEdge)) * sfWellArea;
  float sfLouvrePhase = sfLong * 75.0;
  float sfLouvreVisibility = 1.0 - smoothstep(0.25, 0.65, fwidth(sfLouvrePhase));
  float sfLouvre = pow(0.5 + 0.5 * cos(sfLouvrePhase * 6.283185), 2.0) * sfWell * sfLouvreVisibility;
  float sfEquipment = (sfLayoutKind < 3.5 || sfOutlaw > 0.5) ? 1.0 : 0.0;
  sfSurfaceRelief += (sfWellRim * 0.002 - sfWell * 0.004 + sfLouvre * 0.0025)
    * max(sfHullSize.x, sfHullSize.z) * sfEquipment * sfLayoutStrength;
  if (sfLayoutKind > 1.5 && sfLayoutKind < 2.5) {
    // Working craft: diagonal safety comb at the power-pack, cream forward shoulder.
    float sfCombPhase = (sfLong + sfP.z * 0.30) * 36.0;
    float sfCombAA = max(fwidth(sfCombPhase), 0.01);
    float sfComb = smoothstep(-sfCombAA * 6.28, sfCombAA * 6.28, sin(sfCombPhase * 6.283185));
    float sfCombVisibility = 1.0 - smoothstep(0.15, 0.35, sfCombAA);
    sfMark = max(sfMark, sfSternBand * sfComb * sfDeck * sfCombVisibility);
    sfUndercoat -= sfSternBand * (1.0 - sfComb) * 0.38 * sfCombVisibility;
  } else if (sfLayoutKind > 2.5 && sfLayoutKind < 3.5) {
    // Patrol: swept chevrons and a dark armored central channel.
    float sfChevron = 1.0 - smoothstep(0.020, 0.030 + fwidth(sfLong), abs(sfLong - sfSpan * 0.65 - 0.11));
    sfMark = max(sfStripe * 0.8, sfChevron * sfDeck);
    sfUndercoat -= sfSpine * 0.12;
  } else if (sfLayoutKind > 3.5 && sfLayoutKind < 4.5) {
    // Habitats: concentric districts, radial access ways and warm docking aprons.
    float sfRadius = length(sfP.xz);
    float sfDistrict = fract(sfRadius * 8.0);
    float sfApron = 1.0 - smoothstep(0.06, 0.09 + fwidth(sfDistrict), abs(sfDistrict - 0.5));
    sfUndercoat = 0.65 + sfPanel * 0.22;
    sfMark = sfApron * sfDeck * 0.70;
  } else if (sfLayoutKind > 4.5 && sfLayoutKind < 5.5) {
    // Weapons: insulated dark barrel, service collar, forward emitter housing.
    sfUndercoat = 0.55 + (1.0 - smoothstep(-0.15, 0.12, sfLong)) * 0.35;
    sfMark = sfNoseBand + sfSternBand * 0.6;
  } else if (sfLayoutKind > 5.5 && sfLayoutKind < 6.5) {
    // Rectangular yards / military docks: access corridors between two equipment districts.
    float sfAccess = 1.0 - smoothstep(0.045, 0.065, abs(sfP.z - 0.14));
    float sfServiceBlock = (1.0 - smoothstep(-0.13, -0.08, sfLong)) * smoothstep(-0.18, -0.12, sfP.z);
    sfUndercoat = 0.72 + sfPanel * 0.16 - sfServiceBlock * 0.36;
    sfMark = sfAccess * sfDeck * 0.65 + sfNoseBand * sfShoulder;
  } else if (sfLayoutKind > 14.5) {
    // Matching inspection bands sweep from the aft deck out to both
    // wings. Leave the central registry and the roundel on clear paint.
    float sfArm = sfLong + 0.14 + sfSpan * 0.34;
    float sfArmAA = max(0.004, fwidth(sfArm));
    float sfDouble = max(1.0 - smoothstep(0.037, 0.037 + sfArmAA, abs(sfArm)),
      1.0 - smoothstep(0.012, 0.012 + sfArmAA, abs(sfArm + 0.084)));
    sfMark = sfDouble * smoothstep(0.125, 0.155, sfSpan);
    sfUndercoat = 0.46 + sfPanel * 0.08;
  } else if (sfLayoutKind > 13.5) {
    // The Rig's forward prongs are offset blades. Cut dark gullets into
    // the paint and lift the torn lips in the existing relief pass.
    float sfPhase = (sfLong + 0.08) * 6.0 + step(0.0, sfP.z) * 0.36;
    float sfTooth = fract(sfPhase);
    float sfEdge = sfSpan + sfLong * 0.16 - 0.45 + sfTooth * 0.17;
    float sfProng = smoothstep(-0.08, 0.0, sfLong) * smoothstep(0.18, 0.26, sfSpan);
    float sfBite = sfProng * (1.0 - smoothstep(0.18, 0.50, fwidth(sfPhase)));
    float sfLip = smoothstep(-0.02, 0.01 + fwidth(sfSpan), sfEdge);
    sfUndercoat = mix(0.61 + sfPanel * 0.14, 0.11, sfBite);
    sfMark = sfBite * sfLip;
    sfSurfaceRelief += sfMark * sfHullSize.z * 0.012;
    sfNeutralPaint = 1.0;
  } else if (sfLayoutKind > 12.5) {
    // Bind the Span's broad cargo shoulders together with two gold
    // straps. Stop at the box ends, before the motor and cab.
    float sfBox = abs(sfLong + 0.015);
    float sfBay = (1.0 - smoothstep(0.252, 0.267, sfBox)) * smoothstep(0.12, 0.23, sfSpan);
    float sfStrap = 1.0 - smoothstep(0.032, 0.042 + fwidth(sfLong), abs(sfBox - 0.177));
    sfMark = sfBay * max(sfStrap, smoothstep(0.35, 0.38, sfSpan) * 0.66);
    sfUndercoat = mix(0.51, 1.08, sfBay) + sfPanel * 0.1;
    sfNeutralPaint = 1.0;
  } else if (sfLayoutKind > 11.5) {
    // The Blade keeps its copper chine. Darken the high deck, leaving
    // two low, swept outer rails visible over the engines.
    float sfChine = abs(sfSpan + sfLong * 0.27 - 0.28);
    sfUndercoat = mix(0.40, 0.14, sfDeck) + sfPanel * 0.05;
    sfMark = (1.0 - smoothstep(0.030, 0.046 + fwidth(sfChine), sfChine))
      * (1.0 - smoothstep(0.03, 0.19, sfLong));
    sfNeutralPaint = 1.0;
  } else if (sfLayoutKind > 10.5) {
    // Narrow the painted spine toward the muzzle and cross it once at
    // the tip. Both are in the fitted hull's +X coordinates at every LOD.
    float sfWidth = mix(0.090, 0.026, smoothstep(-0.10, 0.44, sfLong));
    float sfNeedle = (1.0 - smoothstep(sfWidth, sfWidth + fwidth(sfSpan) + 0.004, sfSpan))
      * smoothstep(-0.20, 0.06, sfLong);
    float sfTip = 1.0 - smoothstep(0.031, 0.042 + fwidth(sfLong), abs(sfLong - 0.374));
    sfMark = max(sfNeedle, sfTip);
    sfUndercoat = 0.55 + sfPanel * 0.11;
  } else if (sfLayoutKind > 9.5 && sfLayoutKind < 10.5) {
    // Outlaw-patched (kind 10): the generic-ship defaults above stand (nose band, broken
    // stripe, spine and wells); no comb, chevron or district repaint replaces them.
  } else if (sfLayoutKind > 8.5) {
    // Pressure shells retain the broad panel seams over their authored finish.
    sfUndercoat = 0.86 + sfPanel * 0.12;
    sfMark = 0.0;
  } else if (sfLayoutKind > 7.5) {
    // Wrecks: carbonized fracture ends and irregular surviving paint islands. Clean generic
    // service stripes would make salvage look like freshly manufactured traffic.
    float sfBreakup = sin(sfP.x * 37.0 + sin(sfP.z * 29.0)) * 0.08;
    float sfChar = smoothstep(0.12 + sfBreakup, 0.38 + sfBreakup, abs(sfLong));
    sfUndercoat = mix(0.58, 0.075, sfChar) + sfPanel * 0.08;
    sfMark = sfLeading * 0.15;
  } else if (sfLayoutKind > 6.5) {
    // Gate panels follow the upright aperture, never horizontal habitat rings.
    vec2 sfGatePlane = sfHullSize.z < min(sfHullSize.x, sfHullSize.y) ? sfP.xy
      : (sfHullSize.x < sfHullSize.y ? sfP.yz : sfP.xz);
    float sfGateAngle = atan(sfGatePlane.y, sfGatePlane.x);
    float sfGateWave = cos(sfGateAngle * 12.0);
    float sfGateAA = max(fwidth(sfGateWave), 0.02);
    float sfGateSegment = smoothstep(-sfGateAA, sfGateAA, sfGateWave);
    sfUndercoat = 0.48 + sfGateSegment * 0.32;
    sfMark = smoothstep(0.84 - sfGateAA, 0.95 + sfGateAA, sfGateWave) * 0.7;
  }
  vec3 sfPanelPaint = diffuseColor.rgb * sfPanelTemp * max(0.10, sfUndercoat - sfSeam * 0.55);
  sfPanelPaint = mix(sfPanelPaint, vec3(0.09, 0.10, 0.12), sfFastenerHead * 0.85);
  if (sfLayoutKind < 3.5 || sfOutlaw > 0.5) sfPanelPaint = mix(sfPanelPaint,
    vec3(0.015, 0.030, 0.050) * (0.65 + sfAlbedoY * 0.45), sfSpine * 0.72);
  sfPanelPaint = mix(sfPanelPaint, vec3(0.012, 0.023, 0.033) + sfLouvre * vec3(0.075, 0.11, 0.12),
    sfWell * sfEquipment * 0.92);
  sfPanelPaint += sfLayoutAccent * sfWellRim * sfEquipment * 0.095;
  sfPanelPaint = mix(sfPanelPaint, sfLayoutAccent * (0.42 + sfAlbedoY * 0.4), clamp(sfMark, 0.0, 1.0) * 0.83);
  sfPanelPaint += sfLayoutAccent * sfLeading * 0.045;
  // Saturated source decals survive. Explicit player paint changes the base, not the panel design.
  diffuseColor.rgb = mix(diffuseColor.rgb, sfPanelPaint, sfLayoutStrength * sfNeutralPaint);
`;
