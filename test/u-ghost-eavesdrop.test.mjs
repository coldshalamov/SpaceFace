import test from 'node:test';
import assert from 'node:assert/strict';

// fh2-u-ghost-eavesdrop: run cold beside a pack to overhear its destination order, then spend
// the cold state on one spoofed order that reroutes the pack into a chosen hazard. Every test
// drives the real producers: the cloak system engages from the real toggle action, band radio
// overhears on its own scan, the pack's awareness comes from the real senses machine, and the
// spoof arrives on the same bus events the radio tuner emits.

import { cloak, isPlayerColdDark, coldBesideEntities } from '../src/systems/cloak.js';
import {
  bandRadio, normalizeBandRadioState, GHOST_DWELL_S, GHOST_ARRIVE_WU,
} from '../src/systems/bandRadio.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { terrainCrumpleDamage } from '../src/combat/impulseKernel.js';
import {
  evaluateAdventureSense, adventureSenseFor, adventureSenseSteeringOverride,
  spoofedOrderFor, resetAdventureSenses, SENSE_STATE, SUSPICIOUS_ALERT_S,
} from '../src/ai/adventureSenses.js';
import { shapeAdventureSenseManeuverRequest } from '../src/systems/tacticalAI.js';
import { rockStreamFrontRow } from '../src/data/environmentalMachinery.js';

function makeBus() {
  const handlers = new Map();
  const log = [];
  return {
    log,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name)?.delete(fn);
    },
    emit(name, payload) {
      log.push([name, payload]);
      for (const fn of [...(handlers.get(name) || [])]) fn(payload);
    },
  };
}

function packShip(id, x, z) {
  return {
    id, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    data: {
      ai: {
        wingId: 'wing_ghost_1', archetype: 'pirate', perceptionRange: 900,
      },
    },
  };
}

