// Black ice below the flight lane. All marks live in room space, independent of the
// floating origin. The surface and the convoy each cost one draw.
import * as THREE from 'three';
import { glacierMaterial, isGlacier, pressureRidges } from './cryoGlacier.js';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { CRYO_HALF_X, CRYO_HALF_Z } from '../../data/cryoLevel.js';
import { RIB_FACES, RIB_TENTHS } from './convoyRib.generated.js';

export const ICE_CEILING_Y = -70;
const TAU = 2 * Math.PI;
const FADE_PER_S = 20; // a fresh score takes about 13 s to go: longer than the throw that made it
const FADE_BANDS = 8;

// These two kits are fitted from their feet. Seat the bergs in the shelf
// and put the wrecks' centre sections astride the flight plane. Keep every
// authored contact footprint, yaw and navigable gap in XZ.
export function seatedCryoProps(setpieces) {
  return setpieces.map(piece => {
    if (piece.toys?.[0]?.spaceStructure !== 'rim') return piece;
    const p = piece.prop;
    const a = Math.sin(p.x * 0.038 + p.z * 0.029);
    const b = Math.cos(p.x * 0.007 - p.z * 0.022);
    if (p.file === 'place_rock_ice_monolith') {
      const y = ICE_CEILING_Y - 52 + 44 * b;
      const height = p.fit * (1.02 + 0.27 * a);
      return { ...piece, prop: { ...p, y, height } };
    }
    if (p.file === 'place_dead_hulk') return { ...piece, prop: { ...p, y: -28 + 10 * a } };
    return piece;
  });
}

function sequence(seed) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

