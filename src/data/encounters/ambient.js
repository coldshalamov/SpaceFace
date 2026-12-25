import { defineEncounter } from './catalog.js';
import { ambientRows, ambientScene } from '../ambientScenes.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';

// Named modules own the four special runtimes. Ordinary scenes expand
// cast and phase data only when first fired by an external request.
export default Object.freeze(ambientRows.filter(row => !row.custom).map(row => {
  const { spec, trigger, body } = ambientScene(row);
  return Object.freeze({
    encounterOrder: row.order, spec, trigger,
    runtime: lazyVignette(spec), default: defineEncounter(trigger, body),
  });
}));
