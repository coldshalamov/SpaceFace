// The player's guns hit, damage and kill enemies on the live production sim host.
//
// Owner, 2026-12-13: "bullets are not hitting enemies ... it's completely unplayable". This drives the
// same producer the game does: the production lane simulation service (the sim worker's host) is booted
// through its newGameBoot RPC for a Swarm launch (the title door's crucibleSetupFor + crucibleLaunchConfig)
// and for an Adventure New Game, and the player's trigger and cursor go in as device events through the
// input system's lane reducer (mousedown/mouseup + the world-plane cursor projection the main thread
// sends). Nothing sets damage, hit or health fields: the weapon system spawns the rounds, the flight
// and sweep owners move and test them, and the combat owner applies damage and kills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { BotInputBridge } from '../src/testing/bots/harness.js';
import { crucibleSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { DOOR_PUBLIC_STARTERS } from '../src/data/survivalUnlocks.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { isPlayerCreditedKill } from '../src/combat/impulseKernel.js';

function hostFacade(simHost) {
  return { state: simHost.state, bus: simHost.bus, getSystem: (name) => simHost.registry.get(name) };
}

function watchPlayerCombat(state, bus) {
  const tally = { byWeapon: Object.create(null), playerDamage: 0, playerKills: 0, victims: new Set(), damaged: new Set() };
  const offDamage = bus.on('combat:damage', (p) => {
    if (!p || p.attackerId !== state.playerId || !(p.applied > 0)) return;
    tally.playerDamage += p.applied;
    tally.damaged.add(p.targetId);
    const key = p.weaponId || p.damageType || p.type || 'unnamed';
    tally.byWeapon[key] = Math.round(((tally.byWeapon[key] || 0) + p.applied) * 10) / 10;
  });
  const offKilled = bus.on('entity:killed', (p) => {
    if (!p) return;
    if (isPlayerCreditedKill(state, p, state.entities.get(p.id))) { tally.playerKills++; tally.victims.add(p.id); }
  });
  tally.dispose = () => {
    if (typeof offDamage === 'function') offDamage();
    if (typeof offKilled === 'function') offKilled();
  };
  return tally;
}

function nearestHostile(state) {
  const me = state.entities.get(state.playerId);
  let best = null;
  let bestD = Infinity;
  for (const e of state.entityList) {
    if (!e.alive || e.id === state.playerId || (e.type !== 'ship' && e.type !== 'drone')) continue;
    if (e.data?.runCohort !== 'survival' || e.team === me.team) continue;
    const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
    if (d < bestD) { bestD = d; best = e; }
  }
  return { best, bestD };
}

/** One live frame: the pilot holds (or releases) the trigger with the cursor on `aim`. */
async function frame(simHost, bridge, { fire, aim }) {
  bridge.apply({ keys: new Set(), fire, aim });
  await simHost.step(1);
  bridge.drainActionReceipts();
}

async function bootSwarm(starterId, seed) {
  const setup = crucibleSetupFor({ starterId, arenaId: 'helios_core', ruleset: 'swarm', seed });
  assert.equal(setup.ok, true, `${starterId}: ${JSON.stringify(setup.issues || null)}`);
  const launch = crucibleLaunchConfig(setup.value, 'swarm', { openArmoryBeforeRound1: false });
  const simHost = await bootSimHost({ seed, boot: { kind: 'swarm', opts: { seed, crucibleLaunch: true, crucibleSetup: launch } } });
  await simHost.enterFlight({ steps: 0 });
  return simHost;
}

const SWARM_STARTERS = DOOR_PUBLIC_STARTERS.filter((id) => COMBAT_LAB_STARTER_PACKAGES.some((p) => p.id === id));

test('every public Swarm starter kit is a real package', () => {
  assert.ok(SWARM_STARTERS.length >= 1);
  assert.deepEqual(SWARM_STARTERS, [...DOOR_PUBLIC_STARTERS], 'each door kit resolves to a combat package');
});

for (const starterId of SWARM_STARTERS) {
  test(`Swarm, the Foundry: the ${starterId} kit's guns kill the opening pack`, { timeout: 180_000 }, async (t) => {
    const simHost = await bootSwarm(starterId, 4242);
    t.after(() => simHost.dispose());
    const rt = hostFacade(simHost);
    const { state, bus } = rt;
    assert.equal(state.run?.kind, 'survival');
    assert.equal(state.run?.phase, 'active', 'round one is live');
    const guns = (state.entities.get(state.playerId).data.weapons || []).map((w) => w.defId || w.id);
    assert.ok(guns.length >= 1, `${starterId} launches with guns fitted`);
    const bridge = new BotInputBridge(rt);
    const tally = watchPlayerCombat(state, bus);
    t.after(() => tally.dispose());
    // The pilot sits still, puts the cursor on the nearest hostile and holds the trigger once it is in reach.
    for (let i = 0; i < 20 * 60 && tally.playerKills < 2; i++) {
      const self = state.entities.get(state.playerId);
      if (!self || self.alive === false) break;
      const { best, bestD } = nearestHostile(state);
      await frame(simHost, bridge, { fire: !!best && bestD < 420, aim: best ? { x: best.pos.x, z: best.pos.z } : null });
    }
    const detail = `${starterId} [${guns.join(', ')}] damage by weapon ${JSON.stringify(tally.byWeapon)}`;
    assert.ok(tally.playerDamage > 0, `the player's rounds damage the pack: ${detail}`);
    assert.ok(tally.playerKills >= 1, `the player's rounds kill a hull of the pack: ${detail}`);
  });
}

test('Adventure, the opening sector: the starter gun kills a raider in front of the ship', { timeout: 180_000 }, async (t) => {
  const seed = 47;
  const simHost = await bootSimHost({ seed, boot: { kind: 'adventure' } });
  t.after(() => simHost.dispose());
  await simHost.enterFlight({ steps: 0 });
  const rt = hostFacade(simHost);
  const { state, bus } = rt;
  const bridge = new BotInputBridge(rt);
  for (let i = 0; i < 30; i++) await frame(simHost, bridge, { fire: false, aim: null });
  const me = state.entities.get(state.playerId);
  const guns = (me.data.weapons || []).map((w) => w.defId || w.id);
  assert.ok(guns.includes('wpn_pulse_laser_s'), `the New Game Kestrel carries the starter gun (${guns.join(', ')})`);
  // The raider waits on open water: the bearing with the most clearance from the home station and
  // nearby rocks, so nothing stands between the muzzle and its hull.
  const blockers = state.entityList.filter((e) => e.alive && e.id !== me.id && (e.type === 'station' || e.type === 'asteroid')
    && Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z) < 900);
  let bearing = 0;
  let bestClear = -Infinity;
  for (let k = 0; k < 72; k++) {
    const a = (k / 72) * Math.PI * 2;
    let clear = Infinity;
    for (const b of blockers) {
      const rx = b.pos.x - me.pos.x;
      const rz = b.pos.z - me.pos.z;
      const along = rx * Math.cos(a) + rz * Math.sin(a);
      if (along < -60 || along > 420) continue;
      clear = Math.min(clear, Math.abs(-rx * Math.sin(a) + rz * Math.cos(a)) - (b.radius || 0));
    }
    if (clear > bestClear) { bestClear = clear; bearing = a; }
  }
  const spot = { x: me.pos.x + Math.cos(bearing) * 200, z: me.pos.z + Math.sin(bearing) * 200 };
  const spec = makeEnemySpawnSpec('wasp_swarmer', undefined, spot, { startedTick: state.tick });
  spec.data = spec.data || {};
  spec.data.missionPinned = true;
  spec.flags = { ...(spec.flags || {}), missionPinned: true };
  const enemy = simHost.runtime.spawn(spec);
  assert.notEqual(enemy.team, me.team, 'the raider flies for the other side');
  const tally = watchPlayerCombat(state, bus);
  t.after(() => tally.dispose());
  for (let i = 0; i < 15 * 60 && enemy.alive !== false; i++) {
    me.hull = me.hullMax; // the pilot is not under test; only the guns are
    await frame(simHost, bridge, { fire: true, aim: { x: enemy.pos.x, z: enemy.pos.z } });
  }
  const detail = `damage by weapon ${JSON.stringify(tally.byWeapon)}, raider hull ${enemy.hull}/${enemy.hullMax} shield ${enemy.shield}`;
  assert.ok(tally.damaged.has(enemy.id), `the starter gun's rounds damage the raider: ${detail}`);
  assert.equal(enemy.alive, false, `the raider dies under the starter gun: ${detail}`);
  assert.ok(tally.victims.has(enemy.id), `the kill is credited to the player: ${detail}`);
});

