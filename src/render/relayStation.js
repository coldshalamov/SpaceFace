// Independent vacuum yards. A fixed deck carries the spindle and six pierced
// drive shoes. Both habitation drums rotate about their own bearings.
// Sculta and the lofts below share the same thousandths-of-radius workshop grid.
import * as THREE from 'three';
import { ANISOTROPY_MAX } from './canvasTextureStore.js';
import { createKitSurfaceBatch } from './kitSurfaceBatch.js';
import { shoe } from './relayBrace.generated.js';

const TAU = Math.PI * 2;
const WEB = 0x465565, CINDER = 0x202a37, SLIT = 0x111722, ALLOY = 0x9aa8ad;
const EDGE = 0xd5d6c6, OXIDE = 0x945237, SIGNAL = 0xf0a434, BONE = 0xe2d4af;
const batch = () => createKitSurfaceBatch({ units: .001 });
const around = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];

// Eight pieces of neutral stock share one sampler across every paint shop.
// The lip and the vertical seams have contact shading. The broad panels
// between them are left quiet for moving specular highlights and stencils.
const INSET = 0, SHIELD = 1, LOUVRE = 2, CLAMP = 3;
const STRAKE = 4, DOOR = 5, SPINDLE = 6, SMOOTH = 7;

export const YARD_TRIM = Object.freeze({ INSET, SHIELD, LOUVRE, CLAMP, STRAKE, DOOR, SPINDLE, SMOOTH });

export function plated() {
  const out = batch(), uv = [];
  function stamp(tile, x, y) {
    // Two-pixel gutters around each print keep the first mips inside its cut.
    uv.push((128 * (tile & 1) + 2 + 124 * x) / 256, 1 - (64 * (tile >> 1) + 2 + 60 * y) / 256);
  }
  return {
    ...out,
    stamp,
    face(points, ink, gain, tile = SMOOTH) {
      out.face(points, ink, gain);
      for (let j = 0; j < points.length; j++) {
        if (!Number.isInteger(tile) || tile === SMOOTH || points.length !== 4) stamp(SMOOTH, .39, .42);
        else stamp(tile, j === 0 || j === 3 ? 0 : 1, j < 2 ? 0 : 1);
      }
    },
    box(center, size, ink) {
      out.box(center, size, ink);
      for (let i = 0; i < 24; i++) stamp(SMOOTH, .39, .42);
    },
    finish() {
      const geo = out.finish();
      geo.setAttribute('uv', new THREE.Uint16BufferAttribute(uv.map(n => Math.round(n * 65535)), 2, true));
      return geo;
    },
  };
}

