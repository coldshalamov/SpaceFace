// CV-EAR-1 / AQ-VOICE — one continuous Elementary voice for the rope, one for the engine.
//
// Pitch and gain are decided here, on numbers the sim already published. voiceGraphs.js holds what
// they sound like, and src/data/hullEngineNotes.js how each ship differs.
// WebRenderer mounts on the AudioContext the game already owns (see audioSystem).

import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import {
  DRIVE_FAMILIES,
  resolveGovernedCombatSpeed,
  resolvePropulsionProfile,
} from '../core/flight/propulsionCatalog.js';
import { HAUL } from '../data/haul.js';
import { ENGINE_FAMILY_AUDIO, hullEngineVoice } from '../data/hullEngineNotes.js';
import { DISC_BLACKOUT_S } from '../data/saucer.js';
import { THROTTLE_WINDOWS } from '../presentation/throttleAnswer.js';
import { sideJetPressure } from '../presentation/jetDemand.js';
import {
  MASSLINE_HUM_BASE_HZ,
  MASSLINE_HUM_STRAIN_HZ,
  TETHER_TONE_ATTACK_S,
  TETHER_TONE_GAIN_BASE,
  TETHER_TONE_GAIN_SPAN,
  TETHER_TONE_MOTION_REDUCE,
  TETHER_TONE_RELEASE_S,
  TETHER_TONE_SILENCE,
  readAttachTowMass,
  resolveMasslineInstrument,
  resolveReelCompleteClick,
  resolveReelSeatStep,
  resolveTetherLineLoad,
} from './masslineInstrument.js';
import { readLineReleaseSpeed } from './massAwareSound.js';
import { createPlainVoices, createVoiceGraph } from './voiceGraphs.js';
import { dedupWarn } from '../core/warnDedup.js';
import { finiteOr } from '../core/math.js';

// Same-origin worklet module generated from @elemaudio/web-renderer (scripts/gen-audio-worklet.mjs).
// The desktop CSP refuses blob: scripts, so WebRenderer's own Blob addModule route cannot run there.
export const ELEMENTARY_WORKLET_PATH = 'vendor/elemaudio-deps/elementary-worklet.generated.js';
/** Must equal pkgVersion in the installed package's dist bundle; the audio-worklet test pins it. */
export const ELEMENTARY_WORKLET_VERSION = '4.0.3';

/** The wait before each new try at a renderer that failed. After the last, this context keeps the plain voices. */
const MOUNT_RETRY_MS = Object.freeze([2000, 8000, 30000]);

/** Line the winch takes per ratchet tick (world units). */
const REEL_TOOTH_WU = 8;

/** Resolve the static worklet module beside the release (or dev server) like other vendor assets. */
export function resolveElementaryWorkletUrl(moduleUrl = import.meta.url, options = {}) {
  return runtimeAssetUrl(ELEMENTARY_WORKLET_PATH, moduleUrl, options);
}

/** Existing engine-hum fundamentals. Idle is silent; the others are the authored tiers. */
export const ENGINE_TIER_HZ = Object.freeze({
  idle: 55,
  thrust: 78,
  boost: 110,
  cruise: 65,
});

// Install the same keyed graph at unlock and through pauses. Only a flight frame
// may open its three gains, including the winch which has no separate duck node.
export const SILENT_ELEMENTARY_VOICE = Object.freeze({
  engineHz: ENGINE_TIER_HZ.idle, engineGain: 0,
  ropeHz: MASSLINE_HUM_BASE_HZ, ropeGain: 0,
  winchHz: 260, winchGain: 0, duck: 0,
});

/** Half the loud cue, so "the voice" cannot be a whisper that any twitch would pass. */
export const ENGINE_VOICE_THRESHOLD = THROTTLE_WINDOWS.loudGain * 0.5;

/** A quarter-second release must land here, and the first step must still be above it. */
export const ENGINE_SILENCE_CEILING = THROTTLE_WINDOWS.loudGain * 0.05;

export const ELEMENTARY_VOICE_KEYS = Object.freeze([
  'engHz', 'engGain', 'engDuck', 'ropeHz', 'ropeGain', 'ropeDuck', 'winchGain', 'winchHz',
]);

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function approach(current, target, dt, riseTau, fallTau) {
  const from = Number.isFinite(current) ? current : 0;
  if (!(dt > 0)) return from;
  const tau = target > from ? riseTau : fallTau;
  if (!(tau > 0)) return target;
  const next = from + (target - from) * (1 - Math.exp(-dt / tau));
  return Math.abs(next - target) < 1e-6 ? target : next;
}

export function readDriveSpeed01(player) {
  const vel = player && player.vel;
  if (!vel) return null;
  const vx = Number(vel.x);
  const vz = Number(vel.z);
  if (!Number.isFinite(vx) || !Number.isFinite(vz)) return null;
  const speed = Math.hypot(vx, vz);
  // BM-01: the load fraction keys to the governed combat speed — the speed the assisted
  // governor actually holds — not the legacy derived top speed, which sits ~30% lower
  // on the starter and drifts with engine fittings the governor ignores. A missing
  // velocity still reads null so the authored tier fundamental is left alone.
  let cap = 0;
  try { cap = Number(resolveGovernedCombatSpeed(player)); } catch (_) { cap = 0; }
  if (!(cap > 0)) {
    const derived = player && player.data && player.data.derived;
    cap = Number(derived && derived.maxSpeed);
  }
  if (!(cap > 0)) return null;
  return clamp(speed / cap, 0, 1);
}

