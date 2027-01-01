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

// The dev shortcut runs before title startup. The title can instead lend its
// live surface while it is parked, keeping its last frame until first paint.
export async function roomStage(state, canvas, flight, inbound) {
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
    ...post._worldGraphOptions(), warmSteel: true, linearOutput: !inbound,
  });
  const target = inbound ? null : new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace, depthBuffer: false,
  });
  const stats = state.render.roomStats = {};
  let sample = 0;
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
    draw(camera, overlay) {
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
    dispose() {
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
