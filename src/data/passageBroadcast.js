// The receiver catches one deliberate reply from each of these loads.
// Entry points use the passage or vault frame, outside its last obstruction.
const corsair = { archetype: 'corsair_raider', name: 'Corsair', level: 4 };
const stations = Object.freeze({
  passage_kepler_scar: Object.freeze({ ...corsair, x: -68, z: 314, hint: 'Draw it across the bank rail' }),
  passage_nyx_march: Object.freeze({ ...corsair, x: -115, z: -297, hint: 'Draw it close, then shoot a blue drum' }),
  vault_sker_haven: Object.freeze({ ...corsair, x: -308, z: -8, post: Object.freeze([-102, -8]),
    hint: 'Dive or use cover to break its tow' }),
  passage_ashfall_reach: Object.freeze({ archetype: 'wasp_swarmer', name: 'Wasp', level: 10,
    x: 24, z: -307, hint: 'Shoot slag as it passes the truss' }),
});

export function passageBroadcast(state, id) {
  return Object.hasOwn(stations, id) && !state.story?.flags?.[id + '_broadcast'] ? stations[id] : null;
}
