// One callout voice (design/game/20_THE_FIRST_HOUR.md, rule 2: danger > verb > objective > callout
// > receipts). The Swarm announcer (swarmJuiceHud) and the stunt/first-beat lane (stuntCallout)
// both speak in the centre of the screen; they take turns through this claim so at most one
// callout is up at a time. Pure wall-clock bookkeeping, no DOM.
import { wallNowMs } from '../core/wallNow.js';

let liveUntil = 0;
let livePri = 0;
let liveKey = '';

/**
 * Ask to speak. Returns true when the line may draw: nothing live, the same key repeating
 * (merges in place), or a priority at least as high as the one live. A lower one is refused.
 */
export function claimCalloutVoice(key, priority, ttlMs) {
  const now = wallNowMs();
  if (now < liveUntil && liveKey !== key && priority < livePri) return false;
  liveKey = key; livePri = priority; liveUntil = now + ttlMs;
  return true;
}

export function resetCalloutVoice() { liveUntil = 0; livePri = 0; liveKey = ''; }

/** True while a centre callout holds the voice (so a world chip can step aside for that moment). */
export function calloutVoiceLive() { return wallNowMs() < liveUntil; }

/** Play a line when its strip takes the seat. The card also works with sound off. */
export function playCommsLine({ bus, state, registry }, line, replaying) {
  if (line.stinger && !replaying) {
    bus.emit('audio:cue', {
      id: line.stinger === 'complete' ? 'sfx_mission_complete' : 'deny',
      hero: true,
      duck: true,
      importance: 0.9,
      captionOwned: true,
    });
  }

  const settings = state.settings?.audio;
  const audio = registry?.get?.('audio');
  if (settings?.muted !== false || settings.voice === 0 || state.render?.focusLossMuted
    || audio?._isMuted?.()) return () => {};
  // Same Voice gain the bark path applies (audioSystem's _barkVoiceScale): unset reads
  // as 1, clamped to 0..1 then squared (linearGain), so speech quiets with the slider
  // instead of staying full until 0 silences it.
  const voiceRaw = settings.voice == null ? 1 : settings.voice;
  const voiceClamped = voiceRaw < 0 ? 0 : voiceRaw > 1 ? 1 : voiceRaw;
  const voiceGain = voiceClamped * voiceClamped;
  const volume = Math.max(0, Math.min(1,
    (settings.master ?? 0.55) * (settings.sfx ?? 0.7) * (settings.comms ?? 0.7) * voiceGain));
  if (volume === 0) return () => {};

  const synth = globalThis.speechSynthesis;
  const Utterance = globalThis.SpeechSynthesisUtterance;
  const voice = synth?.getVoices().find((entry) => entry.localService
    && entry.lang.toLowerCase().startsWith('en'));
  if (!voice || !Utterance) {
    if (!line.stinger || replaying) bus.emit('audio:cue', { id: 'sfx_squelch_story', captionOwned: true });
    return () => {};
  }

  const speech = new Utterance(line.text);
  speech.voice = voice;
  speech.volume = volume;
  speech.rate = 1.25;
  let finished = false;
  // The spoken line itself holds the comms duck for its own length: a stinger's duck runs
  // under a second against a line held at least 2.5 s, so without this the words ride the
  // full mix. Released when the utterance ends or when the caller cancels it (skip/replay).
  const duckSeconds = Math.max(2.5, line.holdSec || 0, String(line.text || '').length * 0.05) + 0.45;
  const duck = audio?._commsDuck?.(duckSeconds) || null;
  let duckReleased = false;
  const releaseDuck = () => {
    if (duckReleased) return;
    duckReleased = true;
    if (duck) audio?._commsDuckRelease?.(duck);
  };
  speech.onend = speech.onerror = () => { finished = true; releaseDuck(); };
  synth.speak(speech);
  return () => { releaseDuck(); if (!finished) synth.cancel(); };
}
