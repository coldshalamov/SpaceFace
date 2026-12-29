// The press and its phase still belong to environmentalMachinery. The apron
// uses the same measured hulls and loose-wreck fields as the other flight sites.
import { deepFreeze } from '../core/deepFreeze.js';
import { SKER_SCRAP_BALER, VEIL_COLD_DRAW } from './environmentalMachinery.js';

function apron(machine, rot, layout) {
  return {
    ...layout, machine, sectorId: machine.sectorId,
    center: [machine.localPos.x, machine.localPos.z], rot, sin: Math.sin(rot), cos: Math.cos(rot),
    recovery: { commodityId: layout.load[5], amount: layout.load[6] },
  };
}

export const PRESS_TRIALS = deepFreeze({
  // The station approach looks straight through the paired cages. A pilot
  // can winch north from outside the bite or dive under the east conveyor.
  [SKER_SCRAP_BALER.sectorId]: apron(SKER_SCRAP_BALER, 0, {
    id: 'press_sker', name: 'Beat the Baler',
    load: ['scrap', 0, 92, 36, 'Pressed hull plate', 'cmdty_comp_hullplate', 1],
    gate: { z: 174, halfWidth: 32 },
    bars: [
      ['cage', -72, 174, 54, 0],
      ['cage', 72, 174, 54, 0],
      ['truss', -142, 12, 144, 90, true],
      ['rail', 137, 56, 103, 69],
      ['stern', -56, -153, 104, -27],
    ],
  }),
  // Here +Z in the layout runs from the gas bottle through the pressure
  // plate to the drain, 56 WU beyond it. Leave a side exit on either hand.
  [VEIL_COLD_DRAW.sectorId]: apron(VEIL_COLD_DRAW, VEIL_COLD_DRAW.rot, {
    id: 'press_veil', name: 'Ring the Plate',
    load: ['tank', 0, -108, 26, 'Helium flask', 'cmdty_gas_helium3', 1],
    bars: [
      ['baffle', -77, -119, 67, 62],
      ['baffle', 77, -119, 67, 118],
      ['spar', -127, 49, 152, 70, true],
      ['ice', 138, 41, 67, 0],
      ['rail', 95, 215, 102, -12],
    ],
  }),
});