// The Foundry's bridge crane carries a billet down its rail beside the start pocket every round and
// hangs it at its clearance, above the ships' plane, before the latch trips. Rounds fly under a
// clamped load: a pilot under (or firing across) the crane's rail must still hit the pack.
// (12-13: every round the pilot fired from under the hanging billet ended on it for its whole hold.)
test('Swarm, the Foundry: rounds fired from under the crane\'s hanging billet fly on and hit the pack', { timeout: 180_000 }, async (t) => {
  const { placeEntity } = await import('../src/sim/runtime/simScenarioDriver.js');
  const setup = crucibleSetupFor({ starterId: 'ricochet_runner', arenaId: 'helios_core', ruleset: 'swarm', seed: 73311, startWave: 12 });
  const launch = crucibleLaunchConfig(setup.value, 'swarm', { openArmoryBeforeRound1: false });
  const simHost = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } } });
  t.after(() => simHost.dispose());
  await simHost.enterFlight({ steps: 0 });
  const rt = hostFacade(simHost);
  const { state, bus } = rt;
  const bridge = new BotInputBridge(rt);
  const clamped = () => state.entityList.find((e) => e.alive && e.data?.roomKind === 'billet' && e.data.craneHeld === true);
  // Wait for the trolley to bring a billet to the drop (it hangs there for the crane's hold).
  let billet = null;
  let clampedFor = 0;
  for (let i = 0; i < 20 * 60 && clampedFor < 150; i++) {
    state.entities.get(state.playerId).hull = state.entities.get(state.playerId).hullMax;
    await frame(simHost, bridge, { fire: false, aim: null });
    const b = clamped();
    if (b && b === billet) clampedFor++;
    else { billet = b || null; clampedFor = 0; }
  }
  assert.ok(billet, 'the crane hangs a billet over its drop');
  const me = state.entities.get(state.playerId);
  placeEntity(me, billet.pos.x + 12, billet.pos.z, 0);
  const tally = watchPlayerCombat(state, bus);
  t.after(() => tally.dispose());
  let onBillet = 0;
  let clearOfBillet = 0;
  bus.on('projectile:hit', (p) => {
    if (p && p.ownerId === state.playerId && p.targetId === billet.id && billet.data.craneHeld === true) onBillet++;
  });
  let heldFrames = 0;
  for (let i = 0; i < 8 * 60; i++) {
    const self = state.entities.get(state.playerId);
    self.hull = self.hullMax;
    const { best } = nearestHostile(state);
    await frame(simHost, bridge, { fire: !!best, aim: best ? { x: best.pos.x, z: best.pos.z } : null });
    if (billet.data.craneHeld !== true) continue;
    heldFrames++;
    for (const e of state.entityList) {
      if (e.alive && e.type === 'projectile' && e.ownerId === state.playerId
        && Math.hypot(e.pos.x - billet.pos.x, e.pos.z - billet.pos.z) > (billet.radius || 0) + 30) { clearOfBillet++; break; }
    }
  }
  assert.ok(heldFrames >= 30, `the pilot fires under the clamped billet for a while (${heldFrames} frames)`);
  assert.equal(onBillet, 0, 'no round ends on a billet hanging above the ships\' plane');
  assert.ok(clearOfBillet > 0, 'the pilot\'s rounds fly out from under the hanging billet');
  assert.ok(tally.playerDamage > 0, `and reach the pack: damage by weapon ${JSON.stringify(tally.byWeapon)}`);
});

