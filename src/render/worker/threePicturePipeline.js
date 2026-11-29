import * as THREE from 'three';
import { ADVENTURE_FLIGHT_PICTURE_RECIPE, FOUNDRY_FLIGHT_PICTURE_RECIPE } from '../runtimeWorkers.js';
import { SpaceRenderGraph } from '../post/spaceRenderGraph.js';
import { PICTURE_ASSETS_PENDING } from './pictureSubmission.js';

function isViewport(viewport) {
  return Number.isSafeInteger(viewport?.width) && viewport.width > 0 &&
    Number.isSafeInteger(viewport.height) && viewport.height > 0 &&
    Number.isFinite(viewport.pixelRatio) && viewport.pixelRatio > 0;
}

function sameViewport(left, right) {
  return left.width === right.width && left.height === right.height && left.pixelRatio === right.pixelRatio;
}

const CONTEXT_LOSS_TIMEOUT_MS = 250;

function markTimeline(name) {
  performance.mark(name);
  performance.clearMarks(name);
}

function traceProgramQueries(renderer, gl) {
  const methods = ['getProgramInfoLog', 'getProgramParameter', 'getShaderInfoLog'];
  const descriptors = methods.map(name => Object.getOwnPropertyDescriptor(gl, name));
  const renderBufferDirect = renderer.renderBufferDirect;
  let drawObject;
  let drawPass;
  let reportedBoltNormal = false;
  const traceDraw = function (...args) {
    const scene = args[1];
    const object = args[4];
    const previousObject = drawObject;
    const previousPass = drawPass;
    drawObject = object;
    drawPass = scene == null ? 'shadow' : renderer.__sfGraphNormalPass ? 'normal' : 'color';
    const boltNormal = !reportedBoltNormal && drawPass === 'normal'
      && object?.userData?.spacefaceWeaponBoltPool === true && object.count > 0;
    const callsBefore = boltNormal ? renderer.info.render.calls : 0;
    try {
      const result = renderBufferDirect.apply(this, args);
      if (boltNormal && renderer.info.render.calls > callsBefore) {
        reportedBoltNormal = true;
        const bound = renderer.properties.get(args[3])?.currentProgram;
        const staged = renderer.userData.spacefaceTracedBoltNormalKeys ?? [];
        performance.mark('sf.picture.bolt-normal.binding', { detail: {
          id: bound?.id, cacheKey: bound?.cacheKey, staged,
          matched: staged.some(program => program.id === bound?.id && program.cacheKey === bound?.cacheKey),
        } });
        performance.clearMarks('sf.picture.bolt-normal.binding');
      }
      return result;
    }
    finally { drawObject = previousObject; drawPass = previousPass; }
  };
  renderer.renderBufferDirect = traceDraw;
  for (const name of methods) {
    const query = gl[name];
    gl[name] = function (program, ...parameters) {
      const startTime = performance.now();
      try { return query.call(this, program, ...parameters); }
      finally {
        const elapsedMs = performance.now() - startTime;
        if (elapsedMs >= 1) {
          const owner = renderer.info.programs.find(candidate => candidate.program === program
            || candidate.vertexShader === program || candidate.fragmentShader === program);
          let actor = drawObject;
          while (actor && actor.userData?.presentationEntityId == null) actor = actor.parent;
          performance.mark('sf.picture.program.query', { startTime, detail: {
            query: name, parameter: parameters[0] ?? null, elapsedMs,
            id: owner?.id, name: owner?.name, type: owner?.type,
            ...(drawObject ? { pass: drawPass, object: drawObject.name, geometry: drawObject.geometry?.type,
              instanced: drawObject.isInstancedMesh === true, actorId: actor?.userData.presentationEntityId,
              generation: actor?.userData.presentationOccupantGeneration } : null),
          } });
          performance.clearMarks('sf.picture.program.query');
        }
      }
    };
  }
  return () => {
    if (renderer.renderBufferDirect === traceDraw) renderer.renderBufferDirect = renderBufferDirect;
    for (const [index, name] of methods.entries()) {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(gl, name, descriptor);
      else delete gl[name];
    }
  };
}

async function loseRetiredContext(surface, context) {
  try {
    if (context.isContextLost()) return true;
    const extension = context.getExtension('WEBGL_lose_context');
    if (!extension) return false;
    return await new Promise(resolve => {
      const finish = released => {
        clearTimeout(timer);
        surface.removeEventListener('webglcontextlost', onLost);
        resolve(released);
      };
      const onLost = () => finish(true);
      const timer = setTimeout(() => {
        try { finish(context.isContextLost()); }
        catch { finish(false); }
      }, CONTEXT_LOSS_TIMEOUT_MS);
      surface.addEventListener('webglcontextlost', onLost);
      try { extension.loseContext(); }
      catch { finish(false); }
    });
  } catch { return false; }
}