function fixture() {
  const bus = makeBus();
  const voiceLog = [];
  const state = {
    simTime: 0, tick: 0, mode: 'flight', playerId: 1,
    entities: new Map(), entityList: [],
    player: {
      credits: 0, tether: null, targetId: null,
      ownedShips: [{ fittings: ['mod_cloak_mk1'] }], activeShipIndex: 0,
    },
    input: { actions: {}, moveX: 0, moveZ: 0, turnIntent: 0 },
    massline2: {},
    world: {
      currentSectorId: 'sector_vesta_forge',
      activeSector: {
        pois: [
          { poiId: 'station_forge', name: 'Vesta Forge', pos: { x: 2600, z: 400 } },
          { poiId: 'crusher_deck', name: 'Forge Crusher Deck', pos: { x: -900, z: -700 } },
        ],
      },
      sectors: {},
    },
    ui: {}, meta: { seed: 7 },
    // The live session installs the production features profile; the global default is the
    // frozen legacy profile where the cloak (and this whole verb) reads off.
    runtime: { features: { massline2: { enabled: true, cloak: true } } },
  };
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, hull: 100, hullMax: 100, pos: { x: 1000, z: 0 },
  };
  const members = [packShip(11, 1500, 0), packShip(12, 1600, 60), packShip(13, 1550, -60)];
  const solo = {
    id: 14, type: 'ship', alive: true, team: 1, hull: 100, hullMax: 100,
    pos: { x: 1520, z: 20 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { ai: { archetype: 'pirate' } },
  };
  for (const e of [player, ...members, solo]) {
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  cloak.init({ state, bus });
  bandRadio.init({
    state, bus,
    helpers: { voice: { say: (p) => { voiceLog.push(p); return true; } } },
  });
  resetAdventureSenses(state);
  // Engage through the real toggle action the input layer sets.
  state.input.actions.cloakToggle = true;
  cloak.update(1 / 60, state);
  state.input.actions.cloakToggle = false;
  return { state, bus, voiceLog, player, members, solo };
}

function tickBand(state, t) {
  state.simTime = t;
  state.tick = Math.round(t * 60);
  bandRadio.update(0.25, state);
}

function overhearFixture() {
  const fx = fixture();
  assert.equal(isPlayerColdDark(fx.state), true, 'cloak engaged dark and coasting');
  assert.equal(coldBesideEntities(fx.state).length, 4, 'whole pack plus the solo hull beside her');
  tickBand(fx.state, 0);
  tickBand(fx.state, GHOST_DWELL_S - 0.5);
  assert.equal(stateGhost(fx.state).overheard.wing_ghost_1, undefined, 'no overhear before the dwell');
  tickBand(fx.state, GHOST_DWELL_S);
  return fx;
}

function stateGhost(state) { return state.bandRadio.ghost; }

test('cold and close beside a pack overhears its real destination order; noisy and inside-the-ring do not', () => {
  const fx = overhearFixture();
  const row = stateGhost(fx.state).overheard.wing_ghost_1;
  assert.ok(row, 'pack order overheard after the cold dwell');
  // CX-fh2-u-ghost-eavesdrop-F: no travel goal exists for this unaware pack, so the overheard
  // line honestly says it is holding position — at the pack's real centroid, near Vesta Forge.
  assert.equal(row.holding, true, 'a post-holding pack overhears as holding, not heading somewhere invented');
  assert.equal(row.x, 1550, 'the destination is the pack centroid itself');
  assert.equal(row.z, 0);
  assert.equal(row.label, 'Vesta Forge');
  assert.deepEqual([...row.memberIds].sort((a, b) => a - b), [11, 12, 13], 'the wing, not the solo hull');
  const heard = fx.bus.log.find(([n]) => n === 'band:ghostOverheard');
  assert.ok(heard && heard[1].packId === 'wing_ghost_1' && heard[1].holding === true, 'overheard receipt on the bus');
  const toast = fx.bus.log.find(([n, p]) => n === 'toast' && /Overheard pack order: holding position near Vesta Forge/.test(p.text || ''));
  assert.ok(toast, 'the player is told in plain words');
  const status = [...fx.bus.log].reverse().find(([n]) => n === 'band:status');
  assert.ok(status && status[1].ghostMarks.some((m) => m.packId === 'wing_ghost_1' && !m.spoofed && m.holding
    && m.destX === 1550 && m.memberIds.length === 3),
    'destination rides band:status as a chart mark with its pack');
  assert.ok(fx.voiceLog.some((v) => /holding position near Vesta Forge/.test(v.text)), 'band voice carries the order');
  // Overhearing never starts combat: no sense record, no engagement, no shots.
  assert.equal(adventureSenseFor(fx.state, fx.members[0]), null, 'the pack never sensed her');
  assert.ok(!fx.bus.log.some(([n]) => n === 'combat:fire'), 'no combat from listening');

  // Noisy: decloaked player beside the same pack hears nothing.
  const loud = fixture();
  loud.state.input.actions.cloakToggle = true;
  cloak.update(1 / 60, loud.state);
  loud.state.input.actions.cloakToggle = false;
  assert.equal(isPlayerColdDark(loud.state), false, 'decloaked');
  tickBand(loud.state, 0);
  tickBand(loud.state, GHOST_DWELL_S + 1);
  assert.equal(stateGhost(loud.state).overheard.wing_ghost_1, undefined, 'no overhear while loud');

  // Inside the detection ring: close enough that her cloak hides nothing.
  const close = fixture();
  close.player.pos.x = 1350; // 150-250 from the pack, inside the 320 ring
  assert.equal(coldBesideEntities(close.state).length, 0, 'hidden from nobody inside the ring');
  tickBand(close.state, 0);
  tickBand(close.state, GHOST_DWELL_S + 1);
  assert.equal(stateGhost(close.state).overheard.wing_ghost_1, undefined, 'no overhear from inside the ring');

  // CX-fh2-u-ghost-eavesdrop-F: a pack with a REAL steering goal overhears as that goal. The
  // lead hull is driven through the live senses machine onto RETURNING (its post at its spawn
  // pos, wounded and lost past the leash) — the destination is the post the senses-resolved
  // steering override returns, never a hand-set field.
  const ret = fixture();
  const lead = ret.members[0];
  evaluateAdventureSense(ret.state, lead, ret.player, { nowS: 0 });
  assert.equal(adventureSenseFor(ret.state, lead).postX, 1500, 'the post is recorded from live spawn');
  for (const m of ret.members) { m.pos.x -= 2100; }
  lead.hull = 40;
  ret.player.pos.x = 8000; ret.player.pos.z = 8000;
  evaluateAdventureSense(ret.state, lead, ret.player, { nowS: 0, recentlyDamaged: true });
  const returning = evaluateAdventureSense(ret.state, lead, ret.player, { nowS: 9 });
  assert.equal(returning.state, SENSE_STATE.RETURNING, 'the lead is under a return-to-post order');
  ret.player.pos.x = -200; ret.player.pos.z = 0;
  assert.equal(isPlayerColdDark(ret.state), true, 'still cold dark beside the moved pack');
  tickBand(ret.state, 0);
  tickBand(ret.state, GHOST_DWELL_S);
  const retRow = stateGhost(ret.state).overheard.wing_ghost_1;
  assert.ok(retRow, 'returning pack overheard');
  assert.equal(retRow.holding, false);
  assert.equal(retRow.goalKind, 'returning');
  assert.equal(retRow.x, 1500, 'the overheard destination is the senses-resolved post');
  assert.equal(retRow.z, 0);
  assert.ok(ret.voiceLog.some((v) => /heading for Vesta Forge/.test(v.text)), 'voice carries the real destination');
});

test('one spoof spends the cold state and reroutes the pack to the chosen hazard through senses steering', () => {
  const fx = overhearFixture();
  const front = rockStreamFrontRow();
  // Cycle the tuner target twice: nearest hazard first (rock stream), then the crusher deck.
  fx.bus.emit('band:ghostSpoofSelect', { source: 'radio-tuner' });
  assert.equal(stateGhost(fx.state).targets.wing_ghost_1, `hazard:${front.id}`, 'first target is the nearest hazard');
  fx.bus.emit('band:ghostSpoofSelect', { source: 'radio-tuner' });
  assert.equal(stateGhost(fx.state).targets.wing_ghost_1, 'hazard:poi:crusher_deck', 'second cycle aims at the crusher');

  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const spoofed = stateGhost(fx.state).spoofed.wing_ghost_1;
  assert.ok(spoofed, 'spoofed order filed');
  assert.equal(spoofed.x, -900);
  assert.equal(spoofed.z, -700);
  assert.equal(spoofed.hazardId, 'hazard:poi:crusher_deck');
  assert.equal(fx.state.massline2.cloak.active, false, 'the spoof spent the cold state');
  assert.ok(fx.bus.log.some(([n, p]) => n === 'band:ghostSpoofed' && p.hazardId === 'hazard:poi:crusher_deck'));

  // The pack follows it through the existing senses steering path consumers actually run.
  const member = fx.members[0];
  assert.deepEqual({ ...spoofedOrderFor(fx.state, member) }, {
    packId: 'wing_ghost_1', x: -900, z: -700, label: 'Forge Crusher Deck', hazardId: 'hazard:poi:crusher_deck',
  });
  const override = adventureSenseSteeringOverride(fx.state, member, fx.player);
  assert.equal(override.mode, 'spoofed_order');
  assert.equal(override.goalX, -900);
  assert.equal(override.goalZ, -700);
  const req = Object.freeze({
    entityId: member.id, kind: 'seek', targetHeading: 0,
    forceLocal: Object.freeze({ forward: 1, lateral: 0 }),
  });
  const shaped = shapeAdventureSenseManeuverRequest(req, fx.state);
  const desired = Math.atan2(-700 - member.pos.z, -900 - member.pos.x);
  assert.ok(Math.abs(shaped.targetHeading - desired) < 1e-9, 'maneuver request turns onto the hazard bearing');
  assert.equal(shaped.forceLocal.forward, 0.85, 'pack makes way for the spoofed order');
  // CX-fh2-u-ghost-eavesdrop-F (defect 5): the shaper honours holdFire and brake passthrough.
  assert.equal(shaped.holdFire, true, 'the shaped request carries the order holdFire');
  assert.equal(shaped.senseMode, 'spoofed_order');
  const brakeReq = Object.freeze({
    entityId: member.id, kind: 'seek', brake: true, targetHeading: 0,
    forceLocal: Object.freeze({ forward: 0, lateral: 0 }),
  });
  assert.equal(shapeAdventureSenseManeuverRequest(brakeReq, fx.state), brakeReq,
    'a brake request passes through untouched even under a spoofed order');

  // One canned order per pack: the second send is refused even though she is decloaked now.
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'already-spoofed', 'second spoof refused');
});

