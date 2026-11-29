// Replay a single mounted Foundry picture without advancing the view or world.
// This comparison runs inside the page and measures direct graph renders.
export function compareFoundryDeckOrder({ pointGuard = false } = {}) {
  const { state, registry, THREE } = window.SF;
  const owner = registry.get('render');
  const { renderer, scene } = state.render;
  const graph = owner._renderGraph;
  const camera = owner.cam?.obj;
  const set = scene.getObjectByName('Foundry industrial deck');
  const plate = set?.getObjectByName('Foundry steel plating');
  const foundation = set?.getObjectByName('Foundry deck foundation');
  if (!graph || !camera || !plate || !foundation) return { ok: false, reason: 'Foundry picture unavailable' };

  const gl = renderer.getContext();
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const originalPlate = plate.renderOrder;
  const originalFoundation = foundation.renderOrder;
  const originalShadowUpdate = renderer.shadowMap.needsUpdate;
  const frame = { time: graph.time, dt: 0 };
  const originalMaterials = [plate.material, foundation.material];
  const guardedMaterials = new Map();
  let shaderRewrites = 0;
  function guardMaterial(source) {
    let material = guardedMaterials.get(source);
    if (material) return material;
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    const pointStart = chunk.indexOf('getPointLightInfo(');
    const contribution = chunk.indexOf('RE_Direct( directLight,', pointStart);
    const end = chunk.indexOf(';', contribution);
    if (pointStart < 0 || contribution < pointStart || end < contribution) throw new Error('Missing point light contribution');
    const guardedChunk = `${chunk.slice(0, contribution)}if ( directLight.visible ) { ${chunk.slice(contribution, end + 1)} }${chunk.slice(end + 1)}`;
    material = source.clone();
    material.name = `${source.name || 'Foundry deck'} point guard`;
    material.userData = { ...source.userData };
    material.onBeforeCompile = function (shader, glRenderer) {
      source.onBeforeCompile.call(this, shader, glRenderer);
      const include = '#include <lights_fragment_begin>';
      if (!shader.fragmentShader.includes(include)) throw new Error('Deck light chunk was already specialized');
      shader.fragmentShader = shader.fragmentShader.replace(include, guardedChunk);
      shaderRewrites++;
    };
    material.customProgramCacheKey = () => `${source.customProgramCacheKey()}|diagnosticPointGuard`;
    guardedMaterials.set(source, material);
    return material;
  }
  const occluderNames = new Set(['Foundry deck trim and rollers', 'Foundry machinery and trusses',
    'Foundry bank foundations', 'Foundry static props']);
  const depthMaterials = new Map();
  const prepass = new THREE.Group();
  for (const source of pointGuard ? [] : set.children) {
    const material = source.material;
    if (!occluderNames.has(source.name) || !source.isMesh || !source.visible || !material
        || Array.isArray(material) || material.transparent || material.alphaTest > 0
        || !material.depthTest || !material.depthWrite) continue;
    let depth = depthMaterials.get(material.side);
    if (!depth) {
      depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: material.side, fog: false, toneMapped: false });
      depth.allowOverride = false;
      depthMaterials.set(material.side, depth);
    }
    const copy = source.isInstancedMesh
      ? new THREE.InstancedMesh(source.geometry, depth, source.count)
      : new THREE.Mesh(source.geometry, depth);
    if (source.isInstancedMesh) {
      copy.instanceMatrix.array.set(source.instanceMatrix.array.subarray(0, source.count * 16));
      copy.boundingSphere = source.boundingSphere;
    }
    copy.matrix.copy(source.matrix);
    copy.matrixAutoUpdate = false;
    prepass.add(copy);
  }
  set.add(prepass);
  set.children.unshift(set.children.pop());
  const render = (variant) => {
    const late = variant === 'late';
    prepass.visible = variant === 'depth';
    if (pointGuard) {
      plate.material = variant === 'point-guard' ? guardMaterial(originalMaterials[0]) : originalMaterials[0];
      foundation.material = variant === 'point-guard' ? guardMaterial(originalMaterials[1]) : originalMaterials[1];
    }
    plate.renderOrder = late ? 1 : originalPlate;
    foundation.renderOrder = late ? 2 : originalFoundation;
    renderer.shadowMap.needsUpdate = originalShadowUpdate;
    const start = performance.now();
    graph.render(scene, camera, frame);
    gl.finish();
    return performance.now() - start;
  };
  const picture = () => {
    renderer.setRenderTarget(null);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  };

  const identity = { mode: state.mode, seed: state.meta?.seed, tick: state.tick, wave: state.run?.wave,
    canvas: [width, height], camera: camera.position.toArray(), actors: state.entities.size };
  const compare = (current, candidate) => {
    let changed = 0;
    let maxDelta = 0;
    let coloredPixels = 0;
    for (let index = 0; index < current.length; index += 4) {
      if (current[index] || current[index + 1] || current[index + 2]) coloredPixels++;
      const delta = Math.max(Math.abs(current[index] - candidate[index]),
        Math.abs(current[index + 1] - candidate[index + 1]), Math.abs(current[index + 2] - candidate[index + 2]));
      if (delta > 0) changed++;
      maxDelta = Math.max(maxDelta, delta);
    }
    return { coloredPixels, changedPixels: changed, maxChannelDelta: maxDelta };
  };
  try {
    render('current');
    if (pointGuard) {
      render('point-guard');
      render('current');
    }
    const current = picture();
    const pixels = {};
    const variants = pointGuard ? ['current', 'point-guard'] : ['current', 'late', 'depth'];
    let stableComparison = null;
    for (const variant of variants) {
      render(variant);
      const actual = picture();
      pixels[variant] = compare(current, actual);
      if (variant === 'point-guard') {
        render('current');
        const after = picture();
        let stablePixels = 0;
        let changedStablePixels = 0;
        let maxStableDelta = 0;
        for (let index = 0; index < current.length; index += 4) {
          if (after[index] !== current[index] || after[index + 1] !== current[index + 1]
              || after[index + 2] !== current[index + 2]) continue;
          stablePixels++;
          const delta = Math.max(Math.abs(current[index] - actual[index]),
            Math.abs(current[index + 1] - actual[index + 1]), Math.abs(current[index + 2] - actual[index + 2]));
          if (delta) changedStablePixels++;
          maxStableDelta = Math.max(maxStableDelta, delta);
        }
        stableComparison = { stablePixels, changedStablePixels, maxStableDelta };
      }
    }
    const error = gl.getError();
    if (error !== gl.NO_ERROR) return { ok: false, reason: `WebGL error ${error}`, identity };
    if (!pixels.current.coloredPixels) return { ok: false, reason: 'No visible pixels in the reference framebuffer', identity };
    if (pointGuard && !shaderRewrites) return { ok: false, reason: 'The point guard was not compiled', identity };
    const timing = Object.fromEntries(variants.map(variant => [variant, []]));
    const order = pointGuard ? ['current', 'point-guard', 'point-guard', 'current', 'point-guard', 'current',
      'current', 'point-guard'] : ['current', 'late', 'depth', 'depth', 'late', 'current',
      'late', 'current', 'depth', 'depth', 'current', 'late'];
    for (const variant of order) timing[variant].push(render(variant));
    return { ok: true, identity, pixels, timing, prepassDraws: prepass.children.length, shaderRewrites, stableComparison };
  } finally {
    set.remove(prepass);
    for (const mesh of prepass.children) if (mesh.isInstancedMesh) mesh.dispose();
    for (const material of depthMaterials.values()) material.dispose();
    plate.renderOrder = originalPlate;
    foundation.renderOrder = originalFoundation;
    [plate.material, foundation.material] = originalMaterials;
    for (const material of guardedMaterials.values()) material.dispose();
    renderer.shadowMap.needsUpdate = originalShadowUpdate;
  }
}

