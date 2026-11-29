// AMD CACAO also supports deriving geometric normals from the provided scene depth:
// https://gpuopen.com/manuals/fidelityfx_sdk/techniques/combined-adaptive-compute-ambient-occlusion/
// This experiment changes only the normal input to the shipped AO shader.
const depthNormals = /* glsl */`
  uniform vec2 uDepthTexel;

  bool validNormalDepth(vec2 uv, float depth) {
    vec2 edge = uDepthTexel * 0.25;
    return depth < 0.999999 && all(greaterThan(uv, edge))
      && all(lessThan(uv, vec2(1.0) - edge));
  }

  vec3 stableDepthTangent(vec2 uv, float depth, vec3 point, vec2 stepUv) {
    vec2 minusUv = uv - stepUv;
    vec2 plusUv = uv + stepUv;
    vec2 minusFarUv = uv - 2.0 * stepUv;
    vec2 plusFarUv = uv + 2.0 * stepUv;
    float minusZ = texture2D(tDepth, minusUv).x;
    float plusZ = texture2D(tDepth, plusUv).x;
    float minusFarZ = texture2D(tDepth, minusFarUv).x;
    float plusFarZ = texture2D(tDepth, plusFarUv).x;
    bool minusValid = validNormalDepth(minusUv, minusZ);
    bool plusValid = validNormalDepth(plusUv, plusZ);
    // Device Z is affine across a projected triangle. A second sample distinguishes
    // a steep continuous surface from a nearby silhouette crossing.
    float minusError = validNormalDepth(minusFarUv, minusFarZ)
      ? abs(2.0 * minusZ - minusFarZ - depth) : 1.0 + abs(minusZ - depth);
    float plusError = validNormalDepth(plusFarUv, plusFarZ)
      ? abs(2.0 * plusZ - plusFarZ - depth) : 1.0 + abs(plusZ - depth);
    if (minusValid && (!plusValid || minusError < plusError)) {
      return point - viewPosition(minusUv, minusZ);
    }
    if (plusValid) return viewPosition(plusUv, plusZ) - point;
    return viewPosition(plusUv, depth) - point;
  }

  vec3 geometricDepthNormal(vec2 uv, float depth) {
    vec2 centerUv = (floor(uv / uDepthTexel) + 0.5) * uDepthTexel;
    vec3 point = viewPosition(centerUv, depth);
    vec3 dx = stableDepthTangent(centerUv, depth, point, vec2(uDepthTexel.x, 0.0));
    vec3 dy = stableDepthTangent(centerUv, depth, point, vec2(0.0, uDepthTexel.y));
    vec3 n = cross(dx, dy);
    float len2 = dot(n, n);
    if (len2 <= 1e-20) return vec3(0.0, 0.0, 1.0);
    n *= inversesqrt(len2);
    return dot(n, -point) < 0.0 ? -n : n;
  }
`;

function makeCandidate(source, THREE, sceneTarget) {
  const normal = 'normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0)';
  if (!source.fragmentShader.includes(normal)) throw new Error('Shipped AO normal lookup changed');
  const material = source.clone();
  material.name = 'Depth normal replay';
  material.uniforms.uDepthTexel = { value: new THREE.Vector2(1 / sceneTarget.width, 1 / sceneTarget.height) };
  material.fragmentShader = source.fragmentShader.replace('void main()', depthNormals + '\n  void main()')
    .replace(normal, 'geometricDepthNormal(vUv, depth)');
  return material;
}

function makeTimers(gl, { skipCandidateNormals, limit }) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return null;
  const queries = [];
  let active = null;
  let origin;
  return {
    forFrame(variant, sample) { origin = { variant, sample }; },
    begin(label) {
      if (active || queries.length >= limit || (skipCandidateNormals && origin.variant === 'candidate' && label === 'graphNormal')) return false;
      const query = gl.createQuery();
      if (!query) return false;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      active = query;
      queries.push({ query, label, ...origin });
      return true;
    },
    end() {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      active = null;
    },
    dispose() {
      this.end();
      for (const { query } of queries) gl.deleteQuery(query);
    },
    async collect() {
      const deadline = performance.now() + 2500;
      while (true) {
        if (gl.isContextLost()) return { status: 'context-lost', samples: [] };
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return { status: 'disjoint', samples: [] };
        if (queries.every(({ query }) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) {
          const samples = queries.map(({ query, ...meta }) => ({
            ...meta, ms: gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6,
          }));
          if (gl.isContextLost()) return { status: 'context-lost', samples: [] };
          if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return { status: 'disjoint', samples: [] };
          return { status: samples.length ? 'available' : 'unavailable', samples };
        }
        if (performance.now() >= deadline) return { status: 'timeout', samples: [] };
        await new Promise(resolve => setTimeout(resolve, 16));
      }
    },
  };
}