export function yardMetalStock() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const black = '#242934', dull = '#626466', worn = '#e7e2d8', bright = '#fffaf0';
  const fill = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  function flange(x, y, w, h) {
    fill(black, x, y, w, h);
    fill('#93979b', x+2, y+2, w-4, h-3);
    fill(worn, x+3, y+2, w-6, h-6);
    fill(bright, x+3, y+1, w-6, 1);
    for (const a of [x+5, x+w-8]) for (const b of [y+4, y+h-9]) {
      fill(dull, a, b, 3, 4);
      fill(bright, a, b+3, 3, 1);
    }
  }
  fill(black, 0, 0, 256, 256);
  for (let tile = 0; tile < 8; tile++) {
    ctx.save();
    ctx.translate(128 * (tile & 1), 64 * (tile >> 1));
    const shell = ctx.createLinearGradient(0, 0, 0, 64);
    for (const [stop, color] of [[0,'#8b8982'],[.08,'#f7f4ee'],[.34,'#fff'],[.76,'#d6d8da'],[1,'#737986']]) {
      shell.addColorStop(stop, color);
    }
    fill(shell, 2, 2, 124, 60);
    if (tile === INSET) {
      flange(8, 11, 69, 41);
      fill(dull, 73, 3, 2, 58);
      for (let i = 0; i < 4; i++) {
        fill(black, 87, 12 + i * 9, 30, 5);
        fill(bright, 87, 17 + i * 9, 30, 1);
      }
    } else if (tile === SHIELD) {
      fill(dull, 85, 1, 2, 61);
      fill('#b5b5b1', 87, 6, 37, 54);
      fill(bright, 87, 8, 37, 1);
      fill(black, 17, 44, 23, 3);
      fill(dull, 17, 49, 38, 2);
      for (let i = 0; i < 4; i++) fill('#353534', 94 + 6*i, 40, 4, 17);
    } else if (tile === LOUVRE) {
      fill(black, 6, 7, 116, 47);
      for (let k = 0; k < 13; k++) {
        fill(dull, 9 + k*8.3, 10, 5, 41);
        fill(worn, 10 + k*8.3, 10, 2, 32);
      }
      fill('#282e39', 58, 6, 6, 49);
    } else if (tile === CLAMP) {
      flange(9, 0, 36, 65); flange(82, 0, 36, 65);
      fill(black, 48, 6, 31, 53);
      for (let k = 0; k < 3; k++) {
        fill('#806b55', 50 + k * 10, 5, 7, 54);
        fill(bright, 51 + k * 10, 5, 2, 49);
      }
      for (const y of [15, 43]) fill('#79808b', 42, y, 42, 5);
    } else if (tile === STRAKE) {
      fill(black, 0, 31, 128, 12);
      fill('#939493', 0, 33, 111, 3);
      fill(bright, 0, 45, 128, 3);
      for (const x of [9, 110]) fill('#5c5d60', x, 8, 6, 49);
    } else if (tile === DOOR) {
      flange(5, 3, 66, 56);
      fill(dull, 17, 17, 43, 26); fill('#3b404c', 21, 20, 36, 20);
      fill('#a88964', 24, 24, 31, 12);
      for (let i = 0; i < 9; i++) fill(black, 79 + 4.7 * i, 13, 2, i % 2 ? 8 : 13);
      fill(dull, 79, 48, 35, 5);
    } else if (tile === SPINDLE) {
      for (const x of [6, 115]) fill(black, x, 1, 5, 62);
      for (const y of [13, 19, 24]) {
        fill('#676c71', 11, y, 104, 3);
        fill(bright, 10, y+1, 104, 1);
      }
      for (let j = 0; j < 5; j++) fill(black, 22 + 18*j, 32, 12, 15);
      fill('#a2a7ab', 7, 52, 114, 3);
    } else {
      fill('#f7f7f6', 0, 0, 128, 64);
    }
    if (tile !== SMOOTH) {
      // Struck roller edges. Recessed conduit runs stay dark.
      for (let i = 0; i < 11; i++) {
        const x = 4 + (i * 53 + tile * 73) % 113;
        const y = i % 2 ? 59 : 4;
        fill(i % 3 ? '#757576' : '#aa7356', x, y, i % 6 + 2, 2);
        fill('#fffff1', x + 1, y-1, i % 5 + .5, 1);
      }
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = ANISOTROPY_MAX;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

// Each drum has a broad ceramic weather shield, a recessed window belt, a
// foot rail, and a pressure liner seen from the inside. Use a few bright
// patches so you can follow the contra-rotation past a fixed upright.
export function yardDrum(radius, tube, segments, length, colors) {
  const out = plated();
  const { hull, accent } = colors;
  const section = [[-.86,-.6],[-.52,-1],[.56,-1],[1,-.59],[1,.44],[.53,.86],[-.86,.7]];
  const point = (a, j, k) => {
    const [x, h] = section[j];
    const r = radius + tube * x * k;
    return [Math.cos(a) * r, Math.sin(a) * r, h * tube * k];
  };
  out.part('Habitation shield and track');
  for (let i = 0; i < segments; i++) {
    const a = length * i / segments, b = length * (i + 1) / segments;
    const hatch = i === 0 || i === (segments >> 1) || i === segments - 3;
    const strip = i % 7 === 3;
    const coat = hatch ? accent : strip ? BONE : i % 4 === 2 ? WEB : hull;
    const inks = [ALLOY, coat, hatch ? BONE : ALLOY, hatch ? OXIDE : CINDER, WEB, CINDER, SLIT];
    const gain = [.88, 1, .83, .76, .86, .66, .9];
    const stock = [STRAKE, hatch ? CLAMP : strip ? DOOR : i % 3 === 1 ? INSET : SHIELD,
      SMOOTH, hatch ? LOUVRE : SPINDLE, STRAKE, INSET, LOUVRE];
    const start = i % 4 === 0 ? .86 : 1;
    const end = (i + 1) % 4 === 0 ? .86 : 1;
    const rim = section.map((_, j) => [point(a, j, start), point(b, j, end)]);
    for (let j = 0; j < section.length; j++) {
      const [l, r] = rim[j], [u, v] = rim[(j + 1) % section.length];
      const k = gain[j] * (i % 4 === 0 && j === 1 ? .68 : 1);
      out.face([l, r, v, u], inks[j], [k * start, k * end, k * end, k * start], stock[j]);
    }
    // A fairing lip shields the long viewing galleries below the painted roofs.
    if (!hatch && i % 4 !== 0) {
      const p = (t, h) => {
        const a = rim[3][0], b = rim[3][1];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, h * tube];
      };
      out.face([p(.085, -.22), p(.89, -.22), p(.89, .03), p(.085, .03)].map(([x, y, z]) =>
        [x * 1.003, y * 1.003, z]), strip ? SIGNAL : ALLOY);
    }
  }
  if (length < TAU) {
    // These are the ends of the pressure hull on the two gap posts.
    out.face(section.map((_, j) => point(0, j, .86)), OXIDE);
    out.face(section.map((_, j) => point(length, j, segments % 4 ? 1 : .86)).reverse(), OXIDE);
  }
  return out.finish();
}

// Stack from the roof down. Face breaks in the profile give the real light
// and the player's lamps a sequence of wide, thin and then absent reflections.
function lathe(out, stack, sides, trim) {
  for (let i = 0; i < sides; i++) {
    const a = (i - .5) * TAU / sides, b = (i + .5) * TAU / sides;
    for (let j = 1; j < stack.length; j++) {
      const [r0, h0, ink] = stack[j - 1], [r, h] = stack[j];
      const paint = typeof ink === 'function' ? ink(i) : ink;
      const light = trim && paint === trim ? .91 : 1;
      const top = around(r0, a, h0), edge = around(r, a, h);
      const tile = ink === SLIT ? LOUVRE : Math.abs(h0 - h) < 20 && Math.abs(r - r0) < 36
        ? STRAKE : i % 3 === 0 ? DOOR : i % 4 === 1 ? INSET : SHIELD;
      if (!r0) out.face([top, around(r, b, h), edge], paint);
      else out.face([top, around(r0, b, h0), around(r, b, h), edge], paint,
        [light, light, ink === SLIT ? .54 : .81, ink === SLIT ? .54 : .81], tile);
    }
  }
}

export function watchGallery() {
  const glass = batch(), sides = 12;
  for (let i = 0; i < sides; i++) {
    if (i % 4 !== 0) {
      const r = 344 * Math.cos(Math.PI / sides), t = Math.PI / sides * .82;
      const at = (d, y) => around(r / Math.cos(d), (i * TAU / sides) + d, y);
      glass.face([at(-t, 126), at(t, 126), at(t, 97), at(-t, 97)], i % 3 ? 0xffde96 : 0xc5f1ff);
    }
  }
  return glass.finish();
}

let punch;
function shoes(out, paint) {
  // Preserve the hard splits and the per-vertex occlusion of the forging.
  if (!punch) {
    const positions = [];
    const { vertices } = shoe;
    for (let i = 0; i < vertices.length; i += 4) positions.push(vertices[i], vertices[i + 1], vertices[i + 2]);
    const form = new THREE.BufferGeometry();
    form.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    form.setIndex(new THREE.BufferAttribute(shoe.indices, 1));
    form.computeVertexNormals();
    punch = form.attributes.normal.array;
    form.dispose();
  }
  const { vertices, indices } = shoe;
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6, c = Math.cos(a), s = Math.sin(a);
    const inks = [i % 3 ? paint : ALLOY, WEB, CINDER, EDGE];
    let first;
    for (let k = 0, n = 0; k < vertices.length; k += 4, n += 3) {
      const x = vertices[k], z = vertices[k + 2], stamp = vertices[k + 3];
      const at = out.vertex([c*x - s*z, vertices[k+1] - 136, s*x + c*z],
        [c*punch[n] - s*punch[n+2], punch[n+1], s*punch[n] + c*punch[n+2]],
        inks[stamp & 3], (stamp >> 2) / 255);
      out.stamp(SHIELD, (x - 310) / 580, .5 + z / 176);
      if (!k) first = at;
    }
    for (let j = 0; j < indices.length; j += 3) out.triangle(first + indices[j], first + indices[j+1], first + indices[j+2]);
  }
}

