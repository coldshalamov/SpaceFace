// The staged Foundry's two breaks in motion: the fuel wall blown out away from the pilot, and the west freight door
// falling toward him with the train's lamp behind it. foundryInnerWalls.js says what broke and when, from the
// simulation's own events, and takes the standing wall away on the frame this draws its pieces in its place.
//
// The picture is a function of the sim time since a wall opened and of nothing else, so a pause, a hitstop, a jump
// and a resumed save all come out right. Where the blow landed only says which part goes first: every piece rests in
// the same place whoever broke the wall. The pieces are pictures. No body stands behind them, so nothing in the hall
// can sweep them away, and they lie too flat to be taken for cover.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { FOUNDRY_LEAF, foundryOpeningPieces } from './foundryOpeningRows.js';
import { LAMP_REST, createFoundryOpeningLight, dust, lampFlood, sparks, trainFlare } from './foundryOpeningLight.js';

const FLOOR = FOUNDRY_FLOOR_TOP_Y;
const FUEL = FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const FACE = DOOR.x + FOUNDRY_WALL_HALF_DEPTH;
const FAR = 1e9;

/** Cock, hold, drop, stamp, settle. The door hangs this long, then falls for this long. */
export const FOUNDRY_DOOR_HOLD_S = 0.16;
export const FOUNDRY_DOOR_FALL_S = 0.32;
const STAMP_S = FOUNDRY_DOOR_HOLD_S + FOUNDRY_DOOR_FALL_S;
/** From a piece's landing until it lies still. */
const SETTLE_S = 0.42;
/** By now every piece of either break lies still, and its light with it. */
export const FOUNDRY_OPENING_S = 1.5;
/** A spray of sparks is for the moment itself: a picture that comes to it later than this shows none. */
const SPRAY_WINDOW_S = 0.2;
/** The door lies flat and the flood has died back this long after the stamp. Then the train's lamp gives its warning. */
const FLARE_AFTER_S = 0.35;
/** The nose of a freight car, ahead of its middle. */
export const WORKS_HEADLAMP_X = 49;

const clamp01 = v => Math.max(0, Math.min(1, v));
const out3 = u => 1 - (1 - clamp01(u)) ** 3;
/** What is left of a landing's rattle `w` seconds after it. Exactly nothing once it has settled. */
const rattle = w => (w <= 0 || w >= SETTLE_S ? 0 : Math.abs(Math.sin(w * 21)) * Math.exp(-8 * w) * (1 - w / SETTLE_S));