/**
 * Coast, loaded acceleration, and braking are different work, not three volumes.
 * Pitch drops when throttle is ahead of speed, and rises with the command itself — a
 * half-stick reads lower than a firewall even before the hull catches up. Braking
 * speaks even at zero throttle. A missing speed leaves the authored tier fundamental
 * alone (command 1 recovers the old pitch exactly).
 */
export function engineEffortVoice(tierHz, { throttle = 0, speed01 = null, braking = false } = {}) {
  const base = Number(tierHz) > 0 ? Number(tierHz) : ENGINE_TIER_HZ.thrust;
  const thrust = clamp(throttle, 0, 1);
  if (braking === true && thrust < 0.15) {
    return { hz: Math.round(base * 0.62 * 100) / 100, gain: 0.35, kind: 'brake' };
  }
  const speed = speed01 == null || !Number.isFinite(Number(speed01)) ? thrust : clamp(Number(speed01), 0, 1);
  const unmet = clamp(thrust - speed, 0, 1);
  const hz = Math.round(base * (1 - 0.16 * unmet - 0.15 * (1 - thrust)) * 100) / 100;
  let kind = 'coast';
  if (thrust >= 0.2 && unmet >= 0.35) kind = 'loaded';
  else if (thrust >= 0.2) kind = 'free';
  return { hz, gain: thrust, kind };
}

/** Load → Hz. The live tether hum: 110 + load * 220. Three loads, three rising pitches. */
export function ropePitchHz(load) {
  return Math.round((MASSLINE_HUM_BASE_HZ + clamp(load, 0, 1.25) * MASSLINE_HUM_STRAIN_HZ) * 100) / 100;
}

export function engineTierHz(tier) {
  if (tier === 'boost') return ENGINE_TIER_HZ.boost;
  if (tier === 'cruise') return ENGINE_TIER_HZ.cruise;
  if (tier === 'idle') return ENGINE_TIER_HZ.idle;
  return ENGINE_TIER_HZ.thrust;
}

/**
 * Cruise and boost are already a full voice in the old tier law. Manual thrust follows the
 * stick, so 0 is silence and a half-stick is not snapped to full.
 */
export function engineCommand(throttle, tier) {
  if (tier === 'cruise' || tier === 'boost') return 1;
  const t = Number(throttle);
  if (!Number.isFinite(t) || t <= 0) return 0;
  return t > 1 ? 1 : t;
}

/** Quieter of the two ducks the game already computes. Missing values stay at unity. */
export function combineWeaponDuck(sidechain, priority) {
  const a = Number.isFinite(sidechain) ? clamp(sidechain, 0, 1) : 1;
  const b = Number.isFinite(priority) ? clamp(priority, 0, 1) : 1;
  return Math.min(a, b);
}

/**
 * The worker publishes the same forward command on the pose row instead of
 * copying the flight frame. A held stick or strafe still counts at zero force.
 */
export function readPublishedThrottle(source = {}, player) {
  const command = player?._nozzleControl;
  if (command?.disabled || command?.arrest) return 0;
  const frame = player?._flightFrame ?? source.frame;
  const published = player?.presentationThrottle ?? source.presentationThrottle;
  let physics = 0;
  if (Number.isFinite(frame?.throttle)) physics = frame.throttle;
  else if (Number.isFinite(frame?.commandedThrottle)) physics = frame.commandedThrottle;
  else if (Number.isFinite(published)) physics = published;
  const pilot = Number.isFinite(source.moveZ) && source.moveZ > 0 ? source.moveZ : 0;
  const strafe = command ? sideJetPressure(command) : Number.isFinite(source.moveX) ? Math.abs(source.moveX) : 0;
  return clamp(Math.max(0, physics, pilot, strafe), 0, 1);
}

// A dock can retain the last flying pose, including its drive command.
function engineDocked(host, player) {
  return host.rt?._docked || host.state?.ui?.docked || player?.flags?.docked;
}

export function playerEngineThrottle(host, player) {
  return engineDocked(host, player) ? 0 : readPublishedThrottle(host.state?.input || {}, player);
}

/**
 * Taut line only. Slack and a missing tether publish load 0 and playing false. FB-079:
 * the caller's resolved tow mass lifts the read through the same law the legacy hum's
 * resolveTetherTone uses — one writer (resolveTetherLineLoad), so a heavy tow creaks on
 * this backend exactly as authored there, and never through a slack line.
 */
export function readTetherLoad(tether, towMass) {
  return resolveTetherLineLoad(tether, towMass);
}

/**
 * Advance the two envelopes. `dt` is flight time; paused or non-flight callers pass the
 * hold flags and the envelopes do not move. Returned gains are pre-duck; `heard*` includes it.
 * Mutates and returns `state` so the audio frame can keep one object.
 */
