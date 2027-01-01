// The light of the staged Foundry's two breaks, and their sparks and smoke. It is one sheet over the deck: the fuel
// store's fire, the blade of headlamp light that comes through the shut freight door, what leaks round that door as
// its last strap goes, and the beam that comes through it once it is open.
//
// Its material draws colour + deck x alpha (foundrySet.js). So a vertex says how much brighter the deck gets there
// (`lift`, and less than nothing is smoke), and what light hangs over it (`r, g, b`). 0, 0, 0, 1 is clear. The fallen
// leaves cast shadows because the beam is left out behind them.
//
// One geometry in the hall's own lamp program. Its writers fill fixed arrays, and only when something has moved.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WALL_HALF_DEPTH } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { hash32 } from '../../core/rng.js';
import { fireLight, lampLight } from './foundryInnerWallRows.js';
import { FOUNDRY_LEAF } from './foundryOpeningRows.js';

const FUEL = FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const D = FOUNDRY_WALL_HALF_DEPTH;
/** Just over the rails, so they are lit with the deck. The fallen steel stands above it and stays dark. */
const SHEET_Y = FOUNDRY_FLOOR_TOP_Y + 3.4;
// The blade: from the door's face, out over the yard and through the fuel wall's gap into the Court.
const BLADE_X = [DOOR.x + D + 1, -1040, -880, FUEL.x, -470, -300];
const BLADE_GLOW = [1, 0.78, 0.6, 0.48, 0.26, 0];
const BLADE_ACROSS = [[-1, 0], [-0.42, 0.55], [0, 1], [0.42, 0.55], [1, 0]];
/** It opens as light through a slit does: thin at the door, half as wide as the rails at the fuel wall. */
const bladeHalf = x => 2.5 * (x - DOOR.x - D + 120) / 120;

// The beam: rays close together where the leaves' edges are, wide apart at the rim. It is brightest at the lamp and
// dies away as light does: what lies on the deck is plain to read all the way out, and never under a fog.
const RAYS = 29, RINGS = [2, 45, 100, 180, 300, 440, 620];
const RIM = 0.98;
const RAY = Array.from({ length: RAYS }, (_, i) => {
  const s = 2 * i / (RAYS - 1) - 1;
  const angle = RIM * s * (0.35 + 0.65 * s * s);
  return { along: Math.cos(angle), across: Math.sin(angle), slope: Math.tan(angle),
    glow: (1 - s ** 4) * (0.25 + 0.75 * Math.cos(angle) ** 5) };
});
/**
 * At each ring, for a lamp of 1: how much brighter the deck is, and the haze in front of the glass. The brighter deck keeps
 * its own colour, and most of it is rust: a hundredth of the lift is laid on in the lamp's own blue, so the light is cold
 * all the way out.
 */
const RING_LIFT = RINGS.map((r, k) => (k === RINGS.length - 1 ? 0 : 12 / (1 + (r / 110) ** 1.7)));
const RING_HAZE = RINGS.map((r, k) => 0.34 * Math.exp(-r / 60) + 0.01 * RING_LIFT[k]);
/** How high the lamp hangs over the deck: low, so that a leaf lying flat still throws a long shadow. */
const LAMP_HEIGHT = 12;
const LEAF_THICK = 8;

/** A jet is a flame: dark at its root under the wall, brightest just clear of it, and dark again at its tip. */
const JET_WIDE = [9, 17, 3];
const JETS = 9, JET_PITCH = 38, FLARE = 10;
/** The flare's rings: [share of its reach, strength]. Most of it is gone by the first, so its corners never show. */
const FLARE_RINGS = [[0.42, 0.17], [1, 0]];
/** The fire's body: heat from its heart to its edge, and the smoke that is left when the heat has gone in. */
const SPOKES = 18, FIRE_RINGS = [[0.26, 0.9, 0.7], [0.52, 0.46, 1], [0.78, 0.09, 0.8], [1, 0, 0]];
/** What leaks from the door while it hangs: the crack and both ends, over its top and down its face, and the deck. */
const LEAKS = [0, 1 - DOOR.half, DOOR.half - 1], LEAK_TOP = FOUNDRY_FLOOR_TOP_Y + 73.5;
const LEAK_REACH = [[0, 1], [0.22, 0.42], [0.55, 0.09], [1, 0]];
const LEAK_ACROSS = [[-1, 0], [-0.76, 0.24], [-0.44, 0.85], [0, 1.5], [0.44, 0.85], [0.76, 0.24], [1, 0]];

