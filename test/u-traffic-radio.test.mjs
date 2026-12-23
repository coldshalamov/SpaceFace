// fh2-u-traffic-radio (fix round F): calm traffic radio in role, through the real paths.
//
// Producer under test is the REAL one: a real sector:enter in sector_helios_prime drives
// traffic's real spawn (pickRole over the sector role weights, aiSpec, identity stamping),
// the real traffic.update/_stepTrafficRadio keys lines through the bark director's admission
// gate (barkDirector._admitBark — mode tag, 600 s line memory, speaker gap, telegraph lull)
// onto the real voiceArbiter queue, and fight suppression is the director's shared sector
// predicate (barkSectorFightLive), not a local list or the 300 WU violence ring.
//
// Fight staging note (packet F allows one hand-set toggle): the hostile is spawned through
// the real sim spawn, then given the real combat-state fields the shared predicate reads
// (ai.fsm / combat.targetId / intent.fire on a live entity) — there is no cheap way to make
// the tactical AI stage a dogfight inside this focused systems list, and the predicate's
// inputs are exactly those fields.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { SECTORS } from '../src/data/sectors.js';
import { TRAFFIC_RADIO_REGISTER } from '../src/data/barks.js';
import { townRadioTownForSectorId, withTownSignOff } from '../src/data/townRadioVoice.js';
import { resolveBarkVoice } from '../src/audio/barkVoice.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { TOW_RADIO_LINES } from '../src/data/towRadio.js';
import { traffic, TRAFFIC_RADIO_ROLE_GAP_S } from '../src/systems/traffic.js';
import { barkDirector, POST_COMBAT_SILENCE_S } from '../src/systems/barkDirector.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';

const HELIOS = 'sector_helios_prime';
const RADIO_ROLES = ['hauler', 'courier', 'miner', 'patrol'];
const EXPECTED_VOICE_REGISTER = {
  hauler: 'faction_dmc', // working crew
  miner: 'faction_dmc', // working crew
  courier: 'faction_fulfillment', // quick clipped dispatcher
  patrol: 'faction_scn', // official
};

