// Columns of the combat groups the sim worker writes into the render table (core/renderTable.js),
// and the sizes of the two text blobs that ride with them.
function columns(names) {
  const fields = {};
  for (let index = 0; index < names.length; index++) fields[names[index]] = index;
  return Object.freeze({ ...fields, STRIDE: names.length });
}

export const COMBAT_DRAW_ROW = columns([
  'ID', 'BIRTH_GENERATION', 'BIRTH_TICK', 'VISUAL_KEY', 'APPEARANCE_REVISION',
  'X', 'Y', 'Z', 'ROT', 'BANK', 'PITCH', 'VX', 'VY', 'VZ', 'ANGULAR_VELOCITY',
  'FLAGS', 'ATTACHMENT_START', 'ATTACHMENT_COUNT', 'RADIUS', 'TEAM', 'OWNER_ID',
  'HULL', 'HULL_MAX', 'SHIELD', 'SHIELD_MAX',
]);
export const COMBAT_DRAW_ATTACHMENT = columns([
  'ID', 'KIND', 'SOURCE_ID', 'SOURCE_GENERATION', 'TARGET_ID', 'TARGET_GENERATION',
  'AX', 'AY', 'AZ', 'BX', 'BY', 'BZ', 'FLAGS',
  'REST_LENGTH', 'STRAIN', 'LOAD', 'REEL_STRENGTH', 'STRAIN_GLOW',
  'SOURCE_X', 'SOURCE_Z', 'SOURCE_ROT', 'SOURCE_VX', 'SOURCE_VZ', 'SOURCE_RADIUS', 'SOURCE_LINE_RADIUS',
  'TARGET_X', 'TARGET_Z', 'TARGET_LINE_RADIUS', 'TARGET_ROT', 'SOURCE_Y', 'TARGET_Y',
  'SLACK', 'TARGET_VX', 'TARGET_VZ', 'PULL',
]);
export const COMBAT_DRAW_BEAM = columns([
  'OWNER_ID', 'OWNER_GENERATION', 'MOUNT_SLOT', 'WEAPON_KEY',
  'FROM_X', 'FROM_Y', 'FROM_Z', 'TO_X', 'TO_Y', 'TO_Z', 'DIR', 'BURST', 'MUZZLE_FRACTION', 'WIDTH_MULT',
]);

export const COMBAT_DRAW_PACKET_SCHEMA = 11;
export const COMBAT_DRAW_ACQUISITION_CAPACITY = 4096;
export const COMBAT_DRAW_PLAYER_RECIPE_CAPACITY = 4096;