const BLADE_VERTS = BLADE_X.length * BLADE_ACROSS.length;
const BEAM_AT = BLADE_VERTS, JET_AT = BEAM_AT + RAYS * RINGS.length, BODY_AT = JET_AT + JETS * 9;
const FLARE_AT = BODY_AT + 1 + SPOKES * FIRE_RINGS.length, LEAK_AT = FLARE_AT + 1 + FLARE * FLARE_RINGS.length;
const POOL_AT = LEAK_AT + LEAKS.length * 9, VERTS = POOL_AT + LEAK_REACH.length * LEAK_ACROSS.length;

/** The jets are over in a third of a second. The fire's body rolls after the plates and has burnt out in this. */
const JET_S = 0.34, BLAST_S = 1.2;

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
  return w < 0.07 ? 0.5 + 0.8 * w / 0.07 : LAMP_REST + (1.3 - LAMP_REST) * (1 - clamp01((w - 0.07) / 0.7)) ** 3;
}

/**
 * How much brighter than its rest the train's lamp burns. `warn` seconds into its warning it has blinked twice, slowly,
 * and then burns full until the train is off. It has settled to its running light `gone` seconds after that, and is
 * back at rest `stood` seconds after the train has stopped. Less than nothing: not yet. Reduced flashing gets one slow rise.
 */
