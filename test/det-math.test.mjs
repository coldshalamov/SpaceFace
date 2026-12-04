// detMath must produce the exact bits V8's Math.* produces. Every function is compared against
// Math.* on millions of seeded inputs (raw bit patterns, ranges, neighbours of every branch
// threshold, multiples of pi/2, huge arguments, subnormals, signed zeros, infinities, NaN).
// Equality is bit equality (via BigUint64); two NaNs of any payload count as equal.
// Set DETMATH_N to change the sample count per function (default 2,000,000).

import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import { detMath } from '../src/core/detMath.js';

// V8 13.x defaults Math.pow to the platform libm (std::pow), which differs per OS. detMath.pow is V8's
// fdlibm "legacy" pow, so the reference is Math.pow with --no-use-std-math-pow (set before any pow call).
v8.setFlagsFromString('--no-use-std-math-pow');

const N = Number(process.env.DETMATH_N) > 0 ? Number(process.env.DETMATH_N) : 2_000_000;

const F = new Float64Array(1);
const U = new Uint32Array(F.buffer);
const I = new Int32Array(F.buffer);
const B = new BigUint64Array(F.buffer);

function bitsOf(x) { F[0] = x; return B[0]; }
function same(a, b) {
  if (a !== a && b !== b) return true;
  return bitsOf(a) === bitsOf(b);
}
function hex(x) { return '0x' + bitsOf(x).toString(16).padStart(16, '0'); }

// ---- seeded PRNG (xoshiro128**) ------------------------------------------------------------
let s0 = 0x9e3779b9;
let s1 = 0x243f6a88;
let s2 = 0xb7e15162;
let s3 = 0xdeadbeef;
function rotl(x, k) { return (x << k) | (x >>> (32 - k)); }
function u32() {
  const r = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0;
  const t = s1 << 9;
  s2 ^= s0; s3 ^= s1; s1 ^= s2; s0 ^= s3; s2 ^= t; s3 = rotl(s3, 11);
  return r;
}
function seed(n) {
  s0 = (0x9e3779b9 ^ n) >>> 0; s1 = (0x243f6a88 + n * 7919) >>> 0; s2 = 0xb7e15162; s3 = (0xdeadbeef ^ (n << 3)) >>> 0;
  for (let i = 0; i < 32; i++) u32();
}
function unit() { return (u32() * 2097152 + (u32() >>> 11)) / 9007199254740992; } // [0,1) 53-bit
function range(lo, hi) { return lo + (hi - lo) * unit(); }
function int(n) { return u32() % n; }
function fromWords(h, l) { I[1] = h | 0; U[0] = l >>> 0; return F[0]; }
function randomBits() { return fromWords(u32(), u32()); }

/** x moved by k ulps (in bit space; sign aware only in the sense of raw bit arithmetic). */
function stepUlps(x, k) {
  F[0] = x;
  let hi = U[1];
  let lo = U[0] + k;
  while (lo >= 4294967296) { lo -= 4294967296; hi = (hi + 1) >>> 0; }
  while (lo < 0) { lo += 4294967296; hi = (hi - 1) >>> 0; }
  U[1] = hi; U[0] = lo;
  return F[0];
}

// Every high word at which an fdlibm function in detMath changes branch (plus a few extras).
const THRESHOLDS = [
  0x00100000, 0x000fffff, 0x3c600000, 0x3c900000, 0x3ca00000, 0x3e200000, 0x3e300000, 0x3e400000, 0x3e46a09e,
  0x3e500000, 0x3fb00000, 0x3fd33333, 0x3fd058ae, 0x3fd62e42, 0x3fd2bec4, 0x3fda827a, 0x3fdc0000, 0x3fe00000,
  0x3fe193ea, 0x3fe59428, 0x3fe60000, 0x3fe6a09e, 0x3fe90000, 0x3fe921fb, 0x3fef3333, 0x3feffffe, 0x3fefffff,
  0x3ff00000, 0x3ff0a2b2, 0x3ff30000, 0x3ff921fb, 0x4002d97c, 0x40038000, 0x400921fb, 0x4012d97c, 0x401921fb,
  0x401c463b, 0x401f6a7a, 0x4015fdbc, 0x40340000, 0x40360000, 0x4043687a, 0x40862e42, 0x4086232b, 0x4090cc00,
  0x40900000, 0x413921fb, 0x41e00000, 0x43400000, 0x43f00000, 0x44100000, 0x7fefffff, 0x7ff00000,
  0x3ff921fb, 0x3fe921fb, 0x40035000, 0x3fda827a, 0x3ff6a09e, 0x7fe00000, 0x7fd00000,
];
const SPECIALS = [
  0, 1, 2, 3, 0.5, 0.25, 1.5, 10, 100, 1e-5, 1e-10, 1e-300, 1e300, 5e-324, 2.2250738585072014e-308, 1.7976931348623157e308,
  Math.PI, Math.PI / 2, Math.PI / 4, Math.E, Math.LN2, Math.LN10, Math.SQRT2, Math.SQRT1_2, 0.7853981633974483,
  709.782712893384, 710, 745.1332191019411, 744.44, -745.1332191019411, -745.2, 56 * Math.LN2, 22, 37, 0.975,
  0.5493061443340548, 9007199254740992, 4503599627370496, 2147483648, 2147483647, 65536, 1099511627776, 123456789,
  Infinity, NaN, 8, 27, 64, 1000, 1024, 1023, 1075, 1074, -1074,
];

