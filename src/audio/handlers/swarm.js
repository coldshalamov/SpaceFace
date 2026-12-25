import { stuntLinkRate, stuntBankTier } from '../stuntScore.js';
import { swarmChainLift } from '../themeMatrix.js';

export const swarmHandlers = {
  // Stunt chain: each player trick plucks one in-mode step up the
  // diatonic ladder, read from the combo's own link count (state.stunts.combo.acts — the act
  // is committed before stunt:trickDetected lands). trickAmended upgrades the same link and
  // never reaches this handler; stunt:bridge plays nothing (the near-miss bark already speaks).
  _onStuntTrickDetected(trick) {
    if (!trick) return;
    // Same player gate the callout owner uses (src/ui/stuntCallout.js): only a foreign actor
    // silences the link; the detector itself is already player-scoped.
    const playerId = this.state && this.state.playerId;
    if (playerId != null && trick.actorId != null && trick.actorId !== playerId) return;
    const combo = this.state && this.state.stunts && this.state.stunts.combo;
    const acts = combo && Array.isArray(combo.acts) ? combo.acts.length : 0;
    this.rt._stuntLift = swarmChainLift(acts);
    this.rt._stuntLiftUntil = 0;
    this.rt._musicDirty = true;
    this.play('sfx_stunt_link', {
      gain: 0.45, rate: stuntLinkRate(acts, this.rt._scoreIdentity), lockRate: true,
    });
  },

  _onStuntStyleBanked(bank) {
    if (!bank) return;
    const rt = this.rt;
    const now = rt.ctx ? rt.ctx.currentTime : 0;
    const tier = stuntBankTier(bank);
    rt._stuntLiftUntil = now + 1.2;
    rt._stuntFuseKey = null;
    rt._musicDirty = true;
    const t = this._stuntGridTime(now);
    this.play('sfx_stunt_bank', {
      gain: [0.45, 0.65, 0.85][tier], rate: this._noteFreq('A', 3 + tier) / 660,
      startTime: t + tier * this._scoreStepS(), lockRate: true,
    });
    // Small bank: a single resolution. Solid: dominant→tonic. Big: the full rising cadence.
    for (let i = 0; i < tier; i++) this.play('sfx_stunt_link', {
      gain: 0.3, rate: this._noteFreq(i ? 'G' : 'E', 4 + tier - 1) / 880,
      startTime: t + i * this._scoreStepS(), lockRate: true,
    });
  },
};
