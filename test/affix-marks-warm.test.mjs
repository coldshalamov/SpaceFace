// Champion affix hardware stays in the warm family: every mark the dressing layer hangs on a
// hull stamped by the elites runtime (data.swarmAffix / data.swarmAffix2) glows amber, ember
// or crimson, so the one cool-coloured light on the field is still the player and friendlies.
//
// Proven through the live producer: a stamped elite entity driven through
// updateBossDressing — the same visit the renderer makes — then read back the emissive
// materials on the mark geometry that visit built.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createLawArenaDressing } from '../src/render/lawArenaDressing.js';
import { SWARM_AFFIXES } from '../src/data/swarmThreats.js';
import { HOSTILE_TRIM } from '../src/data/palettes.js';
import { WORKS_FURNACE_HEAT } from '../src/render/industrialMaterialFamilies.js';

const DT = 1 / 60;
const MARK_ROOT = 'sf-swarm-threat-affix';
const COOL_TIDE = 0x59d8e8;
const COOL_BROOD = 0x6cff9a;

function hullMesh() {
  const mesh = new THREE.Group();
  const hull = new THREE.Group();
  mesh.add(hull);
  mesh.userData.hull = hull;
  return mesh;
}

function eliteEntity(id, data = {}) {
  return {
    id, type: 'ship', alive: true, radius: 24,
    hull: 120, hullMax: 120, shield: 0, shieldMax: 0,
    maxSpeed: 40, combatSpeed: 40, thrust: 30,
    data: { runCohort: 'survival', boss: { kind: 'swarm', wave: 30 }, runRole: 'elite', runWave: 30, ...data },
  };
}

function markGroup(mesh, affixId) {
  const root = mesh.userData.hull.children.find((c) => c.name === MARK_ROOT) || null;
  return root ? root.children.find((c) => c.name === `${MARK_ROOT}-${affixId}`) || null : null;
}

function drive(dressing, entity, mesh, frames = 3) {
  for (let i = 0; i < frames; i++) dressing.updateBossDressing(entity, mesh, i * DT, DT, {});
}

// The mark's lit hardware: meshes whose material actually emits light (non-black emissive).
function litMeshes(mark) {
  const out = [];
  mark.traverse((n) => {
    if (n.isMesh && n.material?.emissive && n.material.emissive.getHex() !== 0) out.push(n);
  });
  return out;
}

function assertWarm(material, label) {
  const { r, g, b } = material.emissive;
  assert.ok(r > 2 * b, `${label}: emissive r=${r.toFixed(3)} must beat 2*b=${(2 * b).toFixed(3)} (warm family)`);
  assert.ok(r > b, `${label}: emissive must not lean cool`);
  const hex = material.emissive.getHex();
  assert.notEqual(hex, COOL_TIDE, `${label}: tide cyan is a cool hue — reserved for friends`);
  assert.notEqual(hex, COOL_BROOD, `${label}: brood green is a cool hue — reserved for friends`);
}

test('every stamped affix mark glows warm through the live dressing visit', () => {
  const dressing = createLawArenaDressing();
  for (const row of SWARM_AFFIXES) {
    const entity = eliteEntity(`warm-${row.id}`, { swarmAffix: row.id });
    const mesh = hullMesh();
    drive(dressing, entity, mesh);
    const mark = markGroup(mesh, row.id);
    assert.ok(mark, `${row.id}: stamped hull grows its mark`);
    const lit = litMeshes(mark);
    assert.ok(lit.length >= 1, `${row.id}: mark carries lit hardware`);
    const seen = new Set();
    for (const m of lit) {
      if (seen.has(m.material)) continue;
      seen.add(m.material);
      assertWarm(m.material, `${row.id}/${m.name}`);
    }
  }
});

test('the briefed hues land by affix: shielded amber, splitter ember, commander crimson', () => {
  const dressing = createLawArenaDressing();
  const cases = [
    ['shielded', HOSTILE_TRIM.medium],
    ['splitter', HOSTILE_TRIM.light],
    ['commander', HOSTILE_TRIM.heavy],
    ['cover', HOSTILE_TRIM.medium],
    ['diver', HOSTILE_TRIM.light],
    ['rider', HOSTILE_TRIM.medium],
  ];
  for (const [id, want] of cases) {
    const entity = eliteEntity(`hue-${id}`, { swarmAffix: id });
    const mesh = hullMesh();
    drive(dressing, entity, mesh);
    const lit = litMeshes(markGroup(mesh, id));
    assert.ok(lit.length >= 1, `${id}: mark carries lit hardware`);
    for (const m of lit) {
      assert.equal(m.material.emissive.getHex(), want,
        `${id}/${m.name}: glows ${want.toString(16)}`);
    }
  }
});

test('magnetic wears an amber claw with crimson tips', () => {
  const dressing = createLawArenaDressing();
  const entity = eliteEntity('hue-magnetic', { swarmAffix: 'magnetic' });
  const mesh = hullMesh();
  drive(dressing, entity, mesh);
  const mark = markGroup(mesh, 'magnetic');
  const arms = litMeshes(mark).filter((m) => m.name.endsWith('-arm'));
  const tips = litMeshes(mark).filter((m) => m.name.endsWith('-tip'));
  assert.ok(arms.length >= 1, 'the claw arms are lit');
  assert.ok(tips.length >= 1, 'the claw tips are lit');
  for (const m of arms) assert.equal(m.material.emissive.getHex(), HOSTILE_TRIM.medium, `${m.name}: amber claw`);
  for (const m of tips) assert.equal(m.material.emissive.getHex(), HOSTILE_TRIM.heavy, `${m.name}: crimson tip`);
});

test('volatile and hasted stay furnace ember, already warm', () => {
  const dressing = createLawArenaDressing();
  for (const id of ['volatile', 'hasted']) {
    const entity = eliteEntity(`hue-${id}`, { swarmAffix: id });
    const mesh = hullMesh();
    drive(dressing, entity, mesh);
    const lit = litMeshes(markGroup(mesh, id));
    assert.ok(lit.length >= 1, `${id}: mark carries lit hardware`);
    const seen = new Set();
    for (const m of lit) {
      if (seen.has(m.material)) continue;
      seen.add(m.material);
      assert.equal(m.material.emissive.getHex(), WORKS_FURNACE_HEAT.emberHex,
        `${id}/${m.name}: stays ember`);
      assertWarm(m.material, `${id}/${m.name}`);
    }
  }
});

test('a veteran champion double-stamp wears two warm marks', () => {
  const dressing = createLawArenaDressing();
  const entity = eliteEntity('warm-vet', { swarmAffix: 'commander', swarmAffix2: 'shielded' });
  const mesh = hullMesh();
  drive(dressing, entity, mesh);
  for (const id of ['commander', 'shielded']) {
    const mark = markGroup(mesh, id);
    assert.ok(mark, `${id} rides the veteran pair`);
    for (const m of litMeshes(mark)) assertWarm(m.material, `${id}/${m.name}`);
  }
});
