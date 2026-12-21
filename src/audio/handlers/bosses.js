// Moved whole out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO): bosses handlers/passes.
// Zero behaviour change — bodies are verbatim with the host passed in as `host`
// (this -> host); audioSystem keeps one-line delegating methods and the subscribe
// table below is what those delegations call.

import { keyCaptionOn } from '../recipeCaptions.js';
import { resolveAccessibilityCue } from '../../ui/captions.js';

export function onEncounterTelegraphAudio(host, p) {
    if (!p || !p.encounterId || p.deck !== 'combat') return;
    host.rt._activeCombatEncounters.add(p.encounterId);
    host._markMusicDirty();
    // A single restrained escalation cue marks an authored encounter. Routine nearby contacts do
    // not trigger it, which keeps safe stations calm and makes intentional danger legible.
    host._playAccessibilityCue('telegraph', { position: p.pos, gain: 0.5 });
  }

export function onEncounterResolvedAudio(host, p) {
    if (!p || !p.encounterId) return;
    host.rt._activeCombatEncounters.delete(p.encounterId);
    host._markMusicDirty();
  }

export function onChampionAct(host, p) {
    const rt = host.rt;
    if (!p?.fightId || !Number.isInteger(p.index) || p.index <= 0 || rt._pitLost || rt._paused) return;
    const fight = host.state.capitalBossEncounters?.fights?.[p.fightId];
    if (!fight || fight.mode !== 'swarm' || fight.terminal || fight.suspended
        || fight.actIndex !== p.index || fight.encounterId !== p.encounterId) return;
    const hull = host.state.entities?.get(fight.bossId);
    if (!hull || hull.alive === false || hull.hull <= 0) return;
    if (rt._championFight === p.fightId && rt._championAct >= p.index) return;
    rt._championFight = p.fightId;
    rt._championAct = p.index;
    // A danger cue takes the floor even when the boss goes through two acts at once.
    if (rt._priorityBus?.activeEnvelope(host._wallClockMs())) return;
    host._releaseMixVoice('_championVoice');
    host.play('sfx_champion_arrive', { rate: 0.4, gain: 0.58, lockRate: true, captionOwned: true });
    if (keyCaptionOn(host.state.settings, 'bossPhase')) {
      host._emitPresentationCaption('Champion changes tactics.', { keyCaption: 'bossPhase', recipeId: 'sfx_champion_arrive' });
    }
  }

export function playAccessibilityCue(host, kind, opts = {}) {
    const settings = host.state && host.state.settings;
    const cue = resolveAccessibilityCue(kind, settings);
    if (!cue) return null;
    return host.play(cue.recipeId, {
      gain: opts.gain == null ? 0.55 : opts.gain,
      position: opts.position || null,
    });
  }

export const bossesHandlers = {
  _onEncounterTelegraphAudio: onEncounterTelegraphAudio,
  _onEncounterResolvedAudio: onEncounterResolvedAudio,
  _onChampionAct: onChampionAct,
  _playAccessibilityCue: playAccessibilityCue,
};
