// Lost tell rules (audit rows 157, 159, 161-164, 167, 194): each transition speaks once,
// in its authored words, and a family with no line says nothing. Master numbers from
// master/test/swarm-brood-telegraph-emit.test.mjs and swarm-late-roster-band.test.mjs.
// Blood tells carry the kind row (E_TELL c); battle.js:701 attaches the family's authored
// {bark,line,cue} and suppresses swell tells for burrowing families, so verbatim text is
// asserted where that seam runs (163, 167 rig) and by kind at the table (157, 159, 194):
// the voice subscriber itself is covered in swarm-brood-voice.test.mjs (row 166).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { BROOD_FAMILIES } from '../../src/data/broodKinds.js';
import { swarmBroodLateFamily } from '../../src/data/swarmBroodLate.js';
import { survivalAnnounce, MAX_BROOD_TELEGRAPH_LINES_PER_WAVE } from '../../src/systems/survivalAnnounce.js';
import { newRoom, family, kindOf, DT, L } from './broodNew.mjs';

await preloadBattleCore();
const tellsOf = (r, slot = r.slots[0]) => r.said(L.E_TELL).filter((e) => e.slot === slot);

test('157 leecher: the latch speaks the drag the pilot now owns, once', () => {
  const r = newRoom('leecher', { at: [[60, 0]] });
  assert.ok(r.until(() => r.phase() === L.LATCHED, 8) < 8);
  assert.equal(tellsOf(r).length, 1, 'one tell at the latch');
  assert.equal(tellsOf(r)[0].c, kindOf('leecher'), 'the tell names the leecher (battle.js attaches its line)');
  assert.ok(family('leecher').telegraph.line);
  r.pilot.vx = 40; r.step(0.5);
  assert.equal(tellsOf(r).length, 1, 'riding the hull adds no chorus');
});

test('159 bellows: the first strike speaks the swell, the detonation adds nothing', () => {
  const r = newRoom('bellows', { at: [[300, 0]] });
  r.kill(L.C_SHOT); r.step(DT);
  assert.ok(r.alive(), 'the first hit only swells it');
  assert.equal(tellsOf(r).length, 1, 'the swell is the tell');
  assert.equal(tellsOf(r)[0].c, kindOf('bellows'));
  r.step(family('bellows').swellS + 1);
  assert.ok(!r.alive(), 'the fuse took it');
  assert.equal(tellsOf(r).length, 1, 'the burst itself stays silent');
});

test('161 hazard grip: the drift clings once per hold, and only while the drag bites', () => {
  const r = newRoom('spore_drift', { at: [[10, 0]] });
  r.step(1);
  assert.equal(tellsOf(r).length, 0, 'a still hull inside the haze is not a grip');
  r.pilot.vx = 40;
  assert.ok(r.until(() => tellsOf(r).length === 1, 3) < 3, 'the bite speaks');
  r.step(0.5); assert.ok(r.shoved() > 0, 'and the drag bites');
  r.step(1); assert.equal(tellsOf(r).length, 1, 'a held grip is still one tell');
  r.pilot.x = -300; r.step(0.5); // clear the radius: the hold lets go
  assert.equal(r.w.body.TOLD[r.slots[0]], 0, 'out of the haze the grip forgets');
  r.w.body.X[r.slots[0]] = 20; r.w.body.Z[r.slots[0]] = 0; r.pilot.x = 10; // a fresh drift blown back in (master moves the body)
  assert.ok(r.until(() => tellsOf(r).length === 2, 4) < 4, `a fresh hold speaks again (tells=${tellsOf(r).length} dist=${r.dist().toFixed(0)} told=${r.w.body.TOLD[r.slots[0]]})`);
});

test('162 undertow: the wake-drag speaks at the bite, once per hold', () => {
  const r = newRoom('undertow', { at: [[30, 0]] });
  r.pilot.vx = 40;
  assert.ok(r.until(() => tellsOf(r).length === 1, 4) < 4, 'the drag speaks as it lands');
  assert.equal(tellsOf(r)[0].c, kindOf('undertow')); 
  r.step(1); assert.ok(r.shoved() > 0, 'the wake drags');
  assert.equal(tellsOf(r).length, 1, 'the hold is one tell');
});

test('194 the debut tell fires through the lane machinery: the gloomcap telegraphs out of the rock', () => {
  const r = newRoom('gloomcap', { at: [[300, 0]], rocks: [[300, 0, 14]] });
  assert.equal(r.phase(), L.BURIED);
  r.step(0.5); assert.equal(tellsOf(r).length, 0, 'a far pilot hears nothing');
  r.pilot.x = 300; r.pilot.z = 20; // inside burst range (72)
  const t = r.until(() => tellsOf(r).length === 1, 3);
  assert.ok(t < 3, 'the eruption speaks');
  assert.equal(r.phase(), L.BURIED, 'the tell comes before the break-out');
  assert.equal(tellsOf(r)[0].c, kindOf('gloomcap'), 'battle.js attaches the gloomcap line verbatim');
  assert.ok(r.until(() => r.phase() !== L.BURIED, 3) >= family('gloomcap').windupS - 2 * DT, 'it waited its windup');
});