test('changing zoom quick press vs held fire, passive UI under pointer in both modes, occluder cover, and target death/reuse confirmation', async (t) => {
  const { createSimulation, SIM_DT } = await import('../src/core/sim.js');
  const { physics } = await import('../src/core/physics.js');
  const { input: inputSys } = await import('../src/systems/input.js');
  const { autoTargetAssist } = await import('../src/systems/autoTargetAssist.js');
  const { weapons } = await import('../src/systems/weapons.js');
  const { combat } = await import('../src/systems/combat.js');
  const { makeShipEntitySpec, fittingsFromDefaultModules } = await import('../src/systems/ships.js');
  const { NEW_GAME } = await import('../src/data/newGameDefaults.js');
  const { SWARM_RULESET } = await import('../src/data/swarmRuleset.js');
  const { flightMouseDownDescriptor, flightMouseUpDescriptor, flightPointerDescriptor, flightKeyDownDescriptor } = await import('../src/core/inputCapture.js');
  const { isPointerControlTarget } = await import('../src/data/inputCapturePredicates.js');
  const { occupantGenerationOf } = await import('../src/core/entity.js');
  const { modelTruthShotOrigin } = await import('../src/data/modelTruth.js');
  const { projectHudContact } = await import('../src/ui/targetPanel.js');
  const { createTargetTruth, projectTargetTruth } = await import('../src/combat/targetTruth.js');

  const sim = createSimulation({ seed: 4242, systems: [inputSys, autoTargetAssist, weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, pos: { x: 0, z: 0 }, rot: 0,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
  }));
  state.playerId = player.id;
  const gun = player.data.weapons.find((w) => w.defId === 'wpn_pulse_laser_s');
  gun.projSpeed = 1200;
  gun.spreadDeg = 0;
  player.data.weapons = [gun];

  const controls = registry.get('input');
  const assist = registry.get('autoTargetAssist');
  const wpn = registry.get('weapons');
  const phys = registry.get('physics');
  const cmbt = registry.get('combat');
  const sweepCtx = {
    fixedDt: SIM_DT, _frameOrigin: { x: 0, z: 0 },
    world: { integrationParameters: { numSolverIterations: 4 } },
  };
  const step = () => {
    state.tick += 1;
    state.simTime += SIM_DT;
    controls.update(SIM_DT, state);
    assist.update(SIM_DT, state);
    wpn.update(SIM_DT, state);
    for (const e of state.entityList) {
      if (e.alive && e.type === 'ship' && e.vel && (e.vel.x || e.vel.z)) {
        e.pos.x += e.vel.x * SIM_DT;
        e.pos.z += e.vel.z * SIM_DT;
      }
    }
    phys._integrateProjectiles(state, sweepCtx, 1);
    phys.sweepProjectiles(SIM_DT, state);
    cmbt.update(SIM_DT, state);
  };

  // Passive HUD plate vs real interactive control, exercised in both Adventure and Swarm state shapes.
  const passiveHudPlate = { closest: (sel) => (sel === '#hud' || sel === '#ui-root' ? passiveHudPlate : null) };
  const realHudButton = { closest: (sel) => (sel.includes('button') || sel === '#hud' || sel === '#ui-root' ? realHudButton : null) };
  assert.equal(isPointerControlTarget(passiveHudPlate), false, 'passive HUD plate is transparent to aim/fire');
  assert.equal(isPointerControlTarget(realHudButton), true, 'real HUD button keeps its click');

  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const mouseDown = (ev, captureWorld) => {
    const full = { type: 'mousedown', button: 0, ...ev };
    const ptr = flightPointerDescriptor(full, canvas, state, captureWorld);
    return flightMouseDownDescriptor(full, canvas, ptr, state, captureWorld ? () => captureWorld(full.clientX, full.clientY, true) : null);
  };
  const mouseUp = (ev, aimSample) => flightMouseUpDescriptor({ type: 'mouseup', button: 0, ...ev }, aimSample);

  for (const modeLabel of ['adventure', 'swarm']) {
    state.run = modeLabel === 'swarm'
      ? { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 }
      : { kind: 'adventure', phase: 'idle' };
    // Interactive button click never fires.
    const beforeBtnCount = state.entityIndex.projectiles.length;
    const btnDesc = mouseDown({ target: realHudButton, clientX: 640, clientY: 360, timeStamp: 100 }, () => ({ x: 200, z: 0, active: true }));
    assert.equal(btnDesc.uiCommand, true, `${modeLabel}: interactive button sets uiCommand`);
    controls.ingestLaneDomEvent(btnDesc);
    step();
    controls.ingestLaneDomEvent(mouseUp({ target: realHudButton, clientX: 640, clientY: 360 }));
    assert.equal(state.entityIndex.projectiles.length, beforeBtnCount, `${modeLabel}: clicking interactive button fires zero shots`);

    // Quick press at zoom Z1 (press world P1) followed by release at zoom Z2 (world P2) in same batch:
    // shot leaves toward P1 (the press-time displayed world point), even over a passive HUD plate.
    gun._cooldown = 0;
    const p1 = { x: 220, z: 120, active: true };
    const p2 = { x: 220, z: -180, active: true };
    const downOverPassive = mouseDown({ target: passiveHudPlate, clientX: 700, clientY: 300, timeStamp: 200 }, () => p1);
    assert.equal(downOverPassive.uiCommand, false, `${modeLabel}: passive HUD plate never blocks fire`);
    const upAfterZoom = mouseUp({ target: passiveHudPlate, clientX: 700, clientY: 300 }, () => p2);
    controls.ingestLaneDomEvent(downOverPassive);
    controls.ingestLaneDomEvent(upAfterZoom);
    const muzzle = modelTruthShotOrigin(player, gun);
    const beforeIds = new Set(state.entityIndex.projectiles.map((b) => b.id));
    step();
    const quickBolt = state.entityIndex.projectiles.find((b) => !beforeIds.has(b.id));
    assert.ok(quickBolt, `${modeLabel}: quick press over passive HUD plate fires a bolt`);
    const shotAngle = Math.atan2(quickBolt.vel.z, quickBolt.vel.x);
    const wantP1 = Math.atan2(p1.z - muzzle.z, p1.x - muzzle.x);
    assert.ok(Math.abs(shotAngle - wantP1) < 0.08, `${modeLabel}: quick press aims at press-time zoom point P1, not post-zoom P2`);
    step(); // drain the quick-press mouseup edge before beginning the separate held-fire sequence

    // Held fire while zoom shifts cursor projection from P1 -> P2: later shots track P2.
    gun._cooldown = 0;
    controls.ingestLaneDomEvent(mouseDown({ target: passiveHudPlate, clientX: 700, clientY: 300, timeStamp: 300 }, () => p1));
    step();
    // Zoom changes while button stays held -> new presented cursorProjection lands at P2.
    controls.ingestLaneDomEvent({ type: 'cursorProjection', x: p2.x, z: p2.z });
    gun._cooldown = 0;
    const heldBeforeIds = new Set(state.entityIndex.projectiles.map((b) => b.id));
    step();
    const heldBolt = state.entityIndex.projectiles.find((b) => !heldBeforeIds.has(b.id));
    assert.ok(heldBolt, `${modeLabel}: held fire spawns subsequent bolt`);
    const heldAngle = Math.atan2(heldBolt.vel.z, heldBolt.vel.x);
    const wantP2 = Math.atan2(p2.z - muzzle.z, p2.x - muzzle.x);
    assert.ok(Math.abs(heldAngle - wantP2) < 0.08, `${modeLabel}: held fire follows updated zoom projection P2`);
    controls.ingestLaneDomEvent(mouseUp({ target: passiveHudPlate, clientX: 700, clientY: 300 }));
    step();
  }

  // Clear stray bolts before obstruction + moving-target confirmation test.
  for (const b of [...state.entityIndex.projectiles]) b.alive = false;
  step();

  // Moving enemy beside an occluder: cover blocks obstructed shots (zero phantom confirmation on enemy),
  // clear shot hits and emits accepted combat:damage carrying exact occupantGeneration.
  const cover = sim.spawn({
    type: 'asteroid', team: null, alive: true, pos: { x: 110, z: 0 }, vel: { x: 0, z: 0 },
    radius: 34, mass: 10000, collides: true, physicsBody: { dynamic: false, radius: 34 }, data: {},
  });
  const enemy = sim.spawn({
    type: 'ship', team: 1, alive: true, pos: { x: 240, z: 0 }, vel: { x: 0, z: 0 },
    radius: 12, hull: 120, hullMax: 120, shield: 0, shieldMax: 0, collides: true,
    data: { ai: { archetype: 'pirate' }, combat: {}, intent: {}, callsign: 'Raider-Cover' },
  });
  const enemyGen = occupantGenerationOf(enemy);
  const damageReceipts = [];
  const hitReceipts = [];
  bus.on('combat:damage', (p) => damageReceipts.push({ ...p }));
  bus.on('projectile:hit', (p) => hitReceipts.push({ ...p }));

  // 1) Obstructed shot: enemy behind cover receives ZERO damage confirmation.
  gun._cooldown = 0;
  controls.ingestLaneDomEvent(mouseDown({ target: passiveHudPlate, clientX: 800, clientY: 360, timeStamp: 400 },
    () => ({ x: enemy.pos.x, z: enemy.pos.z, active: true })));
  controls.ingestLaneDomEvent(mouseUp({ target: passiveHudPlate, clientX: 800, clientY: 360 }));
  for (let i = 0; i < 14; i++) step();
  assert.ok(hitReceipts.some((h) => h.targetId === cover.id), 'obstructed shot contacts the occluder');
  assert.equal(damageReceipts.filter((d) => d.targetId === enemy.id).length, 0, 'occluded enemy gets zero phantom damage confirmation');
  assert.equal(enemy.hull, 120, 'occluded enemy hull is untouched');

  // 2) Move enemy out beside the occluder and give it lateral velocity; Tab-lock and verify aim,
  //    target bracket projection, and fired shot agree before any settling animation.
  enemy.pos.x = 210; enemy.pos.z = 110;
  enemy.vel.x = 0; enemy.vel.z = 55;
  gun._cooldown = 0;
  controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'Tab', key: 'Tab', timeStamp: 500 }));
  controls.ingestLaneDomEvent(mouseDown({ target: passiveHudPlate, clientX: 800, clientY: 200, timeStamp: 501 },
    () => ({ x: -200, z: -200, active: true })));
  controls.ingestLaneDomEvent(mouseUp({ target: passiveHudPlate, clientX: 800, clientY: 200 }));
  const preShotIds = new Set(state.entityIndex.projectiles.map((b) => b.id));
  step();
  const clearBolt = state.entityIndex.projectiles.find((b) => !preShotIds.has(b.id));
  assert.ok(clearBolt, 'clear shot launches against moving locked enemy');
  const hudContact = projectHudContact(state, projectTargetTruth(state, createTargetTruth()), {});
  assert.equal(state.player.targetId, enemy.id);
  assert.equal(state.player.gunTargetId, enemy.id);
  assert.equal(hudContact.subjectId, enemy.id);
  assert.equal(hudContact.subjectGeneration, enemyGen);
  assert.equal(state.player.aimLead.targetId, enemy.id);
  assert.equal(state.player.aimLead.targetGeneration, enemyGen);
  assert.equal(state.player.aimLead.valid, true);
  // Check the bolt's flight line agrees with the published aimLead point immediately (before any animation).
  const boltMuzzle = modelTruthShotOrigin(player, gun);
  const boltDir = Math.atan2(clearBolt.vel.z, clearBolt.vel.x);
  const leadDir = Math.atan2(state.player.aimLead.aimZ - boltMuzzle.z, state.player.aimLead.aimX - boltMuzzle.x);
  assert.ok(Math.abs(boltDir - leadDir) < 0.08, `fired shot (${boltDir.toFixed(3)}) agrees with published aimLead (${leadDir.toFixed(3)})`);

  for (let i = 0; i < 20 && damageReceipts.filter((d) => d.targetId === enemy.id).length === 0; i++) step();
  const enemyDmg = damageReceipts.filter((d) => d.targetId === enemy.id && d.applied > 0);
  assert.ok(enemyDmg.length >= 1, 'clear shot hits moving enemy and emits accepted combat:damage');
  assert.equal(enemyDmg[0].targetGeneration, enemyGen, 'accepted combat:damage stamps exact victim occupantGeneration');
  assert.ok(enemy.hull < 120, 'actual hull damage matches accepted confirmation');

  // 3) Target death & id replacement: stale targetGeneration damage is rejected with zero confirmation on heir.
  const heir = {
    id: enemy.id, type: 'ship', team: 1, alive: true, pos: { x: 210, z: 110 }, vel: { x: 0, z: 0 },
    radius: 12, hull: 120, hullMax: 120, shield: 0, shieldMax: 0, collides: true,
    data: { ai: { archetype: 'pirate' }, combat: {}, intent: {}, callsign: 'Heir' },
  };
  Object.defineProperty(heir, 'occupantGeneration', { value: enemyGen + 99, writable: true, configurable: true, enumerable: false });
  state.entities.set(enemy.id, heir);
  const eIdx = state.entityList.indexOf(enemy);
  if (eIdx >= 0) state.entityList[eIdx] = heir;
  const dmgBeforeHeir = damageReceipts.length;
  const staleRes = sim.helpers.routeCombatDamage({
    attackerId: player.id,
    targetId: heir.id,
    targetGeneration: enemyGen,
    packet: { channels: { kinetic: 50 }, flags: {} },
    origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' },
  });
  assert.equal(staleRes.ok, false, 'stale targetGeneration damage is rejected');
  assert.equal(staleRes.reason, 'target_replaced');
  assert.equal(heir.hull, 120, 'replacement hull takes zero damage from stale hit');
  assert.equal(damageReceipts.length, dmgBeforeHeir, 'rejected stale hit emits zero combat:damage confirmation');
  step();
  assert.equal(state.player.targetId, null, 'lock releases on id replacement rather than following heir');
  assert.equal(state.player.gunTargetId, null, 'gunTargetId releases rather than following heir');
  assert.equal(state.player.aimLead.targetId, null, 'aimLead clears on id replacement');
});
