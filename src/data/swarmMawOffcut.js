// PRI-11c — what the Maw leaves. When the round-five champion dies, ONE of the ordinary
// boss chunks the aftermath owner already spawns is re-authored as a hand-sized offcut:
// small enough to be a wall you can hide behind and light enough to throw. It is an
// ordinary dynamic wreck body in every other way — the arena's own cull owns its life.
// `keepRoundsAfter` is the whole promise: the wave cull skips it through the round after the
// Maw's own round (round six for a round-five Maw), then it releases through the same despawnAt
// sweep as every wreck. W-2 2026-12-06: the window is stamped on the offcut from its fight's
// round, so a Maw fielded on any round keeps its offcut for the next one.
// `legacyKeepThroughWave` serves offcuts in saves made before the stamp existed.
export const SWARM_MAW_OFFCUT = Object.freeze({
  radius: 7,
  mass: 35,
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