function boot() {
  const heliosDef = SECTORS.find((sector) => sector.id === HELIOS);
  assert.ok(heliosDef, 'helios sector def exists');
  const systems = [
    spawnBudget, voiceArbiter, barkDirector, traffic, cargo, economy, factions, heat,
    encounterDirector, npcJobsRuntime,
  ];
  const sim = createSimulation({ seed: 4242, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  sim.spawn({
    type: 'station', team: 2, pos: { x: 1280, z: -420 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_helios', name: 'Helios Station' },
  });
  sim.spawn({
    type: 'station', team: 2, pos: { x: -920, z: 1080 }, radius: 42, mass: 1e6,
    data: { stationId: 'station_coalition', name: 'Coalition Yard' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1200, z: -400 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.player.heat = 0;
  state.onboarding = { active: false, finished: true };

  const receipts = [];
  const queuedAtReceipt = new Map();
  bus.on('barkDirector:voice', (payload) => {
    if (!payload || payload.reason !== 'traffic-radio') return;
    receipts.push(payload);
    // Audible route proof, captured at receipt time: the arbiter queue holds this voiceId.
    const arbiter = sim.registry.get('voiceArbiter');
    const queue = arbiter && arbiter.queue;
    const ids = [
      ...(queue && queue.active ? [queue.active] : []),
      ...((queue && queue.pending) || []),
    ].map((entry) => entry.id);
    queuedAtReceipt.set(payload.voiceId, ids.includes(payload.voiceId));
  });

  bus.emit('sector:enter', { sectorId: HELIOS, sector: heliosDef });
  return { sim, state, bus, player, receipts, queuedAtReceipt };
}

function advance(sim, seconds) {
  sim.runTicks(Math.round(seconds * 60));
}

function freighterByRole(state, role) {
  const rec = (state.traffic.freighters || []).find((row) => row.role === role);
  return rec ? state.entities.get(rec.id) : null;
}

// fh2-d-radio-town-lines (fix round): automatic traffic radio near a live town
// station speaks that town's bank for the freighter's real role; away from one
// the generic role line stands. A town receipt names its town.
const HELIOS_TOWN = townRadioTownForSectorId(HELIOS);
function isHeliosTownLine(role, text) {
  return !!HELIOS_TOWN && HELIOS_TOWN.lines[role].some(
    (line) => line.text === text || withTownSignOff(line.text, HELIOS_TOWN.signOff) === text,
  );
}

test('real sector spawn: every radio role appears and speaks in role through admission onto the arbiter', () => {
  const h = boot();

  // The real spawn stamped every radio role (pickRole + identity), on live entities.
  const spawnedRoles = (h.state.traffic.freighters || []).map((row) => row.role);
  for (const role of RADIO_ROLES) {
    assert.ok(spawnedRoles.includes(role), `real spawn includes a ${role} (got: ${spawnedRoles.join(',')})`);
    const entity = freighterByRole(h.state, role);
    assert.ok(entity && entity.alive !== false, `${role} freighter is a live entity`);
    assert.equal(entity.data && entity.data.trafficRole, role, `${role} identity stamped by the spawn`);
  }

  // At the Helios berth the seam miner and the ambient courier are inside radio reach.
  advance(h.sim, 45);
  for (const role of ['miner', 'courier']) {
    const mine = h.receipts.filter((r) => r.register === role);
    assert.ok(mine.length >= 1, `${role} speaks while calm near the berth (receipts: ${h.receipts.length})`);
  }

  // The authored freight pocket (hauler + customs patrol) works the opening lane, a sector
  // away from the berth — fly the player to that pocket (staging only; ships are real).
  const hauler = freighterByRole(h.state, 'hauler');
  const patrol = freighterByRole(h.state, 'patrol');
  h.player.pos.x = (hauler.pos.x + patrol.pos.x) / 2;
  h.player.pos.z = (hauler.pos.z + patrol.pos.z) / 2;
  advance(h.sim, 25);
  for (const role of ['hauler', 'patrol']) {
    const mine = h.receipts.filter((r) => r.register === role);
    assert.ok(mine.length >= 1, `${role} speaks in the freight pocket (receipts: ${h.receipts.length})`);
  }

  // The ordinary route: no tuner touched. Freighters speaking within town
  // radio range of the live Helios station use the Helios bank for their real
  // role, named on the receipt; generic receipts carry no town.
  const townReceipts = h.receipts.filter((r) => r.townId);
  assert.ok(townReceipts.length >= 1,
    `automatic traffic radio reaches town voice without hand-tuning (town receipts: ${townReceipts.length})`);
  for (const receipt of townReceipts) {
    assert.equal(receipt.townId, 'helios');
    assert.ok(isHeliosTownLine(receipt.register, receipt.text),
      `${receipt.register} town line comes from the Helios ${receipt.register} bank: ${receipt.text}`);
  }

  // Every receipt: in-role line, role situation, per-role 30 s cap, arbiter queue id-match,
  // and no text repeats inside the director's ten-minute line memory (global, any speaker).
  for (const role of RADIO_ROLES) {
    const mine = h.receipts.filter((r) => r.register === role);
    for (let i = 0; i < mine.length; i++) {
      assert.ok(TRAFFIC_RADIO_REGISTER[role].includes(mine[i].text) || isHeliosTownLine(role, mine[i].text),
        `${role} line comes from its generic role set or the Helios town bank: ${mine[i].text}`);
      assert.equal(mine[i].situation, `${role}-hail`);
      assert.equal(h.queuedAtReceipt.get(mine[i].voiceId), true,
        `arbiter queue held ${mine[i].voiceId} at receipt time`);
      if (i > 0) {
        assert.ok(mine[i].t - mine[i - 1].t >= TRAFFIC_RADIO_ROLE_GAP_S,
          `${role} lines respect the ${TRAFFIC_RADIO_ROLE_GAP_S} s cap (${mine[i - 1].t} -> ${mine[i].t})`);
      }
    }
  }
  const byText = new Map();
  for (const r of h.receipts) {
    const prev = byText.get(r.text);
    if (prev != null) {
      assert.ok(r.t - prev >= 600, `line repeats inside ten minutes: ${r.text} (${prev} -> ${r.t})`);
    }
    byText.set(r.text, r.t);
  }
});

test('a live fight anywhere in the sector silences calm radio until the post-combat lull passes', () => {
  const h = boot();
  advance(h.sim, 20);
  assert.ok(h.receipts.some((r) => r.register === 'miner'), 'miner spoke while calm');

  // A hostile 3000 WU away — far outside any local ring — in a real attack state against
  // the player (the shared predicate reads fsm + target + fire intent on the live entity).
  const hostile = h.sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reach',
    pos: { x: h.player.pos.x + 3000, z: h.player.pos.z }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8,
    data: { ai: { fsm: 'attack', passive: false }, combat: { targetId: h.player.id }, intent: { fire: true } },
  });
  hostile.data.ai = { fsm: 'attack', passive: false };
  hostile.data.combat = { targetId: h.player.id };
  hostile.data.intent = { fire: true };

  const beforeFight = h.receipts.length;
  advance(h.sim, TRAFFIC_RADIO_ROLE_GAP_S + 10); // past the next due time, mid-fight
  assert.equal(h.receipts.length, beforeFight, 'no calm radio while a fight is live in the sector');

  // Standing down pursuing (pursue/surrender are fight states too) keeps the lane quiet.
  hostile.data.ai.fsm = 'pursue';
  advance(h.sim, TRAFFIC_RADIO_ROLE_GAP_S + 5);
  assert.equal(h.receipts.length, beforeFight, 'no calm radio while a hull pursues');

  hostile.data.ai.fsm = 'surrender';
  advance(h.sim, TRAFFIC_RADIO_ROLE_GAP_S + 5);
  assert.equal(h.receipts.length, beforeFight, 'no calm radio while a hull surrenders');

  // Fight over: the director's post-combat silence still holds the lane for its window…
  hostile.data.ai.fsm = 'cruise';
  hostile.data.combat = { targetId: null };
  hostile.data.intent = { fire: false };
  h.bus.emit('combat:outcome', {});
  advance(h.sim, POST_COMBAT_SILENCE_S - 3);
  assert.equal(h.receipts.length, beforeFight, 'post-combat lull still silences calm radio');

  // …and calm lines resume by themselves once it passes.
  advance(h.sim, POST_COMBAT_SILENCE_S + 15);
  assert.ok(h.receipts.length > beforeFight, 'calm radio resumes after the lull');
});

test('the same line cannot repeat inside the director ten-minute window', () => {
  const h = boot();
  advance(h.sim, 170); // miner holds station in reach; ~5 role slots, 5 lines per role
  const miner = h.receipts.filter((r) => r.register === 'miner');
  assert.ok(miner.length >= 3, `miner spoke repeatedly (${miner.length} lines)`);
  const texts = miner.map((r) => r.text);
  assert.equal(new Set(texts).size, texts.length,
    `no miner line repeats inside 600 s (got: ${texts.join(' | ')})`);
  // The admission ledger on the live state carries the traffic-radio admissions.
  const ledger = (h.state.barkDirectorRuntime && h.state.barkDirectorRuntime.voiceLedger) || [];
  const admitted = ledger.filter((row) => String(row.voiceId || '').startsWith('trafficRadio:'));
  assert.ok(admitted.length >= miner.length, 'director ledger records the traffic-radio admissions');
});

test('each role resolves to its own voice situation and register, not the scan fallback', () => {
  for (const role of RADIO_ROLES) {
    const resolved = resolveBarkVoice({
      factionId: 'faction_free', situation: `${role}-hail`, line: 'lane words',
    });
    assert.equal(resolved.situation, `${role}-hail`, `${role} keeps its own situation`);
    assert.equal(resolved.registerId, EXPECTED_VOICE_REGISTER[role],
      `${role} rides its role voice-parameter set`);
    assert.equal(resolved.factionId, 'faction_free', 'speaker faction still reports through');
  }
  const hauler = resolveBarkVoice({ factionId: 'faction_free', situation: 'hauler-hail', line: 'lane words' });
  const courier = resolveBarkVoice({ factionId: 'faction_free', situation: 'courier-hail', line: 'lane words' });
  assert.notEqual(hauler.registerId, courier.registerId, 'hauler and courier do not share a voice');
  assert.equal(resolveBarkVoice({ factionId: 'faction_free', situation: 'bogus-hail', line: 'x' }).situation,
    'scan', 'unknown situations still fall back to scan');
});

test('while the Rope holds a body, passing traffic remarks on the haul; let go and it stops', () => {
  const h = boot();
  const towLines = new Set(Object.values(TOW_RADIO_LINES).flat());
  const rock = h.sim.spawn({ type: 'asteroid', team: 2,
    pos: { x: h.player.pos.x + 30, z: h.player.pos.z }, radius: 8, mass: 400 });
  h.state.player.tether = { active: true, targetId: rock.id };
  advance(h.sim, 45);
  assert.ok(h.receipts.some((r) => towLines.has(r.text)), 'a tow remark reached the radio');
  h.state.player.tether.active = false;
  h.receipts.length = 0;
  advance(h.sim, 45);
  assert.ok(!h.receipts.some((r) => towLines.has(r.text)), 'no tow remark with nothing on the Rope');
});
