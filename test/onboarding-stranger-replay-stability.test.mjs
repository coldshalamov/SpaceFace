// Drive the public pilot twice through first latch, raid, and the aftermath.
// Each run initializes a fresh Rapier world to check in-process determinism.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEATS } from '../src/systems/onboarding.js';
import { withStrangerFlight } from './helpers/strangerFlight.mjs';

const SEED = Number(process.env.SPACEFACE_STRANGER_REPLAY_SEED) || 4242;
const CAP_S = Number(process.env.SPACEFACE_STRANGER_REPLAY_CAP_S) || 240;
const RAID_WINDOW_S = Number(process.env.SPACEFACE_STRANGER_REPLAY_RAID_WINDOW_S) || 150;
const VERBOSE = !!process.env.SPACEFACE_STRANGER_REPLAY_VERBOSE;

const round3 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : null);
const round1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);

const LINE_EVENTS = [
  'tether:attached', 'tether:latched', 'tether:released', 'tether:cut',
  'tether:cutPlayer', 'tether:broke', 'tether:broken', 'tether:nearBreak',
];

function runStrangerOpening(seed) {
  const milestones = [];   // firsthour:milestone — attach / momentumKill(cause)
  const lineEvents = [];   // the tether line's own lifecycle: attach → reel → release/cut/break
  const whipImpacts = [];  // tether:whipImpact — victim, relSpeed, rating (the tow/throw proof)
  const kills = [];        // entity:killed — victims and killers
  const rescueBeats = [];  // rescue:beat — swing done/fail funnel with reasons
  function observe(state, bus) {
    bus.on('firsthour:milestone', (p) => milestones.push({
      milestone: String(p && p.milestone),
      atS: round3(p && p.atS),
      cause: (p && p.cause) ?? null,
      rating: (p && p.rating) ?? null,
      beat: (p && p.beat) ?? null,
    }));
    for (const ev of LINE_EVENTS) {
      bus.on(ev, (p) => lineEvents.push({ ev, t: round3(state.simTime), targetId: (p && p.targetId) != null ? p.targetId : null }));
    }
    bus.on('tether:whipImpact', (p) => whipImpacts.push({
      t: round3(state.simTime), targetId: (p && p.targetId) ?? null, victimId: (p && p.victimId) ?? null,
      relSpeed: round1(p && p.relSpeed), rating: (p && p.rating) ?? null, severity: (p && p.severity) ?? null,
    }));
    bus.on('entity:killed', (p) => kills.push({ t: round3(state.simTime), id: p && p.id, killerId: (p && p.killerId) ?? null }));
    bus.on('rescue:beat', (p) => rescueBeats.push({
      beat: p && p.beat, result: p && p.result, atS: round3(p && p.atS),
      fails: (p && p.fails) ?? 0, reason: (p && p.reason) ?? null,
    }));
  }
  return withStrangerFlight(seed, observe, (state, _, step) => {
    const maxTicks = Math.round(CAP_S * 60);
    const startedTick = state.tick;
    let stopReason = 'cap';
    let settleTicks = -1;
    let raidStarted = -1;
    const raidWindowTicks = Math.round(RAID_WINDOW_S * 60);
    for (let i = 0; i < maxTicks; i++) {
      step();
      if (VERBOSE && (state.tick % 600) === 0) {
        const p = state.entities.get(state.playerId);
        const ob = state.onboarding || {};
        console.log(`  [run t=${Math.round(state.simTime)}] beat=${ob.currentBeat}/${BEATS[ob.currentBeat] ? BEATS[ob.currentBeat].key : '?'}`
          + ` resc=${ob.rescue ? ob.rescue.current : '-'} v=${p ? Math.round(Math.hypot(p.vel.x, p.vel.z)) : '?'}`
          + ` milestones=${milestones.map((m) => m.milestone).join('|') || 'none'}`);
      }
      for (const m of milestones) {
        if (m.atS != null && !m._logged && VERBOSE) { m._logged = true; console.log(`  [milestone] ${m.milestone} @${m.atS} ${m.cause || ''}`); }
      }

      const p = state.entities.get(state.playerId);
      if (!p || p.alive === false) { stopReason = 'player_dead'; break; }

      const ob = state.onboarding || {};
      // Current openings can go straight from first latch to the raider.
      // Use the live lesson's own settlement, including gun or withdrawal
      // outcomes, instead of waiting four minutes for an optional rescue.
      if (ob.raid?.active && raidStarted < 0) raidStarted = state.tick;
      if (ob.beatDoneAt?.raider != null && settleTicks < 0) settleTicks = 120;
      if (settleTicks >= 0) {
        settleTicks -= 1;
        if (settleTicks <= 0) { stopReason = 'resolved'; break; }
      }
      if (raidStarted >= 0 && settleTicks < 0 && state.tick - raidStarted >= raidWindowTicks) {
        stopReason = 'raid_window';
        break;
      }
    }

    // ── the outcome record (identical code + seed must reproduce it identically) ─────────────
    const ob = state.onboarding || {};
    const rescue = ob.rescue || {};
    const record = {
      seed, capS: CAP_S, raidWindowS: RAID_WINDOW_S,
      stop: { reason: stopReason, simTime: round3(state.simTime), ticksPlayed: state.tick - startedTick },
      attachAtS: (milestones.find((m) => m.milestone === 'attach') || {}).atS ?? null,
      milestones: milestones.map(({ milestone, atS, cause, rating, beat }) => ({ milestone, atS, cause, rating, beat })),
      lineEvents, whipImpacts, kills, rescueBeats,
      onboarding: {
        currentBeat: ob.currentBeat ?? null,
        beatKey: BEATS[ob.currentBeat] ? BEATS[ob.currentBeat].key : null,
        finished: !!ob.finished,
        beatDoneAtRaid: ob.beatDoneAt && ob.beatDoneAt.raider != null ? round3(ob.beatDoneAt.raider) : null,
        rescue: {
          current: rescue.current ?? null,
          completed: !!rescue.completed,
          swing: rescue.beats && rescue.beats.swing
            ? {
                state: rescue.beats.swing.state,
                doneAt: rescue.beats.swing.doneAt != null ? round3(rescue.beats.swing.doneAt) : null,
                fails: rescue.beats.swing.fails || 0,
              }
            : null,
          ids: rescue.ids ? { rock: rescue.ids.rock ?? null, derelict: rescue.ids.derelict ?? null } : null,
        },
        raidIds: ob.raid && ob.raid.ids
          ? { raider: ob.raid.ids.raider ?? null, throwRock: ob.raid.ids.throwRock ?? null }
          : null,
      },
      playerId: state.playerId,
    };
    return record;
  }, 60);
}

test('the raid replays identically across two fresh physics worlds', { timeout: 1_200_000 }, async t => {
  const a = await runStrangerOpening(SEED);
  const b = await runStrangerOpening(SEED);
  assert.notEqual(a.stop.reason, 'player_dead');
  assert.notEqual(b.stop.reason, 'player_dead');
  assert.deepEqual(b, a, 'same inputs must reproduce victims, timing and phases');
  t.diagnostic(JSON.stringify({ seed: SEED, stop: a.stop, milestones: a.milestones }));
});