function cropRect(rect, width, height) {
  const [x, y, w, h] = rect.map(Math.round);
  const left = Math.max(0, x), top = Math.max(0, y);
  const right = Math.min(width, x + w), bottom = Math.min(height, y + h);
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) {
    throw new Error('Picture crop misses the framebuffer');
  }
  return [left, top, right - left, bottom - top];
}

function inspect(a, b, again, width, height, [x, y, w, h], channels = 3) {
  let firstMin = 255, firstMax = 0, secondMin = 255, secondMax = 0;
  let changed = 0, stable = 0, stableChanged = 0, maxDelta = 0, absDelta = 0, maxStableDelta = 0, stableAbsDelta = 0;
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) {
      const i = ((height - 1 - row) * width + col) * 4;
      let same = true, delta = 0, pixelAbsDelta = 0;
      for (let channel = 0; channel < channels; channel++) {
        const index = i + channel;
        const d = Math.abs(a[index] - b[index]);
        same &&= a[index] === again[index];
        delta = Math.max(delta, d);
        pixelAbsDelta += d;
      }
      const first = Math.round(a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722);
      const second = Math.round(b[i] * 0.2126 + b[i + 1] * 0.7152 + b[i + 2] * 0.0722);
      firstMin = Math.min(firstMin, first);
      firstMax = Math.max(firstMax, first);
      secondMin = Math.min(secondMin, second);
      secondMax = Math.max(secondMax, second);
      changed += Number(delta > 0);
      stable += Number(same);
      stableChanged += Number(same && delta > 0);
      absDelta += pixelAbsDelta;
      maxDelta = Math.max(maxDelta, delta);
      if (same) {
        maxStableDelta = Math.max(maxStableDelta, delta);
        stableAbsDelta += pixelAbsDelta;
      }
    }
  }
  return {
    pixels: w * h, baselineLuma: [firstMin, firstMax], candidateLuma: [secondMin, secondMax],
    changed, stable, stableChanged, maxChannelDelta: maxDelta, meanChannelDelta: absDelta / (w * h * channels),
    maxStableChannelDelta: maxStableDelta, meanStableChannelDelta: stable ? stableAbsDelta / (stable * channels) : null,
  };
}

function png(pixels, width, height, [x, y, w, h]) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  const picture = context.createImageData(w, h);
  for (let row = 0; row < h; row++) {
    const start = ((height - 1 - y - row) * width + x) * 4;
    picture.data.set(pixels.subarray(start, start + w * 4), row * w * 4);
  }
  context.putImageData(picture, 0, 0);
  return canvas.toDataURL('image/png');
}

// Run in the page after an ordinary prepared Foundry fight picture. The caller owns
// pausing the game and must keep the same graph, scene and camera mounted through polling.
// Crop coordinates are framebuffer pixels measured from the top left of a full-size frame.
export async function compareDepthNormals(options) {
  return compareReplay(options, 'depth-normals');
}

export async function compareAoTargetFormats(options) {
  return compareReplay(options, 'ao-formats');
}

export async function compareDeepFieldOrder(options) {
  const { createOpaqueStateSort } = await import('../../src/render/opaqueStateSort.js');
  return compareReplay(options, 'deep-field-order', createOpaqueStateSort);
}

export async function compareRigidNormalSubmission(options) {
  return compareReplay(options, 'rigid-normal-submission');
}

export async function compareCompiledWorldDrawCommands(options) {
  return compareReplay(options, 'compiled-world-draw-commands');
}

function checkGl(gl, stage) {
  if (gl.isContextLost()) throw new Error(`WebGL context lost during ${stage}`);
  const error = gl.getError();
  if (error !== gl.NO_ERROR) throw new Error(`WebGL error 0x${error.toString(16)} during ${stage}`);
}

function inspectAoAttachment(renderer, gl, target) {
  renderer.setRenderTarget(target);
  const status = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER);
  checkGl(gl, 'AO framebuffer allocation');
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`AO framebuffer incomplete (0x${status.toString(16)})`);
  const attachment = parameter => gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, parameter);
  const bits = [gl.FRAMEBUFFER_ATTACHMENT_RED_SIZE, gl.FRAMEBUFFER_ATTACHMENT_GREEN_SIZE,
    gl.FRAMEBUFFER_ATTACHMENT_BLUE_SIZE, gl.FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE].map(attachment);
  const componentType = attachment(gl.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE);
  const colorEncoding = attachment(gl.FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING);
  const objectType = attachment(gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
  checkGl(gl, 'AO framebuffer attachment inspection');
  const byteTexture = componentType === gl.UNSIGNED_NORMALIZED && colorEncoding === gl.LINEAR && objectType === gl.TEXTURE;
  const format = byteTexture && bits[0] === 8
    ? bits.slice(1).every(bit => bit === 8) ? 'RGBA8' : bits.slice(1).every(bit => bit === 0) ? 'R8' : null
    : null;
  return { format, bits, componentType, colorEncoding, objectType, size: [target.width, target.height] };
}

