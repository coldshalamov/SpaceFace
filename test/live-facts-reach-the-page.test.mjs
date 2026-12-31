// The simulation changes a body after it is born; the page has its own copy of that body and draws, sounds and writes
// from the copy. These tests change the simulation's body only, carry it over the real way, and ask the page's own code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDryFireReadiness } from '../src/audio/bedMixPolicy.js';
import { collectBombBlinkTargets } from '../src/audio/bombAudio.js';
import { maxPlayerWeaponHeatRatio } from '../src/audio/combatJuiceCues.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter, RENDER_ROW_STRIDE } from '../src/core/renderTable.js';
import { livingHullWithKill, livingHullWithScar } from '../src/core/livingHull.js';
import { armedOrdnanceCounts } from '../src/data/impulseChargeReadModel.js';
import { resolveHullDustWakePlan } from '../src/render/hullDustWake.js';
import { createLivingHullPresentation } from '../src/render/livingHullPresentation.js';
import { createOrdnanceMotionTracker } from '../src/render/ordnanceMotionPresentation.js';
import { computeStationDockLampFlash } from '../src/render/shipEffectPools.js';
import { collectEntityVitals, createRenderVitalEvents } from '../src/runtime/entityVitals.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import {
  applyEntityVitals, applyRenderTableRow, applySpawnInfos, createReadModel,
} from '../src/sim/runtime/simFacade.js';
import { gunRangeWu, gunRecoveryFraction } from '../src/ui/fightGlass.js';
import { resolveOrbitAssistRing } from '../src/ui/line/model.js';
import { readRailModel } from '../src/ui/powerRail.js';
import { playerArmorMismatchFor } from '../src/ui/targetCondition.js';
import { passengerLinerLastLegLine, richSeamTargetReadout, wingLineFor } from '../src/ui/targetPanel.js';
import { isMineLayerHaloEntity } from '../src/ui/threatHalo.js';

const PLAYER = 1;

