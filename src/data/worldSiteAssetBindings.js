// PQ-017 immutable asset/socket snapshot. These values are verified against both canonical source
// and release GLBs by test/world-site-assets.test.mjs; simulation never parses renderer assets.

const tf = (translation = [0, 0, 0]) => Object.freeze({
  translation: Object.freeze(translation),
  rotation: Object.freeze([0, 0, 0, 1]),
  scale: Object.freeze([1, 1, 1]),
});

const socket = (role, translation) => Object.freeze({ role, transform: tf(translation) });

function sockets(emissiveZ) {
  return Object.freeze({
    SOCKET_Dock_Approach: socket('dock_approach', [48, 0, -2]),
    SOCKET_Emissive: socket('emissive', [0, 0, emissiveZ]),
    SOCKET_Module_Defense: socket('module_defense', [20, -20, -1]),
    SOCKET_Module_Depot: socket('module_depot', [-20, -20, -1]),
    SOCKET_Module_Refinery: socket('module_refinery', [-20, 20, -1]),
    SOCKET_Module_Teleporter: socket('module_teleporter', [20, 20, -1]),
    SOCKET_Structure_Core: socket('structure_core', [0, 0, 0]),
  });
}

const cathedralSockets = Object.freeze({
  INTERACTION_HangarCavity: socket('future_world_site_cavity', [0, 5, 0]),
  SALVAGE_ConduitBank: socket('future_salvage_node', [99.37923431396484, 24.087305068969727, -68.28560638427734]),
  SALVAGE_EngineMachinery: socket('future_salvage_node', [-226.73182678222656, 12.388017654418945, 5.248732566833496]),
  SALVAGE_ServiceRack: socket('future_salvage_node', [-125.59925842285156, -2.267620801925659, -50.781742095947266]),
  SOCKET_Flythrough_Entry: socket('flythrough_entry', [-278.13482666015625, 0.10397624969482422, -31.204429626464844]),
  SOCKET_Flythrough_Exit: socket('flythrough_exit', [303.7676086425781, 23.767391204833984, -45.19260787963867]),
  SOCKET_TheMarker: socket('the_marker', [140.27813720703125, 141.1614532470703, -18.738412857055664]),
  ZONE_Bridge: socket('bridge_zone', [187.67970275878906, 89.22998046875, -27.353229522705078]),
  ZONE_BrokenKeel: socket('broken_keel_zone', [0, -58, 0]),
  ZONE_Propulsion: socket('propulsion_zone', [-240.85142517089844, -1.089632511138916, -23.957263946533203]),
  ZONE_Service_Port: socket('service_zone', [-124.28954315185547, 6.782212257385254, 48.83946228027344]),
  ZONE_Service_Starboard: socket('service_zone', [110.7385025024414, 28.541553497314453, -73.49394989013672]),
});

// PQ-195.00: the Third Shift SP-07 spindle is XZ-symmetric about its long axis; the tow
// sockets at +-14 X are the visible tow points, the +Y service socket the lug side.
const spindleSockets = Object.freeze({
  socket_tow_front: socket('tow_front', [14, 0, 0]),
  socket_tow_aft: socket('tow_aft', [-14, 0, 0]),
  socket_service: socket('service', [3, 11, 0]),
});

// PQ-195.00: the capture fork's origin IS the mouth plane (inward +X), so the mouth
// socket is the placement authority and the visual center is the mouth itself.
const forkSockets = Object.freeze({
  socket_mouth: socket('fork_mouth', [0, 0, 0]),
  socket_seat: socket('fork_seat', [44, 0, 0]),
  socket_service: socket('service', [77, 5.5, 0]),
});

function binding({
  partId,
  assetId,
  sourceSha256,
  releaseSha256,
  sourceBytes,
  releaseBytes,
  rootName,
  visualCenterXZ,
  emissiveZ,
  socketBindings = null,
}) {
  return Object.freeze({
    contractVersion: 1,
    partId,
    assetId,
    source: Object.freeze({ path: `assets/ships/parts/places/${partId}.glb`, sha256: sourceSha256, bytes: sourceBytes }),
    release: Object.freeze({ path: `assets/ships/release/parts/places/${partId}.glb`, sha256: releaseSha256, bytes: releaseBytes }),
    root: Object.freeze({ name: rootName, transform: tf() }),
    visualCenterXZ: Object.freeze(visualCenterXZ),
    sockets: socketBindings || sockets(emissiveZ),
  });
}

