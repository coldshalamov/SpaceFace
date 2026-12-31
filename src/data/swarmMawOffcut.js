// The Iron Maw's left jaw is one of the pieces of its hull. Its 40 tonnes count
// in full on the Rope. The arena keeps it through the next round, then reaps
// it with the other wrecks. Older saves can have a plain offcut in this slot.
export const SWARM_MAW_OFFCUT = Object.freeze({
  radius: 14,
  mass: 40,
  label: "Maw's jaw",
  speed: 60,
  partId: 'maw_jaw',
  keepRoundsAfter: 1,
  legacyKeepThroughWave: 6,
});
export const SWARM_MAW_OFFCUT_TAG = 'swarmMawOffcut';
/** The data key carrying the last round through which the arena cull keeps this offcut. */
export const SWARM_MAW_OFFCUT_KEEP_KEY = 'swarmMawOffcutKeepThroughWave';

/** The last round the cull keeps an offcut for: its stamp, else the pre-stamp round six. */
export function swarmMawOffcutKeepThroughWave(entity) {
  const stamped = Number(entity?.data?.[SWARM_MAW_OFFCUT_KEEP_KEY]);
  return Number.isInteger(stamped) ? stamped : SWARM_MAW_OFFCUT.legacyKeepThroughWave;
}
