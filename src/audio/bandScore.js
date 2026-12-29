// WHAT THE BAND IS TOLD. This reads the game (which screen, which round, how much is on the line,
// how close the end is) and hands band.js the facts; the big moments go straight to it.
// `rt._pitPhase` is the run as the ear knows it: null outside Swarm, then round, boss or run_over.

import { createBand, DROP_AT_COUNT } from './band.js';
import { ARRIVAL_S, STATE_HOLD_S } from './scoreDirector.js';
import { scoreSheetFor } from './scoreStems.js';
import { readSpin } from './spinPhaser.js';
import { keyCaptionOn } from './recipeCaptions.js';
import { PIT_HOME, PLACE_SCORES, pitPlace, pitRoomIdentity } from '../data/scoreSheet.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';

const WIND_SHARE = 0.35;
const WIND_SECONDS = 20;
const LEVEL_GAP_S = 1.2;
const DROP_HULL_FLOOR = 0.25;

/** How tight the spring is as a round runs out, 0..1. */
export function roundWind(p) {
  if (!p) return 0;
  if (Number.isFinite(p.remaining) && p.total > 0) {
    if (p.remaining <= 0) return 0;
    if (p.total < 4) return 0;
    const share = Math.max(0, 1 - p.remaining / p.total / WIND_SHARE);
    return p.remaining <= 3 ? Math.max(share, 1 - (p.remaining - 1) * 0.12) : share;
  }
  if (Number.isFinite(p.remainingTicks) && p.durationTicks > 0) {
    const left = p.remainingTicks / 60;
    return left > 0 ? Math.max(0, 1 - left / WIND_SECONDS) : 0;
  }
  return 0;
}

/** The scene the band is playing under, from the screen on top, the run, and the road. */
export function bandScene(screen, rt, now = 0) {
  if (screen === 'mainMenu' || screen === 'newGame') return 'title';
  if (screen === 'crucible') return 'door';
  if (screen === 'crucibleResults' || rt._pitPhase === 'run_over') return 'over';
  if (rt._pitPhase === 'boss') return 'boss';
  if (rt._pitPhase) return rt._pitRound?.cleared ? 'breath' : 'round';
  if (rt.musicState === 'docked') return 'dock';
  if (rt.musicState === 'combat') return rt._themeMatrix?.state === 'boss' ? 'boss' : 'fight';
  if (rt.musicState === 'tense') return 'threat';
  const frame = rt.bandBed?.scoreFrame;
  const phase = frame?.phase;
  // A confirmed clear releases the combat latch immediately. Don't open the travel lead
  // during the room director's short debounce on the way to the aftermath.
  if (phase === 'aftermath' || frame?.pendingPhase === 'aftermath') return 'aftermath';
  if (now < rt._scoreDiscoveryUntil) return 'discovery';
  if (now < rt._scoreWorkUntil) return 'work';
  if (phase === 'arrival' || now < rt._scoreArrivalUntil) return 'arrival';
  if (phase === 'departure' || phase === 'work') return phase;
  return 'travel';
}

/** Put the band on the right sheet: a Swarm room, the title's Foundry, or a sector of the road. */
function seatBand(host, band, scene) {
  const rt = host.rt;
  if (scene === 'title' || scene === 'door') { band.setPlace(PIT_HOME); return; }
  if (rt._pitPhase || scene === 'over') { band.setPlace(pitPlace(host.state?.run?.arenaId)); return; }
  const sheet = scoreSheetFor(rt._themeSectorId);
  band.setPlace(sheet.pattern, sheet);
}

/** Called by the band ten times a second, before it decides anything. */
export function conductBand(host, band, facts) {
  const rt = host.rt;
  const screens = host.state?.ui?.screenStack;
  const now = host.state?.simTime ?? 0;
  const tether = host.state?.player?.tether;
  readSpin(host.state, facts);
  // A brief loss of contact with the rock, or slack in a turn, shouldn't stop the player.
  if (!rt._pitPhase && (tether?.active && tether.load >= 0.55
      || (rt._wantMining?.minerId != null && rt._wantMining.minerId === host.state?.playerId))) {
    rt._scoreWorkUntil = now + 4;
  }
  const scene = bandScene(screens?.[screens.length - 1], rt, now);
  // Mode names travel with the facts; a silenced bus means nobody needs to play at all.
  facts.mode = rt._mineIntent?.musicSilenced ? 'silent' : scene;
  if (facts.mode === 'silent' && band.place) return;
  seatBand(host, band, scene);
  const round = rt._pitRound;
  // What is on the line, or in the air until it lands; a knock that takes some off thins the band.
  facts.haul = round && !round.cleared ? rt.haulCount || 0 : 0;
  facts.chain = rt._swarmChain >= 2;
  facts.wind = round ? round.wind : 0;
  facts.turned = !!round?.turned;
  facts.forced = round?.forced || null;
  const heard = band.target;
  rt._musicFeed = (heard.bass + heard.drums + heard.harmony + heard.lead) * 0.3 + heard.clock * 0.05;
}