// Alien Ecology program (design/alien-ecology-program doc 09): the DMC service barge bound for
// the Cinder Nursery site. Socket names are the GLB's own semantic nodes — bridge, container
// row, drive plume, emissive mast — so components sit on real geometry.
const conveyorBargeSockets = Object.freeze({
  SOCKET_Structure_Core: socket('structure_core', [33.8525, 3.0125, 0]),
  SOCKET_Barge_Bridge: socket('bridge_zone', [44, 5.5, 0]),
  SOCKET_Container_Fore: socket('container_row', [12, 5, 0]),
  SOCKET_Container_Mid: socket('container_row', [22, 5, 0]),
  SOCKET_Container_Aft: socket('container_row', [32, 5, 0]),
  SOCKET_Emissive: socket('emissive', [26, 6.2, 0]),
  SOCKET_Drive_Plume: socket('drive_plume', [-2.5, 2.2, 0]),
  SOCKET_Status_Port: socket('status_light', [44, 0, -7.5]),
  SOCKET_Status_Starboard: socket('status_light', [44, 0, 7.5]),
});

export const WORLD_SITE_ASSET_BINDINGS = Object.freeze({
  // P03: exact source/release socket snapshots. Source metres ×2; retain authoring origin.
  // Re-pinned to the rebuilt Second Measure GLBs (d3da4017e93): the release manifest rows moved
  // with the rebuild; these bindings were left stale. Socket bindings are unchanged.
  place_ceres_second_measure: binding({
    partId: 'place_ceres_second_measure', assetId: 'SF_PLACE_CERES_SECOND_MEASURE',
    sourceSha256: 'd121fb264943c4ff271f66c423f1c06914758fcd7d8fd58e350c65fa24ac4c66',
    releaseSha256: '009c76381c60544613b95f0deb3276cb9a377eee86507e8e800b4c9e09cd31f9',
    sourceBytes: 8027504, releaseBytes: 2894544,
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: Object.freeze({
      SOCKET_Section_Crossbeam: socket('attachment', [40,0,0]),
      SOCKET_Section_Keel: socket('attachment', [0,0,35]),
      SOCKET_Section_LongPlate: socket('attachment', [-40,0,0]),
      SOCKET_Structure_Core: socket('attachment', [0,0,0]),
      SOCKET_Support_A: socket('attachment', [-59,0,-27.5]),
      SOCKET_Support_B: socket('attachment', [59,0,-27.5]),
      SOCKET_Support_C: socket('attachment', [20.25,0,47.5]),
    }),
  }),
  place_ceres_second_measure_long_plate: binding({
    partId: 'place_ceres_second_measure_long_plate', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_LONG_PLATE',
    sourceSha256: 'bd4fa5b24f23e60d125d6e6d2631b6e46dfa66726d496831e7e97d3d88183771',
    releaseSha256: '29625dac9588d3d9e44f8b88c46cd2fb679d0e3cb492ddafd4d3199562ebc61b',
    sourceBytes: 1003608, releaseBytes: 366992,
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_LONG_PLATE_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: Object.freeze({
      SOCKET_Cut_A: socket('attachment', [0,0,-27.5]),
      SOCKET_Cut_B: socket('attachment', [0,0,27.5]),
      SOCKET_Recovery: socket('attachment', [0,0,0]),
      SOCKET_Tow: socket('attachment', [0,2.5,0]),
    }),
  }),
  place_ceres_second_measure_crossbeam: binding({
    partId: 'place_ceres_second_measure_crossbeam', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_CROSSBEAM',
    sourceSha256: '1fd5fc140df471865ef713d6d34211d4473412caec60ca59271bb03820b9e16c',
    releaseSha256: '985bac61950a8ec8c1754ad444627e8aa7ffa8a083cee3dedb4cf0a5fbc24187',
    sourceBytes: 884780, releaseBytes: 337436,
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_CROSSBEAM_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: Object.freeze({
      SOCKET_Cut_A: socket('attachment', [0,0,-27.5]),
      SOCKET_Cut_B: socket('attachment', [0,0,27.5]),
      SOCKET_Recovery: socket('attachment', [0,0,0]),
      SOCKET_Tow: socket('attachment', [0,3,0]),
    }),
  }),
  place_ceres_second_measure_keel: binding({
    partId: 'place_ceres_second_measure_keel', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_KEEL',
    sourceSha256: '9f6c01bfbccd1d3122f7e1b2ced65abf69d662849cfdb1f9bee9a9f948f0c06c',
    releaseSha256: '3de8d7312943ee9294d89847637283fb3fab25e6cefd084f9ea75ac564d486b5',
    sourceBytes: 498316, releaseBytes: 229808,
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_KEEL_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: Object.freeze({
      SOCKET_Cut_A: socket('attachment', [-17.5,0,0]),
      SOCKET_Cut_B: socket('attachment', [17.5,0,0]),
      SOCKET_Recovery: socket('attachment', [0,0,0]),
      SOCKET_Tow: socket('attachment', [0,3,0]),
    }),
  }),
  place_conveyor_barge: binding({
    partId: 'place_conveyor_barge', assetId: 'SF_PLACE_CONVEYOR_BARGE',
    sourceSha256: '777b899e007341f0bfb72f11b73d40d07f526c095a37a252b8179faee811b582',
    // Re-pinned to the 6cedd536b graphics-bar rebuild (6 degenerate triangles dropped): the
    // release manifest row moved with the rebuild; this binding was left stale (D187).
    releaseSha256: '25abc3fca5083d14871a3e399be2836a3c340e205640ec5918a40c9bca507ada',
    sourceBytes: 1015148, releaseBytes: 385484,
    rootName: 'place_conveyor_barge', visualCenterXZ: { x: 33.8525, z: 0 },
    socketBindings: conveyorBargeSockets,
  }),
  place_claim_outpost_base: binding({
    partId: 'place_claim_outpost_base', assetId: 'SF_PLACE_CLAIM_OUTPOST_BASE',
    sourceSha256: '47f9ed4c7283eeca1b104a9f2a8714feea078664cf8945baac96d8d6d85ae3c6',
    releaseSha256: '791a9eb601a14ae67ffb7cc8e8e7b1add14fe0322c3376df75e05be2bd63d76c',
    sourceBytes: 2634400, releaseBytes: 832556,
    rootName: 'SF_PLACE_CLAIM_OUTPOST_BASE_ROOT', visualCenterXZ: { x: 4.2387, z: 0 }, emissiveZ: -8.125,
  }),
  place_claim_outpost_refinery: binding({
    partId: 'place_claim_outpost_refinery', assetId: 'SF_PLACE_CLAIM_OUTPOST_REFINERY',
    sourceSha256: '208eb07d2af1dac691c4548eca2a9991f365d76e363a8f2984eec449d311b270',
    releaseSha256: '2a045dfd4ddeb6e60ec222cd5d233cf12adcfe74780da537ea3846aa4ae5e8cf',
    sourceBytes: 3736864, releaseBytes: 1142064,
    rootName: 'SF_PLACE_CLAIM_OUTPOST_REFINERY_ROOT', visualCenterXZ: { x: 2.3174, z: -1.9213 }, emissiveZ: -20.10449981689453,
  }),
  // PQ-022.heist-receivers-promote: the Tethys heist receivers wear their own KEEP re-authored
  // bodies (open-mouth impound fork / asymmetric shielded-handoff receiver). The shared
  // place_claim_outpost_base and _refinery bodies above stay bound to the World Site stages; these
  // entries reuse those sockets/center (+X approach unchanged) under separate place ids.
  place_claim_outpost_catcher: binding({
    partId: 'place_claim_outpost_catcher', assetId: 'SF_PLACE_CLAIM_OUTPOST_CATCHER',
    sourceSha256: 'bb98193733b91009c9be2ad26945d2e91bd2fadc94563942e5edb85dd98a21af',
    releaseSha256: '3a86971ad0524c7b6bab722b47d220c3c568237a739d0b0215ef3dcb29398941',
    sourceBytes: 3549220, releaseBytes: 1093576,
    rootName: 'SF_PLACE_CLAIM_OUTPOST_CATCHER_ROOT', visualCenterXZ: { x: 4.2387, z: 0 }, emissiveZ: -8.125,
  }),
  place_claim_outpost_fence: binding({
    partId: 'place_claim_outpost_fence', assetId: 'SF_PLACE_CLAIM_OUTPOST_FENCE',
    sourceSha256: '5ca570eb29ea10c5594ca7abe6c2ae6ff1c7426235a7739ae3553cab6ad8d414',
    releaseSha256: 'a6b7a5043f5268978a92be4e19e130a984e6b12576ce4deb1264c75201159f36',
    sourceBytes: 3637652, releaseBytes: 1119356,
    rootName: 'SF_PLACE_CLAIM_OUTPOST_FENCE_ROOT', visualCenterXZ: { x: 2.3174, z: -1.9213 }, emissiveZ: -20.10449981689453,
  }),
  place_claim_outpost_relay: binding({
    partId: 'place_claim_outpost_relay', assetId: 'SF_PLACE_CLAIM_OUTPOST_RELAY',
    sourceSha256: '945d66a35df8d0c2c4b553cb8b5e5653c30fbae07a21cb17563f29f83cd7e005',
    releaseSha256: '278c8f9b7a5d62f7af004b8d1a13b57686dff1375e03ef604df9428d323d5bd3',
    sourceBytes: 3189868, releaseBytes: 1003424,
    rootName: 'SF_PLACE_CLAIM_OUTPOST_RELAY_ROOT', visualCenterXZ: { x: 3.3318, z: 0 }, emissiveZ: -24.472501754760742,
  }),
  place_landmark_wreck_cathedral: binding({
    partId: 'place_landmark_wreck_cathedral',
    assetId: 'SF_LANDMARK_PLACE_LANDMARK_WRECK_CATHEDRAL',
    sourceSha256: '7a7e4b02b7ed37814a402b6e7b33f900533bb10f10c074bd9f9a08574d53d05f',
    releaseSha256: '163ae51227a49827511a157ef8b1bffc1867a6f3c6c17da4fba4cbfff9af2f93',
    sourceBytes: 19620348,
    releaseBytes: 5352488,
    rootName: 'SF_PLACE_LANDMARK_WRECK_CATHEDRAL_ROOT',
    visualCenterXZ: { x: 16.00636548, z: -12.99468677 },
    socketBindings: cathedralSockets,
  }),
  // PQ-195.00: the Third Shift SP-07 flywheel assembly — the moving industrial load.
  // XZ-symmetric about +X; circumradius 15.02 WU fills (not overfills) its 16 WU body.
  place_breakaway_sp07: binding({
    partId: 'place_breakaway_sp07', assetId: 'SF_PLACE_BREAKAWAY_SP07',
    sourceSha256: 'e813fe6760aef2a28b60d4d9f5fba85e194d89d05891e733feb27cc0d33d520d',
    releaseSha256: 'a50d1f31090d8d89aca98ecf70955d5a39d67edac6bd2d75ad0e46ab0e45da17',
    sourceBytes: 876300, releaseBytes: 373664,
    rootName: 'SF_PLACE_BREAKAWAY_SP07_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: spindleSockets,
  }),
  // PQ-195.00: the capture fork receiver extension ahead of the Concord Lawful Catcher
  // head. Origin is the mouth plane, inward +X; the mouth socket is the placement
  // authority, so the visual center is the mouth itself.
  place_breakaway_fork: binding({
    partId: 'place_breakaway_fork', assetId: 'SF_PLACE_BREAKAWAY_FORK',
    sourceSha256: '4a68d5a83bbc754ffc3d1af70df7a6236b69867b79ab0332e4b36d5d4799ff64',
    releaseSha256: '15f2ae4cc576669180e9e281260338cda8b23141f3d4d0a5b88309b599c1c054',
    sourceBytes: 1636244, releaseBytes: 441304,
    rootName: 'SF_PLACE_BREAKAWAY_FORK_ROOT', visualCenterXZ: { x: 0, z: 0 },
    socketBindings: forkSockets,
  }),
});

export function worldSiteAssetBinding(placeId) {
  return WORLD_SITE_ASSET_BINDINGS[placeId] || null;
}

export function worldSiteSocketTransform(placeId, socketName) {
  const bindingValue = worldSiteAssetBinding(placeId);
  return bindingValue && bindingValue.sockets[socketName]
    ? bindingValue.sockets[socketName].transform
    : null;
}

export function validateWorldSiteAssetBinding(value) {
  if (!value || value.contractVersion !== 1 || !value.source || !value.release
    || !value.root || !value.sockets || !finiteXZ(value.visualCenterXZ)) return false;
  if (!validTransform(value.root.transform)) return false;
  return Object.values(value.sockets).every((entry) => entry && typeof entry.role === 'string'
    && entry.role.length > 0 && validTransform(entry.transform));
}

function validTransform(value) {
  return !!value
    && finiteArray(value.translation, 3)
    && finiteArray(value.rotation, 4)
    && finiteArray(value.scale, 3);
}

function finiteArray(value, length) {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

function finiteXZ(value) {
  return !!value && Number.isFinite(value.x) && Number.isFinite(value.z);
}

export default WORLD_SITE_ASSET_BINDINGS;
