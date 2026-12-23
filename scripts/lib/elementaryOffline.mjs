// Runs the game's own Elementary worklet inside Node, so a test or a bench can hear the engine and
// Rope beds without a browser. Same wasm, same graph, sample for sample.
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { Renderer } from '@elemaudio/core';

const WORKLET = new URL('../../vendor/elemaudio-deps/elementary-worklet.generated.js', import.meta.url);
const BLOCK = 128;

let Processor = null;

function loadProcessor(rate) {
  if (Processor) return Processor;
  globalThis.sampleRate = rate;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage() {}, onmessage: null }; } };
  globalThis.registerProcessor = (_, processor) => { Processor = processor; };
  const source = readFileSync(WORKLET, 'utf8');
  runInThisContext(`(function(){${source}\n})()`, { filename: 'elementary-worklet.generated.js' });
  return Processor;
}

export function createOfflineElementary(rate = 48000) {
  const node = new (loadProcessor(rate))({ numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  let error = null;
  node.port.postMessage = ([kind, body]) => { if (kind === 'reply' && body.result?.success === false) error = body.result.message; };
  const core = new Renderer((batch) => {
    node.port.onmessage({ data: { requestId: 0, requestType: 'renderInstructions', payload: { batch } } });
    if (error) throw new Error(error);
    return Promise.resolve({ success: true });
  });
  return {
    rate,
    render: (...graphs) => core.render(...graphs),
    /** Advance `seconds`; `onBlock(t)` may render new values before each block. Returns [left, right]. */
    run(seconds, onBlock = null) {
      const blocks = Math.ceil(seconds * rate / BLOCK);
      const out = [new Float32Array(blocks * BLOCK), new Float32Array(blocks * BLOCK)];
      const block = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      for (let i = 0; i < blocks; i++) {
        onBlock?.(i * BLOCK / rate);
        node.process([], [block]);
        out[0].set(block[0], i * BLOCK);
        out[1].set(block[1], i * BLOCK);
      }
      return out;
    },
  };
}