test('a pack already onto the player refuses the spoof and the cloak stays up', () => {
  const fx = fixture();
  const member = fx.members[1]; // ~603 from the player: inside the suspicious ring while cloaked
  evaluateAdventureSense(fx.state, member, fx.player, { nowS: 0 });
  assert.equal(adventureSenseFor(fx.state, member).state, SENSE_STATE.SUSPICIOUS);
  tickBand(fx.state, 0);
  tickBand(fx.state, GHOST_DWELL_S);
  assert.ok(stateGhost(fx.state).overheard.wing_ghost_1, 'order overheard before she was made');
  evaluateAdventureSense(fx.state, member, fx.player, { nowS: SUSPICIOUS_ALERT_S });
  assert.equal(adventureSenseFor(fx.state, member).state, SENSE_STATE.ENGAGED, 'the pack is onto her');

  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  const refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'aware', 'spoof refused with a readable reason');
  assert.ok(/onto you/.test(refused[1].text), 'the refusal line says why');
  assert.equal(stateGhost(fx.state).spoofed.wing_ghost_1, undefined, 'no order filed');
  assert.equal(fx.state.massline2.cloak.active, true, 'a refused spoof does not spend the cloak');
});

test('the spoofed order survives save/load, and an old save without the field defaults empty', () => {
  const fx = overhearFixture();
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner' });
  assert.ok(stateGhost(fx.state).spoofed.wing_ghost_1, 'spoof filed before save');
  const snapshot = bandRadio.serialize();
  assert.ok(snapshot.ghost.spoofed.wing_ghost_1, 'spoofed order in the saved shape');

  const restored = fixture();
  bandRadio.deserialize(snapshot);
  const row = stateGhost(restored.state).spoofed.wing_ghost_1;
  assert.ok(row, 'spoofed order restored');
  const member = restored.members[0];
  const order = spoofedOrderFor(restored.state, member);
  assert.equal(order.x, row.x, 'restored order still steers the pack');
  assert.equal(order.hazardId, row.hazardId);

  const oldSave = normalizeBandRadioState({ version: 1, channelId: null, sequence: 3 });
  assert.deepEqual(oldSave.ghost, { overheard: {}, spoofed: {}, targets: {}, spent: {} },
    'a pre-ghost save migrates to empty ghost state');

  // CX-fh2-u-ghost-eavesdrop-F: the spent ledger survives save/load, and a legacy save that
  // only knows the live spoofed row backfills it (the pack already took its one spoof).
  assert.ok(snapshot.ghost.spent.wing_ghost_1, 'spent flag in the saved shape');
  bandRadio.deserialize(snapshot);
  assert.ok(stateGhost(restored.state).spent.wing_ghost_1, 'spent flag restored');
  const legacy = normalizeBandRadioState({
    ghost: { spoofed: { wing_old: { x: 1, z: 2, label: 'Old Crusher', hazardId: 'hazard:poi:x', atS: 5, sectorId: 'sector_vesta_forge' } } },
  });
  assert.ok(legacy.ghost.spent.wing_old, 'a legacy spoofed row backfills the spent ledger');
});

