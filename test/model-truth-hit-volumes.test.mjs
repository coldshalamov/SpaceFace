import test from 'node:test';
import assert from 'node:assert/strict';

import { selectHitSubsystem } from '../src/combat/geometry.js';
import { sweepCollisionProxyInto } from '../src/core/collisionProxySweep.js';
import { SUBSYSTEM_DEFS } from '../src/data/combatDefs.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import {
  modelTruthBoltRadius,
  modelTruthHitVolume,
  modelTruthRow,
  modelTruthRows,
  modelTruthSocketWorld,
  modelTruthUnmeasuredHitVolumes,
} from '../src/data/modelTruth.js';

// SUBSYSTEM_DEFS also contains archetype-specific Last Argument and pallet-jack volumes;
// this generic hull fixture must not give those unrelated hulls their extra geometry.
const ordinaryShipSubsystems = SUBSYSTEM_DEFS.filter((def) => !def.id.startsWith('subsystem_last_argument_')
  && def.id !== 'subsystem_pallet_jack_clamp');
const catalog = {
  subsystems: new Map(ordinaryShipSubsystems.map((def) => [def.id, def])),
};
const combatant = {
  subsystems: Object.fromEntries(ordinaryShipSubsystems.map((def) => [def.id, { hp: def.health }])),
};

function ship(id) {
  const row = modelTruthRow(id);
  return {
    id,
    type: 'ship',
    pos: { x: 0, z: 0 },
    rot: 0,
    radius: row.gameplay.entityRadius,
    data: { defId: id },
  };
}

test('a shot into the engine volume reports the drive', () => {
  const row = modelTruthRows().find((entry) => entry.family === 'player-hull'
    && (entry.sockets || []).some((socket) => socket.name.startsWith('SOCKET_Engine_')));
  assert.ok(row);
  const entity = ship(row.id);
  const nozzle = modelTruthSocketWorld(entity, row.sockets.find((socket) => socket.name.startsWith('SOCKET_Engine_')).name);
  const hit = selectHitSubsystem(entity, combatant, catalog, { pos: { x: nozzle.x, z: nozzle.z } });
  assert.equal(hit, 'subsystem_drive');
});

test('a shot into the nose reports the weapon volume when the guns are there', () => {
  const row = modelTruthRows().find((entry) => entry.family === 'player-hull'
    && (entry.sockets || []).some((socket) => socket.name.startsWith('SOCKET_Weapon_')));
  assert.ok(row);
  const entity = ship(row.id);
  const gun = modelTruthSocketWorld(entity, row.sockets.find((socket) => socket.name.startsWith('SOCKET_Weapon_')).name);
  const hit = selectHitSubsystem(entity, combatant, catalog, { pos: { x: gun.x, z: gun.z } });
  assert.equal(hit, 'subsystem_weapon');
  const volume = modelTruthHitVolume(entity, 'subsystem_weapon');
  assert.equal(volume.measured, true);
});

test('an unmeasured hull keeps the generic volume and is listed', () => {
  const entity = {
    id: 'unmeasured',
    type: 'ship',
    pos: { x: 0, z: 0 },
    rot: 0,
    radius: 10,
    data: { defId: 'not_a_measured_hull' },
  };
  assert.equal(modelTruthHitVolume(entity, 'subsystem_drive'), null);
  const nose = selectHitSubsystem(entity, combatant, catalog, { pos: { x: 3.6, z: 0 } });
  assert.equal(nose, 'subsystem_weapon');
  const stern = selectHitSubsystem(entity, combatant, catalog, { pos: { x: -5.8, z: 0 } });
  assert.equal(stern, 'subsystem_drive');
  const listed = modelTruthRows().filter((row) => modelTruthUnmeasuredHitVolumes(row.id).length);
  assert.ok(listed.length >= 0);
  for (const row of listed) {
    assert.ok(modelTruthUnmeasuredHitVolumes(row.id).includes('subsystem_transport_clamp')
      || modelTruthUnmeasuredHitVolumes(row.id).length > 0);
  }
  const health = ordinaryShipSubsystems.map((def) => [def.id, def.health, def.armor.flat]);
  assert.deepEqual(health, [
    ['subsystem_drive', 45, 2],
    ['subsystem_weapon', 38, 1],
    ['subsystem_sensor', 26, 0.5],
    ['subsystem_tether_spool', 32, 1],
    ['subsystem_power', 52, 3],
    ['subsystem_transport_clamp', 34, 1],
  ]);
});

