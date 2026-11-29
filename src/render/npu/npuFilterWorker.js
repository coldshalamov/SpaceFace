// WebNN worker for the experimental NPU upscale/flair pipeline.
// Owns one MLContext + compiled graph for the current tensor shape and mode.
import {
  resolveNpuFlairMode,
  makeSharpenLaplacianWeights,
  makeIdentityKernelWeights,
  makeBlurWeights,
  makeColorMatrixWeights,
  makeBias,
  makeGlowTintMatrix,
} from './filterGraphSpec.js';

let active = null;

function destroyActive() {
  if (!active) return;
  try { active.context?.destroy?.(); } catch (_) { /* best effort */ }
  active = null;
}

function constant(builder, shape, values) {
  return builder.constant({ dataType: 'float32', shape }, values);
}

async function buildPipeline(config) {
  const started = performance.now();
  if (!('ml' in navigator)) throw new Error('WebNN navigator.ml is unavailable');
  const inputWidth = Math.max(8, config.inputWidth | 0);
  const inputHeight = Math.max(8, config.inputHeight | 0);
  const outputWidth = Math.max(inputWidth, config.outputWidth | 0);
  const outputHeight = Math.max(inputHeight, config.outputHeight | 0);
  const mode = resolveNpuFlairMode(config.mode);
  const deviceType = config.deviceType || 'npu';

  const context = await navigator.ml.createContext({
    deviceType,
    powerPreference: deviceType === 'npu' ? 'low-power' : 'default',
  });
  const builder = new MLGraphBuilder(context);
  const input = builder.input('input', {
    dataType: 'float32',
    shape: [1, 3, inputHeight, inputWidth],
  });
  const zeroBias = constant(builder, [3], new Float32Array(3));
  const sharpenAmount = builder.input('sharpenAmount', { dataType: 'float32', shape: [1, 1, 1, 1] });
  const glowAmount = builder.input('glowAmount', { dataType: 'float32', shape: [1, 1, 1, 1] });
  const gradeAmount = builder.input('gradeAmount', { dataType: 'float32', shape: [1, 1, 1, 1] });
  const one = constant(builder, [1, 1, 1, 1], new Float32Array([1]));
  // Feature extraction happens at the reduced input resolution, as in real
  // super-resolution networks. Sharpening is identity + amount * laplacian so
  // the playground can tune it live without paying a multi-second graph rebuild.
  const sharpKernel = builder.add(
    constant(builder, [3, 3, 3, 3], makeIdentityKernelWeights(3)),
    builder.mul(constant(builder, [3, 3, 3, 3], makeSharpenLaplacianWeights(3)), sharpenAmount),
  );
  const sharpLow = builder.conv2d(
    input,
    sharpKernel,
    { bias: zeroBias, padding: [1, 1, 1, 1] },
  );
  const softLow = builder.conv2d(
    input,
    constant(builder, [3, 3, 3, 3], makeBlurWeights(3, mode.blur)),
    { bias: zeroBias, padding: [1, 1, 1, 1] },
  );
  const gradedColorLow = builder.conv2d(
    sharpLow,
    constant(builder, [3, 3, 1, 1], makeColorMatrixWeights(mode.grade)),
    { bias: constant(builder, [3], makeBias(mode.bias)) },
  );
  const inverseGrade = builder.sub(one, gradeAmount);
  const gradedLow = builder.add(
    builder.mul(sharpLow, inverseGrade),
    builder.mul(gradedColorLow, gradeAmount),
  );
  const glowColorLow = builder.conv2d(
    softLow,
    constant(builder, [3, 3, 1, 1], makeGlowTintMatrix(mode)),
    { bias: zeroBias },
  );
  const glowLow = builder.mul(glowColorLow, glowAmount);
  const combinedLow = builder.add(gradedLow, glowLow);
  const clampedLow = builder.clamp(combinedLow, { minValue: 0, maxValue: 1 });
  const output = outputWidth === inputWidth && outputHeight === inputHeight
    ? clampedLow
    : builder.resample2d(clampedLow, {
      mode: 'linear',
      sizes: [outputHeight, outputWidth],
      axes: [2, 3],
    });

  const graph = await builder.build({ output });
  const inputTensor = await context.createTensor({
    dataType: 'float32',
    shape: [1, 3, inputHeight, inputWidth],
    writable: true,
  });
  const outputTensor = await context.createTensor({
    dataType: 'float32',
    shape: [1, 3, outputHeight, outputWidth],
    readable: true,
  });
  const parameterTensors = {};
  for (const name of ['sharpenAmount', 'glowAmount', 'gradeAmount']) {
    parameterTensors[name] = await context.createTensor({
      dataType: 'float32', shape: [1, 1, 1, 1], writable: true,
    });
  }

  return {
    context,
    graph,
    inputTensor,
    outputTensor,
    inputWidth,
    inputHeight,
    outputWidth,
    outputHeight,
    mode: mode.id,
    deviceType,
    compileMs: performance.now() - started,
    inputPlanar: new Float32Array(3 * inputWidth * inputHeight),
    parameterTensors,
    parameterValues: {
      sharpenAmount: new Float32Array(1),
      glowAmount: new Float32Array(1),
      gradeAmount: new Float32Array(1),
    },
    captureCanvas: new OffscreenCanvas(inputWidth, inputHeight),
  };
}

