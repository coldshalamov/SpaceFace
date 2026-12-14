import test from 'node:test';
import assert from 'node:assert/strict';
// Source identities include the expanded Three shader chunks: resolve 'three' to the player's build.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');
const { flightProgramFactory } = await import('../src/render/programTable.js');
const { SpaceRenderGraph } = await import('../src/render/post/spaceRenderGraph.js');

// A WebGL2 stand-in that records which shared-program branch (sfEffectMode) each draw runs with.
// Every linked program reports the same active uniforms; Three uploads only those the material's
// bound uniforms carry, exactly as on a real driver.
function recordingContext() {
  const canvas = {
    width: 64, height: 64, style: {},
    addEventListener() {}, removeEventListener() {}, setAttribute() {},
  };
  const constants = new Map();
  const names = new Map();
  const constant = (name) => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  const active = [
    { name: 'sfEffectMode', type: 0x1404, size: 1 },
    { name: 'uExposure', type: 0x1406, size: 1 },
    { name: 'tScene', type: 0x8b5e, size: 1 },
    { name: 'tDiffuse', type: 0x8b5e, size: 1 },
  ];
  const programValues = new Map();
  const draws = [];
  let current = null;
  let framebuffer = null;
  const valuesOf = (program) => {
    if (!programValues.has(program)) programValues.set(program, {});
    return programValues.get(program);
  };
  const draw = () => draws.push({
    program: current, mode: valuesOf(current).sfEffectMode, canvas: framebuffer === null,
  });
  const context = new Proxy({
    canvas,
    drawingBufferWidth: 64,
    drawingBufferHeight: 64,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      switch (names.get(value)) {
        case 'VERSION': return 'WebGL 2.0 stub';
        case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
        default: return 16;
      }
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS')) return active.length;
      if (value === constant('ACTIVE_ATTRIBUTES')) return 1;
      return true;
    },
    getActiveUniform: (_program, index) => active[index],
    getActiveAttrib: () => ({ name: 'position', type: 0x8b51, size: 1 }),
    getAttribLocation: () => 0,
    getUniformLocation: (_program, name) => name,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
    useProgram(program) { current = program; },
    bindFramebuffer(_target, value) { framebuffer = value ?? null; },
    uniform1i(location, value) { valuesOf(current)[location] = value; },
    drawArrays: draw,
    drawElements: draw,
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { canvas, context, draws };
}

function compositeFixture() {
  const { canvas, context, draws } = recordingContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const graph = new SpaceRenderGraph(renderer, { ao: false, bloom: true, renderScale: 1 });
  graph.setSize(64, 64);
  // The graph's composite binds whatever the attached atmosphere reports and flips SF_ATMOSPHERE
  // to match: an industrial dust field, then open vacuum.
  const atmosphere = { dusty: false };
  graph.attachAtmosphere({
    setScaleCap() {}, setSize() {}, invalidateHistory() {},
    hasRenderWork: () => false, render: () => null,
    bindComposite(u) { u.uNocturneAtmosphere.value = atmosphere.dusty ? 1 : 0; },
  });
  const bloomTarget = graph.bloomTargets[0];
  assert.ok(bloomTarget, 'the bloom chain is live');
  const presentFrame = (slowTimeMask = null) => {
    // The last post pass before the composite is a bloom upsample on the same shared program.
    graph.quad.render(renderer, graph.bloomUpsampleMaterial, bloomTarget);
    const bloomDraw = draws.at(-1);
    assert.equal(graph._renderComposite(null, slowTimeMask), true);
    return { bloomDraw, compositeDraw: draws.at(-1) };
  };
  return {
    graph, atmosphere, presentFrame, draws,
    dispose() { graph.dispose(); renderer.dispose(); },
  };
}

// Every composite variant the game switches into during flight: walking into dust, aiming
// telekinesis (the bullet-time mask) and the photo filter. Each must hand the picture back.
const ROUND_TRIPS = [
  ['SF_ATMOSPHERE', 'the atmosphere leaves', (h, on) => { h.atmosphere.dusty = on; }],
  ['SF_SLOW_TIME_MASK', 'telekinesis aim ends', (h, on) => { h.mask = on ? new THREE.Texture() : null; }],
  ['SF_PHOTO_GRADE', 'the photo filter closes', (h, on) => { h.graph.setPhotoFilters({ enabled: on }); }],
];

for (const [define, event, set] of ROUND_TRIPS) {
  test(`the composite draws the world again after ${event} (${define} round trip)`, () => {
    const h = compositeFixture();
    h.mask = null;
    const first = h.presentFrame();
    assert.equal(first.bloomDraw.mode, 2, 'the bloom upsample runs its own branch');
    assert.strictEqual(first.compositeDraw.program, first.bloomDraw.program,
      'the composite and bloom share one flight-table program');
    assert.equal(first.compositeDraw.mode, 0, 'the composite runs the composite branch');

    set(h, true);
    h.presentFrame(h.mask);
    assert.equal(h.graph.compositeMaterial.defines[define], 1, `the ${define} variant was drawn`);

    set(h, false);
    const back = h.presentFrame(h.mask);
    assert.equal(h.graph.compositeMaterial.defines[define], undefined);
    assert.strictEqual(back.compositeDraw.program, back.bloomDraw.program,
      'the composite is back on the shared program');
    assert.equal(back.compositeDraw.mode, 0,
      `after ${event}, the composite must draw the world, not the bloom pass before it`);
    h.dispose();
  });
}

test('a frame whose world pass did not complete leaves the last picture on screen', () => {
  const h = compositeFixture();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const canvasDraws = () => h.draws.filter(draw => draw.canvas);

  assert.equal(h.graph.render(scene, camera, {}), true);
  assert.equal(canvasDraws().length, 1, 'a completed frame presents exactly one picture');

  assert.equal(h.graph.render(scene, camera, { confirmWorld: () => false }), false);
  assert.equal(canvasDraws().length, 1,
    'a refused world pass draws nothing to the screen, so the previous world picture stays up');
  h.dispose();
});