// ---- input generators ----------------------------------------------------------------------
function special() {
  const x = SPECIALS[int(SPECIALS.length)];
  const v = int(3) === 0 ? stepUlps(x, int(7) - 3) : x;
  return int(2) === 0 ? v : -v;
}
function nearThreshold() {
  const h = THRESHOLDS[int(THRESHOLDS.length)] + int(7) - 3;
  const l = int(3) === 0 ? (int(2) === 0 ? 0 : 0xffffffff) : u32();
  const x = fromWords(h, l);
  return int(2) === 0 ? x : -x;
}
function nearPiOver2() {
  const k = int(4) === 0 ? int(2000) : (int(2) === 0 ? u32() >>> 12 : u32() * 4);
  const x = k * 1.5707963267948966;
  const v = stepUlps(x, int(129) - 64);
  return int(2) === 0 ? v : -v;
}
function hugeAngle() {
  const e = 20 + int(1000);
  const m = 1 + unit();
  const x = fromWords(((e + 1023) << 20) | (U32mant(m) >>> 0 & 0xfffff), u32());
  return int(2) === 0 ? x : -x;
}
function U32mant(m) { F[0] = m; return U[1]; }
function logUniform() {
  const e = int(2046) + 1; // normal numbers only
  return fromWords((int(2) << 31) | (e << 20) | (u32() & 0xfffff), u32());
}
function subnormalOrTiny() {
  const e = int(0x40);
  return fromWords((int(2) << 31) | (e << 20) | (u32() & 0xfffff), u32());
}

/** Generic mixture shared by every unary function. */
function genGeneric(i) {
  switch (i % 12) {
    case 0: return randomBits();
    case 1: return range(-1, 1);
    case 2: return range(-8, 8);
    case 3: return range(-1000, 1000);
    case 4: return logUniform();
    case 5: return nearPiOver2();
    case 6: return hugeAngle();
    case 7: return subnormalOrTiny();
    case 8: return special();
    case 9: return nearThreshold();
    case 10: return range(-1e6, 1e6);
    default: return range(-60, 60);
  }
}

const DOMAIN = {
  asin: (i) => {
    switch (i % 5) {
      case 0: return range(-1, 1);
      case 1: return range(-0.5, 0.5);
      case 2: return stepUlps(int(2) === 0 ? 0.5 : (int(2) === 0 ? 0.975 : 1), int(9) - 4) * (int(2) === 0 ? 1 : -1);
      case 3: return fromWords((int(2) << 31) | (0x3fe00000 + int(0x00100000)), u32());
      default: return genGeneric(i);
    }
  },
  exp: (i) => {
    switch (i % 5) {
      case 0: return range(-746, 710);
      case 1: return int(2100) * Math.LN2 / 1.0 - 1075 * Math.LN2 + (int(5) - 2) * 1e-16;
      case 2: return stepUlps(1, int(9) - 4);
      case 3: return range(-1, 1);
      default: return genGeneric(i);
    }
  },
  log: (i) => {
    switch (i % 6) {
      case 0: return Math.abs(randomBits());
      case 1: return range(0, 4);
      case 2: return stepUlps(1, int(9) - 4);
      case 3: return stepUlps(Math.SQRT2, int(9) - 4) * (int(3) === 0 ? 0.5 : 1);
      case 4: return fromWords(0x3fe00000 + int(0x00200000), u32());
      default: return genGeneric(i);
    }
  },
  log1p: (i) => {
    switch (i % 6) {
      case 0: return range(-1, 2);
      case 1: return -1 + Math.pow(2, -int(60)) * unit();
      case 2: return fromWords((int(4) === 0 ? 0xbfd2bec4 : 0x3fda827a) + int(5) - 2, u32());
      case 3: return fromWords(0xbfd2bec0 + int(8), u32());
      case 4: return fromWords(0x3c900000 + int(0x00800000), u32()) * (int(2) === 0 ? 1 : -1);
      default: return genGeneric(i);
    }
  },
  cbrt: (i) => {
    switch (i % 4) {
      case 0: { const n = int(1 << 17) - (1 << 16); return n * n * n; }
      case 1: return range(-100, 100);
      default: return genGeneric(i);
    }
  },
  tanh: (i) => {
    switch (i % 4) {
      case 0: return range(-25, 25);
      case 1: return range(-1.5, 1.5);
      default: return genGeneric(i);
    }
  },
};
for (const k of ['acos']) DOMAIN[k] = DOMAIN.asin;
DOMAIN.log2 = DOMAIN.log;
DOMAIN.log10 = DOMAIN.log;
DOMAIN.expm1 = DOMAIN.exp;