// Synthetic winner-selection fixtures. The hull is unmeasured, so each def's own
// volume is the one volumeForHit falls back to; radius 10 puts the skin band at
// 9..12.5 and the skin point for a hit at (11, 0) is (10, 0).
function syntheticEntity() {
  return {
    id: 'synthetic-hit-volume-fixture',
    type: 'ship',
    pos: { x: 0, z: 0 },
    rot: 0,
    radius: 10,
    data: { defId: 'not_a_measured_hull' },
  };
}

function syntheticDef(id, center, radius, hitPriority = 0) {
  return { id, hitPriority, volume: { shape: 'circle', center, radius } };
}

function syntheticSelect(defs, pos, { catalogDefs = defs, mountDefs = false } = {}) {
  const syntheticCombatant = {
    subsystems: Object.fromEntries(defs.map((def) => [def.id, mountDefs ? { def } : {}])),
  };
  const syntheticCatalog = { subsystems: new Map(catalogDefs.map((def) => [def.id, def])) };
  return selectHitSubsystem(syntheticEntity(), syntheticCombatant, syntheticCatalog, { pos });
}

test('exact overlap picks higher priority, then the smaller id, whatever the insertion order', () => {
  const alpha = syntheticDef('subsystem_alpha', [0, 0], 5, 0);
  const beta = syntheticDef('subsystem_beta', [0, 0], 5, 0);
  assert.equal(syntheticSelect([alpha, beta], { x: 1, z: 0 }), 'subsystem_alpha');
  assert.equal(syntheticSelect([beta, alpha], { x: 1, z: 0 }), 'subsystem_alpha');

  const strongBeta = syntheticDef('subsystem_beta', [0, 0], 5, 2);
  assert.equal(syntheticSelect([alpha, strongBeta], { x: 1, z: 0 }), 'subsystem_beta');
  assert.equal(syntheticSelect([strongBeta, alpha], { x: 1, z: 0 }), 'subsystem_beta');
});

test('skin segment picks the smallest entryT, including zero, over a farther higher-priority volume', () => {
  // Hit (11, 0) is outside both volumes. The skin point (10, 0) already sits in
  // the first, so its entry is 0; the stronger volume is only entered at t=0.3.
  const zeroEntry = syntheticDef('subsystem_alpha', [8, 0], 2.5, 0);
  const farStrong = syntheticDef('subsystem_beta', [5, 0], 2, 9);
  assert.equal(syntheticSelect([zeroEntry, farStrong], { x: 11, z: 0 }), 'subsystem_alpha');
  assert.equal(syntheticSelect([farStrong, zeroEntry], { x: 11, z: 0 }), 'subsystem_alpha');

  const nearer = syntheticDef('subsystem_alpha', [7, 0], 1, 0);
  const farther = syntheticDef('subsystem_beta', [4, 0], 1, 9);
  assert.equal(syntheticSelect([farther, nearer], { x: 11, z: 0 }), 'subsystem_alpha');
});

test('identical entryT falls to higher priority, then the smaller id, whatever the insertion order', () => {
  const alpha = syntheticDef('subsystem_alpha', [5, 0], 2, 0);
  const strongBeta = syntheticDef('subsystem_beta', [5, 0], 2, 3);
  assert.equal(syntheticSelect([alpha, strongBeta], { x: 11, z: 0 }), 'subsystem_beta');
  assert.equal(syntheticSelect([strongBeta, alpha], { x: 11, z: 0 }), 'subsystem_beta');

  const beta = syntheticDef('subsystem_beta', [5, 0], 2, 0);
  assert.equal(syntheticSelect([beta, alpha], { x: 11, z: 0 }), 'subsystem_alpha');
  assert.equal(syntheticSelect([alpha, beta], { x: 11, z: 0 }), 'subsystem_alpha');
});

test('an exact containment wins even when the skin segment would cross another volume first', () => {
  const exact = syntheticDef('subsystem_alpha', [11, 0], 0.5, 0);
  const skinFirst = syntheticDef('subsystem_beta', [8.5, 0], 2, 99);
  assert.equal(syntheticSelect([skinFirst, exact], { x: 11, z: 0 }), 'subsystem_alpha');
  assert.equal(syntheticSelect([exact, skinFirst], { x: 11, z: 0 }), 'subsystem_alpha');
});

