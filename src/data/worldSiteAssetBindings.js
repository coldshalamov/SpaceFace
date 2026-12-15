// PQ-017 immutable asset/socket snapshot. Everything measured from the GLBs (source/release
// SHA-256 and byte counts, socket transforms) is generated from assets/ships/release/release_manifest.json
// and the bound GLBs by scripts/gen-world-site-bindings.mjs. The hand-authored design below
// (partIds, roles, visual centers, comments) stays authored; test/world-site-assets.test.mjs
// verifies the pins against both GLBs and the manifest. Simulation never parses renderer assets.

// <generated:world-site-bindings>
// Generated from assets/ships/release/release_manifest.json and the bound source/release GLBs
// by scripts/gen-world-site-bindings.mjs. Do not hand-edit; run `node scripts/gen-world-site-bindings.mjs`.
const WORLD_SITE_ASSET_PINS = Object.freeze({
  place_ceres_second_measure: Object.freeze({
    sourceSha256: 'd121fb264943c4ff271f66c423f1c06914758fcd7d8fd58e350c65fa24ac4c66',
    releaseSha256: '009c76381c60544613b95f0deb3276cb9a377eee86507e8e800b4c9e09cd31f9',
    sourceBytes: 8027504,
    releaseBytes: 2894544,
    sockets: Object.freeze({
      SOCKET_Section_Crossbeam: Object.freeze({ translation: Object.freeze([40, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Section_Keel: Object.freeze({ translation: Object.freeze([0, 0, 35]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Section_LongPlate: Object.freeze({ translation: Object.freeze([-40, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Support_A: Object.freeze({ translation: Object.freeze([-59, 0, -27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Support_B: Object.freeze({ translation: Object.freeze([59, 0, -27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Support_C: Object.freeze({ translation: Object.freeze([20.25, 0, 47.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_ceres_second_measure_long_plate: Object.freeze({
    sourceSha256: 'bd4fa5b24f23e60d125d6e6d2631b6e46dfa66726d496831e7e97d3d88183771',
    releaseSha256: '29625dac9588d3d9e44f8b88c46cd2fb679d0e3cb492ddafd4d3199562ebc61b',
    sourceBytes: 1003608,
    releaseBytes: 366992,
    sockets: Object.freeze({
      SOCKET_Cut_A: Object.freeze({ translation: Object.freeze([0, 0, -27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Cut_B: Object.freeze({ translation: Object.freeze([0, 0, 27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Recovery: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Tow: Object.freeze({ translation: Object.freeze([0, 2.5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_ceres_second_measure_crossbeam: Object.freeze({
    sourceSha256: '1fd5fc140df471865ef713d6d34211d4473412caec60ca59271bb03820b9e16c',
    releaseSha256: '985bac61950a8ec8c1754ad444627e8aa7ffa8a083cee3dedb4cf0a5fbc24187',
    sourceBytes: 884780,
    releaseBytes: 337436,
    sockets: Object.freeze({
      SOCKET_Cut_A: Object.freeze({ translation: Object.freeze([0, 0, -27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Cut_B: Object.freeze({ translation: Object.freeze([0, 0, 27.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Recovery: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Tow: Object.freeze({ translation: Object.freeze([0, 3, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_ceres_second_measure_keel: Object.freeze({
    sourceSha256: '9f6c01bfbccd1d3122f7e1b2ced65abf69d662849cfdb1f9bee9a9f948f0c06c',
    releaseSha256: '3de8d7312943ee9294d89847637283fb3fab25e6cefd084f9ea75ac564d486b5',
    sourceBytes: 498316,
    releaseBytes: 229808,
    sockets: Object.freeze({
      SOCKET_Cut_A: Object.freeze({ translation: Object.freeze([-17.5, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Cut_B: Object.freeze({ translation: Object.freeze([17.5, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Recovery: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Tow: Object.freeze({ translation: Object.freeze([0, 3, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_conveyor_barge: Object.freeze({
    sourceSha256: 'dabe951102d9add245eed0897e60e8f7cd4d6fecb2be966741a8f15c29cfe214',
    releaseSha256: 'fb437cdd7ef30b80e23c4f317a7299a45ff1f25cb87ab84542778ac862a6a6c4',
    sourceBytes: 1695692,
    releaseBytes: 727100,
    sockets: Object.freeze({
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([33.852500915527344, 3.012500047683716, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Barge_Bridge: Object.freeze({ translation: Object.freeze([44, 5.5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Container_Fore: Object.freeze({ translation: Object.freeze([12, 5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Container_Mid: Object.freeze({ translation: Object.freeze([22, 5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Container_Aft: Object.freeze({ translation: Object.freeze([32, 5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([26, 6.199999809265137, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Drive_Plume: Object.freeze({ translation: Object.freeze([-2.5, 2.200000047683716, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Status_Port: Object.freeze({ translation: Object.freeze([44, 0, -7.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Status_Starboard: Object.freeze({ translation: Object.freeze([44, 0, 7.5]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_claim_outpost_base: Object.freeze({
    sourceSha256: 'ecb50d9743ffbcb9750be9e5dc53f898b88ed1d4f3b0c44463296dc12b33e0da',
    releaseSha256: '791a9eb601a14ae67ffb7cc8e8e7b1add14fe0322c3376df75e05be2bd63d76c',
    sourceBytes: 2628908,
    releaseBytes: 832556,
    sockets: Object.freeze({
      SOCKET_Dock_Approach: Object.freeze({ translation: Object.freeze([48, 0, -2]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([0, 0, -8.125]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Defense: Object.freeze({ translation: Object.freeze([20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Depot: Object.freeze({ translation: Object.freeze([-20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Refinery: Object.freeze({ translation: Object.freeze([-20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Teleporter: Object.freeze({ translation: Object.freeze([20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_claim_outpost_refinery: Object.freeze({
    sourceSha256: '73a722790e533311dd052cb893327240ab76a0d08a74dbb16b72eb664478ef6b',
    releaseSha256: '2a045dfd4ddeb6e60ec222cd5d233cf12adcfe74780da537ea3846aa4ae5e8cf',
    sourceBytes: 3731300,
    releaseBytes: 1142064,
    sockets: Object.freeze({
      SOCKET_Dock_Approach: Object.freeze({ translation: Object.freeze([48, 0, -2]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([0, 0, -20.10449981689453]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Defense: Object.freeze({ translation: Object.freeze([20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Depot: Object.freeze({ translation: Object.freeze([-20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Refinery: Object.freeze({ translation: Object.freeze([-20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Teleporter: Object.freeze({ translation: Object.freeze([20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_claim_outpost_catcher: Object.freeze({
    sourceSha256: 'e7b5b21cf41579ed309c89ea563c93500087b9ba223dfcdad94859cb5fcdecca',
    releaseSha256: '3a86971ad0524c7b6bab722b47d220c3c568237a739d0b0215ef3dcb29398941',
    sourceBytes: 3542604,
    releaseBytes: 1093576,
    sockets: Object.freeze({
      SOCKET_Dock_Approach: Object.freeze({ translation: Object.freeze([48, 0, -2]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([0, 0, -8.125]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Defense: Object.freeze({ translation: Object.freeze([20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Depot: Object.freeze({ translation: Object.freeze([-20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Refinery: Object.freeze({ translation: Object.freeze([-20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Teleporter: Object.freeze({ translation: Object.freeze([20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_claim_outpost_fence: Object.freeze({
    sourceSha256: '7312bd6d63c0683a58f15891a35c42befda537d8c2bb71024e64762032e095f7',
    releaseSha256: 'a6b7a5043f5268978a92be4e19e130a984e6b12576ce4deb1264c75201159f36',
    sourceBytes: 3631528,
    releaseBytes: 1119356,
    sockets: Object.freeze({
      SOCKET_Dock_Approach: Object.freeze({ translation: Object.freeze([48, 0, -2]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([0, 0, -20.10449981689453]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Defense: Object.freeze({ translation: Object.freeze([20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Depot: Object.freeze({ translation: Object.freeze([-20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Refinery: Object.freeze({ translation: Object.freeze([-20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Teleporter: Object.freeze({ translation: Object.freeze([20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_claim_outpost_relay: Object.freeze({
    sourceSha256: '935fe5d4e308aec3b50310672ba20b3f01b1518f37ac593e55d9f0bec9227d9c',
    releaseSha256: '278c8f9b7a5d62f7af004b8d1a13b57686dff1375e03ef604df9428d323d5bd3',
    sourceBytes: 3183248,
    releaseBytes: 1003424,
    sockets: Object.freeze({
      SOCKET_Dock_Approach: Object.freeze({ translation: Object.freeze([48, 0, -2]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Emissive: Object.freeze({ translation: Object.freeze([0, 0, -24.472501754760742]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Defense: Object.freeze({ translation: Object.freeze([20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Depot: Object.freeze({ translation: Object.freeze([-20, -20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Refinery: Object.freeze({ translation: Object.freeze([-20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Module_Teleporter: Object.freeze({ translation: Object.freeze([20, 20, -1]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Structure_Core: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_landmark_wreck_cathedral: Object.freeze({
    sourceSha256: '18192b2dbf9e44de519b93560b74d4f0901fd21b6266847c075066ae21349897',
    releaseSha256: '163ae51227a49827511a157ef8b1bffc1867a6f3c6c17da4fba4cbfff9af2f93',
    sourceBytes: 19616480,
    releaseBytes: 5352488,
    sockets: Object.freeze({
      INTERACTION_HangarCavity: Object.freeze({ translation: Object.freeze([0, 5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SALVAGE_ConduitBank: Object.freeze({ translation: Object.freeze([99.37923431396484, 24.087305068969727, -68.28560638427734]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SALVAGE_EngineMachinery: Object.freeze({ translation: Object.freeze([-226.73182678222656, 12.388017654418945, 5.248732566833496]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SALVAGE_ServiceRack: Object.freeze({ translation: Object.freeze([-125.59925842285156, -2.267620801925659, -50.781742095947266]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Flythrough_Entry: Object.freeze({ translation: Object.freeze([-278.13482666015625, 0.10397624969482422, -31.204429626464844]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_Flythrough_Exit: Object.freeze({ translation: Object.freeze([303.7676086425781, 23.767391204833984, -45.19260787963867]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      SOCKET_TheMarker: Object.freeze({ translation: Object.freeze([140.27813720703125, 141.1614532470703, -18.738412857055664]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      ZONE_Bridge: Object.freeze({ translation: Object.freeze([187.67970275878906, 89.22998046875, -27.353229522705078]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      ZONE_BrokenKeel: Object.freeze({ translation: Object.freeze([0, -58, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      ZONE_Propulsion: Object.freeze({ translation: Object.freeze([-240.85142517089844, -1.089632511138916, -23.957263946533203]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      ZONE_Service_Port: Object.freeze({ translation: Object.freeze([-124.28954315185547, 6.782212257385254, 48.83946228027344]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      ZONE_Service_Starboard: Object.freeze({ translation: Object.freeze([110.7385025024414, 28.541553497314453, -73.49394989013672]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_breakaway_sp07: Object.freeze({
    sourceSha256: '70e2172c0b44d60ba008f6e1c8c1d3222515e60ca5cfc04d3b3f7e11e3cb1d5b',
    releaseSha256: 'a50d1f31090d8d89aca98ecf70955d5a39d67edac6bd2d75ad0e46ab0e45da17',
    sourceBytes: 870296,
    releaseBytes: 373664,
    sockets: Object.freeze({
      socket_tow_front: Object.freeze({ translation: Object.freeze([14, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      socket_tow_aft: Object.freeze({ translation: Object.freeze([-14, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      socket_service: Object.freeze({ translation: Object.freeze([3, 11, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
  place_breakaway_fork: Object.freeze({
    sourceSha256: '4a68d5a83bbc754ffc3d1af70df7a6236b69867b79ab0332e4b36d5d4799ff64',
    releaseSha256: '15f2ae4cc576669180e9e281260338cda8b23141f3d4d0a5b88309b599c1c054',
    sourceBytes: 1636244,
    releaseBytes: 441304,
    sockets: Object.freeze({
      socket_mouth: Object.freeze({ translation: Object.freeze([0, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      socket_seat: Object.freeze({ translation: Object.freeze([44, 0, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
      socket_service: Object.freeze({ translation: Object.freeze([77, 5.5, 0]), rotation: Object.freeze([0, 0, 0, 1]), scale: Object.freeze([1, 1, 1]) }),
    }),
  }),
});
// </generated:world-site-bindings>

const tf = (translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1]) => Object.freeze({
  translation: Object.freeze(translation),
  rotation: Object.freeze(rotation),
  scale: Object.freeze(scale),
});

function socketTransform(partId, socketName) {
  const pin = WORLD_SITE_ASSET_PINS[partId];
  const transform = pin && pin.sockets ? pin.sockets[socketName] : null;
  return transform ? tf(transform.translation, transform.rotation, transform.scale) : null;
}

function bindSockets(partId, roles) {
  return Object.freeze(Object.fromEntries(Object.entries(roles).map(([socketName, role]) => [
    socketName,
    Object.freeze({ role, transform: socketTransform(partId, socketName) }),
  ])));
}

const outpostSocketRoles = Object.freeze({
  SOCKET_Dock_Approach: 'dock_approach',
  SOCKET_Emissive: 'emissive',
  SOCKET_Module_Defense: 'module_defense',
  SOCKET_Module_Depot: 'module_depot',
  SOCKET_Module_Refinery: 'module_refinery',
  SOCKET_Module_Teleporter: 'module_teleporter',
  SOCKET_Structure_Core: 'structure_core',
});

const cathedralSocketRoles = Object.freeze({
  INTERACTION_HangarCavity: 'future_world_site_cavity',
  SALVAGE_ConduitBank: 'future_salvage_node',
  SALVAGE_EngineMachinery: 'future_salvage_node',
  SALVAGE_ServiceRack: 'future_salvage_node',
  SOCKET_Flythrough_Entry: 'flythrough_entry',
  SOCKET_Flythrough_Exit: 'flythrough_exit',
  SOCKET_TheMarker: 'the_marker',
  ZONE_Bridge: 'bridge_zone',
  ZONE_BrokenKeel: 'broken_keel_zone',
  ZONE_Propulsion: 'propulsion_zone',
  ZONE_Service_Port: 'service_zone',
  ZONE_Service_Starboard: 'service_zone',
});

// PQ-195.00: the Third Shift SP-07 spindle is XZ-symmetric about its long axis; the tow
// sockets at +-14 X are the visible tow points, the +Y service socket the lug side.
const spindleSocketRoles = Object.freeze({
  socket_tow_front: 'tow_front',
  socket_tow_aft: 'tow_aft',
  socket_service: 'service',
});

// PQ-195.00: the capture fork's origin IS the mouth plane (inward +X), so the mouth
// socket is the placement authority and the visual center is the mouth itself.
const forkSocketRoles = Object.freeze({
  socket_mouth: 'fork_mouth',
  socket_seat: 'fork_seat',
  socket_service: 'service',
});

function binding({
  partId,
  assetId,
  rootName,
  visualCenterXZ,
  sockets: socketRoles,
}) {
  const pin = WORLD_SITE_ASSET_PINS[partId];
  return Object.freeze({
    contractVersion: 1,
    partId,
    assetId,
    source: Object.freeze({
      path: `assets/ships/parts/places/${partId}.glb`,
      sha256: pin ? pin.sourceSha256 : null,
      bytes: pin ? pin.sourceBytes : null,
    }),
    release: Object.freeze({
      path: `assets/ships/release/parts/places/${partId}.glb`,
      sha256: pin ? pin.releaseSha256 : null,
      bytes: pin ? pin.releaseBytes : null,
    }),
    root: Object.freeze({ name: rootName, transform: tf() }),
    visualCenterXZ: Object.freeze(visualCenterXZ),
    sockets: bindSockets(partId, socketRoles),
  });
}

// Alien Ecology program (design/alien-ecology-program doc 09): the DMC service barge bound for
// the Cinder Nursery site. Socket names are the GLB's own semantic nodes — bridge, container
// row, drive plume, emissive mast — so components sit on real geometry.
const conveyorBargeSocketRoles = Object.freeze({
  SOCKET_Structure_Core: 'structure_core',
  SOCKET_Barge_Bridge: 'bridge_zone',
  SOCKET_Container_Fore: 'container_row',
  SOCKET_Container_Mid: 'container_row',
  SOCKET_Container_Aft: 'container_row',
  SOCKET_Emissive: 'emissive',
  SOCKET_Drive_Plume: 'drive_plume',
  SOCKET_Status_Port: 'status_light',
  SOCKET_Status_Starboard: 'status_light',
});

export const WORLD_SITE_ASSET_BINDINGS = Object.freeze({
  // P03: exact source/release socket snapshots. Source metres ×2; retain authoring origin.
  place_ceres_second_measure: binding({
    partId: 'place_ceres_second_measure', assetId: 'SF_PLACE_CERES_SECOND_MEASURE',
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: Object.freeze({
      SOCKET_Section_Crossbeam: 'attachment',
      SOCKET_Section_Keel: 'attachment',
      SOCKET_Section_LongPlate: 'attachment',
      SOCKET_Structure_Core: 'attachment',
      SOCKET_Support_A: 'attachment',
      SOCKET_Support_B: 'attachment',
      SOCKET_Support_C: 'attachment',
    }),
  }),
  place_ceres_second_measure_long_plate: binding({
    partId: 'place_ceres_second_measure_long_plate', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_LONG_PLATE',
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_LONG_PLATE_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: Object.freeze({
      SOCKET_Cut_A: 'attachment',
      SOCKET_Cut_B: 'attachment',
      SOCKET_Recovery: 'attachment',
      SOCKET_Tow: 'attachment',
    }),
  }),
  place_ceres_second_measure_crossbeam: binding({
    partId: 'place_ceres_second_measure_crossbeam', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_CROSSBEAM',
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_CROSSBEAM_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: Object.freeze({
      SOCKET_Cut_A: 'attachment',
      SOCKET_Cut_B: 'attachment',
      SOCKET_Recovery: 'attachment',
      SOCKET_Tow: 'attachment',
    }),
  }),
  place_ceres_second_measure_keel: binding({
    partId: 'place_ceres_second_measure_keel', assetId: 'SF_PLACE_CERES_SECOND_MEASURE_KEEL',
    rootName: 'SF_PLACE_CERES_SECOND_MEASURE_KEEL_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: Object.freeze({
      SOCKET_Cut_A: 'attachment',
      SOCKET_Cut_B: 'attachment',
      SOCKET_Recovery: 'attachment',
      SOCKET_Tow: 'attachment',
    }),
  }),
  place_conveyor_barge: binding({
    partId: 'place_conveyor_barge', assetId: 'SF_PLACE_CONVEYOR_BARGE',
    rootName: 'place_conveyor_barge', visualCenterXZ: { x: 33.8525, z: 0 },
    sockets: conveyorBargeSocketRoles,
  }),
  place_claim_outpost_base: binding({
    partId: 'place_claim_outpost_base', assetId: 'SF_PLACE_CLAIM_OUTPOST_BASE',
    rootName: 'SF_PLACE_CLAIM_OUTPOST_BASE_ROOT', visualCenterXZ: { x: 4.2387, z: 0 },
    sockets: outpostSocketRoles,
  }),
  place_claim_outpost_refinery: binding({
    partId: 'place_claim_outpost_refinery', assetId: 'SF_PLACE_CLAIM_OUTPOST_REFINERY',
    rootName: 'SF_PLACE_CLAIM_OUTPOST_REFINERY_ROOT', visualCenterXZ: { x: 2.3174, z: -1.9213 },
    sockets: outpostSocketRoles,
  }),
  // PQ-022.heist-receivers-promote: the Tethys heist receivers wear their own KEEP re-authored
  // bodies (open-mouth impound fork / asymmetric shielded-handoff receiver). The shared
  // place_claim_outpost_base and _refinery bodies above stay bound to the World Site stages; these
  // entries reuse those sockets/center (+X approach unchanged) under separate place ids.
  place_claim_outpost_catcher: binding({
    partId: 'place_claim_outpost_catcher', assetId: 'SF_PLACE_CLAIM_OUTPOST_CATCHER',
    rootName: 'SF_PLACE_CLAIM_OUTPOST_CATCHER_ROOT', visualCenterXZ: { x: 4.2387, z: 0 },
    sockets: outpostSocketRoles,
  }),
  place_claim_outpost_fence: binding({
    partId: 'place_claim_outpost_fence', assetId: 'SF_PLACE_CLAIM_OUTPOST_FENCE',
    rootName: 'SF_PLACE_CLAIM_OUTPOST_FENCE_ROOT', visualCenterXZ: { x: 2.3174, z: -1.9213 },
    sockets: outpostSocketRoles,
  }),
  place_claim_outpost_relay: binding({
    partId: 'place_claim_outpost_relay', assetId: 'SF_PLACE_CLAIM_OUTPOST_RELAY',
    rootName: 'SF_PLACE_CLAIM_OUTPOST_RELAY_ROOT', visualCenterXZ: { x: 3.3318, z: 0 },
    sockets: outpostSocketRoles,
  }),
  place_landmark_wreck_cathedral: binding({
    partId: 'place_landmark_wreck_cathedral',
    assetId: 'SF_LANDMARK_PLACE_LANDMARK_WRECK_CATHEDRAL',
    rootName: 'SF_PLACE_LANDMARK_WRECK_CATHEDRAL_ROOT',
    visualCenterXZ: { x: 16.00636548, z: -12.99468677 },
    sockets: cathedralSocketRoles,
  }),
  // PQ-195.00: the Third Shift SP-07 flywheel assembly — the moving industrial load.
  // XZ-symmetric about +X; circumradius 15.02 WU fills (not overfills) its 16 WU body.
  place_breakaway_sp07: binding({
    partId: 'place_breakaway_sp07', assetId: 'SF_PLACE_BREAKAWAY_SP07',
    rootName: 'SF_PLACE_BREAKAWAY_SP07_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: spindleSocketRoles,
  }),
  // PQ-195.00: the capture fork receiver extension ahead of the Concord Lawful Catcher
  // head. Origin is the mouth plane, inward +X; the mouth socket is the placement
  // authority, so the visual center is the mouth itself.
  place_breakaway_fork: binding({
    partId: 'place_breakaway_fork', assetId: 'SF_PLACE_BREAKAWAY_FORK',
    rootName: 'SF_PLACE_BREAKAWAY_FORK_ROOT', visualCenterXZ: { x: 0, z: 0 },
    sockets: forkSocketRoles,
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