export function mountBand(host) {
  const rt = host.rt;
  const { ctx } = rt;
  if (!ctx || rt.band || !rt.musicBus) return;
  rt._stateSince = ctx.currentTime;
  const band = createBand({
    ctx, out: rt.musicBus, stingOut: rt.combatBus || rt.musicBus,
    conduct: (facts) => conductBand(host, rt.band, facts),
  });
  rt.band = band;
  // The three rooms are learned behind the title, so no fight waits for an instrument.
  band.setPlace(PIT_HOME);
  for (const id of ['lagrange_crucible', 'cryo_drift']) band.rehearse(id, PLACE_SCORES[id].mode, PLACE_SCORES[id].tonic);
}

/** Move the music state, holding a change for a moment so one stale read cannot flip it. */
export function landMusicState(host, desired, nowWall) {
  const rt = host.rt;
  if (desired === rt.musicState) { rt._pendingState = null; return; }
  const now = desired === 'docked' || rt.musicState === 'docked';
  if (!now && rt._pendingState !== desired) { rt._pendingState = desired; rt._pendingSince = nowWall; return; }
  if (!now && nowWall - rt._pendingSince < STATE_HOLD_S) return;
  rt.musicState = desired;
  rt._stateSince = nowWall;
  rt._pendingState = null;
}

const newRound = (forced = null) => ({ cleared: false, wind: 0, turned: false, forced });

// The two that are also key sounds keep their captions with every other caption switched off.
const MOMENT_CAPTIONS = Object.freeze({
  won: Object.freeze({ text: 'Round clear.', key: 'handDeal' }),
  boss: Object.freeze({ text: 'A champion arrives.', key: 'bossPhase', assertive: true }),
  best: Object.freeze({ text: 'New best.' }),
  level: Object.freeze({ text: 'Level up.' }),
});

/** A moment the band answers itself. Returns when it sounds, or 0 with no band to play it. */
export function playBandMoment(host, name) {
  const rt = host.rt;
  const said = MOMENT_CAPTIONS[name];
  if (said.key ? keyCaptionOn(host.state?.settings, said.key) : host.state?.settings?.accessibility?.captions !== false) {
    host._emitPresentationCaption(said.text, { channel: 'cue', keyCaption: said.key, assertive: !!said.assertive });
  }
  // The last round's own sign-off can come late, and the song is already being finished.
  if (!rt?.band || (name === 'won' && rt._pitPhase === 'run_over')) return 0;
  if (name === 'boss') return rt.band.announce(rt._bossId);
  return name === 'won' ? rt.band.win() : rt.band.sting(name);
}

/** The pit is its own place: its key, its book, and a round waiting for its slam. */
export function enterPit(host, arenaId) {
  const rt = host.rt;
  if (!rt) return;
  rt._scoreIdentity = pitRoomIdentity(arenaId);
  rt._pitPhase ||= 'round';
  rt._pitRound ||= newRound();
}

