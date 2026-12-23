// faction_pitborn.js — the Pitborn play Katamari as sport (bible 02 §13).
//
//   · THE CULL: your style kills fill the crowd meter anywhere in Adventure. It cools, and
//     the Pitborn desk at the Vesta foundry pays a purse for whatever is left when you dock.
//   · BALLAST: take on Clatter at the same desk. A junk ball and loose scrap wait outside,
//     the clock starts when you undock, and everything the ball touches sticks to it. The
//     heavier ball at the horn wins. The ball stays yours to throw afterwards.
//
// factionPresence shows `berthDesk` on the People screen and sends the pilot's choice to
// `berthAct`. Credits move only through economy:grantCredits. Nothing here is saved: a load
// starts with a cold crowd and no match.

import {
  PITBORN_BALLAST_BALL, PITBORN_BALLAST_ACCRETE, PITBORN_BALLAST_MATCH, PITBORN_CULL, PITBORN_BARKS,
} from '../data/factions/pitborn.js';
import { styleCauseFromKill } from './survivalStyle.js';
import { syncDerivedPhysicsMass } from '../core/physicsAuthority.js';

const FACTION_ID = 'faction_pitborn';
const EDIBLE = new Set(PITBORN_BALLAST_ACCRETE.edibleTypes);
const MATCH = PITBORN_BALLAST_MATCH;
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const tonnes = (v) => `${Math.round(num(v))} t`;

export function ensurePitbornState(state) {
  if (!state.pitborn || typeof state.pitborn !== 'object' || !state.pitborn.crowd) {
    state.pitborn = { crowd: { score: 0, tier: 'cold' }, match: null };
  }
  return state.pitborn;
}

export function crowdTierFor(score) {
  let tier = PITBORN_CULL.tiers[0];
  for (const t of PITBORN_CULL.tiers) if (score >= t.at) tier = t;
  return tier;
}

/** The Cull purse at a crowd score — style pays. */
export function cullPurseFor(score) {
  return Math.round(PITBORN_CULL.purseBase + Math.max(0, score) * PITBORN_CULL.pursePerPoint);
}

