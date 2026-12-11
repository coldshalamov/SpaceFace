import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, Vector4, WebGLRenderer, WebGLRenderTarget } from '../vendor/three.module.js';


function createCanvas() {
  const listeners = new Map();
  const framebuffers = [];
  const viewports = [];
  const textureCalls = [];
  let textureUnit = 0;
  let lost = false;
  const canvas = {
    width: 8, height: 8, style: {},
    getContext: (type) => type === 'webgl2' ? context : null,
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type, callback) {
      if (listeners.get(type) === callback) listeners.delete(type);
    },
    emit(type) {
      const event = { prevented: false, preventDefault() { this.prevented = true; } };
      listeners.get(type)?.(event);
      return event.prevented;
    },
  };
  const constants = new Map();
  const context = new Proxy({
    canvas,
    TEXTURE0: 0x84c0,
    activeTexture(slot) {
      textureUnit = slot - context.TEXTURE0;
      textureCalls.push(['select', textureUnit]);
    },
    bindTexture(type, value) { textureCalls.push(['bind', textureUnit, type, value]); },
    isContextLost: () => lost,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(param) {
      if (param === context.VERSION) return 'WebGL 2.0 mock';
      if (param === context.ALIASED_LINE_WIDTH_RANGE) return [1, 1];
      return 16;
    },
    getShaderPrecisionFormat: () => ({ precision: 23 }),
    createFramebuffer() {
      const framebuffer = {};
      framebuffers.push(framebuffer);
      return framebuffer;
    },
    bindFramebuffer(_target, framebuffer) {
      assert.ok(framebuffer === null || framebuffers.includes(framebuffer));
    },
    viewport(...args) { viewports.push(args); },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) {
        if (!constants.has(key)) constants.set(key, 4096 + constants.size);
        return constants.get(key);
      }
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { canvas, context, listeners, framebuffers, viewports, textureCalls, setLost(value) { lost = value; } };
}

test('real loss can rebind the renderer, move listeners, and rebuild context-local state', () => {
  const old = createCanvas();
  const fresh = createCanvas();
  const renderer = new WebGLRenderer({ canvas: old.canvas, context: old.context });
  const originalProperties = renderer.properties;
  const target = new WebGLRenderTarget(8, 8);
  renderer.setPixelRatio(2);
  renderer.setSize(15, 12);
  renderer.setViewport(1, 2, 8, 9);
  renderer.setScissor(2, 1, 7, 8);
  renderer.setScissorTest(true);
  renderer.setClearColor(0x123456, 0.25);
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(target);

  assert.equal(renderer.replaceLostCanvas(fresh.canvas, fresh.context), false);
  assert.equal(old.canvas.emit('webglcontextlost'), true);
  assert.equal(renderer.replaceLostCanvas(fresh.canvas, fresh.context), false);
  old.setLost(true);
  assert.equal(renderer.replaceLostCanvas(fresh.canvas, old.context), false);
  fresh.setLost(true);
  assert.equal(renderer.replaceLostCanvas(fresh.canvas, fresh.context), false);
  fresh.setLost(false);
  renderer.xr.enabled = true;
  assert.equal(renderer.replaceLostCanvas(fresh.canvas, fresh.context), false);
  renderer.xr.enabled = false;

  const broken = createCanvas();
  broken.context.createFramebuffer = () => { throw new Error('framebuffer setup failed'); };
  assert.throws(() => renderer.replaceLostCanvas(broken.canvas, broken.context), /framebuffer setup failed/);
  assert.equal(renderer.domElement, old.canvas);
  assert.equal(renderer.getContext(), old.context);
  assert.equal(renderer.properties, originalProperties);
  assert.equal(old.listeners.size, 3);
  assert.equal(broken.listeners.size, 0);

  assert.equal(renderer.replaceLostCanvas(fresh.canvas, fresh.context), true);

  assert.equal(renderer.domElement, fresh.canvas);
  assert.equal(renderer.getContext(), fresh.context);
  assert.equal(renderer.getRenderTarget(), null);
  assert.notEqual(renderer.properties, originalProperties);
  assert.equal(renderer.properties.get(target).__webglFramebuffer, undefined);
  assert.deepEqual([fresh.canvas.width, fresh.canvas.height], [30, 24]);
  assert.deepEqual(fresh.viewports.at(-1), [2, 4, 16, 18]);
  assert.deepEqual(renderer.getScissor(new Vector4()).toArray(), [2, 1, 7, 8]);
  assert.equal(renderer.getScissorTest(), true);
  assert.equal(renderer.getClearColor(new Color()).getHex(), 0x123456);
  assert.equal(renderer.getClearAlpha(), 0.25);
  assert.equal(renderer.info.autoReset, false);
  assert.equal(renderer.shadowMap.enabled, true);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  assert.equal(fresh.framebuffers.length, 3);
  renderer.setRenderTarget(target, 0, 1);

  const freshProperties = renderer.properties;
  assert.equal(old.canvas.emit('webglcontextlost'), false);
  old.canvas.emit('webglcontextrestored');
  assert.equal(renderer.properties, freshProperties);
  assert.equal(old.listeners.size, 0);
  assert.equal(fresh.listeners.size, 3);

  fresh.setLost(true);
  assert.equal(fresh.canvas.emit('webglcontextlost'), true);
  fresh.setLost(false);
  fresh.canvas.emit('webglcontextrestored');
  assert.equal(renderer.domElement, fresh.canvas);
  assert.equal(renderer.getContext(), fresh.context);
  assert.equal(renderer.getRenderTarget(), null);
  assert.notEqual(renderer.properties, freshProperties);
  assert.equal(fresh.framebuffers.length, 7);
  renderer.dispose();
  assert.equal(fresh.listeners.size, 0);
});


