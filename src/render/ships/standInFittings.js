import { BufferGeometry, Float32BufferAttribute } from 'three';
import { intactCarriageGeometry } from './hostileFittings.js';

// The sector cook has a record but no occupant. Warm the same outline
// the Swarmer will use. Never lend it to a captured or repurposed hull.
export function needsWaspFins(record, entity, sectorLease) {
  if (record.assetId !== 'SF_WHOLESHIP_ASHLINE_DART') return false;
  const d = entity.data;
  if (sectorLease && !d && entity.team == null) return true;
  return !entity.isPlayer && entity.team === 1
    && (d?.enemyTypeId || d?.lootTableId || d?.archetypeId) === 'wasp_swarmer';
}

// Baked once per resident record into the same untextured draw as the
// canopy and running lights. No carriage material, animation or atlas.
export function waspStandInFins(unitsPerRadius) {
  const source = intactCarriageGeometry('wasp_swarmer');
  const { position, color, normal } = source.attributes;
  const fins = new BufferGeometry();
  fins.setAttribute('position', position.clone());
  const scale = unitsPerRadius * .001;
  fins.scale(scale, scale, scale);
  // The live carriage uses packed signed bytes. The merger expects
  // linear floats. Leave the original geometry and draw range alone.
  const normals = new Float32BufferAttribute(normal.count * 3, 3);
  for (let i = 0; i < normal.count; ++i) {
    normals.setXYZ(i, normal.getX(i), normal.getY(i), normal.getZ(i));
  }
  fins.setAttribute('normal', normals);
  fins.setAttribute('color', color);
  fins.setIndex(source.index);
  return fins;
}
