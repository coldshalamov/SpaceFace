import * as THREE from 'three';
import {
  DEG, PASSAGE_BEAM, PASSAGE_BY_SECTOR, PASSAGE_ENTRY, PASSAGE_EXIT, PASSAGE_MODELS, passageTrapKey, passageTrapSpent,
} from '../data/flightPassages.js';
import { VAULT_BY_SECTOR, vaultBulkhead } from '../data/wreckVaults.js';
import { modelTruthRow } from '../data/modelTruth.js';
import { LOOK_HEADLIGHT } from '../data/lookMoods.js';
import { SHIP_SILHOUETTES } from '../data/shipSilhouettes.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { readFrameOrigin } from './frameCoordinates.js';
import { claimShadeRegion } from './nocturne/shadeRegions.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { loadOpaqueRaster } from './openingImages.js';
import { FOUNDRY_NIGHT_STEEL_TEXTURE, STEEL, steelSheetUv } from './arenaSets/foundrySteelSheet.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { standardMaterial } from './ships/shipKit.js';
import { refreshStaticTransform } from './staticChildMatrices.js';
import { worldNowFor } from './worldFrame.js';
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
const ARC = 0x24eaff;
const VENT = 0xff6220;
const BRINE = 0x98ffde;
const FORK = 0xf080e3;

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

// The general roof solver pulls *back* above a building. Below the floor
// of a wreck that can put the camera a whole room behind an opaque wall.
// Test the short arm from the presented hull against the actual lower deck
// rectangles. The other structures still use the ordinary roof query.
const lowerDecks = new WeakMap();
function wreckWalls(site) {
  let walls = lowerDecks.get(site);
  if (walls) return walls;
  walls = [];
  const origin = sectorGlobalOrigin(site.sectorId);
  for (const bar of site.bars) {
    const [kind, x, z, , yaw, open] = bar;
    if (open) continue;
    const { hx, hz } = vaultBulkhead(bar, modelTruthRow(PASSAGE_MODELS[kind]));
    const a = site.rot + yaw * DEG;
    walls.push({
      x: origin.x + site.center[0] + x * site.cos - z * site.sin,
      z: origin.z + site.center[1] + x * site.sin + z * site.cos,
      c: Math.cos(a), s: Math.sin(a), hx: hx + 2, hz: hz + 2,
    });
  }
  lowerDecks.set(site, walls);
  return walls;
}

// Slab entry on the pilot-to-eye segment. The projection is convex so we
// can reject a clear axis before dividing, including an exactly parallel ray.
function freeArm(wall, x, z, dx, dz) {
  const u = (x - wall.x) * wall.c + (z - wall.z) * wall.s;
  const du = dx * wall.c + dz * wall.s;
  if (Math.min(u, u + du) > wall.hx || Math.max(u, u + du) < -wall.hx) return 1;
  const v = (z - wall.z) * wall.c - (x - wall.x) * wall.s;
  const dv = dz * wall.c - dx * wall.s;
  if (Math.min(v, v + dv) > wall.hz || Math.max(v, v + dv) < -wall.hz) return 1;
  const a = du < 0 ? wall.hx : -wall.hx, b = dv < 0 ? wall.hz : -wall.hz;
  const start = Math.max(0, du ? (a - u) / du : 0, dv ? (b - v) / dv : 0);
  const end = Math.min(1, du ? (-a - u) / du : 1, dv ? (-b - v) / dv : 1);
  return start <= end ? start : 1;
}

export function seatWreckEye(state, seat, anchor, origin, pose, dt, mix) {
  const site = mix > 0 && anchor.y < -20 && VAULT_BY_SECTOR[state.world?.currentSectorId];
  if (!site) return null;
  const sector = sectorGlobalOrigin(site.sectorId);
  const x = anchor.x + origin.x, z = anchor.z + origin.z;
  if ((x - sector.x - site.center[0]) ** 2 + (z - sector.z - site.center[1]) ** 2 > 360 ** 2
      || state.mode !== 'flight' || state.ui?.docked || state.run?.kind === 'survival'
      || isRacingCorridorSession(state) || activeAuthoredRace(state)) return null;
  const dx = pose.eyeX - anchor.x, dz = pose.eyeZ - anchor.z;
  let arm = 1, gap = 58;
  for (const wall of wreckWalls(site)) {
    arm = Math.min(arm, freeArm(wall, x, z, dx, dz));
    if (mix < 1) {
      const u = Math.abs((x - wall.x) * wall.c + (z - wall.z) * wall.s) - wall.hx;
      const v = Math.abs((z - wall.z) * wall.c - (x - wall.x) * wall.s) - wall.hz;
      gap = Math.min(gap, Math.max(0, u, v));
    }
  }
  if (mix < 1) {
    // Turn in the pocket above the pilot, not on an orbit through all
    // the neighbouring cells. Keep both ends of a view change continuous.
    const pocket = Math.min(1, gap / Math.max(1, Math.hypot(dx, dz)));
    const a = Math.min(1, mix / .56);
    const b = Math.max(0, (mix - .74) / .26);
    arm = 1 - (1 - pocket) * a*a*(3-2*a) + (arm - pocket) * b*b*(3-2*b);
  }
  arm = Math.max(.02, arm);
  // Withdraw immediately from a closing wall. Ease back out when the pilot
  // turns clear so the horizon doesn't jump each time a doorpost passes.
  if (seat.vaultId === site.id && seat.arm < arm && mix > .74) {
    arm = Math.min(arm, 1 - (1 - seat.arm) * Math.exp(-Math.max(0, dt) * 7));
    if (arm > .9995) arm = 1;
  }
  seat.arm = arm;
  if (arm < 1) {
    const tight = 1 - arm;
    pose.eyeX = anchor.x + dx * arm;
    pose.eyeZ = anchor.z + dz * arm;
    // Look over the stern in close quarters. Keep the eye below the next
    // beam, and keep the horizon pointing down the pilot's line of flight.
    pose.eyeY += tight * Math.max(0, Math.min(-27, anchor.y + 37) - pose.eyeY);
    pose.lookX = anchor.x + (pose.lookX - anchor.x) * arm;
    pose.lookZ = anchor.z + (pose.lookZ - anchor.z) * arm;
  }
  return site.id;
}

