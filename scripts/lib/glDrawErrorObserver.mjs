// In-page draw-error observer for GL-ERROR-1.
//
// WebGL refuses a draw when two ACTIVE samplers of different types (sampler2D, sampler3D,
// sampler2DShadow, samplerCube…) resolve to the same texture unit. Chromium reports it once per
// context as a console warning and drops that draw, so the frame is quietly missing whatever the
// mesh was: an untextured slab, a vanishing plume, a hole in the backdrop. A console warning cannot
// name the program that produced it, which is why this exists.
//
// The observer wraps the real context's draw calls, drains the error queue before and after each
// draw, and on INVALID_OPERATION records the live program, every active sampler with the unit the
// driver actually assigned it, the shader's own sampler declarations, the material/object being
// drawn and the textures its uniforms hold. Unit collisions show up directly: two entries with the
// same `unit` and different `type` are the bug.
//
// This is a measurement instrument. It calls getError twice per draw, which is a synchronous
// pipeline query on a hot path: never use a run with this installed for a frame-time claim. It is
// installed by scripts/probe-gl-draw-errors.mjs through page.addInitScript, so it sees the very
// first context and every renderer THREE creates afterwards.
//
// The function is deliberately self-contained (no imports, no closure over module state): Playwright
// serialises its source into the page, where module bindings do not exist.

