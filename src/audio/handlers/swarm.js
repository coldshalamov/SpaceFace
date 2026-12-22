// Moved whole out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO): swarm handlers/passes.
// Zero behaviour change — bodies are verbatim with the host passed in as `host`
// (this -> host); audioSystem keeps one-line delegating methods and the subscribe
// table below is what those delegations call.

import { stuntLinkRate, stuntBankTier, stuntScoreBpm } from '../stuntScore.js';
import { swarmChainLift } from '../themeMatrix.js';

export function onStuntTrickDetected(host, trick) {
    if (!trick) return;
    // Same player gate the callout owner uses (src/ui/stuntCallout.js): only a foreign actor
    // silences the link; the detector itself is already player-scoped.
    const playerId = host.state && host.state.playerId;
    if (playerId != null && trick.actorId != null && trick.actorId !== playerId) return;
    const combo = host.state && host.state.stunts && host.state.stunts.combo;
    const acts = combo && Array.isArray(combo.acts) ? combo.acts.length : 0;
    host.rt._stuntLift = swarmChainLift(acts);
    host.rt._stuntLiftUntil = 0;
    host.rt._musicDirty = true;
    host.play('sfx_stunt_link', {
      gain: 0.45, rate: stuntLinkRate(acts, host.rt._scoreIdentity), lockRate: true,
    });
  }

export function onStuntStyleBanked(host, bank) {
    if (!bank) return;
    const rt = host.rt;
    const now = rt.ctx ? rt.ctx.currentTime : 0;
    const tier = stuntBankTier(bank);
    rt._stuntLiftUntil = now + 1.2;
    rt._stuntFuseKey = null;
    rt._musicDirty = true;
    const t = host._stuntGridTime(now);
    host.play('sfx_stunt_bank', {
      gain: [0.45, 0.65, 0.85][tier], rate: host._noteFreq('A', 3 + tier) / 660,
      startTime: t + tier * 60 / stuntScoreBpm(rt.musicState) / 4, lockRate: true,
    });
    // Small bank: a single resolution. Solid: dominant→tonic. Big: the full rising cadence.
    for (let i = 0; i < tier; i++) host.play('sfx_stunt_link', {
      gain: 0.3, rate: host._noteFreq(i ? 'G' : 'E', 4 + tier - 1) / 880,
      startTime: t + i * 60 / stuntScoreBpm(rt.musicState) / 4, lockRate: true,
    });
  }

export const swarmHandlers = {
  _onStuntTrickDetected: onStuntTrickDetected,
  _onStuntStyleBanked: onStuntStyleBanked,
};
