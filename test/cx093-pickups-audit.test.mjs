// CX-093 — Audit test: 0 drawn rims/outlines/rings/bobbing icons on pickups,
// all 4 kinds read at a glance from their own material light, light-pool hooks
// fire only for large canisters/cargo, and all 4 kinds prewarm with 0 compiles.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  combatSpawnableExemplarSpecs,
  createVisualFactory,
  invalidateVisualFactoryCaches,
} from '../src/render/visualFactory.js';
import { packagedPropSpec } from '../src/render/visualOverrides.js';
import { resolveNocturneArchetype } from '../src/render/nocturne/content.js';
import { NOCTURNE_LAYOUTS, NOCTURNE_LIGHT_PROFILES } from '../src/data/nocturneLighting.js';
import {
  PICKUP_KIND,
  classifyPickupKind,
  isLargeLightPoolPickup,
} from '../src/core/pickupKind.js';

globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
test.afterEach(() => invalidateVisualFactoryCaches());

function makeEntity(overrides) {
  return {
    id: `cx093-${Math.random().toString(36).slice(2, 8)}`,
    alive: true,
    type: 'pickup',
    radius: 2.2,
    mass: 0.1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: {},
    ...overrides,
  };
}

function collectMeshes(root) {
  const out = [];
  root.traverse((node) => {
    if (node.isMesh || node.isSprite || node.isLine) out.push(node);
  });
  return out;
}

