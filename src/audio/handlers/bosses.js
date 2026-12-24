import { keyCaptionOn } from '../recipeCaptions.js';
import { resolveAccessibilityCue } from '../../ui/captions.js';

export const bossesHandlers = {
  _onEncounterTelegraphAudio(p) {
    if (!p || !p.encounterId || p.deck !== 'combat') return;
    this.rt._activeCombatEncounters.add(p.encounterId);
    this._markMusicDirty();
    // A single restrained escalation cue marks an authored encounter. Routine nearby contacts do
    // not trigger it, which keeps safe stations calm and makes intentional danger legible.
    this._playAccessibilityCue('telegraph', { position: p.pos, gain: 0.5 });
  },

  _onEncounterResolvedAudio(p) {
    if (!p || !p.encounterId) return;
    this.rt._activeCombatEncounters.delete(p.encounterId);
    this._markMusicDirty();
  },

  _onChampionAct(p) {
    const rt = this.rt;
    if (!p?.fightId || !Number.isInteger(p.index) || p.index <= 0 || rt._pitLost || rt._paused) return;
    const fight = this.state.capitalBossEncounters?.fights?.[p.fightId];
    if (!fight || fight.mode !== 'swarm' || fight.terminal || fight.suspended
        || fight.actIndex !== p.index || fight.encounterId !== p.encounterId) return;
    const hull = this.state.entities?.get(fight.bossId);
    if (!hull || hull.alive === false || hull.hull <= 0) return;
    if (rt._championFight === p.fightId && rt._championAct >= p.index) return;
    rt._championFight = p.fightId;
    rt._championAct = p.index;
    // A danger cue takes the floor even when the boss goes through two acts at once.
    if (rt._priorityBus?.activeEnvelope(this._wallClockMs())) return;
    this._releaseMixVoice('_championVoice');
    this.play('sfx_champion_arrive', { rate: 0.4, gain: 0.58, lockRate: true, captionOwned: true });
    if (keyCaptionOn(this.state.settings, 'bossPhase')) {
      this._emitPresentationCaption('Champion changes tactics.', { keyCaption: 'bossPhase', recipeId: 'sfx_champion_arrive' });
    }
  },

  _playAccessibilityCue(kind, opts = {}) {
    const settings = this.state && this.state.settings;
    const cue = resolveAccessibilityCue(kind, settings);
    if (!cue) return null;
    return this.play(cue.recipeId, {
      gain: opts.gain == null ? 0.55 : opts.gain,
      position: opts.position || null,
    });
  },
};
