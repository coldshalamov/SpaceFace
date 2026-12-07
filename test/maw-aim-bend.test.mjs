// R45-MAW-AIM — director rule 3: a throw aimed roughly at the Iron Maw's open jaw bends into it,
// whichever device aimed it. Stick/touch (and mouse) aim by bearing to the aim point, keyboard by
// the bound target, and a bind on the Maw hull itself always means the mouth. When the jaw closes
// the next tick resolves the original bind again.

import test from 'node:test';
import assert from 'node:assert/strict';

import { masslineThrow, mawBendDegFor } from '../src/systems/masslineThrow.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { captureEntitySelection } from '../src/ui/sim/stableSelection.js';
import { isolate, fixture, featureStub, tick } from './massline-cadence/support.mjs';
import { forecastCadenceWindow, solveCadenceRelease } from '../src/combat/masslineReleaseGeometry.js';

const DEG = Math.PI / 180;
const MOUTH = IRON_MAW.swarmMouth;

// W-2 2026-12-06: the Maw is a Swarm fight by its record, not by wave 5 (this one is wave 3).
// A Swarm Iron Maw whose jaw is held open by a Keelbreaker stun. The boss sits so its
// mouth (MOUTH.centerAhead along its nose) lands on (mouthX, mouthZ).
function mawWorld({ stake = 'contender', mouthX = 600, mouthZ = 0, bossRot = Math.PI, open = true } = {}) {
  const player = { id: 1, type: 'ship', alive: true, team: 'player', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6 };
  const payload = { id: 2, type: 'asteroid', alive: true, pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, data: { isChunk: true } };
  const boss = {
    id: 3, type: 'ship', alive: true, team: 'enemy', rot: bossRot, radius: 120,
    pos: { x: mouthX - Math.cos(bossRot) * MOUTH.centerAhead, z: mouthZ - Math.sin(bossRot) * MOUTH.centerAhead },
    vel: { x: 4, z: -3 }, data: { lootTableId: 'dreadnought_boss' },
  };
  const fight = { fightId: 'swarm:w3', mode: 'swarm', wave: 3, encounterId: IRON_MAW.id, bossId: boss.id, phase: 'approach', clock: 100,
    mawStunUntil: open ? 400 : 0, suspended: false, terminal: false, bossKilled: false };
  const entityList = [player, payload, boss];
  const state = {
    tick: 100, simTime: 100 / 60, mode: 'flight', playerId: player.id,
    entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    player: { targetId: null, tether: { active: true, targetId: payload.id } },
    input: { actions: {}, aimIntentActive: false, aimWorld: null },
    run: { kind: 'survival', phase: 'active', wave: 3, telemetry: { swarmStake: stake } },
    capitalBossEncounters: { fights: { 'swarm:w3': fight } },
    settings: { gameplay: {} },
  };
  const host = { ...masslineThrow };
  host.init({ state, bus: null });
  return { state, player, payload, boss, fight, host, runtime: { releaseTarget: null } };
}

function stickAt(w, deg, range = 300) {
  w.state.input.aimIntentActive = true;
  w.state.input.aimWorld = { x: Math.cos(deg * DEG) * range, z: Math.sin(deg * DEG) * range };
}
const resolve = (w) => w.host._resolveThrowAim(w.state, w.player, w.payload, w.runtime);
const atMouth = (aim, w) => {
  const mx = w.boss.pos.x + Math.cos(w.boss.rot) * MOUTH.centerAhead;
  const mz = w.boss.pos.z + Math.sin(w.boss.rot) * MOUTH.centerAhead;
  return aim && aim.entity === null && Math.abs(aim.target.pos.x - mx) < 1e-9
    && Math.abs(aim.target.pos.z - mz) < 1e-9 && aim.target.radius === MOUTH.radius;
};
function keyboardBindOnBoss(w) {
  // Boss broadside to the pilot and close in, so its hull centre is 17 degrees off the mouth:
  // only the "bound to the Maw" rule can turn this throw into the jaw on Standard.
  const stable = captureEntitySelection(w.boss);
  assert.ok(stable, 'the Maw hull takes a stable selection stamp');
  w.runtime.releaseTarget = { kind: 'entity', source: 'selection', targetId: w.boss.id, pos: null, radius: 0, stable };
  return w.runtime.releaseTarget;
}

