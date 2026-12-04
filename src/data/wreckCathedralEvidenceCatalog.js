// PQ-018 immutable presentation catalog for the five physically earned Cathedral receipts.
// Earned state remains under the World Site owner; this module supplies only bounded copy/media.

import landmarkLorePack from './flavor/080-landmark-lore.js';

export const WRECK_CATHEDRAL_EVIDENCE_CATALOG_REVISION = 1;

const CATALOG_ROOT = 'assets/ships/release/media/wreck-cathedral';
const wreckLore = landmarkLorePack.entries.find((entry) => entry.id === 'wreck_cathedral');
const loreById = new Map((wreckLore && wreckLore.lines || []).map((entry) => [entry.id, entry.text]));

function row({
  pageId,
  title,
  fragmentId,
  body,
  imageName,
  imageSha256,
  imageBytes,
  alt,
  caption,
  mapRef,
}) {
  const fragment = loreById.get(fragmentId);
  if (!fragment) throw new TypeError(`Missing Wreck Cathedral lore fragment ${fragmentId}`);
  return Object.freeze({
    pageId,
    revision: WRECK_CATHEDRAL_EVIDENCE_CATALOG_REVISION,
    title,
    fragment,
    body,
    provenanceRef: `wreck_cathedral/${fragmentId}`,
    mapRef: Object.freeze(mapRef),
    media: Object.freeze({
      assetId: `evidence.${pageId}`,
      path: `${CATALOG_ROOT}/${imageName}`,
      sha256: imageSha256,
      bytes: imageBytes,
      alt,
      caption,
      license: 'project-original',
      author: 'SpaceFace project',
      sourceAssetId: 'place_landmark_wreck_cathedral',
    }),
  });
}

export const WRECK_CATHEDRAL_EVIDENCE_CATALOG = Object.freeze({
  'wreck_cathedral.missing_convoy': row({
    pageId: 'wreck_cathedral.missing_convoy',
    title: 'The Missing Convoy',
    fragmentId: 'c1_01',
    body: 'The navigation record terminates inside Ceres without a gate-exit acknowledgment. Its final vectors converge on the split capital hull now catalogued as the Wreck Cathedral.',
    imageName: 'neutral_gameplay_distance.png',
    imageSha256: '6744ee66811e3edb06e22aff33813daf3331c28a6df4f335622d2fdf1260f6d4',
    imageBytes: 686476,
    alt: 'The broken bow and stern of the Concord Vigilant separated around a wide black cavity.',
    caption: 'Long-range reconstruction from the recovered navigation record.',
    mapRef: { sectorId: 'sector_ceres_belt', siteId: 'world_site_wreck_cathedral', componentId: 'bridge_navigation_record' },
  }),
  'wreck_cathedral.capital_hull_located': row({
    pageId: 'wreck_cathedral.capital_hull_located',
    title: 'Capital Hull Located',
    fragmentId: 'c1_02',
    body: 'Registry geometry identifies the wreck as the Concord Vigilant despite the missing transponder core. The surviving frame spacing and bridge profile exclude every other hull in the convoy manifest.',
    imageName: 'silhouette_lod0.png',
    imageSha256: '269787ff9cb36194aa423d7ee7d12a87339f39dbf87e168b8f11c51882abad80',
    imageBytes: 721088,
    alt: 'Registry silhouette of a capital hull split immediately aft of its bridge.',
    caption: 'Registry geometry match: Concord Vigilant.',
    mapRef: { sectorId: 'sector_ceres_belt', siteId: 'world_site_wreck_cathedral', componentId: 'registry_scan_array' },
  }),
  'wreck_cathedral.clock_stopped_first': row({
    pageId: 'wreck_cathedral.clock_stopped_first',
    title: 'The Clock Stopped First',
    fragmentId: 'c1_03',
    body: 'The emergency relay clock lost synchronization before the structural breakup recorded by the hull sensors. Whatever stopped the convoy interrupted its coordination channel before it tore the Vigilant apart.',
    imageName: 'neutral_close_3q.png',
    imageSha256: 'a5290d88e99ff3f76f6b51e702c1277f59ae81607ab9ac37f60cd8e50f784247',
    imageBytes: 1024750,
    alt: 'Close view of exposed frames, cold blue emergency lights, and the surviving amber Marker.',
    caption: 'Emergency relay timing recovered beside the surviving Marker.',
    mapRef: { sectorId: 'sector_ceres_belt', siteId: 'world_site_wreck_cathedral', componentId: 'emergency_relay_clock' },
  }),
  'wreck_cathedral.released_from_inside': row({
    pageId: 'wreck_cathedral.released_from_inside',
    title: 'Released From Inside',
    fragmentId: 'c1_04',
    body: 'Clamp scoring and displaced fasteners face outward from the fly-through cavity. The carried device was released from inside the Vigilant rather than torn away by an external collision.',
    imageName: 'neutral_flythrough_cavity.png',
    imageSha256: '9d283bd85583ae336e7e3a77d958736481e4028ca21771609e32835f6b0387ec',
    imageBytes: 1420270,
    alt: 'View through the capital wreck cavity past torn frames, engine bells, and exposed service structure.',
    caption: 'The clamp fracture faces outward from the traversable cavity.',
    mapRef: { sectorId: 'sector_ceres_belt', siteId: 'world_site_wreck_cathedral', componentId: 'cargo_clamp_forensics' },
  }),
  'wreck_cathedral.what_was_carried': row({
    pageId: 'wreck_cathedral.what_was_carried',
    title: 'What Was Carried',
    fragmentId: 'c1_05',
    body: 'The recovered black box binds the convoy route, relay clock, and internal release to one custody record. Its final entry identifies a classified archive package, but not the party that ordered the transfer.',
    imageName: 'wireframe_flythrough.png',
    imageSha256: 'ec1413d744f2724e9ac01538a75e4b5f5cecfd393e12a5311c797b851de9aa0f',
    imageBytes: 1979880,
    alt: 'Forensic wireframe through the wreck cavity showing the black-box cradle and surrounding structure.',
    caption: 'Receiver reconstruction after physical black-box delivery.',
    mapRef: { sectorId: 'sector_ceres_belt', siteId: 'world_site_wreck_cathedral', componentId: 'marker_service_spine' },
  }),
});

export const WRECK_CATHEDRAL_EVIDENCE_PAGE_IDS = Object.freeze(
  Object.keys(WRECK_CATHEDRAL_EVIDENCE_CATALOG),
);

export function wreckCathedralEvidenceCatalogEntry(pageId, revision = WRECK_CATHEDRAL_EVIDENCE_CATALOG_REVISION) {
  const rowValue = WRECK_CATHEDRAL_EVIDENCE_CATALOG[pageId] || null;
  return rowValue && rowValue.revision === revision ? rowValue : null;
}

export default WRECK_CATHEDRAL_EVIDENCE_CATALOG;
