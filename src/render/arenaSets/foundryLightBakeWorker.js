import { bakeFoundryLight } from './foundryLightBake.js';

self.onmessage = ({ data: spec }) => {
  try {
    const started = performance.now(); // one-clock: bake-duration telemetry in a worker, no world motion
    const result = bakeFoundryLight(spec);
    result.bakeMs = performance.now() - started; // one-clock: bake-duration telemetry
    self.postMessage(result, [result.layers.buffer, result.direction.buffer]);
  } catch {
    self.postMessage(null);
  }
};