test('one spoof per pack holds after arrival, after re-cloaking, and across save/load', () => {
  const fx = overhearFixture();
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner', hazardId: 'hazard:poi:crusher_deck' });
  assert.ok(stateGhost(fx.state).spoofed.wing_ghost_1, 'spoof filed');
  // Fly the pack onto the hazard: arrival deletes the live order but not the spent ledger.
  for (const m of fx.members) { m.pos.x = -900 + (m.id - 12) * 40; m.pos.z = -700; }
  tickBand(fx.state, GHOST_DWELL_S + 0.25);
  assert.equal(stateGhost(fx.state).spoofed.wing_ghost_1, undefined, 'the flown order is cleared on arrival');
  assert.ok(fx.bus.log.some(([n]) => n === 'band:ghostArrived'), 'arrival is announced');
  assert.ok(stateGhost(fx.state).spent.wing_ghost_1, 'the spent ledger survives arrival');
  // Re-cloak cold and try again: refused in plain words, cloak not spent.
  fx.state.input.actions.cloakToggle = true;
  cloak.update(1 / 60, fx.state);
  fx.state.input.actions.cloakToggle = false;
  assert.equal(isPlayerColdDark(fx.state), true, 're-cloaked cold');
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner', packId: 'wing_ghost_1' });
  let refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'already-spoofed', 'second spoof after arrival refused');
  assert.ok(/already took your bait/.test(refused[1].text), 'the refusal says why');
  assert.equal(stateGhost(fx.state).spoofed.wing_ghost_1, undefined, 'no second order filed');

  // Across save/load the refusal still holds.
  const snapshot = bandRadio.serialize();
  const restored = fixture();
  bandRadio.deserialize(snapshot);
  restored.bus.emit('band:ghostSpoof', { source: 'radio-tuner', packId: 'wing_ghost_1' });
  refused = [...restored.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
  assert.ok(refused && refused[1].reason === 'already-spoofed', 'spoof still refused after load');
  assert.ok(/already took your bait/.test(refused[1].text));
});