// ---- the battle rig for the seams battle.js owns (163, 164, 167): one shared host ----
let nextId = 100;
function rig() {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const hurts = [], helpers = { routeCombatDamage: (r) => hurts.push(r) };
  const registry = { get: (n) => (n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) };
  battle.init({ state, bus, helpers, registry });
  const heard = [];
  for (const name of ['swarm:broodTelegraph', 'alert']) bus.on(name, (p) => heard.push({ name, p }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows;
  const add = (kind, x, z) => { const t = rows.spawn(kind, x, z, null); step(); return t; };
  const put = (entity) => {
    const e = { id: nextId++, alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 40, data: {}, ...entity };
    state.entities.set(e.id, e); state.entityList.push(e);
    const lane = { payload: 'payloads', asteroid: 'asteroids', wreck: 'wrecks' }[e.type];
    if (lane) state.entityIndex[lane].push(e); else state.entityIndex.shipLike.push(e); return e;
  };
  const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);
  return { bus, state, run, player, helpers, rows, add, step, put, said, hurts };
}
const rockAt = (x, z, radius) => ({ type: 'asteroid', pos: { x, z }, radius, mass: 50,
  physicsBody: { schemaVersion: 1, dynamic: true, radius, mass: 50, material: 'rock' } });

test('163 a burrowing sweller does not speak twice: the gloomcap swell stays silent', () => {
  const r = rig();
  r.put(rockAt(300, 0, 14));
  const t = r.add('gloomcap', 300, 0);
  assert.equal(r.rows.phase(t), L.BURIED);
  r.player.pos.x = 300; r.player.pos.z = 20; r.step(5);
  const erupted = r.said('swarm:broodTelegraph').filter((p) => p.familyId === 'gloomcap');
  assert.equal(erupted.length, 1, 'the crack-out speaks once');
  assert.equal(erupted[0].line, swarmBroodLateFamily('gloomcap').telegraph.line, 'in its authored words');
  for (let k = 0; k < 300 && r.rows.phase(t) === L.BURIED; k++) r.step(); // it can be hit once it is up
  r.helpers.pack.wound(`light:${t.slot}:${t.gen}`, 9999, 1, 'direct'); r.step(3);
  assert.ok(r.rows.phase(t) >= 0, 'the fuse is lit and burning');
  assert.equal(r.said('swarm:broodTelegraph').filter((p) => p.familyId === 'gloomcap').length, 1,
    'the swell adds no second voice (battle.js keeps burrow swell silent)');
  r.step(Math.ceil((family('gloomcap').swellS + 1) / DT));
  assert.ok(r.rows.phase(t) < 0, 'and the fuse takes it');
});

test('164 a family whose def carries no authored line emits nothing', () => {
  const r = rig();
  const def = BROOD_FAMILIES.find((f) => f.id === 'spitter'), saved = def.telegraph;
  def.telegraph = null; // the same def object battle.js reads its line from (battle.js:57)
  try {
    const t = r.add('spitter', 180, 0);
    let wound = false;
    for (let n = 0; n < 600 && !wound; n++) { r.step(); wound = r.rows.phase(t) === L.WINDUP; }
    assert.ok(wound, 'the windup still arms');
    assert.equal(r.said('swarm:broodTelegraph').length, 0, 'no authored line, no tell reaches the floor');
  } finally { def.telegraph = saved; }
});

test('167 the real eruption reaches the floor once — every gloomcap in the rock, one line', () => {
  const r = rig();
  r.run.wave = 37;
  survivalAnnounce.init({ state: r.state, bus: r.bus, helpers: {} });
  try {
    r.put(rockAt(300, 0, 14));
    r.add('gloomcap', 300, 0); r.add('gloomcap', 306, 0); r.add('gloomcap', 294, 0);
    r.step(30);
    assert.equal(r.said('alert').length, 0, 'a far pilot hears no eruption');
    r.player.pos.x = 300; r.player.pos.z = 20; r.step(12);
    const alerts = r.said('alert');
    const gloom = alerts.filter((a) => a.key === 'brood-telegraph:gloomcap');
    assert.equal(gloom.length, 1, 'three erupting gloomcaps are one spoken line');
    assert.equal(gloom[0].text, swarmBroodLateFamily('gloomcap').telegraph.line, 'the authored eruption line verbatim');
    assert.ok(alerts.length <= MAX_BROOD_TELEGRAPH_LINES_PER_WAVE, 'inside the per-wave bound');
    assert.ok(r.said('swarm:broodTelegraph').some((p) => p.familyId === 'gloomcap'), 'the table really told three times');
  } finally { survivalAnnounce.destroy(); }
});
