// detMath: bit-exact JavaScript ports of the transcendental math V8 ships.
//
// V8 implements Math.sin/cos/tan/asin/acos/atan/atan2/exp/expm1/log/log1p/log2/log10/cbrt/tanh/pow
// with fdlibm (src/base/ieee754.cc) and Math.hypot with a Kahan-compensated sum (src/builtins/math.tq).
// These functions reproduce those algorithms operation for operation, using only + - * /, Math.sqrt,
// Math.abs, Math.floor (all exactly specified by IEEE 754) and bit access through one shared typed
// array. Swapping `Math.x` for `detMath.x` therefore changes no bits on V8, and gives the same bits
// on JavaScriptCore (Safari) and in a Rust port of the same algorithms.
//
// Rules for editing this file: never "simplify" an expression, never reorder operands, never fuse a
// multiply-add. The order of operations IS the contract. test/det-math.test.mjs checks every function
// against Math.* with bit equality.
//
// Nothing here allocates per call: all scratch lives in module-level typed arrays.
//
// NaN note: any NaN result compares equal to any other NaN (the sign/payload of a NaN is not part of
// the contract; no simulation value may be a NaN anyway).

const F64 = new Float64Array(1);
const I32 = new Int32Array(F64.buffer);
const U32 = new Uint32Array(F64.buffer);
if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
  throw new Error('detMath requires a little-endian platform');
}
const HI = 1; // index of the high word
const LO = 0; // index of the low word

/** Signed high word (fdlibm GET_HIGH_WORD into an int32). */
function hiw(x) { F64[0] = x; return I32[HI]; }
/** Unsigned low word (fdlibm GET_LOW_WORD). */
function low(x) { F64[0] = x; return U32[LO]; }
/** fdlibm SET_HIGH_WORD. */
function withHigh(x, h) { F64[0] = x; I32[HI] = h; return F64[0]; }
/** fdlibm SET_LOW_WORD. */
function withLow(x, l) { F64[0] = x; U32[LO] = l; return F64[0]; }
/** fdlibm INSERT_WORDS. */
function fromWords(h, l) { I32[HI] = h; U32[LO] = l; return F64[0]; }

const abs = Math.abs;
const sqrt = Math.sqrt;
const floor = Math.floor;

const huge = 1.0e300;
const tiny = 1.0e-300;

// ---------------------------------------------------------------------------------------------
// scalbn (fdlibm s_scalbn.c)
// ---------------------------------------------------------------------------------------------
const two54 = 1.80143985094819840000e+16;
const twom54 = 5.55111512312578270212e-17;

function scalbn(x, n) {
  let hx = hiw(x);
  const lx = low(x);
  let k = (hx & 0x7ff00000) >> 20;
  if (k === 0) {
    if ((lx | (hx & 0x7fffffff)) === 0) return x;
    x *= two54;
    hx = hiw(x);
    k = ((hx & 0x7ff00000) >> 20) - 54;
    if (n < -50000) return tiny * x;
  }
  if (k === 0x7ff) return x + x;
  k = k + n;
  if (k > 0x7fe) return huge * copysign(huge, x);
  if (k > 0) return withHigh(x, (hx & 0x800fffff) | (k << 20));
  if (k <= -54) {
    if (n > 50000) return huge * copysign(huge, x);
    return tiny * copysign(tiny, x);
  }
  k += 54;
  x = withHigh(x, (hx & 0x800fffff) | (k << 20));
  return x * twom54;
}

function copysign(x, y) {
  F64[0] = y;
  const sy = I32[HI] & 0x80000000;
  F64[0] = x;
  I32[HI] = (I32[HI] & 0x7fffffff) | sy;
  return F64[0];
}

// ---------------------------------------------------------------------------------------------
// __ieee754_rem_pio2 and __kernel_rem_pio2
// ---------------------------------------------------------------------------------------------
const TWO_OVER_PI = new Int32Array([
  0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62,
  0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A,
  0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129,
  0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41,
  0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8,
  0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF,
  0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5,
  0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08,
  0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3,
  0x91615E, 0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880,
  0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
]);

const PIO2 = new Float64Array([
  1.57079625129699707031e+00,
  7.54978941586159635335e-08,
  5.39030252995776476554e-15,
  3.28200341580791294123e-22,
  1.27065575308067607349e-29,
  1.22933308981111328932e-36,
  2.73370053816464559624e-44,
  2.16741683877804819444e-51,
]);

const NPIO2_HW = new Int32Array([
  0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C,
  0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C,
  0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
  0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
  0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB,
  0x404858EB, 0x404921FB,
]);

const two24 = 1.67772160000000000000e+07;
const twon24 = 5.96046447753906250000e-08;
const invpio2 = 6.36619772367581382433e-01;
const pio2_1 = 1.57079632673412561417e+00;
const pio2_1t = 6.07710050650619224932e-11;
const pio2_2 = 6.07710050630396597660e-11;
const pio2_2t = 2.02226624879595063154e-21;
const pio2_3 = 2.02226624871116645580e-21;
const pio2_3t = 8.47842766036889956997e-32;

const REM_Y = new Float64Array(2); // output of remPio2 / kernelRemPio2
const REM_TX = new Float64Array(3);
const REM_F = new Float64Array(20);
const REM_FQ = new Float64Array(20);
const REM_Q = new Float64Array(20);
const REM_IQ = new Int32Array(20);

