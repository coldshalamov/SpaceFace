import { clamp } from '../../core/math.js';
import { dedupWarn } from '../../core/warnDedup.js';
import { AUDIO_RECIPE_BY_ID, resolveAudioCueRecipeId } from '../recipeIndex.js';
import {
  MINE_OWNED_PRESENTATION_CUES, resolveFirstHourAudioSignature, MOMENT_CUE_GATES,
  momentCueMemory, momentCueAllowed, keyedIntervalRate, momentCueRecord,
  arbitrateCommsLine, INSTRUCTOR_REPEAT_WINDOW_S, BARK_PUNCT, INSTRUCTOR_BUFFER_WAIT_MS,
  COMMS_DUCK, commsDuckGain, admitStuntHush, BARK_CHATTER, BARK_BUFFER_WAIT_MS,
} from '../messageVoicePolicy.js';
import { barkPlaybackRate, requestBarkBufferWithin, cachedBarkBuffer } from '../barkPcmCache.js';
import { resolveBarkVoice, resolveInstructorVoice, withRadioBand } from '../barkVoice.js';
import { isBombFieldLoopCue, startBombFieldLoop, isBombStatusLoopCue } from '../bombAudio.js';
import { PRIORITY_DUCK_THRESHOLD } from '../cuePriorityBus.js';
import { resolveVisualEventCue } from '../environmentMix.js';
import { haulOnRope } from '../feelVerbCues.js';
import { audioSessionGeneration } from '../sessionVoices.js';
import { resolveThemeMatrix } from '../themeMatrix.js';
import { AUDIO_CUE_TO_RECIPE, BAND_CUES } from '../../data/audioCueRecipes.js';
import { TABLE_HEARING_PAN_WU } from '../../render/tabletopPolicy.js';
import { isSwarmGlass } from '../../ui/swarmGlass.js';

// Cargo leaving the hold is voiced once, on its own receipt (_onCargoJettisoned). This cue only
// marks the kick, and stays silent on purpose.
const SILENT_CUE = 'massline.jettisonKick';

/** When the squelch tail closes a line: after the whole line, or after the short sample that stood in for it. */
function lineEndS(bodyAt, lineS, body, rendered) {
  const heardTo = !rendered && Number.isFinite(body?.stopAt) ? body.stopAt : bodyAt + lineS;
  return heardTo + BARK_PUNCT.tailPadS;
}

/** The clock radio lines are timed on. A context that is not running stands still, so it times nothing. */
const radioClock = (rt) => (rt?.ctx?.state === 'running' ? rt.ctx : null);

export const PAN_SPAN = TABLE_HEARING_PAN_WU;  // wu — half-pan distance

// Fixed chase camera sits at (0, +h, -d) looking toward +Z (src/render/camera.js), so
// camera-right is world -X. Negate world +X once here so screen-right pans positive everywhere.
export function cameraFramePan(sourceX, listenerX) {
  return clamp((listenerX - sourceX) / PAN_SPAN, -1, 1);
}