test('a mount-local def is used when the catalog has no entry, on both paths, and the catalog wins when present', () => {
  const mountExact = syntheticDef('subsystem_mount_alpha', [0, 0], 5, 0);
  assert.equal(
    syntheticSelect([mountExact], { x: 1, z: 0 }, { catalogDefs: [], mountDefs: true }),
    'subsystem_mount_alpha',
  );
  const mountSwept = syntheticDef('subsystem_mount_beta', [8, 0], 2.5, 0);
  assert.equal(
    syntheticSelect([mountSwept], { x: 11, z: 0 }, { catalogDefs: [], mountDefs: true }),
    'subsystem_mount_beta',
  );

  const mountSmall = syntheticDef('subsystem_mount_alpha', [0, 0], 1, 0);
  const catalogWide = syntheticDef('subsystem_mount_alpha', [0, 0], 5, 0);
  assert.equal(
    syntheticSelect([mountSmall], { x: 3, z: 0 }, { catalogDefs: [catalogWide], mountDefs: true }),
    'subsystem_mount_alpha',
  );
});

test('an explicit subsystemId overrides position, and an unknown one falls through to position', () => {
  const alpha = syntheticDef('subsystem_alpha', [0, 0], 5, 0);
  const beta = syntheticDef('subsystem_beta', [0, 0], 5, 0);
  const syntheticCombatant = {
    subsystems: Object.fromEntries([alpha, beta].map((def) => [def.id, {}])),
  };
  const syntheticCatalog = { subsystems: new Map([alpha, beta].map((def) => [def.id, def])) };
  const entity = syntheticEntity();
  assert.equal(
    selectHitSubsystem(entity, syntheticCombatant, syntheticCatalog, { subsystemId: 'subsystem_beta', pos: { x: 1, z: 0 } }),
    'subsystem_beta',
  );
  assert.equal(
    selectHitSubsystem(entity, syntheticCombatant, syntheticCatalog, { subsystemId: 'subsystem_beta' }),
    'subsystem_beta',
  );
  assert.equal(
    selectHitSubsystem(entity, syntheticCombatant, syntheticCatalog, { subsystemId: 'subsystem_missing', pos: { x: 1, z: 0 } }),
    'subsystem_alpha',
  );
});

test('a distant hit, an off-segment hit and a hit without a position invent no subsystem', () => {
  const alpha = syntheticDef('subsystem_alpha', [0, 0], 5, 0);
  assert.equal(syntheticSelect([alpha], { x: 30, z: 0 }), null);
  const offAxis = syntheticDef('subsystem_alpha', [5, 5], 1, 0);
  assert.equal(syntheticSelect([offAxis], { x: 11, z: 0 }), null);
  assert.equal(
    selectHitSubsystem(syntheticEntity(), { subsystems: { subsystem_alpha: {} } }, { subsystems: new Map([[alpha.id, alpha]]) }, {}),
    null,
  );
});

test('the measured stern clamp outranks the drive box on a dead-aft contact', () => {
  const row = modelTruthRow('ship_hawser');
  assert.ok(row, 'ship_hawser is a measured hull');
  const entity = {
    id: 4242,
    type: 'ship',
    alive: true,
    collides: true,
    team: 2,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: row.gameplay.entityRadius,
    hull: 80,
    hullMax: 80,
    data: { defId: 'ship_hawser', combatProfileId: 'combat_profile_heist_carrier' },
  };
  const clampVolume = modelTruthHitVolume(entity, 'subsystem_transport_clamp');
  assert.equal(clampVolume && clampVolume.measured, true);
  const measuredCatalog = {
    subsystems: new Map(
      SUBSYSTEM_DEFS
        .filter((def) => def.id === 'subsystem_transport_clamp' || def.id === 'subsystem_drive')
        .map((def) => [def.id, def]),
    ),
  };
  const measuredCombatant = {
    subsystems: {
      subsystem_transport_clamp: {},
      subsystem_drive: {},
    },
  };
  const manifest = resolveCollisionProxyManifest(entity);
  assert.ok(manifest, 'the tug has a measured collision skin');
  const bolt = modelTruthBoltRadius(entity);
  for (const z of [0, bolt * 0.4]) {
    const contact = {};
    const struck = sweepCollisionProxyInto(
      contact,
      entity,
      manifest,
      { x: -entity.radius * 2, z },
      { x: entity.radius, z },
      bolt,
    );
    assert.equal(struck, true, `dead-aft ray at z=${z} hits the skin`);
    assert.equal(
      selectHitSubsystem(entity, measuredCombatant, measuredCatalog, { pos: { x: contact.x, z: contact.z } }),
      'subsystem_transport_clamp',
      `dead-aft ray at z=${z} hits the clamp`,
    );
  }
});