function runUnary(name) {
  const m = Math[name];
  const d = detMath[name];
  const gen = DOMAIN[name] || genGeneric;
  seed(name.length * 131 + name.charCodeAt(0));
  let bad = 0;
  const examples = [];
  for (let i = 0; i < N; i++) {
    const x = gen(i);
    const a = m(x);
    const b = d(x);
    if (!same(a, b)) {
      bad++;
      if (examples.length < 5) examples.push(`${name}(${x} ${hex(x)}) Math=${a} ${hex(a)} det=${b} ${hex(b)}`);
    }
  }
  assert.equal(bad, 0, `${name}: ${bad} mismatches of ${N}\n${examples.join('\n')}`);
}

for (const name of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'cbrt', 'tanh']) {
  test(`detMath.${name} is bit-identical to Math.${name} (${N} inputs)`, () => runUnary(name));
}

test('detMath exact special values', () => {
  const vals = [0, -0, 1, -1, Infinity, -Infinity, NaN, 5e-324, -5e-324, Number.MAX_VALUE, -Number.MAX_VALUE];
  for (const name of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'cbrt', 'tanh']) {
    for (const v of vals) assert.ok(same(Math[name](v), detMath[name](v)), `${name}(${v})`);
  }
  assert.ok(same(Math.exp(1), detMath.exp(1)));
  assert.ok(same(Math.expm1(1), detMath.expm1(1)));
});

// ---- two-argument functions -----------------------------------------------------------------
function genPairAtan2(i) {
  switch (i % 9) {
    case 0: return [range(-1, 1), range(-1, 1)];
    case 1: return [genGeneric(int(1 << 20)), genGeneric(int(1 << 20))];
    case 2: return [randomBits(), randomBits()];
    case 3: { const x = logUniform(); return [x * Math.pow(2, int(140) - 70) * range(0.5, 2), x]; }
    case 4: return [special(), special()];
    case 5: return [nearThreshold(), nearThreshold()];
    case 6: return [range(-1e6, 1e6), range(-1e6, 1e6)];
    case 7: { const x = range(-5, 5); return [x * Math.pow(2, int(130) - 65), x]; }
    default: return [int(2) === 0 ? special() : range(-3, 3), int(2) === 0 ? special() : range(-3, 3)];
  }
}

test(`detMath.atan2 is bit-identical to Math.atan2 (${N} pairs)`, () => {
  seed(777);
  let bad = 0;
  const examples = [];
  for (let i = 0; i < N; i++) {
    const p = genPairAtan2(i);
    const a = Math.atan2(p[0], p[1]);
    const b = detMath.atan2(p[0], p[1]);
    if (!same(a, b)) {
      bad++;
      if (examples.length < 5) examples.push(`atan2(${p[0]}, ${p[1]}) Math=${a} det=${b}`);
    }
  }
  assert.equal(bad, 0, `atan2: ${bad} mismatches\n${examples.join('\n')}`);
});

const POW_SPECIAL = [0, 1, 2, 0.5, 3, 10, 1e-310, 1e308, 2147483648, 4294967296, 9007199254740992, 1e20, 1.5, 0.25, 7, 100, 1024, 1075, 1e300, 1e-300, Infinity, NaN, 0.1, 5e-324, 1e10, 31, 33];
function powSpecial() {
  const x = POW_SPECIAL[int(POW_SPECIAL.length)];
  const v = int(3) === 0 ? stepUlps(x, int(5) - 2) : x;
  return int(2) === 0 ? v : -v;
}
function genPairPow(i) {
  switch (i % 14) {
    case 0: return [range(-10, 10), range(-10, 10)];
    case 1: return [range(0, 10), range(-50, 50)];
    case 2: return [randomBits(), randomBits()];
    case 3: return [logUniform(), int(41) - 20];
    case 4: return [range(-100, 100), int(61) - 30];
    case 5: return [powSpecial(), powSpecial()];
    case 6: return [range(0, 3), range(-1100, 1100)];
    case 7: return [stepUlps(1, int(2001) - 1000), randomBits()];
    case 8: return [stepUlps(1, int(2001) - 1000), range(-1e10, 1e10) * Math.pow(2, int(40))];
    case 9: return [2, range(-1100, 1100)];
    case 10: return [range(-4, 4), int(2) === 0 ? 0.5 : (int(2) === 0 ? 2 : (int(2) === 0 ? -1 : 1))];
    case 11: return [-Math.abs(range(0, 50)), int(81) - 40 + (int(5) === 0 ? 0.5 : 0)];
    case 12: return [nearThreshold(), range(-5, 5)];
    default: return [Math.pow === undefined ? 0 : logUniform(), range(-3, 3)];
  }
}