test('CX-093 audit: 0 drawn rims, outlines, rings, halos, or floating icons across all pickup kinds', () => {
  const factory = createVisualFactory();
  const samples = [
    ['scrap', makeEntity({ data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal', amount: 3 } })],
    ['credit_chip', makeEntity({ data: { kind: 'credit_chip', amount: 250 } })],
    ['ore', makeEntity({ data: { kind: 'ore', commodityId: 'cmdty_ore_iron', amount: 5 } })],
    ['repair_canister', makeEntity({ radius: 5, mass: 12, data: { kind: 'repair_canister', repairCanister: true, amount: 1 } })],
    ['swarm_repair', makeEntity({ radius: 5, mass: 12, data: { kind: 'swarm_repair', swarmRepair: true, amount: 1 } })],
    ['power_charge_pickup', makeEntity({ radius: 2.6, mass: 2, data: { kind: 'power_charge', powerCharge: true, amount: 1 } })],
    ['charge_cell_payload', makeEntity({ type: 'payload', radius: 3, mass: 20, data: { kind: 'payload', payloadType: 'charge_cell', chargeCell: { version: 1, charge: 50, collectAfter: 0 } } })],
    ['cargo_payload', makeEntity({ type: 'payload', radius: 3.5, mass: 40, data: { kind: 'cargo', salvagePool: { cmdty_ore_iron: 4 } } })],
    ['cargo_custody_pod', makeEntity({ radius: 3.5, mass: 16, data: { freightCustodyPod: true, salvagePool: { cmdty_ore_iron: 4 } } })],
    ['swarm_drop', makeEntity({ radius: 2.6, data: { kind: 'swarm_drop', dropId: 'magnet', swarmDrop: true, amount: 1 } })],
    ['volatile_pod', makeEntity({ radius: 3, data: { volatileClass: 'explosive', volatileLamp: 'amber' } })],
  ];

  for (const [label, entity] of samples) {
    const root = factory.build(entity);
    assert.ok(root, `${label}: builds a visual`);
    assert.ok(!root.userData.pickupHalo, `${label}: pickupHalo must be null/absent`);
    assert.equal(root.userData.worthBand, undefined, `${label}: worthBand ring must be absent`);

    const nodes = collectMeshes(root);
    assert.ok(nodes.length > 0, `${label}: renders real 3D geometry`);

    for (const node of nodes) {
      assert.equal(node.isSprite, undefined, `${label}/${node.name}: no floating sprite icons`);
      assert.equal(node.isLine, undefined, `${label}/${node.name}: no drawn outline lines`);
      const geoType = node.geometry && node.geometry.type;
      assert.notEqual(geoType, 'RingGeometry', `${label}/${node.name}: no RingGeometry rings`);
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        assert.ok(mat, `${label}/${node.name}: has material`);
        assert.notEqual(mat.type, 'MeshBasicMaterial', `${label}/${node.name}: no flat unlit MeshBasicMaterial sticker/rim`);
        assert.notEqual(mat.side, THREE.BackSide, `${label}/${node.name}: no BackSide outline shell`);
        assert.equal(mat.transparent, false, `${label}/${node.name}: no transparent halo/ring card`);
      }
      assert.ok(!/halo|ring|outline|icon|sticker/i.test(node.name || ''),
        `${label}: mesh name "${node.name}" must not be a halo/ring/outline/icon`);
    }
  }
});

test('CX-093 audit: all 4 pickup kinds read distinctly by their own material light', () => {
  const factory = createVisualFactory();

  // 1. Scrap: warm metal glint (metallic, warm R > G > B)
  const scrap = factory.build(makeEntity({
    data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal', amount: 3 },
  }));
  assert.equal(scrap.userData.pickupKind, PICKUP_KIND.SCRAP);
  const scrapMat = scrap.userData.gem.material;
  assert.ok(scrapMat.metalness >= 0.85, `scrap is real metal (metalness=${scrapMat.metalness})`);
  assert.ok(scrapMat.color.r > scrapMat.color.g && scrapMat.color.g > scrapMat.color.b,
    'scrap base albedo is warm metal');
  assert.ok(scrapMat.emissive.r > scrapMat.emissive.g && scrapMat.emissive.g > scrapMat.emissive.b,
    'scrap glint is warm metallic');
  assert.ok(scrapMat.emissiveIntensity > 0.3 && scrapMat.emissiveIntensity < 1.2,
    'scrap glint never drowns 3D metallic shading like a flat sticker');

  // 2. Repair canister: green-white lit band
  const repair = factory.build(makeEntity({
    radius: 5, mass: 12,
    data: { kind: 'repair_canister', repairCanister: true, amount: 1 },
  }));
  assert.equal(repair.userData.pickupKind, PICKUP_KIND.REPAIR_CANISTER);
  const repairBand = repair.getObjectByName('SwarmRepairLitBand');
  assert.ok(repairBand, 'repair canister has a dedicated lit band mesh');
  const bandCol = repairBand.material.emissive;
  assert.ok(bandCol.g > 0.85 && bandCol.r > 0.45 && bandCol.b > 0.65 && bandCol.g >= bandCol.r,
    `repair lit band is green-white (rgb=${bandCol.r.toFixed(2)},${bandCol.g.toFixed(2)},${bandCol.b.toFixed(2)})`);
  assert.ok(repairBand.material.emissiveIntensity >= 2.0, 'repair lit band glows from its own material');

  // 3. Power charge: violet core
  const charge = factory.build(makeEntity({
    type: 'payload', radius: 3, mass: 20,
    data: { kind: 'payload', payloadType: 'charge_cell', chargeCell: { version: 1, charge: 50, collectAfter: 0 } },
  }));
  assert.equal(charge.userData.pickupKind, PICKUP_KIND.POWER_CHARGE);
  assert.equal(charge.userData.visualLanguage, 'power-charge-core');
  const coreMesh = charge.getObjectByName('PowerChargeCore');
  assert.ok(coreMesh, 'power charge has an exposed core mesh');
  const coreCol = coreMesh.material.emissive;
  assert.ok(coreCol.b > coreCol.g * 1.5 && coreCol.r > coreCol.g * 1.3,
    `power charge core is violet (rgb=${coreCol.r.toFixed(2)},${coreCol.g.toFixed(2)},${coreCol.b.toFixed(2)})`);
  assert.ok(coreMesh.material.emissiveIntensity >= 2.0, 'power charge core glows from its own material');

  // 4. Cargo: amber placard light
  const cargo = factory.build(makeEntity({
    type: 'payload', radius: 3.5, mass: 40,
    data: { kind: 'cargo', salvagePool: { cmdty_ore_iron: 4 } },
  }));
  assert.equal(cargo.userData.pickupKind, PICKUP_KIND.CARGO);
  const placard = cargo.getObjectByName('CargoAmberPlacard');
  assert.ok(placard, 'cargo canister has an amber placard light mesh');
  const placardCol = placard.material.emissive;
  assert.ok(placardCol.r > placardCol.g && placardCol.g > placardCol.b * 2,
    `cargo placard is amber (rgb=${placardCol.r.toFixed(2)},${placardCol.g.toFixed(2)},${placardCol.b.toFixed(2)})`);
  assert.ok(placard.material.emissiveIntensity >= 2.0, 'cargo placard glows from its own material');
});

test('CX-093 audit: Nocturne light-pool hook activates only for large canisters/cargo at priority 0', () => {
  const smallScrap = makeEntity({ radius: 2.2, data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal' } });
  const smallOre = makeEntity({ radius: 2.2, data: { kind: 'ore', commodityId: 'cmdty_ore_iron' } });
  const smallCharge = makeEntity({ radius: 2.2, data: { kind: 'power_charge', powerCharge: true } });
  const largeRepair = makeEntity({ radius: 5, mass: 12, data: { kind: 'repair_canister', repairCanister: true } });
  const largeCharge = makeEntity({ type: 'payload', radius: 3, mass: 20, data: { payloadType: 'charge_cell', chargeCell: { version: 1, charge: 50, collectAfter: 0 } } });
  const largeCargo = makeEntity({ type: 'payload', radius: 3.5, mass: 40, data: { kind: 'cargo' } });

  assert.equal(isLargeLightPoolPickup(smallScrap), false);
  assert.equal(resolveNocturneArchetype(smallScrap), null, 'small scrap takes 0 light-pool slots');
  assert.equal(resolveNocturneArchetype(smallOre), null, 'small ore takes 0 light-pool slots');
  assert.equal(resolveNocturneArchetype(smallCharge), null, 'small power charge takes 0 light-pool slots');

  assert.equal(resolveNocturneArchetype(largeRepair), 'pickup_repair');
  assert.equal(resolveNocturneArchetype(largeCharge), 'pickup_charge');
  assert.equal(resolveNocturneArchetype(largeCargo), 'pickup_cargo');

  for (const key of ['pickup_repair', 'pickup_charge', 'pickup_cargo']) {
    const layout = NOCTURNE_LAYOUTS[key];
    const profile = NOCTURNE_LIGHT_PROFILES[key];
    assert.ok(Array.isArray(layout) && layout.length === 1, `${key}: single pooled light`);
    assert.equal(profile.priority, 0, `${key}: lowest priority so stations/ships/weapons keep budget`);
    assert.ok(profile.range <= 60, `${key}: local short-range pool (${profile.range} WU)`);
  }
});

test('CX-093 audit: all 4 pickup kinds are warmed in combatSpawnableExemplarSpecs for 0 first-use compiles', () => {
  const specs = combatSpawnableExemplarSpecs('cx093-audit:');
  const kinds = new Set(specs.map((spec) => classifyPickupKind(spec)).filter(Boolean));
  for (const required of Object.values(PICKUP_KIND)) {
    assert.ok(kinds.has(required), `combatSpawnableExemplarSpecs must prewarm "${required}"`);
  }
  const chargePayload = makeEntity({
    type: 'payload', radius: 3, mass: 20,
    data: { kind: 'payload', payloadType: 'charge_cell', chargeCell: { version: 1, charge: 50, collectAfter: 0 } },
  });
  const repairPayload = makeEntity({
    type: 'payload', radius: 5, mass: 12,
    data: { kind: 'repair_canister', repairCanister: true },
  });
  assert.equal(packagedPropSpec(chargePayload), null,
    'power charge payloads keep their violet-core body and are never swapped to pod_cargo_container');
  assert.equal(packagedPropSpec(repairPayload), null,
    'repair canister payloads keep their green-white lit-band body');
});
