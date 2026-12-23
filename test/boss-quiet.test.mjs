// CONTENT-BOSS-QUIET: Kiln's boss lines live in the one line bank; in Swarm a boss fight is
// quiet (no voice.say, no toast from voice commands or wing barks), while Adventure bosses
// still speak. The capitalBoss:<type> facts still fire either way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { combat } from '../src/systems/combat.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { KILN_BOSS_EVENT_LINES } from '../src/data/barks.js';

const DT = 1 / 60;

test('every banked Kiln boss line is eight words or fewer and names no wave, line, arena or level', () => {
  for (const [boss, moments] of Object.entries(KILN_BOSS_EVENT_LINES)) {
    assert.ok(Object.isFrozen(moments), `${boss} lines are frozen`);
    for (const [moment, text] of Object.entries(moments)) {
      assert.ok(text.trim().split(/\s+/).length <= 8, `${boss}.${moment} is eight words or fewer: ${text}`);
      assert.equal(/\b(waves?|lines?|arena|level)\b/i.test(text), false, `${boss}.${moment} names no banned word: ${text}`);
    }
  }
});

function fight(t, mode) {
  const sim = createSimulation({ seed: 42, systems: [combat] });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  state.run = {
    ...createRunState({ kind: mode === 'swarm' ? 'survival' : 'adventure', ruleset: mode === 'swarm' ? 'swarm' : null, seed: 42 }),
    phase: 'active', arenaId: 'helios_core', wave: 5,
  };
  const ship = (team, x, z) => sim.spawn({ type: 'ship', team, hull: 680, hullMax: 680, shield: 0,
    radius: team ? 28 : 5, mass: 100, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, data: {} });
  const player = ship(0, 30, 155), boss = ship(1, 0, 0);
  state.playerId = player.id;
  noteSwarmPilotAction(state);
  const said = [], toasts = [], facts = [];
  helpers.voice = { say(payload) { said.push(payload); } };
  bus.on('toast', p => toasts.push(p));
  bus.on('capitalBoss:voice', p => facts.push(p));
  bus.on('capitalBoss:wingRequested', p => facts.push(p));
  if (mode === 'adventure') {
    state.missions = { active: [{ id: 'adv:maw', status: 'active', destSectorId: 'helios_core' }] };
    state.world = { ...(state.world || {}), currentSectorId: 'helios_core' };
  }
  const owner = createProductionCapitalBossEncounters();
  owner.init({ state, bus, helpers, registry: sim.registry });
  t.after(() => { owner.destroy(); sim.dispose(); });
  const fightId = mode === 'swarm' ? 'swarm:w5' : 'adv:maw';
  bus.emit('capitalBoss:start', { fightId, mode, wave: 5, bossId: boss.id, targetId: player.id,
    encounterId: 'capital_boss_hulk' });
  const record = () => state.capitalBossEncounters.fights[fightId];
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; owner.update(DT); } };
  return { state, boss, record, tick, said, toasts, facts };
}

test('a Swarm Maw fight\'s voice command produces no voice.say and no toast, but the fact still fires', t => {
  const h = fight(t, 'swarm');
  for (let i = 0; i < 900 && !(h.record()?.actIndex >= 0); i++) h.tick(1);
  assert.ok(h.record().actIndex >= 0, 'the swarm fight is live');
  assert.ok(h.facts.some(p => p.text === 'IRON MAW: Hold your course. I only need one bearing.'),
    'the intro voice fact still fires');
  assert.equal(h.said.length, 0, 'no voice.say in Swarm');
  assert.equal(h.toasts.length, 0, 'no toast in Swarm');
  // An act bark in Swarm is quiet too: push the hull under act II and run its transition.
  const before = h.said.length;
  h.boss.hull = Math.floor(h.boss.hullMax * 0.5);
  h.tick(10);
  assert.equal(h.record().actIndex, 1, 'act II entered');
  assert.equal(h.said.length, before, 'the act bark stays quiet in Swarm');
  assert.equal(h.toasts.some(p => /IRON MAW:/.test(p.text || '')), false, 'no boss line reaches a toast in Swarm');
});

test('the same voice command outside Swarm still says its line, and the Adventure wing bark speaks', t => {
  const h = fight(t, 'adventure');
  for (let i = 0; i < 900 && !(h.record()?.actIndex >= 0); i++) h.tick(1);
  assert.ok(h.record().actIndex >= 0, 'the adventure fight is live');
  assert.ok(h.said.some(p => p.text === 'IRON MAW: Hold your course. I only need one bearing.'),
    'Adventure still says the intro line');
  h.boss.hull = Math.floor(h.boss.hullMax * 0.5);
  for (let i = 0; i < 900 && !(h.record().actIndex >= 1); i++) h.tick(1);
  assert.equal(h.record().actIndex, 1, 'act II entered');
  h.tick(10);
  assert.ok(h.facts.some(p => p.wing?.id === 'maw_screen'),
    'the Adventure wing is still called (its bark rides the wing spawn outside Swarm)');
});