// The six telescopic hoists terminate right under the parked lamps. The
// longer legs are outside the weather shield and never sweep its runway.
function rimTower(out, i, a, accent) {
  const pt = (r, y, w) => [r * Math.cos(a) - w * Math.sin(a), y, r * Math.sin(a) + w * Math.cos(a)];
  const height = i % 2 === 0 ? 171 : -46;
  const bands = [[-425, 792, 57, CINDER], [-395, 796, 54, WEB], [-166, 818, 42, WEB],
    [-119, 862, 39, ALLOY], [height-52, 878, 28, i % 2 ? accent : OXIDE],
    [height-17, 878, 29, accent], [height, 878, 20, CINDER]];
  const rect = ([y, r, w]) => [pt(r - w * .52, y, -w), pt(r + w * .52, y, -w),
    pt(r + w * .52, y, w), pt(r - w * .52, y, w)];
  let base = rect(bands[0]);
  for (let j = 1; j < bands.length; j++) {
    const end = rect(bands[j]), ink = bands[j - 1][3];
    for (let k = 0; k < 4; k++) {
      const next = (k + 1) % 4;
      out.face([base[k], end[k], end[next], base[next]], ink, [.59, 1, 1, .59], j === 4 ? CLAMP : j === 2 ? INSET : STRAKE);
    }
    base = end;
  }
  out.face(base.slice().reverse(), ALLOY);
}