// __kernel_rem_pio2 with prec = 2 (jk = 4), which is what __ieee754_rem_pio2 uses. Result in REM_Y.
function kernelRemPio2(x, e0, nx) {
  const jk = 4;
  const jp = jk;
  const f = REM_F;
  const fq = REM_FQ;
  const q = REM_Q;
  const iq = REM_IQ;
  const ipio2 = TWO_OVER_PI;

  const jx = nx - 1;
  let jv = Math.trunc((e0 - 3) / 24);
  if (jv < 0) jv = 0;
  let q0 = e0 - 24 * (jv + 1);

  let j = jv - jx;
  const m = jx + jk;
  for (let i = 0; i <= m; i++, j++) f[i] = j < 0 ? 0.0 : ipio2[j];

  let fw;
  for (let i = 0; i <= jk; i++) {
    fw = 0.0;
    for (let jj = 0; jj <= jx; jj++) fw += x[jj] * f[jx + i - jj];
    q[i] = fw;
  }

  let jz = jk;
  let z;
  let n;
  let ih;
  for (;;) {
    // distill q[] into iq[] reversingly
    let i = 0;
    z = q[jz];
    for (let jj = jz; jj > 0; i++, jj--) {
      fw = ((twon24 * z) | 0);
      iq[i] = (z - two24 * fw) | 0;
      z = q[jj - 1] + fw;
    }

    // compute n
    z = scalbn(z, q0);
    z -= 8.0 * floor(z * 0.125);
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {
      i = iq[jz - 1] >> (24 - q0);
      n += i;
      iq[jz - 1] -= i << (24 - q0);
      ih = iq[jz - 1] >> (23 - q0);
    } else if (q0 === 0) {
      ih = iq[jz - 1] >> 23;
    } else if (z >= 0.5) {
      ih = 2;
    }

    if (ih > 0) {
      n += 1;
      let carry = 0;
      for (i = 0; i < jz; i++) {
        const jj = iq[i];
        if (carry === 0) {
          if (jj !== 0) {
            carry = 1;
            iq[i] = 0x1000000 - jj;
          }
        } else {
          iq[i] = 0xffffff - jj;
        }
      }
      if (q0 > 0) {
        if (q0 === 1) iq[jz - 1] &= 0x7fffff;
        else if (q0 === 2) iq[jz - 1] &= 0x3fffff;
      }
      if (ih === 2) {
        z = 1.0 - z;
        if (carry !== 0) z -= scalbn(1.0, q0);
      }
    }

    // check if recomputation is needed
    if (z === 0.0) {
      let jj = 0;
      for (i = jz - 1; i >= jk; i--) jj |= iq[i];
      if (jj === 0) {
        let k = 1;
        while (iq[jk - k] === 0) k++;
        for (i = jz + 1; i <= jz + k; i++) {
          f[jx + i] = ipio2[jv + i];
          fw = 0.0;
          for (let j2 = 0; j2 <= jx; j2++) fw += x[j2] * f[jx + i - j2];
          q[i] = fw;
        }
        jz += k;
        continue;
      }
    }
    break;
  }

  // chop off zero terms
  if (z === 0.0) {
    jz -= 1;
    q0 -= 24;
    while (iq[jz] === 0) {
      jz--;
      q0 -= 24;
    }
  } else {
    z = scalbn(z, -q0);
    if (z >= two24) {
      fw = ((twon24 * z) | 0);
      iq[jz] = (z - two24 * fw) | 0;
      jz += 1;
      q0 += 24;
      iq[jz] = fw | 0;
    } else {
      iq[jz] = z | 0;
    }
  }

  // convert integer "bit" chunk to floating-point value
  fw = scalbn(1.0, q0);
  for (let i = jz; i >= 0; i--) {
    q[i] = fw * iq[i];
    fw *= twon24;
  }

  // compute PIo2[0,...,jp]*q[jz,...,0]
  for (let i = jz; i >= 0; i--) {
    fw = 0.0;
    for (let k = 0; k <= jp && k <= jz - i; k++) fw += PIO2[k] * q[i + k];
    fq[jz - i] = fw;
  }

  // compress fq[] into y[]  (prec 2)
  fw = 0.0;
  for (let i = jz; i >= 0; i--) fw += fq[i];
  REM_Y[0] = ih === 0 ? fw : -fw;
  fw = fq[0] - fw;
  for (let i = 1; i <= jz; i++) fw += fq[i];
  REM_Y[1] = ih === 0 ? fw : -fw;
  return n & 7;
}

// Magnitude equivalents of the fdlibm high-word branch tests (ix < T  <=>  |x| < fromWords(T, 0)).
const LIM_3PIO4 = fromWords(0x4002d97c, 0);
const LIM_MEDIUM = fromWords(0x413921fc, 0); // ix <= 0x413921fb
const LIM_NEAR_PIO2_LO = fromWords(0x3ff921fb, 0);
const LIM_NEAR_PIO2_HI = fromWords(0x3ff921fc, 0);
const NPIO2_LO = new Float64Array(32);
const NPIO2_HI = new Float64Array(32);
for (let i = 0; i < 32; i++) {
  NPIO2_LO[i] = fromWords(NPIO2_HW[i], 0);
  NPIO2_HI[i] = fromWords(NPIO2_HW[i] + 1, 0);
}

