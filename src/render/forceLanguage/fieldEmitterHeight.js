import { readPresentedPose } from '../presentedFrameRecord.js';

const pose = { x: 0, y: 0, z: 0, rot: 0 };

// fields.active publishes the kernel's planar centre. Only the scoop, clearing
// cones and anchored fields ride a hull. A deployed tool stays where it landed.
export function fieldEmitterHeight(field, state) {
  if (Number.isFinite(field.center?.y)) return field.center.y;
  if (field.kind === 'seed') {
    const y = state?.massSeed?.lockPos?.y;
    return Number.isFinite(y) ? y : 0;
  }
  const id = field.id;
  if (typeof id !== 'string' || field.sourceId == null || field.ownerId !== field.sourceId) return 0;
  const source = state?.entities?.get?.(field.sourceId);
  if (!source?.pos || source.type !== 'ship') return 0;
  if (field.kind === 'sheet') {
    if (field.sourceId !== state.playerId || !id.startsWith('field_skim_')) return 0;
  } else if (field.kind === 'cone') {
    if (!id.startsWith('field_cone_')) return 0;
  } else {
    const data = source.data;
    if (!data?.fieldAnchor && data?.lootTableId !== 'field_anchor_controller'
        && data?.enemyTypeId !== 'field_anchor_controller') return 0;
    if (!id.startsWith('field_anchor_') && id !== data.fieldAnchor?.fieldId) return 0;
  }
  // A dying source can still have a final drawn pose. Release slots keep a
  // value snapshot once the kernel removes the field and sweeps the actor.
  const y = readPresentedPose(source, state, pose).y;
  return Number.isFinite(y) ? y : 0;
}
