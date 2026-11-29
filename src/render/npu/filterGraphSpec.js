// Pure weights/options for the experimental WebNN upscale + flair graph.
// The graph is deliberately small enough to run inside a frame-adjacent worker:
// bilinear upscale -> edge sharpen -> soft glow -> per-pixel color matrix.
// It is a hardware-path prototype, not a trained super-resolution model.

export const NPU_FILTER_MODES = Object.freeze({
  detail: Object.freeze({
    id: 'detail',
    label: 'Edge detail',
    sharpen: 0.58,
    blur: 1 / 9,
    glow: 0.0,
    grade: Object.freeze([
      1.0, 0.0, 0.0,
      0.0, 1.0, 0.0,
      0.0, 0.0, 1.0,
    ]),
    bias: Object.freeze([0.0, 0.0, 0.0]),
    glowTint: Object.freeze([1.0, 1.0, 1.0]),
  }),
  clean: Object.freeze({
    id: 'clean',
    label: 'Clean sharpen',
    sharpen: 0.34,
    blur: 1 / 9,
    glow: 0.08,
    grade: Object.freeze([
      1.06, 0.02, 0.00,
      0.01, 1.04, 0.02,
      0.00, 0.02, 1.08,
    ]),
    bias: Object.freeze([0.004, 0.004, 0.008]),
    glowTint: Object.freeze([0.72, 0.90, 1.18]),
  }),
  nocturne: Object.freeze({
    id: 'nocturne',
    label: 'Nocturne neon',
    sharpen: 0.50,
    blur: 1 / 9,
    glow: 0.20,
    grade: Object.freeze([
      0.78, 0.08, 0.03,
      0.02, 1.05, 0.10,
      0.02, 0.18, 1.30,
    ]),
    bias: Object.freeze([0.000, 0.012, 0.028]),
    glowTint: Object.freeze([0.08, 0.62, 1.20]),
  }),
  ember: Object.freeze({
    id: 'ember',
    label: 'Ember scan',
    sharpen: 0.46,
    blur: 1 / 9,
    glow: 0.18,
    grade: Object.freeze([
      1.28, 0.08, 0.00,
      0.08, 0.92, 0.04,
      0.00, 0.08, 0.70,
    ]),
    bias: Object.freeze([0.024, 0.002, 0.000]),
    glowTint: Object.freeze([1.15, 0.32, 0.05]),
  }),
  ghost: Object.freeze({
    id: 'ghost',
    label: 'Ghost signal',
    sharpen: 0.62,
    blur: 1 / 9,
    glow: 0.28,
    grade: Object.freeze([
      0.48, 0.20, 0.16,
      0.22, 0.72, 0.26,
      0.20, 0.36, 0.92,
    ]),
    bias: Object.freeze([0.000, 0.018, 0.034]),
    glowTint: Object.freeze([0.10, 0.86, 1.05]),
  }),
});

export function resolveNpuFlairMode(id) {
  return NPU_FILTER_MODES[id] || NPU_FILTER_MODES.nocturne;
}

function kernelIndex(outChannels, inChannels, outC, inC, y, x, kernelSize) {
  return (((outC * inChannels + inC) * kernelSize + y) * kernelSize) + x;
}


/** Laplacian component of the sharpening kernel. identity + amount * laplacian. */
export function makeSharpenLaplacianWeights(channels) {
  const size = 3;
  const out = new Float32Array(channels * channels * size * size);
  const kernel = [
    0, -1, 0,
    -1, 4, -1,
    0, -1, 0,
  ];
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        out[kernelIndex(channels, channels, c, c, y, x, size)] = kernel[(y * size) + x];
      }
    }
  }
  return out;
}

/** Identity center-pass 3x3 kernel used as the zero point for dynamic sharpening. */
export function makeIdentityKernelWeights(channels) {
  const size = 3;
  const out = new Float32Array(channels * channels * size * size);
  for (let c = 0; c < channels; c++) {
    out[kernelIndex(channels, channels, c, c, 1, 1, size)] = 1;
  }
  return out;
}

/** 3x3 symmetric high-pass sharpening kernels, one per color channel. */
export function makeSharpenWeights(channels, amount) {
  const size = 3;
  const out = new Float32Array(channels * channels * size * size);
  const a = Number.isFinite(amount) ? amount : 0.4;
  const kernel = [
    0, -a, 0,
    -a, 1 + (4 * a), -a,
    0, -a, 0,
  ];
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        out[kernelIndex(channels, channels, c, c, y, x, size)] = kernel[(y * size) + x];
      }
    }
  }
  return out;
}

/** 3x3 box blur kernels, one per color channel. */
export function makeBlurWeights(channels, weight = 1 / 9) {
  const size = 3;
  const out = new Float32Array(channels * channels * size * size);
  const w = Number.isFinite(weight) ? weight : 1 / 9;
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        out[kernelIndex(channels, channels, c, c, y, x, size)] = w;
      }
    }
  }
  return out;
}

/** 1x1 convolution weights implementing a per-pixel 3x3 color matrix. */
export function makeColorMatrixWeights(matrix, scale = 1) {
  const out = new Float32Array(3 * 3);
  for (let oc = 0; oc < 3; oc++) {
    for (let ic = 0; ic < 3; ic++) {
      out[(oc * 3) + ic] = (matrix[(oc * 3) + ic] || 0) * scale;
    }
  }
  return out;
}

export function makeBias(values) {
  return Float32Array.from(values.slice(0, 3));
}

export function makeGlowMatrix(mode) {
  const tint = mode.glowTint;
  const matrix = [
    tint[0], 0, 0,
    0, tint[1], 0,
    0, 0, tint[2],
  ];
  return makeColorMatrixWeights(matrix, mode.glow);
}

export function makeGlowTintMatrix(mode) {
  const tint = mode.glowTint;
  return makeColorMatrixWeights([
    tint[0], 0, 0,
    0, tint[1], 0,
    0, 0, tint[2],
  ]);
}
