// The light of the staged Foundry's two breaks, and their sparks and dust. The light is one flat additive sheet over
// the deck: the fuel store's blast, the blade of headlamp light that comes through the shut freight door, and the
// beam that comes through the open one. The fallen leaves cast shadows because the beam is left out behind them:
// nothing here darkens anything.
//
// One geometry in the hall's own lamp program. Its writers fill fixed arrays, and only when something has moved.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { hash32 } from '../../core/rng.js';
import { FOUNDRY_LEAF } from './foundryOpeningRows.js';

const FUEL = FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const D = FOUNDRY_WALL_HALF_DEPTH;
/** Just over the rails, so they are lit with the deck. The fallen steel stands above it and stays dark. */
const SHEET_Y = FOUNDRY_FLOOR_TOP_Y + 3.4;
const LAMP = new THREE.Color(0xc8dcff);
const FIRE = new THREE.Color(0xff6a1e);
const HEART = new THREE.Color(0xffc48a);

// The blade: from the door's face, out over the yard and through the fuel wall's gap into the Court.
const BLADE_X = [DOOR.x + D + 1, -1040, -880, FUEL.x, -470, -300];
const BLADE_GLOW = [0.8, 0.62, 0.5, 0.42, 0.24, 0];
const BLADE_ACROSS = [[-1, 0], [-0.42, 0.55], [0, 1], [0.42, 0.55], [1, 0]];
/** It opens as light through a slit does: thin at the door, half as wide as the rails at the fuel wall. */
const bladeHalf = x => 2.5 * (x - DOOR.x - D + 120) / 120;

// The beam: rays close together where the leaves' edges are, wide apart at the rim.
const RAYS = 33, RINGS = [8, 40, 75, 120, 180, 260, 360, 480, 620];
const RIM = 1.08;
const RAY = Array.from({ length: RAYS }, (_, i) => {
  const s = 2 * i / (RAYS - 1) - 1;
  const angle = RIM * s * (0.35 + 0.65 * s * s);
  return { along: Math.cos(angle), across: Math.sin(angle), slope: Math.tan(angle),
    glow: (1 - s ** 4) * (0.3 + 0.7 * Math.cos(angle) ** 6) };
});
const RING_GLOW = RINGS.map((r, k) => (k === RINGS.length - 1 ? 0 : 0.6 / (1 + (r / 300) ** 1.6)));
/** How high the lamp hangs over the deck: low, so that a leaf lying flat still throws a long shadow. */
const LAMP_HEIGHT = 12;
const LEAF_THICK = 8;

/** A jet is a flame: dark at its root under the wall, brightest just clear of it, and dark again at its tip. */
const JET_WIDE = [9, 17, 3];
const JETS = 9, JET_PITCH = 38, BALL = 12, FLARE = 10;
const BLADE_VERTS = BLADE_X.length * BLADE_ACROSS.length;
const BEAM_AT = BLADE_VERTS, JET_AT = BEAM_AT + RAYS * RINGS.length, BALL_AT = JET_AT + JETS * 9;
const FLARE_AT = BALL_AT + 1 + 2 * BALL, VERTS = FLARE_AT + 1 + FLARE;

/** How long the blast is drawn, in seconds. */
const BLAST_S = 0.34;

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** How bright the lamp's beam stands on the deck. Low: a floor that glows takes the glow off everything else. */
export const LAMP_REST = 0.7;
/**
 * How far the lamp has flooded in: a little round the hanging leaves (`held`, 0 to 1), then all at once on the stamp,
 * `w` seconds ago, then home.
 */
export function lampFlood(held, w, flashReduce) {
  if (w < 0) return 0.35 * clamp01(held);
  if (flashReduce) return 0.35 + (LAMP_REST - 0.35) * clamp01(w / 0.3);
  return w < 0.07 ? 0.6 + 0.7 * w / 0.07 : LAMP_REST + (1.3 - LAMP_REST) * (1 - clamp01((w - 0.07) / 0.7)) ** 3;
}

/** `count` sparks, every third one an ember, out of a box spanX by spanZ, thrown along (vx, vz). */
export function sparks(pool, count, id, x, y, z, spanX, spanZ, vx, vz, spread, rise) {
  for (let i = 0; i < count; i++) {
    const seed = hash32('foundry_opening', id, i);
    const a = (seed & 255) / 255 - 0.5, b = ((seed >>> 8) & 255) / 255, c = ((seed >>> 16) & 255) / 255 - 0.5;
    pool[i % 3 ? 'spawnSpark' : 'spawnEmber'](x + a * spanX, y, z + c * spanZ,
      vx * (0.35 + b) + a * spread, rise * (0.3 + b), vz + c * spread * 2, seed);
  }
}

