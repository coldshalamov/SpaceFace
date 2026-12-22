// NPC portrait asset registry — station bar / contact view-panels.
// Every authored recurring contact owns a stable image. Procedural station locals deliberately use
// their deterministic canvas identity until they receive an authored station roster; one role photo
// must never impersonate dozens of differently named people.
// Assets live under assets/portraits/ (bundled with release). Procedural canvas avatars remain the
// runtime fallback when a file is absent, missing, or still loading.

export const PORTRAIT_ASSET_ROOT = 'assets/portraits/';

/** @type {Readonly<Record<string, string>>} */
export const CANONICAL_PORTRAITS = Object.freeze({
  kessler: 'portrait_kessler.jpg',
  rook: 'portrait_rook.jpg',
  voss: 'portrait_voss.jpg',
  hale: 'portrait_hale.jpg',
  mira: 'portrait_mira.jpg',
  slate: 'portrait_slate.jpg',
  drift: 'portrait_drift.jpg',
  quinn: 'portrait_quinn.jpg',
  sula_dree: 'portrait_sula_dree.jpg',
  callum: 'portrait_callum.jpg',
  wex: 'portrait_wex.jpg',
  sump: 'portrait_sump.jpg',
  ma_sprocket: 'portrait_ma_sprocket.jpg',
  clatter: 'portrait_clatter.jpg',
  moss_keeps_moss: 'portrait_moss_keeps_moss.jpg',
  brother_index: 'portrait_brother_index.jpg',
  addendum_seroy: 'portrait_addendum_seroy.jpg',
  cantor_lise: 'portrait_cantor_lise.jpg',
  mael_ost: 'portrait_mael_ost.jpg',
  petra_lusk: 'portrait_petra_lusk.jpg',
  nine_finger_abe: 'portrait_nine_finger_abe.jpg',
  tamsin: 'portrait_tamsin.jpg',
  clerk_0003: 'portrait_clerk_0003.jpg',
  sallow: 'portrait_sallow.jpg',
  ferrow: 'portrait_ferrow.jpg',
  next_run_courier: 'portrait_next_run_courier.jpg',
  sommelier: 'portrait_sommelier.jpg',
  rets: 'portrait_rets.jpg',
  painter: 'portrait_painter.jpg',
  nessa_venn: 'portrait_nessa_venn.jpg',
  kael: 'portrait_kael.jpg',
  helios_dockmaster: 'portrait_helios_dockmaster.jpg',
  maren_vell: 'portrait_maren_vell.jpg',
  kiln: 'portrait_kiln.jpg',
  static: 'portrait_static.jpg',
});

/** Catalog of planned portraits whose files are awaiting delivery. */
export const PENDING_CANONICAL_PORTRAITS = Object.freeze({});

/** @type {Readonly<Record<string, string>>} */
export const NAMED_CONTACT_PORTRAITS = Object.freeze({
  contact_yune: 'portrait_yune.jpg',
  contact_coldburn_rey: 'portrait_coldburn_rey.jpg',
  contact_iren_suhl: 'portrait_iren_suhl.jpg',
  contact_orrin: 'portrait_orrin.jpg',
  contact_sker_vane: 'portrait_sker_vane.jpg',
  contact_dustwife_senna: 'portrait_dustwife_senna.jpg',
  contact_latch_child: 'portrait_latch_child.jpg',
  contact_question: 'portrait_question.jpg',
  contact_filecleaver_dorin: 'portrait_filecleaver_dorin.jpg',
  contact_lira_vonn: 'portrait_lira_vonn.jpg',
  contact_tinker_zell: 'portrait_tinker_zell.jpg',
  contact_mara_children: 'portrait_mara_children.jpg',
  contact_wraith_kell: 'portrait_wraith_kell.jpg',
  contact_halev_doss: 'portrait_halev_doss.jpg',
  contact_maera_vols: 'portrait_maera_vols.jpg',
  contact_concord_docket_officer: 'portrait_concord_docket_officer.jpg',
  contact_ledger_march: 'portrait_provost_march.jpg',
});

/**
 * Resolve the portrait image URL for a bar/contact record.
 * @param {{ canonicalKey?: string, portraitKey?: string } | null | undefined} contact
 * @returns {string | null}
 */
export function portraitAssetForContact(contact) {
  const key = contact?.portraitKey || contact?.canonicalKey;
  const portrait = key && (CANONICAL_PORTRAITS[key] || NAMED_CONTACT_PORTRAITS[key]);
  if (portrait) return PORTRAIT_ASSET_ROOT + portrait;
  return null;
}