function packInput(rgba, width, height, planar) {
  const count = width * height;
  const scale = 1 / 255;
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    planar[i] = rgba[p] * scale;
    planar[count + i] = rgba[p + 1] * scale;
    planar[(count * 2) + i] = rgba[p + 2] * scale;
  }
}

function unpackOutput(planar, width, height, rgba) {
  const count = width * height;
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    // Uint8ClampedArray assignment already clamps and rounds; the graph clamps too.
    rgba[p] = planar[i] * 255;
    rgba[p + 1] = planar[count + i] * 255;
    rgba[p + 2] = planar[(count * 2) + i] * 255;
    rgba[p + 3] = 255;
  }
}

async function initialize(config) {
  destroyActive();
  active = await buildPipeline(config);
  active.captureCtx = active.captureCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
  self.postMessage({
    type: 'ready',
    token: config.token,
    deviceType: active.deviceType,
    mode: active.mode,
    compileMs: active.compileMs,
    inputWidth: active.inputWidth,
    inputHeight: active.inputHeight,
    outputWidth: active.outputWidth,
    outputHeight: active.outputHeight,
  });
}

async function runFrame(message) {
  if (!active) throw new Error('NPU filter is not initialized');
  if (message.width !== active.inputWidth || message.height !== active.inputHeight) {
    throw new Error(`frame shape ${message.width}x${message.height} does not match initialized input ${active.inputWidth}x${active.inputHeight}`);
  }
  const started = performance.now();
  let rgba;
  if (message.bitmap) {
    active.captureCtx.drawImage(message.bitmap, 0, 0, active.inputWidth, active.inputHeight);
    message.bitmap.close();
    rgba = active.captureCtx.getImageData(0, 0, active.inputWidth, active.inputHeight).data;
  } else {
    rgba = new Uint8ClampedArray(message.pixels);
  }
  const extractedAt = performance.now();
  packInput(rgba, active.inputWidth, active.inputHeight, active.inputPlanar);
  const packedAt = performance.now();
  const params = message.params || {};
  active.parameterValues.sharpenAmount[0] = Number.isFinite(params.sharpen) ? params.sharpen : 0.45;
  active.parameterValues.glowAmount[0] = Number.isFinite(params.glow) ? params.glow : 0.18;
  active.parameterValues.gradeAmount[0] = Number.isFinite(params.grade) ? params.grade : 1;
  active.context.writeTensor(active.inputTensor, active.inputPlanar);
  active.context.writeTensor(active.parameterTensors.sharpenAmount, active.parameterValues.sharpenAmount);
  active.context.writeTensor(active.parameterTensors.glowAmount, active.parameterValues.glowAmount);
  active.context.writeTensor(active.parameterTensors.gradeAmount, active.parameterValues.gradeAmount);
  active.context.dispatch(
    active.graph,
    {
      input: active.inputTensor,
      sharpenAmount: active.parameterTensors.sharpenAmount,
      glowAmount: active.parameterTensors.glowAmount,
      gradeAmount: active.parameterTensors.gradeAmount,
    },
    { output: active.outputTensor },
  );
  const result = await active.context.readTensor(active.outputTensor);
  const inferredAt = performance.now();
  const out = new Uint8ClampedArray(active.outputWidth * active.outputHeight * 4);
  unpackOutput(new Float32Array(result), active.outputWidth, active.outputHeight, out);
  const finishedAt = performance.now();
  self.postMessage({
    type: 'frame',
    requestId: message.requestId,
    width: active.outputWidth,
    height: active.outputHeight,
    pixels: out.buffer,
    timings: {
      extractMs: extractedAt - started,
      packMs: packedAt - extractedAt,
      inferenceMs: inferredAt - packedAt,
      unpackMs: finishedAt - inferredAt,
      totalMs: finishedAt - started,
    },
  }, [out.buffer]);
}

let operationQueue = Promise.resolve();

async function handleMessage(message) {
  const replyError = (error) => {
    self.postMessage({
      type: message.type === 'init' ? 'init-error' : 'frame-error',
      token: message.token,
      requestId: message.requestId,
      error: String(error && error.message || error),
    });
  };
  try {
    if (message.type === 'init') {
      await initialize(message);
    } else if (message.type === 'frame') {
      await runFrame(message);
    } else if (message.type === 'destroy') {
      destroyActive();
      self.postMessage({ type: 'destroyed' });
    }
  } catch (error) {
    replyError(error);
  }
}

self.onmessage = (event) => {
  const message = event.data || {};
  operationQueue = operationQueue.then(() => handleMessage(message));
};
