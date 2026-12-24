// Moved whole out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO): powers handlers/passes.
// Zero behaviour change — bodies are verbatim with the host passed in as `host`
// (this -> host); audioSystem keeps one-line delegating methods and the subscribe
// table below is what those delegations call.

import { anchorSnareCaption, fieldDeployRecipe } from '../combatVoicePolicy.js';

export function onMagnetCaptured(host, p) {
    if (!p || p.podId == null) return;
    if (p.playerId != null && host.state && p.playerId !== host.state.playerId) return;
    const pod = host.state && host.state.entities && typeof host.state.entities.get === 'function'
      ? host.state.entities.get(p.podId) : null;
    const pos = pod && pod.pos;
    const position = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
      ? { x: pos.x, z: pos.z } : null;
    host.play('sfx_vent_chime', { position, gain: 0.35, rate: 0.9 });
  }

export function onCargoJettisoned(host, p) {
    if (!p || !(p.amount > 0)) return;
    host.play('sfx_cargo_jettison', { gain: 0.7 });
  }

export function onAnchorSnare(host, p) {
    const text = anchorSnareCaption(p);
    if (!text) return;
    const recipeId = fieldDeployRecipe('well');
    const entities = host.state && host.state.entities;
    const ent = entities && typeof entities.get === 'function' ? entities.get(p.sourceId) : null;
    const position = ent && ent.pos && Number.isFinite(ent.pos.x) && Number.isFinite(ent.pos.z)
      ? { x: ent.pos.x, z: ent.pos.z }
      : null;
    if (recipeId) host.play(recipeId, { gain: 0.55, position, captionOwned: true });
    host._emitNamedCaption(text, { position });
  }

export function onRouteBrake(host, p) {
    const rt = host.rt;
    if (!p || !rt || rt._brakeWasHeld) return;
    rt._brakeWasHeld = true;
    host.play('sfx_brake_bite', { gain: 0.7 });
  }

export const powersHandlers = {
  _onMagnetCaptured: onMagnetCaptured,
  _onCargoJettisoned: onCargoJettisoned,
  _onAnchorSnare: onAnchorSnare,
  _onRouteBrake: onRouteBrake,
};
