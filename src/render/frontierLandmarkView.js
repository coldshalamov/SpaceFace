// Frontier machinery shares one close-range light kit.
// The shapes take their positions and cues from the simulation rules.
import * as THREE from 'three';
import { holdfastCatchSpeed, holdfastClampSpot } from '../characters/holdfastRules.js';
import { shepherd12Bearing, shepherd12Cast, shepherd12Shelter, shepherd12Shy } from '../characters/shepherd12Rules.js';
import { HOLDFAST } from '../data/holdfast.js';
import { SHEPHERD12 as tide } from '../data/shepherd12.js';
import { KEPLER_DECK as deck, keplerDeckPresent, keplerWireAt, keplerWireZ } from '../data/keplerDeck.js';
import { TALLYHO as rail } from '../data/tallyho.js';
import { TRITON_WAKE as wake, wakeSlope, wakeWidth, wakeZ } from '../data/tritonWake.js';
import { activeRaceMission } from '../systems/racingSteer.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { readFrameOrigin } from './frameCoordinates.js';

const ICE = 0x79faff, BLUE = 0x3592d4, TEAL = 0x277fa0, GOLD = 0xffb142;
const JADE = 0x66ffac, STEEL = 0x446279, DARK = 0x1d354d, WHITE = 0xfffef1;
const EDGE = 0x8799ac, LAMP = 0xffd49a;
const RAD = Math.PI / 2;
const CAPACITY = 400;

