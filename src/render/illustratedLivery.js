import { FACTION_PALETTES, TEAM_FALLBACK_PALETTES } from '../data/palettes.js';

// Lacquer & Starlight: paint identities for the existing Helios fleet. Only neutral paint
// texels receive pigment; authored coloured panels, markings, optics and machinery stay legible.
// These are material uniforms, not shader variants or new texture sets.
export const ILLUSTRATED_LIVERIES = Object.freeze({
  pilot_kessler: Object.freeze({ hull: '#a78055', accent: '#64a6a2' }),
  pilot_rook: Object.freeze({ hull: '#503b54', accent: '#d2ad60' }),
  pilot_voss: Object.freeze({ hull: '#6b7955', accent: '#d28c4b' }),
  pilot_hale: Object.freeze({ hull: '#6483a1', accent: '#d6c8a1' }),
  pilot_mira: Object.freeze({ hull: '#a15450', accent: '#7fc6bf' }),
  pilot_slate: Object.freeze({ hull: '#555f68', accent: '#dc8543' }),
  pilot_drift: Object.freeze({ hull: '#66837e', accent: '#d3b884' }),
  pilot_quinn: Object.freeze({ hull: '#8a6050', accent: '#c5aa63' }),
  hitch: Object.freeze({ hull: '#356b87', accent: '#53aaa3' }),
  courier: Object.freeze({ hull: '#289796', accent: '#d9b276' }),
  industrial: Object.freeze({ hull: '#c18a36', accent: '#589ba4' }),
  freight: Object.freeze({ hull: '#718b99', accent: '#c79258' }),
  convoy: Object.freeze({ hull: '#365d73', accent: '#b37b44', hullStrength: 0.97 }),
  service: Object.freeze({ hull: '#ae5739', accent: '#73b5ac' }),
  yard: Object.freeze({ hull: '#874c36', accent: '#73b5ac', hullStrength: 0.96 }),
  rescue: Object.freeze({ hull: '#c7c1a4', accent: '#dc815b' }),
  authority: Object.freeze({ hull: '#728baa', accent: '#d8b576' }),
  heavyPatrol: Object.freeze({ hull: '#526d89', accent: '#d8b576', hullStrength: 0.96 }),
  warden: Object.freeze({ hull: '#29445f', accent: '#b6a17d', hullStrength: 0.98 }),
  raider: Object.freeze({ hull: '#753345', accent: '#ff8352', hullStrength: 0.97 }),
  foundry: Object.freeze({ hull: '#926726', accent: '#55bbc6', hullStrength: 0.97 }),
  meridian: Object.freeze({ hull: '#286570', accent: '#e1ae69', hullStrength: 0.97 }),
  concord: Object.freeze({ hull: '#354c80', accent: '#c9d9df', hullStrength: 0.97 }),
  militia: Object.freeze({ hull: '#53643f', accent: '#d2d968', hullStrength: 0.95 }),
  salvage: Object.freeze({ hull: '#927062', accent: '#cda257' }),
  wreck: Object.freeze({ hull: '#594638', accent: '#778581', hullStrength: 0.98 }),
  habitat: Object.freeze({ hull: '#b6b6a3', accent: '#568e9c' }),
});