/** The band's own ears on the bus. */
export function bindBandScore(host, bus) {
  const live = () => (host.rt && !host.rt._destroyed ? host.rt : null);
  const on = (event, fn) => bus.on(event, (payload) => { const rt = live(); if (rt) fn(rt, payload || {}); });

  // The host resets the place director on a jump. Capture the arrival on the fresh session.
  on('sector:enter', (rt) => { rt._scoreArrivalUntil = host.state.simTime + ARRIVAL_S; });
  on('discovery:plateUnlocked', (rt, { sectorId }) => {
    if (!rt._pitPhase && (!sectorId || sectorId === rt._themeSectorId)) {
      rt._scoreDiscoveryUntil = host.state.simTime + 8;
    }
  });
  on('salvage:cutComplete', (rt, { minerId }) => {
    if (minerId != null && minerId === host.state.playerId) rt._scoreWorkUntil = host.state.simTime + 6;
  });
  on('run:started', (rt, run) => {
    rt._pitPhase = run.kind === 'survival' && run.ruleset === SWARM_RULESET ? 'round' : null;
    rt._pitRound = rt._pitPhase ? newRound() : null;
    rt.band?.clearCount();
  });
  on('run:waveStarted', (rt, { wave }) => {
    if (!rt._pitRound) return;
    rt._pitRound.forced = swarmCourseFor(wave, host.state?.run?.arenaId)?.music || null;
    rt.band?.setTake(wave);
  });
  on('swarm:roundSlam', (rt, { wave, boss }) => {
    rt._pendingClear = null;
    rt._pitPhase = boss ? 'boss' : 'round';
    rt._pitRound = newRound(swarmCourseFor(wave, host.state?.run?.arenaId)?.music || null);
    if (Number.isFinite(wave)) rt.band?.setTake(wave);
  });
  on('swarm:roundTurn', (rt) => { if (rt._pitRound) rt._pitRound.turned = true; });
  on('run:waveProgress', (rt, p) => {
    if (rt._pitRound && rt._pitPhase === 'round') rt._pitRound.wind = roundWind(p);
  });
  on('swarm:bossHp', (rt, { frac }) => {
    if (rt._pitRound && rt._pitPhase === 'boss') rt._pitRound.wind = Math.max(0, 1 - frac / 0.3);
  });
  on('swarm:roundClear', (rt) => {
    if (!rt._pitRound || rt._pitRound.cleared) return;
    Object.assign(rt._pitRound, { cleared: true, wind: 0 });
    rt.band?.clearCount();
  });
  on('swarm:bossIntro', (rt, { bossId }) => {
    // A boss in the plan is announced by its slam's cue. One that walks in mid-round has no slam.
    const planned = rt._pitPhase === 'boss';
    rt._pitPhase = 'boss';
    rt._pitRound ||= newRound();
    rt._bossId = bossId;
    if (!planned) playBandMoment(host, 'boss');
  });
  on('swarm:bossDown', (rt, { bossId }) => {
    if (rt._pitLost || rt._pitPhase === 'run_over') return;
    rt._pitPhase = 'round';
    if (rt._pitRound) rt._pitRound.wind = 0;
    rt.band?.drop();
    rt.band?.announce(bossId, true);
  });
  for (const event of ['haul:burst', 'haul:landed']) on(event, (rt, { count, struck }) => {
    const round = rt._pitRound;
    if (!round) return;
    const pilot = host.state?.entities?.get?.(host.state.playerId);
    const share = pilot && pilot.hullMax > 0 ? pilot.hull / pilot.hullMax : 1;
    if (!rt._pitLost && !round.cleared && count >= DROP_AT_COUNT && struck > 0 && share >= DROP_HULL_FLOOR) rt.band?.drop();
  });
  on('run:levelUp', (rt) => {
    const now = rt.ctx?.currentTime ?? 0;
    if (rt._pitLost || now - (rt._levelStungAt ?? -Infinity) < LEVEL_GAP_S) return;
    rt._levelStungAt = now;
    playBandMoment(host, 'level');
  });
  on('player:death', (rt) => rt.band?.kill());
  const end = (rt, outcome) => {
    if (!rt._pitPhase || rt._pitPhase === 'run_over') return;
    rt._pitPhase = 'run_over';
    rt._pitRound = null;
    rt.band?.clearCount();
    // Walk out and the band goes on behind the door. Win it all and they finish the song.
    if (outcome === 'victory') rt.band?.finish();
    if (outcome !== 'defeat') return;
    // Dying drops one plate in an empty hall.
    rt.band?.kill(2.2);
    rt.band?.sting('over', (rt.ctx?.currentTime ?? 0) + 0.7);
  };
  on('run:ended', (rt, { outcome }) => end(rt, outcome));
  // Round thirty is won by a change of phase; no run:ended follows it.
  on('run:transitioned', (rt, { phase }) => { if (phase === 'victory') end(rt, phase); });
}