/** Give a mesh of foundryOpeningPieces().rows and the light sheet their motion. */
export function createFoundryOpenings({ steel, light }) {
  const { fuel, leaves, straps } = foundryOpeningPieces();
  const matrices = steel.instanceMatrix.array;
  const sheet = createFoundryOpeningLight(light.geometry);
  const pose = new THREE.Object3D();
  pose.rotation.order = 'YZX';
  const part = new THREE.Object3D();
  const placed = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001).setPosition(0, -10000, 0);
  for (const piece of [...fuel, ...leaves, ...straps.flat()]) {
    for (const box of piece.boxes) {
      part.position.set(box.x, box.y, box.z);
      part.rotation.set(0, box.yaw, box.bend);
      part.scale.set(box.w, box.h, box.d);
      part.updateMatrix();
      box.matrix = part.matrix.clone();
    }
  }
  // When each thing broke, in sim time. null: it stands. -Infinity: it lay there before anybody looked.
  let fuelAt = null, doorAt = null, hitZ = DOOR.z;
  const strapAt = straps.map(() => null);
  const sprayed = { fuel: true, door: true, straps: straps.map(() => true) };
  let staged = false, stale = true, still = false, warming = false, seen = false;
  let glow = null, lampGlow = null;
  // The train's lead car, looked up again every frame. The light belongs to it and goes where it goes.
  let lead = null;
  let nextSpray = 0;
  let beamYaw = 0;
  const cars = [];
  const lamp = { x: NaN, z: NaN, facing: 0 };
  // What the train has said, in sim time: that it will go, that it goes, and that it stands again.
  let warnedAt = null, wentAt = null, stoodAt = null, flaring = false;
  const shade = leaves.map(leaf => ({ x: leaf.to.x, z: leaf.to.z, tilt: 0 }));

  const age = (at, now) => (at === null ? -1 : at === -Infinity || !Number.isFinite(now) ? FAR : now - at);

  function write(piece, fold = 0) {
    for (let i = 0; i < piece.boxes.length; i++) {
      const box = piece.boxes[i];
      if (box.grow) box.matrix.elements[5] = box.h + box.grow * fold;
      box.matrix.elements[13] = box.y + (box.grow ? box.grow / 2 : box.fold) * fold;
      placed.multiplyMatrices(pose.matrix, box.matrix).toArray(matrices, (piece.first + i) * 16);
    }
  }
  function hide(piece) {
    for (let i = 0; i < piece.boxes.length; i++) hidden.toArray(matrices, (piece.first + i) * 16);
  }

  /** A piece thrown, `s` seconds after its start: over in one arc, down flat, and on at the same pace into a short skid. */
  function fling(piece, s, calm) {
    const { from, to, flight, skid, hop, spin, bite } = piece;
    const u = clamp01(s / flight), w = s - flight;
    const length = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    const left = skid * (1 - out3(w / SETTLE_S)) / length;
    pose.position.set(
      from.x + (to.x - from.x) * u * (1 - left),
      FLOOR + (from.y - FLOOR) * (1 - u * u) + hop * 4 * u * (1 - u),
      from.z + (to.z - from.z) * u * (1 - left));
    pose.rotation.set(0, from.yaw + (to.yaw - from.yaw) * u,
      from.tilt * (1 - u ** bite) + spin * 2 * Math.PI * (1 - u) + (calm ? 0 : Math.sign(from.tilt) * 0.09 * rattle(w)));
    pose.updateMatrix();
    write(piece);
  }

  /** A door leaf, `s` seconds after the door gave: it rocks back, hangs, drops on its face and is thrown aside. */
  function drop(piece, k, s, calm) {
    const { from, to, side } = piece;
    const cock = calm ? 0 : 0.07 * Math.sin(Math.PI * clamp01(s / FOUNDRY_DOOR_HOLD_S) ** 0.6);
    const v = clamp01((s - FOUNDRY_DOOR_HOLD_S) / FOUNDRY_DOOR_FALL_S);
    const w = s - STAMP_S;
    const apart = 0.35 * v * v + 0.65 * out3(w / SETTLE_S);
    // They hang together and land together. The far one is the slower to start.
    const tilt = from.tilt * (1 - v ** (side < 0 ? 2 : 2.6)) + cock + (calm ? 0 : 0.085 * rattle(w));
    pose.position.set(from.x + (to.x - from.x) * apart, FLOOR, from.z + (to.z - from.z) * apart);
    pose.rotation.set(0, to.yaw * apart, tilt);
    pose.updateMatrix();
    write(piece, 1 - clamp01(s / STAMP_S) ** 1.5);
    shade[k].x = pose.position.x;
    shade[k].z = pose.position.z;
    shade[k].tilt = Math.min(from.tilt, Math.max(0, tilt));
  }

  function drawSteel(now, calm) {
    const sinceFuel = age(fuelAt, now), sinceDoor = age(doorAt, now);
    for (const piece of fuel) {
      if (sinceFuel < 0) hide(piece);
      else fling(piece, sinceFuel - Math.min(0.09, Math.abs(piece.from.z - hitZ) * 0.0003), calm);
    }
    for (let k = 0; k < leaves.length; k++) {
      if (sinceDoor < 0) hide(leaves[k]);
      else drop(leaves[k], k, sinceDoor, calm);
    }
    let moving = sinceFuel >= 0 && sinceFuel < FOUNDRY_OPENING_S || sinceDoor >= 0 && sinceDoor < FOUNDRY_OPENING_S;
    for (let k = 0; k < straps.length; k++) {
      const since = age(strapAt[k], now);
      for (const piece of straps[k]) since < 0 ? hide(piece) : fling(piece, since, calm);
      if (since >= 0 && since < FOUNDRY_OPENING_S) moving = true;
    }
    steel.instanceMatrix.needsUpdate = true;
    return moving;
  }

  /** How much brighter than at rest the train's lamp burns. `flaring` stays up for as long as that can change. */
  function lampGain(now, flashReduce) {
    flaring = false;
    if (warnedAt === null) return 1;
    const from = Number.isFinite(doorAt) ? Math.max(warnedAt, doorAt + STAMP_S + FLARE_AFTER_S) : warnedAt;
    const gone = wentAt === null ? -1 : age(wentAt, now), stood = stoodAt === null ? -1 : age(stoodAt, now);
    flaring = !(gone > 1 && stoodAt === null) && !(stood > 1);
    return trainFlare(age(from, now), gone, stood, flashReduce);
  }

  function drawLight(now, flashReduce) {
    const sinceFuel = age(fuelAt, now), sinceDoor = age(doorAt, now);
    const gain = flashReduce ? 0.4 : 1;
    sheet.blast(sinceFuel, hitZ, fuelAt === null ? 0 : gain);
    if (glow) {
      glow.x = FUEL.x - 26;
      glow.z = hitZ;
      // A quarter of a second: full for the first few frames, then gone.
      glow.level = sinceFuel >= 0 && sinceFuel < 0.28 ? gain * Math.min(1, (0.28 - sinceFuel) / 0.2) : 0;
    }
    const berthed = lead !== null && lamp.facing > 0 && lamp.x < FACE;
    const open = sinceDoor >= 0;
    // The blade grows as the fire clears, and gives way to the beam as the leaves go over.
    sheet.blade(berthed && fuelAt !== null ? (0.55 + 0.45 * clamp01((sinceFuel - 0.12) / 0.5)) * (open ? clamp01(1 - sinceDoor / STAMP_S) : 1) : 0);
    // The last strap has gone: the light behind the door swells through every gap it has until the leaves let go. It
    // lies on the deck under them as they fall, and on the stamp the flood takes it over.
    const held = clamp01(sinceDoor / FOUNDRY_DOOR_HOLD_S);
    const falling = clamp01((sinceDoor - FOUNDRY_DOOR_HOLD_S) / FOUNDRY_DOOR_FALL_S);
    const leak = open ? 1 - clamp01((sinceDoor - STAMP_S) / 0.07) : 0;
    sheet.leak(leak, held * held * (flashReduce ? 0.3 : 1), falling);
    // Behind a shut door the beam is only the blade. Out on the rail it is the train's own.
    const burning = lampGain(now, flashReduce);
    const level = lead === null || (berthed && !open) ? 0 : burning * (berthed ? lampFlood(held, sinceDoor - STAMP_S, flashReduce) : LAMP_REST);
    sheet.beam(level, lamp.x, lamp.z, lamp.facing, shade, fuelAt === null, beamYaw);
    sheet.flare(lead === null ? 0 : Math.max(level, 0.45), lamp.x, lamp.z, lamp.facing);
    if (lampGlow) {
      // The lamp lights the walls of the doorway and any hull in front of it, once the leaves are out of its way.
      lampGlow.x = lamp.x + lamp.facing * 65;
      lampGlow.z = lamp.z + beamYaw * 65;
      lampGlow.level = level === 0 ? 0 : berthed ? Math.max(level * clamp01((sinceDoor - STAMP_S) / 0.08), 0.6 * leak * held * gain) : level;
    }
  }

  /** Sparks and dust on the frame a thing breaks or lands. `at` is the hall's middle in the picture's own frame. */
  function spray(pool, at, now, share) {
    const sinceFuel = age(fuelAt, now), sinceDoor = age(doorAt, now) - STAMP_S;
    if (!sprayed.fuel && sinceFuel >= 0) {
      sprayed.fuel = true;
      if (pool && sinceFuel < SPRAY_WINDOW_S) {
        sparks(pool, 46 * share, 'fuel', at.x + FUEL.x, FLOOR + 26, at.z + hitZ, 24, 70, -260, 0, 90, 60);
        // Embers that hang behind the flame, and what smoke it leaves: low, and gone in a second. It is lighter than the
        // deck, which is near black: a darker smoke cannot be seen on it.
        sparks(pool, 15 * share, 'embers', at.x + FUEL.x - 20, FLOOR + 8, at.z + hitZ, 60, 90, -20, 0, 120, 46);
        dust(pool, 8, 'fuel', at.x + FUEL.x - 40, at.z + hitZ, 150, -80, 40, 0.09, 0.4);
      }
    }
    for (let k = 0; k < straps.length; k++) {
      const since = age(strapAt[k], now);
      if (sprayed.straps[k] || since < 0) continue;
      sprayed.straps[k] = true;
      if (pool && since < SPRAY_WINDOW_S) sparks(pool, (10 + 6 * k) * share, k, at.x + FACE, FLOOR + 66, at.z + straps[k][0].from.z, 8, 16, 95, 0, 70, 45);
    }
    if (!sprayed.door && sinceDoor >= 0) {
      sprayed.door = true;
      if (pool && sinceDoor < SPRAY_WINDOW_S) for (const { side, to } of leaves) {
        const x = at.x + to.x + FOUNDRY_LEAF.height, z = at.z + to.z - side * 28;
        sparks(pool, 14 * share, side, x, FLOOR + 5, z, 6, 2 * FOUNDRY_LEAF.half, 120, side * 30, 60, 26);
        dust(pool, 6, side, x + 4, z, 2 * FOUNDRY_LEAF.half, 55, 30);
      }
    }
  }

  const since = at => (Number.isFinite(at) ? at : -Infinity);
  // What may be seen now. While the covered draw is on, both stay mounted whatever has broken.
  let steelShown = false, lightShown = false;
  function present() {
    steel.visible = warming || steelShown;
    light.visible = warming || lightShown;
  }
  for (const piece of [...fuel, ...leaves, ...straps.flat()]) hide(piece);
  present();

  return {
    /** The hall's table as it was built, null without the level. What is open already lies where it fell. */
    set(walls) {
      staged = walls !== null;
      lead = null;
      nextSpray = 0;
      warnedAt = wentAt = stoodAt = null;
      flaring = false;
      fuelAt = staged && (walls.fuel_wall ?? 'open') === 'open' ? -Infinity : null;
      doorAt = staged && (walls.west_freight ?? 'open') === 'open' ? -Infinity : null;
      strapAt.fill(doorAt);
      sprayed.fuel = sprayed.door = true;
      sprayed.straps.fill(true);
      stale = true;
      still = false;
    },
    /** A wall is open since sim time `at`. null: the stage took it away and nobody broke it. `z` is where it was hit. */
    openWall(wallId, at, z = null) {
      if (wallId === FUEL.id && fuelAt === null) {
        fuelAt = since(at);
        hitZ = z === null ? DOOR.z : Math.max(FUEL.z - FUEL.half + 20, Math.min(FUEL.z + FUEL.half - 20, z));
        sprayed.fuel = fuelAt === -Infinity;
      } else if (wallId === DOOR.id && doorAt === null) {
        doorAt = since(at);
        sprayed.door = doorAt === -Infinity;
        // Whatever still held goes with it.
        for (let k = 0; k < strapAt.length; k++) if (strapAt[k] === null) this.snapStrap(k, at);
      } else return;
      still = false;
    },
    snapStrap(k, at) {
      strapAt[k] = since(at);
      sprayed.straps[k] = strapAt[k] === -Infinity;
      still = false;
    },
    /** A `freight:train` message: the lamp flares before the train goes, and burns brighter while it runs. */
    trainTold({ phase, t }) {
      if (phase === 'warned') {
        warnedAt = t;
        wentAt = stoodAt = null;
      } else if (warnedAt === null) return;
      else if (phase === 'running') wentAt = t;
      else stoodAt = t;
      flaring = true;
    },
    /** The light field is there: two pools of its own, dark until something breaks. */
    bindLight(eventLight) {
      glow = eventLight.addDriven({ x: FUEL.x, z: DOOR.z, radius: 250, colorHex: 0xff8436, intensity: 2.1 });
      lampGlow = eventLight.addDriven({ x: FACE, z: DOOR.z, radius: 150, colorHex: 0xc8dcff, intensity: 0.7 });
      stale = true;
    },
    /** The room's bodies are read once a frame: `begin`, then every body that says it leads a train. */
    begin() { lead = null; cars.length = 0; },
    observe(car) {
      if (!staged) return;
      if (car.data.trainLead) lead = car;
      cars.push(car);
    },

    /** `drawnNow` is the sim time this frame's bodies are drawn at, `center` the hall in the world, `local` in the picture. */
    frame(drawnNow, center, local, pool, { flashReduce = false, motionReduce = false } = {}) {
      const speed = lead?.vel?.x || 0;
      beamYaw = motionReduce ? 0 : Math.min(1, Math.abs(speed) / 100) * .11 * Math.sin(drawnNow * 4.5);
      if (pool && !motionReduce && drawnNow >= nextSpray) {
        // One pair of runners per burst, alternating down the string.
        const beat = Math.floor(drawnNow * 12);
        const car = cars.length ? cars[beat % cars.length] : null;
        if (car && Math.abs(car.vel?.x) > 35) {
          const dir = Math.sign(car.vel.x);
          const shoe = car.pos.x - center.x + local.x - dir * 26;
          const rail = car.pos.z - center.z + local.z;
          for (const side of [-1, 1]) {
            sparks(pool, flashReduce ? 1 : 3, beat, shoe, FLOOR + 6, rail + side * 31, 6, 2, -dir * 94, side * 22, 24, 29);
          }
          if (beat % 2 === 0) dust(pool, 2, beat, shoe, rail, 70, -dir * 50, 65);
          nextSpray = drawnNow + .075;
        } else if (lead && warnedAt !== null && wentAt === null && stoodAt === null) {
          dust(pool, 3, beat, local.x + FACE + 36 + beat % 6 * 54, local.z + DOOR.z, 76, 15, 28);
          nextSpray = drawnNow + .18;
        }
      }
      const x = lead ? lead.pos.x - center.x + (lead.data.trainFacing === -1 ? -WORKS_HEADLAMP_X : WORKS_HEADLAMP_X) : NaN;
      const z = lead ? lead.pos.z - center.z : NaN;
      // A standing train rests on its springs. Only a real move redraws the beam.
      const moved = lead ? !(Math.abs(x - lamp.x) < 0.05 && Math.abs(z - lamp.z) < 0.05) : lamp.facing !== 0;
      if (moved) {
        lamp.x = x;
        lamp.z = z;
        lamp.facing = lead ? (lead.data.trainFacing === -1 ? -1 : 1) : 0;
      }
      if (still && !stale && !moved && !flaring) return;
      if (!still || stale) {
        spray(pool, local, drawnNow, flashReduce ? 0.4 : 1);
        still = !drawSteel(drawnNow, motionReduce);
      }
      drawLight(drawnNow, flashReduce);
      stale = false;
      lightShown = sheet.flush();
      steelShown = fuelAt !== null || strapAt[0] !== null || strapAt[1] !== null || strapAt[2] !== null;
      present();
    },

    /** A null camera is the covered draw behind the loading veil: it takes both buffers before anything has broken. */
    publish(camera) {
      if (seen || warming === !camera) return;
      warming = !camera;
      seen = !warming;
      present();
    },
    /** True while nothing here moves. */
    get still() { return still && !flaring; },
  };
}
