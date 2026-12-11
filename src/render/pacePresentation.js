import { readTimeEffectScale } from '../core/timeEffects.js';

// One short edge pulse for each change in the shared pace request.
export function createPacePresentation(state, doc = globalThis.document) {
  let active = false;
  let shedSequence = state.paceShedSequence || 0;
  let remaining = 0;
  let edge = null;
  return {
    frame(dt) {
      const next = state.mode === 'flight' && readTimeEffectScale(state, 'runtime:pace-assist') < 1;
      const shed = state.paceShedSequence || 0;
      if (next !== active || shed !== shedSequence) {
        active = next;
        shedSequence = shed;
        remaining = 0.55;
      }
      if (remaining > 0 && !edge && doc?.body) {
        edge = doc.createElement('div');
        edge.setAttribute('aria-hidden', 'true');
        edge.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:20;background:radial-gradient(ellipse at center,transparent 76%,rgba(78,190,220,.55) 100%);opacity:0';
        doc.body.appendChild(edge);
      }
      if (edge) {
        remaining = Math.max(0, remaining - Math.max(0, Number(dt) || 0));
        edge.style.opacity = String(Math.sin(Math.PI * remaining / 0.55) * 0.48);
      }
    },
  };
}