// Recess a glass tube between two chamfered collars. The six facets take
// different amounts of bounce light. The exposed filament catches a bright
// streak from above and both sides, even when there is no local light.
function navigationLamp() {
  const profile = [
    [-0.5, 0, 0.23], [-0.49, 0.33, 0.72], [-0.45, 0.5, 0.18], [-0.36, 0.5, 0.08],
    [-0.31, 0.32, 0.12], [-0.3, 0.32, 1.15],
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
        // At each tip two adjacent vertices have converged to a point.
        if (i > 1) indices.push(b, b + 2, b + 1);
        if (i < profile.length - 1) indices.push(b + 1, b + 2, b + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

function guidingFreight(state, site, dx, dz) {
  const rope = state.player?.tether;
  if (!rope?.active || state.passageLampView?.load || dx * dx + dz * dz > 360 ** 2) return false;
  const freight = state.entities.get(rope.targetId);
  return freight?.alive === true && freight.data?.oneOffId === site.id + '_load'
    && (dz * site.cos - dx * site.sin) * Math.sign(site.load[2]) > -20;
}

function mountLights(root, site, guiding) {
  const m = new THREE.Matrix4(), color = new THREE.Color();
  const size = new THREE.Vector3();
  const fences = [], mouths = [[], []];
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
      mouths[Number(sign > 0)].push(count);
      bar(side * 46, 0, mouth, 19, 1.8, 2, side * sign * 0.21, LAMP);
      bar(side * 37, -3, mouth, 2, 7, 2, 0, BLUE);
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        bar(side * (37 - 9 * t), -8 - 51 * t, mouth + (edge - mouth) * t,
          1.75, 1.7, 10, 0, BLUE);
      }
    }
  }
  for (const [i, [model, , z, length]] of site.spans.entries()) {
    const start = count;
    const bounds = site.freightLift && modelTruthRow(PASSAGE_MODELS[model]).bounds;
    for (const side of [-1, 1]) {
      if (bounds) {
        // Wrap each side of the crane from a blue stripe visible overhead
        // down both faces. In Chase the tips point to the actual dive limit.
        const x = side * PASSAGE_BEAM.halfWidth, scale = length / bounds.size[0];
        const top = bounds.max[1] * scale + 2, face = bounds.size[2] * scale / 2 + 2;
        const tip = -PASSAGE_BEAM.minDepth, stem = tip + 14;
        bar(x, top, z, 4, 3, 2 * face, 0, BLUE);
        for (const end of [-1, 1]) {
          const front = z + end * face;
          bar(x, (top + stem) / 2, front, 3.5, top - stem, 3, 0, BLUE);
          for (const dir of [-1, 1]) {
            m.makeRotationZ(dir * Math.atan2(14, 10)).scale(size.set(Math.hypot(14, 10), 4, 3));
            m.setPosition(x + dir * 5, tip + 7, front);
            root.setMatrixAt(count, m);
            root.setColorAt(count++, color.setHex(BLUE));
          }
        }
      }
      bar(side * 34, -60, z, 2.5, 2, 27, 0, BLUE);
      for (const end of [-1, 1]) {
        bar(side * 34, -53, z + end * 14, 2, 12, 2, 0, DARK);
        bar(side * 34, -46, z + end * 14, 2.6, 4, 2.6, 0, LAMP);
      }
    }
    fences.push({ key: 'beams', i, n: site.spans.length, start, end: count, tint: BLUE, lift:site.freightLift });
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
    const start = count;
    for (const side of [-1, 1]) {
      bar(x - Math.sin(yaw) * side * 16, -6, z + Math.cos(yaw) * side * 16, 10, 2.7, 2.7, yaw - side * 0.42, GOLD);
    }
    fences.push({ key: 'turns', i: i-1, n: site.flank.length, start, end: count, tint: GOLD });
  }
  const vault = VAULT_BY_SECTOR[site.sectorId];
  if (vault) {
    for (const side of [-1, 1]) {
      bar(vault.offset + side * 54, 0, PASSAGE_ENTRY, 26, 3, 3, -side * 0.32, SALVAGE);
      bar(vault.offset + side * 43, -5, PASSAGE_ENTRY + 4, 3, 11, 3, 0, LAMP);
    }
    for (const [i, [, x, z, length, yaw, low]] of vault.bars.entries()) {
      if (!low || vault.vents) continue;
      for (const side of [-1, 1]) {
        if (i === vault.swingArm) {
          // The pilot can dive here on the way in. The same two lamps
          // frame the freight chute after the conveyor swings clear.
          bar(vault.offset - 4 + side * 23, -48, z, 3, 3, 34, 0, BLUE);
          continue;
        }
        const along = side * Math.min(length * 0.24, 33);
        bar(vault.offset + x + along * Math.cos(yaw * DEG), -48, z + along * Math.sin(yaw * DEG),
          2.8, 2.8, 28, yaw * DEG, BLUE);
      }
    }
    // Ignore the off-centre kit pivot here. The ice intake opens on the
    // ship's axis. A rising string leads the eye to the lip while its
    // crown is still above the top of the windscreen.
    for (const vent of vault.vents || []) {
      const z = vault.bars[vent.index][2];
      for (const side of [-1, 1]) {
        bar(vault.offset + vent.side + side * 23, 0, z, 17, 3, 3, side * .58, GOLD);
        if (vent.y < 0) {
          bar(vault.offset + side * 28, vent.y, z - 28, 3, 3, 18, 0, BLUE);
          const slope = new THREE.Matrix4().makeRotationY(-Math.PI/2);
          for (let i = 0; i < 4; i++) {
            const step = 24 + 66*i;
            m.makeRotationX(-.418).multiply(slope).scale(size.set(26, 2.5, 2.5));
            m.setPosition(vault.offset + side * (28 + 2*i), vent.y + step*.445, z + step);
            root.setMatrixAt(count, m);
            root.setColorAt(count++, color.setHex(BRINE));
          }
        } else {
          bar(vault.offset + side * 35, vent.y - 7, z, 4, 62, 4, 0, BRINE);
          bar(vault.offset + side * 21, vent.y + 25, z, 33, 4, 4, 0, BRINE);
        }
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
  // Five tuning forks, open toward the crystal. A struck drum closes
  // the fork across its crown and its face so the set reads in both views.
  const drums = [];
  if (site.id === 'passage_phoebe_echo') {
    for (const [key, x, z, length] of site.bars) {
      if (key !== 'drum') continue;
      const top = .29 * length + 1.25, front = x + .5 * length;
      const start = count, width = Math.max(2.7, .085 * length);
      bar(x - .18 * length, top, z, width, width, .42 * length, 0, FORK);
      bar(front, -.17 * length, z, width, width, .42 * length, 0, FORK);
      for (const side of [-1, 1]) {
        const zz = z + side * .16 * length;
        bar(x + .085 * length, top, zz, .66 * length, width, width, 0, FORK);
        bar(front, .065 * length, zz, width, .56 * length, width, 0, FORK);
      }
      bar(x + .35 * length, top, z, width, width, .42 * length, 0, DARK);
      bar(front, .26 * length, z, width, width, .42 * length, 0, DARK);
      drums.push({ start, end: count, bit: 1 << drums.length, rung: false });
    }
  }
  // A broken lightning stroke over the drum, a pair of hot vents
  // pointing into the kill zone. Their colour belongs to the fixture.
  const traps = [];
  for (const i of site.trap?.bars || []) {
    const [key, x, z, length] = site.bars[i];
    const bounds = modelTruthRow(PASSAGE_MODELS[key]).bounds;
    const h = bounds.max[1] * length / bounds.size[0] + 1.2;
    const start = count;
    const arc = site.trap.kind === 'drain';
    if (arc) {
      for (const side of [-1, 1]) {
        bar(x, h, z + side * length * 0.16, length * 0.5, 3.9, 3.9, -0.81, ARC);
        bar(x + side * length * 0.45, 0, z, 3.5, h * 1.7, 3.5, 0, ARC);
      }
      bar(x, h, z, length * 0.39, 3.9, 3.9, 0, ARC);
    } else {
      const toward = x > 0 ? -1 : 1;
      const vertical = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        bar(x, h, z + side * length * 0.15, length * 0.62, 5.6, 5.6, -side * toward * 0.57, VENT);
        // The cap disappears on a level approach. Carry its heat down
        // both pitched shoulders of the slag, in either direction of travel.
        m.makeRotationX(-side * 0.68).multiply(vertical)
          .scale(size.set(.49, .099, .099).multiplyScalar(length));
        for (const offset of [-.09, .135]) {
          m.setPosition(x + length * offset, length * .23, z + side * length * .337);
          root.setMatrixAt(count, m);
          root.setColorAt(count++, color.setHex(VENT));
        }
      }
    }
    traps.push({ start, end: count, ready: passageTrapKey(site, i),
      tint: arc ? ARC : VENT, spent: false });
  }
  // Two mint arrows appear when the loose load comes under tension.
  // Once both bodies reach the start the threshold itself takes over.
  if (guiding) {
    function arrow([x, z], [tx, tz], t) {
      const yaw = Math.atan2(tz - z, tx - x);
      for (const side of [-1, 1]) {
        const angle = yaw + side * .58;
        bar(x + (tx - x)*t - Math.cos(angle)*7, -3, z + (tz - z)*t - Math.sin(angle)*7,
          16, 2.8, 3, angle, 0x84ffde);
      }
    }
    const path = site.towPath;
    arrow(path[0], path[1], site.towTurn ? .95 : .39);
    arrow(path.at(-2), path.at(-1), site.towTurn ? .48 : .71);
  }
  // In Chase the green line rises above the blue dive and returns toward
  // the deck. Leave gaps between the lights so the pilot can aim through
  // them. Keep these last so the overhead rig can omit them in one count.
  const levelCount = count;
  for (const [j, [z, altitude, radius]] of (site.crest || []).entries()) {
    const start = count;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      m.makeRotationZ(a + Math.PI / 2).scale(size.set(radius * 0.52, 2.3, 2.3));
      m.setPosition(Math.cos(a) * radius, altitude + Math.sin(a) * radius, z);
      root.setMatrixAt(count, m);
      root.setColorAt(count++, color.setHex(CREST));
    }
    fences.push({ key: 'hoops', i: j, n: site.crest.length, start, end: count, tint: CREST });
  }
  root.count = count;
  root.instanceMatrix.needsUpdate = true;
  root.instanceColor.needsUpdate = true;
  root.computeBoundingSphere();
  root.rotation.y = -site.rot;
  return { levelCount, chaseCount: count, traps, mouths, fences, drums, guiding,
    base: root.instanceColor.array.slice(0, count*3), color, dir: 0 };
}

// The old light stays visible behind the pilot. The next one draws the
// eye, then the white exit takes on the colour of the finished line.
// Rewrite only the existing marks, never a trap, tool or search light.
function signalGates(batch, lights, signal) {
  const dir = signal?.dir || 0;
  const cargo = signal?.load;
  if (dir === lights.dir && (!dir || (signal.beams === lights.beams &&
      signal.hoops === lights.hoops && signal.turns === lights.turns &&
      cargo?.beams === lights.loadBeams && cargo?.hoops === lights.loadHoops &&
      cargo?.turns === lights.loadTurns))) return;
  lights.dir = dir;
  lights.loadBeams = cargo?.beams;
  lights.loadHoops = cargo?.hoops;
  lights.loadTurns = cargo?.turns;
  lights.beams = signal?.beams;
  lights.hoops = signal?.hoops;
  lights.turns = signal?.turns;
  const { color, base, mouths } = lights;
  let exit;
  for (const gate of lights.fences) {
    const pilot = signal?.[gate.key] || 0;
    const load = cargo?.[gate.key] ?? pilot;
    const rank = dir < 0 ? gate.n - gate.i : gate.i + 1;
    if (pilot === gate.n && load === gate.n) exit = gate.tint;
    // One half of the mark per body. Never tell a hauler the whole gate
    // is clear while the load is still rounding the turn.
    const middle = (gate.start + gate.end) / 2;
    for (let i = gate.start; i < gate.end; i++) {
      const n = i < middle ? pilot : load;
      color.fromArray(base, i*3);
      if (n >= rank) color.setHex(0x84ffde);
      else if ((n || (gate.lift && cargo)) && n + 1 === rank) color.multiplyScalar(1.7);
      batch.setColorAt(i, color);
    }
  }
  for (let side = 0; side < 2; side++) {
    const cleared = exit && side === Number(dir > 0);
    const ready = cargo && side === Number(dir < 0);
    color.setHex(cleared ? exit : ready ? 0x84ffde : LAMP);
    for (const i of mouths[side]) batch.setColorAt(i, color);
  }
  batch.instanceColor.needsUpdate = true;
}

function signalDrums(batch, lights, state) {
  const mask = state.story?.flags?.passage_phoebe_echo_drums | 0;
  for (const drum of lights.drums) {
    const rung = !!(drum.bit & mask);
    if (drum.rung === rung) continue;
    drum.rung = rung;
    for (let i = drum.start; i < drum.end; i++) {
      const color = rung ? lights.color.setHex(BRINE) : lights.color.fromArray(lights.base, i * 3);
      batch.setColorAt(i, color);
    }
    batch.instanceColor.needsUpdate = true;
  }
}

function signalCharge(batch, traps, state) {
  for (const marker of traps) {
    const spent = passageTrapSpent(state, marker.ready);
    if (marker.spent === spent) continue;
    marker.spent = spent;
    const color = new THREE.Color(spent ? DARK : marker.tint);
    for (let i = marker.start; i < marker.end; i++) batch.setColorAt(i, color);
    batch.instanceColor.needsUpdate = true;
  }
}

// Two opaque groups per wreck. Only live strips share the running lights.
// The lamp can rake across every other face, including the chipped ice.
// The exposed deck above it comes from the authored place kit.
const HOLD_PAINT = {
  vault_pallas_drift: [0x594330, 0xffb446],
  vault_io_reach: [0x567080, 0x84ffdf],
  vault_sker_haven: [0x4d365a, 0xe290ff],
  vault_orcus_shadow: [0x343556, 0xffdc88],
  vault_nereid_shoal: [0x30517c, 0x70deff],
  vault_eunomia_gulf: [0x693d41, 0xff8d71],
  vault_veil_nebula: [0x24666b, BRINE],
};

// Indirect light on the wall immediately behind a recessed strip. Sample
// by height so long panels don't interpolate the glow all the way to the
// ceiling. The second column faces the open keel, away from the rail.
function railBounce(strip) {
  const pixels = new Uint8Array(2 * 85 * 4);
  for (let y = 0; y <= 84; ++y) {
    const light = .68 / (1 + ((y - 73) / 3.8) ** 2);
    for (let face = 0; face < 2; ++face) {
      const i = (y * 2 + face) * 4, gain = face ? 0 : light;
      pixels[i] = 5 + 255 * strip.r * gain;
      pixels[i+1] = 8 + 255 * strip.g * gain;
      pixels[i+2] = 13 + 255 * strip.b * gain;
      pixels[i+3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, 2, 85);
  map.channel = 1;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function dressHold(plate) {
  // Use the same fittings as the working shipyard. A neutral multiplier
  // keeps the material lit if the optional detail sheet is unavailable.
  const neutral = new THREE.DataTexture(new Uint8Array([94,94,94,255]), 1, 1);
  neutral.needsUpdate = true;
  plate.map = plate.bumpMap = neutral;
  plate.bumpScale = .12;
  plate.color.setScalar(2.7);
  const owner = new AbortController();
  plate.addEventListener('dispose', () => {
    owner.abort();
    plate.map.dispose();
    plate.lightMap.dispose();
  });
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  loadOpaqueRaster(runtimeAssetUrl(FOUNDRY_NIGHT_STEEL_TEXTURE, import.meta.url), owner.signal).then(sheet => {
    if (owner.signal.aborted) { sheet.dispose(); return; }
    // The sheet acts as a relative wear and relief mask on the painted
    // metal. Keep its raw channel values for both samples.
    sheet.needsUpdate = true;
    plate.map = plate.bumpMap = sheet;
    neutral.dispose();
  }, () => {});
}

function mountHold(vault, root) {
  if (!vault) return null;
  const positions = [], colors = [], plates = [], filaments = [];
  const signs = [];
  const uv = [], railUv = [];
  const [paint, lamp] = HOLD_PAINT[vault.id];
  const steel = new THREE.Color(0x40516b), enamel = new THREE.Color(paint);
  const strip = new THREE.Color(lamp);
  const glint = steel.clone().lerp(strip, .35);
  for (const [order, bar] of vault.bars.entries()) {
    const [key, x, z, , yaw, low] = bar;
    if (low) continue;
    const { hx, hz, bottom } = vaultBulkhead(bar, modelTruthRow(PASSAGE_MODELS[key]));
    const c = Math.cos(yaw * DEG), s = Math.sin(yaw * DEG);
    const cold = key === 'ice';
    function vertex(u, y, v, tint, k) {
      positions.push(vault.offset + x + c * u - s * v, y, z + s * u + c * v);
      colors.push(tint.r * k, tint.g * k, tint.b * k);
      railUv.push(!cold && Math.abs(v) >= hz - .65 ? .25 : .75, (.5-y)/85);
    }
    function quad(a, b, d, e, tint, k0, k1 = k0) {
      const indices = tint === strip ? filaments : plates;
      const w = Math.hypot(b[0]-a[0], b[2]-a[2]), h = Math.abs(d[1]-b[1]);
      const tall = h > w;
      const island = cold || !h ? STEEL.rolled
        : h > 40 && w > 12 ? STEEL.shutter
        : Math.max(w,h) > 4 * Math.min(w,h) ? STEEL.flange
        : tall ? STEEL.column : STEEL.rail;
      const turn = tall && island !== STEEL.column;
      uv.push(...steelSheetUv(island, 0, 1), ...steelSheetUv(island, turn ? 0 : 1, turn ? 0 : 1),
        ...steelSheetUv(island, 1, 0));
      if (e) uv.push(...steelSheetUv(island, turn ? 1 : 0, turn ? 1 : 0));
      const i = positions.length / 3;
      vertex(...a, tint, k0);
      vertex(...b, tint, k0);
      vertex(...d, tint, k1);
      indices.push(i, i+1, i+2);
      if (!e) return;
      vertex(...e, tint, k1);
      indices.push(i, i+2, i+3);
    }
    // Chipped ice grows in wedges. Each ridge has a bright side and a
    // shaded side, and runs to a different point below the flight floor.
    function glacier(u, span, face) {
      const n = Math.ceil(span / 7);
      const w = 2*span / n;
      for (let k = 0; k < n; k++) {
        const a = -span + k*w, b = a+w;
        const t = ((order*19 + k*7) % 17) / 17;
        const cut = .3 + .45*t;
        const point = a + cut*w, end = -83 - t*16, ledge = -35 - t*27;
        const A = face(a,end,u-.9), B = face(b,end,u-.9);
        const C = face(b,ledge,u+.25), D = face(a,ledge,u+.25);
        const E = face(point,ledge-7,u+1.6), F = face(a,-9,u), G = face(b,-9,u);
        const H = face(b-cut*w,-9,u+1.2);
        quad(A,B,C,E,enamel,.16,.84);
        quad(A,E,D,null,glint,.1,.68);
        quad(D,E,H,F,glint,.55,1.1);
        quad(E,C,G,H,enamel,.24,.77);
        quad(face(point-.32,ledge-7,u+1.63),face(point+.32,ledge-7,u+1.63),
          face(b-cut*w,-11,u+1.29),null,strip,.54,.22);
      }
    }
    // Capped at the underside of the machinery. No extra obstacle or
    // luminous ribbon across the open keel of a blue span.
    quad([-hx,0,hz], [hx,0,hz], [hx,0,-hz], [-hx,0,-hz], steel, .34);
    for (const side of [-1, 1]) {
      const lip = side * hz;
      const end = side * hx;
      quad([end,bottom,lip], [end,bottom,-lip], [end,0,-lip], [end,0,lip], enamel, .16, .64);
      if (cold) {
        quad([-end,bottom,lip], [end,bottom,lip], [end,0,lip], [-end,0,lip], enamel, .09, .44);
        glacier(hz, hx, (l,y,d) => [l*side,y,d*side]);
        glacier(hx, hz, (l,y,d) => [d*side,y,-l*side]);
        continue;
      }
      // Recessed end caps help distinguish the end of a wall from an
      // open passage when the pilot approaches parallel to the room.
      const edge = end + side*.25;
      for (const y of [-67, -23]) {
        quad([edge,y,lip*.84], [edge,y,-lip*.84], [edge,y+4,-lip*.84], [edge,y+4,lip*.84], glint,.1,.67);
      }
      quad([edge,-56,lip*.22], [edge,-56,-lip*.22], [edge,-42,-lip*.22], [edge,-42,lip*.22], strip,.22,.67);
      // Keep the two faces wound outwards. Canted seams and narrow bevels
      // catch light when the pilot looks along the passage at a shallow angle.
      function panel(a, b, y0, y1, v0, v1, tint, lo, hi = lo, rake = 0) {
        quad([a*side,y0,v0*side], [b*side,y0,v0*side],
          [(b+rake)*side,y1,v1*side], [(a+rake)*side,y1,v1*side], tint, lo, hi);
      }
      const n = Math.max(1, Math.round(hx / 20));
      const pitch = 2 * hx / n;
      panel(-hx,hx,bottom,0,hz-.6,hz-.6,steel,.08,.28);
      for (let i = 0; i < n; i++) {
        const a = -hx + pitch*i, b = a + pitch;
        const odd = (i + order) % 2;
        panel(a+1,b-.8,-77,-10,hz-.2,hz-.2,odd ? enamel : steel,.62,.21);
        panel(a+2,b-2,-74,-64,hz,hz,steel,.12,.51);
        panel(a+1,a+3,-75,-10,hz+.3,hz+.3,steel,.35,.85);
        panel(a+3,a+3.55,-75,-10,hz+.3,hz-.2,glint,.28,.61);
        const lean = odd ? 1 : -1, base = odd ? a+4 : b-7;
        panel(base,base+3,-65,-18,hz+.2,hz+.2,steel,.33,.11,(pitch-11)*lean);
        panel(base,base+.72,-65,-18,hz+.3,hz+.3,glint,1.18,.49,(pitch-11)*lean);
        panel(a+1,b-1,-12,-8,hz,hz+1,enamel,.8,.36);
        panel(a+1,b-1,-78,-75,hz-.3,hz+.8,glint,.16,.88);
        panel(a+4,b-4,-74,-72,hz+.45,hz+.45,strip,.46,1.4);
        if (!odd) {
          const u = a + pitch*.34;
          panel(u-5,u+6,-58,-40,hz+.4,hz+.45,steel,.06,.28);
          if (vault.id === 'vault_io_reach') {
            // Two emergency circuits survive, one on each inner wall.
            // The rest of the crosses are dead glass in the pilot light.
            const live = ((key === 'gantry' && side === 1) || (order === 1 && side === -1))
              && i === 2 * Math.floor(n / 4) + order % 2;
            const face = live ? strip : enamel;
            const start = colors.length;
            panel(u-1,u+1,-55,-43,hz+.6,hz+.6,face,.57,.91);
            panel(u-4,u+4,-50,-48,hz+.7,hz+.7,face,.72);
            if (live) {
              const lateral = side * (hz + 7);
              const dx = x + c*u*side - s*lateral, dz = z + s*u*side + c*lateral;
              signs.push({ start, base: colors.slice(start), gain: -1, source: null,
                x: vault.center[0] + vault.cos*dx - vault.sin*dz,
                z: vault.center[1] + vault.sin*dx + vault.cos*dz });
            }
          } else {
            for (let k = 0; k < 3; k++) {
              const h = -55 + k*4;
              panel(u-3,u+4,h,h+1.3,hz+.75,hz+.5,k === 2 ? glint : enamel,.28,1.21);
            }
          }
        } else if (vault.id === 'vault_pallas_drift' || vault.id === 'vault_eunomia_gulf') {
          for (let k = 0; k < 3; k++) {
            const u = a+5+k*4;
            panel(u,u+2,-30,-20,hz+.35,hz+.35,strip,.26,.56,4);
          }
        } else if (key === 'panel' || key === 'gantry') {
          panel(a+6,a+11,-32,-18,hz+.6,hz+.6,enamel,.25,1.2);
          panel(a+12,a+13,-32,-18,hz+.6,hz+.6,glint,.44,.72);
        }
      }
      panel(-hx,hx,-6,-1,hz+.1,hz-.5,steel,.6,.17);
      if (side === -1 && vault.vents?.[1].index === order) {
        // A backlit depth gauge on the face of the stranded bow. Its two
        // chevrons sit above the approaching hull even at maximum depth.
        const u = x;
        panel(u-29,u+29,-70,-7,hz+1,hz+1,steel,.12,.18);
        for (const d of [-1,1]) {
          for (let k = 0; k < 8; k++) {
            const v = u + 26*d, h = -66 + k*8;
            panel(v-1,v+1,h,h+5,hz+1.1,hz+1.1,strip,.28+.1*k);
          }
          for (const h of [-58, -36]) {
            const v = u + d*15;
            panel(v-4,v+4,h,h+18,hz+1.2,hz+1.2,strip,.63,1.7,-d*15);
          }
        }
      }
      for (const d of [-1,1]) {
        const u = d*(hx - 4);
        panel(u-1,u+1,-56,-42,hz+.9,hz+.9,strip,.6,1.8);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(plates.concat(filaments));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(railUv, 2));
  geometry.addGroup(0, plates.length, 0);
  geometry.addGroup(plates.length, filaments.length, 1);
  // Each quad owns its vertices. Keep the hard break at a turned flange.
  geometry.computeVertexNormals();
  const plate = stampSharedMaterialRole(standardMaterial(0xffffff, .54, .32, {
    vertexColors: true, lightMap: railBounce(strip),
  }),
    SHARED_MATERIAL_ROLE.STATION);
  dressHold(plate);
  const hold = new THREE.Mesh(geometry, [plate, root.material]);
  hold.userData.signs = signs;
  // The near bulkhead must also cut the projector on the next wall.
  // LOW bars have no lower faces, so the open keel remains a light path.
  hold.castShadow = hold.receiveShadow = true;
  hold.name = 'Wreck lower decks';
  hold.raycast = () => {};
  root.add(hold);
  return hold;
}

// A long loss of power crosses the ward. Both the sign and the light
// on a passing hull follow the same ballast. The exit rails never dim.
function lightWard(hold, state, registry, sector, origin) {
  const signs = hold.userData.signs;
  if (!signs.length) return;
  const steady = state.settings?.accessibility?.flashReduce || state.settings?.video?.flashReduce
    || state.settings?.video?.motionReduce;
  const now = worldNowFor(state);
  const color = hold.geometry.attributes.color;
  for (let i = 0; i < signs.length; ++i) {
    const sign = signs[i];
    const t = (now + i * 2.6) % 13;
    const drop = THREE.MathUtils.smoothstep(t, 4, 4.65) * (1 - THREE.MathUtils.smoothstep(t, 6, 8.4));
    const gain = steady ? .74 : 1 - .95 * drop;
    if (Math.abs(sign.gain - gain) > .003) {
      sign.gain = gain;
      for (let j = 0; j < sign.base.length; ++j) color.array[sign.start + j] = sign.base[j] * gain;
      // The mesh may be culled for minutes. Three consumes ranges only
      // on upload, so keep at most one outstanding span per cross.
      let pending = false;
      for (const range of color.updateRanges) if (range.start === sign.start) pending = true;
      if (!pending) color.addUpdateRange(sign.start, sign.base.length);
      color.needsUpdate = true;
    }
    if (registry && !sign.source?.registered) {
      sign.source = registry.register('ward:' + hold.uuid + ':' + i, {
        type: 'point', color: HOLD_PAINT.vault_io_reach[1], intensity: 760, range: 55, priority: 1,
      });
    }
    if (sign.source) {
      sign.source.position.set(sector.x + sign.x - origin.x, -49, sector.z + sign.z - origin.z);
      sign.source.power = sign.gain;
      sign.source.enabled = true;
    }
  }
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

// Two interlocking jaws hold a fuel cartridge inside the spar. Build one
// half, including the wear strips, bolt heads and keeper, then mirror it.
// The face sits on the surveyed lower surface. As children of the real
// crane, both halves participate in the ordinary pointer's depth test.
function makeLiftClamp(arm, site, spent, row) {
  const pieces = [], paint = new THREE.Color();
  function add(g, tint, x, y, z) {
    const colors = new Float32Array(3 * g.attributes.position.count);
    paint.setHex(tint);
    for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(g.translate(x, y, z));
  }
  const { latchHalfWidth:w, latchHalfDepth:d } = site.freightLift;
  const y = -row.data.passageKeel;
  add(new THREE.BoxGeometry(w - .4, 12, d * 2 - 2), 0x29384a, w / 2, 6.5, 0);
  add(new THREE.BoxGeometry(w - 1, 1, d * 2 - 6), 0xda5818, w / 2, .25, 0);
  add(new THREE.CylinderGeometry(3, 3, d * 2 - 3, 12).rotateX(Math.PI / 2), 0xffb12f, 4, 2.5, 0);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(w + 2, 4, 2.5), 0x8194a3, w / 2 + 1, 1.6, side * (d - 1.5));
    add(new THREE.CylinderGeometry(1.3, 1.3, 1.1, 6), 0xd7e7ee, w - 2, -.35, side * 7);
    add(new THREE.BoxGeometry(9, .6, 2.6).rotateY(-side * .78), 0xffe396, 10, -.5, side * 3);
  }
  const geometry = mergeCompatibleGeometries(pieces);
  for (const g of pieces) g.dispose();
  const material = stampSharedMaterialRole(standardMaterial(0xffffff, .42, .38, { vertexColors: true }),
    SHARED_MATERIAL_ROLE.STATION);
  const jaws = [-1, 1].map(sign => {
    const jaw = new THREE.Mesh(geometry, material);
    jaw.name = 'Freight Lift fuel latch';
    jaw.rotation.y = sign < 0 ? Math.PI : 0;
    jaw.position.set(spent ? sign * 11 : 0, y, 0);
    jaw.receiveShadow = true;
    jaw.matrixAutoUpdate = false;
    jaw.updateMatrix();
    arm.add(jaw);
    return jaw;
  });
  return { arm, id:row.id, jaws, material, geometry, y, spent, start:-Infinity };
}

// The amber enamel returns the pilot's actual cone. A lamp on deck cannot
// shine through the steel. Neither the light nor the camera gates a hit.
function lightClamp(clamp, lamp, x, z) {
  let gain = 0;
  if (lamp?.intensity > 0 && !clamp.spent && lamp.position.y < clamp.y) {
    const from = lamp.position, to = lamp.target.position;
    const dx = x - from.x, dy = clamp.y - from.y, dz = z - from.z;
    const d = Math.hypot(dx, dy, dz), far = lamp.distance || LOOK_HEADLIGHT.range;
    const fx = to.x - from.x, fy = to.y - from.y, fz = to.z - from.z;
    const dot = (dx * fx + dy * fy + dz * fz) / (d * Math.hypot(fx, fy, fz) || 1);
    gain = THREE.MathUtils.smoothstep(dot, Math.cos(lamp.angle), Math.cos(lamp.angle * (1 - lamp.penumbra)))
      * (1 - THREE.MathUtils.smoothstep(d, far * .35, far)) * Math.min(1, lamp.intensity / LOOK_HEADLIGHT.intensity);
  }
  clamp.material.color.setScalar(clamp.spent ? .18 : .62 + 2.4 * gain);
  clamp.material.emissive.setRGB(.46 * gain, .11 * gain, .008 * gain);
}

export function createPassageView(scene, state, renderer) {
  const origin = {};
  let root, current, echo, hull, lights, hold, clamp;
  // Ward Nine's cold stores and the enclosed Orrery lose the broad sky
  // below deck. Keep the light through the entrance and the local lamps.
  // The ice channels, open quarry and freight route stay in daylight.
  const shadeAt = new THREE.Vector3();
  let shade;
  function releaseShade() {
    shade?.release();
    shade = null;
  }
  function seatShade(site, sector) {
    const vault = VAULT_BY_SECTOR[site.sectorId];
    if (vault?.id !== 'vault_io_reach' && vault?.id !== 'vault_orcus_shadow') return;
    const x = sector.x + vault.center[0] - origin.x;
    const z = sector.z + vault.center[1] - origin.z;
    if (shade && shadeAt.x === x && shadeAt.z === z) return;
    shade ??= claimShadeRegion({
      id: 'hold-' + root.uuid, halfExtents: { x: 217, y: 59, z: 217 },
      feather: 38, broadFloor: vault.id === 'vault_io_reach' ? .21 : .13, facetContrast: 0,
    });
    shade.update(shadeAt.set(x, -61, z));
  }
  function releaseClamp() {
    if (!clamp) return;
    for (const jaw of clamp.jaws) jaw.removeFromParent();
    clamp.geometry.dispose();
    clamp.material.dispose();
    clamp = null;
  }
  function seatClamp(site) {
    // Local flight keeps dressing in its own table. On the worker lane the
    // page has a presentation entity for each mounted row instead.
    const refs = state.world.activeSector?.dressing;
    const id = clamp && clamp.refs === refs ? clamp.id : refs?.find(d => d.passageId === site.id)?.id;
    const arm = renderer._meshes?.get(id);
    if (!arm?.parent) return releaseClamp();
    const row = state.world.dressing?.byId?.get(id) ?? state.entities.get(id);
    if (row?.data?.passageId !== site.id || !row.data.passageKeel || row.alive === false) return releaseClamp();
    if (arm !== clamp?.arm || clamp.id !== id || clamp.jaws[0].parent !== arm) releaseClamp();
    const spent = !!state.story?.flags?.[site.freightLift.released];
    clamp ??= makeLiftClamp(arm, site, spent, row);
    clamp.refs = refs;
    const now = worldNowFor(state);
    if (spent !== clamp.spent) {
      clamp.spent = spent;
      clamp.start = now;
    }
    const t = THREE.MathUtils.smoothstep(now - clamp.start, 0, .26);
    const slide = spent ? 11 * t : 0;
    if (clamp.jaws[1].position.x !== slide) {
      clamp.jaws[0].position.x = -slide;
      clamp.jaws[1].position.x = slide;
      for (const jaw of clamp.jaws) refreshStaticTransform(jaw);
    }
    lightClamp(clamp, state.render?.nocturne?.playerHeadlight, root.position.x, root.position.z);
  }
  function releaseHold() {
    releaseShade();
    if (!hold) return;
    for (const sign of hold.userData.signs) {
      if (sign.source?.registered) renderer?._nocturne?.registry?.unregister(sign.source.id);
    }
    hold.removeFromParent();
    hold.geometry.dispose();
    hold.material[0].dispose();
    hold = null;
  }
  function hidePassage() {
    if (root) root.visible = false;
    if (hold) for (const sign of hold.userData.signs) if (sign.source) sign.source.enabled = false;
    releaseShade();
    releaseClamp();
  }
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
        hidePassage();
        return;
      }
      const sector = sectorGlobalOrigin(site.sectorId);
      const x = sector.x + site.center[0], z = sector.z + site.center[1];
      if (nearestSquare(site, pilot.pos.x - x, pilot.pos.z - z) > 1050 ** 2
          || isRacingCorridorSession(state) || activeAuthoredRace(state)) {
        hidePassage();
        return;
      }
      const guiding = guidingFreight(state, site, pilot.pos.x - x, pilot.pos.z - z);
      if (site !== current) {
        if (!root) {
          root = new THREE.InstancedMesh(navigationLamp(),
            new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true }), 128);
          root.name = 'Passage running lights';
          root.raycast = () => {};
          scene.add(root);
        }
        releaseHold();
        releaseClamp();
        hold = mountHold(VAULT_BY_SECTOR[site.sectorId], root);
        current = site;
        lights = null;
      }
      if (lights?.guiding !== guiding) lights = mountLights(root, site, guiding);
      readFrameOrigin(state, origin);
      root.position.set(x - origin.x, 0, z - origin.z);
      seatShade(site, sector);
      if (hold) lightWard(hold, state, renderer?._nocturne?.registry, sector, origin);
      if (site.freightLift && renderer) seatClamp(site);
      const chase = (site.crest || pilot.pos.y < -19) && resolveSteeringView(state) === 'racing';
      root.count = chase ? lights.chaseCount : lights.levelCount;
      const signal = state.passageLampView;
      if (signal || lights.dir) signalGates(root, lights, signal?.id === site.id ? signal : null);
      if (lights.drums.length) signalDrums(root, lights, state);
      if (lights.traps.length) signalCharge(root, lights.traps, state);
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
      releaseHold();
      releaseClamp();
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