// Use one live camera and its already-sampled combat frame for both pool owners.
export function compareFoundryActiveChunks() {
  const { state, registry } = window.SF;
  const owner = registry.get('render');
  const { renderer, scene } = state.render;
  const camera = owner.cam?.obj;
  const radius = owner._authoredInstanceSyncOptions?.castRadius;
  const frame = owner._entityFrame;
  const foundry = owner._foundrySet?.root;
  const deck = foundry?.getObjectByName('Foundry steel plating');
  const colorTarget = owner._renderGraph?.sceneTarget;
  if (!camera || !colorTarget || !frame?.authored?.length || !Number.isFinite(radius)
      || !foundry || foundry.parent !== scene || !foundry.visible || !deck?.visible || !deck.count) {
    return { ok: false, reason: 'No current authored world frame' };
  }
  const gl = renderer.getContext();
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const switches = globalThis.__sfRfx ||= {};
  const prior = switches.activeAuthoredChunks;
  const priorShadow = renderer.shadowMap.needsUpdate;

  function run(enabled, castRadius) {
    switches.activeAuthoredChunks = enabled;
    return { ...owner._syncAuthoredInstanceSubmission(castRadius) };
  }

  function submissions() {
    const rows = [];
    scene.traverse(node => {
      if (!node.isInstancedMesh || !node.name.startsWith('GLTFKit_') || !node.count) return;
      const array = node.instanceMatrix.array;
      const matrixWords = new Uint32Array(array.buffer, array.byteOffset, node.count * 16);
      let matrixHash = 2166136261;
      for (const word of matrixWords) matrixHash = Math.imul(matrixHash ^ word, 16777619);
      rows.push([node.id, node.count, node.visible, node.castShadow, node.frustumCulled,
        node.boundingSphere?.center.toArray(), node.boundingSphere?.radius, matrixHash >>> 0]);
    });
    return rows;
  }

  function picture() {
    renderer.shadowMap.needsUpdate = priorShadow;
    if (owner.drawPreparedFrame() !== true) throw new Error('Prepared world frame did not submit');
    const result = new Uint8Array(width * height * 4);
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, result);
    return result;
  }

  function inspectColorDraw() {
    const guard = owner._unreadyDrawableGuard;
    const residency = renderer.__sfResidencyManager;
    const player = state.render.meshes?.get(state.playerId);
    const labels = new Map([[deck, 'deck']]);
    const foundation = foundry.getObjectByName('Foundry deck foundation');
    if (foundation) labels.set(foundation, 'foundation');
    player?.traverse(node => { if (node.isMesh) labels.set(node, 'player'); });
    const samples = { before: {}, hidden: {}, reached: {}, drawn: {}, refused: {} };
    const hooks = [];
    const hide = guard?.hide;
    const noteDrawn = residency?.noteDrawn;
    const noteRefused = residency?.noteRefusedDraw;
    const count = (into, key) => { into[key] = (into[key] || 0) + 1; };
    try {
      for (const [object, label] of labels) {
        const original = object.onBeforeRender;
        hooks.push([object, original]);
        object.onBeforeRender = function (r, s, c, ...rest) {
          if (c === camera && renderer.getRenderTarget() === colorTarget) count(samples.reached, label);
          return original.call(this, r, s, c, ...rest);
        };
      }
      if (hide) guard.hide = function (scene, ...args) {
        function visible(object) {
          if (!camera.layers.test(object.layers)) return false;
          for (let current = object; current; current = current.parent) if (!current.visible) return false;
          return true;
        }
        const eligible = [];
        for (const row of labels) if (visible(row[0])) { eligible.push(row); count(samples.before, row[1]); }
        const result = hide.call(this, scene, ...args);
        for (const [object, label] of eligible) if (!visible(object)) count(samples.hidden, label);
        return result;
      };
      if (noteDrawn) residency.noteDrawn = function (object, ...rest) {
        const label = labels.get(object);
        if (label && renderer.getRenderTarget() === colorTarget) count(samples.drawn, label);
        return noteDrawn.call(this, object, ...rest);
      };
      if (noteRefused) residency.noteRefusedDraw = function (object, reason) {
        const label = labels.get(object);
        if (label && renderer.getRenderTarget() === colorTarget) count(samples.refused, `${label}:${reason}`);
        return noteRefused.call(this, object, reason);
      };
      const pixels = picture();
      return { pixels, samples };
    } finally {
      for (const [object, original] of hooks) object.onBeforeRender = original;
      if (hide) guard.hide = hide;
      if (noteDrawn) residency.noteDrawn = noteDrawn;
      if (noteRefused) residency.noteRefusedDraw = noteRefused;
    }
  }

  try {
    const baselineStats = run(false, radius);
    const baseline = submissions();
    if (!baselineStats.submittedInstanceSlots || !baseline.length) {
      return { ok: false, reason: 'No active authored instance slots in this world frame' };
    }
    const { pixels: a, samples: baselineDraw } = inspectColorDraw();
    if (!baselineDraw.drawn.deck && !baselineDraw.drawn.foundation) {
      return { ok: false, reason: 'Foundry scenery missed the color pass', tick: state.tick, baselineDraw };
    }
    const candidateStats = run(true, radius);
    const candidate = submissions();
    const b = picture();
    run(false, radius);
    const aAgain = picture();
    let stablePixels = 0;
    let changedPixels = 0;
    let maxChannelDelta = 0;
    let sceneColors = 0;
    const backdrop = [a[0], a[1], a[2]];
    for (let index = 0; index < a.length; index += 4) {
      if (Math.abs(a[index] - backdrop[0]) + Math.abs(a[index + 1] - backdrop[1])
          + Math.abs(a[index + 2] - backdrop[2]) > 12) sceneColors++;
      if (a[index] !== aAgain[index] || a[index + 1] !== aAgain[index + 1] || a[index + 2] !== aAgain[index + 2]) continue;
      stablePixels++;
      const delta = Math.max(Math.abs(a[index] - b[index]), Math.abs(a[index + 1] - b[index + 1]),
        Math.abs(a[index + 2] - b[index + 2]));
      if (delta) changedPixels++;
      maxChannelDelta = Math.max(maxChannelDelta, delta);
    }
    run(false, radius * 0.5);
    const smallBaseline = submissions();
    run(true, radius * 0.5);
    const smallCandidate = submissions();
    const timings = { baseline: [], candidate: [] };
    for (const enabled of [false, true, true, false, true, false, false, true]) {
      run(enabled, radius);
      const start = performance.now();
      for (let index = 0; index < 4; index++) run(enabled, radius);
      timings[enabled ? 'candidate' : 'baseline'].push((performance.now() - start) / 4);
    }
    const sameSubmission = JSON.stringify(baseline) === JSON.stringify(candidate);
    const sameNarrowShadowSubmission = JSON.stringify(smallBaseline) === JSON.stringify(smallCandidate);
    return { ok: sceneColors > width * height * 0.05 && stablePixels > 0 && changedPixels === 0 && sameSubmission && sameNarrowShadowSubmission
        && baselineStats.submittedInstanceSlots === candidateStats.submittedInstanceSlots,
      tick: state.tick, frameId: frame.frameId, canvas: [width, height], castRadius: radius,
      sceneColors, stablePixels, changedPixels, maxChannelDelta, sameSubmission, sameNarrowShadowSubmission,
      baselineStats, candidateStats, baselineDraw, timings };
  } finally {
    run(prior === true, radius);
    if (prior === undefined) delete switches.activeAuthoredChunks;
    else switches.activeAuthoredChunks = prior;
    renderer.shadowMap.needsUpdate = priorShadow;
  }
}