// Reduces x modulo pi/2 (ax = |x| > pi/4, finite). Returns n (quadrant, may be negative) and leaves
// the remainder in REM_Y. Branch tests use magnitudes instead of the high word where that is exact.
function remPio2(x, ax) {
  const pos = x > 0;
  let z;
  if (ax < LIM_3PIO4) {
    const nearPio2 = ax >= LIM_NEAR_PIO2_LO && ax < LIM_NEAR_PIO2_HI; // ix === 0x3ff921fb
    if (pos) {
      z = x - pio2_1;
      if (!nearPio2) {
        REM_Y[0] = z - pio2_1t;
        REM_Y[1] = (z - REM_Y[0]) - pio2_1t;
      } else {
        z -= pio2_2;
        REM_Y[0] = z - pio2_2t;
        REM_Y[1] = (z - REM_Y[0]) - pio2_2t;
      }
      return 1;
    }
    z = x + pio2_1;
    if (!nearPio2) {
      REM_Y[0] = z + pio2_1t;
      REM_Y[1] = (z - REM_Y[0]) + pio2_1t;
    } else {
      z += pio2_2;
      REM_Y[0] = z + pio2_2t;
      REM_Y[1] = (z - REM_Y[0]) + pio2_2t;
    }
    return -1;
  }
  if (ax < LIM_MEDIUM) {
    let t = ax;
    const n = (t * invpio2 + 0.5) | 0;
    const fn = n;
    let r = t - fn * pio2_1;
    let w = fn * pio2_1t;
    let y0;
    if (n < 32 && !(ax >= NPIO2_LO[n - 1] && ax < NPIO2_HI[n - 1])) {
      y0 = r - w;
    } else {
      const j = hiw(ax) >> 20;
      y0 = r - w;
      let i = j - ((hiw(y0) >> 20) & 0x7ff);
      if (i > 16) {
        t = r;
        w = fn * pio2_2;
        r = t - w;
        w = fn * pio2_2t - ((t - r) - w);
        y0 = r - w;
        i = j - ((hiw(y0) >> 20) & 0x7ff);
        if (i > 49) {
          t = r;
          w = fn * pio2_3;
          r = t - w;
          w = fn * pio2_3t - ((t - r) - w);
          y0 = r - w;
        }
      }
    }
    const y1 = (r - y0) - w;
    if (!pos) {
      REM_Y[0] = -y0;
      REM_Y[1] = -y1;
      return -n;
    }
    REM_Y[0] = y0;
    REM_Y[1] = y1;
    return n;
  }
  // all other (large) arguments: set z = scalbn(|x|, ilogb(x) - 23)
  const ix = hiw(ax);
  const e0 = (ix >> 20) - 1046;
  z = fromWords(ix - (e0 << 20), low(ax));
  const tx = REM_TX;
  for (let i = 0; i < 2; i++) {
    tx[i] = z | 0;
    z = (z - tx[i]) * two24;
  }
  tx[2] = z;
  let nx = 3;
  while (tx[nx - 1] === 0.0) nx--;
  const n = kernelRemPio2(tx, e0, nx);
  if (!pos) {
    REM_Y[0] = -REM_Y[0];
    REM_Y[1] = -REM_Y[1];
    return -n;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// sin / cos / tan
// ---------------------------------------------------------------------------------------------
const S1 = -1.66666666666666324348e-01;
const S2 = 8.33333333332248946124e-03;
const S3 = -1.98412698298579493134e-04;
const S4 = 2.75573137070700676789e-06;
const S5 = -2.50507602534068634195e-08;
const S6 = 1.58969099521155010221e-10;

// Magnitude thresholds equal to the fdlibm high-word tests (|x| < 0x3e400000:0 is |x| < 2^-27, etc.).
const LIM_2M27 = fromWords(0x3e400000, 0);
const LIM_2M28 = fromWords(0x3e300000, 0);
const LIM_0P3 = fromWords(0x3FD33333, 0);
const LIM_PIO4 = fromWords(0x3fe921fc, 0); // ix <= 0x3fe921fb
const LIM_TAN_BIG = fromWords(0x3FE59428, 0);

function kernelSin(x, y, iy) {
  if (abs(x) < LIM_2M27) return x;
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

const C1 = 4.16666666666666019037e-02;
const C2 = -1.38888888888741095749e-03;
const C3 = 2.48015872894767294178e-05;
const C4 = -2.75573143513906633035e-07;
const C5 = 2.08757232129817482790e-09;
const C6 = -1.13596475577881948265e-11;

function kernelCos(x, y) {
  const ax = abs(x);
  if (ax < LIM_2M27) return 1.0;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ax < LIM_0P3) return 1.0 - (0.5 * z - (z * r - x * y));
  const ix = hiw(x) & 0x7fffffff;
  let qx;
  if (ix > 0x3fe90000) qx = 0.28125;
  else qx = fromWords(ix - 0x00200000, 0);
  const hz = 0.5 * z - qx;
  const a = 1.0 - qx;
  return a - (hz - (z * r - x * y));
}

const TT0 = 3.33333333333334091986e-01;
const TT1 = 1.33333333333201242699e-01;
const TT2 = 5.39682539762260521377e-02;
const TT3 = 2.18694882948595424599e-02;
const TT4 = 8.86323982359930005737e-03;
const TT5 = 3.59207910759131235356e-03;
const TT6 = 1.45620945432529025516e-03;
const TT7 = 5.88041240820264096874e-04;
const TT8 = 2.46463134818469906812e-04;
const TT9 = 7.81794442939557092300e-05;
const TT10 = 7.14072491382608190305e-05;
const TT11 = -1.85586374855275456654e-05;
const TT12 = 2.59073051863633712884e-05;
const pio4 = 7.85398163397448278999e-01;
const pio4lo = 3.06161699786838301793e-17;

function kernelTan(x, y, iy) {
  const ax = abs(x);
  const neg = x < 0;
  const big = ax >= LIM_TAN_BIG;
  let z;
  let w;
  let v;
  let r;
  let s;
  if (ax < LIM_2M28) {
    {
      if (x === 0 && iy === -1) return 1.0 / ax;
      if (iy === 1) return x;
      let a;
      let t;
      z = w = x + y;
      z = withLow(z, 0);
      v = y - (z - x);
      t = a = -1.0 / w;
      t = withLow(t, 0);
      s = 1.0 + t * z;
      return t + a * (s + t * v);
    }
  }
  if (big) {
    if (neg) {
      x = -x;
      y = -y;
    }
    z = pio4 - x;
    w = pio4lo - y;
    x = z + w;
    y = 0.0;
  }
  z = x * x;
  w = z * z;
  r = TT1 + w * (TT3 + w * (TT5 + w * (TT7 + w * (TT9 + w * TT11))));
  v = z * (TT2 + w * (TT4 + w * (TT6 + w * (TT8 + w * (TT10 + w * TT12)))));
  s = z * x;
  r = y + z * (s * (r + v) + y);
  r += TT0 * s;
  w = x + r;
  if (big) {
    v = iy;
    return (1 - (neg ? 2 : 0)) * (v - 2.0 * (x - (w * w / (w + v) - r)));
  }
  if (iy === 1) return w;
  let a;
  let t;
  z = withLow(w, 0);
  v = r - (z - x);
  t = a = -1.0 / w;
  t = withLow(t, 0);
  s = 1.0 + t * z;
  return t + a * (s + t * v);
}

function sin(x) {
  const ax = abs(x);
  if (ax < LIM_PIO4) {
    // inlined kernelSin(x, 0, 0)
    if (ax < LIM_2M27) return x;
    const z = x * x;
    const v = z * x;
    const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    return x + v * (S1 + z * r);
  }
  if (!(ax < Infinity)) return x - x;
  const n = remPio2(x, ax);
  const y0 = REM_Y[0];
  const y1 = REM_Y[1];
  switch (n & 3) {
    case 0: return kernelSin(y0, y1, 1);
    case 1: return kernelCos(y0, y1);
    case 2: return -kernelSin(y0, y1, 1);
    default: return -kernelCos(y0, y1);
  }
}

function cos(x) {
  const ax = abs(x);
  if (ax < LIM_PIO4) {
    // inlined kernelCos(x, 0)
    if (ax < LIM_2M27) return 1.0;
    const z = x * x;
    const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
    if (ax < LIM_0P3) return 1.0 - (0.5 * z - (z * r - x * 0.0));
    return kernelCos(x, 0.0);
  }
  if (!(ax < Infinity)) return x - x;
  const n = remPio2(x, ax);
  const y0 = REM_Y[0];
  const y1 = REM_Y[1];
  switch (n & 3) {
    case 0: return kernelCos(y0, y1);
    case 1: return -kernelSin(y0, y1, 1);
    case 2: return -kernelCos(y0, y1);
    default: return kernelSin(y0, y1, 1);
  }
}

function tan(x) {
  const ax = abs(x);
  if (ax < LIM_PIO4) return kernelTan(x, 0.0, 1);
  if (!(ax < Infinity)) return x - x;
  const n = remPio2(x, ax);
  return kernelTan(REM_Y[0], REM_Y[1], 1 - ((n & 1) << 1));
}

// ---------------------------------------------------------------------------------------------
// asin / acos / atan / atan2
// ---------------------------------------------------------------------------------------------
const pio2_hi = 1.57079632679489655800e+00;
const pio2_lo = 6.12323399573676603587e-17;
const pio4_hi = 7.85398163397448278999e-01;
const pi = 3.14159265358979311600e+00;
const pS0 = 1.66666666666666657415e-01;
const pS1 = -3.25565818622400915405e-01;
const pS2 = 2.01212532134862925881e-01;
const pS3 = -4.00555345006794114027e-02;
const pS4 = 7.91534994289814532176e-04;
const pS5 = 3.47933107596021167570e-05;
const qS1 = -2.40339491173441421878e+00;
const qS2 = 2.02094576023350569471e+00;
const qS3 = -6.88283971605453293030e-01;
const qS4 = 7.70381505559019352791e-02;

function asin(x) {
  const hx = hiw(x);
  const ix = hx & 0x7fffffff;
  let t = 0;
  let w;
  let p;
  let q;
  let c;
  let r;
  let s;
  if (ix >= 0x3ff00000) {
    const lx = low(x);
    if (((ix - 0x3ff00000) | lx) === 0) return x * pio2_hi + x * pio2_lo;
    return (x - x) / (x - x);
  } else if (ix < 0x3fe00000) {
    if (ix < 0x3e400000) {
      if (huge + x > 1.0) return x;
    } else {
      t = x * x;
    }
    p = t * (pS0 + t * (pS1 + t * (pS2 + t * (pS3 + t * (pS4 + t * pS5)))));
    q = 1.0 + t * (qS1 + t * (qS2 + t * (qS3 + t * qS4)));
    w = p / q;
    return x + x * w;
  }
  w = 1.0 - abs(x);
  t = w * 0.5;
  p = t * (pS0 + t * (pS1 + t * (pS2 + t * (pS3 + t * (pS4 + t * pS5)))));
  q = 1.0 + t * (qS1 + t * (qS2 + t * (qS3 + t * qS4)));
  s = sqrt(t);
  if (ix >= 0x3FEF3333) {
    w = p / q;
    t = pio2_hi - (2.0 * (s + s * w) - pio2_lo);
  } else {
    w = withLow(s, 0);
    c = (t - w * w) / (s + w);
    r = p / q;
    p = 2.0 * s * r - (pio2_lo - 2.0 * c);
    q = pio4_hi - 2.0 * w;
    t = pio4_hi - (p - q);
  }
  if (hx > 0) return t;
  return -t;
}

function acos(x) {
  const hx = hiw(x);
  const ix = hx & 0x7fffffff;
  let z;
  let p;
  let q;
  let r;
  let w;
  let s;
  let c;
  let df;
  if (ix >= 0x3ff00000) {
    const lx = low(x);
    if (((ix - 0x3ff00000) | lx) === 0) {
      if (hx > 0) return 0.0;
      return pi + 2.0 * pio2_lo;
    }
    return (x - x) / (x - x);
  }
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return pio2_hi + pio2_lo;
    z = x * x;
    p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
    q = 1.0 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
    r = p / q;
    return pio2_hi - (x - (pio2_lo - x * r));
  } else if (hx < 0) {
    z = (1.0 + x) * 0.5;
    p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
    q = 1.0 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
    s = sqrt(z);
    r = p / q;
    w = r * s - pio2_lo;
    return pi - 2.0 * (s + w);
  }
  z = (1.0 - x) * 0.5;
  s = sqrt(z);
  df = withLow(s, 0);
  c = (z - df * df) / (s + df);
  p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
  q = 1.0 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
  r = p / q;
  w = r * s + c;
  return 2.0 * (df + w);
}

const ATANHI0 = 4.63647609000806093515e-01;
const ATANHI1 = 7.85398163397448278999e-01;
const ATANHI2 = 9.82793723247329054082e-01;
const ATANHI3 = 1.57079632679489655800e+00;
const ATANLO0 = 2.26987774529616870924e-17;
const ATANLO1 = 3.06161699786838301793e-17;
const ATANLO2 = 1.39033110312309984516e-17;
const ATANLO3 = 6.12323399573676603587e-17;
const aT0 = 3.33333333333329318027e-01;
const aT1 = -1.99999999998764832476e-01;
const aT2 = 1.42857142725034663711e-01;
const aT3 = -1.11111104054623557880e-01;
const aT4 = 9.09088713343650656196e-02;
const aT5 = -7.69187620504482999495e-02;
const aT6 = 6.66107313738753120669e-02;
const aT7 = -5.83357013379057348645e-02;
const aT8 = 4.97687799461593236017e-02;
const aT9 = -3.65315727442169155270e-02;
const aT10 = 1.62858201153657823623e-02;

const LIM_ATAN_BIG = fromWords(0x44100000, 0);
const LIM_ATAN_TINY = fromWords(0x3e200000, 0);
const LIM_ATAN_LOW = fromWords(0x3fdc0000, 0);
const LIM_ATAN_A = fromWords(0x3ff30000, 0);
const LIM_ATAN_B = fromWords(0x3fe60000, 0);
const LIM_ATAN_C = fromWords(0x40038000, 0);

// atan of a non-negative finite value below 2^66 (fdlibm atan is odd to the bit, so atan(x) is
// +-atanAbs(|x|)).
function atanAbs(x) {
  let id;
  if (x < LIM_ATAN_LOW) {
    if (x < LIM_ATAN_TINY) return x;
    id = -1;
  } else if (x < LIM_ATAN_A) {
    if (x < LIM_ATAN_B) {
      id = 0;
      x = (2.0 * x - 1.0) / (2.0 + x);
    } else {
      id = 1;
      x = (x - 1.0) / (x + 1.0);
    }
  } else if (x < LIM_ATAN_C) {
    id = 2;
    x = (x - 1.5) / (1.0 + 1.5 * x);
  } else {
    id = 3;
    x = -1.0 / x;
  }
  const z = x * x;
  const w = z * z;
  const s1 = z * (aT0 + w * (aT2 + w * (aT4 + w * (aT6 + w * (aT8 + w * aT10)))));
  const s2 = w * (aT1 + w * (aT3 + w * (aT5 + w * (aT7 + w * aT9))));
  if (id < 0) return x - x * (s1 + s2);
  if (id === 0) return ATANHI0 - ((x * (s1 + s2) - ATANLO0) - x);
  if (id === 1) return ATANHI1 - ((x * (s1 + s2) - ATANLO1) - x);
  if (id === 2) return ATANHI2 - ((x * (s1 + s2) - ATANLO2) - x);
  return ATANHI3 - ((x * (s1 + s2) - ATANLO3) - x);
}

function atan(x) {
  const ax = abs(x);
  if (!(ax < LIM_ATAN_BIG)) {
    if (x !== x) return x + x;
    if (x > 0) return ATANHI3 + ATANLO3;
    return -ATANHI3 - ATANLO3;
  }
  if (ax < LIM_ATAN_TINY) return x;
  const r = atanAbs(ax);
  return x < 0 ? -r : r;
}

const pi_o_4 = 7.8539816339744827900e-01;
const pi_o_2 = 1.5707963267948965580e+00;
const pi_lo = 1.2246467991473531772e-16;

function atan2(y, x) {
  F64[0] = x;
  const hx = I32[HI];
  const lx = U32[LO];
  F64[0] = y;
  const hy = I32[HI];
  const ly = U32[LO];
  const ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;
  if ((ix | ((lx | -lx) >>> 31)) > 0x7ff00000 || (iy | ((ly | -ly) >>> 31)) > 0x7ff00000) return x + y;
  if (((hx - 0x3ff00000) | lx) === 0) return atan(y);
  let m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) {
    switch (m) {
      case 0:
      case 1: return y;
      case 2: return pi + tiny;
      default: return -pi - tiny;
    }
  }
  if ((ix | lx) === 0) return hy < 0 ? -pi_o_2 - tiny : pi_o_2 + tiny;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) {
      switch (m) {
        case 0: return pi_o_4 + tiny;
        case 1: return -pi_o_4 - tiny;
        case 2: return 3.0 * pi_o_4 + tiny;
        default: return -3.0 * pi_o_4 - tiny;
      }
    }
    switch (m) {
      case 0: return 0.0;
      case 1: return -0.0;
      case 2: return pi + tiny;
      default: return -pi - tiny;
    }
  }
  if (iy === 0x7ff00000) return hy < 0 ? -pi_o_2 - tiny : pi_o_2 + tiny;
  const k = (iy - ix) >> 20;
  let z;
  if (k > 60) {
    z = pi_o_2 + 0.5 * pi_lo;
    m &= 1;
  } else if (hx < 0 && k < -60) {
    z = 0.0;
  } else {
    z = atanAbs(abs(y / x));
  }
  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return pi - (z - pi_lo);
    default: return (z - pi_lo) - pi;
  }
}

