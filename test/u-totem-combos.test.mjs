import assert from 'node:assert/strict';
import test from 'node:test';
import { comboForPair } from '../src/data/hazardTotems.js';
import { totemsOverlap, selectComboStarts, MAX_LIVE_COMBOS } from '../src/systems/hazardTotems.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { steer, DT } from './helpers/foundryHallRuntime.mjs';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { buildShieldBellVisual, updateShieldBellVisuals, bellComboStencilGeometry } from '../src/render/vfx/hazardShieldBellVfx.js';

test('totem pairs are unordered and join at their defined radius', () => {
  const row = comboForPair('shield_bell', 'radiation');
  assert.equal(row.name, 'Sterile Burn');
  assert.equal(comboForPair('radiation', 'shield_bell'), row);
  assert.equal(comboForPair('arc', 'shield_bell').name, 'Storm Bubble');
  assert.equal(comboForPair('fire', 'shield_bell'), null);
  assert.equal(totemsOverlap({ pos: { x: 0, z: 0 } }, { pos: { x: row.joinR, z: 0 } }, row.joinR), true);
  assert.equal(totemsOverlap({ pos: { x: 0, z: 0 } }, { pos: { x: row.joinR + 1, z: 0 } }, row.joinR), false);
});

test('a third pair in the room does not start: combo starts cap at two live', () => {
  // Four would-be pairs (two bells, a radiation and an arc by each), all live, overlapped and
  // on the Line. Shipped rooms hold one bell, so the cap is proved on the director's own pair
  // selection (selectComboStarts, the function updateCombos runs every tick): only the first
  // two pairs in coil order may start, the third pair in the room never does.
  const rec = (id, kind, x) => ({ entity: { id, pos: { x, z: 0 } }, kind: { id: kind } });
  const recs = [
    rec('bell1', 'shield_bell', 0), rec('rad1', 'radiation', 10), rec('arc1', 'arc', -10),
    rec('bell2', 'shield_bell', 1000), rec('rad2', 'radiation', 1010), rec('arc2', 'arc', 990),
  ];
  const starts = selectComboStarts(recs, { isLive: () => true, isHeld: () => true });
  assert.equal(starts.length, MAX_LIVE_COMBOS, 'exactly the cap starts');
  assert.deepEqual(starts.map((s) => s.row.name), ['Sterile Burn', 'Storm Bubble']);
  assert.ok(!starts.some((s) => s.key.includes('rad2') || s.key.includes('arc2') || s.key.includes('bell2')),
    'the third and fourth pairs in the room do not start a combo');
  const held = new Set(['rad2']);
  const none = selectComboStarts(recs, {
    existing: new Set(starts.map((s) => s.key)), isLive: () => true,
    isHeld: (r) => held.has(r.entity.id) || r.entity.id === 'bell1',
  });
  assert.equal(none.length, 0, 'with two live, even a held third pair stays dark');
});

test('the combo name stencil reads upright and left-to-right under the game camera', () => {
  // Headless projection with the game camera law (src/render/camera.js: eye at -z, zero roll,
  // world +x screen-left, +z screen-up): project the live stencil geometry's corners and
  // require reading direction to run screen-right and text-up to run screen-up.
  const geometry = bellComboStencilGeometry();
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const corners = [];
  for (let i = 0; i < pos.count; i++) {
    corners.push({ p: new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)), u: uv.getX(i), v: uv.getY(i) });
  }
  const centre = new THREE.Vector3(0, -5, 50); // the stencil's place on the bell (builder)
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 10000);
  const dist = 900;
  const tilt = 60 * Math.PI / 180;
  camera.position.set(centre.x, centre.y + dist * Math.sin(tilt), centre.z - dist * Math.cos(tilt));
  camera.lookAt(centre);
  camera.updateMatrixWorld(true);
  const mean = (rows) => {
    const s = new THREE.Vector3();
    for (const c of rows) s.add(c.p.clone().add(centre).project(camera));
    return s.multiplyScalar(1 / rows.length);
  };
  const left = mean(corners.filter((c) => c.u < 0.5));
  const right = mean(corners.filter((c) => c.u > 0.5));
  const top = mean(corners.filter((c) => c.v > 0.5));
  const bottom = mean(corners.filter((c) => c.v < 0.5));
  const reading = { dx: right.x - left.x, dy: right.y - left.y };
  const up = { dx: top.x - bottom.x, dy: top.y - bottom.y };
  assert.ok(reading.dx > 0.05 && Math.abs(reading.dy) < reading.dx * 0.25,
    `reading direction runs screen-right (${reading.dx.toFixed(3)}, ${reading.dy.toFixed(3)})`);
  assert.ok(up.dy > 0.01 && Math.abs(up.dx) < up.dy,
    `text-up runs screen-up (${up.dx.toFixed(3)}, ${up.dy.toFixed(3)})`);
  geometry.dispose();
});