// One tile. R is the sun-facing lip, G the fractured wall, B fine bubbles and
// scratches, A the local grain. Rasterize once, including branches over the seam.
function pressureMap() {
  const n = 1024, rand = sequence(807);
  const data = new Uint8Array(n * n * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = rand() * 255;
  function split(x, z, X, Z, strength) {
    const dx = X - x, dz = Z - z, len = Math.hypot(dx, dz);
    if (len > 7) {
      const t = 0.39 + rand() * 0.22, bend = (rand() - 0.5) * 0.17;
      const a = x + dx * t - dz * bend, b = z + dz * t + dx * bend;
      split(x, z, a, b, strength);
      split(a, b, X, Z, strength);
      if (len > 45 && rand() < 0.36 && strength > 0.14) {
        const side = rand() < 0.5 ? -0.38 : 0.38;
        split(a, b, a + dx * 0.28 - dz * side, b + dz * 0.28 + dx * side, strength * 0.38);
      }
      return;
    }
    const light = 0.14 + 0.86 * Math.abs(dx * 0.64 - dz * 0.77) / len;
    const shine = Math.min(1, strength * light * (0.55 + 0.55 * rand()));
    for (let j = Math.floor(z) - 9; j <= z + 9; j++) {
      for (let i = Math.floor(x) - 9; i <= x + 9; i++) {
        const t = Math.min(1, Math.max(0, ((i - x) * dx + (j - z) * dz) / (len * len)));
        const u = i - x - dx * t, v = j - z - dz * t;
        const k = ((i & 1023) + (j & 1023) * n) * 4;
        const d = Math.sqrt(u * u + v * v);
        if (d < 1.25) data[k] = Math.max(data[k], 228 * shine * (1.25 - d) * (u + v < 0 ? 0.42 : 0.86));
        if (d < 3) data[k + 1] = Math.max(data[k + 1], 78 * strength * (3 - d));
      }
    }
  }
  // Two major faults frame the gap over the broken keel.
  split(0, 860, 298, 411, 0.95);
  split(298, 411, 223, 0, 0.79);
  split(298, 411, 223, 1024, 0.34);
  split(298, 411, 570, 232, 0.37);
  split(665, 643, 1024, 860, 1.08);
  split(665, 643, 754, 0, 0.91);
  split(665, 643, 223, 1024, 0.72);
  split(665, 643, 754, 1024, 0.53);
  for (let i = 0; i < 48; i++) {
    const x = rand() * n, z = rand() * n;
    split(x, z, x + 280 * rand(), z - 160 * rand(), 0.03 + rand() * 0.09);
  }
  for (let i = 0; i < 390; i++) {
    const x = rand() * n, z = rand() * n, r = 1 + rand() ** 5 * 3;
    for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) {
      const d = Math.abs(Math.sqrt(j*j + k*k) - r);
      if (d < 0.8) data[(((x+j)&1023) + ((z+k)&1023)*n)*4+2] = (0.8-d) * (j+k > 0 ? 182 : 36);
    }
  }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

// The pressure shell has peeled off the frame. Its pierced bulkheads curl
// outwards around a cold, once occupied passage. Build once, in one mesh.
// Shallow scattering above the buried lamps and the growth in the torn keel.
// Only a few dozen texels around each source are touched, once at room build.
// Two bytes per texel. The light stays on the ice as the camera looks past it.
const POOL_WIDTH = 384, POOL_HEIGHT = 256, POOL_SPACING = 12;
function convoyPools() {
  const data = new Uint8Array(POOL_WIDTH * POOL_HEIGHT * 2);
  const map = new THREE.DataTexture(data, POOL_WIDTH, POOL_HEIGHT, THREE.RGFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  function add(p, size, lane) {
    const cx = p.x / POOL_SPACING + (POOL_WIDTH - 1) / 2;
    const cz = p.z / POOL_SPACING + (POOL_HEIGHT - 1) / 2;
    const r = size / POOL_SPACING, fall = 1 / (r * r);
    const strength = 255 * Math.exp((p.y - ICE_CEILING_Y + 55) * 0.006);
    for (let z = Math.max(0, Math.ceil(cz - r)); z <= Math.min(cz + r, POOL_HEIGHT - 1); z++) {
      for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(cx + r, POOL_WIDTH - 1); x++) {
        const t = Math.max(0, 1 - ((x - cx) ** 2 + (z - cz) ** 2) * fall);
        const i = 2 * (z * POOL_WIDTH + x) + lane;
        data[i] = Math.min(255, data[i] + Math.round(strength * t * t * t));
      }
    }
  }
  return { map, add };
}

function convoyGeometry(pools) {
  const rand = sequence(421), box = new THREE.BoxGeometry();
  const positions = [], colors = [], indices = [];
  const p = new THREE.Vector3(), dimensions = new THREE.Vector3(), m = new THREE.Matrix4(), ship = new THREE.Matrix4();
  const rot = new THREE.Quaternion(), angles = new THREE.Euler();
  // Colour lanes: steel value, deadlight emission (- for the alien growth),
  // light reaching a surface from the ruptured ship's passage.
  // Every camera sees this submerged convoy through the ceiling. On level
  // plates the -Y quad can never face the pilot. A bent rib or a capsized
  // container keeps its underside. Box faces have private vertices.
  const bottom = box.groups[3].start;
  const bottomVertex = box.index.getX(bottom);
  function plate(x, y, z, w, h, d, albedo, roll = 0, pitch = 0, lamp = 0, spill = 0, yaw = 0) {
    const flat = !roll && !pitch;
    rot.setFromEuler(angles.set(roll, yaw, pitch));
    m.compose(p.set(x, y, z), rot, dimensions.set(w, h, d)).premultiply(ship);
    const base = positions.length / 3;
    for (let i = 0; i < box.attributes.position.count; i++) {
      if (flat && i >= bottomVertex && i < bottomVertex + 4) continue;
      p.fromBufferAttribute(box.attributes.position, i).applyMatrix4(m);
      positions.push(p.x, p.y, p.z);
      colors.push(albedo, lamp, spill);
    }
    for (let i = 0; i < box.index.count; i++) {
      if (flat && i >= bottom && i < bottom + 6) continue;
      const index = box.index.getX(i);
      indices.push(base + index - (flat && index > bottomVertex ? 4 : 0));
    }
  }
  function rib(u, side, length, tilt, tear, gauge, spill) {
    const base = positions.length / 3;
    const value = 0.48 + 0.35 * rand();
    const a = Math.cos(tilt), b = Math.sin(tilt);
    for (let i = 0; i < RIB_TENTHS.length; i += 3) {
      const y = RIB_TENTHS[i + 1] * 0.1;
      const reach = Math.max(0, y / 38);
      const z = -RIB_TENTHS[i + 2] * 0.1 + tear * reach * reach;
      // Rotate the opposite half through half a turn so both faces wind
      // the same way. Twist the cut ends, leave the keel seated.
      const x = u - side * RIB_TENTHS[i] * 0.1 * gauge + b * (y + 34);
      p.set(x, (y + 34) * a * length - 34, side * z).applyMatrix4(ship);
      positions.push(p.x, p.y, p.z);
      colors.push(value + 0.24 * reach, 0, spill * (0.65 + 0.35 * reach));
    }
    for (const index of RIB_FACES) indices.push(base + index);
  }
  // Irregular, swept glass needles. The neck darkens where it meets the
  // hull, the living centre glows and a last fine point catches the light.
  function bloom(x, z, height, width, side) {
    const base = positions.length / 3;
    const dx = (rand() - 0.45) * height, dz = side * (rand() - 0.28) * height;
    function vertex(t, a, b, glow) {
      p.set(x + dx * t + a * width, -26 + t * height, z + dz * t + b * width).applyMatrix4(ship);
      positions.push(p.x, p.y, p.z);
      colors.push(0.3, -width * glow, -t);
    }
    vertex(0, 0, 0, 0);
    vertex(0.62, 1, 0, 0.18);
    vertex(0.73, 0, 1, 0.28);
    vertex(0.61, -1, 0, 0.12);
    vertex(0.66, 0, -1, 0.44);
    vertex(1, 0, 0, 0.95);
    for (let i = 0; i < 4; ++i) {
      const a = base + i + 1, b = base + (i + 1) % 4 + 1;
      indices.push(base, a, b, base + 5, b, a);
    }
  }
  function freighter(x, y, z, yaw, size, loss) {
    const engine = loss === 'launch';
    ship.makeRotationY(yaw).scale(p.setScalar(size)).setPosition(x, y, z);
    plate(15, -32, 0, 318, 9, 31, 0.26);
    for (const side of [-1, 1]) {
      plate(28, -5, side * 39, 237, 8, 6, 0.24);
      plate(30, 0, side * 39, 240, 1, 3, 0.9);
      plate(14, -26, side * 12, 286, 2, 2, 0.7);
      for (let i = 0; i < 11; i++) {
        if (rand() < 0.24) continue;
        const metal = 0.26 + rand() * 0.36;
        if (loss === 'peeled' && side > 0 && i < 8) continue;
        plate(-77 + i * 22, -1, side * 45, 21, 4, 12, metal, side * 0.18);
        plate(-85 + i * 22, 2, side * 43, 1.8, 1.3, 2, 1);
      }
    }
    for (let bay = 0; bay < 12; bay++) {
      const heavy = bay === 7 || bay === 10 || bay === 11;
      const u = bay * 24 - 98;
      const breach = Math.max(0, 1 - Math.abs(bay - 4.5) / 3.5);
      const light = Math.max(0, 1 - Math.min(Math.abs(bay - 1), Math.abs(bay - 8)) * 0.45);
      const algae = breach * breach;
      for (const side of [-1, 1]) {
        if (side === -1 && bay === 5) continue;
        rib(u, side, 1 - breach * rand() * 0.37, (rand() - 0.45) * (0.13 + breach * 0.5),
          breach * (16 + rand() * 26), heavy ? 2.5 : 1.2, light - algae);
        if (bay === 11) continue;
        plate(u + 12, -20, side * 28, 22.8, 2, 22, 0.28 + rand() * 0.22, side * 0.69, 0, 0, light - algae);
        // A few shreds of the top plating still attached to the ribs.
        if (bay > 8 || (breach < 0.6 && rand() > 0.46)) {
          const peeled = loss === 'peeled' && side > 0;
          plate(u + 12, peeled ? 12 : 19, side * (peeled ? 45 : 31), 21, 1.3, 26, 0.38,
            side * (peeled ? -0.56 : 0.95), 0, 0, light);
          plate(u + 11, peeled ? 19 : 29, side * (peeled ? 55 : 23), 20, 1.8, 3, 1.12, side * 0.42);
        }
        if (light === 1) {
          // One side of the after passage has torn away completely.
          if (bay === 8 && side === 1) continue;
          plate(u + 3, 23, side * 35, 2, 2, 15, 0.8, side * 0.38, 0, 1.4);
          pools.add(p.set(u + 3, 23, side * 35).applyMatrix4(ship), 63 * size, 0);
        }
        if (algae > 0.1) {
          // Branches grow from the broken keel. Dimmer small tips trail
          // the larger nodes in the same slow pulse as the reflected light.
          for (let n = 0; n < 7; n++) {
            const h = 6 + (14 + 58 * rand()) * algae;
            const tip = 0.75 + 2.2 * rand();
            const x = u + rand() * 20, z = side * (5 + 14 * rand());
            bloom(x, z, h, tip, side);
          }
          pools.add(p.set(u + 10, -16 + algae * 42, side * 14).applyMatrix4(ship), 65 * size * algae, 1);
        }
      }
      if (bay < 11) plate(u + 12, -26, 0, 22.8, 1, 18, 0.22, 0, 0, 0, light - algae);
    }
    plate(-118, 0, 0, 52, 28, 48, 0.2);
    plate(-125, 19, 0, 18, 14, 60, 0.43);
    plate(-121, 27, 0, 5, 2, 54, 0.82);
    if (loss === 'mast') {
      // Folded over the wheelhouse. The broken yard drags under the ice.
      plate(-124, 29, -24, 5, 56, 5, 0.75, -1.43);
      plate(-124, 32, -47, 43, 3, 6, 0.97, 0, -0.08);
      plate(-118, 27, -15, 3, 37, 3, 0.5, -1.39, 0.38);
    } else if (loss === 'trawler') {
      // The two net booms are still locked open against the broken stern.
      for (const side of [-1, 1]) {
        plate(-126, 18, side * 49, 8, 8, 84, 0.72, side * 0.24);
        plate(-126, 9, side * 84, 36, 11, 10, 0.42);
        plate(-126, 15, side * 84, 25, 2, 8, 0.95);
      }
    } else {
      plate(-124, 40, 0, 3, 34, 3, 0.75);
      plate(-122, 44, 0, 2, 2, 37, 0.95);
      plate(-107, 28, 0, 2, 44, 2, 0.5, 0, 0.82);
    }
    for (let i = 0; i < (engine ? 3 : 6); i++) {
      for (const side of [-1, 1]) {
        if (side < 0 && rand() < 0.46) continue;
        const u = -169 - i * 37, v = i * 1.8, w = side * (10 + rand()*4);
        const paint = 0.28 + rand()*0.2;
        // Consume the same stream even for lost bays. Each wreck keeps
        // its own broken ribs, growth and the pools frozen above it.
        if (loss === 'sheared' && i >= (side > 0 ? 2 : 1)) continue;
        // The two rows follow concentric tracks. Set each box tangent
        // to its track so the outside pair can't cut through the inside.
        const angle = loss === 'jackknife' ? Math.max(0, i - 1) * 0.22 : 0;
        const c = Math.cos(angle), s = Math.sin(angle), radius = 37 / 0.22;
        const cx = angle ? -206 - (radius - w) * s : u;
        const cz = angle ? radius - (radius - w) * c : w;
        plate(cx, v, cz, 32, 12, 15, paint, 0, 0, 0, 0, angle);
        for (let k = -1; k <= 1; k++) {
          plate(cx + k * 14 * c, v, cz - k * 14 * s, 1.5, 13, 16,
            k ? 0.72 : 0.18, 0, 0, 0, 0, angle);
        }
      }
    }
    if (engine) plate(-264, 7, 11, 2.0, 2.5, 2.5, -1);
  }
  freighter(-823, -148, 574, 0.54, 1, 'launch');
  freighter(2, -183, 76, 0.65, 1.45, 'jackknife');
  freighter(-535, -205, -275, 1.36, 1.05, 'mast');
  freighter(724, -158, 242, 0.92, 0.82, 'sheared');
  freighter(1200, -241, -500, 0.64, 1.64, 'peeled');
  freighter(-1320, -252, -640, 0.78, 1.35, 'trawler');
  box.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// One byte per texel, max-composited so the swarm can't paint the shelf white.
// Track previous positions by numeric entity slot. A collision or a reused id
// drops a segment instead of joining two different bodies across the room.
function frostHistory(center) {
  const width = CRYO_HALF_X / 2, height = CRYO_HALF_Z / 2, pixels = new Uint8Array(width * height);
  const map = new THREE.DataTexture(pixels, width, height, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const tracks = Array.from({ length: 2048 }, () => ({ id: null, generation: 0, x: 0, z: 0, frame: -1, load: 0 }));
  let frame = 0, elapsed = 0, remaining = 0, band = 0, owed = 0, fade = 0;
  const bandSize = pixels.length / FADE_BANDS;
  function stroke(x, z, X, Z, level, end = level) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(X-x), Math.abs(Z-z)) / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = (x + (X-x)*t + CRYO_HALF_X) / 4 - 0.5;
      const v = (z + (Z-z)*t + CRYO_HALF_Z) / 4 - 0.5;
      const a = Math.round(u), b = Math.round(v);
      if (a < 1 || a >= width-1 || b < 1 || b >= height-1) continue;
      for (let j = b-1; j <= b+1; j++) for (let k = a-1; k <= a+1; k++) {
        const index = k + j * width;
        const falloff = Math.max(0, 1 - 0.46 * ((u-k)*(u-k) + (v-j)*(v-j)));
        pixels[index] = Math.max(pixels[index], (level + (end-level)*t) * falloff * (0.55 + falloff * 0.45));
      }
    }
    remaining = 255 + 2 * FADE_PER_S; // the band it lands in may have just been faded
  }
  return {
    map,
    release(body) {
      if (!body?.pos) return;
      const slot = tracks[body.id & 2047];
      slot.id = body.id;
      slot.generation = body.occupantGeneration;
      slot.x = body.pos.x - center.x;
      slot.z = body.pos.z - center.z;
      slot.frame = frame;
      slot.load = 8;
    },
    shatter({ pos, count }) {
      if (!pos || !(count >= 0)) return;
      const x = pos.x - center.x, z = pos.z - center.z;
      if (!Number.isFinite(x + z)) return;
      const turn = x * 0.1 + z * 0.3;
      for (let i = 0; i < 12; i++) {
        const a = turn + i * TAU/12 + 0.17*Math.sin(i*71);
        const r = 39 + 27*Math.cos(i*23 + turn);
        const u = x + Math.cos(a)*r, v = z + Math.sin(a)*r;
        stroke(x, z, u, v, 255, 122);
        stroke(u, v, u + Math.cos(a+0.34)*r*0.46, v + Math.sin(a+0.34)*r*0.46, 133, 12);
        if (i%2) stroke(u, v, u + Math.cos(a-0.72)*19, v + Math.sin(a-0.72)*19, 112, 0);
      }
      map.needsUpdate = true;
    },
    advance(dt, rows, reduced) {
      elapsed += dt;
      if (elapsed < 1/24) return;
      if (remaining > 0) {
        // Fade one band of the map a step. The whole map at once cost 2 to 3.5 ms in one frame.
        if (band === 0) { fade = Math.round(owed * FADE_PER_S); owed = 0; }
        owed += elapsed;
        for (let i = band * bandSize, end = i + bandSize; i < end; i++) {
          if (pixels[i]) pixels[i] = Math.max(0, pixels[i] - fade);
        }
        band = (band + 1) % FADE_BANDS;
        if (band === 0) remaining -= fade;
        map.needsUpdate = true;
      }
      for (let i = 0; i < rows?.length; i++) {
        const body = rows[i];
        if (!body?.pos || body.alive === false) continue;
        const slot = tracks[body.id & 2047];
        const known = slot.frame === frame && slot.id === body.id && slot.generation === body.occupantGeneration;
        if (!known) slot.load = 0;
        if (!slot.load && body.type !== 'ship' && body.type !== 'drone' && body.type !== 'freighter') continue;
        const x = body.pos.x - center.x, z = body.pos.z - center.z;
        if (known) {
          const d = (x-slot.x)**2 + (z-slot.z)**2;
          if (d > (elapsed*24)**2 && d < 320*320) {
            stroke(slot.x, slot.z, x, z, slot.load ? 255 : reduced ? 23 : body._isPlayer ? 64 : 33);
            map.needsUpdate = true;
          }
        }
        slot.x = x;
        slot.z = z;
        slot.frame = frame + 1;
        slot.id = body.id;
        slot.generation = body.occupantGeneration;
        slot.load = Math.max(0, slot.load - elapsed);
      }
      elapsed = 0;
      frame++;
    },
  };
}