export function stepElementaryVoices(state, input = {}) {
  const out = state && typeof state === 'object' ? state : { engineGain: 0, ropeGain: 0 };
  const hold = input.paused === true || input.flight === false;
  const dt = hold ? 0 : Math.max(0, Number(input.dt) || 0);
  const tier = input.tier || 'idle';
  const command = engineCommand(input.throttle, tier);
  const effort = engineEffortVoice(engineTierHz(tier), {
    throttle: command,
    speed01: input.speed01,
    braking: input.braking === true,
  });
  let engineTarget = THROTTLE_WINDOWS.loudGain * command;
  if (effort.kind === 'brake') engineTarget = THROTTLE_WINDOWS.loudGain * effort.gain;
  out.engineGain = approach(
    out.engineGain, engineTarget, dt,
    THROTTLE_WINDOWS.cueRiseTau, THROTTLE_WINDOWS.cueFallTau,
  );

  const playing = input.playing === true;
  const load = clamp(input.load, 0, 1.25);
  // Stay at exact zero until the first tow. An active line still releases to its
  // authored silence floor when it goes slack.
  let ropeTarget = out.ropeGain > 0 ? TETHER_TONE_SILENCE : 0;
  if (playing) {
    const shaped = TETHER_TONE_GAIN_BASE
      + Math.pow(Math.min(load, 1), 1.25) * TETHER_TONE_GAIN_SPAN;
    const motion = input.motionReduce ? TETHER_TONE_MOTION_REDUCE : 1;
    ropeTarget = shaped * motion * (Number.isFinite(input.ropeScale) ? clamp(input.ropeScale, 0, 1) : 1);
    if (input.motionReduce) ropeTarget = Math.max(ropeTarget, TETHER_TONE_SILENCE * 8);
  }
  out.ropeGain = !playing && dt >= TETHER_TONE_RELEASE_S ? ropeTarget : approach(
    out.ropeGain, ropeTarget, dt,
    TETHER_TONE_ATTACK_S, TETHER_TONE_RELEASE_S,
  );

  const duck = (Number.isFinite(input.sidechainDuck) || Number.isFinite(input.priorityDuck))
    ? combineWeaponDuck(input.sidechainDuck, input.priorityDuck)
    : (Number.isFinite(input.duck) ? clamp(input.duck, 0, 1) : 1);

  const pitch = finiteOr(input.pitch, 1);
  // Keep the drive's own register through slow motion without mounting a second synth.
  const hz = tier === 'idle' && command === 0 && !input.braking ? ENGINE_TIER_HZ.idle : effort.hz;
  out.drive = input.drive || null;
  out.engineHz = hz * pitch * (input.drive ? input.drive.register : 1);
  out.ropeHz = ropePitchHz(load) * pitch;
  const reel = input.reel;
  const moving = reel?.active && reel.reeling && (reel.lineLengthRate || 0) !== 0;
  const strength = moving ? clamp(reel.reelStrength || 0, 0, 1) : 0;
  out.winchGain = moving ? (0.012 + strength * 0.035) * duck : 0;
  out.winchHz = moving ? (260 + Math.min(1, Math.abs(reel.lineLengthRate)) * 220 + strength * 170) * pitch : 260;
  out.duck = duck;
  out.heardEngine = out.engineGain * duck;
  out.heardRope = out.ropeGain * duck;
  out.engineTarget = engineTarget;
  return out;
}

/** One voice as a graph, for a caller that wants the picture and not the running mount. */
export function buildElementaryVoiceGraph(voice = {}) {
  const graph = createVoiceGraph(voice.drive || undefined);
  graph.set({ ...SILENT_ELEMENTARY_VOICE, duck: 1, ...voice });
  return graph;
}

/** Walk a rendered Elementary node for keyed constants. Cons cells are `{hd, tl}`; empty is 0. */
export function collectElementaryConsts(node, out = [], seen = new Set()) {
  if (node == null || typeof node === 'number' || typeof node === 'string') return out;
  if (typeof node !== 'object' || seen.has(node)) return out;
  seen.add(node);
  if (Object.prototype.hasOwnProperty.call(node, 'hd') || Object.prototype.hasOwnProperty.call(node, 'tl')) {
    collectElementaryConsts(node.hd, out, seen);
    collectElementaryConsts(node.tl, out, seen);
    return out;
  }
  const props = node.props;
  if (props && typeof props.key === 'string') out.push({ key: props.key, value: props.value });
  collectElementaryConsts(node.children, out, seen);
  return out;
}

// ---------------------------------------------------------------------------
// THE ENGINE AND THE LINE ON THE LIVE HOST. The audio shell owns the context, the buses and the
// frame call; this section owns the mount, what the two beds say each frame, and the Line's event
// voices. Steps a caller may override are reached through `host`.
// ---------------------------------------------------------------------------

export { ENGINE_FAMILY_AUDIO };

export function resolveEngineAudioIdentity(entity) {
  let profile = null;
  try { profile = resolvePropulsionProfile(entity); } catch (_) { profile = null; }
  const family = profile && ENGINE_FAMILY_AUDIO[profile.family]
    ? profile.family
    : DRIVE_FAMILIES.REACTION;
  const voice = hullEngineVoice(entity?.data?.defId, family);
  const derived = entity && entity.data && entity.data.derived;
  const mass = Math.max(1, Number(entity && entity.mass) || Number(derived && derived.mass) || 1);
  const massClass = mass >= 110 ? 'heavy' : mass <= 32 ? 'light' : 'medium';
  const massNorm = clamp(mass / 120, 0.55, 1.8);
  return { family, driveId: profile && profile.id || null, mass, massClass, massNorm, voice };
}