test('bend window: Easy (Exhibition) is 20 degrees, every other stake 14', () => {
  assert.equal(mawBendDegFor({ run: { telemetry: { swarmStake: 'exhibition' } } }), 20);
  for (const stake of ['contender', 'veteran', 'ironbound']) {
    assert.equal(mawBendDegFor({ run: { telemetry: { swarmStake: stake } } }), 14, stake);
  }
});

test('stick aim 10 degrees off the open mouth at 300 WU bends into the mouth', () => {
  const w = mawWorld();
  stickAt(w, 10);
  const aim = resolve(w);
  assert.ok(atMouth(aim, w), 'the throw aims at the mouth');
  assert.deepEqual(aim.target.vel, w.boss.vel, 'the mouth leads with the boss');
  assert.equal(w.runtime.releaseTarget.source, 'maw-mouth', 'the cue reads the mouth as the release target');
  assert.equal(w.runtime.releaseTarget.targetId, null, 'a point target, never the hull centre');
});

test('stick aim 20 degrees off on Standard keeps its own point', () => {
  const w = mawWorld({ stake: 'contender' });
  stickAt(w, 20);
  const aim = resolve(w);
  assert.ok(!atMouth(aim, w));
  assert.equal(aim.entity, null);
  assert.ok(Math.abs(aim.target.pos.x - w.state.input.aimWorld.x) < 1e-9
    && Math.abs(aim.target.pos.z - w.state.input.aimWorld.z) < 1e-9, 'the stick point stands');
  assert.equal(w.runtime.releaseTarget.source, 'pointer');
});

test('stick aim 18 degrees off on Easy (Exhibition) bends into the mouth', () => {
  const w = mawWorld({ stake: 'exhibition' });
  stickAt(w, 18);
  assert.ok(atMouth(resolve(w), w));
});

test('keyboard with the Maw hull selected and the jaw open throws at the mouth; jaw closed resolves the hull', () => {
  const w = mawWorld({ mouthX: 150, mouthZ: 80, bossRot: -Math.PI / 2 });
  const bind = keyboardBindOnBoss(w);
  const hullOff = Math.abs(Math.atan2(w.boss.pos.z, w.boss.pos.x) - Math.atan2(80, 150)) / DEG;
  assert.ok(hullOff > 14, `hull centre is ${hullOff.toFixed(1)} degrees off the mouth`);
  assert.ok(atMouth(resolve(w), w), 'open jaw: the bound Maw means its mouth');
  // A second open tick stays on the mouth and still remembers the bind underneath.
  assert.ok(atMouth(resolve(w), w));
  w.fight.mawStunUntil = 0; // the jaw shuts
  const aim = resolve(w);
  assert.equal(aim.entity, w.boss, 'jaw closed: back to the hull');
  assert.equal(w.runtime.releaseTarget, bind, 'the original selection record, stable stamp intact');
});

test('a keyboard bind on another hull bends only when it lies within the window', () => {
  const w = mawWorld();
  const rock = { id: 4, type: 'asteroid', alive: true, pos: { x: 300 * Math.cos(25 * DEG), z: 300 * Math.sin(25 * DEG) },
    vel: { x: 0, z: 0 }, radius: 20 };
  w.state.entities.set(rock.id, rock); w.state.entityList.push(rock);
  w.runtime.releaseTarget = { kind: 'entity', source: 'selection', targetId: rock.id, pos: null, radius: 0 };
  assert.equal(resolve(w).entity, rock, '25 degrees off on Standard: the rock stands');
  rock.pos = { x: 300 * Math.cos(8 * DEG), z: 300 * Math.sin(8 * DEG) };
  assert.ok(atMouth(resolve(w), w), '8 degrees off: into the jaw');
});

test('no bind and no stick: the ship nose is the bearing', () => {
  const w = mawWorld();
  w.player.rot = 5 * DEG;
  assert.ok(atMouth(resolve(w), w));
  w.runtime.releaseTarget = null; w.player.rot = 40 * DEG;
  assert.equal(resolve(w), null);
});

test('the jaw only pulls inside 700 WU and only while it is open', () => {
  const far = mawWorld({ mouthX: 760 });
  stickAt(far, 0);
  assert.ok(!atMouth(resolve(far), far), 'out of range');
  const closed = mawWorld({ open: false });
  stickAt(closed, 0);
  assert.ok(!atMouth(resolve(closed), closed), 'closed jaw');
  const otherWave = mawWorld();
  otherWave.state.run.wave = 4;
  stickAt(otherWave, 0);
  assert.ok(atMouth(resolve(otherWave), otherWave), 'W-2 2026-12-06: the jaw pulls on any wave the Maw appears, because the fight record says so');
  const noMaw = mawWorld();
  noMaw.state.capitalBossEncounters.fights = {};
  stickAt(noMaw, 0);
  assert.ok(!atMouth(resolve(noMaw), noMaw), 'no live Maw fight, no jaw');
});

