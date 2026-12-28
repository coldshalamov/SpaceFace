import { PLACE_FILES, STATION_ARCHETYPE_FILES, authoredPayloadFileForEntity, wholeShipHullPlacement, wholeShipVisualForEntity } from '../../src/render/partsLibrary.js';
import { WHOLE_SHIP_FILE_BY_DEF_ID, WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID, WHOLE_SHIP_LOD_FAMILY_BY_FILE, isPackagedLiveWholeShipFile, WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE, SPAN_FACTION_KIT_BY_FACTION, WASP_FACTION_KIT_BY_FACTION, RIG_FACTION_KIT_BY_FACTION, CRADLE_FACTION_KIT_BY_FACTION, DRIFTER_FACTION_KIT_BY_FACTION, MULE_FACTION_KIT_BY_FACTION, RANGER_FACTION_KIT_BY_FACTION, KESTREL_FACTION_KIT_BY_FACTION, IRONBACK_FACTION_KIT_BY_FACTION, liveWholeShipSelection, BOSS_HULL_BY_DRESSING_KIND } from '../../src/data/wholeShipVisualIdentity.js';
import { orchardCatalogRows } from '../../src/data/anvilOrchardIdentity.js';
import { LATCH_PLACE_FILE, latchNineCatalogRow } from '../../src/render/latchNineVisuals.js';
import { IRON_MAW_BODY_RADIUS } from '../../src/data/ironMawIdentity.js';
import { ceresWorkfleetCatalogRows } from '../../src/render/ceresWorkfleetVisuals.js';
import { ceresShipbreakTransform, ceresShipbreakCatalogCollision } from '../../src/render/ceresShipbreakVisuals.js';
import { SHIPS } from '../../src/data/ships.js';
import { ENEMY_BY_ID, ENEMY_TYPES } from '../../src/data/enemies.js';
import { EVERYDAY_SPACE_KIT_MODEL_BY_ID } from '../../src/data/everydaySpaceKitDressing.js';
import { WRECK_AFTERMATH_MODEL_BY_ID } from '../../src/data/wreckAftermathDressing.js';
import { assetIndexEntries } from '../../src/render/assetIndex.js';
import { STORMSHIFT_RECEIVER_COLLISION, STORMSHIFT_RECEIVER_SOLIDS, STORMSHIFT_RECEIVER_SOURCE_SCALE } from '../../src/data/stormshiftReceiverCollision.js';

// Live solids the loader actually resolves. The model-truth census measures these files;
// it does not invent a second asset list. Behavior of drawing and collision is unchanged.
const STATION_SIZE_REFERENCES = Object.freeze([
  Object.freeze({ name: 'S', dockRadius: 60, entityRadius: 26 }),
  Object.freeze({ name: 'M', dockRadius: 72, entityRadius: 34 }),
  Object.freeze({ name: 'L', dockRadius: 90, entityRadius: 42 }),
]);
const GATE_SIZE_REFERENCES = Object.freeze([
  Object.freeze({ name: 'gate', dockRadius: 70, entityRadius: 32 }),
  Object.freeze({ name: 'wormhole', dockRadius: 80, entityRadius: 38 }),
]);
const DRESSING_RADIUS_BY_PLACE = Object.freeze({
  place_lane_beacon: 18,
  place_nav_buoy: 12,
  place_mining_drone: 8,
  place_station_billboard: 28,
  place_conveyor_barge: 48,
  place_charon_colony_service_barge: 48,
  place_dead_hulk: 42,
  place_debris_chunk: 26,
  place_ceres_bait_wreck: 48,
  place_ceres_grave_shard: 28,
  place_asteroid_seamed: 18,
  place_asteroid_rock_a: 15,
  place_asteroid_rock_b: 18,
  place_asteroid_rock_c: 10,
  place_asteroid_graffiti: 16,
  // Forge hero landmarks: the reference radius is the authored plan half-extent, so a POI's
  // visualRadius is the drawn world radius (D54).
  place_landmark_candle_fleet: 106,
  place_landmark_resonant_cathedral: 90,
  place_landmark_skerris_throne: 109,
});

