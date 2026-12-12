import { createCinderglassJobSystem } from './cinderglassJob/runtime.js';
// Fresh simulation owners shared by the browser and Node production registries.
// Presentation stays on the browser path; importing this table never loads Three.js.
import { createShipbreakingYardSystemEntries } from './shipbreakingYard/integration.js';
import { createRigWorkshopSystem } from './rigWorkshop/integration.js';
import { createSalvageTenderSystem } from './salvageTender/runtime.js';
import { salvageOutfits } from './salvageOutfits/index.js';
import { createIndustrialDisastersSystem } from './industrialDisasters/runtime.js';
import { createCounterweightCircuitSystem } from './counterweightCircuit/runtime.js';
import { createBreakwaterSpurSystem } from './breakwaterSpur/runtime.js';

export function createProExperienceSystemEntries() {
  return [
    ...createShipbreakingYardSystemEntries(),
    ['rigWorkshop', createRigWorkshopSystem()],
    ['salvageTender', createSalvageTenderSystem()],
    ['counterweightCircuit', createCounterweightCircuitSystem()],
    ['breakwaterSpur', createBreakwaterSpurSystem()],
    ['salvageOutfits', Object.create(salvageOutfits)],
    ['industrialDisasters', createIndustrialDisastersSystem()],
    ['cinderglassJob', createCinderglassJobSystem()],
  ];
}
