// The first-haul window, one rule for every owner that asks (L2-14, lead design call 2026-12-05):
// the first haul gets exactly one fight — the scripted lane ambush. Until the haul is delivered,
// no assigned interdiction and no ambient hunter wing is authorized on the player.
//
// The window is keyed on the job state, never a timer: story beat 1 (`honest_work`, see
// src/data/missionsData.js STORY_BEATS) is the haul — its closing step is the delivery into the
// refinery intake at Ceres, which advances the beat. Before beat 1 the pilot is still in the
// cold-start opening at Helios; after it, the lane is ordinary dangerous space again.
//
// The rule lives in the encounter owner's world: encounterDirector re-exports it, and the fire
// authority (src/ai/engagementAuthority.js) reads it. It is a pure read — no writes, no rng.

/** True while the first haul is accepted and undelivered. */
export function firstHaulInProgress(state) {
  const beatIndex = state && state.story && state.story.beatIndex;
  return (beatIndex | 0) === 1;
}

/** The one scripted fight the window allows: the lane's teaching ambush cast. Encounter-owned
 *  actors carry `ai.encounterKind` stamped from the live shape id at spawn time. */
export function isFirstHaulAmbushCast(ai) {
  return !!(ai && ai.encounterKind === 'first_haul_ambush');
}