function placeFamily(placeId) {
  const id = String(placeId || '');
  if (id.includes('buoy') || id === 'place_lane_beacon' || id === 'place_lane_pin' || id === 'place_whistle') return 'buoy';
  if (id.includes('wreck') || id.includes('hulk') || id.includes('debris') || id.includes('grave') || id.includes('aftermath')) return 'wreck';
  if (id.includes('drone')) return 'drone';
  if (id.includes('pod') || id.includes('cargo') || id.includes('container')) return 'pod';
  if (id.includes('asteroid') || id.includes('rock')) return 'rock-authored';
  if (id.includes('billboard')) return 'sign';
  return 'place';
}

function catalogRow(row) {
  return Object.freeze(row);
}

export function liveSolidGlbCatalog() {
  const rows = [];
  const seen = new Set();
  const add = (row) => {
    if (!row || !row.id) return;
    const key = `${row.family}|${row.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(catalogRow(row));
  };

  for (const file of STATION_ARCHETYPE_FILES) {
    const placeId = file.replace(/^places\//, '').replace(/\.glb$/, '');
    const gate = placeId === 'place_gate_jump_ring';
    add({
      id: placeId,
      family: gate ? 'gate' : 'station',
      file,
      fit: 'station',
      dockRadius: gate ? 70 : 72,
      entityRadius: gate ? 32 : 34,
      colliderKind: 'proxy',
      colliderId: gate ? 'gate_jump_ring' : 'station_ring_hub',
      sizes: gate ? GATE_SIZE_REFERENCES : STATION_SIZE_REFERENCES,
      solid: true,
      opening: gate ? 'gate-throat' : 'dock-mouth',
    });
  }

  // These normalized profiles are scaled by the live entity radius. Changing
  // the reference also changes which armor edges intersect the sampling plane.
  const shipSkinReference = { ship_wasp: 14, ship_mule: 18 };
  for (const ship of SHIPS) {
    const selection = wholeShipVisualForEntity(
      { type: 'ship', alive: true, id: ship.id, radius: ship.collisionRadius, data: { defId: ship.id } },
      { requiredWholeShip: true },
    );
    const file = selection && selection.file || WHOLE_SHIP_FILE_BY_DEF_ID[ship.id] || null;
    add({
      id: ship.id,
      family: 'player-hull',
      file,
      lodFamily: (selection && selection.lodFamily) || WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID[ship.id] || null,
      fit: 'ship',
      entityRadius: shipSkinReference[ship.id] ?? ship.collisionRadius,
      colliderKind: 'capsule',
      proportionsKey: ship.id,
      solid: true,
      frozenMesh: ship.id === 'ship_kestrel',
      // The forge rebuild ships a re-measured hull under the frozen K0 gameplay anchors:
      // pin the anchor fit scale so sockets/hit volumes land at their pre-forge world
      // positions (the 47a golden pins them bit-exact).
      anchorFitScale: ship.id === 'ship_kestrel' ? 0.853237 : null,
      packagedLive: !!(selection && selection.file),
    });
  }

  for (const enemy of ENEMY_TYPES) {
    const selection = wholeShipVisualForEntity({
      type: 'ship',
      alive: true,
      id: enemy.id,
      radius: enemy.collisionRadius,
      data: { defId: enemy.shipId, silhouette: enemy.silhouette, lootTableId: enemy.id },
    }, { requiredWholeShip: true });
    add({
      id: enemy.id,
      family: 'enemy-hull',
      file: selection && selection.file || null,
      lodFamily: (selection && selection.lodFamily) || null,
      fit: 'ship',
      entityRadius: enemy.collisionRadius,
      colliderKind: 'capsule',
      proportionsKey: enemy.silhouette || enemy.shipId || enemy.id,
      silhouette: enemy.silhouette || null,
      solid: true,
      packagedLive: !!(selection && selection.file),
    });
  }

  // Measure the arena-specific boss hulls at their live radii.
  for (const [kind, hull] of Object.entries(BOSS_HULL_BY_DRESSING_KIND)) {
    const selection = liveWholeShipSelection(hull.file, hull.assetId, kind);
    const dreadnought = ENEMY_BY_ID.get('dreadnought_boss');
    add({
      id: selection.roleId,
      family: 'enemy-hull',
      file: selection.file,
      lodFamily: selection.lodFamily,
      fit: 'ship',
      targetLength: wholeShipHullPlacement({ assetId: hull.assetId }).targetLength,
      entityRadius: kind === 'manifold_warden' ? IRON_MAW_BODY_RADIUS : dreadnought.collisionRadius,
      colliderKind: 'capsule',
      proportionsKey: dreadnought.silhouette,
      silhouette: dreadnought.silhouette,
      solid: true,
      packagedLive: true,
    });
  }

  // The Iron Maw's own capital body. Selected by its capitalBodyId stamp, never by the defId it spawns from.
  {
    const selection = wholeShipVisualForEntity({
      type: 'ship', alive: true, id: 'iron_maw', radius: IRON_MAW_BODY_RADIUS,
      data: { defId: 'ship_leviathan', capitalBodyId: 'iron_maw' },
    }, { requiredWholeShip: true });
    add({
      id: 'iron_maw',
      family: 'enemy-hull',
      file: selection && selection.file || null,
      lodFamily: (selection && selection.lodFamily) || null,
      fit: 'ship',
      entityRadius: IRON_MAW_BODY_RADIUS,
      colliderKind: 'capsule',
      proportionsKey: 'iron_maw',
      solid: true,
      packagedLive: !!(selection && selection.file),
    });
  }

  for (const [role, file] of Object.entries(WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE)) {
    const selection = wholeShipVisualForEntity({
      type: 'ship', alive: true, id: `traffic:${role}`, radius: 14,
      data: { trafficRole: role, defId: 'ship_kestrel',
        ...(role === 'stormshift_receiver' ? { worldRecordId: 'catalog:anvil_receiver',
          itinerary: { kind: 'anvil_work', role: 'receiver' } } : {}) },
    }, { requiredWholeShip: true });
    if (role === 'stormshift_receiver') {
      const entityRadius = 18, scale = STORMSHIFT_RECEIVER_SOURCE_SCALE * entityRadius;
      add({ id: `traffic:${role}`, family: 'traffic-hull', file: selection.file,
        assetId: selection.assetId, fit: 'authored-origin', placeScale: scale, entityRadius,
        colliderKind: 'compound', colliderId: STORMSHIFT_RECEIVER_COLLISION.id,
        referenceState: 'fixed-service',
        compoundBoxesWU: STORMSHIFT_RECEIVER_SOLIDS.map(({ id, center, size, angle }) => ({
          id, center: { x: center[0] * scale, y: center[2] * scale, z: -center[1] * scale },
          size: { x: size[0] * scale, y: size[2] * scale, z: size[1] * scale }, angleDeg: -angle * 180 / Math.PI,
        })),
        solid: true, packagedLive: true });
      continue;
    }
    add({
      id: `traffic:${role}`,
      family: 'traffic-hull',
      file: (selection && selection.file) || file,
      lodFamily: WHOLE_SHIP_LOD_FAMILY_BY_FILE[file] || (selection && selection.lodFamily) || null,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: role,
      solid: true,
      packagedLive: !!(selection && selection.file) || isPackagedLiveWholeShipFile(file),
    });
  }

  for (const [faction, kit] of Object.entries(SPAN_FACTION_KIT_BY_FACTION)) {
    add({
      id: `span:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: `span:${faction}`,
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(WASP_FACTION_KIT_BY_FACTION)) {
    add({
      id: `wasp:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'ship_wasp',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(RIG_FACTION_KIT_BY_FACTION)) {
    add({
      id: `rig:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'pirate_swoop',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(CRADLE_FACTION_KIT_BY_FACTION)) {
    add({
      id: `cradle:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'miner',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(DRIFTER_FACTION_KIT_BY_FACTION)) {
    add({
      id: `drifter:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_drifter',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(MULE_FACTION_KIT_BY_FACTION)) {
    add({
      id: `mule:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_mule',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(RANGER_FACTION_KIT_BY_FACTION)) {
    add({
      id: `ranger:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 18,
      colliderKind: 'capsule',
      proportionsKey: 'ship_ranger',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(KESTREL_FACTION_KIT_BY_FACTION)) {
    add({
      id: `kestrel:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 14,
      colliderKind: 'capsule',
      proportionsKey: 'ship_kestrel',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }
  for (const [faction, kit] of Object.entries(IRONBACK_FACTION_KIT_BY_FACTION)) {
    add({
      id: `ironback:${faction}`,
      family: 'faction-hull',
      file: kit.file,
      fit: 'ship',
      entityRadius: 24,
      colliderKind: 'capsule',
      proportionsKey: 'ship_ironback',
      solid: true,
      packagedLive: isPackagedLiveWholeShipFile(kit.file),
    });
  }

  for (const file of PLACE_FILES) {
    if (file===LATCH_PLACE_FILE || STATION_ARCHETYPE_FILES.includes(file)) continue;
    const placeId = file.replace(/^places\//, '').replace(/\.glb$/, '');
    const family = placeFamily(placeId);
    const lastShiftFairlead = placeId === 'place_last_shift_fairlead';
    const crown = placeId === 'place_vesta_furnace_crown';
    const physicalPlace = ceresShipbreakTransform({ placeId });
    const dressingRadius = DRESSING_RADIUS_BY_PLACE[placeId] || 12;
    add({
      id: placeId,
      family,
      file,
      fit: physicalPlace || crown ? 'authored-place-origin' : (lastShiftFairlead || family === 'drone') ? 'packaged-radius' : 'place-scale',
      placeScale: physicalPlace?.scale || 1,
      entityRadius: crown ? 220 : lastShiftFairlead ? 26 : family === 'drone' ? 2.4 : dressingRadius,
      colliderKind: lastShiftFairlead ? 'proxy' : 'none',
      ...(lastShiftFairlead ? { runtimeColliderFixed: true, runtimeCollisionAuthority: 'lastShift.physicsBody', runtimePackagedConvex: 'last-shift:fairlead:deck:v1' } : {}),
      ...(ceresShipbreakCatalogCollision(placeId) || {}),
      solid: !crown,
      nonSolidReason: crown ? 'Scan beacon at the ring origin. The pour owns its separate hazard.' : null,
    });
  }

  for (const [id, model] of Object.entries(WRECK_AFTERMATH_MODEL_BY_ID)) {
    if (!model || model.live === false) continue;
    add({
      id,
      family: 'wreck',
      file: model.file,
      fit: 'place-scale',
      placeScale: 1,
      entityRadius: model.radius,
      colliderKind: 'none',
      solid: true,
      nonSolidReason: null,
    });
  }

  for (const [id, model] of Object.entries(EVERYDAY_SPACE_KIT_MODEL_BY_ID)) {
    add({
      id,
      family: placeFamily(id),
      file: model.file,
      fit: 'place-scale',
      placeScale: 1,
      entityRadius: model.radius || 12,
      colliderKind: 'none',
      solid: true,
      nonSolidReason: null,
    });
  }

  add({
    id: 'pod_cargo_container',
    family: 'pod',
    file: authoredPayloadFileForEntity({ type: 'payload', alive: true, data: { authoredPayloadAssetId: 'pod_cargo_container' } }),
    fit: 'payload',
    entityRadius: 5,
    colliderKind: 'ball',
    solid: true,
  });

  // packagedPropSpec's scenario/inline resolutions (visualOverrides.js): spawned props no
  // other loop enumerates â€” without a row the pending stamp falls back to octahedron
  // proportions and under-claims the committed silhouette.
  add({
    id: 'pod_47a_evidence_spindle',
    family: 'pod',
    file: 'pods/pod_47a_evidence_spindle.glb',
    fit: 'payload',
    entityRadius: 5,
    colliderKind: 'ball',
    solid: true,
  });
  add({
    id: 'place_47a_rescue_capsule',
    family: placeFamily('place_47a_rescue_capsule'),
    file: 'places/place_47a_rescue_capsule.glb',
    fit: 'place-scale',
    placeScale: 1,
    entityRadius: 12,
    colliderKind: 'none',
    solid: true,
  });

  for (const typeId of ['ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline', 'ast_gas_cloud', 'ast_rare_exotic']) {
    add({
      id: typeId,
      family: 'rock',
      file: null,
      fit: 'asteroid',
      entityRadius: 12,
      colliderKind: 'ball',
      solid: true,
      opening: typeId === 'ast_gas_cloud' ? 'gas-soft' : null,
    });
  }

  add(latchNineCatalogRow(file => assetIndexEntries().some(pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`)));
  for (const row of orchardCatalogRows(file => assetIndexEntries().some(
    pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`))) add(row);
  for (const row of ceresWorkfleetCatalogRows(file => assetIndexEntries().some(
    pilot => pilot.sourceUrl === `assets/ships/release/parts/${file}`))) add(row);

  return Object.freeze(rows);
}
