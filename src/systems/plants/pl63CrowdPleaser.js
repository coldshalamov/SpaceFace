import * as lifecycle from '../plantLifecycle.js';
import { eventOnly } from '../plantSupport.js';
import { styleCauseFromKill } from '../survivalStyle.js';
import { isPayingRunCombatant } from '../../combat/rewardEligibility.js';
import { isPlayerCreditedKill } from '../../combat/impulseKernel.js';

// PL-63 Crowd-pleaser. Three credited collision kills in two seconds light the house
// and earn the entire six-chip purse, with no floor bodies to chase.
export const PL63_EVENT = 'plants:pl63:crowdPleaser';

export const PL63_TUNING = Object.freeze({
  plId: 'pl63',
  windowS: 2,
  killsForFlash: 3,
  cooldownS: 15,
  scrapChips: 6,
  chipAmount: 4,
  memoryCap: 12,
});

export const pl63CrowdPleaser = {
  modes: ['swarm'],
  name: 'plants63',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._unsubs = [];
    this._kills = []; // simTimes, ascending
    this._claimed = new WeakSet();
    this._lastFlashAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('entity:killed', (p) => this._onKilled(p));
    on('swarm:broodKills', (p) => this._onBroodKills(p));
    // The next run starts its clock again, so the last flash's cooldown ends with this one.
    on('run:ended', () => { this._kills.length = 0; this._lastFlashAt = -Infinity; });
  },

  update: eventOnly,

  destroy() {
    lifecycle.unsubscribe(this);
    this._kills = [];
    this.state = null;
    this.bus = null;
  },

  _noteKill(pos) {
    const s = this.state;
    if (!s || !this.bus || s.run?.ruleset !== 'swarm' || s.run.phase !== 'active') return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this._kills.push(now);
    while (this._kills.length && now - this._kills[0] > PL63_TUNING.windowS) this._kills.shift();
    if (this._kills.length > PL63_TUNING.memoryCap) this._kills.splice(0, this._kills.length - PL63_TUNING.memoryCap);
    if (this._kills.length < PL63_TUNING.killsForFlash) return;
    if (now - this._lastFlashAt < PL63_TUNING.cooldownS) return;
    this._lastFlashAt = now;
    this._kills.length = 0;
    const center = pos || { x: 0, z: 0 };
    this.bus.emit('swarm:bonusChip', {
      credits: PL63_TUNING.scrapChips * PL63_TUNING.chipAmount, pos: center,
      reason: 'swarm:crowdPleaser', wave: s.run.wave,
    });
    this.bus.emit(PL63_EVENT, { kills: PL63_TUNING.killsForFlash, chips: PL63_TUNING.scrapChips, t: now });
    this.bus.emit('audio:cue', { id: 'confirm', position: center, gain: 0.9, rate: 1.2 });
  },

  _onKilled(p) {
    const s = this.state;
    if (!s || !p) return;
    const style = styleCauseFromKill(p);
    const cause = String(p.cause || p.styleCause || '');
    if (style !== 'collision' && style !== 'terrain' && !/collision|impact|throw/.test(cause)) return;
    const victim = s.entities && s.entities.get(p.id != null ? p.id : p.victimId);
    if (!isPayingRunCombatant(victim) || this._claimed.has(victim) || !isPlayerCreditedKill(s, p, victim)) return;
    this._claimed.add(victim);
    this._noteKill(victim.pos || p.pos || null);
  },

  _onBroodKills(p) {
    const s = this.state;
    if (!s || !p) return;
    if (!(p.count > 0) || p.wave !== s.run?.wave) return;
    if (!/collision|impact/.test(String(p.cause || ''))) return;
    for (let i = 0; i < Math.min(p.count, PL63_TUNING.killsForFlash); i++) this._noteKill(p.pos || null);
  },
};