// ---------------------------------------------------------------------------------------------
// exp / expm1 / log / log1p / log2 / log10
// ---------------------------------------------------------------------------------------------
const ln2HI0 = 6.93147180369123816490e-01;
const ln2HI1 = -6.93147180369123816490e-01;
const ln2LO0 = 1.90821492927058770002e-10;
const ln2LO1 = -1.90821492927058770002e-10;
const invln2 = 1.44269504088896338700e+00;
const eP1 = 1.66666666666666019037e-01;
const eP2 = -2.77777777770155933842e-03;
const eP3 = 6.61375632143793436117e-05;
const eP4 = -1.65339022054652515390e-06;
const eP5 = 4.13813679705723846039e-08;
const o_threshold = 7.09782712893383973096e+02;
const u_threshold = -7.45133219101941108420e+02;
const twom1000 = fromWords(0x01700000, 0); // 2^-1000 (9.33263618503218878990e-302)
const E = 2.718281828459045;
const TWO1023 = fromWords(0x7fe00000, 0); // 2^1023

function exp(x) {
  let hx = hiw(x);
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7fffffff;
  let hi_ = 0;
  let lo_ = 0;
  let k = 0;
  let t;
  if (hx >= 0x40862E42) {
    if (hx >= 0x7ff00000) {
      const lx = low(x);
      if (((hx & 0xfffff) | lx) !== 0) return x + x;
      return xsb === 0 ? x : 0.0;
    }
    if (x > o_threshold) return huge * huge;
    if (x < u_threshold) return twom1000 * twom1000;
  }
  if (hx > 0x3fd62e42) {
    if (hx < 0x3FF0A2B2) {
      if (x === 1.0) return E;
      if (xsb === 0) { hi_ = x - ln2HI0; lo_ = ln2LO0; } else { hi_ = x - ln2HI1; lo_ = ln2LO1; }
      k = 1 - xsb - xsb;
    } else {
      k = (invln2 * x + (xsb === 0 ? 0.5 : -0.5)) | 0;
      t = k;
      hi_ = x - t * ln2HI0;
      lo_ = t * ln2LO0;
    }
    x = hi_ - lo_;
  } else if (hx < 0x3e300000) {
    if (huge + x > 1.0) return 1.0 + x;
  } else {
    k = 0;
  }
  t = x * x;
  let twopk;
  if (k >= -1021) twopk = fromWords(0x3ff00000 + (k << 20), 0);
  else twopk = fromWords(0x3ff00000 + ((k + 1000) << 20), 0);
  const c = x - t * (eP1 + t * (eP2 + t * (eP3 + t * (eP4 + t * eP5))));
  let y;
  if (k === 0) return 1.0 - ((x * c) / (c - 2.0) - x);
  y = 1.0 - ((lo_ - (x * c) / (2.0 - c)) - hi_);
  if (k >= -1021) {
    if (k === 1024) return y * 2.0 * TWO1023;
    return y * twopk;
  }
  return y * twopk * twom1000;
}