test(`detMath.pow is bit-identical to Math.pow (${N} pairs)`, () => {
  seed(4242);
  let bad = 0;
  const examples = [];
  for (let i = 0; i < N; i++) {
    const p = genPairPow(i);
    const a = Math.pow(p[0], p[1]);
    const b = detMath.pow(p[0], p[1]);
    if (!same(a, b)) {
      bad++;
      if (examples.length < 5) examples.push(`pow(${p[0]}, ${p[1]}) Math=${a} det=${b}`);
    }
  }
  assert.equal(bad, 0, `pow: ${bad} mismatches\n${examples.join('\n')}`);
});

test('detMath.pow ECMAScript special-case table', () => {
  const v = [0, -0, 1, -1, 2, -2, 0.5, -0.5, 3, -3, Infinity, -Infinity, NaN, 1e308, 5e-324, 2147483648, -2147483648, 1.5, 9007199254740993];
  for (const x of v) for (const y of v) assert.ok(same(Math.pow(x, y), detMath.pow(x, y)), `pow(${x}, ${y})`);
});

function hyScale() { return Math.pow(2, int(2000) - 1000); }
function genHypot(i) {
  switch (i % 8) {
    case 0: return [range(-1, 1), range(-1, 1)];
    case 1: return [range(-1e6, 1e6), range(-1e6, 1e6)];
    case 2: return [logUniform(), logUniform()];
    case 3: { const s = hyScale(); return [range(-1, 1) * s, range(-1, 1) * s]; }
    case 4: return [special(), special()];
    case 5: return [nearThreshold(), nearThreshold()];
    case 6: return [range(-100, 100), range(-1e-3, 1e-3)];
    default: return [genGeneric(int(1 << 20)), genGeneric(int(1 << 20))];
  }
}

test(`detMath.hypot is bit-identical to Math.hypot (${N} pairs, ${N / 2} triples)`, () => {
  seed(31337);
  let bad = 0;
  const examples = [];
  for (let i = 0; i < N; i++) {
    const p = genHypot(i);
    const a = Math.hypot(p[0], p[1]);
    const b = detMath.hypot(p[0], p[1]);
    if (!same(a, b)) {
      bad++;
      if (examples.length < 5) examples.push(`hypot(${p[0]}, ${p[1]}) Math=${a} det=${b}`);
    }
  }
  for (let i = 0; i < N / 2; i++) {
    const p = genHypot(i);
    const q = genHypot(i + 3);
    const a = Math.hypot(p[0], p[1], q[0]);
    const b = detMath.hypot(p[0], p[1], q[0]);
    if (!same(a, b)) {
      bad++;
      if (examples.length < 5) examples.push(`hypot(${p[0]}, ${p[1]}, ${q[0]}) Math=${a} det=${b}`);
    }
  }
  assert.equal(bad, 0, `hypot: ${bad} mismatches\n${examples.join('\n')}`);
});

test('detMath.hypot variadic and edge cases', () => {
  seed(99);
  assert.ok(same(Math.hypot(), detMath.hypot()));
  for (let i = 0; i < 200000; i++) {
    const a = genHypot(i)[0];
    assert.ok(same(Math.hypot(a), detMath.hypot(a)), `hypot(${a})`);
    const p = genHypot(i);
    const q = genHypot(i + 1);
    assert.ok(same(Math.hypot(p[0], p[1], q[0], q[1]), detMath.hypot(p[0], p[1], q[0], q[1])), `hypot4 ${p} ${q}`);
    assert.ok(same(Math.hypot(p[0], p[1], q[0], q[1], a), detMath.hypot(p[0], p[1], q[0], q[1], a)), `hypot5 ${p} ${q}`);
  }
  const v = [0, -0, 1, -3, 4, Infinity, -Infinity, NaN, 1e308, 5e-324, 1e-320];
  for (const x of v) for (const y of v) {
    assert.ok(same(Math.hypot(x, y), detMath.hypot(x, y)), `hypot(${x}, ${y})`);
    for (const z of v) assert.ok(same(Math.hypot(x, y, z), detMath.hypot(x, y, z)), `hypot(${x}, ${y}, ${z})`);
  }
});

test('detMath is frozen and exposes every function', () => {
  assert.ok(Object.isFrozen(detMath));
  for (const k of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'cbrt', 'tanh', 'pow', 'hypot']) {
    assert.equal(typeof detMath[k], 'function', k);
  }
});