test('with the jaw shut the stick point and the keyboard bind stand as aimed', () => {
  const stick = mawWorld({ open: false });
  stickAt(stick, 10);
  const aim = resolve(stick);
  assert.equal(stick.runtime.releaseTarget.source, 'pointer');
  assert.ok(!atMouth(aim, stick), 'a shut jaw pulls nothing: the stick point, not the mouth');
  const keys = mawWorld({ mouthX: 150, mouthZ: 80, bossRot: -Math.PI / 2, open: false });
  const bind = keyboardBindOnBoss(keys);
  assert.equal(resolve(keys).entity, keys.boss, 'a shut jaw: the bound hull');
  assert.equal(keys.runtime.releaseTarget, bind);
});

// The mouth rides a moving boss. A press held as a promise must not be cancelled or thrown off
// solution just because the mouth point moved one tick later.
test('a held press on the moving mouth survives the Maw\'s own motion', async () => {
  const { masslineThrow: isolated } = await isolate('src/systems/masslineThrow.js', {
    '../data/featureFlags.js': featureStub,
    '../core/spatialQuery.js': { queryNearbyEntities: (_s, _p, _r, _scratch, entities) => entities },
  });
  const f = fixture();
  f.state.settings.gameplay.masslineReleaseAssist = 'snap';
  // The victim is the selected keyboard target; the Maw's mouth sits on it, so the keyboard
  // bearing is the mouth bearing and the throw bends to the jaw.
  const boss = { id: 'maw', type: 'ship', alive: true, team: 'enemy', rot: 0, radius: 60,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { lootTableId: 'dreadnought_boss' } };
  const placeBoss = () => { boss.pos.x = f.victim.pos.x - MOUTH.centerAhead; boss.pos.z = f.victim.pos.z; };
  f.state.entities.set(boss.id, boss); f.state.entityList.push(boss);
  f.state.run = { kind: 'survival', phase: 'active', wave: 3, telemetry: { swarmStake: 'exhibition' } };
  f.state.capitalBossEncounters = { fights: { 'swarm:w3': { fightId: 'swarm:w3', mode: 'swarm', wave: 3, encounterId: IRON_MAW.id, bossId: boss.id,
    phase: 'approach', clock: 100, mawStunUntil: 100000 } } };
  // Find a real release window 30-66 ticks ahead against the mouth-sized target.
  let ahead = null;
  for (let x = 40; x > -120 && ahead == null; x -= 0.1) {
    f.victim.pos.x = x;
    const mouth = { pos: { x, z: f.victim.pos.z }, vel: { x: 0, z: 0 }, radius: MOUTH.radius };
    const now = solveCadenceRelease(f.payload, mouth);
    const win = forecastCadenceWindow(f.player, f.payload, mouth, { restLength: 100 });
    if (!now.onSolution && win.reliable && win.enterS > 0) {
      const t = Math.round(win.enterS * 60);
      if (t >= 30 && t <= 66) ahead = t;
    }
  }
  assert.ok(ahead != null, 'a real window 30-66 ticks ahead of the mouth exists');
  placeBoss();
  const host = { ...isolated }; host.init(f);
  const step = () => host.update(1 / 60, f.state);
  step();
  assert.equal(f.state.massline2.throw.releaseTarget.source, 'maw-mouth', 'the selected hull in line with the jaw bends to it');
  f.state.input.actions.throwTap = true; step(); f.state.input.actions.throwTap = false;
  assert.ok(host._pendingSnap, 'the Easy press is held as a promise on the mouth');
  assert.equal(f.bus.count('massline:throw'), 0);
  boss.vel.x = 6; // the Maw drifts: its mouth point moves every tick
  for (let i = 0; i < 6; i++) {
    boss.pos.x += boss.vel.x / 60;
    tick(f); step();
    assert.equal(f.state.massline2.throw.releaseTarget.source, 'maw-mouth');
  }
  assert.equal(f.bus.count('massline:releaseCancelled'), 0, 'the moving mouth never cancels the press');
  assert.equal(f.bus.count('massline:throw'), 0, 'nor throws it off solution early');
  assert.ok(host._pendingSnap, 'the promise still waits for its window');
});