export function installGlDrawErrorObserver() {
  if (globalThis.__SF_GL_DRAW_ERRORS__) return globalThis.__SF_GL_DRAW_ERRORS__;
  const OPTIONS = (arguments[0] && typeof arguments[0] === 'object') ? arguments[0] : {};
  // Per-draw mode calls getError around every draw: exact attribution, but the extra pipeline
  // queries can change WHEN a driver raises a deferred validation. Per-frame mode never queries
  // inside a draw; it drains once at each renderer.render boundary and keeps a ring of the draws
  // that render issued. Use per-frame mode to reproduce and per-draw mode to confirm.
  const PER_DRAW = OPTIONS.perDraw === true;
  const PASSIVE = OPTIONS.mode === 'passive' || OPTIONS.perDraw === 'passive';
  const MINIMAL = OPTIONS.mode === 'minimal';
  const FRAME_ERRORS = !PER_DRAW && !PASSIVE && !MINIMAL;
  const RECORD_RING = !PER_DRAW && !MINIMAL;

  const MAX_WITNESSES = 16;
  const MAX_TEX_UNIFORMS = 40;
  const DRAW_METHODS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements'];
  const STATE = {
    schema: 'spaceface.gl-draw-errors.v1',
    mode: PER_DRAW ? 'per-draw' : PASSIVE ? 'passive' : MINIMAL ? 'minimal' : 'per-frame',
    installedAt: typeof performance !== 'undefined' ? performance.now() : null,
    available: false,
    contexts: 0,
    renderers: 0,
    drawsChecked: 0,
    drawsByMethod: {},
    preDrawErrors: 0,
    errorsTotal: 0,
    invalidDraws: 0,
    framesWithErrors: [],
    errorsByMethod: {},
    witnesses: [],
    frameWitnesses: [],
    drawnPrograms: [],
    materialAudits: [],
    notes: [],
    recording: true,
    stopped: false,
    phase: 'boot',
  };
  const SAMPLE_TYPE_NAMES = new Map();
  const identities = new WeakMap();
  const UNOWNED_FRAME_OWNER = { unowned: true };
  let nextIdentity = 0;
  const seen = new Set();
  const instrumentedContexts = new WeakSet();
  const rendererState = new WeakMap();
  const rendererSet = new WeakSet();
  const rendererList = [];
  const drawnProgramsSeen = new WeakSet();
  const auditedMaterials = new WeakSet();
  const instrumentedMethods = [];
  const programCache = new WeakMap();

  const note = (error) => {
    if (STATE.notes.length < 12) STATE.notes.push(String((error && error.message) || error).slice(0, 300));
  };
  const identity = (value) => {
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) return null;
    if (!identities.has(value)) identities.set(value, ++nextIdentity);
    return identities.get(value);
  };
  const text = (value, max = 160) => (typeof value === 'string' ? value.slice(0, max) : null);
  const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

  function samplerTypeName(gl, type) {
    if (SAMPLE_TYPE_NAMES.size === 0) {
      const add = (name, value) => { if (typeof value === 'number') SAMPLE_TYPE_NAMES.set(value, name); };
      add('sampler2D', gl.SAMPLER_2D);
      add('sampler3D', gl.SAMPLER_3D);
      add('samplerCube', gl.SAMPLER_CUBE);
      add('sampler2DArray', gl.SAMPLER_2D_ARRAY);
      add('sampler2DShadow', gl.SAMPLER_2D_SHADOW);
      add('sampler2DArrayShadow', gl.SAMPLER_2D_ARRAY_SHADOW);
      add('samplerCubeShadow', gl.SAMPLER_CUBE_SHADOW);
      add('isampler2D', gl.INT_SAMPLER_2D);
      add('isampler3D', gl.INT_SAMPLER_3D);
      add('isamplerCube', gl.INT_SAMPLER_CUBE);
      add('isampler2DArray', gl.INT_SAMPLER_2D_ARRAY);
      add('usampler2D', gl.UNSIGNED_INT_SAMPLER_2D);
      add('usampler3D', gl.UNSIGNED_INT_SAMPLER_3D);
      add('usamplerCube', gl.UNSIGNED_INT_SAMPLER_CUBE);
      add('usampler2DArray', gl.UNSIGNED_INT_SAMPLER_2D_ARRAY);
    }
    return SAMPLE_TYPE_NAMES.get(type) || ('0x' + Number(type).toString(16));
  }

  function describeTexture(value) {
    if (!value) return { kind: 'null' };
    const kind = value.isData3DTexture ? 'Data3DTexture'
      : value.isCompressedArrayTexture ? 'CompressedArrayTexture'
        : value.isDataArrayTexture ? 'DataArrayTexture'
          : value.isCubeTexture ? 'CubeTexture'
            : value.isDepthTexture ? 'DepthTexture'
              : value.isTexture ? 'Texture' : 'object';
    return { kind, name: text(value.name, 120), uuid: text(value.uuid, 60) };
  }

  function describeProgram(gl, program) {
    if (!program) return null;
    // Sampler units are LIVE state: three re-assigns them per material and leaves the previous
    // assignment behind. Caching them made a program that had never drawn (every sampler still on
    // its default unit 0) read as a collision, and hid the one that had. Only the shader source is
    // static, so only that is cached across reads.
    let info = programCache.get(program);
    if (info && info.sourceRead) {
      info.samplers = readActiveSamplers(gl, program);
      return info;
    }
    info = { id: identity(program), name: null, samplers: [], sourceSamplers: [], error: null };
    programCache.set(program, info);
    try {
      info.samplers = readActiveSamplers(gl, program);
      const shaders = gl.getAttachedShaders(program) || [];
      for (const shader of shaders) {
        let stage = 'shader';
        try {
          stage = gl.getShaderParameter(shader, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
        } catch (error) { note(error); }
        let source = '';
        try { source = gl.getShaderSource(shader) || ''; } catch (error) { note(error); }
        for (const line of source.split('\n')) {
          if (/uniform\s+[^;]*\bsampler\w*/.test(line)) {
            info.sourceSamplers.push(`${stage}: ${line.trim().slice(0, 200)}`);
            if (info.sourceSamplers.length >= 40) break;
          }
        }
      }
      info.sourceRead = true;
    } catch (error) {
      info.error = String((error && error.message) || error).slice(0, 240);
    }
    return info;
  }

  function readActiveSamplers(gl, program) {
    const samplers = [];
    // getUniform on a program that is not CURRENT returns the default 0 on ANGLE/SwiftShader for
    // every sampler, which reads as "every sampler shares unit 0". The census that named every
    // warm-but-unused program did exactly that. Make the program current for the read and hand
    // the previous one back, so the sampler units are the ones the driver actually holds.
    let previousProgram = null;
    let switched = false;
    try {
      previousProgram = gl.getParameter(gl.CURRENT_PROGRAM);
      if (previousProgram !== program && typeof gl.useProgram === 'function') {
        gl.useProgram(program);
        switched = true;
      }
    } catch (error) { note(error); }
    try {
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) | 0;
      for (let i = 0; i < count; i++) {
        const uniform = gl.getActiveUniform(program, i);
        if (!uniform) continue;
        const type = samplerTypeName(gl, uniform.type);
        if (!type.includes('sampler')) continue;
        let unit = null;
        try {
          const location = gl.getUniformLocation(program, uniform.name);
          if (location) unit = gl.getUniform(program, location);
        } catch (error) { note(error); }
        samplers.push({ name: text(uniform.name, 120), type, size: uniform.size | 0, unit: num(unit) });
      }
    } catch (error) { note(error); }
    if (switched) {
      try { gl.useProgram(previousProgram); } catch (error) { note(error); }
    }
    return samplers;
  }

  function programName(renderer, program) {
    try {
      const programs = renderer && renderer.info && renderer.info.programs;
      if (!programs) return null;
      for (const entry of programs) {
        if (entry && entry.program === program) {
          return { name: text(entry.name, 120), cacheKey: text(entry.cacheKey, 400), usedTimes: num(entry.usedTimes) };
        }
      }
    } catch (error) { note(error); }
    return null;
  }

  function materialTextures(material) {
    const out = [];
    if (!material || !material.uniforms) return out;
    try {
      for (const [key, entry] of Object.entries(material.uniforms)) {
        if (out.length >= MAX_TEX_UNIFORMS) break;
        const value = entry && entry.value;
        if (!value) { if (/sampl|tex|map|depth|lut|shadow/i.test(key)) out.push({ key, kind: 'null' }); continue; }
        if (value.isTexture) {
          const described = describeTexture(value);
          out.push({ key, ...described });
        }
      }
    } catch (error) { note(error); }
    return out;
  }

  function parentChain(object, limit = 5) {
    const chain = [];
    let node = object;
    while (node && chain.length < limit) {
      const data = (node.userData) || {};
      chain.push({
        name: text(node.name, 120), type: text(node.type, 40), uuid: text(node.uuid, 60),
        entityId: num(data.presentationEntityId ?? data.sfBoundEntityId ?? data.entityId ?? data.sfEntityId),
      });
      node = node.parent;
    }
    return chain;
  }

  function frameState(renderer) {
    const key = renderer || UNOWNED_FRAME_OWNER;
    let state = rendererState.get(key);
    if (!state) {
      state = { frameErrors: 0, lastFrame: -1, reportedFrames: 0 };
      rendererState.set(key, state);
    }
    return state;
  }

  function currentFrameNumber(renderer) {
    try {
      if (renderer && renderer.info && renderer.info.render) return num(renderer.info.render.frame);
    } catch (error) { note(error); }
    return null;
  }

  function recordFrame(renderer, codes) {
    const state = frameState(renderer);
    const frame = currentFrameNumber(renderer);
    state.frameErrors += 1;
    let row = null;
    for (let i = STATE.framesWithErrors.length - 1; i >= 0 && i >= STATE.framesWithErrors.length - 8; i--) {
      const candidate = STATE.framesWithErrors[i];
      if (candidate.renderer === identity(renderer) && candidate.frame === frame) { row = candidate; break; }
    }
    if (!row) {
      state.lastFrame = frame;
      if (STATE.framesWithErrors.length < 60) {
        row = {
          renderer: identity(renderer),
          frame,
          phase: STATE.phase,
          errors: 0,
          code: codes[0] ?? null,
        };
        STATE.framesWithErrors.push(row);
      }
      state.reportedFrames += 1;
    }
    if (row) row.errors += 1;
  }

  function witness(gl, renderer, method, args, codes, before, current) {
    const program = (() => { try { return gl.getParameter(gl.CURRENT_PROGRAM); } catch (error) { note(error); return null; } })();
    const material = current && current.material;
    const objectData = (current && current.object && current.object.userData) || {};
    const samplers = describeProgram(gl, program);
    if (samplers && samplers.samplers) {
      const byUnit = new Map();
      samplers.collisions = [];
      for (const sampler of samplers.samplers) {
        if (sampler.unit == null) continue;
        const previous = byUnit.get(sampler.unit);
        if (previous && previous.type !== sampler.type) {
          samplers.collisions.push({ unit: sampler.unit, a: previous.name, aType: previous.type, b: sampler.name, bType: sampler.type });
        } else if (!previous) {
          byUnit.set(sampler.unit, sampler);
        }
      }
      samplers.missingFromMaterial = material && material.uniforms
        ? samplers.samplers.filter((sampler) => !(sampler.name in material.uniforms)).map((sampler) => sampler.name)
        : null;
    }
    const key = [identity(renderer), identity(program), identity(material), method].join(':');
    if (seen.has(key)) return;
    seen.add(key);
    STATE.witnesses.push({
      at: typeof performance !== 'undefined' ? num(performance.now()) : null,
      phase: STATE.phase,
      renderer: identity(renderer),
      canvas: text(renderer && renderer.domElement && renderer.domElement.id, 80),
      frame: currentFrameNumber(renderer),
      method,
      args: Array.from(args, (value) => (typeof value === 'number' ? value : null)).slice(0, 6),
      errors: codes,
      preDrawErrors: before,
      drawCall: STATE.drawsChecked,
      program: samplers && { ...samplers, three: programName(renderer, program) },
      material: material ? {
        uuid: text(material.uuid, 60),
        name: text(material.name, 160),
        type: text(material.type, 60),
        transparent: material.transparent === true,
        blending: num(material.blending),
        technique: text(material.userData && material.userData.spacefaceTransientTechnique, 120),
        hasUniforms: !!material.uniforms,
        textures: materialTextures(material),
        slots: materialTextureSlots(material),
      } : null,
      object: {
        name: text(current && current.object && current.object.name, 160),
        type: text(current && current.object && current.object.type, 40),
        entityId: num(objectData.presentationEntityId ?? objectData.sfBoundEntityId ?? objectData.entityId ?? objectData.sfEntityId),
        parents: parentChain(current && current.object),
      },
      geometry: current && current.geometry ? {
        name: text(current.geometry.name, 120),
        uuid: text(current.geometry.uuid, 60),
        mode: num(current.geometry.drawMode),
        drawRange: current.geometry.drawRange
          ? { start: num(current.geometry.drawRange.start), count: num(current.geometry.drawRange.count) }
          : null,
        indexed: !!current.geometry.index,
      } : null,
    });
    if (STATE.witnesses.length >= MAX_WITNESSES) {
      STATE.recording = false;
      STATE.stopReason = `witness limit ${MAX_WITNESSES}`;
    }
  }

  function drainErrors(gl) {
    const codes = [];
    try {
      for (let i = 0; i < 8; i++) {
        const code = gl.getError();
        if (code === gl.NO_ERROR) break;
        codes.push(code);
      }
    } catch (error) { note(error); }
    return codes;
  }

  function collisionsFor(samplers) {
    const byUnit = new Map();
    const collisions = [];
    for (const sampler of samplers) {
      if (sampler.unit == null) continue;
      const previous = byUnit.get(sampler.unit);
      if (previous && previous.type !== sampler.type) {
        collisions.push({ unit: sampler.unit, a: previous.name, aType: previous.type, b: sampler.name, bType: sampler.type });
      } else if (!previous) byUnit.set(sampler.unit, sampler);
    }
    return collisions;
  }

  function materialTextureSlots(material) {
    const out = [];
    if (!material) return out;
    for (const slot of ['map', 'alphaMap', 'aoMap', 'lightMap', 'emissiveMap', 'normalMap',
      'bumpMap', 'displacementMap', 'roughnessMap', 'metalnessMap', 'envMap', 'transmissionMap',
      'thicknessMap', 'clearcoatMap', 'clearcoatNormalMap', 'sheenColorMap', 'specularMap',
      'specularColorMap', 'specularIntensityMap', 'iridescenceMap', 'anisotropyMap', 'gradientMap',
      'stencilMap', 'batchingTexture', 'batchingIdTexture']) {
      const texture = material[slot];
      if (texture && texture.isTexture) out.push({ slot, ...describeTexture(texture) });
    }
    const uniforms = material.uniforms;
    if (uniforms) {
      for (const [key, entry] of Object.entries(uniforms)) {
        const value = entry && entry.value;
        if (value && value.isTexture) out.push({ slot: key, ...describeTexture(value) });
      }
    }
    return out;
  }

  let frameDraws = [];
  let lastFrameDraws = [];
  const recentRenders = [];
  function captureFrameWitness(gl, renderer, boundary, draws, codes) {
    const unique = new Map();
    for (const draw of draws) {
      if (!draw.program) continue;
      const key = `${draw.program}|${draw.materialName || ''}|${draw.materialType || ''}`;
      if (!unique.has(key)) unique.set(key, draw);
    }
    const programs = [];
    const materials = [];
    for (const draw of unique.values()) {
      const info = describeProgram(gl, draw.program);
      if (!info) continue;
      programs.push({
        program: info.id,
        name: draw.threeName || (programName(renderer, draw.program)?.name ?? null),
        // The cache key spells out the light census the program was linked for (…,numSpotShadows,…).
        // A program that expects a shadow sampler while the live state has none is the refused draw.
        cacheKey: programName(renderer, draw.program)?.cacheKey ?? null,
        samplers: info.samplers,
        collisions: collisionsFor(info.samplers),
        sourceSamplers: info.sourceSamplers,
      });
      if (draw.material) materials.push({
        name: draw.materialName,
        type: draw.materialType,
        object: draw.objectName,
        textures: materialTextureSlots(draw.material),
      });
    }
    STATE.frameWitnesses.push({
      at: typeof performance !== 'undefined' ? num(performance.now()) : null,
      phase: STATE.phase,
      boundary,
      renderer: identity(renderer),
      frame: currentFrameNumber(renderer),
      errors: codes,
      draws: draws.length,
      programCount: programs.length,
      programs: programs.slice(0, 80),
      colliding: programs.filter((program) => program.collisions.length > 0),
      materials: materials.slice(0, 40),
      lastDraw: draws.length ? {
        method: draws[draws.length - 1].method,
        material: draws[draws.length - 1].materialName,
        type: draws[draws.length - 1].materialType,
        object: draws[draws.length - 1].objectName,
      } : null,
    });
    if (STATE.frameWitnesses.length > 12) STATE.frameWitnesses.shift();
  }

  const recentProgramHandles = [];
  function noteProgram(program) {
    if (!program) return;
    if (recentProgramHandles[recentProgramHandles.length - 1] === program) return;
    recentProgramHandles.push(program);
    if (recentProgramHandles.length > 128) recentProgramHandles.shift();
  }

  function captureMinimal(gl, renderer, codes) {
    const seen = new Set();
    const programs = [];
    for (const handle of recentProgramHandles) {
      if (!handle || seen.has(handle)) continue;
      seen.add(handle);
      const info = describeProgram(gl, handle);
      if (!info) continue;
      programs.push({
        program: info.id,
        name: programName(renderer, handle)?.name || null,
        samplers: info.samplers,
        collisions: collisionsFor(info.samplers),
        sourceSamplers: info.sourceSamplers,
      });
    }
    STATE.frameWitnesses.push({
      at: typeof performance !== 'undefined' ? num(performance.now()) : null,
      phase: STATE.phase,
      boundary: 'render-end',
      renderer: identity(renderer),
      frame: currentFrameNumber(renderer),
      errors: codes,
      draws: null,
      programCount: programs.length,
      programs,
      colliding: programs.filter((program) => program.collisions.length > 0),
      materials: [],
      lastDraw: null,
    });
    if (STATE.frameWitnesses.length > 12) STATE.frameWitnesses.shift();
  }

  function attachContext(gl) {
    if (!gl || instrumentedContexts.has(gl)) return;
    instrumentedContexts.add(gl);
    STATE.contexts += 1;
    STATE.available = true;
    try {
      const originalUseProgram = gl.useProgram;
      if (typeof originalUseProgram === 'function') {
        gl.useProgram = function observedUseProgram(program) {
          gl.__sfCurrentProgram = program || null;
          noteProgram(program || null);
          return originalUseProgram.apply(this, arguments);
        };
      }
    } catch (error) { note(error); }
    if (MINIMAL) return;
    for (const method of DRAW_METHODS) {
      const original = gl[method];
      if (typeof original !== 'function') continue;
      try {
        gl[method] = function observedDraw() {
          STATE.drawsChecked += 1;
          STATE.drawsByMethod[method] = (STATE.drawsByMethod[method] || 0) + 1;
          let before = [];
          if (PER_DRAW) {
            before = drainErrors(gl);
            if (before.length) STATE.preDrawErrors += before.length;
          }
          const result = original.apply(this, arguments);
          if (!PER_DRAW) {
            // No GL query here: reading the renderer's own current-program field keeps the
            // frame-mode observer out of the driver's validation path entirely.
            try {
              const program = gl.__sfCurrentProgram
                || (gl.__sfOwnerRenderer && gl.__sfOwnerRenderer.state ? gl.__sfOwnerRenderer.state.currentProgram : null);
              const current = gl.__sfCurrentDraw || null;
              const material = current && current.material;
              frameDraws.push({
                program: program || null,
                material: material || null,
                materialName: material ? text(material.name, 100) : null,
                materialType: material ? text(material.type, 50) : null,
                objectName: current && current.object ? text(current.object.name, 100) : null,
                method,
                at: typeof performance !== 'undefined' ? num(performance.now()) : null,
              });
              // Trim in one splice at the cap, not a shift per draw: a 2k-draw frame would
              // otherwise move ~1M array slots and distort the very frame timing this observes.
              if (frameDraws.length > 1024) frameDraws = frameDraws.slice(-512);
            } catch (error) { note(error); }
            return result;
          }
          try {
            if (STATE.drawnPrograms.length < 200) {
              const program = gl.getParameter(gl.CURRENT_PROGRAM);
              if (program && !drawnProgramsSeen.has(program)) {
                drawnProgramsSeen.add(program);
                const info = describeProgram(gl, program);
                if (info) STATE.drawnPrograms.push({
                  program: info.id,
                  samplers: info.samplers,
                  collisions: collisionsFor(info.samplers),
                  sourceSamplers: info.sourceSamplers,
                  phase: STATE.phase,
                });
              }
            }
          } catch (error) { note(error); }
          try {
            const current = gl.__sfCurrentDraw;
            const material = current && current.material;
            if (material && material.uniforms && (material.isShaderMaterial || material.isRawShaderMaterial)
                && !auditedMaterials.has(material) && STATE.materialAudits.length < 100) {
              auditedMaterials.add(material);
              const programNow = gl.getParameter(gl.CURRENT_PROGRAM);
              const info = programNow ? describeProgram(gl, programNow) : null;
              if (info) {
                // Built-in materials receive shadow-sampler uniforms through the program itself,
                // not their uniforms map; a custom shader has no such channel, so any active
                // sampler missing from its uniforms map would silently default to unit 0.
                const missing = info.samplers
                  .filter((sampler) => !(sampler.name in material.uniforms))
                  .map((sampler) => `${sampler.name}:${sampler.type}`);
                if (missing.length) STATE.materialAudits.push({
                  material: text(material.name, 160),
                  type: text(material.type, 60),
                  program: info.id,
                  programName: programName(gl.__sfOwnerRenderer || null, programNow),
                  missing,
                  samplers: info.samplers,
                  phase: STATE.phase,
                });
              }
            }
          } catch (error) { note(error); }
          const after = drainErrors(gl);
          if (after.length) {
            STATE.errorsTotal += after.length;
            STATE.errorsByMethod[method] = (STATE.errorsByMethod[method] || 0) + after.length;
            const renderer = gl.__sfOwnerRenderer || null;
            recordFrame(renderer, after);
            if (after.includes(gl.INVALID_OPERATION)) {
              STATE.invalidDraws += 1;
              if (STATE.recording && STATE.witnesses.length < MAX_WITNESSES) {
                try {
                  const current = gl.__sfCurrentDraw || null;
                  witness(gl, renderer, method, arguments, after, before, current);
                } catch (error) { note(error); }
              }
            }
          }
          return result;
        };
        if (instrumentedMethods.indexOf(method) < 0) instrumentedMethods.push(method);
      } catch (error) { note(error); }
    }
  }

  // Every WebGL context, including the boot artwork's and any lab/second window. Patching the
  // canvas factory (not the prototype) keeps this local to contexts this page creates.
  try {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function observedGetContext(type) {
      const context = originalGetContext.apply(this, arguments);
      try {
        if (context && (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl')) attachContext(context);
      } catch (error) { note(error); }
      return context;
    };
  } catch (error) { note(error); }

  function attachRenderer(renderer) {
    if (!renderer || !renderer.getContext || rendererSet.has(renderer)) return;
    rendererSet.add(renderer);
    rendererList.push(renderer);
    STATE.renderers += 1;
    try {
      const gl = renderer.getContext();
      if (gl) {
        gl.__sfOwnerRenderer = renderer;
        attachContext(gl);
      }
      // Material/object attribution: three routes every mesh draw through renderBufferDirect, so
      // stashing the arguments there is enough to know WHAT was refused when the wrapper sees it.
      const originalRenderBufferDirect = renderer.renderBufferDirect;
      if (!MINIMAL && typeof originalRenderBufferDirect === 'function') {
        renderer.renderBufferDirect = function observedRenderBufferDirect(camera, scene, geometry, material, object, group) {
          const gl = this.getContext();
          const previous = gl.__sfCurrentDraw;
          gl.__sfCurrentDraw = { camera, scene, geometry, material, object, group };
          try { return Reflect.apply(originalRenderBufferDirect, this, arguments); }
          finally { gl.__sfCurrentDraw = previous; }
        };
      }
      const originalRender = renderer.render;
      if (typeof originalRender === 'function') {
        renderer.render = function observedRender() {
          const state = frameState(this);
          state.frameErrors = 0;
          const gl = this.getContext();
          if (MINIMAL) {
            const result = Reflect.apply(originalRender, this, arguments);
            const after = drainErrors(gl);
            if (after.length) {
              STATE.errorsTotal += after.length;
              STATE.errorsByMethod['render-end'] = (STATE.errorsByMethod['render-end'] || 0) + after.length;
              if (after.includes(gl.INVALID_OPERATION)) STATE.invalidDraws += 1;
              captureMinimal(gl, this, after);
            }
            return result;
          }
          if (!PER_DRAW) {
            frameDraws = [];
            if (FRAME_ERRORS) {
              // One drain per render call, never inside a draw. An error left by the previous
              // render call is attributed to that call's ring; an error raised by this call is
              // read immediately after it returns, before any other program re-uploads units.
              const pending = drainErrors(gl);
              if (pending.length) {
                STATE.errorsTotal += pending.length;
                STATE.errorsByMethod['render-boundary'] = (STATE.errorsByMethod['render-boundary'] || 0) + pending.length;
                if (pending.includes(gl.INVALID_OPERATION)) STATE.invalidDraws += 1;
                recordFrame(this, pending);
                captureFrameWitness(gl, this, 'render-start', lastFrameDraws, pending);
              }
            }
            const result = Reflect.apply(originalRender, this, arguments);
            if (FRAME_ERRORS) {
              const after = drainErrors(gl);
              if (after.length) {
                STATE.errorsTotal += after.length;
                STATE.errorsByMethod['render-end'] = (STATE.errorsByMethod['render-end'] || 0) + after.length;
                if (after.includes(gl.INVALID_OPERATION)) STATE.invalidDraws += 1;
                recordFrame(this, after);
                captureFrameWitness(gl, this, 'render-end', frameDraws, after);
              }
            }
            lastFrameDraws = frameDraws;
            recentRenders.push({
              at: typeof performance !== 'undefined' ? num(performance.now()) : null,
              phase: STATE.phase,
              renderer: identity(this),
              rendererObject: this,
              gl,
              frame: currentFrameNumber(this),
              draws: frameDraws.slice(),
            });
            if (recentRenders.length > 32) recentRenders.shift();
            frameDraws = [];
            return result;
          }
          return Reflect.apply(originalRender, this, arguments);
        };
      }
    } catch (error) { note(error); }
  }

  try {
    const target = globalThis.__THREE_DEVTOOLS__ || new EventTarget();
    if (!globalThis.__THREE_DEVTOOLS__) globalThis.__THREE_DEVTOOLS__ = target;
    target.addEventListener('observe', (event) => {
      try { attachRenderer(event && event.detail); } catch (error) { note(error); }
    });
  } catch (error) { note(error); }

  // THREE may already have been constructed before this script runs (an in-page reload with a
  // cached module graph); SF_DEBUG exposes the live state, so pick that renderer up too.
  try {
    const live = globalThis.SF && globalThis.SF.state && globalThis.SF.state.render && globalThis.SF.state.render.renderer;
    if (live) attachRenderer(live);
  } catch (error) { note(error); }

  const api = {
    snapshot() {
      return JSON.parse(JSON.stringify({
        ...STATE,
        instrumentedMethods: instrumentedMethods.slice(),
      }));
    },
    // Program-level census that does not depend on catching the refused draw: every linked
    // program in every observed renderer, with its active samplers and assigned units. Two entries
    // on one unit with different types are exactly the condition Chromium refuses.
    scanPrograms() {
      const programs = [];
      for (const renderer of rendererList) {
        let entries = [];
        try { entries = renderer.info && renderer.info.programs ? Array.from(renderer.info.programs) : []; }
        catch (error) { note(error); }
        const gl = renderer.getContext();
        for (const entry of entries) {
          let info = null;
          try { info = describeProgram(gl, entry.program); } catch (error) { note(error); continue; }
          if (!info) continue;
          const byUnit = new Map();
          const collisions = [];
          for (const sampler of info.samplers) {
            if (sampler.unit == null) continue;
            const previous = byUnit.get(sampler.unit);
            if (previous && previous.type !== sampler.type) {
              collisions.push({ unit: sampler.unit, a: previous.name, aType: previous.type, b: sampler.name, bType: sampler.type });
            } else if (!previous) {
              byUnit.set(sampler.unit, sampler);
            }
          }
          programs.push({
            renderer: identity(renderer),
            name: text(entry.name, 120),
            cacheKey: text(entry.cacheKey, 200),
            usedTimes: num(entry.usedTimes),
            samplers: info.samplers,
            collisions,
            sourceSamplers: info.sourceSamplers,
          });
        }
      }
      return JSON.parse(JSON.stringify({
        programs: programs.filter((program) => program.samplers.length > 0),
        collisions: programs.filter((program) => program.collisions.length > 0),
        programCount: programs.length,
      }));
    },
    setPhase(name) { STATE.phase = String(name || '').slice(0, 40); return STATE.phase; },
    // Passive-mode attribution: the draws of the last few render calls with each unique
    // program's samplers and current units. Called immediately after a driver warning (or at
    // the end of a run) while those programs' unit assignments are still in place.
    snapshotRenders() {
      const renders = [];
      for (const render of recentRenders) {
        const unique = new Map();
        for (const draw of render.draws) {
          if (!draw.program) continue;
          const key = `${draw.program}|${draw.materialName || ''}|${draw.materialType || ''}`;
          if (!unique.has(key)) unique.set(key, draw);
        }
        const gl = null;
        void gl;
        const programs = [];
        const materials = [];
        const colliding = [];
        for (const draw of unique.values()) {
          const info = describeProgram(render.gl, draw.program);
          const entry = {
            name: draw.threeName || (render.rendererObject ? programName(render.rendererObject, draw.program)?.name : null),
            material: draw.materialName,
            materialType: draw.materialType,
            object: draw.objectName,
            method: draw.method,
            samplers: info ? info.samplers : null,
            collisions: info ? collisionsFor(info.samplers) : [],
          };
          programs.push(entry);
          if (entry.collisions.length) colliding.push(entry);
          if (draw.material) materials.push({
            name: draw.materialName,
            type: draw.materialType,
            object: draw.objectName,
            textures: materialTextureSlots(draw.material),
          });
        }
        renders.push({
          at: render.at,
          phase: render.phase,
          renderer: render.renderer,
          frame: render.frame,
          draws: render.draws.length,
          programs,
          colliding,
          materials: materials.slice(0, 60),
        });
      }
      return JSON.parse(JSON.stringify({ mode: STATE.mode, renders, frameWitnesses: STATE.frameWitnesses }));
    },
    arm() { STATE.recording = true; STATE.stopReason = null; return true; },
    stop() {
      STATE.stopped = true;
      STATE.recording = false;
      return true;
    },
    attachKnownRenderer() {
      try {
        const live = globalThis.SF && globalThis.SF.state && globalThis.SF.state.render && globalThis.SF.state.render.renderer;
        if (live) attachRenderer(live);
        return !!live;
      } catch (error) { note(error); return false; }
    },
  };
  globalThis.__SF_GL_DRAW_ERRORS__ = api;

  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('pagehide', () => api.stop(), { once: true });
  }
  return api;
}