/** One body in the simulation and its copy on the page, over the render table (the game) or the plain reply (tools). */
function world(path, ...bodies) {
  const all = bodies.map((body, i) => ({
    id: i + 1, occupantGeneration: i + 3, alive: true, team: 0, radius: 2, mass: 2, rot: 0, hull: 10, hullMax: 10,
    pos: { x: i * 10, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, flags: {}, ttl: Infinity, ...body,
  }));
  const state = { simTime: 100, tick: 6000, playerId: PLAYER, entities: new Map(all.map(e => [e.id, e])), entityList: all };
  const table = createRenderVitalEvents(), shadow = new Map(), model = createReadModel();
  const memory = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(memory, { vitals: table }), reader = createRenderTableReader(memory);
  applySpawnInfos(model, all.map(e => entityInfoBlock(state, e.id, { tableVitals: table })));
  const page = { playerId: PLAYER, simTime: 100, entities: model.entities, entityList: [...model.entities.values()] };
  if (path === 'plain') collectEntityVitals(state, shadow);
  let sent = 0;
  const w = { sim: all, state, page, on: id => model.entities.get(id), sent: () => sent,
    /** The page is sent the body's birth again, as after a rebuild. */
    again(id) { applySpawnInfos(model, [entityInfoBlock(state, id, { tableVitals: table })]); return w; },
    /** Let time pass; `each` is the simulation's turn. */
    fly(seconds = 1 / 60, each = null) {
      for (let i = 0; i < Math.round(seconds * 60); i += 1) {
        state.simTime = page.simTime = Math.round((state.simTime + 1 / 60) * 1e6) / 1e6;
        state.tick += 1;
        each?.(state.simTime);
        let out;
        if (path === 'table') {
          writer.writeTick(state, state.tick, state.simTime, Date.now());
          const { rows, rowCount } = reader.latest().slot;
          for (let r = 0; r < rowCount; r += 1) {
            const row = model.entities.get(rows[r * RENDER_ROW_STRIDE]);
            if (row) applyRenderTableRow(row, rows, r * RENDER_ROW_STRIDE);
          }
          out = table.drain(state);
        } else out = collectEntityVitals(state, shadow);
        sent += out.length;
        applyEntityVitals(model, structuredClone(out));
      }
      return w;
    } };
  return w;
}

const pilot = (data = {}, more = {}) => ({ type: 'ship', isPlayer: true, cap: 50, capMax: 50, data, ...more });

test('a bomb, a mine and a pod with no end to their life are drawn at full size', () => {
  for (const type of ['bomb', 'mine', 'charge', 'payload', 'beacon']) {
    const w = world('table', pilot(), { type, data: {} }).fly(0.2);
    assert.equal(w.on(2).ttl, Infinity, type);
    const mesh = { scale: { x: 1, y: 1, z: 1 }, rotation: { x: 0, y: 0, z: 0 }, userData: {} };
    const tracker = createOrdnanceMotionTracker();
    for (let i = 0; i < 5; i += 1) tracker.updateOrdnanceMotion(w.on(2), mesh, w.page.simTime + i / 60, 1 / 60, w.on(1));
    assert.ok(mesh.scale.x > 0.9, `${type}: drawn at ${mesh.scale.x.toFixed(2)} of its size`);
  }
  const w = world('table', pilot(), { type: 'pickup', ttl: 9, data: {} }).fly();
  w.sim[1].ttl = 4;
  assert.equal(w.fly().on(2).ttl, 4, 'a life that does end still counts down');
});

for (const path of ['table', 'plain']) {
  test(`${path}: a bomb warns, beeps faster and goes off on the page`, () => {
    const w = world(path, pilot(), { type: 'bomb', data: { ownerId: PLAYER, phase: 'drift', armed: false, armedAt: 100.5, detonateAt: 103 } });
    const bomb = w.sim[1].data;
    w.fly(0.6);
    bomb.armed = true;
    w.fly();
    assert.equal(w.on(2).data.armed, true);
    assert.equal(armedOrdnanceCounts(w.page, w.page.simTime).bombs, 1);
    Object.assign(bomb, { phase: 'warning', warningAt: w.state.simTime, resolveAt: w.state.simTime + 0.8 });
    w.fly();
    const [beep] = collectBombBlinkTargets(w.page);
    assert.ok(beep && Math.abs(beep.windowS - 0.8) < 1e-6 && beep.remainingS < 0.8, 'the beeps run to the blast');
    assert.equal(armedOrdnanceCounts(w.page, w.page.simTime).bombs, 0);
    bomb.phase = 'field';
    bomb.fieldStartedAt = w.state.simTime;
    w.fly();
    assert.equal(w.on(2).data.phase, 'field');
    assert.equal(collectBombBlinkTargets(w.page).length, 0);
    assert.ok(w.sent() <= 3, `three changes, three messages (${w.sent()})`);
  });

  test(`${path}: a thrown charge sticks, arms and lights Detonate; the Bomb slot shows its wait`, () => {
    const w = world(path, pilot({ impulseCharges: { throwCdT: 0 } }), { type: 'charge', data: { ownerId: PLAYER, armed: false, hostId: null } });
    w.sim[0].data.impulseCharges.throwCdT = 1.2;
    w.fly(0.3, () => { w.sim[0].data.impulseCharges.throwCdT -= 1 / 60; });
    assert.ok(Math.abs(w.on(1).data.impulseCharges.throwCdT - 0.9) < 0.11);
    assert.ok(w.sent() <= 4, `ten a second at most (${w.sent()} in 0.3 s)`);
    Object.assign(w.sim[1].data, { armed: true, hostId: 7, localOffset: { x: 1, z: 2 }, localRot: 0.5 });
    w.fly();
    assert.deepEqual(w.on(2).data.localOffset, { x: 1, z: 2 });
    assert.equal(w.on(2).data.hostId, 7);
    assert.equal(armedOrdnanceCounts(w.page, w.page.simTime).charges, 1);
    assert.equal(readRailModel(w.page, w.page.simTime)[4].detonate, true);
    w.sim[0].data.impulseCharges.throwCdT = 0;
    assert.equal(w.fly().on(1).data.impulseCharges.throwCdT, 0, 'the end of a gauge is not held back');
  });

  test(`${path}: a ship that turns on the player is seen to, and stops being so`, () => {
    const w = world(path, pilot(), { type: 'ship', data: { ai: { fsm: 'patrol' }, combat: { targetId: null, lockTarget: null } } });
    const { combat, ai } = w.sim[1].data;
    combat.targetId = PLAYER;
    ai.huntPlayer = true;
    w.fly();
    assert.equal(w.on(2).data.combat.targetId, PLAYER);
    assert.equal(w.on(2).data.ai.huntPlayer, true);
    assert.equal(w.on(2).data.ai.fsm, 'patrol', 'the rest of the pilot is left alone');
    combat.targetId = null;
    delete ai.huntPlayer;
    w.fly();
    assert.equal(w.on(2).data.combat.targetId ?? null, null);
    assert.equal('huntPlayer' in w.on(2).data.ai, false);
  });

  test(`${path}: an enemy given its way of fighting after it appeared is named for it`, () => {
    const w = world(path, pilot(), { type: 'ship', data: { ai: { fsm: 'patrol' } } }).fly();
    assert.equal(isMineLayerHaloEntity(w.on(2)), false);
    Object.assign(w.sim[1].data.ai, { combatDoctrineId: 'mine_layer_wake', squadId: 'wasp-pack', archetype: 'hunter' });
    w.fly();
    assert.equal(isMineLayerHaloEntity(w.on(2)), true, 'the arrow at the edge says it lays mines');
    assert.equal(wingLineFor(w.on(2), PLAYER), wingLineFor(w.sim[1], PLAYER));
    assert.ok(wingLineFor(w.on(2), PLAYER));
    assert.equal(w.on(2).data.ai.archetype, 'hunter');
    assert.equal(w.sent(), 1);
  });

  test(`${path}: the marks of a fight stay on the player's hull`, () => {
    const w = world(path, pilot({ livingHull: null })).fly();
    const marks = body => {
      const hull = createLivingHullPresentation();
      hull.sync(body.data.livingHull, w.page.simTime, body);
      const counts = [];
      hull.root.traverse(node => { if (node.isInstancedMesh) counts.push(node.count); });
      hull.dispose();
      return counts;
    };
    const clean = marks(w.on(1));
    const scar = { id: 'slam:1:bow', cause: 'slam', surface: 'debris', band: 'heavy', facing: 0, atT: 100 };
    w.sim[0].data.livingHull = livingHullWithScar(livingHullWithKill(null, 100), scar, 100);
    w.fly();
    assert.notDeepEqual(marks(w.on(1)), clean, 'a kill and a slam are painted on');
    assert.deepEqual(marks(w.on(1)), marks(w.sim[0]));
    const after = w.sent();
    assert.equal(w.fly(1).sent(), after, 'a hull at rest costs nothing');
  });

  test(`${path}: the player's missile lock closes on the page`, () => {
    const w = world(path, pilot({ combat: { lockProgress: 0, lockTarget: null }, weapons: [{ defId: 'wpn_missile_rack_m', tracking: 'homing' }] }),
      { type: 'ship', data: {} });
    const { combat } = w.sim[0].data;
    combat.lockTarget = 2;
    w.fly(0.5, () => { combat.lockProgress = Math.min(1, combat.lockProgress + 1 / 40); });
    const half = w.on(1).data.combat.lockProgress;
    assert.ok(half > 0.6 && half < 0.76, `${half}`);
    assert.equal(resolveDryFireReadiness(w.on(1), w.page).needsLock, true);
    w.fly(0.3, () => { combat.lockProgress = Math.min(1, combat.lockProgress + 1 / 40); });
    assert.equal(w.on(1).data.combat.lockProgress, 1);
    assert.equal(resolveDryFireReadiness(w.on(1), w.page).clack, false);
    assert.ok(w.sent() <= 9, `${w.sent()}`);
  });

  test(`${path}: a slow gun shows its pause, a hot one is heard, and neither costs a message a step`, () => {
    const gun = { defId: 'wpn_concussion_cannon_s', heatMax: 100, _cooldown: 0, _heat: 0 };
    const quick = { defId: 'wpn_pulse_laser_s', _shotInterval: 0.12, _cooldown: 0 };
    const w = world(path, pilot({ weapons: [gun] })).fly();
    const before = w.sent();
    Object.assign(gun, { _cooldown: 0.8, _shotInterval: 0.8, _heat: 92 });
    w.fly(0.4, () => { gun._cooldown = Math.max(0, gun._cooldown - 1 / 60); });
    const done = gunRecoveryFraction(w.on(1), w.page.simTime);
    assert.ok(Math.abs(done - 0.5) < 0.05, `half way (${done})`);
    assert.equal(maxPlayerWeaponHeatRatio(w.page), 0.9);
    assert.equal(resolveDryFireReadiness(w.on(1), w.page).reason, 'cycling');
    w.fly(1, () => { gun._cooldown = Math.max(0, gun._cooldown - 1 / 60); });
    assert.equal(gunRecoveryFraction(w.on(1), w.page.simTime), null);
    assert.equal(resolveDryFireReadiness(w.on(1), w.page).clack, false);
    assert.ok(w.sent() - before <= 2, `one shot, ${w.sent() - before} messages`);
    gun._lockUntil = w.state.simTime + 2;
    assert.equal(resolveDryFireReadiness(w.fly().on(1), w.page).reason, 'blocked');

    const rapid = world(path, pilot({ weapons: [quick] })).fly();
    const start = rapid.sent();
    rapid.fly(2, () => { quick._cooldown = quick._cooldown > 0 ? quick._cooldown - 1 / 60 : 0.12; });
    assert.equal(rapid.sent(), start, 'a rapid gun sends nothing');
  });

  test(`${path}: dust streams past a fast hull, and armour is on the target's card`, () => {
    const w = world(path, pilot({ weapons: [{ defId: 'wpn_pulse_laser_s' }] }, { maxSpeed: 120, vel: { x: 110, y: 0, z: 0 } }),
      { type: 'ship', mass: 90, maxSpeed: 80, armorHp: 300, armorMax: 300, data: {} }).fly();
    const ship = w.on(1);
    assert.ok(resolveHullDustWakePlan({ velX: ship.vel.x, velZ: ship.vel.z, maxSpeed: ship.maxSpeed,
      palette: { dust: 0x887766 }, simTime: w.page.simTime }), 'a wake');
    assert.equal(w.on(2).armorMax, 300);
    assert.equal(playerArmorMismatchFor(w.page, w.on(2)), true, 'light guns on thick armour: switch gun');
    w.sim[1].armorHp = 0;
    assert.equal(playerArmorMismatchFor(w.page, w.fly().on(2)), false);
  });

  test(`${path}: a swing shows the orbit it holds, and a dropped disguise its true colours`, () => {
    const w = world(path, pilot(), { type: 'asteroid', pos: { x: 30, y: 0, z: 40 }, data: {} }, { type: 'ship', factionId: 'faction_free', data: { trafficRole: 'hauler' } });
    w.page.player = { tether: { targetId: 2 } };
    assert.equal(resolveOrbitAssistRing(w.page, w.fly().on(1)), null);
    const before = w.sent();
    w.fly(1, () => { w.sim[0]._flightFrame = { orbitAssist: { active: true, direction: 1, radius: 50 + w.state.simTime % 1, reason: 'engaged' } }; });
    const ring = resolveOrbitAssistRing(w.page, w.on(1));
    assert.ok(Math.abs(ring.radius - 50) < 1e-6 && ring.direction === 1);
    assert.equal(w.sent() - before, 1, 'one message for the whole swing');
    w.sim[0]._flightFrame = { orbitAssist: { active: false } };
    w.sim[2].factionId = 'faction_reach';
    w.sim[2].data.trafficRole = 'pirate';
    assert.equal(resolveOrbitAssistRing(w.page, w.fly().on(1)), null);
    assert.deepEqual([w.on(3).factionId, w.on(3).data.trafficRole], ['faction_reach', 'pirate']);
  });

  test(`${path}: a refit that changes no picture still reaches the page's numbers`, () => {
    const data = { derived: { cargoCap: 20 }, fittings: ['a'], weapons: [{ defId: 'wpn_concussion_cannon_s', range: 300, _cooldown: 0 }] };
    const w = world(path, pilot(data)).fly(0.5);
    const quiet = w.sent();
    w.fly(0.5);
    assert.equal(w.sent(), quiet);
    data.derived = { cargoCap: 50, hullBurstKind: 'ram' };
    data.weapons = [{ defId: 'wpn_concussion_cannon_s', range: 450, _cooldown: 0.7, _shotInterval: 0.8 }];
    w.fly();
    assert.deepEqual(w.on(1).data.derived, data.derived);
    assert.equal(gunRangeWu(w.on(1)), 450);
    assert.ok(gunRecoveryFraction(w.on(1), w.page.simTime) > 0, 'and the new gun carries its pause');
  });

  test(`${path}: the target panel reads the load a hauler took on and the leg a liner finished`, () => {
    const hauler = { cargoManifest: null }, liner = { itinerary: { kind: 'passenger_liner_service', legSeq: 1, phase: 'depart' } };
    const w = world(path, pilot(), { type: 'ship', data: hauler }, { type: 'ship', data: liner }).fly(0.5);
    assert.equal(richSeamTargetReadout(w.on(2), w.page), null);
    hauler.cargoManifest = { totalQty: 6, lines: [{ commodityId: 'cmdty_ore_iron', qty: 6 }], lotSource: { richOpportunityId: 'rich:1' } };
    liner.itinerary = { ...liner.itinerary, legSeq: 2, lastOutcome: { outcome: 'arrived', stationId: 'station_helios' } };
    w.fly(0.2);
    assert.match(richSeamTargetReadout(w.on(2), w.page).text, /^RICH ORE · .*×6$/);
    assert.match(passengerLinerLastLegLine(w.on(3)), /^last leg: arrived/);
    hauler.cargoManifest = null;
    w.fly(0.2);
    assert.equal(richSeamTargetReadout(w.on(2), w.page), null, 'and an emptied hold is empty on the page');
  });

  test(`${path}: a berth's lamps flash for a scene, and go out`, () => {
    const w = world(path, pilot(), { type: 'station', data: { name: 'BERTH' } });
    const { data } = w.sim[1];
    Object.assign(data, { dockLampsFlashing: true, dockLampFlashUntil: w.state.simTime + 0.45 });
    let lit = 0;
    for (let i = 0; i < 60; i += 1) {
      w.fly();
      if (w.state.simTime > data.dockLampFlashUntil) data.dockLampsFlashing = false;
      lit += computeStationDockLampFlash(w.on(2), w.page.simTime) > 1 ? 1 / 60 : 0;
    }
    assert.ok(lit > 0.2 && lit < 0.4, `${lit}`);
    assert.ok(w.sent() <= 2);
  });

  test(`${path}: what is inside an object arrives whole, and only when it changes`, () => {
    const pool = { steel: 4, copper: 1 };
    const w = world(path, pilot(), { type: 'wreck', data: { salvagePool: pool, manifest: null } }).fly(0.5);
    const quiet = w.sent();
    w.fly(2);
    assert.equal(w.sent(), quiet, 'nothing changed, nothing sent');
    pool.steel = 2;
    delete pool.copper;
    w.sim[1].data.scanRevealed = { cargo: ['ore'] };
    w.fly(0.2);
    assert.deepEqual(w.on(2).data.salvagePool, { steel: 2 });
    assert.deepEqual(w.on(2).data.scanRevealed, { cargo: ['ore'] });
    w.sim[1].data.scanRevealed.cargo.push('ice');
    assert.deepEqual(w.fly(0.2).on(2).data.scanRevealed.cargo, ['ore', 'ice']);
    delete w.sim[1].data.scanRevealed;
    assert.equal('scanRevealed' in w.fly(0.2).on(2).data, false, 'a field taken away is gone on the page');
    const moving = w.sent();
    w.fly(1, () => { pool.steel += 0.01; });
    assert.ok(w.sent() - moving <= 11, `an object that never rests: ${w.sent() - moving} in a second`);
  });
}

test('a body sent again in the middle of a pause is not left with a stopped gun clock', () => {
  const gun = { defId: 'wpn_concussion_cannon_s', _cooldown: 0.6, _shotInterval: 0.8 };
  const down = () => { gun._cooldown = Math.max(0, gun._cooldown - 1 / 60); };
  const w = world('table', pilot({ weapons: [gun] })).fly(0.1, down).again(1);
  assert.equal(resolveDryFireReadiness(w.on(1), w.page).reason, 'cycling');
  assert.equal(resolveDryFireReadiness(w.fly(1, down).on(1), w.page).clack, false);
});