function makeDeepFieldOrder(renderer, scene, camera, sceneTarget, sky, THREE, createOpaqueStateSort) {
  const worldList = renderer.renderLists.get(scene, 0);
  const capture = renderer.renderAndCaptureList;
  const canonicalSort = createOpaqueStateSort(renderer);
  const sort = worldList.sort;
  const order = { sky: sky.name, candidateDraws: [] };
  const probe = { variant: 'baseline', order, sceneSubmissionMs: null, sorted: false };

  const replacing = ({ object, material }) => object.isMesh && material.visible &&
    (material.blending === THREE.NoBlending || material.blending === THREE.NormalBlending) &&
    material.transparent === false && !(material.transmission > 0) && material.colorWrite === true &&
    material.depthTest === true && material.depthWrite === true && material.stencilWrite === false &&
    (material.depthFunc === THREE.LessDepth || material.depthFunc === THREE.LessEqualDepth) &&
    !material.polygonOffset && !material.alphaToCoverage && !material.alphaHash && !(material.alphaTest > 0) &&
    !material.isShaderMaterial && !material.isRawShaderMaterial &&
    (object.onBeforeRender === THREE.Object3D.prototype.onBeforeRender ||
      (object.isBatchedMesh && object.onBeforeRender === THREE.BatchedMesh.prototype.onBeforeRender)) &&
    object.onAfterRender === THREE.Object3D.prototype.onAfterRender &&
    material.onBeforeRender === THREE.Material.prototype.onBeforeRender;

  probe.capture = function (world, cam) {
    if (world !== scene || cam !== camera || renderer.getRenderTarget() !== sceneTarget || world.overrideMaterial) {
      return capture.call(this, world, cam);
    }
    let moved = null;
    let record = null;
    let captured;
    function sortOpaque(opaque) {
      canonicalSort(opaque);
      const from = opaque.findIndex(item => item.object === sky && item.material === sky.material);
      probe.sorted = from >= 0;
      if (probe.variant !== 'candidate' || from < 0) return;
      let end = from + 1;
      while (end < opaque.length && replacing(opaque[end])) end++;
      const barrier = opaque[end];
      const to = end - 1;
      record = { from, to, crossed: to - from, barrier: barrier ? {
        object: barrier.object.name || barrier.object.type,
        material: barrier.material.name || barrier.material.type,
      } : null, normalReplayRestored: false };
      if (to > from) {
        moved = opaque[from];
        opaque.copyWithin(from, from + 1, to + 1);
        opaque[to] = moved;
      }
    }
    sortOpaque.sortsWholeList = true;
    worldList.sort = function (_opaqueSort, transparentSort) {
      return sort.call(this, sortOpaque, transparentSort);
    };
    try {
      const start = performance.now();
      captured = capture.call(this, world, cam);
      probe.sceneSubmissionMs = performance.now() - start;
      return captured;
    } finally {
      worldList.sort = sort;
      if (moved) {
        // Three's background may prepend a draw after sorting and before capture.
        const restore = opaque => {
          const to = opaque?.indexOf(moved) ?? -1;
          if (to < record.crossed) return false;
          const from = to - record.crossed;
          opaque.copyWithin(from + 1, from, to);
          opaque[from] = moved;
          return true;
        };
        const worldListRestored = restore(worldList.opaque);
        record.normalReplayRestored = restore(captured?.opaque) && worldListRestored;
      } else if (record) {
        record.normalReplayRestored = captured?.opaque?.some(item => item.object === sky) === true;
      }
      if (record) order.candidateDraws.push(record);
    }
  };
  return probe;
}