export function trainFlare(warn, gone, stood, flashReduce) {
  if (warn < 0) return 1;
  const full = flashReduce ? 0.35 * smooth(0, 0.8, warn) : 0.85 * (warn < 1 ? 0.5 - 0.5 * Math.cos(4 * Math.PI * warn) : smooth(1, 1.15, warn));
  if (gone < 0) return 1 + full;
  const running = full + (0.35 - full) * clamp01(gone / 0.6);
  return 1 + running * (stood < 0 ? 1 : 1 - clamp01(stood / 0.6));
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

/** Low dust or smoke, pushed out along vx and spreading along z. `shade` is how light it is, `dense` how thick. */
export function dust(pool, count, id, x, z, spanZ, vx, vz, shade = 0.2, dense = 0.26) {
  if (!pool.hasPuffFamily()) return;
  for (let i = 0; i < count; i++) {
    const seed = hash32('foundry_dust', id, i);
    const a = (seed & 255) / 255, c = ((seed >>> 8) & 255) / 255 - 0.5;
    pool.spawnPuff(x, FOUNDRY_FLOOR_TOP_Y + 5, z + c * spanZ, vx * (0.4 + a), vz * c * 2, 0.8 + a * 0.5, 9, 30 + a * 12,
      dense, 0, shade, shade, shade * 1.05, a * 6.28, a, 1.2, 0.4, 5);
  }
}

export function buildFoundryOpeningLight() {
  const position = new Float32Array(VERTS * 3), color = new Float32Array(VERTS * 4), uv = new Float32Array(VERTS * 2), index = [];
  const put = (v, x, z, y = SHEET_Y) => {
    position[v * 3] = x;
    position[v * 3 + 1] = y;
    position[v * 3 + 2] = z;
    color[v * 4 + 3] = 1;
  };
  // A grid of `rows` along x or outward and `cols` across z, facing up. `turned`: its rows run toward -x.
  const sheet = (first, rows, cols, turned = false) => {
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = first + r * cols + c;
      index.push(...(turned ? [a, a + cols, a + 1, a + 1, a + cols, a + cols + 1] : [a, a + 1, a + cols, a + 1, a + cols + 1, a + cols]));
    }
  };
  BLADE_X.forEach((x, r) => BLADE_ACROSS.forEach(([across], c) => put(r * BLADE_ACROSS.length + c, x, DOOR.z + across * bladeHalf(x))));
  sheet(0, BLADE_X.length, BLADE_ACROSS.length);
  for (let v = BEAM_AT; v < JET_AT; v++) put(v, DOOR.x, DOOR.z);
  sheet(BEAM_AT, RINGS.length, RAYS);
  for (let v = JET_AT; v < FLARE_AT; v++) put(v, FUEL.x, FUEL.z);
  for (let j = 0; j < JETS; j++) sheet(JET_AT + j * 9, 3, 3, true);
  const disc = (first, spokes, rings) => {
    for (let i = 0; i < spokes; i++) {
      const next = (i + 1) % spokes;
      index.push(first, first + 1 + next, first + 1 + i);
      for (let r = 1; r < rings; r++) {
        const a = first + 1 + (r - 1) * spokes + i, b = first + 1 + (r - 1) * spokes + next, c = a + spokes, d = b + spokes;
        index.push(a, b, c, b, d, c);
      }
    }
  };
  disc(BODY_AT, SPOKES, FIRE_RINGS.length);
  for (let v = FLARE_AT; v < LEAK_AT; v++) put(v, DOOR.x, DOOR.z);
  disc(FLARE_AT, FLARE, FLARE_RINGS.length);
  for (let k = 0; k < LEAKS.length; k++) {
    for (let v = 0; v < 9; v++) {
      const row = Math.floor(v / 3);
      put(LEAK_AT + k * 9 + v, DOOR.x + (row ? D + 3.4 : -D), DOOR.z + LEAKS[k], row < 2 ? LEAK_TOP : SHEET_Y);
    }
    sheet(LEAK_AT + k * 9, 3, 3);
  }
  for (let v = POOL_AT; v < VERTS; v++) put(v, DOOR.x + D + 1, DOOR.z);
  sheet(POOL_AT, LEAK_REACH.length, LEAK_ACROSS.length);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  geometry.name = 'sf-foundry-opening-light';
  return geometry;
}

