// PB-PIC-C — board row 137: SF-217 (a material hierarchy that preserves industrial
// function), pinned at the tabletop-policy seam with fixed fields —
// sim-side readability contracts, not screenshots.
//
//   SF-217 — already satisfied on master by src/render/industrialMaterialFamilies.js
//   (its own 26-test suite pins the response pass). The pins here are the packet's
//   hierarchy contract at the public API: load-bearing metal, working machinery,
//   fragile surfaces and energy elements resolve to distinct responses, the emission
//   lanes are allocated by state rather than permanent glow, and a re-application is
//   idempotent (no per-panel material proliferation).

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  INDUSTRIAL_MATERIAL_FAMILY_STAMP,
  MATERIAL_FAMILIES,
  applyIllustratedMaterialResponse,
} from '../src/render/industrialMaterialFamilies.js';

// ---------------------------------------------------------------------------
// SF-217 — the material hierarchy preserves industrial function
// ---------------------------------------------------------------------------

test('SF-217: load-bearing metal, machinery, fragile and energy surfaces read apart', () => {
  const loadBearing = MATERIAL_FAMILIES.bare_structure;
  const machinery = MATERIAL_FAMILIES.worn_tool_metal;
  const fragile = MATERIAL_FAMILIES.thermal_ceramic;
  const seal = MATERIAL_FAMILIES.matte_seal;
  const glass = MATERIAL_FAMILIES.controlled_glass;
  // Structural mass is never glossy; the controlled highlight lives on machined steel.
  assert.ok(machinery.env > loadBearing.env, 'machinery catches more light than plate');
  assert.ok(loadBearing.metalness >= machinery.metalness, 'both read as metal');
  // Fragile surfaces stay dry and distinct from each other.
  assert.ok(fragile.env < loadBearing.env, 'ceramic never picks up an environment sheen');
  assert.notEqual(seal.roughness, fragile.roughness, 'seals and ceramics are separate bands');
  assert.ok(glass.roughness >= 1, 'glass keeps its authored smoothness response');
});

test('SF-217: emission is state-allocated — attention levels, not permanent equal glow', () => {
  const drive = MATERIAL_FAMILIES.state_emission_drive;
  const trim = MATERIAL_FAMILIES.state_emission_trim;
  const warm = MATERIAL_FAMILIES.state_emission_warm;
  assert.ok(drive && trim && warm, 'the attention lanes exist');
  assert.ok(drive.emissiveIntensity > warm.emissiveIntensity
    && warm.emissiveIntensity > trim.emissiveIntensity,
    'the drive making force outranks a state surface outranks the always-on trim');
});

test('SF-217: the role response applies once over the authored baseline — never compounds', () => {
  const material = new THREE.MeshStandardMaterial({
    name: 'Material_Mechanical', roughness: 0.5, metalness: 0.5, envMapIntensity: 1,
  });
  assert.equal(applyIllustratedMaterialResponse(material, 'mechanical'), true);
  const once = { roughness: material.roughness, metalness: material.metalness, env: material.envMapIntensity };
  assert.equal(once.env, MATERIAL_FAMILIES.worn_tool_metal.env, 'machinery carries the controlled highlight');
  applyIllustratedMaterialResponse(material, 'mechanical');
  assert.equal(material.roughness, once.roughness, 'roughness recomputes from the stamped baseline');
  assert.equal(material.metalness, once.metalness, 'metalness recomputes from the stamped baseline');
  assert.equal(material.envMapIntensity, once.env, 'reflection recomputes from the stamped baseline');
});

test('SF-217: a batched shader-family panel still lands in its role family', () => {
  const batched = new THREE.MeshStandardMaterial({
    name: 'sfBatchedFamily_7', roughness: 0.5, metalness: 0.5, envMapIntensity: 1,
  });
  assert.equal(applyIllustratedMaterialResponse(batched, 'docking'), true);
  assert.equal(batched.envMapIntensity, MATERIAL_FAMILIES.bare_structure.env,
    'the rename to a batch key must not lose the structural family response');
  assert.equal(batched.userData[INDUSTRIAL_MATERIAL_FAMILY_STAMP], 'bare_structure');
});