export function illustratedLiveryForAsset(assetId = '') {
  const id = String(assetId).toLowerCase();
  if (Object.hasOwn(ILLUSTRATED_LIVERIES, id)) return ILLUSTRATED_LIVERIES[id];
  if (/helios_span_dmc/.test(id)) return ILLUSTRATED_LIVERIES.foundry;
  if (/helios_span_mts|wasp_mts/.test(id)) return ILLUSTRATED_LIVERIES.meridian;
  if (/helios_span_reach/.test(id)) return ILLUSTRATED_LIVERIES.raider;
  if (/wasp_scn/.test(id)) return ILLUSTRATED_LIVERIES.concord;
  if (/wasp_free/.test(id)) return ILLUSTRATED_LIVERIES.militia;
  if (/kestrel|borrowed_time/.test(id)) return ILLUSTRATED_LIVERIES.hitch;
  if (/helios_lark|apron_shuttle|arclight|express_liner/.test(id)) return ILLUSTRATED_LIVERIES.courier;
  if (/helios_cradle|ore_barge|prospector|mining_drone/.test(id)) return ILLUSTRATED_LIVERIES.industrial;
  if (/mule|atlas/.test(id)) return ILLUSTRATED_LIVERIES.convoy;
  if (/helios_span|volatiles_tanker|pelican/.test(id)) return ILLUSTRATED_LIVERIES.freight;
  if (/yard_tug|hawser/.test(id)) return ILLUSTRATED_LIVERIES.yard;
  if (/repair_tender|survey_pin/.test(id)) return ILLUSTRATED_LIVERIES.service;
  if (/rescue|capsule/.test(id)) return ILLUSTRATED_LIVERIES.rescue;
  if (/warden/.test(id)) return ILLUSTRATED_LIVERIES.warden;
  if (/bastion/.test(id)) return ILLUSTRATED_LIVERIES.heavyPatrol;
  if (/aftermath|dead_hulk|debris_chunk/.test(id)) return ILLUSTRATED_LIVERIES.wreck;
  if (/inspection|wasp|hornet|military|warden/.test(id)) return ILLUSTRATED_LIVERIES.authority;
  if (/ashline/.test(id)) return ILLUSTRATED_LIVERIES.raider;
  if (/ashline|salvage|scrap|aftermath|dead_hulk|debris|drifter/.test(id)) return ILLUSTRATED_LIVERIES.salvage;
  if (/station|gate|lane_|support_gantry|tally|claim_mark|cold_locker|ash_pin|whistle|memorial|pod_/.test(id)) return ILLUSTRATED_LIVERIES.habitat;
  if (/ironback/.test(id)) return ILLUSTRATED_LIVERIES.industrial;
  if (/ranger/.test(id)) return ILLUSTRATED_LIVERIES.service;
  if (/colossus/.test(id)) return ILLUSTRATED_LIVERIES.heavyPatrol;
  if (/leviathan/.test(id)) return ILLUSTRATED_LIVERIES.warden;
  return null;
}

export function illustratedPigmentForMaterial(assetId, role, name = '') {
  const palette = illustratedLiveryForAsset(assetId);
  if (!palette || /decal|stencil|marking|armor.?dark|armour.?dark/i.test(name)) return null;
  if (role === 'hull') return { color: palette.hull, strength: palette.hullStrength || 0.86 };
  if (role === 'accent' || role === 'service') return { color: palette.accent, strength: 0.76 };
  return null;
}

// The parent paint a fracture piece carries into the wreck field, resolved
// from its sim provenance (`data.fractureVisual`): the victim's own stripe
// first, then its livery accent, faction accent, team fallback.
export function fractureStripeColor(entity) {
  const visual = entity?.data?.fractureVisual;
  if (visual?.sourceId == null) return null;
  const team = visual.team === 1 ? 'hostile' : visual.team === 0 ? 'player' : 'civilian';
  return visual.stripe || illustratedLiveryForAsset(visual.defId)?.accent
    || FACTION_PALETTES[visual.factionId]?.accent || TEAM_FALLBACK_PALETTES[team].accent;
}

// The Wasp's surviving aft plate exposes Material_Armor_torn. Generic
// aftermath pieces usually have a dedicated stripe, hazard band or cut rim.
// Both halves of a split keep the parent paint flashing past — the heavy
// remainder's torn plate and the light seam piece's cut surface alike.
// Tint one existing surface only, never the decal, optics or full hull.
export function applyFractureStripe(materials, entity, privateCopy = null) {
  const visual = entity?.data?.fractureVisual;
  const piece = entity?.data?.fracturePiece;
  if ((piece !== 'remainder' && piece !== 'seam') || visual?.sourceId == null || !materials) return;
  const color = fractureStripeColor(entity);
  if (!color) return;
  let plate;
  for (const material of materials) {
    if (!material?.color || /decal|stencil|glass|emissive|glow/i.test(material.name)) continue;
    if (/stripe|accent|trim/i.test(material.name)) { plate = material; break; }
    if (!plate && /hazard|_torn|cut.?edge|_band|_bare/i.test(material.name)) plate = material;
  }
  if (!plate) return;
  if (privateCopy) plate = privateCopy(plate);
  plate.color.lerp(plate.color.clone().set(color), 0.85);
  plate.userData.fractureStripe = color;
}