/** The writers. `flush` hands what changed to the graphics card, and says whether anything is lit. */
export function createFoundryOpeningLight(geometry) {
  const { position, color, uv } = geometry.attributes;
  const at = position.array, glow = color.array, grain = uv.array;
  let dirty = false;
  const lit = { blade: false, beam: false, blast: false, flare: false, leak: false };

  return {
    /** The blade through the shut door, 0 to 1. */
    blade(level) {
      if (!level && !lit.blade) return;
      for (let v = 0; v < BLADE_VERTS; v++) {
        const power = level * BLADE_GLOW[Math.floor(v / BLADE_ACROSS.length)] * BLADE_ACROSS[v % BLADE_ACROSS.length][1];
        shine(v, 4.2 * power, 0.2 * power);
      }
      lit.blade = level > 0;
      dirty = true;
    },

    /**
     * The beam of a lamp at (x, z) that shines along `facing`. `leaves` are the door's: { x: hinge, z: middle, tilt }
     * with the tilt in radians, upright at a quarter turn. `shut` stops it at the fuel wall.
     */
    beam(level, x = 0, z = 0, facing = 1, leaves = null, shut = false, yaw = 0) {
      if (!level && !lit.beam) return;
      lit.beam = level > 0;
      dirty = true;
      if (!level) { clear(BEAM_AT, JET_AT); return; }
      const inside = facing > 0 && x < DOOR.x + D;
      for (let r = 0; r < RINGS.length; r++) {
        for (let i = 0; i < RAYS; i++) {
          const ray = RAY[i], v = BEAM_AT + r * RAYS + i;
          const px = x + facing * RINGS[r] * ray.along;
          const pz = z + facing * RINGS[r] * (ray.across + yaw * ray.along);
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
          shine(v, level * seen * ray.glow * RING_LIFT[r], level * seen * ray.glow * RING_HAZE[r]);
        }
      }
    },

    /** The lamp itself, seen from above: a small hard flare at the train's nose. */
    flare(level, x = 0, z = 0, facing = 1) {
      if (!level && !lit.flare) return;
      lit.flare = level > 0;
      dirty = true;
      if (!level) { clear(FLARE_AT, LEAK_AT); return; }
      put(FLARE_AT, x + facing * 2, z);
      shine(FLARE_AT, 0, 1.2 * level);
      for (let r = 0; r < FLARE_RINGS.length; r++) for (let i = 0; i < FLARE; i++) {
        const a = 2 * Math.PI * i / FLARE, [share, left] = FLARE_RINGS[r], v = FLARE_AT + 1 + r * FLARE + i;
        put(v, x + facing * (2 + share * (4 + 12 * Math.cos(a))), z + facing * share * 11 * Math.sin(a));
        shine(v, 0, 1.2 * level * left);
      }
    },

    /**
     * What comes past the shut door as its last strap goes: `level` of it, and `swell` from 0, where it is what the
     * wall leaked all along, to 1, where the leaves are about to fall. `falling` runs to 1 as they go over: the lines go with the door, and
     * the light on the deck stays until the beam has it.
     */
    leak(level, swell, falling = 0) {
      if (!level && !lit.leak) return;
      lit.leak = level > 0;
      dirty = true;
      if (!level) { clear(LEAK_AT, VERTS); return; }
      for (let k = 0; k < LEAKS.length; k++) for (let v = 0; v < 9; v++) {
        const at0 = LEAK_AT + k * 9 + v, row = Math.floor(v / 3), side = v % 3 - 1;
        at[at0 * 3 + 2] = DOOR.z + LEAKS[k] + side * (8 + 6 * swell);
        const power = side ? 0 : level * clamp01(1 - 4 * falling) * [0, 1, 0.55][row] * (k ? 0.7 : 1);
        shine(at0, (5 + 4 * swell) * power, (0.6 + 0.6 * swell) * power);
      }
      for (let r = 0; r < LEAK_REACH.length; r++) for (let c = 0; c < LEAK_ACROSS.length; c++) {
        const v = POOL_AT + r * LEAK_ACROSS.length + c, [reach, left] = LEAK_REACH[r], [across, share] = LEAK_ACROSS[c];
        const out = reach * (62 + 58 * swell), power = level * left * share * (1 + 0.55 * swell) * (r ? 1 + 0.9 * falling : clamp01(1 - 2.4 * falling));
        // Its near side is the foot of the door. With the door down there is no such line, so it goes soft there too.
        put(v, DOOR.x + D + 1 + out - (r ? 0 : 70 * falling), DOOR.z + across * (DOOR.half + 26 + 0.3 * out));
        shine(v, 4.6 * power, 0.25 * power);
      }
    },

    /** The fuel store going up, `age` seconds after its wall was hit at `hitZ`. It goes through the hole with the plates. */
    blast(age, hitZ, gain) {
      const on = gain > 0 && age >= 0 && age < BLAST_S;
      if (!on && !lit.blast) return;
      lit.blast = on;
      dirty = true;
      if (!on) { clear(JET_AT, FLARE_AT); return; }
      for (let j = 0; j < JETS; j++) {
        const offset = (j - (JETS - 1) / 2) * JET_PITCH;
        const u = clamp01((age - Math.abs(offset) * 0.0003) / JET_S);
        const z = hitZ + offset;
        const inWall = Math.abs(z - FUEL.z) < FUEL.half - 8;
        const long = (60 + 95 * (1 - Math.abs(offset) / 200)) * (1 - (1 - u) ** 3);
        const power = inWall && u > 0 ? gain * (1 - u) ** 0.8 : 0;
        const lean = offset * 0.0012 * long;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
          const v = JET_AT + j * 9 + r * 3 + c;
          put(v, r ? FUEL.x + 8 - long * (r === 1 ? 0.22 : 1) : FUEL.x + D + 14,
            z + lean * (r === 1 ? 0.22 : r / 2) + (c - 1) * JET_WIDE[r]);
          burn(v, c === 1 && r === 1 ? 0.32 * power : 0, 0, age);
        }
      }
      // The body. White for a twentieth of a second, then a rolling flame that cools from its edge inward and leaves
      // smoke where it was. It lies on the deck, so every ship is seen against it and none behind it.
      const grown = 1 - (1 - clamp01(age / 0.16)) ** 2;
      // Its last heat is embers: what glows in the texture's own veins, for a second.
      const heat = 0.95 * clamp01(1 - (age - 0.05) / 0.62) ** 1.8 + 0.2 * smooth(0.1, 0.4, age) * clamp01(1 - age / 1.1);
      const smoke = 0.6 * smooth(0.1, 0.4, age) * (1 - smooth(0.55, BLAST_S, age));
      const x = FUEL.x + 4 - 62 * age;
      put(BODY_AT, x, hitZ);
      burn(BODY_AT, gain * (age < 0.05 ? 2.6 : heat), smoke * 0.45, age);
      for (let i = 0; i < SPOKES; i++) {
        const a = 2 * Math.PI * i / SPOKES, cos = Math.cos(a), sin = Math.sin(a);
        // Out to the pilot's side a little, through the hole a long way.
        const long = cos > 0 ? 38 + 32 * grown : 40 + 84 * grown, wide = 46 + 38 * grown;
        const tongue = 0.9 + (i % 2 ? -0.07 : 0.07) + 0.13 * Math.sin(i * 2.4 + age * 8) + 0.1 * Math.sin(i * 5.1 - age * 13);
        const reach = tongue / Math.hypot(cos / long, sin / wide);
        for (let r = 0; r < FIRE_RINGS.length; r++) {
          const [share, hot, dim] = FIRE_RINGS[r], v = BODY_AT + 1 + r * SPOKES + i;
          put(v, x + cos * reach * share, hitZ + sin * reach * share);
          burn(v, gain * heat * hot * (0.8 + 0.3 * Math.sin(i * 3.7 + r * 1.9 + age * 10)), smoke * dim, age);
        }
      }
    },

    flush() {
      if (dirty) position.needsUpdate = color.needsUpdate = uv.needsUpdate = true;
      dirty = false;
      return lit.blade || lit.beam || lit.blast || lit.flare || lit.leak;
    },
  };

  function put(v, x, z) { at[v * 3] = x; at[v * 3 + 2] = z; }
  /** Lamplight on vertex `v`: the deck so much brighter, and so much light of its own in the air over it. */
  function shine(v, lift, haze) {
    lampLight(haze, glow, v * 4);
    glow[v * 4 + 3] = 1 + lift;
  }
  /** Fire on vertex `v`. The hearth's molten texture streams through it, drawn out along the way it burns. */
  function burn(v, heat, smoke, age) {
    fireLight(heat, glow, v * 4);
    glow[v * 4 + 3] = (1 + 0.8 * heat) * (1 - smoke);
    grain[v * 2] = 9 + (at[v * 3] - FUEL.x) / 190 + 0.9 * age;
    grain[v * 2 + 1] = at[v * 3 + 2] / 62;
  }
  function clear(first, end) {
    for (let v = first; v < end; v++) {
      glow[v * 4] = glow[v * 4 + 1] = glow[v * 4 + 2] = 0;
      glow[v * 4 + 3] = 1;
    }
  }
}