// Each ordinary hit reuses the same combat record. A later shot in this
// step must leave both the victim and the credit for each dose intact.
function comboHits(bus) {
  const hits = [];
  bus.on('combat:damage', ({ origin, targetId, attackerId }) => {
    if (origin?.kind === 'hazard_combo') hits.push({ targetId, attackerId });
  });
  return hits;
}

function steerTowToBell(state, player, source, bell) {
  const dx = bell.pos.x - source.pos.x, dz = bell.pos.z - source.pos.z;
  steer(state, player, dx, dz);
  // Ease the heavy tow in before it crosses the edge. Braking at the
  // first pulse can't stop a radiation source already swinging through.
  if (source.data.hazardTotem === 'radiation' && Math.hypot(dx, dz) < 400) {
    state.input.moveX *= 0.3;
    state.input.moveZ *= 0.3;
  }
}

// A long tow can cross a round boundary. Accept the live pilot hand, then
// leave the break through the same requests as the player.
function stepWave(runtime) {
  const { state, bus } = runtime;
  const { run } = state;
  if (run?.phase === 'draft') {
    if (run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
    else bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
  }
  if (run?.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
  runtime.step(DT);
}

for (const [kind, name] of [['radiation', 'Sterile Burn'], ['arc', 'Storm Bubble']]) test(`the real Line starts ${name} and credits its damage`, async (t) => {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 11,
    systemLookup: table, slots: { aiSlot: table.get('aiSlot'), flightSlot: table.get('flightSlot'), aiBackend: 'sg06-tactical' } });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.input.actions = {};
  const input = runtime.getSystem('input');
  if (input) input.update = () => {};
  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, factionId: 'faction_free' }));
  state.playerId = player.id;
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 11, arenaId: 'lagrange_crucible', startWave: 1 });
  bus.emit('run:loadoutReady', {});
  for (let i = 0; i < 600 && state.run?.phase !== 'active'; i++) {
    stepWave(runtime);
  }
  assert.equal(state.run?.phase, 'active');
  const source = state.entityList.find((e) => e.data?.hazardTotem === kind);
  const bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  assert.ok(source && bell);
  assert.ok(state.entityList.some((e) => e.data?.hazardTotemSpot === 'arc_south'),
    'the arc and bell are booked in the same arena');
  const damage = comboHits(bus);
  let joined = false;
  state.input.tetherMode = 'cursor';
  state.input.aimIntentActive = true;
  const doses = [];
  const voices = [];
  bus.on('hazard:doseTick', (p) => { if (p.combo === name) doses.push(p); });
  bus.on('audio:cue', (p) => { if (p.id === 'sfx.shieldHit') voices.push(p); });
  for (let i = 0; i < 1200 && !state.player.tether?.active; i++) {
    const dx = source.pos.x - player.pos.x, dz = source.pos.z - player.pos.z;
    if (Math.hypot(dx, dz) > 130) steer(state, player, dx, dz);
    else { state.input.moveX = 0; state.input.moveZ = 0; }
    state.input.aimWorld = { x: source.pos.x, z: source.pos.z };
    state.input.actions.tetherFire = i % 30 === 0;
    runtime.step(DT);
    state.input.actions.tetherFire = false;
  }
  assert.equal(state.player.tether?.targetId, source.id, 'the Line caught the booked source');
  // The damage target is a real wave-spawned hostile (the survival cohort the wave
  // materializer stamps), parked out of the fight until the combo is live.
  const findWaveEnemy = () => state.entityList
    .filter((e) => e && e.alive !== false && e.data?.runCohort === 'survival'
      && (e.type === 'ship' || e.type === 'drone') && e.id !== player.id)
    .sort((a, b) => b.hull - a.hull)[0] || null;
  let enemy;
  // Reel in the heavy radiation source before it swings past the bell between pulses.
  if (kind === 'radiation') state.input.actions.reelDelta = -1;
  for (let i = 0; i < 2400 && !joined; i++) {
    if (!enemy && i % 30 === 0) enemy = findWaveEnemy();
    if (enemy && enemy.alive !== false) {
      enemy.pos.x = bell.pos.x + 4000; enemy.pos.z = bell.pos.z; enemy.vel = { x: 0, z: 0 };
    } else if (enemy) enemy = null;
    steerTowToBell(state, player, source, bell);
    runtime.step(DT);
    joined = doses.length > 0;
  }
  assert.ok(joined, 'towing the source into the bell starts the joint pulse');
  for (let i = 0; i < 600 && !enemy; i++) {
    enemy = findWaveEnemy();
    if (enemy) break;
    steerTowToBell(state, player, source, bell);
    runtime.step(DT);
  }
  assert.ok(enemy, 'a wave-spawned hostile is in the room to take the dose');
  assert.equal(enemy.data?.runCohort, 'survival', 'the target came from the wave materializer, not a hand plant');
  enemy.hull = enemy.hullMax = 5000; // beefed for the strike window so one pulse is observable, not lethal
  // The bubble too: one loose rock at speed empties it, and a downed bubble has its own test below.
  const bubble = state.shieldBells.bells[0];
  bubble.energy = 1e6;
  const ally = runtime.spawn({ type: 'drone', team: player.team, pos: { x: bell.pos.x - 15, z: bell.pos.z },
    vel: { x: 0, z: 0 }, radius: 8, mass: 25, hull: 5000, hullMax: 5000, shield: 0, shieldMax: 0, data: {} });
  const pinInBubble = (body, offsetX) => {
    body.pos.x = bell.pos.x + offsetX; body.pos.z = bell.pos.z; body.vel = { x: 0, y: 0, z: 0 };
  };
  // The heavy source swings through the bubble too, and a hull it hits is dead on the spot. So the
  // enemy flies in for each pulse and is out again after it.
  const pulseTicks = Math.round(comboForPair(kind, 'shield_bell').periodS / DT);
  const dartIn = () => pinInBubble(enemy, state.tick - doses.at(-1).tick >= pulseTicks - 3 ? 25 : 4000);
  dartIn();
  state.input.moveX = 0; state.input.moveZ = 0;
  // The first pulse went off with the enemy outside. The heavy source swings on past the bell, so its
  // pilot keeps turning it back, as he did to join them: braking alone lets it coast 600 out.
  // Loose rubble may have knocked the bubble down already; a downed bubble is silent until its overload
  // and recovery beats pass, so allow that long.
  for (let i = 0; i < 900 && !damage.some((hit) => hit.targetId === enemy.id); i++) {
    dartIn();
    if (bubble.energy > 0) bubble.energy = 1e6;
    if (kind === 'radiation') steer(state, player, bell.pos.x - source.pos.x, bell.pos.z - source.pos.z);
    runtime.step(DT);
  }
  assert.ok(damage.some((hit) => hit.targetId === enemy.id && hit.attackerId === player.id),
    'the ordinary combat route credits the dose to the pilot');

  if (kind === 'arc') {
    const rec = state.combat?.entities?.[String(enemy.id)];
    assert.ok(rec?.statuses?.status_ionized, 'Storm Bubble ionizes like a real arc strike');
    for (let i = 0; i < 3; i++) runtime.step(DT);
    const dx = enemy.pos.x - source.pos.x;
    const dz = enemy.pos.z - source.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const outbound = ((enemy.vel?.x || 0) * dx + (enemy.vel?.z || 0) * dz) / d;
    assert.ok(outbound > 10, `Storm Bubble shoves the struck hostile outward (outbound ${outbound.toFixed(1)} WU/s)`);
  }
  // Now put the pilot and the ally inside the bubble for a further pulse: the hostile in the
  // same bubble is dosed again, neither friend is.
  const reachWu = doses[0].reachWu;
  const friendsBefore = damage.filter((hit) => hit.targetId === player.id || hit.targetId === ally.id).length;
  // Reel the Line in (the winch axis tetherGameplay reads) and fly the pilot into the
  // bubble: at full Line length the pilot cannot be inside while the source is joined, so
  // the reeled-in tow is what puts pilot, ally and hostile in one bubble together.
  const flyIn = () => {
    pinInBubble(ally, -15);
    dartIn();
    state.input.actions.reelDelta = -1;
    steer(state, player, bell.pos.x - player.pos.x, bell.pos.z - player.pos.z);
    runtime.step(DT);
  };
  // Only a pulse that lands while the pilot is inside proves anything about the pilot, and a
  // reeled tow swings him through the bubble, so keep flying until one does.
  const hitsOnEnemy = () => damage.filter((hit) => hit.targetId === enemy.id).length;
  const enemyBefore = hitsOnEnemy();
  let seen = enemyBefore;
  let landedInside = false;
  for (let i = 0; i < 1800 && !landedInside; i++) {
    flyIn();
    if (hitsOnEnemy() > seen) {
      seen = hitsOnEnemy();
      landedInside = Math.hypot(player.pos.x - bell.pos.x, player.pos.z - bell.pos.z) < reachWu;
    }
  }
  state.input.actions.reelDelta = 0;
  assert.ok(landedInside, 'the pulse fires again while the pilot is inside');
  assert.equal(damage.filter((hit) => hit.targetId === player.id || hit.targetId === ally.id).length, friendsBefore,
    'the player and an ally standing inside the bubble take no combo dose');
  assert.ok(Math.hypot(player.pos.x - bell.pos.x, player.pos.z - bell.pos.z) < reachWu,
    'the pilot really is inside the bubble for that assert');
  assert.ok(Math.hypot(ally.pos.x - bell.pos.x, ally.pos.z - bell.pos.z) < reachWu,
    'the ally really is inside the bubble for that assert');
  if (kind === 'radiation') assert.ok(voices.length, 'a Sterile Burn that hurts someone sends a real shield voice');
  const scene = new THREE.Scene();
  const visual = buildShieldBellVisual(bell);
  scene.add(visual);
  const visualBus = createBus();
  const host = { scene, bus: visualBus };
  updateShieldBellVisuals(host, 1, DT, null);
  visualBus.emit('hazard:doseTick', doses[0]);
  updateShieldBellVisuals(host, 1.05, DT, null);
  const sheets = visual.getObjectByName('bell-sheets');
  const color = new THREE.Color();
  sheets.getColorAt(0, color);
  assert.ok(color.r > 0, 'the actual combo pulse lights the bell surface');
  visual.userData.disposeOwned();
  const director = runtime.getSystem('survivalArena')._hazards;
  assert.equal(director.diagnostics().combos.length, 1, 'one joint effect was active before saving');
  const save = runtime.getSystem('save');
  const snapshot = save.serializeData();
  assert.ok(!JSON.stringify(snapshot).includes(name), 'no live combo state is written into the save');
  let loaded = 0;
  bus.on('save:loaded', () => { loaded++; });
  save.loadEnvelope({ fmt: 'spaceface-save', version: state.meta.version, data: snapshot }, 'combo-test');
  assert.equal(loaded, 1, 'the actual save restore completed');
  assert.equal(director.diagnostics().combos.length, 0, 'restore clears the old joint effect');
  assert.ok((state.shieldBells?.bells.length || 0) <= 1, 'restore leaves no duplicate bell surface');
});

