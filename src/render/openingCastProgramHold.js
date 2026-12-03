// The opening sector's late cast: the story characters (Morrow R-07, Vesper SV-3) and the site
// machines on the opening approach (the Helios surveyor prism). They materialize after the
// opening veil lifts (deferred sector-enter spawns, or when the entity comes into range), so
// their first visible frame arrives on the pipeline deadline lane and pays a whole program
// link inside flight. On the serial-link route that measured 0.25-5.4 s per program at
// +0.2..10 s after lift on master 6da7e81af4 (Perf Lane m6da7).
//
// The opening species warm already builds hidden exemplars and links their programs behind the
// veil, but it releases that root after the first playable picture and disposes the exemplar
// materials, which frees the programs before the cast spawns. Holding the first exemplar's
// materials keeps those programs resident for the session. A live body builds its own
// materials (per-instance emissive and uniform state stays per instance) and finds the same
// program keys already linked. Exemplar geometry is still freed with the warm root.
//
// The hold is one material set per kind, flagged spacefaceSharedAsset so the shared teardown
// (disposeObjectNode) and the character disposers skip it.
import { MACHINE_SITES } from '../data/precursorMachines.js';
import { MORROW } from '../data/morrow.js';
import { VESPER } from '../data/vesper.js';

/** Entity data flag that marks a warm exemplar whose materials become the program hold. */
export const OPENING_CAST_PROGRAM_HOLD = 'openingCastProgramHold';

const held = new Map();

export function isOpeningCastProgramHoldEntity(entity) {
  return !!(entity && entity.data && entity.data[OPENING_CAST_PROGRAM_HOLD] === true);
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
export function holdOpeningCastPrograms(kind, root) {
  if (!kind || !root || typeof root.traverse !== 'function' || held.has(kind)) return 0;
  const materials = new Set();
  root.traverse((object) => {
    for (const material of materialsOf(object)) if (material) materials.add(material);
  });
  if (materials.size === 0) return 0;
  for (const material of materials) {
    const userData = material.userData || (material.userData = {});
    userData.spacefaceSharedAsset = true;
    userData.openingCastProgramHold = kind;
  }
  // renderer.compile() walks visible objects only. The cast keeps parts hidden until a story beat
  // reveals them (Morrow's opt-in field curtains and return front, Vesper's unfolded overtone), so a
  // hidden exemplar part never compiled and its first reveal after the lift paid compile + link
  // (6da7 linktap: inner_clearance_curtain 1.2 s, SV3 harmonic surface 0.25-5.4 s). The exemplar
  // never draws (its warm root is hidden), so every part under it is shown to the compile.
  root.traverse((object) => {
    if (object !== root && object.visible === false) {
      object.visible = true;
      (object.userData || (object.userData = {})).openingCastHoldShownForCompile = true;
    }
  });
  held.set(kind, materials);
  return materials.size;
}

/** True for a material the hold owns; character disposers must leave it alive. */
export function isHeldOpeningCastMaterial(material) {
  return !!(material && material.userData && material.userData.openingCastProgramHold != null);
}

/** Every held material (all kinds), for the veil's priority drain. */
export function heldOpeningCastMaterials() {
  const out = [];
  for (const materials of held.values()) for (const material of materials) out.push(material);
  return out;
}

export function openingCastProgramHoldStats() {
  const out = {};
  for (const [kind, materials] of held) out[kind] = materials.size;
  return out;
}

/** Test seam: forget every hold (materials are not disposed). */
export function resetOpeningCastProgramHoldsForTest() {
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

/** Machine kinds the opening sector's machine sites spawn (the cast shares Morrow's home sector). */
export function openingSiteMachineKinds(sectorId = MORROW.sectorId) {
  const kinds = new Set();
  for (const site of Object.values(MACHINE_SITES)) {
    if (!site || site.sectorId !== sectorId || !Array.isArray(site.machines)) continue;
    for (const machine of site.machines) if (machine && machine.kind) kinds.add(machine.kind);
  }
  return [...kinds].sort();
}

/**
 * Hidden exemplars for the opening warm. They carry the same type and flags the live spawn
 * resolves through visualFactory (drone + data.morrow / data.vesper; machine + data.machine.kind),
 * so they build the production body and its exact program family.
 */
export function openingCastProgramHoldExemplarSpecs(idPrefix) {
  const prefix = String(idPrefix || 'opening-cast-hold:');
  const hold = { [OPENING_CAST_PROGRAM_HOLD]: true };
  const specs = [];
  if (MORROW.sectorId) {
    specs.push({ ...base(), id: `${prefix}cast:morrow`, type: 'drone', radius: 8, team: 2,
      factionId: 'faction_free', data: { morrow: true, authoredCharacter: 'morrow', ...hold } });
  }
  if (VESPER.sectorId === MORROW.sectorId) {
    specs.push({ ...base(), id: `${prefix}cast:vesper`, type: 'drone', radius: 8, team: 2,
      factionId: 'faction_free', data: { vesper: true, vesperBell: -1, authoredCharacter: VESPER.id, ...hold } });
  }
  for (const kind of openingSiteMachineKinds()) {
    specs.push({ ...base(), id: `${prefix}cast:machine:${kind}`, type: 'machine', radius: 12,
      factionId: 'faction_verge_layers', data: { machine: { kind, t: 0, sweepT: 0, interrogated: false }, ...hold } });
  }
  return specs;
}