// Recipe modules run inside the picture host. They create the same worker-local
// Scene, camera, shader callbacks, textures, effects and post producers as the
// authored renderer, using an asset manifest and codec inputs from recipe.data.
// They expose no renderer-independent serialized substitute for those objects.
export function loadShippedPictureRecipe(module) {
  if (module === FOUNDRY_FLIGHT_PICTURE_RECIPE) return import('./foundryPacketPicture.js');
  if (module === ADVENTURE_FLIGHT_PICTURE_RECIPE) return import('./adventurePacketPicture.js');
  return null;
}

export async function prepareThreePicture({
  identity, surface, recipe, quality, viewport, signal, invalidate, waitForWavePlan, waitForAdventureScene, observeContextRelease,
  postObservation,
}, loadRecipe) {
  if (!surface?.getContext || !recipe || !quality?.graph || !quality.contextAttributes || !isViewport(viewport)) return null;
  const module = await loadRecipe(recipe.module);
  if (signal.aborted || typeof module?.preparePictureScene !== 'function') return null;

  // World and normal passes own offscreen depth. The canvas receives fullscreen post only.
  const context = surface.getContext('webgl2', { ...quality.contextAttributes, depth: false });
  if (!context) return null;
  const releaseGpuOnRetire = recipe.data?.releaseGpuOnRetire === true;
  const traceTimeline = recipe.data?.traceTimeline === true;
  const observePreparation = recipe.data?.observeFailure && postObservation
    ? (phase, detail) => postObservation('picture-preparation', { phase, detail }) : undefined;
  let renderer;
  let graph;
  let sceneOwner;
  let stopProgramTrace;
  let disposed = false;
  function onLost(event) {
    event.preventDefault();
    invalidate('context-lost');
  }
  function onAbort() {
    try { dispose(); }
    catch { /* Retirement can still complete after an individual disposal fails. */ }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', onAbort);
    surface.removeEventListener('webglcontextlost', onLost);
    try { if (typeof sceneOwner?.dispose === 'function') sceneOwner.dispose(); }
    finally {
      try { graph?.dispose(); }
      finally {
        try {
          stopProgramTrace?.();
          renderer?.dispose();
        }
        finally {
          if (releaseGpuOnRetire) observeContextRelease?.(loseRetiredContext(surface, context));
        }
      }
    }
  }
  surface.addEventListener('webglcontextlost', onLost);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    // SpaceRenderGraph uses HDR half-float color attachments on its authored path.
    if (context.isContextLost() || !context.getExtension('EXT_color_buffer_float')) {
      dispose();
      return null;
    }
    renderer = new THREE.WebGLRenderer({ canvas: surface, context });
    if (traceTimeline) stopProgramTrace = traceProgramQueries(renderer, context);
    renderer.setDrawingBufferSize(viewport.width, viewport.height, viewport.pixelRatio);
    graph = new SpaceRenderGraph(renderer, quality.graph);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    graph.setSize(size.x, size.y);

    const preparedOwner = await module.preparePictureScene({ identity, data: recipe.data, renderer, graph, quality, signal, postObservation });
    if (disposed) {
      preparedOwner?.dispose?.();
      return null;
    }
    sceneOwner = preparedOwner;
    if (signal.aborted || sceneOwner?.scene?.isScene !== true || sceneOwner.camera?.isCamera !== true ||
        typeof sceneOwner.applySnapshot !== 'function' || typeof sceneOwner.confirmSubmission !== 'function' ||
        typeof sceneOwner.dispose !== 'function') {
      dispose();
      return null;
    }
    const usable = () => !disposed && !signal.aborted && !context.isContextLost();
    if (sceneOwner.prepareAdventureScene) {
      observePreparation?.('await-adventure-sector');
      const descriptor = await waitForAdventureScene?.();
      observePreparation?.('prepare-adventure-sector', descriptor?.sectorId);
      if (!usable() || !descriptor || !await sceneOwner.prepareAdventureScene(descriptor, usable)) {
        dispose();
        return null;
      }
    }
    const preparation = await graph.prepareResources({
      camera: sceneOwner.camera,
      prepareNormalSubjects: () => sceneOwner.prepareNormalSubjects?.(),
      isActive: usable,
      onPreparationStep: observePreparation,
    });
    if (!usable() || preparation.skipped) {
      dispose();
      return null;
    }
    let wavePlan;
    if (sceneOwner.prepareWavePlan) {
      observePreparation?.('await-wave-plan');
      wavePlan = await waitForWavePlan?.();
      observePreparation?.('prepare-wave-lighting', wavePlan?.wave);
      if (!usable() || !wavePlan || sceneOwner.prepareWaveLighting?.(wavePlan) === false) {
        dispose();
        return null;
      }
    }
    if (sceneOwner.prepareActionPrograms) {
      await sceneOwner.prepareActionPrograms(usable, observePreparation);
      if (!usable()) {
        dispose();
        return null;
      }
    }
    if (wavePlan) observePreparation?.('prepare-wave-stock', wavePlan.wave);
    if (wavePlan && sceneOwner.prepareWavePlan(wavePlan) === false) {
      dispose();
      return null;
    }
    observePreparation?.('await-first-submission');
    let submittedSequence = null;
    let currentViewport = viewport;
    let stagedViewport = null;
    function resizeDrawingBuffer(next) {
      if (sameViewport(next, currentViewport)) return true;
      renderer.setDrawingBufferSize(next.width, next.height, next.pixelRatio);
      renderer.getDrawingBufferSize(size);
      return context.drawingBufferWidth === size.x && context.drawingBufferHeight === size.y;
    }
    return {
      isUsable: usable,
      supportsSubmittedLine: sceneOwner.supportsSubmittedLine === true,
      resize(next) {
        if (!usable() || !isViewport(next) || typeof sceneOwner.resize !== 'function') return false;
        if (sameViewport(next, stagedViewport ?? currentViewport)) return true;
        if (sceneOwner.resize(next) !== true) return false;
        if (sceneOwner.supportsStagedResize === true) {
          stagedViewport = next;
          return usable();
        }
        if (!resizeDrawingBuffer(next)) return false;
        graph.setSize(size.x, size.y);
        currentViewport = next;
        return usable();
      },
      submit(snapshot, sequence, cameraControls) {
        submittedSequence = null;
        if (!usable()) return false;
        if (traceTimeline) markTimeline('sf.picture.apply.begin');
        let preparedViewport = false;
        const prepareViewport = stagedViewport ? () => {
          if (!usable()) return false;
          const { width, height, pixelRatio } = stagedViewport;
          graph.setSize(Math.floor(width * pixelRatio), Math.floor(height * pixelRatio));
          preparedViewport = true;
          return usable();
        } : undefined;
        const frame = sceneOwner.applySnapshot(snapshot, sequence, cameraControls, prepareViewport);
        if (frame === PICTURE_ASSETS_PENDING && usable()) return frame;
        if (!frame || typeof frame !== 'object' || typeof frame.then === 'function' || !usable()) return false;
        const viewportChanged = stagedViewport !== null;
        if (viewportChanged) {
          // Resizing the transferred surface clears its previous display buffer.
          // Do it only after the recipe selected the complete resized picture.
          if (!preparedViewport || !resizeDrawingBuffer(stagedViewport) || !usable()) return false;
          currentViewport = stagedViewport;
          stagedViewport = null;
        }
        // Draw to the transferred surface; recipes own authored passes and their
        // presentation state, but cannot replace the final display destination.
        const { scene, camera } = sceneOwner;
        if (traceTimeline) markTimeline('sf.picture.graph.begin');
        const complete = graph.render(scene, camera, { ...frame, outputTarget: null }, null, null, sceneOwner.worldGuard);
        if (traceTimeline) markTimeline('sf.picture.graph.end');
        // A composite can finish even if the world residency guard skipped a draw.
        if (complete !== true || !usable()) {
          if (recipe.data?.observeFailure) {
            postObservation?.('render-graph-rejected', { sequence, complete, contextLost: context.isContextLost() });
          }
          return false;
        }
        if (sceneOwner.confirmSubmission(sequence) !== true || !usable()) return false;
        submittedSequence = sequence;
        if (viewportChanged) sceneOwner.viewportCommitted?.();
        return true;
      },
      readSubmittedCameraFrame(sequence) {
        return usable() && submittedSequence !== null && submittedSequence === sequence
          ? sceneOwner.readCameraFrame?.() ?? null : null;
      },
      reportPendingAssets: sceneOwner.reportPendingAssets,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
