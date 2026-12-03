// Story characters (Morrow R-07, Vesper SV-3) are procedural bodies that materialize after the
// opening veil lifts: their sector spawn is deferred past enter, so their first visible frame
// arrives on the pipeline deadline lane and pays a whole program link inside flight. On the
// serial-link route that measured 0.4-5.4 s per run at +3..10 s after lift (Perf Lane m6da7).
//
// The opening species warm already builds hidden exemplars and links their programs behind the
// veil, but it releases that root after the first playable picture and disposes the exemplar
// materials, which frees the programs before the character spawns. Holding the first exemplar's
// materials keeps those programs resident for the session. A live character builds its own
// materials (per-instance emissive and uniform state stays per instance) and finds the same
// program keys already linked. Geometry is still freed with the exemplar.
//
// The hold is one material set per character kind, flagged spacefaceSharedAsset so the shared
// teardown (disposeObjectNode) and the character disposers skip it.

/** Entity data flag that marks a warm exemplar whose materials become the program hold. */
export const CHARACTER_PROGRAM_HOLD = 'characterProgramHold';

const held = new Map();

export function isCharacterProgramHoldEntity(entity) {
  return !!(entity && entity.data && entity.data[CHARACTER_PROGRAM_HOLD] === true);
}

function materialsOf(object) {
  if (!object || !object.material) return [];
  return Array.isArray(object.material) ? object.material : [object.material];
}

/**
 * Keep the materials of the first exemplar per kind (and so their programs) for the session.
 * Later exemplars of the same kind are ordinary: their teardown disposes them as before.
 * Returns the number of materials held by this call.
 */
export function holdCharacterPrograms(kind, root) {
  if (!kind || !root || typeof root.traverse !== 'function' || held.has(kind)) return 0;
  const materials = new Set();
  root.traverse((object) => {
    for (const material of materialsOf(object)) if (material) materials.add(material);
  });
  if (materials.size === 0) return 0;
  for (const material of materials) {
    const userData = material.userData || (material.userData = {});
    userData.spacefaceSharedAsset = true;
    userData.characterProgramHold = kind;
  }
  held.set(kind, materials);
  return materials.size;
}

/** True for a material the hold owns; character disposers must leave it alive. */
export function isHeldCharacterMaterial(material) {
  return !!(material && material.userData && material.userData.characterProgramHold != null);
}

export function characterProgramHoldStats() {
  const out = {};
  for (const [kind, materials] of held) out[kind] = materials.size;
  return out;
}

/** Test seam: forget every hold (materials are not disposed). */
export function resetCharacterProgramHoldsForTest() {
  held.clear();
}

const base = () => ({
  pos: { x: 0, y: 0, z: 0 },
  prevPos: { x: 0, y: 0, z: 0 },
  vel: { x: 0, y: 0, z: 0 },
  rot: 0,
  alive: true,
  flags: {},
});

/**
 * Hidden exemplars for the opening warm. They carry the same type and character flags the live
 * spawn resolves through visualFactory (drone + data.morrow / data.vesper), so they build the
 * production body and its exact program family.
 */
export function characterProgramHoldExemplarSpecs(idPrefix) {
  const prefix = String(idPrefix || 'character-program-hold:');
  return [
    { ...base(), id: `${prefix}character:morrow`, type: 'drone', radius: 8, team: 2,
      factionId: 'faction_free', data: { morrow: true, authoredCharacter: 'morrow', [CHARACTER_PROGRAM_HOLD]: true } },
    { ...base(), id: `${prefix}character:vesper`, type: 'drone', radius: 8, team: 2,
      factionId: 'faction_free', data: { vesper: true, vesperBell: -1, authoredCharacter: 'character_vesper', [CHARACTER_PROGRAM_HOLD]: true } },
  ];
}
