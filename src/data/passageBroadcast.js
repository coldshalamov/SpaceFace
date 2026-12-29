// The receiver catches one deliberate reply from each of these three loads.
// Entry points use the passage or vault frame, outside its last obstruction.
const stations = Object.freeze({
  passage_kepler_scar: Object.freeze({ x: -68, z: 314, hint: 'Draw it across the bank rail' }),
  passage_nyx_march: Object.freeze({ x: -115, z: -297, hint: 'Draw it close, then shoot a blue drum' }),
  vault_sker_haven: Object.freeze({ x: -126, z: -286, hint: 'Turn behind a screen' }),
});

export function passageBroadcast(state, id) {
  return Object.hasOwn(stations, id) && !state.story?.flags?.[id + '_broadcast'] ? stations[id] : null;
}