test('allied, lawful and boss packs cannot be eavesdropped or spoofed', () => {
  const cases = [
    ['allied flight hulls', (members) => { for (const m of members) m.team = 0; }],
    ['lawful patrol', (members) => { for (const m of members) m.data.ai.lawful = true; }],
    ['boss hulls', (members) => { for (const m of members) m.data.boss = true; }],
  ];
  for (const [name, mutate] of cases) {
    const fx = fixture();
    mutate(fx.members);
    tickBand(fx.state, 0);
    tickBand(fx.state, GHOST_DWELL_S + 0.5);
    assert.equal(stateGhost(fx.state).overheard.wing_ghost_1, undefined, `${name}: no overhear`);
    fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner', packId: 'wing_ghost_1' });
    const refused = [...fx.bus.log].reverse().find(([n]) => n === 'band:ghostSpoofRefused');
    assert.ok(refused && refused[1].reason === 'protected', `${name}: spoof refused as protected`);
    assert.ok(/lawful or friendly/.test(refused[1].text), `${name}: refusal line says why`);
    assert.equal(stateGhost(fx.state).spoofed.wing_ghost_1, undefined, `${name}: no order filed`);
  }
});

test('cloak up beside a pack publishes the listen hint once and reports dwell progress', () => {
  const fx = fixture();
  tickBand(fx.state, 0);
  let status = [...fx.bus.log].reverse().find(([n]) => n === 'band:status');
  assert.ok(status && status[1].ghostHint, 'hint rides band:status for the tuner');
  assert.match(status[1].ghostHint.text, /Coast dark beside the pack to listen: no thrust, no boost/);
  assert.equal(status[1].ghostHint.dwellFrac, 0);
  const toasts = () => fx.bus.log.filter(([n, p]) => n === 'toast' && /Coast dark beside the pack/.test(p.text || '')).length;
  assert.equal(toasts(), 1, 'the hint toast fires once per approach');
  tickBand(fx.state, GHOST_DWELL_S / 2);
  status = [...fx.bus.log].reverse().find(([n]) => n === 'band:status');
  assert.ok(Math.abs(status[1].ghostHint.dwellFrac - 0.5) < 1e-9, 'dwell progress rides the hint');
  tickBand(fx.state, GHOST_DWELL_S / 2 + 0.25);
  assert.equal(toasts(), 1, 'no repeated hint toast while the pack stays in earshot');
});

function wrapAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

