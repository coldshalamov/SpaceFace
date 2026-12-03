import { bakeFoundryLight } from './foundryLightBake.js';

self.onmessage = ({ data: spec }) => {
  try {
    const started = performance.now();
    const result = bakeFoundryLight(spec);
    result.bakeMs = performance.now() - started;
    self.postMessage(result, [result.layers.buffer, result.direction.buffer]);
  } catch {
    self.postMessage(null);
  }
};