/** Resolve thrust tier from live flight state (read-only). */
export function resolveEngineTier(host, player) {
  if (engineDocked(host, player)) return 'idle';
  const cruise = host.state.player && host.state.player.cruise;
  if (cruise && cruise.phase === 'cruising') return 'cruise';
  if (player && player.flags && player.flags.boosting) return 'boost';
  const input = host.state.input;
  // Reverse keeps its acceleration transition without powering the forward voice.
  const thrusting = readPublishedThrottle(input || {}, player) > 0.02 || input?.moveZ < -0.02;
  return thrusting ? 'thrust' : 'idle';
}

export function engineTierRank(tier) {
  if (tier === 'idle') return 0;
  if (tier === 'thrust') return 1;
  if (tier === 'boost') return 2;
  if (tier === 'cruise') return 3;
  return 0;
}

export function cachedEngineAudioIdentity(host, player) {
  const rt = host.rt;
  const data = player && player.data;
  const derived = data && data.derived;
  const driveId = player && player.driveId || derived && derived.driveId || data && data.driveId || null;
  const mass = Math.max(1, Number(player && player.mass) || Number(derived && derived.mass) || 1);
  const flightClass = player && player.flightClass || derived && derived.flightClass || null;
  if (rt._engineIdentity && rt._engineIdentityEntity === player
    && rt._engineIdentityDriveId === driveId && rt._engineIdentityMass === mass
    && rt._engineIdentityFlightClass === flightClass) {
    return rt._engineIdentity;
  }
  rt._engineIdentityEntity = player;
  rt._engineIdentityDriveId = driveId;
  rt._engineIdentityMass = mass;
  rt._engineIdentityFlightClass = flightClass;
  rt._engineIdentity = resolveEngineAudioIdentity(player);
  return rt._engineIdentity;
}

export function loadElementaryRenderer() {
  return import('@elemaudio/web-renderer');
}

export function disposeElementaryRenderer(core, node) {
  // WebRenderer 4 starts its own event poller and exposes no dispose method.
  // Disconnecting the node alone leaves that interval posting to a dead port.
  if (core?._timer != null) {
    clearInterval(core._timer);
    core._timer = null;
  }
  try { node?.disconnect(); } catch (_) {}
  try { node?.port?.close(); } catch (_) {}
}

export function retireElementaryMount(host) {
  const rt = host.rt;
  if (!rt) return;
  host._disposeElementaryRenderer(rt._elemCore, rt._elemNode);
  try { rt._elemSplit?.disconnect(); } catch (_) {}
  rt._elemNode = null;
  rt._elemCore = null;
  rt._elemSplit = null;
  rt._elemStarting = false;
  rt._elemFailed = false;
  rt._elemFailures = 0;
  rt._elemToken = null;
  rt._elemGraph = null;
  rt._elemCtx = null;
  rt._elemVoice = null;
  stopPlainVoices(rt);
}

function stopPlainVoices(rt) {
  rt._plainVoices?.stop();
  rt._plainVoices = null;
}

export function failElementaryVoices(host, error) {
  const rt = host.rt;
  // The envelopes and the plain voices belong to the flight, not to the mount that just failed.
  const { _elemVoice: voice, _plainVoices: plain, _elemFailures: failures = 0 } = rt;
  rt._plainVoices = null;
  host._retireElementaryMount();
  rt._elemVoice = voice;
  rt._plainVoices = plain;
  rt._elemCtx = rt.ctx;
  rt._elemFailed = true;
  rt._elemFailures = failures + 1;
  rt._elemRetryAtMs = host._wallClockMs() + (MOUNT_RETRY_MS[failures] ?? Infinity);
  dedupWarn('audio engine and Rope renderer', '[audio] the engine and Rope renderer failed, so they play on plain oscillators', error);
}

/** A failed renderer is left alone until its next try is due. */
function mountResting(host) {
  return host.rt._elemFailed && host._wallClockMs() < host.rt._elemRetryAtMs;
}