export function rimLampSeat(i) {
  return around(.878, i * TAU / 6, i % 2 === 0 ? .17 : -.047);
}

export function yardSpindle(colors, chapel) {
  const out = plated();
  const trim = colors.accent;
  const hull = colors.hull;
  out.part('Bolster yokes');
  shoes(out, hull);
  out.part('Navigation hoists');
  for (let i = 0; i < 6; i++) rimTower(out, i, i * TAU / 6, trim);
  out.part('Bearing house');
  lathe(out, [
    [0, 207, WEB], [275, 207, ALLOY], [367, 168, i => i % 4 === 1 ? trim : hull],
    [380, 145, CINDER], [343, 139, SLIT], [343, 86, CINDER],
    [376, 84, ALLOY], [381, 66, i => i % 4 ? hull : WEB],
    [381, -55, WEB], [432, -113, CINDER], [432, -176, WEB],
    [367, -229, SLIT], [367, -302, CINDER], [414, -324, WEB], [428, -424, CINDER],
  ], 12, trim);
  out.part(chapel ? 'Bell cage' : 'Pressure lock');
  lathe(out, chapel ? [
    [0, 401, EDGE], [52, 401, trim], [65, 358, WEB], [65, 290, ALLOY],
    [114, 245, trim], [138, 239, SLIT], [138, 209, ALLOY], [189, 207],
  ] : [
    [0, 302, WEB], [79, 302, ALLOY], [101, 287, hull], [101, 260, SLIT],
    [171, 254, trim], [190, 244, WEB], [190, 220, CINDER], [228, 207],
  ], 12, trim);
  for (let i = 0; i < 12; i++) {
    const a = TAU * i / 12;
    const step = (r, y, w) => [r * Math.cos(a) - w * Math.sin(a), y, r * Math.sin(a) + w * Math.cos(a)];
    if (chapel && i % 2 === 0) {
      // Open forks surround a bronze throat in place of a cargo lock.
      const feet = [step(242, 197, -24), step(242, 197, 24), step(184, 197, 24), step(184, 197, -24)];
      const end = [step(148, 378, -14), step(148, 378, 14), step(120, 410, 14), step(120, 410, -14)];
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        out.face([feet[j], end[j], end[k], feet[k]], j % 2 ? WEB : BONE, [.4, 1, 1, .4]);
      }
      out.face(end.slice().reverse(), trim);
    } else {
      const signal = i === 2 || i === 7;
      const p = [step(167, 244, -28), step(167, 244, 28), step(325, 197, 28), step(325, 197, -28)];
      out.face(p, signal ? trim : i % 2 ? WEB : hull, 1, signal ? CLAMP : INSET);
      out.face([p[0], p[3], step(325, 163, -28), step(167, 198, -28)], CINDER);
      out.face([p[2], p[1], step(167, 198, 28), step(325, 163, 28)], CINDER);
    }
  }
  // A deep box under the pilot house keeps the lit registry plate out of
  // the weather and clear of the moving hoop in front of it.
  out.part('Registry sign');
  out.box([0, 11, 373], [405, 154, 44], CINDER);
  out.box([0, -65, 376], [427, 15, 43], trim);
  out.box([0, 89, 388], [421, 12, 54], ALLOY);
  return out.finish();
}

