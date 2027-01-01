// The Works board draws on the game's one display canvas (src/render/uiStage.js). The bench has no
// flight renderer, so a claimed rock waited on its first picture until the shot timed out. This is
// that canvas and nothing else: one WebGL renderer, the post graph, the reflection light, and the
// same presentUiStage call the game makes each frame.
import * as THREE from 'three';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { presentUiStage } from '../src/render/uiStage.js';
import { loadReflectionAtlas, reflectionTarget } from '../src/render/reflectionAtlas.js';

let display = null;

async function openDisplay() {
  const canvas = document.createElement('canvas');
  canvas.id = 'bench-works-display';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1';
  // The game's menu dimmer lies between this canvas and the screen, so the bench has one too. A
  // Works that forgets to lift it then photographs as dark here as it plays there.
  if (!document.getElementById('modal-backdrop')) {
    const dimmer = document.createElement('div');
    dimmer.id = 'modal-backdrop';
    dimmer.style.position = 'fixed';
    document.body.prepend(dimmer);
  }
  document.body.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight, false);
  const graph = new SpaceRenderGraph(renderer, { enabled: true, ao: false });
  graph.setSize(innerWidth, innerHeight);
  const atlas = await loadReflectionAtlas(THREE);
  const light = atlas && reflectionTarget(THREE, atlas, texture => renderer.initTexture(texture));
  return { canvas, renderer, graph, envMap: light?.texture || null, frame: 0 };
}

/** Present the mounted Works board every frame until closeWorksDisplay. */
export async function openWorksDisplay(state) {
  display ||= await openDisplay();
  const { canvas, renderer, graph, envMap } = display;
  canvas.hidden = false;
  document.body.classList.add('ui-modal-open');
  state.render = { ...state.render, renderer, renderGraph: graph, envMap };
  const render = { renderer, _renderGraph: graph };
  cancelAnimationFrame(display.frame);
  const present = () => {
    presentUiStage({ render, state, frameDt: 1 / 60 });
    display.frame = requestAnimationFrame(present);
  };
  present();
}

export function closeWorksDisplay() {
  if (!display) return;
  cancelAnimationFrame(display.frame);
  display.canvas.hidden = true;
  document.body.classList.remove('ui-modal-open');
}
