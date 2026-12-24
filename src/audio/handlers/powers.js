import { anchorSnareCaption, fieldDeployRecipe } from '../combatVoicePolicy.js';

export const powersHandlers = {
  // Loot magnet (mod_loot_magnet_s): a pod drifting into the ring gets one soft catch ping —
  // deliberately OFF the scoop ladder; pickup:collected still owns the seat sound when the pod
  // is actually claimed. Emitted once per pod id per sector window, so this can never ladder.
  _onMagnetCaptured(p) {
    if (!p || p.podId == null) return;
    if (p.playerId != null && this.state && p.playerId !== this.state.playerId) return;
    const pod = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(p.podId) : null;
    const pos = pod && pod.pos;
    const position = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
      ? { x: pos.x, z: pos.z } : null;
    this.play('sfx_vent_chime', { position, gain: 0.35, rate: 0.9 });
  },

  // Cargo jettison (HUD cargo panel → cargo.dumpCargo): pods leaving the hold are a world act
  // with their own authored voice. FB-073: sfx_cargo_jettison shares the massline kick's
  // dash_punch sample binding at rate 0.8 — the old sfx_massline_jettison borrow and its flag
  // double-guard are gone; this handler is the single voice on every route. jettisonImpulse's
  // audio:cue stays physics-adjacent and unmapped (AUDIO_CUE_TO_RECIPE has no jettisonKick row),
  // so the kick cue resolves to silence rather than stacking a second hit.
  // The receipt carries no position — a dump always happens at the dumping ship's hull, and
  // non-positional play() already reads as ship-local.
  _onCargoJettisoned(p) {
    if (!p || !(p.amount > 0)) return;
    this.play('sfx_cargo_jettison', { gain: 0.7 });
  },

  _onAnchorSnare(p) {
    const text = anchorSnareCaption(p);
    if (!text) return;
    const recipeId = fieldDeployRecipe('well');
    const entities = this.state && this.state.entities;
    const ent = entities && typeof entities.get === 'function' ? entities.get(p.sourceId) : null;
    const position = ent && ent.pos && Number.isFinite(ent.pos.x) && Number.isFinite(ent.pos.z)
      ? { x: ent.pos.x, z: ent.pos.z }
      : null;
    if (recipeId) this.play(recipeId, { gain: 0.55, position, captionOwned: true });
    this._emitNamedCaption(text, { position });
  },

  // nav:routeBrake marks the handoff commit — the same authored onset the input edge plays.
  // Pre-setting _brakeWasHeld keeps _updateBrakeHiss from stacking a second identical bite a
  // tick later when syncAutopilotInput raises actions.brake in the same window; the flag
  // rewrites to the live input every frame, so a follow-on onset still bites if the autopilot
  // waits. An already-held brake already sounded — nothing to add.
  _onRouteBrake(p) {
    const rt = this.rt;
    if (!p || !rt || rt._brakeWasHeld) return;
    rt._brakeWasHeld = true;
    this.play('sfx_brake_bite', { gain: 0.7 });
  },
};