// A backlit porcelain plate, riveted to the face that meets a tow. The job
// mark and the largest word have to work when the small print disappears.
export function registryStock(chapel, frontier) {
  const [word, motto, paint] = chapel ? ['TITHE', 'YOUR DEBT WILL OUTLIVE YOU', '#9e3255']
    : frontier ? ['FREEHOLD', 'AIR BILLED SEPARATELY', '#146c71']
    : ['TRANSIT', 'COUNT YOUR FINGERS', '#a64a2c'];
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d');
  const steel = '#636b70', ink = '#171e24', white = '#f9edc5';
  function fill(color, x, y, w, h) { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
  fill('#121720', 0, 0, 256, 96);
  fill(steel, 2, 2, 252, 92);
  fill(ink, 3, 4, 250, 89);
  fill(white, 8, 9, 240, 73);
  fill(paint, 8, 9, 58, 73);
  fill('#24272b', 66, 59, 182, 23);
  if (chapel) {
    for (let i = -2; i <= 2; i++) {
      const rise = Math.abs(i) * 9;
      fill(white, 34 + 8*i, 19 + rise, 6, 49 - rise * 1.5);
    }
  } else {
    // Half an iris per side. A small locked cargo box occupies the negative.
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.strokeStyle = white; ctx.lineWidth = 4;
        ctx.arc(37, 45, 11 + i*6, Math.PI * j + .16, Math.PI * (j+1) - .16);
        ctx.stroke();
      }
    }
    fill(white, 32, 40, 10, 10);
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '1000 44px Arial Black, Arial, sans-serif';
  ctx.fillText(word, 156, 36, 170);
  ctx.fillStyle = white;
  ctx.font = 'bold 13px monospace';
  ctx.fillText(motto, 156, 71, 170);
  // The two cracked corners and the wash under the lip stay with the sign.
  fill('#a3a09a', 8, 9, 237, 3);
  fill('#44474b', 7, 9, 88, 2);
  fill(steel, 9, 76, 7, 6);
  fill('#4a4a4b', 229, 9, 9, 4);
  for (let x = 8; x < 246; x += 13) fill('#9f8b6e', x, 86, 8, 3);
  for (let x of [4, 249]) for (let y of [7, 82]) fill('#bcb29f', x, y, 3, 4);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = ANISOTROPY_MAX;
  return map;
}

// Rub marks are concentric with the drum bearings. Each bay has an inboard
// service hatch and a pair of tie-downs, with a clean central towing path.
export function yardDeck(colors) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const fill = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  function arc(color, radius, width, from = 0, to = TAU) {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(0, 0, radius, from, to); ctx.stroke();
  }
  ctx.save();
  ctx.translate(128, 128);
  fill('#252d34', -128, -128, 256, 256);
  arc('#161d27', 91, 69);
  const shadow = ctx.createRadialGradient(0, 0, 55, 0, 0, 129);
  shadow.addColorStop(0, 'rgba(8,13,19,.77)');
  shadow.addColorStop(.42, 'rgba(8,13,19,.04)');
  shadow.addColorStop(.73, 'rgba(8,13,19,.1)');
  shadow.addColorStop(.94, 'rgba(8,13,19,.56)');
  shadow.addColorStop(1, 'rgba(8,13,19,.07)');
  for (let i = 0; i < 24; i++) {
    const q = TAU / 24;
    const pigment = i % 4 === 0 ? colors.hull : i % 3 ? '#566370' : '#4a5961';
    arc(pigment, 92, 66, -.5*q + .008, .5*q - .008);
    arc('#293340', 97, 4, -.5*q, .5*q);
    arc('#8f9392', 99, 1, -.4*q, .47*q);
    arc('#a88552', 115, 2, -.46*q, .44*q);
    if (i % 4) {
      fill('#222b35', 72, -6, 16, 12);
      fill(i % 5 ? '#64727c' : '#9d6546', 73, -5, 14, 10);
      fill('#b8b7ac', 73, -5, 1, 10);
      for (let n = 0; n < 4; n++) fill('#34404b', 77 + 2*n, -3, 1, 6);
      for (let n = -1; n <= 1; n += 2) fill('#14212d', 106, 8*n - 1, 4, 2);
      if (i % 4 === 2) for (let n = -2; n <= 2; n++) fill('#dddbc5', 118, 4*n, 5, 1.5);
    } else fill('#131e2a', 62, -5, 62, 10);
    ctx.rotate(q);
  }
  for (let i = 0; i < 36; i++) {
    const a = i * 2.61 % TAU;
    arc(i % 3 ? 'rgba(222,215,201,.29)' : 'rgba(13,21,28,.4)',
      87 + (i % 5) * .8 + (i % 2) * 18, .72, a, a + .15 + (i % 7) * .128);
  }
  fill(shadow, -128, -128, 256, 256);
  arc('#757784', 127, 1.7);
  ctx.restore();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = ANISOTROPY_MAX;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}
