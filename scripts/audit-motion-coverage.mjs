#!/usr/bin/env node
// Structural check alongside judge-motion-banks.mjs. A smooth curve can
// drive an empty pivot. Read the release GLB hierarchy without its buffers,
// then run the actual flight hardware fitter on the empty pivots.
// node scripts/audit-motion-coverage.mjs [--json]
import { closeSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { Group } from 'three';
import { fitFlightHardware } from '../src/render/ships/flightHardware.js';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const { pilots } = json('assets/ships/render-packages/pilots.json');

function nodesIn(path) {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(20);
    if (readSync(fd, header) !== 20 || header.toString('ascii', 0, 4) !== 'glTF'
        || header.toString('ascii', 16) !== 'JSON') throw new Error(path);
    const chunk = Buffer.alloc(header.readUInt32LE(12));
    if (readSync(fd, chunk) !== chunk.length) throw new Error('Incomplete GLB ' + path);
    return JSON.parse(chunk.toString('utf8')).nodes;
  } finally {
    closeSync(fd);
  }
}

function inspect({ key, kind }) {
  const dir = 'assets/ships/release/render-packages/' + key;
  const link = json(dir + '/render-package.json').runtime.motionBank;
  if (!link) return { key, kind, linked: false };
  const bank = json(link.uri);
  const nodes = nodesIn(dir + '/render.glb');
  const carriesMesh = n => n.mesh != null || !!n.children?.some(i => carriesMesh(nodes[i]));
  const empty = [], fitted = [], missing = [];
  let pivots = 0;
  for (const binding of bank.bindings) {
    const matches = nodes.filter(n => n.name === binding.node);
    if (!matches.length) missing.push(binding.id);
    for (const node of matches) {
      pivots++;
      if (carriesMesh(node)) continue;
      empty.push(binding.id);
      if (node.children?.length || !['wasp', 'hornet'].includes(bank.rigId)) continue;
      const pivot = new Group();
      fitFlightHardware({ binding, nodes: [pivot] });
      if (pivot.children.some(m => m.geometry?.attributes.position?.count)) fitted.push(binding.id);
    }
  }
  return { key, kind, linked: true, rig: bank.rigId, pivots, empty, fitted, missing,
    hullOnly: bank.bindings.every(b => b.id === 'hull_core') };
}

const banks = readdirSync('assets/ships/motions').filter(name => name.endsWith('.motion.json'));
let clips = 0, loops = 0, singleBinding = 0;
for (const name of banks) {
  const bank = json('assets/ships/motions/' + name);
  clips += bank.clips.length;
  loops += bank.clips.filter(c => c.loop).length;
  if (bank.bindings.length === 1) singleBinding++;
}
const rows = pilots.map(inspect);
const linked = rows.filter(r => r.linked);
const ships = rows.filter(r => r.kind === 'ship');
const bare = linked.filter(r => r.pivots === r.empty.length);
const summary = {
  banks: banks.length, singleBinding, clips, loops,
  indexed: rows.length, linked: linked.length,
  shipPackages: ships.length, shipsWithoutBank: ships.filter(r => !r.linked).length,
  hullOnly: ships.filter(r => r.hullOnly).length,
  pivots: linked.reduce((sum, r) => sum + r.pivots, 0),
  emptyPivots: linked.reduce((sum, r) => sum + r.empty.length, 0),
  noMeshOnAnyPivot: bare.length,
  fittedByFlightTrim: bare.filter(r => r.fitted.length).length,
  stillBare: bare.filter(r => !r.fitted.length).map(r => r.key),
};
console.log(JSON.stringify(process.argv.includes('--json') ? { summary, rows } : summary, null, 2));
