// SF-230 — a field heard through its force direction. Player-deployed emitters, NPC snares,
// and held cone/sheet volumes get one sustained loop each, panned/attenuated from the source
// the force leans toward, with gain and pitch riding the kernel's enforced lifecycle strength
// (winding spins up, dissipating sags). Presentation only: reads state.fields.active — the
// same published mirror VFX/HUD consume — never touches the kernel or sim state.

import { FIELD_DEFS } from '../data/fields.js';
import { GYRE_SNARE } from '../data/gyreSnare.js';
import { TABLE_HEARING_FAR_WU } from '../render/tabletopPolicy.js';

export const FIELD_LOOP_PREFIX = 'fieldLoop_';
export const FIELD_LOOP_CAP = 6;

const HEARING_FAR2 = TABLE_HEARING_FAR_WU * TABLE_HEARING_FAR_WU;

// Sustained voices match the deploy one-shots' identity: the well keeps dragging inward,
// the repulsor keeps pressing out, the cone/sheet keep shearing ahead of the nose.
export const FIELD_LOOP_RECIPES = Object.freeze({
  well: Object.freeze({ recipeId: 'sfx_field_loop_well', gain: 0.34 }),
  repulsor: Object.freeze({ recipeId: 'sfx_field_loop_repulsor', gain: 0.32 }),
  cone: Object.freeze({ recipeId: 'sfx_field_loop_cone', gain: 0.22 }),
  sheet: Object.freeze({ recipeId: 'sfx_field_loop_sheet', gain: 0.2 }),
});

