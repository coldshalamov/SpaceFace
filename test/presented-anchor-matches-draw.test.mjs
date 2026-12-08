// Ring, rope end and HUD bracket anchors equal the drawn hull's matrix translation, every frame.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRenderTable, createRenderTableWriter, setActiveRenderTable } from '../src/core/renderTable.js';
import { beginFrameRecord, frameRecordOf } from '../src/render/presentedFrameRecord.js';
import { presentedAnchorXZ } from '../src/render/presentedAnchor.js';
import { presentedXZ } from '../src/render/frameView.js';

const DT = 1 / 60;
// A fast, curving flight: closed form so the "drawn" hull needs no reader.
const flight = (t) => ({ x: 900 * t + 40 * Math.sin(3 * t), z: 300 * t * t - 25 * Math.cos(2 * t) });

test('anchors sit on the drawn hull across a 60-frame flight', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  setActiveRenderTable(table);
  try {
    const writer = createRenderTableWriter(table);
    const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 }, rot: 0, occupantGeneration: 10, data: null };
    const state = { entities: new Map([[1, ship]]), tick: 0, simTime: 0, render: {} };
    const draw = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const out = { x: 0, z: 0, rot: 0 };
    const out2 = { x: 0, z: 0 };
    const out3 = { x: 0, z: 0 };
    // Linear pose between ticks is what the hull is drawn from; evaluate it analytically.
    let maxErr = 0;
    for (let tick = 1; tick <= 4; tick++) {
      const p = flight(tick * DT);
      ship.pos.x = p.x; ship.pos.z = p.z;
      writer.writeTick({ ...state, entities: new Map([[1, ship]]), tick, simTime: tick * DT }, tick, tick * DT, tick);
    }
    for (let frame = 0; frame < 60; frame++) {
      const renderT = (1 + frame / 60 * 2) * DT; // inside ticks 1..4
      const k = Math.min(3, Math.floor(renderT / DT) - 1) + 1;
      const t = Math.max(0, Math.min(1, (renderT - k * DT) / DT));
      const a = flight(k * DT); const b = flight((k + 1) * DT);
      draw.makeTranslation(a.x + (b.x - a.x) * t, 0, a.z + (b.z - a.z) * t);
      pos.setFromMatrixPosition(draw);
      beginFrameRecord(state, 1, { sequence: frame, presentedTimeS: renderT }, DT, DT);
      const rec = frameRecordOf(state);
      rec.presented(1, out);
      presentedAnchorXZ(ship, 1, out2, -1, state);
      presentedXZ(state, ship, out3);
      for (const o of [out, out2, out3]) {
        maxErr = Math.max(maxErr, Math.hypot(o.x - pos.x, o.z - pos.z));
      }
    }
    assert.ok(maxErr < 0.01, `anchor strayed ${maxErr} wu from the drawn hull`);
  } finally { setActiveRenderTable(null); }
});