export const pitbornCull = {
  name: 'pitbornCull',

  init(ctx) {
    this.destroy(); // re-init never stacks a second set of bus listeners
    this.ctx = ctx; this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers;
    this._subs = [
      this.bus.on('entity:killed', (p) => this._onKilled(p)),
      this.bus.on('dock:undocked', () => this._startMatch()),
      this.bus.on('sector:exit', () => { ensurePitbornState(this.state).match = null; }),
      this.bus.on('save:loaded', () => this.newGame()),
    ];
    ensurePitbornState(this.state);
  },

  newGame() {
    this.state.pitborn = null;
    ensurePitbornState(this.state);
  },

  destroy() {
    for (const off of this._subs || []) { if (typeof off === 'function') off(); }
    this._subs = [];
  },

  _say(text) { this.bus.emit('comms:log', { text, speaker: PITBORN_BARKS.announcer }); },

  // ── The desk at the foundry ────────────────────────────────────────────────────
  berthDesk(state) {
    const pit = ensurePitbornState(state);
    if (pit.match?.armed) return { line: 'Your ball is outside. The clock starts when you undock.', action: null };
    const score = pit.crowd.score;
    if (score >= PITBORN_CULL.cashAt) {
      return {
        line: `${crowdTierFor(score).label}. They saw you fly, and they forget fast.`,
        action: { id: 'cash', label: `Take the purse · ${cullPurseFor(score)} cr` },
      };
    }
    return {
      line: `Clatter says nobody builds a heavier junk ball. ${MATCH.matchS / 60} minutes, ${MATCH.winCr} cr.`,
      action: { id: 'ballast', label: 'Take on Clatter' },
    };
  },

  berthAct(state, actionId) {
    const pit = ensurePitbornState(state);
    if (actionId === 'cash' && pit.crowd.score >= PITBORN_CULL.cashAt) this.settleCull(state);
    else if (actionId === 'ballast' && !pit.match) {
      pit.match = { armed: true };
      this._say(PITBORN_BARKS.ballastStart);
    }
  },

  // ── The Cull crowd meter ───────────────────────────────────────────────────────
  _onKilled(p) {
    // Swarm combat belongs to its own run, not the live yard's crowd.
    if (!p || (this.state.run?.kind === 'survival' && this.state.run.phase !== 'inactive')) return;
    if (p.killerId !== this.state.playerId) return;
    // Authored style kinds score their own row before the generic family lookup can flatten them.
    const points = PITBORN_CULL.stylePoints;
    const authored = typeof p.styleCause === 'string' && points[p.styleCause] != null ? p.styleCause : null;
    const cause = authored || styleCauseFromKill(p) || 'kill';
    const style = points[cause] != null ? cause
      : cause === 'collision' || cause === 'terrain' ? 'impact' : 'kill';
    this.awardCrowdStyle(this.state, points[style]);
  },

  awardCrowdStyle(state, points) {
    const crowd = ensurePitbornState(state).crowd;
    const before = crowdTierFor(crowd.score);
    crowd.score = Math.min(PITBORN_CULL.crowdMax, crowd.score + points);
    const tier = crowdTierFor(crowd.score);
    crowd.tier = tier.id;
    if (tier === before) return;
    if (before.id === 'cold') this._say(PITBORN_BARKS.crowdWarm);
    else if (tier.id === 'count') this._say("COUNT 'EM! COUNT 'EM!");
    else this._say(PITBORN_BARKS.crowdUp[Math.floor(state.rng() * PITBORN_BARKS.crowdUp.length)]);
  },

  /** Pay the crowd out. The meter is dead before the money moves, so a repeat pays nothing. */
  settleCull(state) {
    const crowd = ensurePitbornState(state).crowd;
    if (!(crowd.score > 0)) return 0;
    const purse = cullPurseFor(crowd.score);
    crowd.score = 0;
    crowd.tier = 'cold';
    this.bus.emit('pitborn:cullSettled', { purse, tick: state.tick }); // the band gossips about it
    this.bus.emit('economy:grantCredits', { amount: purse, reason: 'pitborn_cull_purse' });
    return purse;
  },

  // ── Ballast against Clatter ────────────────────────────────────────────────────
  _startMatch() {
    const state = this.state;
    const pit = ensurePitbornState(state);
    const player = state.entities.get(state.playerId);
    if (!pit.match?.armed || !player?.pos) return;
    // Lay the yard out on the side of the ship that faces open space.
    let away = 0, near = Infinity;
    for (const e of state.entityList) {
      if (e.type !== 'station' || e.alive === false || !e.pos) continue;
      const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z, d = dx * dx + dz * dz;
      if (d < near) { near = d; away = Math.atan2(dz, dx); }
    }
    const at = (r, a) => ({ x: player.pos.x + Math.cos(a) * r, z: player.pos.z + Math.sin(a) * r });
    const spec = PITBORN_BALLAST_BALL;
    const ball = this._body({
      type: 'asteroid', pos: at(170, away), radius: spec.radius, mass: spec.mass, hull: 4000,
      data: { typeId: 'ast_common_rock', substance: 'junk', isChunk: true, ballastBall: true, name: spec.label },
    });
    if (!ball) { pit.match = null; return; }
    for (let i = 0; i < MATCH.scrapCount; i++) {
      const k = state.rng();
      this._body({
        type: 'wreck', radius: 6 + k * 8, mass: Math.round(20 + k * 44), hull: 200,
        pos: at(300 + state.rng() * 620, away + (i / MATCH.scrapCount - 0.5) * 3.4),
        ttl: MATCH.matchS + 60,
        data: { name: 'Yard scrap', scanLabel: 'YARD SCRAP · drag your ball through it' },
      });
    }
    pit.match = {
      ballId: ball.id, ballGen: ball.occupantGeneration ?? null,
      clatterMass: MATCH.clatterStart, hornAt: state.simTime + MATCH.matchS, ahead: false, called: false,
    };
    this._label(ball, pit.match);
    this.bus.emit('toast', { text: 'ROPE THE BALL. Drag it through the scrap.', kind: 'info', ttl: 5 });
  },

  _body({ type, pos, radius, mass, hull, ttl, data }) {
    return this.helpers.spawnEntity({
      type, team: 2, factionId: FACTION_ID, pos, vel: { x: 0, z: 0 }, radius, mass, hull, hullMax: hull,
      collides: true, physicsBody: { shape: 'ball', radius, mass, dynamic: true },
      ...(ttl ? { ttl } : {}), data: { masslineTetherable: true, scannable: true, ...data },
    });
  },

  _label(ball, match) {
    ball.data.scanLabel = `YOUR BALL ${tonnes(ball.mass)} · CLATTER ${tonnes(match.clatterMass)}`;
  },

  _tickMatch(dt, state, pit) {
    const match = pit.match;
    match.clatterMass += MATCH.clatterPerS * dt;
    const found = state.entities.get(match.ballId);
    const ball = found?.alive !== false && found?.data?.ballastBall === true
      && (match.ballGen == null || found.occupantGeneration === match.ballGen) ? found : null;
    if (ball) this._feed(state, ball);
    const mass = ball ? ball.mass : 0;
    if (ball) this._label(ball, match);
    if ((mass > match.clatterMass) !== match.ahead) {
      match.ahead = !match.ahead;
      this.bus.emit('toast', {
        text: match.ahead ? `YOU LEAD · ${tonnes(mass)}` : `CLATTER LEADS · ${tonnes(match.clatterMass)}`,
        kind: match.ahead ? 'good' : 'warn', ttl: 3,
      });
    }
    const left = match.hornAt - state.simTime;
    if (!match.called && left <= 30) {
      match.called = true;
      this._say(`Thirty seconds! You ${tonnes(mass)}, Clatter ${tonnes(match.clatterMass)}!`);
    }
    if (left > 0 && ball) return;
    pit.match = null;
    this._say(mass > match.clatterMass ? `HORN! ${tonnes(mass)}! ${MATCH.winLine}` : `HORN! ${MATCH.loseLine}`);
    if (mass > match.clatterMass) {
      ball.data.name = `Ball of ${state.player?.callsign || 'the Pilot'}`;
      ball.data.scanLabel = `${ball.data.name.toUpperCase()} · ${tonnes(mass)}`;
      this.bus.emit('economy:grantCredits', { amount: MATCH.winCr, reason: 'pitborn_ballast_win' });
      this.bus.emit('faction:repDelta', { factionId: FACTION_ID, delta: 2, reason: 'pitborn_ballast_win' });
    }
  },

  /** Everything loose the ball touches sticks to it: heavier, wider, harder to turn. */
  _feed(state, ball) {
    for (const prey of state.entityList) {
      if (prey === ball || prey.alive === false || !EDIBLE.has(prey.type) || !prey.pos) continue;
      // Job freight and named story bodies are not scrap.
      if (prey.flags?.persistent || prey.data?.missionId != null || prey.data?.persistenceOwner) continue;
      const reach = ball.radius + 6 + num(prey.radius);
      const dx = prey.pos.x - ball.pos.x, dz = prey.pos.z - ball.pos.z;
      if (dx * dx + dz * dz > reach * reach) continue;
      ball.mass += Math.max(0, num(prey.mass));
      ball.radius = PITBORN_BALLAST_BALL.radius
        + (ball.mass - PITBORN_BALLAST_BALL.mass) * PITBORN_BALLAST_ACCRETE.radiusPerMass;
      syncDerivedPhysicsMass(ball, ball.mass, undefined, ball.radius);
      this.helpers.markEntityVisualChanged?.(ball);
      this.helpers.removeEntity(prey.id, { reason: 'ballast_accreted' });
      this.awardCrowdStyle(state, PITBORN_CULL.stylePoints.ballastFeed);
    }
  },

  update(dt, state) {
    const pit = ensurePitbornState(state);
    if (pit.crowd.score > 0) {
      pit.crowd.score = Math.max(0, pit.crowd.score - PITBORN_CULL.decayPerS * dt);
      pit.crowd.tier = crowdTierFor(pit.crowd.score).id;
    }
    if (pit.match && !pit.match.armed) this._tickMatch(dt, state, pit);
  },
};

export default pitbornCull;
