import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { createBus } from '../src/core/eventBus.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import {
  capitalBossReadouts, createCapitalBossOverlay, MAW_DEATH_SEAM_TICKS, MAW_SEAM_FIRE_TICKS,
} from '../src/presentation/capitalBossPresentation.js';

test('plate readouts reuse live cells and trim torn or absent plates', () => {
  const fight = createCapitalBossFight({
    encounterId: 'capital_boss_tollman', fightId: 'plate-pool', bossId: 2, targetId: 1,
  });
  fight.started = true;
  const boss = { id: 2, alive: true, hull: 100, hullMax: 100, radius: 20,
    pos: { x: 300, z: 0 }, rot: 0 };
  const state = { playerId: 1, entities: new Map([[2, boss]]),
    capitalBossEncounters: { fights: { 'plate-pool': fight } } };
  const pool = [];
  const readout = capitalBossReadouts(state, pool)[0];
  const plates = readout.plates;
  assert.ok(plates.length >= 2, 'the fixture exercises multiple live plate cells');
  const cells = plates.slice();
  const firstX = cells[0].x;
  boss.pos.x += 40;
  assert.strictEqual(capitalBossReadouts(state, pool)[0], readout);
  assert.strictEqual(readout.plates, plates);
  for (let i = 0; i < cells.length; i += 1) {
    assert.strictEqual(plates[i], cells[i], 'a moving plate reuses its existing cell');
  }
  assert.equal(plates[0].x, firstX + 40, 'reused cells still follow the boss');

  fight.plates[0].attached = false;
  capitalBossReadouts(state, pool);
  assert.equal(plates.length, cells.length - 1);
  assert.strictEqual(plates[0], cells[0], 'surviving plates reuse the compacted prefix');
  assert.equal(plates[0].id, fight.plates[1].id);
  fight.plates = null;
  capitalBossReadouts(state, pool);
  assert.equal(plates.length, 0, 'missing plate records cannot leave stale anchors');
});

test('a broken plate ledger shows no plate pips — a corrupted fight is not a stripped colossus; the bar is hull either way', () => {
  const spec = requireCapitalBossEncounter('capital_boss_tollman');
  const authored = spec.plates.map((p) => ({ id: p.id, attached: true, strainTicks: 0 }));
  const fight = createCapitalBossFight({
    encounterId: 'capital_boss_tollman', fightId: 'broken-ledger', bossId: 2, targetId: 1,
  });
  fight.started = true;
  const boss = { id: 2, alive: true, hull: 60, hullMax: 100, radius: 20,
    pos: { x: 300, z: 0 }, rot: 0 };
  const state = { playerId: 1, entities: new Map([[2, boss]]),
    capitalBossEncounters: { fights: { 'broken-ledger': fight } } };
  const readout = () => capitalBossReadouts(state, [])[0];

  // Whole ledger missing — the pre-fix mismatched-clone shape: plated spec, no record.
  fight.plates = null;
  let rd = readout();
  assert.equal(rd.pips, null, 'a missing ledger draws no pips');
  assert.equal(rd.winMeter, 'hull');
  assert.equal(rd.meterFraction, 0.6, 'the bar answers the hull the record still carries');

  // Present but empty — the same corruption shape.
  fight.plates = [];
  assert.equal(readout().pips, null, 'an empty ledger is not a stripped colossus');

  // Foreign ids — the array exists but tracks none of the authored plates.
  fight.plates = [{ id: 'plate_not_in_spec', attached: true, strainTicks: 0 }];
  assert.equal(readout().pips, null, 'a mismatched ledger never claims plates');

  // Partial coverage — one authored plate unrecorded, its state unknowable — draws none.
  fight.plates = [authored[0]];
  assert.equal(readout().pips, null, 'a partial ledger is still a broken ledger');

  // The genuine stripped colossus: every authored plate recorded, every one torn. The pips
  // read honestly torn, and the bar does not move: hull is still 60%.
  fight.plates = authored.map((rec) => ({ ...rec, attached: false }));
  rd = readout();
  assert.equal(rd.pips.length, authored.length);
  assert.ok(rd.pips.every((pip) => pip.attached === false), 'honest zero — the record proves the parts are off');
  assert.equal(rd.meterFraction, 0.6, 'tearing every plate never moves a hull boss bar');

  // And the healthy fight reads every pip lit.
  fight.plates = authored;
  rd = readout();
  assert.ok(rd.pips.every((pip) => pip.attached === true));
  assert.equal(rd.meterFraction, 0.6);
});