const Q1 = -3.33333333333331316428e-02;
const Q2 = 1.58730158725481460165e-03;
const Q3 = -7.93650757867487942473e-05;
const Q4 = 4.00821782732936239552e-06;
const Q5 = -2.01099218183624371326e-07;
const ln2_hi = 6.93147180369123816490e-01;
const ln2_lo = 1.90821492927058770002e-10;

function expm1(x) {
  let hx = hiw(x);
  const xsb = hx & 0x80000000;
  let y;
  let hi_;
  let lo_;
  let c = 0;
  let t;
  let k = 0;
  hx &= 0x7fffffff;
  if (hx >= 0x4043687A) {
    if (hx >= 0x40862E42) {
      if (hx >= 0x7ff00000) {
        const lx = low(x);
        if (((hx & 0xfffff) | lx) !== 0) return x + x;
        return xsb === 0 ? x : -1.0;
      }
      if (x > o_threshold) return huge * huge;
    }
    if (xsb !== 0) {
      if (x + tiny < 0.0) return tiny - 1.0;
    }
  }
  if (hx > 0x3fd62e42) {
    if (hx < 0x3FF0A2B2) {
      if (xsb === 0) {
        hi_ = x - ln2_hi;
        lo_ = ln2_lo;
        k = 1;
      } else {
        hi_ = x + ln2_hi;
        lo_ = -ln2_lo;
        k = -1;
      }
    } else {
      k = (invln2 * x + (xsb === 0 ? 0.5 : -0.5)) | 0;
      t = k;
      hi_ = x - t * ln2_hi;
      lo_ = t * ln2_lo;
    }
    x = hi_ - lo_;
    c = (hi_ - x) - lo_;
  } else if (hx < 0x3c900000) {
    t = huge + x;
    return x - (t - (huge + x));
  } else {
    k = 0;
  }
  const hfx = 0.5 * x;
  const hxs = x * hfx;
  const r1 = 1.0 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
  t = 3.0 - r1 * hfx;
  let e = hxs * ((r1 - t) / (6.0 - x * t));
  if (k === 0) return x - (x * e - hxs);
  const twopk = fromWords(0x3ff00000 + (k << 20), 0);
  e = x * (e - c) - c;
  e -= hxs;
  if (k === -1) return 0.5 * (x - e) - 0.5;
  if (k === 1) {
    if (x < -0.25) return -2.0 * (e - (x + 0.5));
    return 1.0 + 2.0 * (x - e);
  }
  if (k <= -2 || k > 56) {
    y = 1.0 - (e - x);
    if (k === 1024) y = y * 2.0 * TWO1023;
    else y = y * twopk;
    return y - 1.0;
  }
  t = 1.0;
  if (k < 20) {
    t = withHigh(t, 0x3ff00000 - (0x200000 >> k));
    y = t - (e - x);
    y = y * twopk;
  } else {
    t = withHigh(t, (0x3ff - k) << 20);
    y = x - (e + t);
    y += 1.0;
    y = y * twopk;
  }
  return y;
}