// Nominal strengths the kernel's lifecycle multiplier is normalized against. `skim` is the
// FIELD_DEFS key for the sheet kind; anchorSnare reuses the well recipe at its own strength.
const KIND_NOMINAL_STRENGTH = Object.freeze({ sheet: FIELD_DEFS.skim.strength });

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function playerPos(state) {
  const entities = state && state.entities;
  const player = entities && typeof entities.get === 'function' && state.playerId != null
    ? entities.get(state.playerId)
    : null;
  const pos = player && player.pos;
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

/** Continuous 0..1 loudness from the record's enforced strength; 0 for force-less rings. */
export function fieldLoopEnvelope(rec) {
  if (!rec || !(rec.strength > 0)) return 0;
  const nominal = KIND_NOMINAL_STRENGTH[rec.kind] || (FIELD_DEFS[rec.kind] && FIELD_DEFS[rec.kind].strength);
  if (!(nominal > 0)) return 1;
  return clamp(rec.strength / nominal, 0, 1);
}

/** Pitch rides the same envelope: a winding field spins up, a dissipating one sags flat. */
export function fieldLoopPitch(envelope) {
  return 0.8 + 0.4 * clamp(envelope, 0, 1);
}

export function fieldLoopKey(fieldId) {
  return FIELD_LOOP_PREFIX + String(fieldId);
}

export function isFieldLoopKey(key) {
  return typeof key === 'string' && key.startsWith(FIELD_LOOP_PREFIX);
}

export function collectFieldLoopSpecs(state, out = []) {
  out.length = 0;
  const active = state && state.fields && state.fields.active;
  const player = playerPos(state);
  const px = player ? player.x : 0;
  const pz = player ? player.z : 0;
  const gyre = state && state.gyreSnare;
  // Stopped time hums while the telekinesis hold is open, and each box laid down loads it lower. It is
  // the pilot's own verb, so it neither counts toward the cap nor gives its place to a field.
  const hold = state?.player?.telekinesis;
  const held = hold?.phase === 'aim' && player ? 1 : 0;
  if (held) {
    out.push({
      key: FIELD_LOOP_PREFIX + 'telekinesis', fieldId: -3, kind: 'telekinesis',
      recipeId: 'sfx_telekinesis_hum', gain: 0.24, trackId: state.playerId, envelope: 1,
      pitch: Math.max(0.7, 1 - 0.06 * (hold.boxes?.length || 0)), phase: 'active', position: player,
    });
  }
  // One approach voice follows the nearest closing body. Primary and secondary
  // mirrors come from the same launch watch, and may name the same body.
  if (gyre && (gyre.launchedId != null || gyre.balls?.length)) {
    const velocity = state.entities?.get(state.playerId)?.vel;
    let winner = null, nearest2 = HEARING_FAR2;
    for (let i = -1; i < (gyre.balls?.length || 0); ++i) {
      const b = i < 0 ? gyre.ballPos : gyre.balls[i];
      const id = i < 0 ? gyre.launchedId : b?.id;
      if (!b || id == null || (i >= 0 && id === gyre.launchedId)) continue;
      const dx = b.x - px, dz = b.z - pz;
      const d2 = dx * dx + dz * dz;
      if (!(d2 > 0 && d2 <= nearest2)) continue;
      const vx = ((i < 0 ? gyre.ballVx : b.vx) || 0) - (velocity?.x || 0);
      const vz = ((i < 0 ? gyre.ballVz : b.vz) || 0) - (velocity?.z || 0);
      const distance = Math.sqrt(d2);
      const closing = -(vx * dx + vz * dz) / distance;
      if (!(closing > 0)) continue;
      nearest2 = d2;
      const mass = (i < 0 ? gyre.ballMass : b.mass) || 0;
      const ttl = i < 0 ? gyre.ballTtlLeftS : b.ttlS;
      const life = GYRE_SNARE.ballTtlWarnS > 0 && Number.isFinite(ttl)
        ? clamp(ttl / GYRE_SNARE.ballTtlWarnS, 0, 1) : 1;
      winner = {
        key: FIELD_LOOP_PREFIX + 'gyreBall', fieldId: -2, kind: 'gyreBall',
        recipeId: 'sfx_field_loop_gyre_ball', gain: 0.24, trackId: id,
        envelope: Math.min(1, 0.5 + mass / 2400) * (0.55 + 0.45 * life) * Math.min(1, closing / 40),
        pitch: 1 + 0.55 * Math.min(1, closing / (distance + 36)),
        phase: 'active', position: { x: b.x, z: b.z },
      };
    }
    if (winner) out.push(winner);
  }
  // The early-out covers the field-record scan only — the Gyre Snare spec below must
  // still evaluate on an empty belt, or the beam hum is silent until another field
  // loop happens to be running.
  if (Array.isArray(active) && active.length) {
  const first = out.length;
  const entities = state.entities;
  for (const rec of active) {
    if (!rec || rec.id == null) continue;
    const spec = FIELD_LOOP_RECIPES[rec.kind];
    if (!spec) continue;
    const envelope = fieldLoopEnvelope(rec);
    if (!(envelope > 0)) continue;
    const source = rec.sourceId != null && entities && typeof entities.get === 'function'
      ? entities.get(rec.sourceId)
      : null;
    const pos = (source && source.alive !== false && source.pos) || rec.center || null;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) continue;
    const dx = pos.x - px, dz = pos.z - pz;
    const distance2 = dx * dx + dz * dz;
    if (distance2 > HEARING_FAR2) continue;
    // At most two anchors per kind: the nearest full, its nearest neighbour
    // under it. A crowd of wells cannot spend every field slot before a shove.
    let same = 0, far = -1, sameFar = -1;
    for (let i = first; i < out.length; ++i) {
      if (far < 0 || out[i].distance2 > out[far].distance2) far = i;
      if (out[i].kind !== rec.kind) continue;
      ++same;
      if (sameFar < 0 || out[i].distance2 > out[sameFar].distance2) sameFar = i;
    }
    const replace = same >= 2 ? sameFar : out.length - held >= FIELD_LOOP_CAP ? far : -1;
    if (replace >= 0 && distance2 >= out[replace].distance2) continue;
    out[replace >= 0 ? replace : out.length] = {
      distance2,
      key: fieldLoopKey(rec.id),
      fieldId: rec.id,
      kind: rec.kind,
      recipeId: spec.recipeId,
      gain: spec.gain,
      trackId: source && source.alive !== false ? rec.sourceId : null,
      envelope,
      phase: rec.phase || 'active',
      position: pos,
    };
  }
  for (let i = first; i < out.length; ++i) {
    for (let j = first; j < i; ++j) {
      if (out[j].kind === out[i].kind) {
        const far = out[i].distance2 < out[j].distance2 ? j : i;
        out[far].envelope *= 0.3;
      }
    }
  }
  }
  // The Gyre Snare lash isn't a field record, but it owns the same sustained-voice
  // contract: a live beam gets one quiet glassy loop anchored on the maw, envelope
  // riding strain01 so the hum tightens as the clump nears the slip point.
  if (gyre && gyre.phase && gyre.phase !== 'off' && out.length - held < FIELD_LOOP_CAP) {
    const strain = Number.isFinite(gyre.strain01) ? gyre.strain01 : 0;
    // Katamari escalation arc: the loop's envelope (which also drives its pitch — a
    // winding field spins up) rides clump mass, so the hum swells and sharpens as
    // the ball grows instead of mass staying ear-invisible until the FULL chime.
    // Gated to holding/launching: clumpMass deliberately keeps a still-flying
    // ball's frozen mass during 'beaming' — the presentation HOLD-gates the same
    // ledger so an empty funnel reads empty; the hum must not swell over a ball
    // the lash no longer holds.
    const massLive = gyre.phase === 'holding' || gyre.phase === 'launching';
    const massFrac = massLive && Number.isFinite(gyre.clumpMass) && Number.isFinite(gyre.maxClumpMass) && gyre.maxClumpMass > 0
      ? Math.min(1, gyre.clumpMass / gyre.maxClumpMass) : 0;
    // The coil's own term: strain01 publishes 0 through LAUNCH, so without this
    // the hum sags to its mass floor through the ~183 ms pull-back — exactly the
    // beat the visuals tense hardest for. It crests into the crack instead.
    const windup = Number.isFinite(gyre.launchWindup01)
      ? Math.min(1, Math.max(0, gyre.launchWindup01)) : 0;
    // The countdown joins the voice too: the hum thins inside the same fuseWarnVisS
    // window the HUD ·Ns/bar and the glass's fuseDim already telegraph — the file's
    // own countdown-in-the-voice contract (see the ball rumble's pTtlWarn sag below).
    // A pad-and-ears player feels the fuse dying instead of only seeing it.
    const fuseS = Number.isFinite(gyre.fuseS) ? gyre.fuseS : 0;
    const fuseTerm = fuseS > 0 && fuseS < GYRE_SNARE.fuseWarnVisS
      ? 0.55 + 0.45 * (fuseS / GYRE_SNARE.fuseWarnVisS) : 1;
    // The hum's seat rides the load: during HOLD the clump orbits up to ~72 wu
    // off the maw, and through the coil the payload visibly drags aft — the
    // voice follows the mass the player is watching in both windows.
    const pos = gyre.phase === 'holding' && gyre.corePos && Number.isFinite(gyre.corePos.x)
      ? gyre.corePos
      : (gyre.phase === 'launching' && gyre.ballPos && Number.isFinite(gyre.ballPos.x)
        ? gyre.ballPos
        : (gyre.maw && Number.isFinite(gyre.maw.x) ? gyre.maw : null));
    if (pos) {
      out.push({
        key: FIELD_LOOP_PREFIX + 'gyre',
        fieldId: -1,
        kind: 'gyre',
        recipeId: 'sfx_field_loop_gyre',
        gain: 0.2,
        // Track the ship, not the maw: an untracked positional loop freezes its pan at
        // beam-on heading (the maw rides ~200 wu out, exactly the pan-radius boundary),
        // so a 90° turn would leave the hum in the wrong ear. A nose-mounted lash hums
        // centered on the hull — honest, and it dies with the player like any track.
        trackId: state.playerId,
        // Rescaled so the payload arc survives the warn band: the old weights
        // (0.35+0.65·strain+0.22·massFrac+0.25·windup) hit the 1.0 clamp on
        // strain alone, killing mass/windup grading exactly at the crest. The
        // basin term lets a loading funnel thicken the voice before the catch —
        // ears join the uNet shimmer/disc kick eyes already got for the fill.
        envelope: Math.min(1, 0.3 + 0.45 * strain + 0.15 * massFrac + 0.1 * windup
          + 0.05 * Math.min(1, (Number.isFinite(gyre.basinCount) ? gyre.basinCount : 0) / 3)) * fuseTerm,
        // Heavier load = deeper voice: the hum sags ~13% under a capped moon,
        // the same arc the thrown ball's rumble already grades by mass. The
        // spec pitch folds into the loop's envelope-driven rate (no new infra).
        pitch: 1 - 0.13 * massFrac,
        phase: 'active',
        position: pos,
      });
    }
  }
  return out;
}

