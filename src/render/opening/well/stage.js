import * as T from 'three';
import { createFlightRenderer } from '../../flightRenderer.js';
import { resolveWebGlRendererFlags } from '../../presentPath.js';
import { frameExtent } from '../../frameView.js';
import { SpaceRenderGraph } from '../../post/spaceRenderGraph.js';
import { rendererSectorPost } from '../../rendererSectorPost.js';
import { loadFoundryIblTexture } from '../../foundryEnvironment.js';
import { bootstrapProfileSettingsBeforeRegistry, applyFirstRunGraphicsPreset } from '../../../core/graphicsProfileBootstrap.js';
import { detectGpu } from '../../../core/videoSettingsDefaults.js';
import { resolveLookPost } from '../../../data/lookMoods.js';

// Three works out the whole gloss of a lamp for every pixel, also where its light does not reach. Here it stops there.
const everyLamp = T.ShaderChunk.lights_fragment_begin;
const lampsInReach = everyLamp.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,');

// The hall and climb each replace the Well's ambient rig and local
// lights. Only the two shadow casters have no successor. Keep their
// shader slots and shadow flags through the cut, at zero power.
export function keepShadowSlots(scene) {
  const slots = [];
  scene.traverseVisible(light => {
    if (light.isLight && light.castShadow && light.parent !== scene) {
      slots.push({ light, owner: light.parent, power: null });
    }
  });
  for (const { light } of slots) scene.attach(light);
  return () => {
    for (const slot of slots) {
      let shown = true;
      for (let o = slot.owner; o && o !== scene; o = o.parent) shown &&= o.visible;
      if (!shown) {
        slot.power ??= slot.light.intensity;
        slot.light.intensity = 0;
      } else if (slot.power !== null) {
        slot.light.intensity = slot.power;
        slot.power = null;
      }
    }
  };
}

// The dev shortcut runs before title startup. The title can instead lend its
// live surface while it is parked, keeping its last frame until first paint.
export async function roomStage(state, canvas, flight, inbound, warmSteel = true) {
  if (flight?.state?.settings?.video) {
    state.settings.video = { ...flight.state.settings.video };
  } else if (!flight) {
    const profile = { settings: state.settings };
    if (bootstrapProfileSettingsBeforeRegistry(profile)) state.settings.video = profile.settings.video;
  }
  const renderer = flight?.renderer ?? createFlightRenderer(canvas,
    resolveWebGlRendererFlags({ video: state.settings.video }));
  const previous = {
    autoClear: renderer.autoClear, toneMapping: renderer.toneMapping,
    toneMappingExposure: renderer.toneMappingExposure,
  };
  const reset = renderer.info.autoReset;
  T.ShaderChunk.lights_fragment_begin = lampsInReach;
  const shadows = renderer.shadowMap.enabled;
  state.render.gpu = detectGpu(renderer);
  if (!flight) applyFirstRunGraphicsPreset(state, state.render.gpu);
  const post = { ...rendererSectorPost, state, renderer, _foundrySet: true,
    _sectorPost: resolveLookPost({ look: 'foundry' }) };
  const scene = new T.Scene();
  scene.background = new T.Color(0x080604);
  scene.environment = await loadFoundryIblTexture(T);
  scene.environmentIntensity = 0.32;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.autoClear = renderer.info.autoReset = false;
  const graph = post._renderGraph = new SpaceRenderGraph(renderer, {
    ...post._worldGraphOptions(), warmSteel, linearOutput: !inbound,
  });
  const target = inbound ? null : new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace, depthBuffer: false,
  });
  const stats = state.render.roomStats = {};
  let sample = 0, keepSlots;
  function resize() {
    const extent = frameExtent(window, state);
    if (!extent) return;
    const { bufferWidth: w, bufferHeight: h, renderScale } = extent;
    if (!flight) {
      renderer.setSize(w, h, false);
      canvas.style.cssText = 'display:block;width:100vw;height:100vh';
    }
    target?.setSize(w, h);
    graph.setSize(w, h, { renderScale });
  }
  resize();
  return {
    scene, renderer,
    resize,
    /** Draw everything there is once, before anybody looks: a material that first appears in play stops the picture for a second. */
    async rehearse(camera, overlay) {
      if (!inbound) keepSlots ??= keepShadowSlots(scene);
      const undo = [];
      const lit = new Set();
      scene.traverseVisible(o => { if (o.isLight) lit.add(o); });
      scene.traverse(o => {
        if (o.isLight) {
          // Materials are built for a number of lamps: rehearse with the number that will burn.
          if (lit.has(o) || !o.visible) return;
          o.visible = false;
          undo.push(() => { o.visible = true; });
          return;
        }
        const { visible, frustumCulled, count } = o;
        undo.push(() => Object.assign(o, { visible, frustumCulled }, o.isInstancedMesh ? { count } : null));
        o.visible = true;
        o.frustumCulled = false;
        if (o.isInstancedMesh) o.count = Math.max(1, count);
      });
      // Side by side first: one after another they take four times as long.
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(graph.sceneTarget);
      const built = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(target);
      await built;
      this.draw(camera, overlay);
      for (const put of undo) put();
    },
    draw(camera, overlay) {
      keepSlots?.();
      post._syncPostOptions();
      renderer.shadowMap.enabled = !!state.settings.video.shadows;
      renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
      renderer.info.reset();
      graph.render(scene, camera, { outputTarget: target });
      if (overlay) {
        renderer.setRenderTarget(null);
        renderer.clearDepth();
        overlay(target.texture);
      }
      if (sample++ % 30 === 0) {
        stats.lights = 0;
        scene.traverseVisible(o => { if (o.isLight) stats.lights++; });
      }
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      stats.width = graph.sceneTarget.width;
      stats.height = graph.sceneTarget.height;
      canvas.dataset.roomFrame = JSON.stringify(stats);
    },
    releaseLighting() {
      if (T.ShaderChunk.lights_fragment_begin === lampsInReach) T.ShaderChunk.lights_fragment_begin = everyLamp;
    },
    dispose() {
      this.releaseLighting();
      target?.dispose();
      graph.dispose();
      scene.environment?.dispose();
      Object.assign(renderer, previous);
      renderer.info.autoReset = reset;
      renderer.shadowMap.enabled = shadows;
      if (!flight) renderer.dispose();
    },
  };
}