test('mouthAperture draws open caliper brackets, never a closed circle (no rings around things, owner 2026-11-23)', () => {
  const ops = [];
  const path = [];
  const ctx = {
    clearRect() {}, save() {}, restore() {},
    beginPath() { ops.push('begin'); },
    moveTo(x, y) { ops.push('move'); path.push([x, y]); },
    lineTo(x, y) { ops.push('line'); path.push([x, y]); },
    closePath() { ops.push('close'); },
    fill() { ops.push('fill'); },
    stroke() { ops.push('stroke'); },
    fillText() {},
  };
  const canvas = { width: 800, height: 600, getContext: () => ctx };
  const bus = { on: () => () => {} };
  const projection = { x: 0, y: 0 };
  let alongX = false;
  const overlay = createCapitalBossOverlay({
    canvas, bus, worldToScreen(point) {
      projection.x = 400 + 2 * (alongX ? point.z : point.x);
      projection.y = 300 + 2 * (alongX ? point.y : point.z);
      return projection;
    }, clockForFight: () => 0,
  });
  overlay.mouthAperture({ x: 10, z: 20, radius: 18 });
  overlay.draw();
  assert.equal(ops.includes('close'), false, 'no closed circle around Iron Maw mouth (no rings around things, owner 2026-11-23)');
  assert.equal(ops.includes('fill'), false, 'no filled disc around Iron Maw mouth');
  assert.ok(ops.includes('stroke') && ops.filter((o) => o === 'move').length >= 4, 'open twin jaw calipers + center crosshair ticks drawn');
  assert.deepEqual(path.slice(-4), [[415, 340], [425, 340], [420, 335], [420, 345]],
    'the center cross stays on the projected mouth when the projection result is reused');
  const xs = path.map(([x]) => x);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [384, 456], 'the calipers enclose the projected 36 px radius');
  alongX = true;
  for (const right of [undefined, [0, 0, -1], [0, 1, 0]]) {
    path.length = 0;
    overlay.draw(right);
    const edges = path.map(([x]) => x);
    assert.deepEqual([Math.min(...edges), Math.max(...edges)], [404, 476],
      'the mouth keeps its 36 px radius looking along X, including a rolled camera');
  }
  overlay.destroy();
});