function stopLoop(host, key) {
  const rt = host && host.rt;
  if (!rt || !rt.loops) return false;
  const voice = rt.loops[key];
  if (!voice) return false;
  if (typeof host._endLoopVoice === 'function') host._endLoopVoice(voice);
  delete rt.loops[key];
  return true;
}

function startFieldLoop(host, spec) {
  const rt = host && host.rt;
  if (!rt || !rt.loops || spec == null || spec.key == null) return null;
  if (rt.loops[spec.key]) return rt.loops[spec.key];
  if (typeof host._startLoopVoice !== 'function') return null;
  const entity = spec.trackId != null && host.state && host.state.entities && typeof host.state.entities.get === 'function'
    ? host.state.entities.get(spec.trackId)
    : null;
  const voice = host._startLoopVoice(spec.recipeId, spec.position, spec.gain, {
    entity,
    follow: true,
    trackId: spec.trackId,
    busName: 'combat',
  });
  if (!voice) return null;
  voice.trackId = spec.trackId;
  voice.loop = true;
  voice.busName = 'combat';
  voice.role = 'combat';
  voice._fieldKey = spec.key;
  voice._fieldEnvelope = spec.envelope;
  voice._fieldPitch = fieldLoopPitch(spec.envelope) * (spec.pitch || 1) * (rt._bulletTimePitch || 1);
  voice._statusScale = 1;
  rt.loops[spec.key] = voice;
  if (typeof host._setVoiceRate === 'function') host._setVoiceRate(voice, voice._fieldPitch);
  if (typeof host._markLoopPositionDirty === 'function') host._markLoopPositionDirty();
  return voice;
}

