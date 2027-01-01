import * as THREE from 'three';
import { flightProgramFactory, FLIGHT_PROGRAM_BUDGET } from './programTable.js';
import { resolveWebGlContextAttributes } from './presentPath.js';

export function createFlightRenderer(canvas, glFlags) {
  // three r184 hardcodes alpha:true in the contextAttributes it requests from getContext
  // itself, so the opaque canvas only takes effect when the context is created here. A
  // null or attribute-less result (headless/mock canvas, unsupported GL) falls back to
  // three's own creation path, which keeps its original context-error semantics.
  let glContext = null;
  try {
    const candidate = canvas && typeof canvas.getContext === 'function'
      ? canvas.getContext('webgl2', resolveWebGlContextAttributes(glFlags))
      : null;
    if (candidate && typeof candidate.getContextAttributes === 'function') glContext = candidate;
  } catch (_) {
    glContext = null;
  }
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: glContext || undefined,
    // Retain dormant opening variants until live materials take their references.
    idleProgramLimit: FLIGHT_PROGRAM_BUDGET,
    antialias: glFlags.antialias,
    alpha: glFlags.alpha === true,
    powerPreference: glFlags.powerPreference,
    preserveDrawingBuffer: glFlags.preserveDrawingBuffer,
  });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  return renderer;
}