test('Sterile Burn lifecycle through the real Line: silent empty bubble, downed bubble, separation, sector leave/return, death mid-combo', async (t) => {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 11,
    systemLookup: table, slots: { aiSlot: table.get('aiSlot'), flightSlot: table.get('flightSlot'), aiBackend: 'sg06-tactical' } });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.input.actions = {};
  const input = runtime.getSystem('input');
  if (input) input.update = () => {};
  const player = runtime.spawn(makeShipEntitySpec('ship_hornet', { isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, factionId: 'faction_free' }));
  state.playerId = player.id;
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 11, arenaId: 'lagrange_crucible', startWave: 1 });
  bus.emit('run:loadoutReady', {});
  for (let i = 0; i < 600 && state.run?.phase !== 'active'; i++) {
    stepWave(runtime);
  }
  assert.equal(state.run?.phase, 'active');
  const director = runtime.getSystem('survivalArena')._hazards;
  player.hull = player.hullMax = 1000000; // test rig: the long lifecycle must not lose the pilot to carrier dose
  const doses = [];
  const voices = [];
  const comboDamage = comboHits(bus);
  bus.on('hazard:doseTick', (p) => { if (p.combo === 'Sterile Burn') doses.push(p); });
  bus.on('audio:cue', (p) => { if (p.id === 'sfx.shieldHit') voices.push(p); });
  let survivor = null;
  const stepRun = () => stepWave(runtime);
  const latchTo = (body, { fromWall = false } = {}) => {
    state.input.tetherMode = 'cursor';
    state.input.aimIntentActive = true;
    for (let i = 0; i < 1200 && state.player.tether?.targetId !== body.id; i++) {
      if (state.player.tether?.targetId && state.player.tether.targetId !== body.id) {
        state.input.actions.tetherFire = true;
        stepRun();
        state.input.actions.tetherFire = false;
        continue;
      }
      const dx = body.pos.x - player.pos.x;
      const dz = body.pos.z - player.pos.z;
      // From the far wall, line up with the source's lane before turning
      // east. The direct diagonal runs into the corner of the barrier.
      if (fromWall && Math.abs(dz) > 130) {
        steer(state, player, 0, dz);
        stepRun();
        continue;
      }
      fromWall = false;
      if (Math.hypot(dx, dz) > 130) steer(state, player, dx, dz);
      else { state.input.moveX = 0; state.input.moveZ = 0; }
      state.input.aimWorld = { x: body.pos.x, z: body.pos.z };
      state.input.actions.tetherFire = i % 30 === 0;
      stepRun();
      state.input.actions.tetherFire = false;
    }
    assert.equal(state.player.tether?.targetId, body.id, 'the Line caught the booked body');
  };
  const liveTotem = (kind) => state.entityList.find(
    (e) => e && e.alive !== false && e.data?.hazardTotem === kind) || null;
  const towToBell = () => {
    const before = doses.length;
    let src = null;
    let bl = null;
    for (let i = 0; i < 3600 && doses.length === before; i++) {
      src = liveTotem('radiation');
      bl = liveTotem('shield_bell');
      if (!src || !bl) break;
      if (survivor && survivor.alive !== false) {
        survivor.pos.x = bl.pos.x + 4000; survivor.pos.z = bl.pos.z; survivor.vel = { x: 0, y: 0, z: 0 };
      }
      state.input.actions.reelDelta = -1;
      steerTowToBell(state, player, src, bl);
      stepRun();
    }
    assert.ok(src && bl && doses.length > before,
      `towing the source into the bell (re)starts the joint pulse (phase=${state.run?.phase} tether=${state.player.tether?.targetId} src=${src?.id})`);
    return { source: src, bell: bl };
  };
  let source = state.entityList.find((e) => e.data?.hazardTotem === 'radiation');
  let bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  assert.ok(source && bell);
  latchTo(source);
  ({ source, bell } = towToBell());
  assert.deepEqual(director.diagnostics().combos, ['Sterile Burn']);

  const enemy = state.entityList.find((e) => e && e.alive !== false && e.data?.runCohort === 'survival'
    && (e.type === 'ship' || e.type === 'drone') && e.id !== player.id);
  assert.ok(enemy, 'a wave-spawned hostile is available for the bubble phases');
  enemy.hull = enemy.hullMax = 5000;
  survivor = enemy;
  const pinEnemy = () => { enemy.pos.x = bell.pos.x + 25; enemy.pos.z = bell.pos.z; enemy.vel = { x: 0, y: 0, z: 0 }; };
  const stepPinning = (ticks) => {
    state.input.moveX = 0; state.input.moveZ = 0;
    for (let i = 0; i < ticks; i++) { pinEnemy(); runtime.step(DT); }
  };

  // Empty bubble: every hostile parked far away, the pulse still beats but never cracks.
  for (const e of state.entityList) {
    if (e && e.data?.runCohort === 'survival' && e.id !== player.id) {
      e.pos.x = bell.pos.x + 4000; e.pos.z = bell.pos.z; e.vel = { x: 0, z: 0 };
    }
  }
  const emptyDoses = doses.length;
  const emptyVoices = voices.length;
  stepPinning(0);
  state.input.brake = state.input.actions.brake = true;
  for (let i = 0; i < 120; i++) runtime.step(DT);
  state.input.brake = state.input.actions.brake = false;
  assert.ok(doses.length > emptyDoses, 'the empty combo still pulses on its clock');
  assert.equal(voices.length, emptyVoices, 'an empty bubble is silent: no shield crack with no impact');
  assert.equal(comboDamage.filter((h) => h.targetId === enemy.id).length, 0, 'and doses nobody');

  // One hostile inside: reel in and fly to the bell so the pair stays joined while the
  // hostile is held in the bubble; the burn hurts it and now it cracks.
  pinEnemy();
  state.input.actions.reelDelta = -1;
  for (let i = 0; i < 900 && !comboDamage.some((h) => h.targetId === enemy.id); i++) {
    pinEnemy();
    steer(state, player, bell.pos.x - player.pos.x, bell.pos.z - player.pos.z);
    runtime.step(DT);
  }
  state.input.actions.reelDelta = 0;
  assert.ok(comboDamage.some((h) => h.targetId === enemy.id && h.attackerId === player.id),
    'the dose lands on the hostile inside through the ordinary route');
  assert.ok(voices.length > emptyVoices, 'a burn that hurts someone sends the shield voice');

  // Downed bubble: overloaded offline, the combo neither burns nor cues until it recovers.
  const surface = (state.shieldBells?.bells || []).find((b) => b.bellId === bell.id);
  assert.ok(surface, 'the bell bubble surface is published');
  surface.state = 'overloaded'; surface.energy = 0; surface.overloadUntil = state.simTime + 120;
  const downHits = comboDamage.filter((h) => h.targetId === enemy.id).length;
  const downVoices = voices.length;
  stepPinning(150);
  assert.equal(comboDamage.filter((h) => h.targetId === enemy.id).length, downHits,
    'a downed bubble does not burn');
  assert.equal(voices.length, downVoices, 'a downed bubble does not crack');
  surface.state = 'active'; surface.energy = surface.capacity; surface.overloadUntil = 0;
  state.input.actions.reelDelta = -1;
  for (let i = 0; i < 900 && comboDamage.filter((h) => h.targetId === enemy.id).length <= downHits; i++) {
    pinEnemy();
    steer(state, player, bell.pos.x - player.pos.x, bell.pos.z - player.pos.z);
    runtime.step(DT);
  }
  state.input.actions.reelDelta = 0;
  assert.ok(comboDamage.filter((h) => h.targetId === enemy.id).length > downHits,
    'the burn resumes when the bubble stands again');

  // Separation: fly the (still reeled-in) tow away until the pair parts; the combo ends.
  for (let i = 0; i < 900 && director.diagnostics().combos.length > 0; i++) {
    steer(state, player, player.pos.x - bell.pos.x, player.pos.z - bell.pos.z);
    stepRun();
  }
  assert.equal(director.diagnostics().combos.length, 0, 'separation ends the combo');
  const partedDoses = doses.length;
  for (let i = 0; i < 120; i++) {
    steer(state, player, player.pos.x - bell.pos.x, player.pos.z - bell.pos.z);
    stepRun();
  }
  assert.equal(doses.length, partedDoses, 'no orphan pulse beats after separation');

  // Rejoin: on the still-short Line, fly the pilot to the bell point itself; the source
  // trails a few dozen WU behind and rejoins the bubble with the ship. (A round change in
  // between respawns the booked bodies: re-find and re-latch the live pair if so.)
  state.input.actions.reelDelta = -1;
  const rejoinBefore = doses.length;
  for (let i = 0; i < 3600 && doses.length === rejoinBefore; i++) {
    source = liveTotem('radiation');
    bell = liveTotem('shield_bell');
    if (!source || !bell) break;
    if (survivor && survivor.alive !== false) {
      survivor.pos.x = bell.pos.x + 4000; survivor.pos.z = bell.pos.z; survivor.vel = { x: 0, y: 0, z: 0 };
    }
    if (state.player.tether?.targetId !== source.id) { latchTo(source); continue; }
    steer(state, player, bell.pos.x - player.pos.x, bell.pos.z - player.pos.z);
    stepRun();
  }
  state.input.actions.reelDelta = 0;
  assert.ok(doses.length > rejoinBefore,
    `flying the short tow back to the bell restarts the pulse (phase=${state.run?.phase} tether=${state.player.tether?.targetId})`);
  assert.deepEqual(director.diagnostics().combos, ['Sterile Burn'], 'rejoin starts one combo, not a duplicate');

  // Sector leave and return: the place change clears the combo, the return respawns the
  // booked bodies once — no duplicate coils, no duplicate bubble, no stranded combo.
  const token = state.run.retireToken;
  const coilsBefore = director.diagnostics().coils.length;
  state.run.retireToken = token + 1000003;
  director.update(DT, state);
  assert.equal(director.diagnostics().combos.length, 0, 'leaving the place clears the combo');
  state.run.retireToken = token;
  bus.emit('survivalArena:installed', {});
  assert.equal(director.diagnostics().combos.length, 0, 'return starts no combo spuriously');
  assert.equal(director.diagnostics().coils.length, coilsBefore, 'return does not duplicate the totems');
  assert.equal((state.shieldBells?.bells || []).length, 1, 'return leaves exactly one bell bubble');
  assert.equal(state.entityList.filter((e) => e && e.alive !== false && e.data?.hazardTotem === 'radiation').length, 1,
    'return leaves exactly one radiation source');
  // The last tow left the thrusters on. Brake during the quiet return.
  state.input.moveX = state.input.moveZ = state.input.turnIntent = 0;
  state.input.brake = state.input.actions.brake = true;
  for (let i = 0; i < 90; i++) runtime.step(DT);
  state.input.brake = state.input.actions.brake = false;
  assert.equal(director.diagnostics().combos.length, 0, 'and none starts on its own after return');

  // Death mid-combo: tow the fresh pair together again, then kill the source through the
  // damage route. The combo ends with the body and no effect outlives it.
  source = state.entityList.find((e) => e.data?.hazardTotem === 'radiation');
  bell = state.entityList.find((e) => e.data?.hazardTotem === 'shield_bell');
  assert.ok(source && bell && source.id !== undefined);
  survivor = state.entityList.find((e) => e && e.alive !== false && e.data?.runCohort === 'survival'
    && (e.type === 'ship' || e.type === 'drone')) || survivor;
  if (survivor && survivor.alive !== false) survivor.hull = survivor.hullMax = 5000;
  latchTo(source, { fromWall: true });
  ({ source, bell } = towToBell());
  assert.deepEqual(director.diagnostics().combos, ['Sterile Burn']);
  // Totem bodies are indestructible by damage, so death arrives as removal: take the body
  // out of the world (the state liveCoil prunes combos on) mid-combo.
  const removeBody = runtime.helpers && runtime.helpers.removeEntity;
  if (typeof removeBody === 'function') removeBody.call(runtime.helpers, source.id, { immediate: true, reason: 'combo_test_death' });
  else { source.alive = false; state.entities.delete(source.id); }
  for (let i = 0; i < 30; i++) runtime.step(DT);
  assert.ok(source.alive === false || !state.entities.has(source.id), 'the source body died');
  assert.equal(director.diagnostics().combos.length, 0, 'death mid-combo ends it');
  const deadDoses = doses.length;
  for (let i = 0; i < 150; i++) runtime.step(DT);
  assert.equal(doses.length, deadDoses, 'no orphan effect pulses after the body died');
});