// Extrude a chamfered strip. A narrow bevel catches the worklight, the
// underside stays blue. Bake that relief once for every lamp and spar.
function casting() {
  const outline = [[-.39,-.5],[.39,-.5],[.5,-.19],[.5,.19],[.39,.5],[-.39,.5],[-.5,.19],[-.5,-.19]];
  const vertices = [], shades = [], indices = [];
  const point = (i, y, scale, light) => {
    const [x, z] = outline[i % 8];
    vertices.push(x * scale, y, z * scale);
    shades.push(light * .91, light, light * 1.06);
  };
  for (let i = 0; i < 8; i++) {
    const n = vertices.length / 3, l = .66 + .29 * Math.cos(i * Math.PI / 4);
    for (const k of [i, i + 1]) {
      point(k, -.5, 1, l * .28);
      point(k, .22, 1, l);
      point(k, .5, .82, l * 1.65);
    }
    indices.push(n,n+1,n+4, n,n+4,n+3, n+1,n+2,n+5, n+1,n+5,n+4);
  }
  for (const top of [false, true]) {
    const n = vertices.length / 3;
    for (let i = 0; i < 8; ++i) point(i, top ? .5 : -.5, top ? .82 : 1, top ? 1.09 - i * .018 : .48);
    for (let i = 1; i < 7; ++i) {
      if (top) indices.push(n, n + i + 1, n + i);
      else indices.push(n, n + i, n + i + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setIndex(indices);
  return geometry;
}

function makeLights(scene, site) {
  const mesh = new THREE.InstancedMesh(casting(), new THREE.MeshBasicMaterial({
    vertexColors: true, toneMapped: false,
  }), CAPACITY);
  mesh.name = site === HOLDFAST ? 'AN-1 · four ice jaws' : site === tide ? 'The Tide · three shelters'
    : site === rail ? 'CN-2 · the Pitborn rail'
    : site === deck ? 'Void-Reach · recovery strip' : 'Triton · the inner curl';
  mesh.frustumCulled = false; // Dynamic bounds. Proximity checked before mounting.
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.raycast = () => {};
  const pose = new THREE.Matrix4(), bank = new THREE.Matrix4(), scale = new THREE.Vector3();
  const anchor = site.post || site.start || site.flockCenter, ink = new THREE.Color();
  function box(color, x, y, z, w, h, d, yaw = 0, roll = 0) {
    if (mesh.count >= CAPACITY) return;
    pose.makeRotationY(-yaw);
    if (roll) pose.multiply(bank.makeRotationZ(roll));
    pose.scale(scale.set(w, h, d)).setPosition(x - anchor.x, y, z - anchor.z);
    mesh.setMatrixAt(mesh.count, pose);
    mesh.setColorAt(mesh.count++, ink.setHex(color));
  }
  scene.add(mesh);
  return { mesh, box, anchor, site, origin: {}, next: -1, loads: [], occupied: [] };
}

export function disposeFrontierLandmark(renderer) {
  const mesh = renderer._frontierLandmark?.mesh, lamp = renderer._frontierLandmark?.lamp;
  if (!mesh) return;
  if (lamp?.registered) renderer._nocturne?.registry?.unregister(lamp.id);
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
  renderer._frontierLandmark = null;
}

function iceBeacon(box, e, anchored) {
  const { x, z } = e.pos;
  const fragment = e.data.holdfastFragment;
  if (fragment && e.data.trialConsumed) return;
  const light = fragment ? GOLD : anchored ? JADE : ICE;
  const y = (e.pos.y || 0);
  // Offset crystal facets and the lifting collar, all bound to live ice.
  for (let i = -1; i <= 1; ++i) {
    const side = i * 4;
    const h = i === 0 ? 21 : i < 0 ? 11 : 15;
    box(i ? TEAL : BLUE, x + side, y + 3, z - side, 5, h, 6, .8, -i * .28);
    box(light, x + side * 1.28, y + 3 + h / 2, z - side * .7, 3.5, 2, 3, .8, -i * .28);
    box(ICE, x + side - 1.8, y + 3, z - side - 2, .74, h - 1, .74, .8, -i * .28);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * RAD + .8, r = fragment ? 16 : 13;
    box(light, x + r * Math.cos(a), y + 1, z + r * Math.sin(a), 10, 2, 2, a + RAD);
  }
}

function jaws(view, state, p) {
  const { box, occupied } = view;
  occupied.length = 0;
  const pilotLine = state.player?.tether;
  const seats = state.world.activeSector?.holdfastSeats;
  let ice;
  for (const id of view.loads) {
    const e = state.entities.get(id);
    if (!e?.alive || !(e.data?.holdfastSpire || e.data?.holdfastFragment)) continue;
    if (e.data.holdfastFragment && state.story?.flags?.[HOLDFAST.paidFlag] && !state.story.flags[HOLDFAST.waitingFlag]) continue;
    const seat = seats ? seats.findIndex(row => row && row[0] === id && row[1] === (e.occupantGeneration ?? null))
      : e.data.holdfastAnchored ? e.data.holdfastClamp : -1;
    if (seat >= 0) occupied[seat] = true;
    else if (pilotLine?.active && pilotLine.targetId === id) ice = e;
    iceBeacon(box, e, seat >= 0);
  }
  const robot = state.entities.get(view.robot);
  if (!robot?.alive || !robot.data?.holdfast) return;
  const loaded = (state.story?.flags?.[HOLDFAST.crackFlag] || 0) / HOLDFAST.crackMax;
  // The socket lights project down the lip as you dive. No abrupt
  // switch when the ship crosses the upper edge of the bank.
  const y = -5 + Math.max(-69, Math.min(0, (p.pos.y || 0) * 1.12));
  const r = HOLDFAST.seatRadius;
  for (let i = 0; i < HOLDFAST.clampCount; ++i) {
    const pad = holdfastClampSpot(i, robot.pos), { x, z } = pad;
    const ready = !occupied[i] && ice && holdfastCatchSpeed(ice, pad, false) != null;
    const color = occupied[i] ? JADE : ready ? WHITE : GOLD;
    // Four jogged stages of the crack. Red travels out from the robot as
    // the strain rises. Leave a clear survey line across each socket.
    for (let k = 1; k <= 5; ++k) {
      const full = loaded >= (5 * (i + 1) - k + 1) / 20;
      box(full ? 0xff5c36 : STEEL, x + 43 + k * 9, y, z + (k % 2 ? 3 : -1), 10, .9, 1.75, k % 2 ? .4 : -.4);
    }
    for (let k = 0; k < 16; ++k) {
      const a = k * Math.PI / 8, c = Math.cos(a), s = Math.sin(a);
      const dx = x + r * c, dz = z + r * s;
      box(color, dx, y, dz, k % 2 ? 8 : 15, .7, ready ? 2.5 : 1.15, a + RAD);
      if (k % 4 !== 0) continue;
      box(DARK, dx + 6 * c, y - 2, dz + 6 * s, 22, 4.3, 11, a + RAD);
      box(STEEL, dx + 5 * c, y + .9, dz + 5 * s, 14, 3, 7, a + RAD);
      box(EDGE, dx + 4 * c, y + 2, dz + 4 * s, 9, 2.8, 5, a + RAD);
      box(color, dx + 2 * c, y + 3.7, dz + 2 * s, 7, .7, 1.6, a + RAD);
      for (const dir of [-1, 1]) {
        const fx = dx + 3 * c - s * dir * 8, fz = dz + 3 * s + c * dir * 8;
        box(EDGE, fx, y + .8, fz, 10, 2.6, 3.8, a);
        box(color, fx - c * 3, y + 2.2, fz - s * 3, 3, .7, 2.4, a);
      }
      if (occupied[i]) box(JADE, x + c * 31, y, z + s * 31, 15, 2, 3, a);
    }
    // The ice trails the camera in Chase. Its release cue repeats down
    // both lips of the jaw, where a low pilot can still see it.
    for (const sign of [-1, 1]) {
      for (let k = 1; k <= 4; ++k) {
        const z1 = z + sign * (60 + k * 24);
        for (const side of [-1, 1]) {
          box(ready ? WHITE : occupied[i] ? TEAL : (k === 4 ? GOLD : EDGE),
            x + side * 34, y, z1, ready ? 16 : 8, ready ? 2 : .8, ready ? 3 : 1.25, side * sign * .65);
        }
      }
    }
  }
}

// Each piece of the ring wears a survey tag, a lamp on a short post. Between them hangs what the
// tide has ground off, so the eye goes from one piece to the next and all the way round.
function tideRing({ box, anchor }) {
  const step = 2 * Math.PI / tide.ringPlaces, r = tide.ringRadius;
  // Lean the mast out from the wreck to carry the lens over the lane.
  // The long side of the hood follows the ring. A dark heel remains
  // visible beneath the lens even when seen from straight above.
  for (let i = 1; i < tide.ringPlaces; ++i) {
    const a = tide.ringStart + i * step, c = Math.cos(a), s = Math.sin(a);
    const x = anchor.x + (r - 9) * c, z = anchor.z + (r - 9) * s;
    box(DARK, x + c*4, 1.7, z + s*4, 8.9, 2.3, 2.7, a, -.24);
    box(STEEL, x + c, 5.9, z + s, 1.55, 7.9, 1.9, a, .25);
    box(DARK, x, 9.35, z, 3, 1.6, 5.25, a);
    box(EDGE, x + c*.83, 10.15, z + s*.83, 1.14, 1.32, 4.2, a);
    box(LAMP, x - c*.43, 10.52, z - s*.43, 1.39, 1.47, 2.84, a);
    // A single torn link occupies each gap except the entrance. The
    // posts and links together use the old ring's 58 instance slots.
    if (i < tide.ringPlaces - 2) {
      const b = a + step*.49, d = r + ((i*5)%7-3)*1.3;
      box(i%3 ? STEEL : EDGE, anchor.x+d*Math.cos(b), (i%4-2)*1.6, anchor.z+d*Math.sin(b),
        3.7+i%3, .8, 1.23, b+RAD+.2*(i%3-1), i%2 ? .35 : -.21);
    }
  }
}

/** The gate in the middle lights the inner side of every piece. */
function tideLamp(renderer, view) {
  const registry = renderer._nocturne?.registry;
  if (!registry) return;
  if (!view.lamp?.registered) view.lamp = registry.register('tide:' + view.mesh.uuid, {
    type: 'point', color: LAMP, intensity: 5200, range: 125, priority: 1,
  });
  if (!view.lamp) return;
  view.lamp.position.set(view.mesh.position.x, 24, view.mesh.position.z);
  view.lamp.enabled = view.mesh.visible;
}

function shepherd(view, state, p) {
  const { box, anchor } = view;
  // The fixed ring is first in the buffer and local to the anchor.
  // Only the shelter bearing, loads and approach change between frames.
  if (view.ringCount) view.mesh.count = view.ringCount;
  else {
    tideRing(view);
    view.ringCount = view.mesh.count;
  }
  const drone = state.entities.get(view.robot);
  if (!drone?.alive || !drone.data?.shepherd12) return;
  const bearing = shepherd12Bearing(drone.pos), r = tide.flockRadius;
  // Silver water between indigo strips. The same friction line reads
  // across the upper glass and just under the lowest dive.
  for (let i = 0; i < 84; ++i) {
    const a = i * Math.PI / 42;
    const lit = shepherd12Shelter(a, bearing);
    const x = anchor.x + r * Math.cos(a), z = anchor.z + r * Math.sin(a);
    box(lit ? WHITE : 0x9182ff, x, -5, z, lit ? 31 : 19, 1, lit ? 3.4 : 1.55, a + RAD);
    box(lit ? WHITE : 0x7569cf, x, -71, z, lit ? 29 : 13, 2, 2.2, a + RAD);
  }
  for (let arm = 0; arm < tide.shelterCount; ++arm) {
    const heading = bearing + arm * 2 * Math.PI / tide.shelterCount;
    for (const side of [-1, 1]) {
      const a = heading + side * tide.shelterHalfAngle, c = Math.cos(a), s = Math.sin(a);
      const x = anchor.x + r * c, z = anchor.z + r * s;
      box(DARK, x, -32, z, 6, 82, 8, a, .17);
      box(ICE, x + c * 3, -32, z + s * 3, 1.8, 80, 4, a, .17);
      for (let i = 0; i < 3; ++i) {
        const d = i * 6 - 6, y = -32 - i * 30 + 30;
        box(EDGE, x + d * c, y, z + d * s, 13, 4, 11, a);
        box(WHITE, x + d * c + s * 9 * side, y, z + d * s - c * 9 * side, 5, 2, 10, a);
      }
    }
  }
  const line = state.player?.tether;
  const waiting = state.story?.flags?.[tide.waitingFlag];
  let held, heldLight, nearest, range = Infinity;
  for (const id of view.loads) {
    const e = state.entities.get(id);
    if (!e?.alive || !(e.data?.shepherdFlock || (waiting && e.data?.shepherdFragment))) continue;
    const piece = e.data.shepherdFragment, shy = shepherd12Shy(e);
    const selected = line?.active && line.targetId === id;
    const lit = selected && shepherd12Cast(e, drone);
    const color = piece ? GOLD : lit ? WHITE : shy ? 0xff8129 : JADE;
    const { x, z } = e.pos, y = e.pos.y || 0;
    const a = shepherd12Bearing(e.pos), c = Math.cos(a), s = Math.sin(a);
    box(STEEL, x, y, z, 8, 6, 20, a);
    box(color, x, y + 3, z, 4, 2, 18, a);
    for (const side of [-1, 1]) {
      box(color, x + side * s * 11, y + 2, z - side * c * 11, 14, 4, 3, a, side * .12);
      if (shy || piece) box(color, x - c * 17 + side * s * 4, y, z - s * 17 - side * c * 4,
        12, 1.4, 3, a - side * .75);
    }
    if (selected) { held = e; heldLight = color; }
    if (!(waiting ? piece : shy)) continue;
    const d = Math.hypot(x - p.pos.x, z - p.pos.z);
    if (d < range) { nearest = e; range = d; }
  }
  // A local bearing to the next stray. When towing, lay the same cue
  // ahead of the nose so a pilot can time a cast with the load behind.
  if (held?.data.shepherdFragment || (line?.active && !held)) return;
  const target = held ? anchor : nearest?.pos;
  if (!target || (!held && range < 70)) return;
  const reach = Math.hypot(target.x - p.pos.x, target.z - p.pos.z);
  const a = Math.atan2(target.z - p.pos.z, target.x - p.pos.x);
  const c = Math.cos(a), s = Math.sin(a), y = (p.pos.y || 0) - 6;
  // Three marker floats on the line. They hang at fixed distances from the stray, not from the nose,
  // so a pilot flies past them one after the other. Dark steel vanes with a thin lamp let in on top.
  const first = 43 + ((reach - 43) % 21 + 21) % 21;
  // A short keel joins the two swept fins. The inner strip is the
  // signal. Keep it level with the old guidance plane at every depth.
  const vane = (color, d, side, spread, dy, w, h, t) =>
    box(color, p.pos.x + c*d - s*side*spread, y+dy,
      p.pos.z + s*d + c*side*spread, w, h, t, a-side*.69);
  const limit = Math.min(first + 63, reach - 14);
  for (let d = first; d < limit; d += 21) {
    box(0x304963, p.pos.x + c*(d+5.6), y-2.15, p.pos.z + s*(d+5.6), 8.7, 2.3, 3.05, a);
    for (const side of [-1, 1]) {
      vane(DARK, d, side, 5.4, -2.08, 15.7, 2.58, 4.15);
      vane(0x355069, d+.36, side, 5.1, -.8, 12.04, 1.32, 2.57);
    }
  }
  for (let d = first; d < limit; d += 21) for (const side of [-1, 1]) {
    vane(heldLight || (waiting ? GOLD : 0xff8129), d+.64, side, 4.88, 0, 7.5, .8, .9);
  }
}

function wave(view, state, now, reduced) {
  const { box } = view;
  // Keep the intake in the tight overhead crop, even when both outer
  // spars fall outside it. The double white arrows mark the tow pocket.
  for (let i = 1; i < 7; ++i) {
    const x = wake.start.x - 33 * i;
    for (const s of [-1, 1]) {
      box(i === 3 ? WHITE : TEAL, x, -4, wake.start.z + s * 24, 12, 1.2, 2, -s * .6);
      if (i === 3) box(ICE, x - 6, -4, wake.start.z + s * 24, 10, 1, 1, -s * .6);
    }
  }
  // Broken, travelling wavelets on the two faces of the water. The
  // stationary ribs stay readable with motion or flash reduction.
  const flow = reduced ? 0 : (now * 1.6) % 1;
  for (let i = 0; i < 28; ++i) {
    const x = wake.start.x + (i + flow) * wake.length / 28;
    const z = wakeZ(x), a = Math.atan(wakeSlope(x));
    const out = x > wake.start.x + wake.cut;
    for (const s of [-1, 1]) {
      const side = s * (i % 2 ? 38 : 45);
      box(out ? GOLD : (i % 3 ? TEAL : ICE), x, -7, z + side, 22, .9, 1.7, a - s * .34);
      box(out ? GOLD : BLUE, x, -72, z + side, 13, 1.5, 2, a - s * .5);
      if (i % 2) {
        const rim = s * wakeWidth(x) * .88;
        box(out ? GOLD : ICE, x, -27, z + rim, 50, .75, .98, a);
        box(out ? GOLD : 0x9881ff, x, -60, z + rim, 57, 1.25, 1.1, a);
      }
    }
  }
  for (const gate of [0, 270, 560, wake.cut, wake.length]) {
    const x = wake.start.x + gate;
    const z = wakeZ(x), a = Math.atan(wakeSlope(x));
    const color = gate >= wake.cut ? GOLD : gate === 0 ? WHITE : ICE;
    for (const side of [-1, 1]) {
      const z1 = z + side * wakeWidth(x);
      box(DARK, x, -31, z1, 6, 79, 6, a, -.2);
      box(EDGE, x + 3, -31, z1, 1.6, 78, 2, a, -.2);
      box(color, x - 2.9, -31, z1, 1.2, 78, 2, a, -.2);
      for (let k = 0; k < 4; ++k) {
        const x1 = x - 7 + k * 4.6, y = -65 + k * 23;
        box(STEEL, x1, y, z1, 12, 6, 9, a);
        box(color, x1 - 1, y, z1 - side * 6, 3, 1.75, 9, a);
      }
      box(color, x + 9, 8, z1 - side * 15, 22, 1.5, 2, a - side * .6);
      box(color, x - 8, -70, z1 - side * 15, 22, 1.5, 2, a - side * .6);
      if (gate >= wake.cut) {
        for (let i = 1; i <= 9; ++i) {
          const edge = z + side * (wakeWidth(x) - 16 * i);
          box(GOLD, x, -5, edge, 2.2, 1.25, 8, a);
          box(GOLD, x, -72, edge, 2.2, 1.25, 8, a);
        }
      }
    }
  }
  const e = state.entities.get(view.foil);
  if (!e?.alive || !e.data?.tritonFoil) return;
  const { x, z } = e.pos;
  const yaw = Math.atan2(e.vel.z, e.vel.x || 1), c = Math.cos(yaw), s = Math.sin(yaw);
  for (const dir of [-1, 1]) {
    const dx = x - c * 5 - s * dir * 16, dz = z - s * 5 + c * dir * 16;
    box(TEAL, dx, 1, dz, 23, 3, 7, yaw + dir * 2);
    box(WHITE, dx, 3, dz, 23, 1.4, 1.5, yaw + dir * 2);
    box(EDGE, dx - c * 2, 1, dz - s * 2, 18, 3.4, 2, yaw + dir * 2);
  }
}

// The lamps are projections of the winch mouths, not collision hulls.
// Their spill on the low shelf stays beneath the pilot through a dive.
function recoveryStrip(view, state, p, t, reduce) {
  const { box } = view;
  const y = Math.min(0, p.pos.y || 0) - 5;
  const phase = reduce ? 0 : (t * 4) % 6;
  const near = keplerWireAt(p.pos.x - deck.start.x, p.pos.z - deck.start.z, t);
  const bag = state.world.activeSector, latch = bag.keplerWire;
  const line = latch && latch.id === p.id && latch.generation === (p.occupantGeneration ?? null) ? latch : null;
  const flying = line?.phase === 'launch', launch = flying || line?.phase === 'ready';
  const deep = (p.pos.y || 0) < deck.low;
  for (let i = 0; i < deck.wires.length; i++) {
    const x = deck.start.x + deck.wires[i], z = deck.start.z + keplerWireZ(i, t);
    const held = !flying && line?.index === i;
    const ink = held ? JADE : near === i && !line ? WHITE : GOLD;
    for (let side = -1; side <= 1; side += 2) {
      const lip = z + side * deck.halfWidth;
      // Split the cable at the real contact point to show the payout.
      const dx = held ? p.pos.x - x : 0, dz = held ? p.pos.z - lip : z - lip;
      box(ink, x + dx / 2, y, lip + dz / 2, Math.hypot(dx, dz), .88, held ? 2.3 : 1.25, Math.atan2(dz, dx));
      box(ink, x, y + 1, lip, 8, 4, 3);
      box(EDGE, x, y - .4, lip + side * 4, 13, 2.7, 5);
      box(STEEL, x, y + .5, lip + side * 8, 18, 5.2, 4);
      for (let j = -1; j <= 1; j += 2) {
        box(ink, x + j * 6, y + 3.4, lip + side * 8, 3, 1.5, 5);
        // A bracket at either edge shows the window in which X bites.
        box(ink, x + j * (deck.reach - 6), y, lip, 12, 1.6, 2);
        box(ink, x + j * deck.reach, y, lip - side * 6, 2, 1.6, 12);
        box(deep ? ICE : BLUE, x + j * 23, y - 2, lip + side * 9, 10, 1, 2);
      }
      for (let j = 1; j <= 3; j++) {
        box(deep ? ICE : BLUE, x, y - j * 5.3, lip + side * 8, 3.4, 2.7, 3.4);
      }
    }
  }
  const z = deck.start.z + deck.offset;
  // The same track carries launches east and returning pilots west.
  const returning = !line && p.pos.x < deck.start.x - 160 && (p.vel?.x || 0) > -48;
  for (let i = 0; i < 6; i++) {
    const x = deck.start.x - 186 - i * 26;
    const shade = launch ? (phase >= i && phase < i + 1 ? WHITE : JADE) : returning ? GOLD : ICE;
    for (let side = -1; side <= 1; side += 2) {
      box(shade, x, y, z + side * 7, 18, 1.7, 2.8, side * (returning ? -.85 : .85));
      box(shade, x, y, z + side * 42, 16, 1.6, 1.75);
    }
  }
  // A freight platform can stand right across the straight line out of
  // the berth. Mark the outside turn only for a pilot starting that leg.
  const port = bag.stations?.find(st => st.stationId === 'station_kepler_scar')?.pos;
  if (!returning || !port || state.nav?.autopilot?.active
      || Math.hypot(port.x - p.pos.x, port.z - p.pos.z) > 295) return;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 3; ++i) {
      box(GOLD, port.x + side * 6, y, z - 24 - i * 24, 17, 1.4, 2.2, -side * .85);
    }
    for (let i = 0; i < 6; ++i) {
      box(GOLD, port.x + 12 + i * 29, y, z + side * 6, 17, 1.4, 2.2, -side * .85);
    }
  }
}

function liveHull(state, id, generation) {
  if (id == null) return null;
  const e = state.entities.get(id);
  return e?.alive && e.pos && (e.occupantGeneration ?? null) === generation ? e : null;
}

// Blue dashes give the exact payout boundary. Short amber towers mark
// the actual hazard, off-centre inside it. From Sker a pilot can hold the
// cool crescent or risk a hot shortcut across a fleeing ship's path.
function pitbornRail({ box }, state, p, now, signal) {
  const bag = state.world.activeSector;
  const hot = bag.hazards?.find(h => h.type === 'radiation' && h.intensity > 0);
  const gate = bag.gates?.find(g => g.to === 'sector_sker_haven')?.pos;
  const y = Math.min(0, p.pos.y || 0) - 7;
  for (let i = 0; i < 72; i++) {
    const a = i * Math.PI / 36, u = Math.cos(a), v = Math.sin(a);
    const x = rail.post.x + rail.crowdRadius * u, z = rail.post.z + rail.crowdRadius * v;
    if ((!gate || Math.hypot(x - gate.x, z - gate.z) > 78) && Math.hypot(x - p.pos.x, z - p.pos.z) < 660) {
      box(ICE, x, y, z, 52, 1.7, 2.4, a + RAD);
      box(BLUE, x + u * 4, y - 1.2, z + v * 4, 59, 3.1, 4.2, a + RAD);
      if (i % 3 === 0) {
        box(EDGE, x, y + 4, z, 8, 11, 6, a);
        box(ICE, x, y + 10, z, 9, 2, 7, a);
      }
    }
    if (!hot) continue;
    const hx = hot.center.x + hot.radius * u, hz = hot.center.z + hot.radius * v;
    if (Math.hypot(hx - p.pos.x, hz - p.pos.z) > 520) continue;
    box(STEEL, hx, y - 2, hz, 13, 4, 9, a);
    box(0xff8129, hx, y + 6, hz, 6, 13, 4, a);
    box(GOLD, hx, y + 14, hz, 9, 2.5, 6, a);
  }
  let nearest = null, range = Infinity;
  for (const call of signal.calls) {
    const e = liveHull(state, call.id, call.generation);
    if (!e || now >= call.expiresAt) continue;
    const { x, z } = e.pos, dy = (e.pos.y || 0) - 3, r = Math.max(13, (e.radius || 10) + 6);
    const d = Math.hypot(x - p.pos.x, z - p.pos.z);
    if (d < range) { nearest = e; range = d; }
    // The moving brackets ride the real hull. A second blue pair
    // underneath drops away when the call is only worth half.
    for (let i = 0; i < 4; ++i) {
      const a = (i + .5) * RAD;
      box(WHITE, x + Math.cos(a) * r, dy, z + Math.sin(a) * r, r * .78, 1.5, 2.4, a + RAD);
    }
    if (Math.hypot(x - rail.post.x, z - rail.post.z) <= rail.crowdRadius) {
      for (const side of [-1, 1]) box(ICE, x + side * r, dy - 2, z, 2, 2, r * .62);
    }
    if (now >= call.fleeAt) box(GOLD, x, dy, z + r, r * .63, 2, 2);
    const gun = liveHull(state, call.rival, call.rivalGeneration);
    if (gun) {
      for (const side of [-1, 1]) box(0xd093ff, gun.pos.x + side * 19, (gun.pos.y || 0) - 3,
        gun.pos.z, 3.5, 3, 17);
    }
  }
  // In a dive the call can slip above or behind the camera. Two bars
  // below the nose indicate the side of the shortest turn. Leave aim free.
  if (!nearest || !(y < -31) || range < 75 || !Number.isFinite(p.rot)) return;
  const dx = nearest.pos.x - p.pos.x, dz = nearest.pos.z - p.pos.z;
  const u = Math.cos(p.rot), v = Math.sin(p.rot);
  const turn = Math.atan2(dz * u - dx * v, dx * u + dz * v);
  const off = Math.max(-24, Math.min(24, turn * 37));
  const aim = p.rot + turn;
  for (const side of [-1, 1]) {
    const angle = aim + side * .68;
    box(WHITE, p.pos.x + 64 * u - off * v - Math.cos(angle) * 6, y,
      p.pos.z + 64 * v + off * u - Math.sin(angle) * 6, 12, 1.5, 2.4, angle);
  }
}

export function presentFrontierLandmark(renderer, now) {
  const { state, scene } = renderer;
  const sector = state.world?.currentSectorId;
  const site = sector === HOLDFAST.sectorId ? HOLDFAST : sector === wake.sectorId ? wake
    : sector === tide.sectorId ? tide : sector === deck.sectorId ? deck : sector === rail.sectorId ? rail : null;
  let view = renderer._frontierLandmark;
  if (view && view.site !== site) { disposeFrontierLandmark(renderer); view = null; }
  const p = state.entities?.get(state.playerId);
  const anchor = site?.post || site?.start || site?.flockCenter;
  const signal = site === rail && state.world.activeSector?.tallyhoRail;
  if (!scene || !site || !p?.alive || state.mode !== 'flight' || state.ui?.docked
      || (state.run?.kind !== 'adventure' && state.run?.kind !== 'campaign')
      || Math.hypot(p.pos.x - anchor.x + (site === HOLDFAST ? 320 : site === wake ? -580 : 0), p.pos.z - anchor.z) > (site === rail ? 1560 : 1180)
      || (site === deck && (!keplerDeckPresent(state.world.activeSector) || isRacingCorridorSession(state)))
      || (site === rail && (!signal || !liveHull(state, signal.id, signal.generation) || isRacingCorridorSession(state)))
      || activeRaceMission(state)) {
    if (view) view.mesh.visible = false;
    if (view?.lamp) view.lamp.enabled = false;
    return;
  }
  if (!view) view = renderer._frontierLandmark = makeLights(scene, site);
  const { mesh, origin } = view;
  readFrameOrigin(state, origin);
  mesh.position.set(anchor.x - origin.x, 0, anchor.z - origin.z);
  mesh.visible = true;
  if (site !== deck && site !== rail && (now >= view.next || now < view.next - .2)) {
    view.loads.length = 0;
    view.robot = view.foil = null;
    for (const e of state.entityList || []) {
      if (!e?.alive) continue;
      if (site === tide ? e.data?.shepherd12 : e.data?.holdfast) view.robot = e.id;
      if (site === tide ? e.data?.shepherdFlock || e.data?.shepherdFragment
        : e.data?.holdfastSpire || e.data?.holdfastFragment) view.loads.push(e.id);
      if (e.data?.tritonFoil) view.foil = e.id;
    }
    view.next = now + .2;
  }
  mesh.count = 0;
  if (site === HOLDFAST) jaws(view, state, p);
  else if (site === tide) { shepherd(view, state, p); tideLamp(renderer, view); }
  else if (site === rail) pitbornRail(view, state, p, now, signal);
  else {
    const reduce = state.settings?.video?.motionReduce || state.settings?.video?.flashReduce
      || state.settings?.accessibility?.flashReduce;
    if (site === deck) recoveryStrip(view, state, p, now, reduce);
    else wave(view, state, now, reduce);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
