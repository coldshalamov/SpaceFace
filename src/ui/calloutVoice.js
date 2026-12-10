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
  const volume = Math.max(0, Math.min(1,
    (settings.master ?? 0.55) * (settings.sfx ?? 0.7) * (settings.comms ?? 0.7)));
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
  speech.onend = speech.onerror = () => { finished = true; };
  synth.speak(speech);
  return () => { if (!finished) synth.cancel(); };
}