/** Low grey dust, pushed out along vx and spreading along z. */
export function dust(pool, count, id, x, z, spanZ, vx, vz) {
  if (!pool.hasPuffFamily()) return;
  for (let i = 0; i < count; i++) {
    const seed = hash32('foundry_dust', id, i);
    const a = (seed & 255) / 255, c = ((seed >>> 8) & 255) / 255 - 0.5;
    pool.spawnPuff(x, FOUNDRY_FLOOR_TOP_Y + 5, z + c * spanZ, vx * (0.4 + a), vz * c * 2, 0.8 + a * 0.5, 9, 30 + a * 12,
      0.26, 0, 0.2, 0.2, 0.21, a * 6.28, a, 1.2, 0.4, 5);
  }
}

export function buildFoundryOpeningLight() {
  const position = new Float32Array(VERTS * 3), color = new Float32Array(VERTS * 4), index = [];
  const put = (v, x, z, y = SHEET_Y) => { position[v * 3] = x; position[v * 3 + 1] = y; position[v * 3 + 2] = z; };
  const tint = (v, { r, g, b }, gain = 1) => { color[v * 4] = r * gain; color[v * 4 + 1] = g * gain; color[v * 4 + 2] = b * gain; };
  // A grid of `rows` along x or outward and `cols` across z, facing up.
  const sheet = (first, rows, cols) => {
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = first + r * cols + c;
      index.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  };
  BLADE_X.forEach((x, r) => BLADE_ACROSS.forEach(([across], c) => {
    const v = r * BLADE_ACROSS.length + c;
    put(v, x, DOOR.z + across * bladeHalf(x));
    tint(v, LAMP);
  }));
  sheet(0, BLADE_X.length, BLADE_ACROSS.length);
  for (let v = BEAM_AT; v < JET_AT; v++) { put(v, DOOR.x, DOOR.z); tint(v, LAMP); }
  sheet(BEAM_AT, RINGS.length, RAYS);
  for (let j = 0; j < JETS; j++) {
    for (let k = 0; k < 9; k++) { put(JET_AT + j * 9 + k, FUEL.x, FUEL.z); tint(JET_AT + j * 9 + k, k % 3 === 1 ? HEART : FIRE, k < 6 ? 2 : 1.3); }
    // The jets run toward -x, so their grid faces up the other way round.
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
      const a = JET_AT + j * 9 + r * 3 + c;
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  }
  const disc = (first, spokes, rings) => {
    for (let i = 0; i < spokes; i++) {
      const next = (i + 1) % spokes;
      index.push(first, first + 1 + next, first + 1 + i);
      if (rings < 2) continue;
      const a = first + 1 + i, b = first + 1 + next, c = a + spokes, d = b + spokes;
      index.push(a, b, c, b, d, c);
    }
  };
  for (let v = BALL_AT; v < FLARE_AT; v++) { put(v, FUEL.x, FUEL.z); tint(v, v < BALL_AT + 1 + BALL ? HEART : FIRE, v === BALL_AT ? 3.4 : 2); }
  disc(BALL_AT, BALL, 2);
  for (let v = FLARE_AT; v < VERTS; v++) { put(v, DOOR.x, DOOR.z); tint(v, LAMP, v === FLARE_AT ? 2.4 : 1); }
  disc(FLARE_AT, FLARE, 1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  geometry.name = 'sf-foundry-opening-light';
  return geometry;
}

/** The writers. `flush` hands what changed to the graphics card, and says whether anything is lit. */
export function createFoundryOpeningLight(geometry) {
  const { position, color } = geometry.attributes;
  const at = position.array, glow = color.array;
  let dirty = false;
  const lit = { blade: false, beam: false, blast: false, flare: false };
  const dark = (first, end) => { for (let v = first; v < end; v++) glow[v * 4 + 3] = 0; };

  return {
    /** The blade through the shut door, 0 to 1. */
    blade(level) {
      if (!level && !lit.blade) return;
      for (let v = 0; v < BLADE_VERTS; v++) {
        glow[v * 4 + 3] = level * BLADE_GLOW[Math.floor(v / BLADE_ACROSS.length)] * BLADE_ACROSS[v % BLADE_ACROSS.length][1];
      }
      lit.blade = level > 0;
      dirty = true;
    },

    /**
     * The beam of a lamp at (x, z) that shines along `facing`. `leaves` are the door's: { x: hinge, z: middle, tilt }
     * with the tilt in radians, upright at a quarter turn. `shut` stops it at the fuel wall.
     */
    beam(level, x = 0, z = 0, facing = 1, leaves = null, shut = false) {
      if (!level && !lit.beam) return;
      lit.beam = level > 0;
      dirty = true;
      if (!level) { dark(BEAM_AT, JET_AT); return; }
      const inside = facing > 0 && x < DOOR.x + D;
      for (let r = 0; r < RINGS.length; r++) {
        for (let i = 0; i < RAYS; i++) {
          const ray = RAY[i], v = BEAM_AT + r * RAYS + i;
          const px = x + facing * RINGS[r] * ray.along;
          const pz = z + facing * RINGS[r] * ray.across;
          at[v * 3] = px;
          at[v * 3 + 2] = pz;
          let seen = shut && px > FUEL.x - D ? 0 : 1;
          if (inside && px > DOOR.x - D) {
            // Through the doorway, and past its leaves.
            seen *= 1 - smooth(DOOR.half - 8, DOOR.half, Math.abs(z + ray.slope * (DOOR.x + D - x) - DOOR.z));
            for (let k = 0; k < 2; k++) {
              const leaf = leaves[k];
              if (px <= leaf.x) continue;
              const high = FOUNDRY_LEAF.height * Math.sin(leaf.tilt) + LEAF_THICK * Math.cos(leaf.tilt);
              const edge = leaf.x + FOUNDRY_LEAF.height * Math.cos(leaf.tilt);
              const off = Math.abs(z + ray.slope * ((leaf.x + Math.min(edge, px)) / 2 - x) - leaf.z) - FOUNDRY_LEAF.half;
              if (off > 1) continue;
              // How far the shadow reaches: for ever, until the leaf is lower than the lamp.
              const reach = high >= LAMP_HEIGHT - 0.1 ? Infinity : (edge - x) * LAMP_HEIGHT / (LAMP_HEIGHT - high);
              const past = reach === Infinity ? 0 : smooth(reach * 0.5, reach * 1.1, px - x);
              seen *= 1 - (1 - past) * (1 - smooth(-3, 1, off));
            }
          }
          glow[v * 4 + 3] = level * seen * ray.glow * RING_GLOW[r];
        }
      }
    },

    /** The lamp itself, seen from above: a small hard flare at the train's nose. */
    flare(level, x = 0, z = 0, facing = 1) {
      if (!level && !lit.flare) return;
      lit.flare = level > 0;
      dirty = true;
      if (!level) { dark(FLARE_AT, VERTS); return; }
      put(FLARE_AT, x + facing * 2, z);
      glow[FLARE_AT * 4 + 3] = level;
      for (let i = 0; i < FLARE; i++) {
        const a = 2 * Math.PI * i / FLARE;
        put(FLARE_AT + 1 + i, x + facing * (8 + 15 * Math.cos(a)), z + facing * 12 * Math.sin(a));
      }
    },

    /** The fuel store going up, `age` seconds after its wall was hit at `hitZ`. All of it runs away from the Court. */
    blast(age, hitZ, gain) {
      const on = gain > 0 && age >= 0 && age < BLAST_S;
      if (!on && !lit.blast) return;
      lit.blast = on;
      dirty = true;
      if (!on) { dark(JET_AT, FLARE_AT); return; }
      for (let j = 0; j < JETS; j++) {
        const offset = (j - (JETS - 1) / 2) * JET_PITCH;
        const u = clamp01((age - Math.abs(offset) * 0.0003) / 0.24);
        const z = hitZ + offset;
        const inWall = Math.abs(z - FUEL.z) < FUEL.half - 8;
        const long = (60 + 95 * (1 - Math.abs(offset) / 200)) * (1 - (1 - u) ** 3);
        const power = inWall && u > 0 ? gain * 0.8 * (1 - u) ** 0.7 : 0;
        const lean = offset * 0.0012 * long;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
          const v = JET_AT + j * 9 + r * 3 + c;
          at[v * 3] = r ? FUEL.x + 10 - long * (r === 1 ? 0.22 : 1) : FUEL.x + D;
          at[v * 3 + 2] = z + lean * (r === 1 ? 0.22 : r / 2) + (c - 1) * JET_WIDE[r];
          glow[v * 4 + 3] = c === 1 && r === 1 ? power : 0;
        }
      }
      // The heart of it, where the blow landed. Gone in a fifth of a second, and never over a seventh of the screen.
      const heart = gain * clamp01(1 - age / 0.2);
      const size = 16 + 36 * (1 - (1 - clamp01(age / 0.12)) ** 2);
      put(BALL_AT, FUEL.x - 8, hitZ);
      glow[BALL_AT * 4 + 3] = heart;
      for (let i = 0; i < BALL; i++) {
        const a = 2 * Math.PI * i / BALL, reach = size * (i % 2 ? 0.84 : 1);
        for (let r = 0; r < 2; r++) {
          const v = BALL_AT + 1 + r * BALL + i, w = reach * (r ? 1 : 0.42);
          put(v, FUEL.x - 8 - w * 0.25 + Math.cos(a) * w, hitZ + Math.sin(a) * w);
          glow[v * 4 + 3] = r ? 0 : heart * 0.75;
        }
      }
    },

    flush() {
      if (dirty) position.needsUpdate = color.needsUpdate = true;
      dirty = false;
      return lit.blade || lit.beam || lit.blast || lit.flare;
    },
  };

  function put(v, x, z) { at[v * 3] = x; at[v * 3 + 2] = z; }
}