export function stopAllFieldLoops(host) {
  const rt = host && host.rt;
  if (!rt || !rt.loops) return 0;
  let n = 0;
  for (const key of Object.keys(rt.loops)) {
    if (isFieldLoopKey(key) && stopLoop(host, key)) n++;
  }
  return n;
}

const _wanted = [];

export function syncFieldAudioLoops(host) {
  if (!host || !host.state || !host.rt) return;
  const rt = host.rt;
  if (!rt.loops) return;
  const wanted = collectFieldLoopSpecs(host.state, _wanted);
  const keep = new Set(wanted.map((row) => row.key));
  for (const key of Object.keys(rt.loops)) {
    if (isFieldLoopKey(key) && !keep.has(key)) stopLoop(host, key);
  }
  for (const spec of wanted) {
    const existing = rt.loops[spec.key];
    if (existing) {
      // The primary gyreBall key is fixed but its subject isn't: when the watch
      // promotes a different ball into launchedId, the live voice's follow/
      // trackId still points at the retired corpse — re-bind instead of riding
      // the wrong ball until the loop self-ends.
      if (existing.trackId !== spec.trackId) {
        stopLoop(host, spec.key);
        startFieldLoop(host, spec);
        continue;
      }
      existing._fieldEnvelope = spec.envelope;
      existing._statusScale = 1;
      const pitch = fieldLoopPitch(spec.envelope) * (spec.pitch || 1) * (rt._bulletTimePitch || 1);
      if (Math.abs((existing._fieldPitch || 1) - pitch) > 0.02 && typeof host._setVoiceRate === 'function') {
        host._setVoiceRate(existing, pitch);
        existing._fieldPitch = pitch;
      }
      continue;
    }
    startFieldLoop(host, spec);
  }
}

export function bindFieldAudio(host, bus) {
  if (!host || !bus || typeof bus.on !== 'function') return;
  bus.on('fields:ended', (payload) => {
    if (payload && payload.fieldId != null) stopLoop(host, fieldLoopKey(payload.fieldId));
  });
  bus.on('fields:cleared', () => stopAllFieldLoops(host));
  bus.on('fields:specialistDisrupt', () => stopAllFieldLoops(host));
  bus.on('sector:exit', () => stopAllFieldLoops(host));
  bus.on('sector:enter', () => stopAllFieldLoops(host));
  bus.on('game:new', () => stopAllFieldLoops(host));
  bus.on('game:newGame', () => stopAllFieldLoops(host));
  bus.on('save:loaded', () => stopAllFieldLoops(host));
  // Pause must be quiet: kill field loops now; the next sync pass re-arms fields still live.
  bus.on('sim:pause', () => stopAllFieldLoops(host));
  host._syncFieldAudio = () => syncFieldAudioLoops(host);
}