test('real ticks: the spoofed pack flies to the hazard, takes crusher damage, and resumes', () => {
  const fx = overhearFixture();
  fx.bus.emit('band:ghostSpoof', { source: 'radio-tuner', hazardId: 'hazard:poi:crusher_deck' });
  assert.ok(stateGhost(fx.state).spoofed.wing_ghost_1, 'spoof filed');
  // The player breaks away (the senses never make the pack engaged, so the spoofed order
  // keeps steering); each tick runs the real senses override + tactical shaper and applies
  // the shaped controls with the standard headless flight stand-in.
  fx.player.pos.x = 9000; fx.player.pos.z = 9000;
  const dt = 1 / 60;
  let firstShaped = null;
  let arrived = false;
  for (let tick = 0; tick < 60 * 120 && !arrived; tick += 1) {
    fx.state.simTime += dt;
    fx.state.tick += 1;
    for (const member of fx.members) {
      const req = Object.freeze({
        entityId: member.id, kind: 'seek', targetHeading: member.rot,
        forceLocal: Object.freeze({ forward: 1, lateral: 0 }),
      });
      const shaped = shapeAdventureSenseManeuverRequest(req, fx.state);
      if (!firstShaped) firstShaped = shaped;
      const turn = wrapAngle(shaped.targetHeading - member.rot);
      const maxTurn = 1.4 * dt;
      member.rot = wrapAngle(member.rot + Math.max(-maxTurn, Math.min(maxTurn, turn)));
      const accel = shaped.forceLocal.forward * 90;
      member.vel.x += Math.cos(member.rot) * accel * dt;
      member.vel.z += Math.sin(member.rot) * accel * dt;
      const drag = Math.pow(0.5, dt / 1.5);
      member.vel.x *= drag; member.vel.z *= drag;
      member.pos.x += member.vel.x * dt;
      member.pos.z += member.vel.z * dt;
    }
    if (fx.state.tick % 15 === 0) tickBand(fx.state, fx.state.simTime);
    arrived = stateGhost(fx.state).spoofed.wing_ghost_1 === undefined;
  }
  assert.ok(firstShaped && firstShaped.holdFire === true && firstShaped.senseMode === 'spoofed_order',
    'the firstShaped request carries the spoofed order cold');
  assert.ok(arrived, 'the pack reached the hazard and band radio cleared the flown order');
  assert.ok(fx.bus.log.some(([n]) => n === 'band:ghostArrived'), 'arrival announced');
  for (const member of fx.members) {
    const d = Math.hypot(member.pos.x + 900, member.pos.z + 700);
    assert.ok(d < 400, `member ${member.id} ended at the hazard (was ${Math.round(d)}wu out)`);
    assert.equal(spoofedOrderFor(fx.state, member), null, 'no stuck order after arrival');
  }
  // Normal behaviour resumes: with no order left, the shaper passes the request through.
  const plain = Object.freeze({
    entityId: fx.members[0].id, kind: 'seek', targetHeading: 0,
    forceLocal: Object.freeze({ forward: 1, lateral: 0 }),
  });
  assert.equal(shapeAdventureSenseManeuverRequest(plain, fx.state), plain, 'no steering override after arrival');

  // Hazard damage through the real terrain-collision path: the crumple law's reading routed
  // through the combat kernel with the crusher_jaws origin, exactly as the crusher owns it.
  fx.state.combat = fx.state.combat || { entities: {} };
  const kills = [];
  const kernel = getCombatKernel(
    { state: fx.state, bus: fx.bus, helpers: {} },
    { onKill: (target, killerId, lethal) => kills.push([target && target.id, killerId, lethal]) },
  );
  const member = fx.members[0];
  const crumple = terrainCrumpleDamage(Math.hypot(member.vel.x, member.vel.z) + 60, 400);
  assert.ok(crumple > 0, 'the crumple law reads damage at arrival speed');
  const hullBefore = member.hull;
  const packet = scalarHitToDamagePacket({
    damage: crumple, damageType: 'kinetic',
    pos: { x: member.pos.x, z: member.pos.z }, approach: { x: 1, z: 0 },
    source: { kind: 'crusher_jaws', hullId: 'crusher' },
  });
  const routed = kernel.routeDamage({
    attackerId: 'survival_arena', targetId: member.id, packet,
    origin: { kind: 'crusher_jaws', id: 'crusher' },
  });
  assert.equal(routed.ok, true, 'the kernel accepted the crusher packet');
  assert.ok(member.hull < hullBefore, 'the hazard hurt the spoofed hull');
  assert.equal(routed.attackerId, 'survival_arena', 'no player credit: the room machine owns the end (see receipt)');
});