function convoyMaterial(map) {
  return new THREE.ShaderMaterial({
    // The shared flight effect strips Three's vertexColors define. Declare
    // the mesh attribute here so the standalone and combined programs agree.
    name: 'SF_Cryo_Convoy', fog: false, toneMapped: false,
    uniforms: { uPressure: { value: map }, uFloorY: { value: ICE_CEILING_Y }, uVigil: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec3 color;
      uniform float uFloorY, uVigil;
      varying vec3 vRoom;
      varying vec3 vSteel;
      void main() {
        vRoom = position;
        vec3 key = normalize(vec3(0.70, 0.42, 0.58));
        float lit = max(0.0, dot(normal, key));
        float depth = exp((position.y - uFloorY + 20.0) * 0.008);
        float pulse = 0.78 + 0.22 * sin(uVigil * 1.55 + position.x * 0.052 + position.z * 0.018);
        vec3 cold = vec3(0.49, 0.94, 1.0);
        vec3 spores = mix(vec3(0.052, 0.6, 1.0), vec3(0.43, 0.14, 1.0), 0.5 + 0.5 * sin(position.x * 0.15)) * pulse;
        vec3 spill = cold * max(color.b, 0.0) + spores * max(-color.b, 0.0);
        vSteel = color.r * depth * (vec3(0.21, 0.50, 0.61) * (0.13 + lit * lit * 2.05)
          + spill * (0.34 + max(0.0, normal.y) * 1.25));
        vSteel += depth * (cold * max(color.g, 0.0) * 6.1 + spores * max(-color.g, 0.0) * 3.7);
        if (color.r < 0.0) vSteel = vec3(5.2, 0.92, 0.05);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPressure;
      varying vec3 vRoom;
      varying vec3 vSteel;
      void main() {
        vec2 p = vRoom.xz + vec2(0.71, -0.8) * vRoom.y;
        float grain = texture2D(uPressure, p / 420.0).a;
        gl_FragColor = vec4(vSteel * (0.52 + grain * 1.12), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// A haze bank in front of the far rim, in the same draw as the ice. The
// windward edge recedes as we fly into it. No screen pass or depth copy.
function shelfGeometry() {
  const verts = [-3000, 0, -2500, -3000, 0, 2500, 3000, 0, -2500, 3000, 0, 2500];
  const uv = [0, 0, 0, 0, 0, 0, 0, 0];
  const indices = [0, 1, 2, 1, 3, 2];
  const count = 96;
  for (let layer = 0; layer < 2; layer++) {
    const radius = layer ? 0.69 : 0.86;
    const offset = verts.length / 3;
    for (let i = 0; i <= count; i++) {
      const a = TAU * i / count;
      const x = Math.cos(a) * CRYO_HALF_X * radius;
      const z = Math.sin(a) * CRYO_HALF_Z * radius;
      const drift = 95 * Math.cos(5 * a + layer) + 48 * Math.sin(13 * a - 1);
      const h = layer ? 260 : 442;
      verts.push(x, -h + drift * 0.44, z, x, h + drift, z);
      uv.push(layer + 1, -1, layer + 1, 1);
      if (i) {
        const j = offset + i * 2;
        indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function iceMaterial(pressure, frost, pools, level) {
  const island = site => new THREE.Vector3(site?.x, site?.z, site?.warmRadius);
  return new THREE.ShaderMaterial({
    name: 'SF_Cryo_Ice', fog: false, toneMapped: false, transparent: true, depthWrite: false,
    uniforms: {
      uPressure: { value: pressure }, uFossil: { value: pressure }, uFrost: { value: frost }, uPools: { value: pools },
      uFloorY: { value: ICE_CEILING_Y }, uFrostGain: { value: 1 }, uDepth: { value: 1 },
      uLiner: { value: island(level?.islands.liner) },
      uReactor: { value: island(level?.islands.reactor) },
      uCathedral: { value: island(level?.islands.cathedral) },
    },
    vertexShader: /* glsl */`
      varying vec2 vShelf;
      varying vec3 vRay;
      varying vec3 vMist;
      void main() {
        vShelf = position.xz;
        vRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        float pitch = abs(viewMatrix[1][2]);
        vMist = vec3(uv, smoothstep(320.0, 1430.0, length(vRay.xz)) * (1.0 - smoothstep(0.24, 0.61, pitch)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        if (uv.x > 0.5 && pitch >= 0.61) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPressure, uFrost, uPools, uFossil;
      uniform vec3 uLiner, uReactor, uCathedral;
      uniform float uFrostGain, uDepth, uFloorY;
      varying vec2 vShelf;
      varying vec3 vRay;
      varying vec3 vMist;
      float shore(vec3 island, vec2 p) { return length(p - island.xy) - island.z; }
      void main() {
        if (vMist.x > 0.5) {
          // Two depths of blowing spindrift. Sample the existing grain far
          // enough apart for banks and wisps to move in parallax on a turn.
          vec2 wind = 0.000019 * vShelf + vec2(vMist.y * 0.0037, vMist.y * 0.0051);
          float bank = texture2D(uPressure, wind + 0.25 * vMist.x).a;
          float wisp = texture2D(uPressure, wind * vec2(4.1, 3.4) + 0.0009 * bank).a;
          float d = abs(vMist.y - 0.16 + 0.16 * (bank - 0.5));
          float cloud = (1.0 - smoothstep(0.06, 0.81, d)) * vMist.z;
          vec3 air = mix(vec3(0.004, 0.016, 0.034), vec3(0.023, 0.082, 0.117), bank * (0.49 + 0.51 * wisp));
          gl_FragColor = vec4(air, cloud * (vMist.x < 1.5 ? 0.67 : 0.38));
          #include <colorspace_fragment>
          return;
        }
        vec2 uv = (vShelf - vec2(-811.0, 546.0)) / 706.0 + 0.5;
        vec2 parallax = (vRay.xz / max(-vRay.y, 1.0)) * (0.007 * uDepth);
        vec4 glass = texture2D(uPressure, uv);
        vec4 middle = texture2D(uPressure, uv + parallax);
        vec4 deep = texture2D(uPressure, uv + parallax * 2.6);
        vec4 grit = texture2D(uPressure, uv.yx * 2.73);
        // Project the flight plane onto the shelf: scars meet their bodies even
        // at the far corners of the camera, at any zoom.
        vec2 p = vShelf - vRay.xz * (-uFloorY / max(-vRay.y, 1.0));
        vec2 f = p / vec2(${CRYO_HALF_X * 2}.0, ${CRYO_HALF_Z * 2}.0) + 0.5;
        float frost = texture2D(uFrost, f).r;
        float edge = min(shore(uCathedral,p), min(shore(uReactor,p), shore(uLiner,p)));
        float wet = 1.0 - smoothstep(-46.0, 4.0, edge + (deep.a - 0.5)*17.0);
        vec3 slab = texture2D(uFossil, vShelf*vec2(.0035,.0033) + parallax*.43).rgb;
        float grain = 0.21 + grit.a*.58 + glass.a*.31 + slab.g*3.1;
        float lip = glass.r * glass.r * (1.4 + glass.a) + grit.r * 0.038;
        float wall = glass.g + middle.g * 0.34 + deep.g * 0.14;
        vec3 ice = vec3(0.0014,0.0047,0.0062) * grain;
        ice += vec3(0.006,0.021,0.024) * (wall * grain + glass.b);
        ice += vec3(0.48,0.67,0.62) * lip * (1.0 - wet*0.75);
        ice += vec3(0.014,0.006,0.001) * wet * (0.16 + wall);
        ice += slab * (.092+.43*wall) * (1.-wet*.43);
        // Pale frost, with a bright cut down the middle while the score is fresh.
        ice += (vec3(0.21,0.31,0.32) * frost * frost * grain + vec3(0.42,0.56,0.55) * pow(frost, 9.0)) * uFrostGain;
        // The cold star is low on one side: its light rakes the shelf and catches in the cracks.
        float glare = max(0.0, dot(normalize(vRay * vec3(1.0, -1.0, 1.0)), vec3(0.70, 0.42, 0.58)));
        ice += vec3(0.034,0.058,0.055) * pow(glare, 14.0) * (0.24 * grain * grain + wall * 4.0 + lip * 6.0) * (1.0 - wet*0.6);
        vec2 fault = abs(fract(vShelf.yy * vec2(0.003, 0.014)) - 0.5);
        float shelf = vShelf.x + 2004.0 + dot(fault, vec2(224.0, 46.0)) + 10.0*wall + 4.0*grain;
        ice += vec3(0.014,0.046,0.041) * grain * (1.0 - smoothstep(0.0, 14.0, abs(shelf)));
        float opacity = smoothstep(-4.0, 1.0, shelf);
        vec2 pools = texture2D(uPools, vShelf / vec2(${POOL_WIDTH * POOL_SPACING}.0, ${POOL_HEIGHT * POOL_SPACING}.0) + 0.5).rg;
        ice += (vec3(0.032,0.11,0.14) * pools.r + vec3(0.016,0.012,0.13) * pools.g)
          * (grain * 0.52 + wall * 3.0 + lip * 4.0);
        // Skimming the ice, a bank of ground haze hides the far edge of
        // the shelf. At steep angles look straight through to the wrecks.
        float incidence = abs(vRay.y) * inversesqrt(max(1.0, dot(vRay, vRay)));
        float glancing = 1.0 - smoothstep(0.03, 0.57, incidence);
        ice += vec3(0.015,0.055,0.085) * glancing * (0.24 + wall * 2.6 + lip * 3.0 + glass.a * 0.22);
        opacity *= smoothstep(0.018, 0.145, incidence);
        // Heat thins the ice. Let the ribs show through the melt, with
        // bubbles and the bright lips of faults remaining on top.
        gl_FragColor = vec4(ice, opacity * min(0.98, 0.85 - wet * 0.13 + 0.18 * (lip + glass.b)));
        #include <colorspace_fragment>
      }`,
  });
}

export function mountCryoIce(ctx, level, center, lamp) {
  const pressure = ctx.own(pressureMap());
  // The collision and staging data still own the yaw, extent and approach
  // gaps. The angular pressure ridges occupy the old round monolith draw.
  const pieces = seatedCryoProps(level.setpieces || []);
  const rim = pressureRidges(pieces);
  let facets = null;
  if (rim) {
    facets = ctx.own(glacierMaterial(pressure,lamp));
    const ridges = new THREE.Mesh(ctx.own(rim),facets);
    ridges.name = facets.name;
    ctx.root.add(ridges);
  }
  const frost = frostHistory(center);
  ctx.own(frost.map);
  const pools = convoyPools();
  const hulls = new THREE.Mesh(ctx.own(convoyGeometry(pools)), ctx.own(convoyMaterial(pressure)));
  hulls.name = 'cryo-convoy';
  const material = ctx.own(iceMaterial(pressure, frost.map, ctx.own(pools.map), level));
  const ready = ctx.loadSurface('assets/background/cryo-pressure.webp',4).then(map=>{
    if(!map) return;
    map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
    material.uniforms.uFossil.value=map;
    if(facets) facets.uniforms.uFossil.value=map;
  });
  const sheet = new THREE.Mesh(ctx.own(shelfGeometry()), material);
  sheet.position.y = ICE_CEILING_Y;
  sheet.name = 'cryo-ice';
  sheet.renderOrder = -100;
  ctx.root.add(hulls, sheet);
  return {
    ready, otherPieces: pieces.filter(piece=>!isGlacier(piece)),
    release: frost.release,
    shatter: frost.shatter,
    frame(dt, options) {
      if (!options.motionReduce && !options.flashReduce && dt > 0) hulls.material.uniforms.uVigil.value += dt;
      material.uniforms.uFrostGain.value = options.flashReduce ? 0.6 : 1;
      material.uniforms.uDepth.value = options.motionReduce ? 0.4 : 1;
      if (facets) facets.uniforms.uBowGain.value = (lamp?.intensity||0)/LOOK_HEADLIGHT.intensity;
      frost.advance(dt, options.entities, options.motionReduce);
    },
  };
}

export function addCryoIcePrecompile(add) {
  const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const box = new THREE.BoxGeometry();
  box.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72), 3));
  const ridge = box.clone();
  add('SF_Precompile_CryoRidge', ridge, glacierMaterial(tex));
  add('SF_Precompile_CryoConvoy', box, convoyMaterial(tex));
  add('SF_Precompile_CryoIce', new THREE.PlaneGeometry(), iceMaterial(tex, tex, tex));
}