test('the jaw calipers show time left without moving the aim point, including a live Dart and a stun', () => {
  const strokes = [];
  const ctx = {
    clearRect() {}, save() {}, restore() {}, beginPath() { this.path = []; },
    moveTo(x, y) { this.path.push([x, y]); }, lineTo(x, y) { this.path.push([x, y]); },
    stroke() { strokes.push({ lines: this.path, colour: this.strokeStyle }); },
  };
  const fight = { fightId: 'swarm:w5', clock: 900, recovery: { startedAt: 900, durationTicks: 300 } };
  const mouth = { fight, x: 80, z: 50, radius: 40, jawOpen: true };
  let clock = fight.clock;
  const overlay = createCapitalBossOverlay({
    canvas: { width: 800, height: 600, getContext: () => ctx }, bus: createBus(),
    worldToScreen: point => ({ x: point.x, y: point.z }), reducedMotion: true,
    clockForFight: id => { assert.equal(id, fight.fightId); return clock; },
  });
  overlay.mouthAperture(mouth);
  const draw = () => { strokes.length = 0; overlay.draw(); return strokes[1]; };
  const remaining = stroke => {
    const [[x1, y1], [x2, y2], [x3, y3], [x4, y4]] = stroke.lines;
    assert.deepEqual([x1, x2, x3, x4], [40, 40, 120, 120], 'the rails keep both physical edges');
    assert.deepEqual([y1, y2], [y3, y4]);
    return Math.round((y1 - y2) / (1.44 * mouth.radius) * 100);
  };
  try {
    assert.equal(remaining(draw()), 100);
    const frame = strokes[0];
    clock += 150;
    assert.equal(remaining(draw()), 50);
    assert.equal(remaining(draw()), 50, 'pause');
    assert.deepEqual(strokes[0], frame, 'same target through the whole bite');
    clock += 120;
    assert.equal(draw().colour, '#edba72');
    fight.recovery.durationTicks += 120;
    assert.equal(remaining(draw()), 36);
    assert.equal(draw().colour, '#9df1dd');
    mouth.jawOpen = false; mouth.stunnedOpen = true;
    fight.recovery = { startedAt: clock, durationTicks: 240, cancelled: true };
    fight.mawStunUntil = clock + 240;
    clock += 180;
    assert.equal(remaining(draw()), 25);
    mouth.stuckOpen = true;
    assert.equal(draw(), undefined, 'a permanently open mouth never counts down');
    assert.deepEqual(strokes[0], frame);
    overlay.mouthAperture(null);
    draw();
    assert.equal(strokes.length, 0, 'the close retires both target and timer');
  } finally { overlay.destroy(); }
});

test('Maw intake and death fire expire when the terminal fight clock stops', () => {
  let simulationTick = 1600;
  let clears = 0;
  const strokes = [];
  const lines = [], projection = {};
  const ctx = {
    clearRect() { clears++; }, save() {}, restore() {}, beginPath() {},
    moveTo(x, y) { this.start = [x, y]; },
    lineTo(x, y) { lines.push([this.lineWidth, this.start, [x, y]]); },
    stroke() { strokes.push(this.lineWidth); },
  };
  const bus = createBus();
  const overlay = createCapitalBossOverlay({
    canvas: { width: 800, height: 600, getContext: () => ctx }, bus,
    worldToScreen: point => Object.assign(projection, { x: point.x, y: point.z }),
    clockForFight: () => 800, simulationTick: () => simulationTick,
  });
  const pos = { x: 400, z: 300 };
  bus.emit('capitalBoss:mawDeath', { fightId: 'swarm:w3', pos });
  bus.emit('capitalBoss:mawSwallowed', { fightId: 'swarm:w3', pos, bossPos: { x: 330, z: 300 } });
  simulationTick = 1600 + MAW_SEAM_FIRE_TICKS - 1;
  overlay.draw();
  assert(strokes.includes(2.4) && strokes.includes(3.2));
  assert.deepEqual(lines.find(([width]) => width === 3.2), [3.2, [460, 300], [340, 300]]);
  assert.deepEqual(lines.find(([width]) => width === 3), [3, [390, 300], [270, 300]]);
  const rays = lines.filter(([width]) => width === 2.4);
  assert.equal(rays.length, 4);
  for (const [, , [x, y]] of rays) assert.ok(Math.abs(Math.hypot(x - pos.x, y - pos.z) - 26) < 1e-6,
    'the flare stays on the mouth when the mounted projector reuses its output');

  strokes.length = 0;
  simulationTick++;
  overlay.draw();
  assert(!strokes.includes(2.4), 'intake fire ends after 24 simulation ticks');
  assert(strokes.includes(3.2), 'the death seam remains through its longer lifetime');

  strokes.length = 0;
  simulationTick = 1600 + MAW_DEATH_SEAM_TICKS;
  assert.equal(overlay.hasActiveCues(), false);
  const beforeClear = clears;
  overlay.draw();
  overlay.draw();
  assert.deepEqual(strokes, []);
  assert.equal(clears, beforeClear + 1, 'the final clear returns the overlay to its idle state');
  overlay.destroy();
});