async function compareReplay({ floorCrop, playerCrop, pairs = 4, visualOnly = false, sceneGpuSplit = false } = {}, experiment, createOpaqueStateSort) {
  const aoFormats = experiment === 'ao-formats';
  const depthNormals = experiment === 'depth-normals';
  const deepOrder = experiment === 'deep-field-order';
  const rigidNormal = experiment === 'rigid-normal-submission';
  const compiledWorld = experiment === 'compiled-world-draw-commands';
  const readNormalAttachment = rigidNormal || compiledWorld;
  const exactFramebuffer = aoFormats || deepOrder || readNormalAttachment;
  const { state, registry, THREE } = window.SF;
  const owner = registry.get('render');
  const { renderer, scene } = state.render;
  const graph = owner._renderGraph;
  const camera = owner.cam?.obj;
  const deck = scene.getObjectByName('Foundry steel plating');
  const foundation = scene.getObjectByName('Foundry deck foundation');
  const player = state.render.meshes?.get(state.playerId);
  if (!graph?.options.ao || !graph.sceneTarget?.depthTexture || !graph.normalTarget || !graph.aoTarget || !graph.aoBlurTarget ||
      graph.renderer !== renderer || !camera?.isPerspectiveCamera || !deck || !player ||
      typeof renderer.renderCapturedList !== 'function' || typeof renderer.renderAndCaptureList !== 'function') {
    return { ok: false, reason: 'Mounted Foundry graph, AO, perspective camera, floor and player required' };
  }
  const gl = renderer.getContext();
  if (exactFramebuffer && (!renderer.capabilities.isWebGL2 || typeof gl.framebufferTextureLayer !== 'function')) {
    return { ok: false, reason: 'Replay requires WebGL 2' };
  }
  const normalTarget = graph.normalTarget;
  if (readNormalAttachment && (normalTarget.samples || normalTarget.texture.type !== THREE.UnsignedByteType
      || normalTarget.texture.format !== THREE.RGBAFormat)) {
    return { ok: false, reason: 'Draw command replay requires the mounted single-sample RGBA8 normal target' };
  }
  if (compiledWorld && typeof renderer.renderCompiledWorld !== 'function') {
    return { ok: false, reason: 'Compiled world submission is unavailable' };
  }
  const atmosphereHistory = graph.atmosphere && (typeof graph.atmosphere.hasRenderWork !== 'function'
    || graph.atmosphere.hasRenderWork(graph.sceneTarget.depthTexture, camera));
  if (gl.isContextLost() || atmosphereHistory || renderer.xr?.isPresenting ||
      renderer.capabilities.logarithmicDepthBuffer || renderer.capabilities.reverseDepthBuffer ||
      renderer.getRenderTarget() || renderer.getScissorTest() || gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING)) {
    return { ok: false, reason: 'Replay requires the ordinary Foundry backbuffer with forward hardware depth and no atmosphere history' };
  }

  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  const view = renderer.getCurrentViewport(new THREE.Vector4());
  if (view.x !== 0 || view.y !== 0 || view.z !== width || view.w !== height) {
    return { ok: false, reason: 'Replay requires the full-size viewport' };
  }
  const sky = owner.spaceBg?.layerMesh;
  const skyMaterial = sky?.material;
  if (deepOrder && (!renderer.sortObjects || !renderer.renderLists?.get || scene.overrideMaterial ||
      sky?.name !== 'L0-L2_deep-field-composite' || !skyMaterial ||
      skyMaterial.blending !== THREE.NoBlending || skyMaterial.transparent || !skyMaterial.colorWrite ||
      !skyMaterial.depthTest || skyMaterial.depthWrite || skyMaterial.depthFunc !== THREE.LessEqualDepth ||
      skyMaterial.stencilWrite || skyMaterial.polygonOffset ||
      !skyMaterial.customProgramCacheKey?.()?.endsWith('|background-far-depth-v1'))) {
    return { ok: false, reason: 'Deep-field replay requires the mounted opaque far-depth sky and ordinary color list' };
  }
  const projected = new THREE.Vector3().setFromMatrixPosition(player.matrixWorld).project(camera);
  const px = (projected.x + 1) * width / 2;
  const py = (1 - projected.y) * height / 2;
  const rects = {
    frame: [0, 0, width, height],
    floor: cropRect(floorCrop ?? [width * 0.2, height * 0.55, width * 0.6, height * 0.35], width, height),
    player: cropRect(playerCrop ?? [px - 64, py - 64, 128, 128], width, height),
  };
  const identity = {
    tick: state.tick, mode: state.mode, seed: state.meta?.seed, wave: state.run?.wave,
    canvas: [width, height], scene: [graph.sceneTarget.width, graph.sceneTarget.height],
    ao: [graph.aoTarget.width, graph.aoTarget.height], msaaSamples: graph.sceneTarget.samples,
    camera: camera.position.toArray(), projectedPlayer: [px, py],
  };
  const source = graph.aoMaterial;
  const depthMaterial = depthNormals ? makeCandidate(source, THREE, graph.sceneTarget) : null;
  const deepField = deepOrder ? makeDeepFieldOrder(renderer, scene, camera, graph.sceneTarget, sky, THREE, createOpaqueStateSort) : null;
  const baseTargets = [graph.aoTarget, graph.aoBlurTarget];
  const scalarTargets = [];
  const aoUniforms = [graph.blurMaterial.uniforms.tAo, graph.compositeMaterial.uniforms.tAo];
  const aoUniformValues = aoUniforms.map(uniform => uniform.value);
  const savedQuad = graph.quad.mesh.material;
  const savedTarget = renderer.setRenderTarget;
  const previousTarget = renderer.getRenderTarget();
  const previousCubeFace = renderer.getActiveCubeFace();
  const previousMipmap = renderer.getActiveMipmapLevel();
  const savedClear = renderer.clear;
  const savedCapture = renderer.renderAndCaptureList;
  const savedReplay = renderer.renderCapturedList;
  const savedRetain = renderer.__sfRetainRigidNormalSubmission;
  const savedCompiled = graph.options.compiledWorldDrawCommands;
  const savedDraw = renderer.renderBufferDirect;
  const savedError = renderer.debug.onShaderError;
  const savedCheck = renderer.debug.checkShaderErrors;
  const graphTime = graph.time;
  const frame = { time: graphTime, dt: 0, combatVignette: owner._postFrameOptions?.combatVignette };
  const shadowMap = renderer.shadowMap;
  const shadows = [[shadowMap, shadowMap.needsUpdate]];
  scene.traverse(node => { if (node.isLight && node.shadow) shadows.push([node.shadow, node.shadow.needsUpdate]); });
  const resetShadows = () => { for (const [shadow, update] of shadows) shadow.needsUpdate = update; };
  const drawLabels = new Map([[deck, 'floor'], [foundation, 'floor']]);
  player.traverse(node => { if (node.isMesh) drawLabels.set(node, 'player'); });

  let variant = 'baseline', skipping = false, skipped = 0, activeCounts = null;
  let rigidReplay = null, compiledReceipt = null;
  let splitTimers, splitReceipt, splitPass;
  let shaderError = null;
  function draw(next, timer = null) {
    variant = next;
    if (aoFormats) [graph.aoTarget, graph.aoBlurTarget] = next === 'candidate' ? scalarTargets : baseTargets;
    if (depthNormals) graph.aoMaterial = next === 'candidate' ? depthMaterial : source;
    if (rigidNormal) {
      renderer.__sfRetainRigidNormalSubmission = next === 'candidate';
      rigidReplay = null;
    }
    const compiledBefore = compiledWorld ? { ...graph._worldDrawCommands?.metrics } : null;
    if (compiledWorld) {
      graph.options.compiledWorldDrawCommands = next === 'candidate';
      renderer.__sfRetainRigidNormalSubmission = false;
    }
    if (deepField) {
      deepField.variant = next;
      deepField.sorted = false;
      deepField.sceneSubmissionMs = null;
    }
    resetShadows();
    if (compiledWorld && shadowMap.enabled) {
      for (const [shadow] of shadows) shadow.needsUpdate = true;
    }
    shaderError = null;
    const before = skipped;
    const start = performance.now();
    const submitted = graph.render(scene, camera, frame, timer);
    const submissionMs = performance.now() - start;
    if (compiledWorld) {
      const metrics = graph._worldDrawCommands?.metrics;
      compiledReceipt = Object.fromEntries(['color', 'normal', 'depth', 'program', 'projectionGroups', 'projectionMeshes'].map(name =>
        [name, (metrics?.[name] ?? 0) - (compiledBefore?.[name] ?? 0)]));
    }
    if ((visualOnly || splitPass) && submitted !== true) throw new Error('The replay did not submit an authored picture');
    if (shaderError) throw new Error(shaderError);
    if (skipping || skipped - before !== Number(depthNormals && next === 'candidate')) {
      throw new Error('Normal replay hook did not match the render graph');
    }
    if (deepField && (!deepField.sorted || deepField.sceneSubmissionMs === null ||
        (next === 'candidate' && !deepField.order.candidateDraws.at(-1)?.normalReplayRestored))) {
      throw new Error('Deep-field color list or original normal replay order was unavailable');
    }
    if (rigidNormal && (!Number.isSafeInteger(rigidReplay?.hits) || (next === 'baseline' && rigidReplay.hits !== 0))) {
      throw new Error('Expected a rigid normal replay receipt for the current arm');
    }
    return submissionMs;
  }

  function capture(next) {
    const submitted = { floor: 0, player: 0 };
    activeCounts = submitted;
    try { draw(next); }
    finally { activeCounts = null; }
    if (exactFramebuffer) checkGl(gl, `${next} graph render`);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (exactFramebuffer) checkGl(gl, `${next} default color readback`);
    let normals;
    if (readNormalAttachment) {
      normals = new Uint8Array(normalTarget.width * normalTarget.height * 4);
      renderer.readRenderTargetPixels(normalTarget, 0, 0, normalTarget.width, normalTarget.height, normals);
    }
    if (exactFramebuffer && readNormalAttachment) checkGl(gl, `${next} normal attachment readback`);
    return { pixels, submitted, normals, rigidReplay, compiledReceipt };
  }

  function submitSceneGpuSplit() {
    const deckRoot = owner._foundrySet?.root;
    const actorRoots = new Set(state.render.meshes?.values());
    const scope = {
      deck: { root: deckRoot?.name ?? null, drawables: 0 },
      actors: { source: 'state.render.meshes', roots: actorRoots.size, drawables: 0 },
    };
    const draws = {};
    const receipt = { status: 'unavailable', scope, draws };
    if (!deckRoot || !actorRoots.size) return receipt;
    const labels = new Map();
    const addDrawables = (root, label) => root.traverse(object => {
      if ((!object.isMesh && !object.isLine && !object.isPoints && !object.isSprite) || labels.has(object)) return;
      labels.set(object, label);
      scope[label].drawables++;
    });
    addDrawables(deckRoot, 'deck');
    for (const root of actorRoots) if (root?.isObject3D) addDrawables(root, 'actors');
    splitTimers = makeTimers(gl, { limit: 4 });
    if (!splitTimers || !scope.deck.drawables || !scope.actors.drawables) return receipt;
    const sceneTimer = {
      begin(label) { return label === 'graphScene' && splitTimers.begin(label); },
      end() { splitTimers.end(); },
    };
    const variants = [
      ['full', null], ['deckOmitted', 'deck'], ['actorsOmitted', 'actors'], ['fullRepeat', null],
    ];
    for (const [sample, [name, omit]] of variants.entries()) {
      const counts = { skipped: 0, submitted: { deck: 0, actors: 0 } };
      draws[name] = counts;
      splitPass = { labels, omit, counts };
      splitTimers.forFrame(name, sample);
      try { draw('baseline', sceneTimer); }
      finally { splitPass = null; }
    }
    return receipt;
  }

  const cpu = { baseline: [], candidate: [] };
  const cpuScene = { baseline: [], candidate: [] };
  const normalReplays = { baseline: [], candidate: [] };
  let baseline, candidate, repeat;
  let timers, formats;
  try {
    if (exactFramebuffer) checkGl(gl, `${experiment} preflight`);
    if (aoFormats) {
      if (baseTargets.some(target => target.samples || target.textures.length !== 1 ||
          target.texture.type !== THREE.UnsignedByteType || target.texture.format !== THREE.RGBAFormat)) {
        return { ok: false, reason: 'AO format replay requires the mounted RGBA unsigned-byte target pair' };
      }
      try {
        formats = { baseline: baseTargets.map(target => inspectAoAttachment(renderer, gl, target)) };
        if (formats.baseline.some(receipt => receipt.format !== 'RGBA8')) {
          return { ok: false, reason: 'Mounted AO framebuffer attachments are not RGBA8', formats };
        }
        for (const target of baseTargets) {
          const scalar = target.clone();
          scalarTargets.push(scalar);
          scalar.texture.format = THREE.RedFormat;
          if (scalar.texture.internalFormat !== null) scalar.texture.internalFormat = 'R8';
        }
        formats.candidate = scalarTargets.map(target => inspectAoAttachment(renderer, gl, target));
        if (formats.candidate.some(receipt => receipt.format !== 'R8')) {
          return { ok: false, reason: 'Candidate AO framebuffer attachments are not R8', formats };
        }
      } finally {
        renderer.setRenderTarget(null);
      }
    } else if (deepField) {
      renderer.renderAndCaptureList = deepField.capture;
    } else if (rigidNormal) {
      renderer.renderCapturedList = function (...args) {
        const start = performance.now();
        const hits = savedReplay.apply(this, args);
        if (this.__sfGraphNormalPass === true) rigidReplay = { hits, submissionMs: performance.now() - start };
        return hits;
      };
    } else if (depthNormals) {
      renderer.setRenderTarget = function (target, ...rest) {
        if (variant === 'candidate' && target === graph.normalTarget) {
          skipping = true;
          return;
        }
        return savedTarget.call(this, target, ...rest);
      };
      renderer.clear = function (...args) {
        if (!skipping) return savedClear.apply(this, args);
      };
      renderer.renderCapturedList = function (...args) {
        if (!skipping) return savedReplay.apply(this, args);
        skipping = false;
        skipped++;
      };
    }
    renderer.renderBufferDirect = function (cam, world, geometry, material, object, group, ...rest) {
      const label = activeCounts && drawLabels.get(object);
      const inColor = (label || splitPass) && cam === camera && renderer.getRenderTarget() === graph.sceneTarget;
      const splitLabel = inColor && splitPass?.labels.get(object);
      if (splitLabel && splitPass.omit === splitLabel) {
        splitPass.counts.skipped++;
        return;
      }
      const watched = inColor && (label || splitLabel);
      const calls = watched ? renderer.info.render.calls : 0;
      const result = savedDraw.call(this, cam, world, geometry, material, object, group, ...rest);
      if (watched && renderer.info.render.calls > calls) {
        if (label) activeCounts[label]++;
        if (splitLabel) splitPass.counts.submitted[splitLabel]++;
      }
      return result;
    };
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = function (context, program, vertex, fragment) {
      shaderError = context.getProgramInfoLog(program) || context.getShaderInfoLog(fragment) || 'Shader failed to link';
      savedError?.call(this, context, program, vertex, fragment);
    };

    // Complete both shader warmups and readbacks before the timed sample queue.
    savedTarget.call(renderer, null);
    baseline = capture('baseline');
    candidate = capture('candidate');
    repeat = capture('baseline');
    const exercised = (!deepField || deepField.order.candidateDraws[0].crossed > 0)
      && (!rigidNormal || candidate.rigidReplay.hits > 0)
      && (!compiledWorld || Object.values(candidate.compiledReceipt).every(count => count > 0));
    if (exercised && !visualOnly) timers = makeTimers(gl, { skipCandidateNormals: depthNormals, limit: exactFramebuffer ? 256 : 192 });
    const count = visualOnly ? 0 : Math.max(1, Math.min(8, Number.isInteger(pairs) ? pairs : 4));
    const orderFor = sample => sample % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate'];
    for (let sample = 0; exercised && sample < count; sample++) {
      for (const next of orderFor(sample)) {
        timers?.forFrame(next, sample);
        cpu[next].push(draw(next, timers));
        if (deepField) cpuScene[next].push(deepField.sceneSubmissionMs);
        if (rigidNormal) normalReplays[next].push(rigidReplay);
      }
    }
    // Elapsed queries cannot nest. Measure the whole graph in a second paired queue.
    if (exactFramebuffer && timers) {
      for (let sample = 0; sample < count; sample++) {
        for (const next of orderFor(sample + 1)) {
          timers.forFrame(next, sample);
          const timed = timers.begin('graphFrame');
          try { draw(next); }
          finally { if (timed) timers.end(); }
        }
      }
    }
    gl.flush();
    // Leave the displayed picture on the ordinary graph path.
    if (variant === 'candidate') draw('baseline');
    if (compiledWorld && sceneGpuSplit) splitReceipt = submitSceneGpuSplit();
    if (exactFramebuffer) checkGl(gl, `${experiment} timing submissions`);
  } catch (error) {
    timers?.dispose();
    splitTimers?.dispose();
    if (exactFramebuffer && variant === 'candidate' && !gl.isContextLost()) {
      try { draw('baseline'); } catch { /* Preserve the original failure. */ }
    }
    throw error;
  } finally {
    renderer.setRenderTarget = savedTarget;
    savedTarget.call(renderer, previousTarget, previousCubeFace, previousMipmap);
    renderer.clear = savedClear;
    renderer.renderAndCaptureList = savedCapture;
    renderer.renderCapturedList = savedReplay;
    if (compiledWorld) {
      if (savedCompiled === undefined) delete graph.options.compiledWorldDrawCommands;
      else graph.options.compiledWorldDrawCommands = savedCompiled;
    }
    if (readNormalAttachment) {
      if (savedRetain === undefined) delete renderer.__sfRetainRigidNormalSubmission;
      else renderer.__sfRetainRigidNormalSubmission = savedRetain;
    }
    renderer.renderBufferDirect = savedDraw;
    renderer.debug.onShaderError = savedError;
    renderer.debug.checkShaderErrors = savedCheck;
    graph.aoMaterial = source;
    [graph.aoTarget, graph.aoBlurTarget] = baseTargets;
    for (const [i, uniform] of aoUniforms.entries()) uniform.value = aoUniformValues[i];
    graph.quad.mesh.material = savedQuad;
    graph.time = graphTime;
    resetShadows();
    depthMaterial?.dispose();
    for (const target of scalarTargets) target.dispose();
  }

  try {
    const pixels = Object.fromEntries(Object.entries(rects).map(([name, rect]) =>
      [name, inspect(baseline.pixels, candidate.pixels, repeat.pixels, width, height, rect, exactFramebuffer ? 4 : 3)]));
    const frames = Object.fromEntries([['baseline', baseline], ['candidate', candidate]].map(([name, picture]) =>
      [name, Object.fromEntries(Object.entries(rects).map(([key, rect]) =>
        [key, png(picture.pixels, width, height, rect)]))]));
    const nonempty = ['floor', 'player'].every(key => baseline.submitted[key] > 0 && candidate.submitted[key] > 0
      && pixels[key].baselineLuma[1] - pixels[key].baselineLuma[0] >= 8
      && pixels[key].candidateLuma[1] - pixels[key].candidateLuma[0] >= 8);
    const submitted = { baseline: baseline.submitted, candidate: candidate.submitted, baselineRepeat: repeat.submitted };
    const gpu = timers ? await timers.collect() : { status: 'unavailable', samples: [] };
    const result = { ok: nonempty, identity, rects, pixels, frames, skipped, cpuSubmissionMs: cpu, submitted, gpu };
    if (exactFramebuffer) {
      const parity = {
        candidateExact: pixels.frame.changed === 0,
        baselineRepeatExact: pixels.frame.stable === pixels.frame.pixels,
      };
      result.ok &&= parity.candidateExact && parity.baselineRepeatExact;
      result.parity = parity;
      result.gpuFrame = { ...gpu, samples: gpu.samples.filter(sample => sample.label === 'graphFrame') };
      result.gpu = { ...gpu, samples: gpu.samples.filter(sample => sample.label !== 'graphFrame') };
    }
    if (aoFormats) result.formats = formats;
    if (compiledWorld) {
      const { width: nw, height: nh } = normalTarget;
      const attachment = inspect(baseline.normals, candidate.normals, repeat.normals, nw, nh, [0, 0, nw, nh], 4);
      result.normalAttachment = attachment;
      result.compiledDraws = { baseline: baseline.compiledReceipt, candidate: candidate.compiledReceipt,
        baselineRepeat: repeat.compiledReceipt };
      const exercised = Object.keys(candidate.compiledReceipt).every(name => candidate.compiledReceipt[name] > 0
        && baseline.compiledReceipt[name] === 0 && repeat.compiledReceipt[name] === 0);
      result.ok &&= exercised && attachment.changed === 0 && attachment.stable === attachment.pixels;
      if (!exercised) result.reason = 'One or more compiled passes did not submit a draw';
      if (splitReceipt) {
        const splitGpu = splitTimers ? await splitTimers.collect() : { status: 'unavailable', samples: [] };
        const { draws } = splitReceipt;
        const exercisedOmissions = draws.deckOmitted?.skipped > 0 && draws.actorsOmitted?.skipped > 0
          && draws.full.submitted.deck > 0 && draws.full.submitted.actors > 0;
        result.sceneGpuSplit = {
          ...splitReceipt, ...splitGpu,
          status: splitGpu.status === 'available' && (splitGpu.samples.length !== 4 || !exercisedOmissions)
            ? 'incomplete' : splitGpu.status,
        };
      }
    }
    if (rigidNormal) {
      const { width: nw, height: nh } = normalTarget;
      const attachment = inspect(baseline.normals, candidate.normals, repeat.normals, nw, nh, [0, 0, nw, nh], 4);
      result.normalAttachment = attachment;
      result.normalReplays = normalReplays;
      result.rigidHits = { baseline: baseline.rigidReplay.hits, candidate: candidate.rigidReplay.hits,
        baselineRepeat: repeat.rigidReplay.hits };
      result.ok &&= attachment.changed === 0 && attachment.stable === attachment.pixels
        && attachment.baselineLuma[1] > attachment.baselineLuma[0] && candidate.rigidReplay.hits > 0
        && normalReplays.candidate.every(sample => sample.hits > 0);
      if (candidate.rigidReplay.hits === 0) result.reason = 'The authored picture contained no retained rigid submissions';
    }
    if (deepField) {
      result.order = deepField.order;
      result.cpuSceneSubmissionMs = cpuScene;
      if (deepField.order.candidateDraws.some(draw => draw.crossed === 0)) {
        result.ok = false;
        result.reason = 'No safe opaque draw followed the deep-field sky';
      }
    }
    return result;
  } finally {
    timers?.dispose();
    splitTimers?.dispose();
  }
}