const Lg1 = 6.666666666666735130e-01;
const Lg2 = 3.999999999940941908e-01;
const Lg3 = 2.857142874366239149e-01;
const Lg4 = 2.222219843214978396e-01;
const Lg5 = 1.818357216161805012e-01;
const Lg6 = 1.531383769920937332e-01;
const Lg7 = 1.479819860511658591e-01;

function log(x) {
  let hx = hiw(x);
  const lx = low(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -two54 / 0.0;
    if (hx < 0) return (x - x) / 0.0;
    k -= 54;
    x *= two54;
    hx = hiw(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  let i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += (i >> 20);
  const f = x - 1.0;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0.0) {
      if (k === 0) return 0.0;
      const dk = k;
      return dk * ln2_hi + dk * ln2_lo;
    }
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    if (k === 0) return f - R;
    const dk = k;
    return dk * ln2_hi - ((R - dk * ln2_lo) - f);
  }
  const s = f / (2.0 + f);
  const dk = k;
  const z = s * s;
  i = hx - 0x6147a;
  const w = z * z;
  const j = 0x6b851 - hx;
  const t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
  const t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
  i |= j;
  const R = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + R));
    return dk * ln2_hi - ((hfsq - (s * (hfsq + R) + dk * ln2_lo)) - f);
  }
  if (k === 0) return f - s * (f - R);
  return dk * ln2_hi - ((s * (f - R) - dk * ln2_lo) - f);
}

const Lp1 = 6.666666666666735130e-01;
const Lp2 = 3.999999999940941908e-01;
const Lp3 = 2.857142874366239149e-01;
const Lp4 = 2.222219843214978396e-01;
const Lp5 = 1.818357216161805012e-01;
const Lp6 = 1.531383769920937332e-01;
const Lp7 = 1.479819860511658591e-01;

function log1p(x) {
  const hx = hiw(x);
  const ax = hx & 0x7fffffff;
  let k = 1;
  let hu = 0;
  let f = 0;
  let c = 0;
  let u;
  if (hx < 0x3FDA827A) {
    if (ax >= 0x3ff00000) {
      if (x === -1.0) return -two54 / 0.0;
      return (x - x) / (x - x);
    }
    if (ax < 0x3e200000) {
      if (two54 + x > 0.0 && ax < 0x3c900000) return x;
      return x - x * x * 0.5;
    }
    if (hx > 0 || hx <= (0xbfd2bec4 | 0)) {
      k = 0;
      f = x;
      hu = 1;
    }
  } else if (hx >= 0x7ff00000) {
    return x + x;
  }
  if (k !== 0) {
    if (hx < 0x43400000) {
      u = 1.0 + x;
      hu = hiw(u);
      k = (hu >> 20) - 1023;
      c = k > 0 ? 1.0 - (u - x) : x - (u - 1.0);
      c /= u;
    } else {
      u = x;
      hu = hiw(u);
      k = (hu >> 20) - 1023;
      c = 0;
    }
    hu &= 0x000fffff;
    if (hu < 0x6a09e) {
      u = withHigh(u, hu | 0x3ff00000);
    } else {
      k += 1;
      u = withHigh(u, hu | 0x3fe00000);
      hu = (0x00100000 - hu) >> 2;
    }
    f = u - 1.0;
  }
  const hfsq = 0.5 * f * f;
  if (hu === 0) {
    if (f === 0.0) {
      if (k === 0) return 0.0;
      c += k * ln2_lo;
      return k * ln2_hi + c;
    }
    const R = hfsq * (1.0 - 0.66666666666666666 * f);
    if (k === 0) return f - R;
    return k * ln2_hi - ((R - (k * ln2_lo + c)) - f);
  }
  const s = f / (2.0 + f);
  const z = s * s;
  const R = z * (Lp1 + z * (Lp2 + z * (Lp3 + z * (Lp4 + z * (Lp5 + z * (Lp6 + z * Lp7))))));
  if (k === 0) return f - (hfsq - s * (hfsq + R));
  return k * ln2_hi - ((hfsq - (s * (hfsq + R) + (k * ln2_lo + c))) - f);
}

const ivln2hi = 1.44269504072144627571e+00;
const ivln2lo = 1.67517131648865118353e-10;

