#!/usr/bin/env node
// Foundry static triangle budget (CX-001: the hall is 18 draws but half the frame's triangles).
//   node scripts/engine/triangle-budget.mjs [--root=release|dev] [--json] [--check=N]
// Headless: reads the set's own prop job table (foundryPropJobs), its real procedural geometries and
// instance counts (foundryProceduralMeshes) and the authored GLBs at the LOD each job mounts.
// Counts everything the set builds, every instance, no frustum culling: the number is "what is
// submitted if the whole hall is in range", comparable run to run. COLLISION_HULL is never drawn.
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOTS = { dev: 'assets/ships/parts/places/', release: 'assets/ships/release/parts/places/' };

/** GLB triangles by authored LOD tag (untagged primitives count at every level). */
export async function glbTrianglesByLod(path) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(path);
  const byLod = { lod0: 0, lod1: 0, lod2: 0 };
  let untagged = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const name = node.getName();
    if (!mesh || name === 'COLLISION_HULL') continue;
    const match = /LOD([012])[_-]/i.exec(name);
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const tris = Math.floor((idx ? idx.getCount() : prim.getAttribute('POSITION').getCount()) / 3);
      if (match) byLod[`lod${match[1]}`] += tris; else untagged += tris;
    }
  }
  for (const k of Object.keys(byLod)) byLod[k] += untagged;
  return byLod;
}

export async function measureFoundry({ root = 'release' } = {}) {
  const { foundryPropJobs, foundryProceduralMeshes } = await import('../../src/render/arenaSets/foundrySet.js');
  const cache = new Map();
  const props = [];
  for (const [file, placements, name, lod, instanced] of foundryPropJobs()) {
    if (!cache.has(file)) cache.set(file, await glbTrianglesByLod(resolve(ROOT, ROOTS[root], `${file}.glb`)));
    const table = cache.get(file);
    const trisEach = table[lod] || table.lod0;
    props.push({ name, file, lod, instanced: !!instanced, moving: name === 'Foundry cargo',
      placements: placements.length, trisEach, tris: trisEach * placements.length });
  }
  const procedural = foundryProceduralMeshes().map(row => ({ ...row, tris: row.trianglesEach * row.instances }));
  const propTotal = props.reduce((n, row) => n + row.tris, 0);
  const proceduralTotal = procedural.reduce((n, row) => n + row.tris, 0);
  return { root, props, procedural, propTotal, proceduralTotal, total: propTotal + proceduralTotal };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1];
  const r = await measureFoundry({ root: arg('root') || 'release' });
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 1));
  else {
    console.log(`Foundry static triangles (${r.root} assets)`);
    for (const p of r.props) console.log(`  ${p.name} [${p.file}@${p.lod}${p.moving ? ', moving' : ''}]: ${p.placements} x ${p.trisEach} = ${p.tris}`);
    for (const p of r.procedural) console.log(`  ${p.name}: ${p.instances} x ${p.trianglesEach} = ${p.tris}`);
    console.log(`  authored props ${r.propTotal}, code-built ${r.proceduralTotal}, TOTAL ${r.total}`);
  }
  const limit = Number(arg('check'));
  if (limit && r.total > limit) { console.error(`over budget: ${r.total} > ${limit}`); process.exit(1); }
}