export async function registerElementaryWorklet(ctx) {
  // WebRenderer's own route builds a Blob URL, which the desktop CSP refuses. Register our
  // static same-origin module first and mark the registry entry so initialize skips the Blob.
  // A failed load leaves the registry unset so the library's own route still runs.
  if (ctx?._elemWorkletRegistry?.[ELEMENTARY_WORKLET_VERSION] === true) return;
  try {
    if (!ctx?.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') return;
    const url = resolveElementaryWorkletUrl(import.meta.url);
    await ctx.audioWorklet.addModule(url);
    if (typeof ctx._elemWorkletRegistry !== 'object' || ctx._elemWorkletRegistry === null) {
      ctx._elemWorkletRegistry = {};
    }
    ctx._elemWorkletRegistry[ELEMENTARY_WORKLET_VERSION] = true;
  } catch (error) {
    // Leave the registry unset: WebRenderer falls back to its own addModule route.
    dedupWarn('audio worklet module', '[audio] the worklet module did not load', error);
  }
}

export async function prepareElementaryVoices(host) {
  const rt = host.rt;
  const ctx = rt?.ctx;
  if (!ctx || ctx.state !== 'running' || rt._destroyed || rt._lifecycleSuspended || host._isMuted()) return;
  if (rt._elemCtx && rt._elemCtx !== ctx) host._retireElementaryMount();
  if (mountResting(host)) return;
  // A new token requests preparation even if an old addModule is still settling.
  // Serialize those calls: WebRenderer registers the processor once per context.
  const token = rt._elemToken || (rt._elemToken = {});
  if (rt._elemNode || rt._elemStarting) return;
  rt._elemCtx = ctx;
  rt._elemFailed = false;
  rt._elemStarting = true;
  const current = () => host.rt === rt && rt.ctx === ctx && rt._elemToken === token
    && !rt._destroyed && !rt._lifecycleSuspended && ctx.state === 'running';
  let core, node;
  try {
    const mod = await host._loadElementaryRenderer();
    if (!current()) return;
    const WebRenderer = mod.default || mod.WebRenderer || mod;
    // WebRenderer starts its poller before the worklet replies. Teardown must
    // reach the renderer even if closing the device prevents that reply.
    core = new WebRenderer();
    rt._elemCore = core;
    await host._registerElementaryWorklet(ctx);
    if (!current()) return;
    node = await core.initialize(ctx, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    if (!current()) return;
    if (!node) throw new Error('Elementary returned no worklet');
    rt._elemNode = node;
    core = null; // The mount now owns cleanup, including a failed connect or render.
    const splitter = rt._elemSplit = ctx.createChannelSplitter(2);
    node.connect(splitter);
    if (rt.engineBus) splitter.connect(rt.engineBus, 0);
    if (rt.combatBus) splitter.connect(rt.combatBus, 1);
    host._renderElementaryGraph(SILENT_ELEMENTARY_VOICE);
    if (rt._elemNode) stopPlainVoices(rt);
  } catch (error) {
    if (current()) host._failElementaryVoices(error);
  } finally {
    if (core) {
      if (rt._elemCore === core) rt._elemCore = null;
      host._disposeElementaryRenderer(core, node);
    }
    if (host.rt === rt && rt._elemCtx === ctx && rt.ctx === ctx) {
      rt._elemStarting = false;
      if (rt._elemToken && rt._elemToken !== token) host._prepareElementaryVoices();
    }
  }
}

export function renderElementaryGraph(host, voice) {
  const rt = host.rt;
  const core = rt._elemCore;
  if (!core) return;
  try {
    // Silence keeps the hull it is silencing. A new hull is a new graph under the same keys.
    let graph = rt._elemGraph;
    const drive = voice.drive || graph?.drive;
    const mounted = graph && graph.drive === drive;
    if (!mounted) graph = rt._elemGraph = createVoiceGraph(drive);
    if (!graph.set(voice) && mounted) return;
    const token = rt._elemToken;
    const rendered = core.render(graph.left, graph.right);
    rendered?.catch?.((error) => {
      if (host.rt === rt && rt._elemCore === core && rt._elemToken === token && rt.ctx === rt._elemCtx) {
        host._failElementaryVoices(error);
      }
    });
  } catch (error) {
    host._failElementaryVoices(error);
  }
}

/** Until a failed renderer comes back, the same numbers drive plain oscillators on the same buses. */
function playPlainVoices(rt, voice) {
  if (!rt._plainVoices) {
    if (!rt._elemFailures || !(voice.engineGain > 0 || voice.ropeGain > 0)) return;
    rt._plainVoices = createPlainVoices(rt.ctx, rt.engineBus, rt.combatBus);
  }
  rt._plainVoices.set(voice);
}

/** Both beds to zero now. The envelopes are kept, so a resume picks the same voices back up. */
export function silenceElementaryVoices(host) {
  if (host.rt && host.rt._elemNode) host._renderElementaryGraph(SILENT_ELEMENTARY_VOICE);
  host.rt?._plainVoices?.set(SILENT_ELEMENTARY_VOICE);
}

/** The context is stopping: silence the beds and drop the claim of a mount still settling. */
export function suspendElementaryVoices(host) {
  host.rt._elemToken = null;
  silenceElementaryVoices(host);
}

// FB-079: the tow's mass. The mirror carries no mass field, so the body is read
// read-only through tether.targetId — the same lookup flightV3 uses for its anchor.
// A missing body or non-finite mass degrades to "no lift", identical to a bare line.
export function tetherTowMass(host, tether) {
  const entities = host.state && host.state.entities;
  const towed = tether && tether.targetId != null && entities && typeof entities.get === 'function'
    ? entities.get(tether.targetId)
    : null;
  return towed && Number.isFinite(towed.mass) ? towed.mass : undefined;
}

/** The Rope's level while what it swings is still too slow to break a ship. */
export const ROPE_SLOW_SCALE = 0.6;

/**
 * The hum opens up at the speed that breaks ships, so the ear knows when a swing is ready. A
 * body that cannot be swung, or that a haul cannot break with, keeps the plain hum.
 */
function ropeSwingScale(host, tether) {
  const { state } = host;
  const body = tether?.targetId != null ? state.entities?.get?.(tether.targetId) : null;
  if (!body?.vel || body.fixedBody === true || body.physicsBody?.dynamic === false
    || body.data?.boss != null || body.data?.encounterBoss != null) return 1;
  return Math.hypot(body.vel.x, body.vel.z) < HAUL.breakSpeed ? ROPE_SLOW_SCALE : 1;
}

export function pushElementaryVoices(host, dt) {
  const rt = host.rt;
  if (!rt || !rt.ctx) return;
  if (rt._paused || host.state?.mode !== 'flight') {
    silenceElementaryVoices(host);
    return;
  }
  const player = host.state.entities?.get?.(host.state.playerId);
  const tier = host._resolveEngineTier(player);
  host._updateEngineTier(tier);
  const flight = host.state.run?.telemetry, now = host.state.simTime || 0;
  rt._discAt = flight?.saucerFlight && host.state.mode === 'flight' ? rt._discAt ?? now : null;
  let kicks = 0;
  if (rt._discAt != null) for (const s of DISC_BLACKOUT_S) if (now - rt._discAt > s) kicks++;
  if (kicks > (rt._discKicks || 0)) host.play('sfx_foundry_gate_seat', { gain: 0.8 });
  rt._discKicks = kicks;
  const leaving = flight?.discharge === true;
  if (leaving && !rt._discLeaving) host.play('sfx_saucer_departure', { gain: 0.84 });
  rt._discLeaving = leaving;
  if (rt._elemFailed && !mountResting(host)) host._prepareElementaryVoices();
  const input = host.state.input || {};
  const tetherState = host.state.player?.tether;
  const tether = readTetherLoad(tetherState, host._tetherTowMass(tetherState));
  const prev = rt._elemVoice || (rt._elemVoice = { engineGain: 0, ropeGain: 0 });
  const stepDt = Math.min(Math.max(0, Number(dt) || 0), 0.25);
  const next = stepElementaryVoices(prev, {
    throttle: playerEngineThrottle(host, player),
    load: tether.load,
    playing: tether.playing,
    ropeScale: tether.playing ? ropeSwingScale(host, tetherState) : 1,
    reel: tetherState,
    sidechainDuck: rt.sidechainDuck,
    priorityDuck: rt._priorityDuckEngine,
    motionReduce: host._motionReduced(),
    tier,
    drive: player ? host._cachedEngineAudioIdentity(player).voice : null,
    pitch: rt._bulletTimePitch || 1,
    speed01: readDriveSpeed01(player),
    braking: !!(input.brake || (input.actions && input.actions.brake)),
    dt: stepDt,
  });
  if (rt._elemNode) host._renderElementaryGraph(next);
  else playPlainVoices(rt, next);
}

export function updateEngineTier(host, tier) {
  const rt = host.rt;
  const prev = rt._engineTier || 'idle';
  const nowMs = host._wallClockMs();

  // Acceleration transition motif when stepping energy UP (idle→thrust, thrust→boost).
  // Throttled; skipped under motion-reduce (accessibility).
  if (tier !== prev) {
    const steppedUp = host._engineTierRank(tier) > host._engineTierRank(prev)
      && (prev === 'idle' || prev === 'thrust')
      && (tier === 'thrust' || tier === 'boost');
    if (steppedUp && !host._motionReduced() && (nowMs - (rt._lastAccelTransitionMs || 0)) > 280) {
      rt._lastAccelTransitionMs = nowMs;
      host.play('sfx_accel_transition', { gain: tier === 'boost' ? 0.4 : 0.28 });
    }
    rt._engineTier = tier;
    rt._engineTierSince = nowMs;
  }
}

/** The strain creak's authored cadence. The shell's first-hour signature publishes this number. */
export const LINE_STRAIN_COOLDOWN_S = 0.65;

export function clearReelSeatBout(host) {
  const rt = host.rt;
  if (!rt) return;
  rt._reelSeatArmed = false;
  rt._reelSeatTravelWU = 0;
  rt._reelSeatLastTick = NaN;
}

// fh2-mix-reel-complete-click: the hitch latch that ends a completed reel. Driven by the
// live strain cadence (which only arrives while the line survives), so the click lands
// after the whine's last step has fallen silent and never on a break/cut/lost line —
// those clear the bout in their own handlers in the shell. One shot per bout: the arm clears
// before the play, so a blocked play cannot machine-gun on later strain receipts.
export function maybeReelCompleteClick(host) {
  const rt = host.rt;
  if (!rt || rt._reelSeatArmed !== true) return null;
  const tether = host.state && host.state.player && host.state.player.tether;
  const voice = resolveReelCompleteClick({
    armed: true,
    travelWU: rt._reelSeatTravelWU || 0,
    lastReelTick: rt._reelSeatLastTick,
    nowTick: Number(host.state && host.state.tick),
    lineActive: !!(tether && tether.active),
  });
  if (!voice) return null;
  host._clearReelSeatBout();
  return host.play(voice.recipeId, {
    gain: voice.gain,
    rate: voice.rate,
    caption: { text: voice.caption, shape: 'arc' },
  }) || null;
}

/** Fade the Line's ringing one-shots. The loaded bridle is remembered, so a resume cannot re-speak it. */
export function quietLineVoices(host) {
  host._releaseMixVoice('_strainVoice');
  host._releaseMixVoice('_bridleVoice');
}

export function releaseLineVoices(host) {
  quietLineVoices(host);
  host.rt._loadedBridle = null;
}

export function syncBridleChord(host) {
  const remote = host.state.player?.remoteMassline;
  const rt = host.rt;
  // The twin head is a single constraint with two load-bearing endpoints.
  // The latch alone proves neither tension nor a second share.
  const loaded = remote?.active && remote.kind === 'twin_bridle' && remote.sourceShare > 0 && remote.targetShare > 0
    && (remote.phase === 'loaded' || remote.phase === 'overload') && rt._masslinePlayerCutTick !== host.state.tick;
  if (!loaded) {
    if (rt._loadedBridle != null) host._releaseLineVoices();
    return;
  }
  if (rt._loadedBridle === remote.attachmentId) return;
  host._releaseLineVoices();
  rt._loadedBridle = remote.attachmentId;
  host._onMasslineInstrument('bridle', { pos: host.state.entities?.get(remote.targetId)?.pos });
}

/**
 * Whether a line receipt speaks for the pilot's own work: a line they fly, one they command, or
 * one thrown onto their hull. A receipt that names no owner keeps the pilot's voice.
 */
export function isPilotLine(state, payload) {
  const pilot = state?.playerId;
  const owner = payload?.ownerId ?? payload?.actorId;
  if (pilot == null || owner == null || owner === pilot || payload.targetId === pilot) return true;
  const line = state.combat?.attachments?.byId?.[payload.attachmentId];
  return (payload.controllerId ?? line?.controllerId) === pilot;
}

// Another ship's line sounds where it is. It never borrows the pilot's load, captions, reel bout or
// warning cadence: "Easy — she's straining." is only ever about the pilot's own Rope.
function playOtherShipsLine(host, event, payload) {
  const body = host.state.entities?.get?.(payload.targetId);
  const pos = payload.pos || (body?.pos && { ...body.pos });
  if (event === 'reel' || !pos) return;
  const load = Number(payload.ratio) || 0;
  const voice = resolveMasslineInstrument({
    event, payload, tension: load, strain: load, towMass: event === 'attach' ? body?.mass : undefined,
  });
  if (voice?.play) host.play(voice.recipeId, { gain: voice.gain, rate: voice.rate, position: pos, captionOwned: true });
}

export function onMasslineInstrument(host, event, payload) {
  if (!isPilotLine(host.state, payload)) return playOtherShipsLine(host, event, payload);
  // The release voice is the chosen let-go. A break or a lost target still emits the rated
  // receipt for the grade readout with deliberate:false — the break snap already owns that
  // ear, so a failed line must not also sing the successful-release whoosh, hush the world
  // as a stunt, or caption "release".
  // Attach starts a fresh bout; break and release (chosen or failed) end it without
  // the seat click — their own voices own those exits.
  if (event === 'attach' || event === 'break' || event === 'release') host._clearReelSeatBout();
  if (event === 'release' && host.rt) host._releaseLineVoices();
  if (event === 'release' && !(payload && payload.deliberate === true)) return;
  if (event === 'strain') {
    host._syncBridleChord();
    if (host.rt._loadedBridle != null) return;
    const target = payload?.targetId ?? host.state.player?.tether?.targetId;
    const pos = host.state.entities?.get(target)?.pos;
    if (pos) payload = { ...payload, pos };
  }
  const tether = host.state && host.state.player && host.state.player.tether;
  // The bite and parting crack belong at the fitting. Some attachment
  // receipts carry an identity only. Never pan onto a reused slot or
  // retain a live position object in a queued voice or caption.
  if ((event === 'attach' || event === 'break' || event === 'release') && !payload?.pos && payload?.targetId != null) {
    const body = host.state?.entities?.get?.(payload.targetId);
    if (body?.pos && body.alive !== false && (payload.targetGeneration == null
        || body.occupantGeneration === payload.targetGeneration)) {
      payload = { ...payload, pos: { ...body.pos } };
    }
  }
  // fh2-mix-heavy-tow-attach: mass AT ATTACH only, resolved on this event tick (never per
  // frame). The tether:attached payload names the body but carries no mass, so read the
  // live target's mass first, then the mirror's FB-079 lookup; absent either is the bare
  // line. Other events pass no towMass and keep their authored voices.
  let towMass;
  if (event === 'attach') {
    towMass = readAttachTowMass({ payload }) ?? undefined;
    if (towMass === undefined && payload && payload.targetId != null) {
      const entities = host.state && host.state.entities;
      const body = entities && typeof entities.get === 'function' ? entities.get(payload.targetId) : null;
      if (body && Number.isFinite(body.mass) && body.mass > 0) towMass = body.mass;
    }
    if (towMass === undefined && typeof host._tetherTowMass === 'function') towMass = host._tetherTowMass(tether);
  }
  const voice = resolveMasslineInstrument({
    event,
    payload,
    towMass,
    tension: tether && Number(tether.load),
    strain: tether && Number(tether.strain),
    classification: payload && payload.classification,
    headId: payload && (payload.headId || payload.attachmentDefId || payload.defId),
    before: payload && payload.before,
    after: payload && payload.after,
    releaseSpeed: event === 'release' ? readLineReleaseSpeed(payload) : undefined,
  });
  if (!voice) return;
  if (event === 'reel') {
    const tick = Number(host.state && host.state.tick);
    // Seat bout, folded on every live step before the whine cooldown below: reel-in
    // travel arms it, pay-out disarms it. Player rows only; an absent actor/playerId
    // keeps the instrument's existing bare-line behaviour.
    if (host.rt && Number.isFinite(tick)) {
      const playerId = host.state && host.state.playerId;
      const mine = playerId == null || !payload || payload.actorId == null || payload.actorId === playerId;
      if (mine) {
        const bout = resolveReelSeatStep(
          { armed: host.rt._reelSeatArmed === true, travelWU: host.rt._reelSeatTravelWU || 0 },
          payload && payload.before,
          payload && payload.after,
        );
        host.rt._reelSeatArmed = bout.armed;
        host.rt._reelSeatTravelWU = bout.travelWU;
        host.rt._reelSeatLastTick = tick;
        // The ratchet: one pawl tick for every tooth of line taken in, lower when it pays out.
        const taken = Number(payload && payload.before) - Number(payload && payload.after);
        if (Number.isFinite(taken) && taken !== 0) {
          const teeth = (host.rt._reelToothWU || 0) + Math.abs(taken);
          host.rt._reelToothWU = teeth % REEL_TOOTH_WU;
          if (teeth >= REEL_TOOTH_WU) {
            // Tick, then tock: the pawl drops on one side of the wheel, then the other.
            const tock = host.rt._reelTock = !host.rt._reelTock;
            host.play('sfx_rope_ratchet', {
              gain: tock ? 0.4 : 0.34, rate: (taken > 0 ? 1 : 0.72) * (tock ? 1 : 0.8), captionOwned: true, playerOwned: true,
            });
          }
        }
      }
    }
    const last = host.rt && host.rt._masslineReelLastTick;
    if (Number.isFinite(tick) && Number.isFinite(last) && tick - last < 12) return;
    if (host.rt && Number.isFinite(tick)) host.rt._masslineReelLastTick = tick;
  }
  if (event === 'release') {
    host._maybeStuntHush({ classification: payload && payload.classification });
  }
  if (voice.play) {
    // Strain fatigue guard: real near-break receipts can arrive every upstream dedupe
    // window. The warning keeps the first-hour signature's authored cadence so a held
    // overload cannot machine-gun the creak; the stamp lands when the voice starts or the
    // sound is off, so a squelched play never spends the slot.
    let strainNowS = NaN;
    if (event === 'strain' && host.rt) {
      strainNowS = host.rt.ctx?.state === 'running' && Number.isFinite(host.rt.ctx.currentTime)
        ? host.rt.ctx.currentTime
        : Math.max(0, Number(host.state && host.state.simTime) || 0);
      const lastStrainS = host.rt._masslineStrainLastS;
      if (Number.isFinite(lastStrainS) && strainNowS >= lastStrainS
        && strainNowS - lastStrainS < LINE_STRAIN_COOLDOWN_S) return;
    }
    const started = host.play(voice.recipeId, {
      gain: voice.gain,
      captionOwned: !!voice.caption,
      rate: voice.rate,
      critical: voice.critical,
      position: payload && payload.pos,
      // Attach is information: kept at full gain under reduced motion, and the heavy
      // variant's caption (voice.caption) names the weight when pitch cannot be heard.
      ...(event === 'attach' ? {
        reducedMotionKept: true, towMass: voice.towMass ?? undefined, attachHeaviness: voice.attachHeaviness,
      } : {}),
    });
    // Latch dedupe: the player's tether:latched receipt lands the same tick as this
    // attach, and its verb-table lock (sfx_tether_latch_lock) is already a layer inside
    // sfx.tetherLatch. Record the tick the signature actually spoke so the verb voice
    // stands down instead of doubling its own layer. A blocked play leaves no stamp,
    // so the verb voice can still try its own gate. With sound off the caption below is the
    // whole signature, and it stamps too: one latch, one line.
    const spoke = started || host._canSound?.() === false;
    if (spoke && event === 'attach' && host.rt) {
      const spokeTick = Number(host.state && host.state.tick);
      if (Number.isFinite(spokeTick)) host.rt._masslineAttachSpokeTick = spokeTick;
    }
    // Break dedupe, same shape as the latch stamp: gameplay emits tether:broke on the same
    // tick as this snap (or a tick or two later on the reconcile path), and sfx.tetherSnap
    // already carries the crack layer — the verb voice stands down on the stamp instead of
    // doubling its own transient. A blocked play leaves no stamp, so the verb voice can
    // still try its own gate.
    if (spoke && event === 'break' && host.rt) {
      const spokeTick = Number(host.state && host.state.tick);
      if (Number.isFinite(spokeTick)) host.rt._masslineBreakSpokeTick = spokeTick;
    }
    // Doc 18 §1: a perfect release is the twang plus one clean bell-like overtone, the note
    // players chase. Razor only; the graded pitch ladder already separates good from clean.
    if (started && event === 'release' && payload && payload.classification === 'razor') {
      playRazorOvertone(host, payload.pos);
    }
    if (started && event === 'bridle' && host.rt) host.rt._bridleVoice = started;
    if (spoke && event === 'strain' && host.rt && Number.isFinite(strainNowS)) {
      host.rt._strainVoice = started;
      host.rt._masslineStrainLastS = strainNowS;
    }
  }
  if (voice.caption) {
    host._emitPresentationCaption(voice.caption, { assertive: voice.warning, shape: 'arc', position: payload && payload.pos });
  }
}

const RAZOR_PAIR_S = 4;

/** The fifth above the snap, and home to the tonic when two perfect releases come close together. */
export function playRazorOvertone(host, position) {
  const now = host.rt.ctx.currentTime;
  const home = now - (host.rt._razorRungAt ?? -Infinity) < RAZOR_PAIR_S;
  host.rt._razorRungAt = home ? undefined : now;
  return host.play('sfx_rope_overtone', {
    gain: 0.34, rate: host._noteFreq(home ? 'A' : 'E', 6) / 1318.51, lockRate: true, position, captionOwned: true,
  });
}

export function updateTetherCues(host) {
  const rt = host.rt;
  if (!rt.ctx || rt._paused) return;
  host._syncBridleChord();
  const tether = host.state.player && host.state.player.tether;
  const taut = !!(tether && (tether.phase === 'capture' || tether.phase === 'loaded' || tether.phase === 'overload'));
  if (taut && !rt._tetherWasTaut) host._playAccessibilityCue('taut');
  rt._tetherWasTaut = taut;
}
