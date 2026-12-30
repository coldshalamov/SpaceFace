import { resolveMiningControls } from './miningControls.js';

// Prefer inward at the surface.
const CANDIDATES = [
  ['down', 0, 1], ['left', -1, 0], ['right', 1, 0], ['up', 0, -1],
];

export function firstTunnelControl(drill, controlMap, tier = 1) {
  const { field, avatar } = drill || {};
  if (!Array.isArray(field) || !Number.isInteger(avatar?.col) || !Number.isInteger(avatar?.row)) return null;
  const controls = resolveMiningControls(controlMap);
  for (const [direction, dc, dr] of CANDIDATES) {
    const tile = field[avatar.col + dc]?.[avatar.row + dr];
    if (!tile?.type || tile.type === 'gas' || (tile.type === 'empty' && tile.structure)
      || (tile.type !== 'empty' && (tile.tierReq || 1) > tier)) continue;
    const label = controls.directionLabel(direction);
    if (label) return { direction, label };
  }
  return null;
}