export const uiHandlers = {
  _missionVoiceRecentlyPlayed(recipeId, nowS) {
    const stamps = this.rt && this.rt._missionVoiceStamps;
    if (!stamps || !recipeId) return false;
    const at = stamps[recipeId];
    return Number.isFinite(at) && nowS >= at && nowS - at < 3;
  },

  _maybeStuntHush(input = {}) {
    const rt = this.rt;
    if (!rt) return null;
    const nowMs = (Number(this.state && this.state.simTime) || 0) * 1000;
    const verdict = admitStuntHush({ ...input, nowMs, lastMs: rt._stuntHushMs });
    if (!verdict.play) return verdict;
    rt._stuntHushMs = nowMs;
    this._triggerHush({ kind: 'stunt' });
    return verdict;
  },

  _onBarkVoice(payload) {
    if (!payload) return;
    // Swarm glass (design/program/finish/swarm S2): a live Swarm round mutes NPC radio barks.
    // Boss voice does not ride this channel (its callouts are the juice/name-card lanes), and
    // the mechanic keeps shop speech — his lines are purchase feedback, not chatter.
    if (isSwarmGlass(this.state) && !(payload.mechanic || payload.kind === 'mechanic')) return;
    const rt0 = this.rt;
    const sectorId = (this.state && this.state.world && this.state.world.currentSectorId) || '';
    const combat = rt0 && (rt0.musicState === 'combat' || (rt0._encounterArc && rt0._encounterArc.inCombat));
    const context = `${sectorId}|${combat ? 'combat' : 'flight'}`;
    const clock = radioClock(rt0);
    const verdict = arbitrateCommsLine({
      situation: payload.situation,
      importance: payload.importance,
      mechanic: payload.mechanic || payload.kind === 'mechanic',
      context,
      lineContext: payload.context || null,
      immediateHeld: !!clock && Number.isFinite(rt0._commsImmediateUntilS) && clock.currentTime < rt0._commsImmediateUntilS,
      criticalEar: typeof this._isCriticalSquelchActive === 'function' && this._isCriticalSquelchActive(),
    });
    if (!verdict.play) return;
    const resolved = resolveBarkVoice({
      factionId: payload.factionId,
      situation: payload.situation,
      line: payload.text || payload.line,
      mechanic: payload.mechanic || payload.kind === 'mechanic',
    });
    const rate = barkPlaybackRate(resolved);
    const speechDur = resolved.speech && Number.isFinite(resolved.speech.durationS)
      ? resolved.speech.durationS : 0.9;
    // The PCM buffer plays `rate`× faster than the authored seconds — the tail, duck, holds and
    // captions all schedule on the heard duration (a slow register used to chirp mid-word).
    const heardDur = speechDur / (rate > 0 ? rate : 1);
    const spec = {
      payload, resolved, verdict, context, heardDur, rate,
      enqueuedWallS: typeof performance !== 'undefined' ? performance.now() / 1000 : 0,
    };
    // Arbiter-bound receipts wait for the real `voice:surface` — a queued bark must not sound
    // before its floor, and a dropped one must not sound at all. A same-id in-place resurface can
    // fire synchronously inside say() before this receipt lands, so a fresh surface marker also
    // releases the voice. Everything without a voiceId plays now, as it always did.
    if (payload.voiceId != null) {
      const rt = this.rt || (this.rt = {});
      const recent = rt._recentVoiceSurfaces || (rt._recentVoiceSurfaces = new Map());
      if (recent.has(payload.voiceId)) {
        recent.delete(payload.voiceId);
        this._scheduleBarkVoice(spec);
        return;
      }
      const pending = rt._pendingBarkVoices || (rt._pendingBarkVoices = new Map());
      if (pending.size >= 12) pending.delete(pending.keys().next().value); // FIFO drop, never play stale
      pending.set(payload.voiceId, spec);
      return;
    }
    this._scheduleBarkVoice(spec);
  },

  _onVoiceSurfaceForBarks(payload) {
    if (!payload || payload.id == null) return;
    const rt = this.rt;
    if (!rt) return;
    const pending = rt._pendingBarkVoices;
    const spec = pending && pending.get(payload.id);
    if (spec) {
      pending.delete(payload.id);
      this._scheduleBarkVoice(spec);
      return;
    }
    // A surface with no pending receipt is remembered briefly: the same-id in-place path inside
    // say() can surface before the barkDirector:voice receipt lands a few microtasks later.
    const recent = rt._recentVoiceSurfaces || (rt._recentVoiceSurfaces = new Map());
    const nowWall = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
    if (recent.size >= 16) recent.delete(recent.keys().next().value);
    recent.set(payload.id, nowWall);
  },

  _scheduleBarkVoice(spec) {
    const { payload, resolved, verdict, context, heardDur, rate } = spec;
    const rt0 = this.rt;
    // FX-22: a buffer wait that resolves after a session boundary must not key
    // the mic in the new run — the schedule closure re-checks the generation.
    const sessionGen = audioSessionGeneration(rt0);
    const rt = this.rt, ctx = radioClock(rt);
    let t0 = ctx ? ctx.currentTime : 0;
    // One ear, one voice: chatter waits out the open mic instead of overlapping a playing bark.
    // A line that would wait past the cap drops — the text floor still surfaces it.
    if (ctx && !verdict.immediate) {
      const busyUntil = rt && Number.isFinite(rt._commsChatterUntilS) ? rt._commsChatterUntilS : 0;
      if (busyUntil - t0 > BARK_CHATTER.deferCapS) return;
      t0 = Math.max(t0, busyUntil);
    }
    const speakerPos = (() => {
      const e = payload.entityId != null && this.state && this.state.entities
        && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(payload.entityId) : null;
      return e && e.pos && Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z) ? e.pos : null;
    })();
    const player = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId) : null;
    // Bearing pan only — radio carries the distance; gain stays flat (unlike world position,
    // which would cull and attenuate a far hail the receiver still hears clearly). The distance
    // rides the channel itself instead: a far hail is narrower, hissier, more driven (barkVoice's
    // three bands), so the ear can hear how far away the speaker is without the words fading.
    const listener = player?.pos && this._playerPos();
    const speakerDistanceWu = speakerPos && listener
      ? Math.hypot(speakerPos.x - listener.x, speakerPos.z - listener.z) : null;
    const voiceOff = this._sliderGain('voice') === 0;
    const voiced = withRadioBand(resolved, speakerDistanceWu);
    const pan = speakerPos && listener ? cameraFramePan(speakerPos.x, listener.x) : 0;
    // Cold cue: the register sample is only ~1 s, so playing it now would burst a second of
    // voice and then hold silence for the rest of the line while the tail and the next radio
    // slot still schedule on the full duration. Wait (bounded) for the worker's rendered
    // buffer and schedule key, body and tail together; the sample fallback stays only for
    // worker failure, and its tail and duck close with it. A cached buffer (or no live context to render into) schedules on the
    // spot, exactly as before.
    let barkPcmBuffer = null;
    let bufferPromise = null;
    if (ctx && typeof ctx.createBuffer === 'function' && !this._isMuted() && !voiceOff) {
      const cache = rt._barkPcmCache || (rt._barkPcmCache = new Map());
      barkPcmBuffer = cachedBarkBuffer(ctx, cache, voiced);
      if (!barkPcmBuffer) {
        bufferPromise = requestBarkBufferWithin(ctx, cache, voiced, BARK_BUFFER_WAIT_MS);
      }
    }
    const schedule = (buffer) => {
      if (!rt0 || rt0._destroyed || rt0._lifecycleSuspended || this.rt !== rt0) return;
      if (audioSessionGeneration(rt0) !== sessionGen) return;
      // The start is taken at schedule time: a line that waited for its buffer must not
      // key into a mic another bark has since taken, nor start in the recent past.
      let startT0 = ctx ? ctx.currentTime : 0;
      if (ctx && !verdict.immediate) {
        const busyUntil = rt0 && Number.isFinite(rt0._commsChatterUntilS) ? rt0._commsChatterUntilS : 0;
        if (busyUntil - startT0 > BARK_CHATTER.deferCapS) return;
        startT0 = Math.max(startT0, busyUntil);
      }
      // Industrial punctuation: the mic solenoid keys open, the voice rides the carrier, then the
      // squelch tail collapses it. Scheduled starts keep the gap tight and sample-accurate.
      this.play('sfx_comms_key_click', { gain: BARK_PUNCT.keyGain, startTime: startT0, captionOwned: true });
      const body = this.play(resolved.recipeId, {
        captionOwned: true,
        gain: resolved.gain,
        rate,
        barkPcmBuffer: buffer,
        barkSampleId: resolved.sampleId,
        critical: true,
        pan,
        duckAt: startT0,
        duckGain: commsDuckGain(verdict, payload.situation),
        duckSeconds: BARK_PUNCT.keyLeadS + heardDur + BARK_PUNCT.tailPadS + COMMS_DUCK.releasePadS,
        startTime: startT0 + BARK_PUNCT.keyLeadS,
      });
      // A dying hull does not get a tidy squelch — the channel dies with it.
      this.play(payload.situation === 'distress' ? 'sfx_squelch_danger' : 'sfx_comms_squelch_tail', {
        busName: 'voice',
        captionOwned: true,
        gain: BARK_PUNCT.tailGain,
        startTime: lineEndS(startT0 + BARK_PUNCT.keyLeadS, heardDur, body, buffer),
      });
      if (rt0) {
        rt0._commsContext = context;
        if (ctx && verdict.immediate) rt0._commsImmediateUntilS = ctx.currentTime + heardDur + 0.35;
        else if (ctx) rt0._commsChatterUntilS = startT0 + BARK_PUNCT.keyLeadS + heardDur + BARK_PUNCT.tailPadS + BARK_CHATTER.gapS;
      }
      // Heard or not, an admitted line keeps its words and their place in the queue.
      const captionOpts = {
        assertive: resolved.assertive,
        shape: 'radio',
        durationMs: Math.ceil((BARK_PUNCT.keyLeadS + heardDur + BARK_PUNCT.tailPadS + 0.3) * 1000),
      };
      // The caption lands when the voice body starts, not when the floor surfaced — but only a
      // genuinely deferred start waits; a line keying the mic now captions now (the 90 ms key lead
      // is beneath notice), so queue-free hosts still see the caption at admit time.
      const captionAt = startT0 + BARK_PUNCT.keyLeadS;
      if (ctx && startT0 - ctx.currentTime > 0.05) {
        const queue = rt._pendingBarkCaptions || (rt._pendingBarkCaptions = []);
        if (queue.length >= 6) queue.shift(); // drop the oldest, never the newest
        queue.push({ at: captionAt, text: resolved.caption, opts: captionOpts });
        queue.sort((a, b) => a.at - b.at);
      } else {
        this._emitPresentationCaption(resolved.caption, captionOpts);
      }
      if (resolved.factionId) {
        this.rt._themeFactionId = resolved.factionId;
        const theme = resolveThemeMatrix({
          docked: !!(this.rt && this.rt._docked),
          wanted: false,
          sectorId: this.rt && this.rt._themeSectorId,
          factionId: resolved.factionId,
        });
        this._applyFactionSting(theme.sting, startT0);
      }
    };
    if (bufferPromise) {
      return (async () => {
        const buffer = await bufferPromise.catch(() => null);
        schedule(buffer);
      })();
    }
    schedule(barkPcmBuffer);
  },

  // The first-hour instructor (tutorial:say). Same industrial punctuation as the barks — key
  // click, register body, squelch tail — on its own calm register, under bark gain, with no
  // faction theme sting and no caption (the text surfaces already own the words; for the
  // visual-suppressed contract lines this voice IS the delivery). Repeats inside the window
  // collapse so a retried beat never double-keys the mic. A second different line that arrives
  // while the mic is still open (the thrust premise, the burst weapon hint) waits until the
  // squelch has decayed, then keys. One voice, in the order the beat emitted them.
  _onInstructorVoice(payload) {
    if (!payload) return;
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text) return;
    const rt = this.rt, ctx = rt && rt.ctx;
    // No live context (muted since boot, webdriver): play() would gate these anyway, so do not
    // touch the queue — a frozen currentTime would otherwise accumulate clear-at backlog and
    // dump every line as a burst the moment the context comes up.
    if (!ctx || this._sliderGain('voice') === 0) return;
    const now = ctx.currentTime;
    if (text === this._instructorLastText && now - (Number.isFinite(this._instructorLastAtS) ? this._instructorLastAtS : -Infinity) < INSTRUCTOR_REPEAT_WINDOW_S) return;
    const resolved = resolveInstructorVoice(text);
    const speechDur = resolved.speech && Number.isFinite(resolved.speech.durationS)
      ? resolved.speech.durationS : 0.9;
    // Tail recipe release is 0.07s; a short breath keeps the next key click off that decay.
    const SQUELCH_RELEASE_S = 0.07;
    const BREATH_S = 0.12;
    const span = BARK_PUNCT.keyLeadS + speechDur + BARK_PUNCT.tailPadS + SQUELCH_RELEASE_S + BREATH_S;
    // Reserve the repeat slot now (a retried beat emitted while this line waits for its
    // buffer still collapses); the mic slot itself is taken at schedule time below.
    this._instructorLastText = text;
    this._instructorLastAtS = now;
    // Cold cue: the register sample is only ~1 s, so playing it now would burst a second of
    // voice and then hold silence for the rest of the line. Wait (bounded) for the worker's
    // rendered buffer and schedule key, body and tail together; the sample fallback stays
    // only for worker failure. The render request starts now, beside any line ahead of us
    // in the chain, so the wait never stacks behind another line's wait.
    const bufferPromise = ctx.state === 'running' && !this._isMuted()
      ? requestBarkBufferWithin(ctx, rt._barkPcmCache || (rt._barkPcmCache = new Map()), resolved, INSTRUCTOR_BUFFER_WAIT_MS)
      : Promise.resolve(null);
    const sessionGen = audioSessionGeneration(rt);
    const schedule = async () => {
      const barkPcmBuffer = await bufferPromise;
      if (rt._destroyed || this.rt !== rt) return;
      if (audioSessionGeneration(rt) !== sessionGen) return;
      const at = ctx.currentTime;
      const t0 = Number.isFinite(this._instructorClearAt) && this._instructorClearAt > at
        ? this._instructorClearAt
        : at;
      this._instructorClearAt = t0 + span;
      this.play('sfx_comms_key_click', { gain: BARK_PUNCT.keyGain * 0.8, startTime: t0, captionOwned: true });
      const body = this.play(resolved.recipeId, {
        captionOwned: true,
        gain: resolved.gain,
        rate: barkPlaybackRate(resolved),
        barkPcmBuffer,
        barkSampleId: resolved.sampleId,
        critical: true,
        duckAt: t0,
        duckSeconds: span + COMMS_DUCK.releasePadS,
        startTime: t0 + BARK_PUNCT.keyLeadS,
      });
      this.play('sfx_comms_squelch_tail', {
        busName: 'voice',
        captionOwned: true,
        gain: BARK_PUNCT.tailGain * 0.8,
        startTime: lineEndS(t0 + BARK_PUNCT.keyLeadS, speechDur, body, barkPcmBuffer),
      });
    };
    this._instructorChain = (this._instructorChain || Promise.resolve()).then(schedule, schedule);
  },

  /** The faction's note under its own line. The line owns the duck, so the note asks for none. */
  _applyFactionSting(sting, startTime) {
    if (!sting) return;
    this.play('sfx_squelch_story', { busName: 'voice', gain: 0.45, rate: Math.max(0.6, sting.hz / 220), startTime });
  },

  _onCue(cue) {
    const id = typeof cue === 'string' ? cue : cue && cue.id;
    if (!id) return;
    if (id === 'combat.damage.kill') return this._onKilled(cue.kill, cue.mass);
    if (id === 'massline.slingshotApex') this._maybeStuntHush({ apex: true, cueId: id });
    // Juice emits presentation:vfxCue then audio:cue with the same id. Unmapped juice ids used
    // to collapse to a UI click on top of the visual-event recipe; the visual-event path owns them.
    if (resolveVisualEventCue(id) && !Object.hasOwn(AUDIO_CUE_TO_RECIPE, id) && !Object.hasOwn(AUDIO_RECIPE_BY_ID, id)) return;
    let rid = resolveAudioCueRecipeId(id);
    if (!rid && !Object.hasOwn(BAND_CUES, id)) {
      if (id !== SILENT_CUE) dedupWarn(`audio cue ${id}`, `[audio] cue ${id} names no sound`);
      return;
    }
    // A haul let go is one whoosh, its own (feelVerbCues), not that and the bare throw's and the pilot's sling.
    if ((id === 'massline.throw' || id === 'massline.sling') && haulOnRope(this)) return;
    const opts = (cue && typeof cue === 'object') ? cue : {};
    // SEED-SE-02: a comms outcome-line stinger landing just after the mission handler's
    // own identical voice is the same ding twice — drop the repeat voice (and its duck).
    if (this._missionVoiceRecentlyPlayed(rid, this._voiceNowS())) return null;
    // While the mine owns the ear its own synthesized voice replaces the flight-mix recipe for
    // these receipts. The semantic cue still travels the bus (captions, `.07` board expressions);
    // only the second, wrong-room playback is dropped.
    if (opts.cueId && MINE_OWNED_PRESENTATION_CUES.has(opts.cueId) && this._mineOwnsEar()) return null;
    // Mining's refusal cue keeps its visual/caption receipt, but the hold edge above owns its
    // physical voice. Repeated rejected rocks cannot re-voice that crossing through this alias.
    if (rid === 'sfx_mining_cargo_full') return this._onPickupHoldChanged();
    const signature = resolveFirstHourAudioSignature(id);
    const nowS = this.rt && this.rt.ctx
      ? this.rt.ctx.currentTime
      : Math.max(0, Number(this.state && this.state.simTime) || 0);
    if (id === 'swarm.tallyTick' || id === 'swarm.clearResolve') {
      const rt = this.rt;
      if (rt._pitLost) return;
      if (nowS < rt._bossClearAt || (rt._pitPhase === 'boss' && id === 'swarm.clearResolve')) {
        if (id === 'swarm.clearResolve') rt._pendingClear = cue;
        return;
      }
    }
    if (signature && signature.cooldownS > 0) {
      const lastAt = this.rt._signatureLastAt && this.rt._signatureLastAt[id];
      if (Number.isFinite(lastAt) && nowS - lastAt < signature.cooldownS) return null;
    }
    // Some presentation receipts must remain visible on the semantic bus even though an earlier
    // raw event owns their physical sound. Do not turn that observability contract into a double hit.
    if (opts.playbackOwnedByRaw) return;
    // Dock ownership: _onDocked already played this tick's clunk (plus the deferred confirm
    // chime). The ui_dock echo from the same dispatch (pinned by rep-gated-docking) is the same
    // recipe, so drop it; a cue on any other tick is a real voice and still plays.
    if (id === 'ui_dock' && this.rt && this.rt._dockClunkTick
        === (this.state && Number.isFinite(this.state.tick) ? this.state.tick : -1)) return;
    // Moment gates (MOMENT_CUE_GATES): cooldowns and one-stinger-at-a-time. A cue dropped here
    // does not duck the music or the loops either — it never happened.
    const momentGated = Object.hasOwn(MOMENT_CUE_GATES, id) && !!this.rt;
    const momentRank = momentGated
      ? Math.max(MOMENT_CUE_GATES[id].rank || 0, opts.duck ? 3 : 0)
      : 0;
    if (momentGated) {
      const mem = this.rt._momentCues || (this.rt._momentCues = momentCueMemory());
      if (!momentCueAllowed(mem, id, momentRank, nowS)) return null;
    }
    // PQ-158.02 owns attach/strain/release/break on the instrument. Juice still emits the
    // semantic cue; do not play the same latch/creak/snap/release a second time. The cue keeps
    // its priority duck — a near_break warning must still cut through the mix — so the early
    // out lands after the duck, on the duplicated voice only.
    const instrumentOwned = id === 'presentation.tether.attach'
      || id === 'presentation.tether.near_break'
      || id === 'presentation.tether.release'
      || id === 'presentation.tether.break';
    const suppliedImportance = Number.isFinite(opts.importance)
      ? opts.importance
      : (opts.duck ? Math.max(PRIORITY_DUCK_THRESHOLD, 0.85) : 0);
    const importance = Math.max(suppliedImportance, signature ? signature.priority : 0);
    // Priority duck for high-importance presentation / objective / warning cues.
    if (opts.duck || importance >= PRIORITY_DUCK_THRESHOLD) {
      this._applyPriorityCue({
        id: opts.cueId || id,
        audioId: id,
        importance: Math.max(importance, PRIORITY_DUCK_THRESHOLD),
        playerRelevance: Number.isFinite(opts.playerRelevance) ? opts.playerRelevance : 1,
      });
    }
    if (opts.duck && !Object.hasOwn(BAND_CUES, id)) this._duckMusic(opts.duckSeconds || 0.8, { source: 'stinger' });
    if (instrumentOwned) return;
    if (Object.hasOwn(BAND_CUES, id)) {
      const at = this._playBandMoment(BAND_CUES[id]);
      if (at && momentGated) momentCueRecord(this.rt._momentCues, id, momentRank, nowS);
      return at;
    }
    if (isBombFieldLoopCue(id)) {
      startBombFieldLoop(this, opts);
      return;
    }
    // Continuous status cues are owned by the tracked status loops (syncBombAudioLoops); a
    // one-shot here would be an untracked continuous voice with no stop path.
    if (isBombStatusLoopCue(id)) {
      if (typeof this._syncBombAudio === 'function') this._syncBombAudio();
      return;
    }
    const isCritical = importance >= PRIORITY_DUCK_THRESHOLD || !!opts.duck || !!(signature && signature.warning);
    const ratedMoment = id === 'moment.stinger';
    // Slam and chain-tier climb land on the same grid as the resolve, transposed into
    // the sector key. The authored interval (heavy 0.8, climb ladder) stays the shape.
    const keyedClimb = id === 'swarm.slamStinger' || id === 'swarm.chainTier';
    const onGrid = ratedMoment || keyedClimb;
    // Seam split: the split receipt owns the class-graded sub, so the accompanying
    // fracture cue contributes only its noise layer. The stamp is consumed by the cue
    // it arrived with; light hulls (no split receipt) and lone cues keep the full break.
    if (id === 'presentation.mining.fracture_break' && rid === 'sfx_mining_fracture_break' && this.rt) {
      const stamp = this.rt._seamFractureCue;
      const tick = this.state && Number.isFinite(this.state.tick) ? this.state.tick : null;
      if (stamp && tick != null && stamp.tick === tick) {
        this.rt._seamFractureCue = null;
        if (stamp.hullClass && stamp.hullClass !== 'light') rid = 'sfx_mining_fracture_noise';
      }
    }
    const voice = this.play(rid, {
      gain: opts.gain == null ? 0.8 : opts.gain,
      position: opts.position || null,
      rate: ratedMoment ? this._noteFreq('A', 2) / 110
        : keyedClimb ? keyedIntervalRate(opts.rate || 1, this._noteFreq('A', 4), 440)
        : (opts.rate || 1),
      startTime: onGrid ? this._stuntGridTime(nowS) : undefined,
      lockRate: onGrid,
      critical: isCritical,
      // SHIFT-13: the gate-align spool voice's caption is the handler-named
      // "Drive winding up." on jump:chargeStart, never this recipe's generic line.
      captionOwned: opts.captionOwned === true || rid === 'sfx_travel_gate_align',
      // The channel carries a bearing. A fast incoming round can still
      // be outside the ordinary weapon mix when the first warning fires.
      noDistanceCull: rid === 'sfx.playerDamage' || rid === 'sfx_seeker_inbound',
    });
    if (rid === 'sfx_travel_arrival') this._playJumpArrivalLayer(opts, isCritical);
    else if (rid === 'sfx_travel_settle' || rid === 'sfx_travel_interdiction') {
      // Arrived without the chord (suppressed or no sector enter). Drop a stale arm
      // so the next corridor crossing does not wear the jump whoosh.
      if (this.rt && this.rt._jumpArrivalWhoosh) this.rt._jumpArrivalWhoosh = false;
    }
    if (voice && signature && signature.cooldownS > 0) {
      this.rt._signatureLastAt[id] = nowS;
    }
    if (voice && momentGated) momentCueRecord(this.rt._momentCues, id, momentRank, nowS);
    return voice;
  },

  // Under the arrival chord, once per committed jump. Quiet enough to sit beneath
  // the tone and the bass; its own play is what attaches the jump_arrive sample.
  _playJumpArrivalLayer(opts, critical) {
    const rt = this.rt;
    if (!rt || !rt._jumpArrivalWhoosh) return;
    rt._jumpArrivalWhoosh = false;
    const gain = opts && Number.isFinite(opts.gain) ? opts.gain : 0.8;
    this.play('sfx_jump_arrive', {
      gain: gain * 0.7,
      position: opts && opts.position || null,
      rate: opts && opts.rate || 1,
      critical: !!critical,
    });
  },

  _onCommsPopup(p) {
    if (!p) return;
    const category = p.category || 'ambient';
    const rt = this.rt, ctx = rt.ctx;
    if (rt._lifecycleSuspended || !ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const urgent = ['story', 'priority', 'danger', 'warning', 'alert'].includes(category);
    // A burst of world chatter must not reserve seconds of future carrier noise or
    // put an immediate danger warning at the tail of that backlog.
    const startTime = urgent ? now : Math.max(now, rt._lastSquelchEndTime || 0);
    if (!urgent && startTime > now + 0.24) return;
    rt._lastSquelchEndTime = startTime + 0.12;

    this._playSquelch(category, startTime);
  },

  _playSquelch(category, startTime) {
    const rt = this.rt, ctx = rt.ctx;
    if (!ctx) return;

    let recipeId = 'sfx_squelch_ambient';
    let critical = false;
    if (category === 'story' || category === 'priority') {
      recipeId = 'sfx_squelch_story';
      critical = true;
      this._applyPriorityCue({
        id: `comms.${category}`,
        importance: 0.9,
        playerRelevance: 1,
      });
    } else if (category === 'danger' || category === 'warning' || category === 'alert') {
      recipeId = 'sfx_squelch_danger';
      critical = true;
      // Danger/story comms own the ear briefly so weapon/UI one-shots cannot stack.
      this._applyPriorityCue({
        id: `comms.${category}`,
        importance: 0.9,
        playerRelevance: 1,
      });
    }

    this.play(recipeId, { gain: 0.8, startTime, critical });
    // The carrier lets go a beat after the squelch opens — the key-off tail sells the release.
    this.play('sfx_comms_squelch_tail', {
      gain: BARK_PUNCT.tailGain,
      startTime: startTime + BARK_PUNCT.popupTailDelayS,
      critical,
    });
  },
};
