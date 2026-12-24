import { defineEncounter } from './catalog.js';
import { createSweepWindowRuntime } from '../../systems/sweepWindowRuntime.js';
import { customAmbientScene } from '../ambientScenes.js';

const { spec, encounterOrder, trigger, body } = customAmbientScene('sweep_window');
const { phases } = spec;
const receipt = 'The runner reached the far marker on your count. Crossing filed.';
phases.find((phase) => phase.id === 'say_a').line = receipt;
body.receipts.a = receipt;

export const runtime = createSweepWindowRuntime(spec);
export { spec, encounterOrder, trigger };
export default defineEncounter(trigger, body);