function kernelLog1p(f) {
  const s = f / (2.0 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
  const t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
  const R = t2 + t1;
  const hfsq = 0.5 * f * f;
  return s * (hfsq + R);
}

function log2(x) {
  let hx = hiw(x);
  const lx = low(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -two54 / 0.0;
    if (hx < 0) return (x - x) / 0.0;
    k -= 54;
    x *= two54;
    hx = hiw(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  if (hx === 0x3ff00000 && lx === 0) return 0.0;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += (i >> 20);
  const y = k;
  const f = x - 1.0;
  const hfsq = 0.5 * f * f;
  const r = kernelLog1p(f);
  let hi_ = f - hfsq;
  hi_ = withLow(hi_, 0);
  const lo_ = (f - hi_) - hfsq + r;
  let val_hi = hi_ * ivln2hi;
  let val_lo = (lo_ + hi_) * ivln2lo + lo_ * ivln2hi;
  const w = y + val_hi;
  val_lo += (y - w) + val_hi;
  val_hi = w;
  return val_lo + val_hi;
}

const ivln10 = 4.34294481903251816668e-01;
const log10_2hi = 3.01029995663611771306e-01;
const log10_2lo = 3.69423907715893078616e-13;

function log10(x) {
  let hx = hiw(x);
  let lx = low(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -two54 / 0.0;
    if (hx < 0) return (x - x) / 0.0;
    k -= 54;
    x *= two54;
    hx = hiw(x);
    lx = low(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  if (hx === 0x3ff00000 && lx === 0) return 0.0;
  k += (hx >> 20) - 1023;
  const i = (k & 0x80000000) >>> 31;
  hx = (hx & 0x000fffff) | ((0x3ff - i) << 20);
  const y = k + i;
  x = fromWords(hx, lx);
  const z = y * log10_2lo + ivln10 * log(x);
  return z + y * log10_2hi;
}

// ---------------------------------------------------------------------------------------------
// cbrt (FreeBSD s_cbrt.c) / tanh
// ---------------------------------------------------------------------------------------------
const B1 = 715094163;
const B2 = 696219795;
const cP0 = 1.87595182427177009643;
const cP1 = -1.88497979543377169875;
const cP2 = 1.621429720105354466140;
const cP3 = -0.758397934778766047437;
const cP4 = 0.145996192886612446982;

function cbrt(x) {
  let hx = hiw(x);
  const sign = hx & 0x80000000;
  hx ^= sign;
  hx &= 0x7fffffff;
  let t;
  if (hx >= 0x7ff00000) return x + x;
  if (hx < 0x00100000) {
    if ((hx | low(x)) === 0) return x;
    t = fromWords(0x43500000, 0);
    t *= x;
    const high = hiw(t);
    t = fromWords((sign | (((high & 0x7fffffff) / 3 | 0) + B2)) | 0, 0);
  } else {
    t = fromWords((sign | ((hx / 3 | 0) + B1)) | 0, 0);
  }
  let r = (t * t) * (t / x);
  t = t * ((cP0 + r * (cP1 + r * cP2)) + ((r * r) * r) * (cP3 + r * cP4));
  // round t away from zero to 23 bits: (bits + 0x80000000) & 0xffffffffc0000000
  F64[0] = t;
  const l = U32[LO];
  const carry = l >>> 31;
  U32[LO] = ((l + 0x80000000) >>> 0) & 0xc0000000;
  I32[HI] = (I32[HI] + carry) | 0;
  t = F64[0];
  const s = t * t;
  r = x / s;
  const w = t + t;
  r = (r - t) / (w + r);
  t = t + t * r;
  return t;
}

function tanh(x) {
  const jx = hiw(x);
  const ix = jx & 0x7fffffff;
  let t;
  let z;
  if (ix >= 0x7ff00000) {
    if (jx >= 0) return 1.0 / x + 1.0;
    return 1.0 / x - 1.0;
  }
  if (ix < 0x40360000) {
    if (ix < 0x3e300000) {
      if (huge + x > 1.0) return x;
    }
    if (ix >= 0x3ff00000) {
      t = expm1(2.0 * abs(x));
      z = 1.0 - 2.0 / (t + 2.0);
    } else {
      t = expm1(-2.0 * abs(x));
      z = -t / (t + 2.0);
    }
  } else {
    z = 1.0 - tiny;
  }
  return jx >= 0 ? z : -z;
}

// ---------------------------------------------------------------------------------------------
// pow (fdlibm e_pow.c, "legacy" pow) with the ECMAScript special cases V8 layers on top
// ---------------------------------------------------------------------------------------------
const bp1 = 1.5;
const dp_h1 = 5.84962487220764160156e-01;
const dp_l1 = 1.35003920212974897128e-08;
const two53 = 9007199254740992.0;
const L1 = 5.99999999999994648725e-01;
const L2 = 4.28571428578550184252e-01;
const L3 = 3.33333329818377432918e-01;
const L4 = 2.72728123808534006489e-01;
const L5 = 2.30660745775561754067e-01;
const L6 = 2.06975017800338417784e-01;
const P1 = 1.66666666666666019037e-01;
const P2 = -2.77777777770155933842e-03;
const P3 = 6.61375632143793436117e-05;
const P4 = -1.65339022054652515390e-06;
const P5 = 4.13813679705723846039e-08;
const lg2 = 6.93147180559945286227e-01;
const lg2_h = 6.93147182464599609375e-01;
const lg2_l = -1.90465429995776804525e-09;
const ovt = 8.0085662595372944372e-17;
const cp = 9.61796693925975554329e-01;
const cp_h = 9.61796700954437255859e-01;
const cp_l = -7.02846165095275826516e-09;
const ivln2 = 1.44269504088896338700e+00;
const ivln2_h = 1.44269502162933349609e+00;
const ivln2_l = 1.92596299112661746887e-08;

function pow(x, y) {
  // ECMAScript: NaN exponent is NaN; |x| == 1 with an infinite exponent is NaN.
  if (y !== y) return NaN;
  if ((y === Infinity || y === -Infinity) && (x === 1 || x === -1)) return NaN;

  const hx = hiw(x);
  const lx = low(x);
  const hy = hiw(y);
  const ly = low(y);
  let ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;

  if ((iy | ly) === 0) return 1.0;
  if (ix > 0x7ff00000 || (ix === 0x7ff00000 && lx !== 0) || iy > 0x7ff00000 || (iy === 0x7ff00000 && ly !== 0)) {
    return x + y;
  }

  let yisint = 0;
  let k;
  let j;
  let i;
  if (hx < 0) {
    if (iy >= 0x43400000) {
      yisint = 2;
    } else if (iy >= 0x3ff00000) {
      k = (iy >> 20) - 0x3ff;
      if (k > 20) {
        j = ly >>> (52 - k);
        if (((j << (52 - k)) >>> 0) === ly) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        j = iy >> (20 - k);
        if ((j << (20 - k)) === iy) yisint = 2 - (j & 1);
      }
    }
  }

  if (ly === 0) {
    if (iy === 0x7ff00000) {
      if (((ix - 0x3ff00000) | lx) === 0) return y - y;
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0.0;
      return hy < 0 ? -y : 0.0;
    }
    if (iy === 0x3ff00000) {
      if (hy < 0) return 1.0 / x;
      return x;
    }
    if (hy === 0x40000000) return x * x;
    if (hy === 0x3fe00000) {
      if (hx >= 0) return sqrt(x);
    }
  }

  let ax = abs(x);
  let z;
  if (lx === 0) {
    if (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000) {
      z = ax;
      if (hy < 0) z = 1.0 / z;
      if (hx < 0) {
        if (((ix - 0x3ff00000) | yisint) === 0) {
          z = (z - z) / (z - z);
        } else if (yisint === 1) {
          z = -z;
        }
      }
      return z;
    }
  }

  let s = 1.0;
  if (hx < 0) {
    if (yisint === 0) return (x - x) / (x - x);
    if (yisint === 1) s = -1.0;
  }

  let t1;
  let t2;
  let n;
  let t;
  let u;
  let v;
  let w;
  if (iy > 0x41e00000) {
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? huge * huge : tiny * tiny;
      if (ix >= 0x3ff00000) return hy > 0 ? huge * huge : tiny * tiny;
    }
    if (ix < 0x3fefffff) return hy < 0 ? s * huge * huge : s * tiny * tiny;
    if (ix > 0x3ff00000) return hy > 0 ? s * huge * huge : s * tiny * tiny;
    t = ax - 1.0;
    w = (t * t) * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
    u = ivln2_h * t;
    v = t * ivln2_l - w * ivln2;
    t1 = withLow(u + v, 0);
    t2 = v - (t1 - u);
  } else {
    n = 0;
    if (ix < 0x00100000) {
      ax *= two53;
      n -= 53;
      ix = hiw(ax);
    }
    n += (ix >> 20) - 0x3ff;
    j = ix & 0x000fffff;
    ix = j | 0x3ff00000;
    if (j <= 0x3988E) k = 0;
    else if (j < 0xBB67A) k = 1;
    else {
      k = 0;
      n += 1;
      ix -= 0x00100000;
    }
    ax = withHigh(ax, ix);
    const bpk = k === 0 ? 1.0 : bp1;
    u = ax - bpk;
    v = 1.0 / (ax + bpk);
    const ss = u * v;
    const s_h = withLow(ss, 0);
    const t_h0 = fromWords(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
    const t_l0 = ax - (t_h0 - bpk);
    const s_l = v * ((u - s_h * t_h0) - s_h * t_l0);
    let s2 = ss * ss;
    let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += s_l * (s_h + ss);
    s2 = s_h * s_h;
    const t_h = withLow(3.0 + s2 + r, 0);
    const t_l = r - ((t_h - 3.0) - s2);
    u = s_h * t_h;
    v = s_l * t_h + t_l * ss;
    const p_h0 = withLow(u + v, 0);
    const p_l0 = v - (p_h0 - u);
    const z_h = cp_h * p_h0;
    const z_l = cp_l * p_h0 + p_l0 * cp + (k === 0 ? 0.0 : dp_l1);
    t = n;
    t1 = withLow(((z_h + z_l) + (k === 0 ? 0.0 : dp_h1)) + t, 0);
    t2 = z_l - (((t1 - t) - (k === 0 ? 0.0 : dp_h1)) - z_h);
  }

  const y1 = withLow(y, 0);
  const p_l = (y - y1) * t1 + y * t2;
  let p_h = y1 * t1;
  z = p_l + p_h;
  F64[0] = z;
  j = I32[HI];
  i = I32[LO];
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0) return s * huge * huge;
    if (p_l + ovt > z - p_h) return s * huge * huge;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - 0xc090cc00) | i) !== 0) return s * tiny * tiny;
    if (p_l <= z - p_h) return s * tiny * tiny;
  }

  i = j & 0x7fffffff;
  k = (i >> 20) - 0x3ff;
  n = 0;
  if (i > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    t = fromWords(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    p_h -= t;
  }
  t = withLow(p_l + p_h, 0);
  u = t * lg2_h;
  v = (p_l - (t - p_h)) * lg2 + t * lg2_l;
  z = u + v;
  w = v - (z - u);
  t = z * z;
  t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  const r = (z * t1) / ((t1 - 2.0) - (w + z * w));
  z = 1.0 - (r - z);
  j = hiw(z);
  j += (n << 20);
  if ((j >> 20) <= 0) z = scalbn(z, n);
  else z = withHigh(z, j);
  return s * z;
}

// ---------------------------------------------------------------------------------------------
// hypot (V8 src/builtins/math.tq): scale by the largest magnitude, Kahan-sum the squares.
// ---------------------------------------------------------------------------------------------
function hypot(a, b, c) {
  const argc = arguments.length;
  if (argc === 2) {
    const x = abs(a);
    const y = abs(b);
    let max = 0;
    let nan = false;
    if (x !== x) nan = true; else if (x > max) max = x;
    if (y !== y) nan = true; else if (y > max) max = y;
    if (max === Infinity) return Infinity;
    if (nan) return NaN;
    if (max === 0) return 0;
    const n0 = x / max;
    let sum = 0;
    let compensation = 0;
    let summand = n0 * n0 - compensation;
    let preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    const n1 = y / max;
    summand = n1 * n1 - compensation;
    preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    return sqrt(sum) * max;
  }
  if (argc === 3) {
    const x = abs(a);
    const y = abs(b);
    const w = abs(c);
    let max = 0;
    let nan = false;
    if (x !== x) nan = true; else if (x > max) max = x;
    if (y !== y) nan = true; else if (y > max) max = y;
    if (w !== w) nan = true; else if (w > max) max = w;
    if (max === Infinity) return Infinity;
    if (nan) return NaN;
    if (max === 0) return 0;
    let sum = 0;
    let compensation = 0;
    let n = x / max;
    let summand = n * n - compensation;
    let preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    n = y / max;
    summand = n * n - compensation;
    preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    n = w / max;
    summand = n * n - compensation;
    preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    return sqrt(sum) * max;
  }
  if (argc === 0) return 0;
  let max = 0;
  let nan = false;
  for (let i = 0; i < argc; i++) {
    const v = abs(arguments[i]);
    if (v !== v) nan = true; else if (v > max) max = v;
  }
  if (max === Infinity) return Infinity;
  if (nan) return NaN;
  if (max === 0) return 0;
  let sum = 0;
  let compensation = 0;
  for (let i = 0; i < argc; i++) {
    const v = abs(arguments[i]);
    const n = (v !== v ? 0 : v) / max;
    const summand = n * n - compensation;
    const preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
  }
  return sqrt(sum) * max;
}

export { sin, cos, tan, asin, acos, atan, atan2, exp, expm1, log, log1p, log2, log10, cbrt, tanh, pow, hypot };

export const detMath = Object.freeze({
  sin, cos, tan, asin, acos, atan, atan2, exp, expm1, log, log1p, log2, log10, cbrt, tanh, pow, hypot,
});

export default detMath;
