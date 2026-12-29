// The Gyre Snare — held-key telekinetic grav-lash ("katamari tractor beam").
//
// Owns the whole verb end to end (see src/data/gyreSnare.js for the authored tuning):
//
//   beam    — while the verb is held, a glassy cone leads from the nose to a maw point a
//             fixed distance ahead. Bodies inside the maw's basin are yanked toward it
//             (coupling-scaled: light mass zips, heavies shrug — same contract as fields).
//             Asteroid-field rocks inside the basin are promoted so belt gravel feeds it.
//   hold    — the first absorbable body to reach the maw's heart SNAGS into the clump core.
//             The core is spring-bound to a slow orbit slot revolving around the maw, damped
//             against the ship's frame so the ball tracks wherever the ship flies. A suck
//             band around the core drags more absorbables in and MERGES them into the ball
//             (mass union, volumetric radius growth, member ledger for VFX lumps).
//   launch  — releasing the verb bowls the clump along the nose at a fixed Δv; the impulse
//             carries player provenance so the collision-damage pipeline credits the pilot.
//
// Ownership: writes only its own runtime subtree (state.gyreSnare — runtime mirror, never
// serialized), plus body commands through the physics membrane (queuePhysicsImpulse /
// queuePhysicsTorqueImpulse / writePhysicsBodyResponse — additive, never overwriting pilot
// control). The player's own hull is never pulled and never damaged by its own clump.
// Determinism: no rng, no wall clock — all wobble is a pure function of state.simTime and
// the (deterministic-order) spatial query results.

import { finite, clamp } from '../core/math.js';
import { queryPhysicalBodies, deliverPhysicalImpulse } from '../combat/physicalEffects.js';
import { couplingScale } from '../core/fields/fieldKernel.js';
import {
  queuePhysicsImpulse,
  queuePhysicsTorqueImpulse,
  syncDerivedPhysicsMass,
  isDynamicPhysicsBodyEntity,
} from '../core/physicsAuthority.js';
import {
  recordImpulseProvenance,
  holdImpulseProvenance,
  clearImpulseProvenance,
} from '../combat/impulseKernel.js';
import { queryAsteroidField, promoteAsteroidFieldRock } from '../world/asteroidField.js';
import { occupantGenerationOf } from '../core/entity.js';
import { GYRE_SNARE, GYRE_EVENTS, GYRE_ABSORBABLE_TYPES } from '../data/gyreSnare.js';
import { environmentMaterialOf } from '../data/environmentMaterials.js';
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import {
  MATTER_REFUSAL, explainRefusal, createCaptureLedger, memberRef, refMatches, grownRadius, launchPlan, burstPlan,
  makeBody, mergeBodies, mergeImpulse, solidInertia, springAccel, glancingImpulse,
} from '../matter/aggregateMass.js';
import {
  matterRefusal, matterMass, matterRadius, matterIsDynamic, hasProtectedContent,
} from '../matter/aggregateEligibility.js';
import { planMeal, applyMeal } from '../matter/aggregateCapture.js';
import { stashLifetime, restoreLifetime } from '../matter/aggregateLifetime.js';
import { SURVIVAL_MUTATOR_BY_ID } from '../data/survivalMutators.js';

const D = GYRE_SNARE;
const TICKS_PER_S = 60; // sim tick -> simTime ratio shared by the provenance hold
                        // windows. This is the codebase-wide 60 Hz step convention
                        // (coreSystem advances simTime by dt=1/60; fieldKernel defaults
                        // the same), not a local magic number — the seconds→ticks
                        // conversions below assume it as a system contract.
const PHASE = Object.freeze({ OFF: 'off', BEAM: 'beaming', HOLD: 'holding', LAUNCH: 'launching' });
const ABSORBABLE = new Set(GYRE_ABSORBABLE_TYPES);
// Types the beam's gravity never touches at all (the pull pass is for loose world mass).
// Deliberately absent: 'projectile' — incoming fire eats the courtesy tug and bends into
// the maw (wedge ≈ wedgeAccel·couple·wedgeFalloff·(1−lipT) ≈ ≤100 wu/s²; basin ≈ 380).
// Emergent point-defense is part of the weapon's identity: you can sweep a volley aside
// while winding up the ball, at cap cost.
const PULL_SKIP_TYPES = new Set(['station', 'fx', 'fieldEmitter', 'massSeed', 'masslineSnareAnchor', 'masslineSnare']);
// …except drones, which DO get tugged lightly (coupling-shrugged) — they're listed in neither set.
const WEAPON_ID = 'wpn_gyre_snare';
const PROV_TAG = 'gyre_snare';
// Hull Accretion (mutator `hull_accretion`): the snag sticks instead of bowling. The
// carried clump rides a hull-fixed slot, release merges the core into the player
// through the same planMeal/applyMeal attach call absorbs use, and the stuck tonnes
// stay on the hull until the run ends. Caps live on the mutator row
// (src/data/survivalMutators.js); the numbers here are the flight-load grades.
const ACCRETION_MUTATOR_ID = 'hull_accretion';
const ACCRETION_WEAPON_ID = 'wpn_hull_accretion';
const ACCRETION_DEFAULT_MAX_BODIES = 12;
const ACCRETION_DEFAULT_MAX_MASS = 240;
const ACCRETION_YAW_DAMP_PER_S = 4.5; // counter-torque grade at full stuck mass: flight
                                       // force/torque scale with live physicsBody mass, so
                                       // grown mass alone cancels out of the helm — the
                                       // turn-rate drop rides this damping lane instead
const ACCRETION_LIN_DAMP_PER_S = 0.5;
const ACCRETION_IMPACT_SCALE_PER_FRAC = 2; // ram scale 1 → 3× across the stuck-mass cap
const ACCRETION_STICK_K_MULT = 2.2;        // hull slot spring vs the loose orbit spring

// The shared matter predicates (src/matter/aggregateEligibility.js) — Gyre and the Pull collector
// ask the same questions in the same order and speak the same refusal vocabulary.
const entityMass = matterMass;
const entityRadius = matterRadius;
const isDynamic = matterIsDynamic;
const GYRE_RULES = Object.freeze({ types: ABSORBABLE, maxRadius: D.maxClumpRadius });

// null = may join; otherwise a MATTER_REFUSAL code. The historical 'too-heavy' / 'protected'
// strings are unchanged (HUD + tests compare them); 'unavailable' is now split into the specific
// reasons (anchored / collectible / not-matter / claimed / unavailable).
function ingestionReason(e) {
  return matterRefusal(e, GYRE_RULES);
}

/** Capacity is the member ledger, not tonnage: a full ball stops eating AND pulling. */
function clumpFull(rt) {
  return rt.members.length >= D.maxAbsorbRecords;
}

// Launch ledgers serialize. Keep transient life and contact data with the
// live ledger entries only, including when they change presentation lanes.
const mealSamples = new WeakMap();
function displayedMembers(ledger, state, out, limit = D.maxAbsorbRecords) {
  if (!ledger) return null;
  out.length = Math.min(ledger.length, limit);
  for (let i = 0; i < out.length; i++) {
    const member = ledger[i];
    const sample = mealSamples.get(member);
    out[i] = member;
    if (!sample) continue;
    const replacement = state.entities.get(sample.seat.id);
    if (replacement && occupantGenerationOf(replacement) !== sample.seat.occupantGeneration) {
      mealSamples.delete(member);
      continue;
    }
    out[i] = sample.simTime === state.simTime ? sample.contact : sample.seat;
  }
  return out;
}

const REFUSE_KEYS = Object.freeze(['protected', 'too-heavy', 'anchored', 'collectible', 'claimed', 'saturated']);
// Which refusal the pilot is told about first when several stand in the net at once.
const REFUSE_PRIORITY = Object.freeze(['saturated', 'too-heavy', 'anchored', 'protected', 'collectible', 'claimed']);

function resetRefuse(rt) {
  const r = rt.refuse;
  for (let i = 0; i < REFUSE_KEYS.length; i++) r[REFUSE_KEYS[i]] = 0;
}

/** Count a refusal this tick. Codes that are not pilot-meaningful (not-matter, unavailable) are ignored. */
function tallyRefusal(rt, code) {
  if (code != null && Object.prototype.hasOwnProperty.call(rt.refuse, code)) rt.refuse[code] += 1;
}

function topRefusal(refuse) {
  for (let i = 0; i < REFUSE_PRIORITY.length; i++) if (refuse[REFUSE_PRIORITY[i]] > 0) return REFUSE_PRIORITY[i];
  return null;
}

function freshRuntime() {
  return {
    phase: PHASE.OFF,
    wasHeld: false,
    // A cap_dry close already narrated itself ('drained — clump away/lash off');
    // while the key is still down the re-armed rising edge must not double-narrate
    // 'needs charge to wake'. Clears when the key releases.
    dryDenyDone: false,
    beamWake: 0,           // s since BEAM opened — the basin's pull ramps in over the
                           // cone's own ~150 ms projection so the physics edge and
                           // the drawn edge agree (a body doesn't slide pre-reach)
    // Clump ledger (hold phase): the core entity + what it has eaten.
    coreId: null,
    coreGeneration: null, // original occupant, shared by HOLD and the launch coil/burst
    clumpMass: 0,          // t — bookkeeping mass (base core + absorbed members)
    clumpRadius: 0,        // wu — volumetric union radius (for visuals/absorb tests)
    members: [],           // bounded absorb records for the clump lumps VFX
    // The capture transaction ledger (src/matter/aggregateMass.js): a body is RESERVED here before
    // any mass moves, so a reentrant event, a repeated contact or a save callback cannot count it
    // twice. Bounded to the member capacity; generation-safe refs; reset with the clump.
    capture: createCaptureLedger({ capacity: D.maxAbsorbRecords }),
    nextAbsorbTick: 0,     // earliest tick the next meal may merge (D.absorbGapTicks stagger)
    // Per-tick refusal tally by MATTER_REFUSAL code (published as pub.refusals): why the net is not
    // taking something. Reset every tick the tool is live; edge-latched cues ride `refuseLatched`.
    refuse: { protected: 0, 'too-heavy': 0, anchored: 0, collectible: 0, claimed: 0, saturated: 0 },
    refuseLatched: { protected: false, anchored: false, collectible: false, saturated: false },
    absorbDir: { x: 0, z: 0 }, // newest meal's approach dir — UNBOUNDED channel (the
                             // ledger caps at 28; a frozen gulp dir past that is stale)
    absorbRadius: 0,       // biggest meal's collider radius this tick — the gulp reads scale by it
    // Launch bookkeeping.
    launchLeft: 0,         // ticks of the launch impulse burst still owed
    launchWindup: 0,       // ticks of the pre-burst coil (anticipation) still owed
    launchWindupTotal: 0,  // ticks the coil started at — mass-graded at _launch; the
                           // windW01/launchWindup01 channels + tick-1 latch read THIS,
                           // not the flat field, or a graded coil would over-hold the channels
    launchCarry: 0,        // aft-velocity the coil left on the ball — repaid inside the burst
                           // so authored launchSpeed is the FINAL flight speed, not the impulse sum
    launchFwd: 0,          // raw dir-projection velocity at first burst tick — the honest thrown
                           // speed = launchSpeedEff + max(0, launchFwd) (hot bowl rides free)
    launchSpeedEff: 0,     // wu/s — launchSpeed after the throw-mass penalty; computed in
                           // _launch off the frozen ballMass, reset in _finishLaunch
    launchDir: { x: 1, z: 0 },
    launchedId: null,      // the ball in flight (TTL/telemetry only — it is a free body)
    ballId: null,          // survives LAUNCH→OFF until the thrown clump despawns (mirror track)
    ballIds: [],           // bounded watch list of every live launched id — second launches and
                           // boundary reloads can't orphan a gyreLaunched mark + weapon scale
    ballMass: 0,           // t — clump mass frozen at launch so the ball's HUD/VFX keeps it
    ballMembers: null,     // frozen member ledger — the glass lumps ride the thrown ball to its grave
    ballClumpRadius: 0,    // wu — clump radius frozen at launch (same deal as ballMass)
    ballAbsorbs: 0,        // total absorbed count frozen at launch (HUD's ×N stays honest)
    totalAbsorbed: 0,      // absorbs ever merged into this clump — NOT bounded by the VFX ledger
    lastAbsorbCueS: -1e9,  // simTime of the last absorb tick — gates the glass-tick cue rate
    strainCueLatched: false, // gyre_snare_strain fires once per strain excursion
    strainCueNextTick: 0,    // the sustain retrigger — a held excursion keeps a voice
    fuseCueLatched: false,   // the fuse-low warning fires once per hold
    basinCatchLatched: false, // the first basin catch ticks once per empty->net edge
    tooHeavyLatched: false,   // the first UNEATABLE net fill ticks once too — sibling edge
    tooHeavyLane: null,       // 'basin' | 'suck' — which lane counted the newest too-heavy (positions its tick)
    catchTickPeak: 0,         // escalation ratchet — quieter count-graded ticks fire on each new shown +N peak
    prevBasinN: 0,            // last-published basin count — the re-tick's position follows whichever lane grew
    prevSuckN: 0,             // same for the annulus half
    orbitSeed: 0,          // per-CORE orbit phase (stable id hash) — different cores get different start angles, any id type
    orbitAngle: 0,         // integrated orbit phase — advanced by orbitRateEff·dt per hold tick so a ponderous-arc rate derate can't phase-jump the slot (rate × absolute t would lurch the clump on every absorb)
    orbitDir: 1,           // ±1 — revolution direction from the same hash, so successive clumps don't all circle one way
    swirlBlend: 1,         // eased stir sign — chases orbitDir over ~0.5 s (dt·4 across a range of 2) so a snag can't flip the funnel's spiral mid-feed
    tornTrack: null,       // {id, ticks} — a strain-freed core's last ~0.5 s: the close lets the lash visibly LOSE the ball
    basinCount: 0,         // absorbables inside the cone — feeds the "×N IN NET" anticipation
    basinMass: 0,          // heaviest counted meal this tick — grades the first-fill whisper
    suckCount: 0,          // absorbables in the clump's suck annulus during HOLD (the +N read's second half)
    fullCueLatched: false, // gyre_snare_full fires once per clump on first cap-crossing
    basinSpots: [],        // bounded {x,z,r,k} of bodies actually being dragged — the victim-side pull glow
    towCount: 0,           // non-absorbable bodies under tow this tick — loot the beam drags but never eats
    towLatched: false,     // the 0->1 tow edge ticks once — the last silent arrival class
    towLane: null,         // 'basin' | 'suck' — positions the tick where the tow was counted
    deflectCount: 0,       // projectiles the cone is bending this tick — the weapon's only
                           // defensive payoff; its own ledger so it never masquerades as tow
    deflectLane: null,     // 'basin' | 'suck' — positions the 0->1 tick where the bend happened
    deflectLatched: false, // the 0->1 deflect edge ticks once, latch symmetry with tow
    ballOverflow: 0,       // live marked balls evicted past ballWatchMax — they keep their
                           // marks+credit to TTL but leave the watch ledger, so the HUD
                           // names the silent tail instead of letting it die invisible
    overflowSweepT: 0,     // ~2x/s recount gate in _sweepBallWatch — the tail is body-scoped
    prevPreyD: Infinity,   // last tick's closest absorbable-to-maw distance — the pre-snag
                           // riser only speaks while it CLOSES (orbiters at a fixed seat never chirp)
    snagRiserT: 0,         // ~5-tick gate between riser emits — shimmer, not chatter
    tooHeavyCount: 0,      // whole bodies that cannot fit; never promise them as the next meal
    holdLag: 0,            // wu — core's distance off its orbit slot: the spring's residual error,
                           // a mild second-order tension read for ordinary dragging (strained only
                           // trips past holdStrainDist — lag shades the glass before that)
    dropReason: null,      // last _drop cause ('strained', 'released', ...) — presentation reads it for the close shape
    thrownSeq: 0,          // monotonic throw counter — published as thrownTick: a render frame
                           // spanning two sim ticks still sees the changed value, where the
                           // one-tick thrownBeat flag would flip true->false between reads.
                           // Never reset on drop/finish — 'larger than last seen' IS the edge.
    // Hull Accretion ledger (mutator only; inert otherwise): tonnes/bodies already
    // merged into the player hull, the VFX member list that rides the hull after the
    // transfer, the captured pre-accretion hull body, and the carried clump's
    // ship-frame stick bearing. Reset only by detach (run end/death/boundary) — a
    // plain beam drop must not shed stuck mass.
    hullStuckMass: 0,
    hullStuckBodies: 0,
    hullMembers: [],
    hullBase: null,        // { mass, inertia } captured before the first growth
    stickBearing: 0,       // snag angle in ship frame (world angle − player rot)
    stickReady: false,
  };
}

export const gyreSnare = {
  name: 'gyreSnare',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    (this.helpers.lightAreas ||= new Map()).set('gyreSnare', (put, _field, state) => this._rowAreas(put, state));
    this._rt = freshRuntime();
    // thrownSeq must never regress across a same-state destroy->init: the pub
    // mirror survives a system reload and consumers latch 'larger than last
    // seen' — a fresh zero would swallow every throw until it re-climbed the
    // stale watermark. Seed from the surviving channel.
    this._rt.thrownSeq = finite(this.state.gyreSnare && this.state.gyreSnare.thrownTick);
    // Same-state destroy->init (system reload without a save/sector boundary): strip any
    // gyreCore residue AND re-seed the ball watch list from serialized gyreLaunched marks —
    // a live launched ball keeps its retire pass so a later adoption can't orphan the mark.
    this._sweepBoundaryResidue();
    this._scratch = [];
    this._fieldRocks = [];
    // Shared discovery supplies every live physical recipient (including hulls). Compact belt
    // records enter through the bounded maw/annulus promotion passes below; allowing discovery
    // to promote them first would bypass their nearest-first 4/2 body budgets on dense fields.
    this._livePhysicalQuery = { contains: (body) => this.state.entities?.get(body.id) === body };
    this._spotScratch = []; // basinSpot candidates — collected in the pull pass, sorted by pullK,
                            // then the top basinSpotMax publish (strongest grips glow first)
    this._subs = [];
    if (this.bus && typeof this.bus.on === 'function') {
      const on = (name, fn) => this._subs.push(this.bus.on(name, fn));
      // Runtime-only tool: a load/new-sector/new-game boundary always drops the beam cold.
      // The clump (if any) stays a live free body — dropping just releases it.
      on('save:loaded', () => this._drop('save_loaded'));
      on('game:newGame', () => this._drop('new_game'));
      on('sector:exit', () => this._drop('sector_exit'));
      // The sim stands still while docked, so the lash lets go here or it throws on the way out.
      on('dock:docked', () => this._drop('player_docked'));
      // Round end sheds stuck mass with the run (the carry is freed alive by the
      // drop; transferred tonnes restore — no orphan colliders past the run).
      on('run:ended', () => { this._drop('run_ended'); this._detachAccretion(); });
      // A thrown aggregate that strikes a loose body OFF-CENTRE spins it (packet 05): the solver's
      // contact is frictionless, so without this an off-centre hit moves a rock and turns nothing.
      on('physics:impact', (p) => this._onBallImpact(p));
    }
  },

  /** Grip of the thrown rubble on what it grazes: equal-and-opposite tangential impulse + torque. */
  _onBallImpact(p) {
    const state = this.state;
    if (!state || !state.entities || !p) return;
    const a = state.entities.get(p.aId), b = state.entities.get(p.bId);
    let ball = null, other = null;
    if (a && a.alive !== false && a.data && a.data.gyreLaunched) { ball = a; other = b; }
    else if (b && b.alive !== false && b.data && b.data.gyreLaunched) { ball = b; other = a; }
    if (!ball || !other || other.alive === false || other.id === state.playerId || !other.pos || !ball.pos) return;
    if (other.data && other.data.gyreLaunched) return; // two thrown balls: not a graze, a collision
    if (other.type === 'projectile' || other.type === 'fx' || other.physicsBody === false) return;
    if (isAnchoredPhysicalBody(other) || !isDynamic(other)) return;
    const J = finite(p.impulse);
    if (!(J > 0)) return;
    // One graze is one application: the solver reports a few events while the pair stays in contact.
    const tick = state.tick | 0;
    const seen = this._glanceSeen || (this._glanceSeen = new Map());
    const last = seen.get(other.id);
    if (last !== undefined && tick - last < D.glanceGapTicks) return;
    if (seen.size >= 32) seen.clear(); // bounded: forgetting only re-arms a graze
    seen.set(other.id, tick);
    const snap = (e) => ({
      m: entityMass(e), x: e.pos.x, z: e.pos.z, vx: finite(e.vel && e.vel.x), vz: finite(e.vel && e.vel.z),
      w: finite(e.angVel), r: entityRadius(e),
      I: finite(e.physicsBody && e.physicsBody.inertiaY) || solidInertia(entityMass(e), entityRadius(e)),
    });
    const g = glancingImpulse(snap(ball), snap(other), J, undefined, this._glanceScratch || (this._glanceScratch = {}));
    if (!(g.jt > 0)) return;
    const evidence = this._evidence(state.tick);
    queuePhysicsImpulse(other, { x: g.tx * g.jt, y: 0, z: g.tz * g.jt }, evidence);
    queuePhysicsImpulse(ball, { x: -g.tx * g.jt, y: 0, z: -g.tz * g.jt }, evidence);
    if (g.torqueB) queuePhysicsTorqueImpulse(other, { x: 0, y: g.torqueB, z: 0 }, evidence);
    if (g.torqueA) queuePhysicsTorqueImpulse(ball, { x: 0, y: g.torqueA, z: 0 }, evidence);
  },

  destroy() {
    for (const off of this._subs || []) { if (typeof off === 'function') off(); }
    this._subs = [];
    // Same-state destroy->init (system reload without a save/sector boundary): clear the
    // tracked core's mark first (its authored stashes are current-timeline and restore),
    // then sweep untracked residue — a held body left marked is pull/snag/suck-immune
    // forever, and a stashless ex-core is immortal debris.
    this._detachAccretion();
    this._clearCoreMark();
    this._rt = freshRuntime();
    // Sweep AFTER the fresh runtime: the sweep re-adopts live marked balls into
    // rt.ballIds/ballId — sweeping first seeded the discarded runtime instead.
    this._sweepBoundaryResidue();
  },

  // ── entry points used by tests / other systems ─────────────────────────────────
  isActive() { return this._rt.phase !== PHASE.OFF; },

  /** Drop the beam without launching (death, dock, save/sector boundary, strain break). */
  _drop(reason) {
    const rt = this._rt;
    const wasOff = rt.phase === PHASE.OFF;
    const coreId = rt.coreId;
    const droppedCore = this._heldCore(this.state);
    const boundary = reason === 'save_loaded' || reason === 'new_game' || reason === 'sector_exit';
    if (boundary) {
      // The tracked core is current-timeline: clear its mark through the normal path so
      // its authored lifetime stashes restore (a same-state reload must not leave it
      // immortal stasis debris). The sweep then handles only UNTRACKED residue: cores are
      // never flags.persistent, so a real save can't serialize data.gyreCore and a fresh
      // state swap can't resurrect it — but any path that rebuilds the entity map without
      // our bookkeeping (fixture replay, a future persistent core type, a same-state
      // reload) must not leave a residue flag making a body pull/snag/suck-immune forever.
      // gyreLaunched stays: a ball mid-flight in the save is still a launched body (it
      // despawns on its own schedule).
      this._clearCoreMark();
    } else if (!wasOff) {
      this._clearCoreMark();
    }
    // Boundaries, run end and pilot loss shed stuck hull mass (transferred tonnes
    // restore on the pre-boundary hull; a post-load hull carries no stash of ours).
    if (boundary || reason === 'run_ended' || reason === 'player_lost') this._detachAccretion();
    const droppedPhase = rt.phase;
    const droppedMass = rt.clumpMass;
    // Coil-abort capture (before the ledger reset zeroes it): a non-boundary
    // drop during LAUNCH with launchLeft still full means _launch committed
    // the ball's arming stamps — gyreLaunched, up-to-8× impact scale, the
    // lash deadline, kill credit — but zero burst ticks ever fired. Handed
    // back below like any interrupted adoption; otherwise it would park at
    // the coil anchor for ballTtlS as a live attributed mine. The victim must
    // be launch-OWNED (rt.coreId), not promote-managed (rt.launchedId) — the
    // same guard the LAUNCH lane keeps: if the throwing ball retired mid-coil
    // and a survivor was promoted, that survivor is still legitimately flying
    // and must NOT be handed back; the throwing ball's own retire lane
    // already shed it. On divergence there is no abort victim at all.
    const coilAbortId = !boundary && droppedPhase === PHASE.LAUNCH
      && rt.launchLeft === D.launchTicks && rt.launchedId === rt.coreId && droppedCore
      ? rt.coreId : null;
    // The tear snap's whip scale — captured before the reset zeroes clumpRadius
    // (which would unfloor the ponderous rate). Strain drops only.
    let droppedDir = 1, droppedOrbitR = 0, droppedRate = 0, droppedClumpR = 0;
    if (!wasOff && reason === 'strained') {
      droppedDir = rt.orbitDir;
      droppedOrbitR = Math.max(D.orbitRadiusMin, rt.clumpRadius * D.orbitRadiusScale);
      droppedRate = this._orbitRate(rt);
      droppedClumpR = rt.clumpRadius; // the whip grades on the clump it WAS
    }
    // Guard on wasOff: a drop landing while already OFF isn't a close — it
    // must not stomp the previous close's reason (a strain break's 'strained'
    // re-dressed as 'not_flight' under a dock a few ticks later) or truncate
    // the torn-follow its ~0.5 s window is still playing out.
    if (!wasOff) rt.dropReason = reason || 'dropped'; // a strain break is a tear, not a polite release — the close reads the reason
    rt.phase = PHASE.OFF;
    rt.coreId = null;
    rt.coreGeneration = null;
    rt.clumpMass = 0;
    rt.clumpRadius = 0;
    rt.members.length = 0;
    rt.capture.reset();
    rt.absorbDir.x = 0; rt.absorbDir.z = 0; rt.absorbRadius = 0;
    rt.launchLeft = 0;
    rt.launchWindup = 0;
    rt.launchWindupTotal = 0;
    rt.launchCarry = 0;
    rt.launchFwd = 0;
    rt.launchSpeedEff = 0;
    rt.launchDir.x = 1; rt.launchDir.z = 0; // ledger symmetry — dead data, but nothing stale survives a boundary drop mid-burst
    rt.launchedId = null;
    if (coilAbortId != null) {
      // The ball leaves the watch ledger with its marks — the retire pass
      // never re-enters it and the mirror retires via ballId like an
      // ordinary adoption (alive, unmarked → no grave).
      this._unwatchBall(coilAbortId);
      const coilVictim = droppedCore;
      if (coilVictim && coilVictim.alive !== false && coilVictim.data) {
        this._handBack(coilVictim);
      }
    }
    // The drop-side ledger dies with the clump too — a fresh beam must not publish the last
    // ball's absorb count (or reuse its orbit phase) while it searches for a new core.
    rt.totalAbsorbed = 0;
    rt.basinCount = 0;
    rt.basinMass = 0;
    rt.suckCount = 0;
    rt.towCount = 0;
    resetRefuse(rt);
    rt.deflectCount = 0;
    rt.tooHeavyCount = 0;
    rt.holdLag = 0; // dead-state hygiene — the lag read is HOLD-only but resets like the rest
    rt.basinSpots.length = 0;
    rt.orbitSeed = 0;
    rt.orbitAngle = 0;
    rt.orbitDir = 1;
    rt.swirlBlend = 1;
    // A boundary drop also forgets the flying ball mirror — stale ballPos would leak a
    // dead clump overlay into the next scene. The sweep then re-seeds watch + mirror
    // from what the CURRENT map holds: on save:loaded that is already the new map (a
    // serialized ball mid-flight keeps its HUD mirror + launchedId across the load),
    // and on a continuous sector enter the ball persists as a resident neighbor, so
    // re-adopting it is correct there too. On a NON-continuous sector:exit the emit
    // fires BEFORE the residency pass removes the outgoing sector's entities, so the
    // sweep re-adopts a doomed ball for one tick — the retire lane then finds it
    // missing and retires it silently: a disappearance at a boundary isn't a death
    // the player watched (impact removals already sing through collision FX).
    // The sweep must run AFTER these resets or they would wipe the mirror it just adopted.
    if (boundary) {
      rt.ballId = null; rt.ballMass = 0; rt.ballMembers = null; rt.ballClumpRadius = 0; rt.ballAbsorbs = 0;
      // Forget the watch list BEFORE the sweep re-seeds it from live marks: a stale id
      // that aliases a live gyreLaunched entity in the post-load map would eat an
      // overflow _handBack and strip a legit serialized ball's mark + pull immunity.
      rt.ballIds.length = 0;
      // The denial latch joins the reset like every sibling: a drained/denied holder
      // re-arms identically to everyone else in the fresh context (release + re-press).
      rt.dryDenyDone = false;
      this._sweepBoundaryResidue();
    }
    // Cue/haptic gates reset on EVERY drop: simTime restarts at 0 on a fresh run (a stale
    // stamp would silence the absorb tick for the old run's whole length), and a fresh
    // clump's first strain excursion should re-arm the latch instead of inheriting it hot.
    rt.lastAbsorbCueS = -1e9; rt.strainCueLatched = false; rt.strainCueNextTick = 0;
    rt.beamWake = 0; // the next beam's pull re-ramps with its own projection
    rt.fullCueLatched = false;
    rt.fuseCueLatched = false;
    rt.basinCatchLatched = false;
    rt.tooHeavyLatched = false;
    rt.tooHeavyLane = null;
    rt.towLatched = false;
    rt.towLane = null;
    rt.deflectLatched = false;
    rt.deflectLane = null;
    // ballOverflow deliberately NOT reset here: it's body-scoped, not beam-scoped —
    // flying overflow balls keep their marks+deadline through a drop, so a zero
    // would just blip until the ~0.5 s recount restores the true count.
    rt.prevPreyD = Infinity; rt.snagRiserT = 0; // the pre-snag riser's ledgers too —
                                              // latch symmetry: a fresh beam diffs
                                              // its first prey off a clean baseline
    rt.catchTickPeak = 0;   // the escalation ratchet dies with the beam ledger
    rt.prevBasinN = 0; rt.prevSuckN = 0; // and the prev-count ledgers with it —
    // the re-seed sits below the OFF early-return, so a re-opened beam would
    // otherwise compute its first dBasin/dSuck off the previous beam's tail
    if (!wasOff) rt.tornTrack = null; // a real drop ends a torn follow; a re-drop while OFF isn't a close
    // dropped = a live beam/hold released without launch; coreId is null when the beam
    // closed empty (no clump ever snagged) — AND during LAUNCH: the ball is already
    // thrown (or winding), so a live id would read as a clump torn off the lash when
    // the real story is "launch burst truncated" — pad/audio consumers take the
    // quieter empty-drop channel for it.
    const emitId = droppedPhase === PHASE.LAUNCH || !droppedCore ? null : coreId;
    // Docking, mode flips, and player loss are context resets too — the verb ends
    // without a player choice, so they stay silent like boundaries (they do NOT join
    // `boundary` itself: the residue sweep + ball-mirror wipe belong to map swaps
    // only — a ball flying while you dock keeps flying).
    const quiet = boundary || reason === 'player_docked' || reason === 'not_flight' || reason === 'player_lost';
    // The tear snap is a SIM mutation — it must run on a bus-less host too, so it
    // lives outside the bus guard below (a strain break's whip isn't a cue).
    if (!wasOff && reason === 'strained' && emitId != null) {
      const st = this.state;
      const torn = droppedCore;
      const pl = st && st.entities ? st.entities.get(st.playerId) : null;
      if (torn && torn.pos && pl && pl.pos) {
        const mw = this._maw(pl, this._dropMaw || (this._dropMaw = { x: 0, z: 0 }));
        let rx = torn.pos.x - mw.x, rz = torn.pos.z - mw.z;
        const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        let ix = -rz * droppedDir + rx * 0.4;
        let iz = rx * droppedDir + rz * 0.4;
        const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
        const m = entityMass(torn);
        // The whip must OUTRUN the revolve's tangential speed or the snap reads
        // weaker than the motion it interrupts. The frac term is mass-graded by
        // clumpRadius/maxClumpRadius — a routine clump's graded term lands under
        // the floor and the tear reads as one clean flick; only a near-cap ball
        // earns the whip past it (~37 wu/s at cap). Monotone in size — a heavier
        // slip always reads more violent than a smaller one.
        const snapV = Math.max(D.tearSnapWuS,
          droppedRate * droppedOrbitR * D.tearSnapOrbitFrac
            * Math.min(1, droppedClumpR / D.maxClumpRadius));
        queuePhysicsImpulse(torn,
          { x: ix * m * snapV, y: 0, z: iz * m * snapV },
          this._evidence(st.tick | 0));
        // The rubble rides the freed body for ~0.5 s (pub.tornPos) — the whip
        // reads as the lash LOSING the ball, not rubble de-rezzing mid-flight.
        // The whip's own direction goes out too (pub.tornDir) so the tear ring
        // can stretch along the actual ejection axis, not a guessed radial.
        rt.tornTrack = { id: emitId, ticks: Math.ceil(0.5 * TICKS_PER_S), dir: { x: ix, z: iz },
          gen: occupantGenerationOf(torn) };
        // Same-tick freshness: the tear ring blooms where the body IS — coreId
        // clears above, so _publish won't rewrite corePos this tick; last tick's
        // published spot is stale by up to a shove's worth (a teleport past
        // holdBreakDist is exactly the case the tear covers).
        const pub = this._ensurePub(st);
        pub.corePos.x = torn.pos.x; pub.corePos.z = torn.pos.z;
      }
    } else if (!wasOff && !boundary && emitId != null) {
      // Every OTHER non-boundary free of a live clump — player_docked, not_flight,
      // player_lost, cap_dry, core_adopted, and the harness's own released call —
      // earns the same ~0.5 s follow: the rubble rides the freed body's drift
      // ('the lash let the ball go') instead of deflating at the maw while the
      // real body plainly floats away. No snap, no whip dir — those are the
      // tear's own. The alive-gate rejects gone cores ('core_lost' never follows).
      const st = this.state;
      const torn = droppedCore;
      if (torn && torn.alive !== false && torn.pos) {
        // gentle: the freed body stays alive under its mission owner — the
        // rubble's exit is a de-rez, not a debris scatter under a live body.
        rt.tornTrack = { id: emitId, ticks: Math.ceil(0.5 * TICKS_PER_S), dir: null, gentle: reason === 'core_adopted',
          gen: occupantGenerationOf(torn) };
        // Same-tick bloom freshness, like the tear lane: last tick's published
        // spot is stale by up to a step of the freed body's drift.
        const pub = this._ensurePub(st);
        pub.corePos.x = torn.pos.x; pub.corePos.z = torn.pos.z;
      }
    }
    if (this.bus && !wasOff) {
      this.bus.emit(GYRE_EVENTS.beamOff, {
        id: (this.state && this.state.playerId) || null,
        playerId: (this.state && this.state.playerId) || null,
        phase: droppedPhase, reason: String(reason || 'dropped'), tick: this.state && this.state.tick,
      });
      this.bus.emit(GYRE_EVENTS.dropped, {
        // `id` rides beside coreId: the {id:…} event convention so a future
        // consumer doesn't need to know which key a given event chose.
        id: emitId, coreId: emitId, reason: String(reason || 'dropped'), boundary, quiet,
        tick: this.state && this.state.tick,
      });
      // A live lash ending without a launch gets the descending release voice — quiet for
      // an empty-beam release, fuller when a clump slipped the beam. Boundaries stay silent
      // (a save/sector swap shouldn't talk).
      if (!quiet) {
        // Seat the loss voice where the clump slipped — a strain break frees the
        // ball ~480-640 wu off the nose and the tear-fade draws at tornPos; the
        // vocabulary's loudest loss beat shouldn't play head-locked. (The
        // too-heavy drop variant already seats its own emit; gyre_snare_off is
        // hull-side — an empty beam frees nothing and stays head-locked.)
        const cueCore = emitId != null ? this._ensurePub(this.state).corePos : null;
        this.bus.emit('audio:cue', {
          // A strain break is the verb's biggest loss beat — it gets its own clink +
          // harsh-dust TEAR voice, not the polite release's descending fizzle.
          // core_lost joins the tear voice: a clump destroyed in the grip is a
          // shatter, not a polite release — same glassier cue, same close shape.
          id: emitId != null ? ((reason === 'strained' || reason === 'core_lost') ? 'gyre_snare_tear' : 'gyre_snare_drop') : 'gyre_snare_off',
          // The tear grades by the lost payload like every other mass beat
          // (grave cue, shake, whoosh, recoil): a moon's shatter lands deeper.
          // The polite drop stays flat — a tear must never sit under a release.
          gain: emitId == null ? 0.5
            : (reason === 'strained' || reason === 'core_lost')
              ? 0.9 + 0.1 * Math.min(1, droppedMass / D.maxClumpMass)
              : 0.9,
          ...(emitId != null && (reason === 'strained' || reason === 'core_lost')
            ? { rate: 1.05 - 0.3 * Math.min(1, droppedMass / D.maxClumpMass) } : null),
          ...(cueCore && Number.isFinite(cueCore.x) ? { position: { x: cueCore.x, z: cueCore.z } } : null),
        });
        // A strain break is the verb's biggest loss beat — land it in the body too
        // (mass-scaled like the launch kick, smaller since nothing was thrown).
        if (reason === 'strained') {
          // Text channel parity with the file's own convention — cap_dry toasts
          // 'drained — clump away', adoption 'clump reclaimed'; the tear is the
          // LOUDEST involuntary loss and shouldn't be the one with no words.
          this.bus.emit('toast', { kind: 'warn', text: 'Gather — clump torn free', ttl: 1.6 });
        }
        // A clump destroyed in the grip gets words too — every other involuntary
        // end narrates. No extra shake: whatever killed the core already landed
        // its own impact thump, and doubling it would read as two hits.
        else if (reason === 'core_lost') {
          this.bus.emit('toast', { kind: 'warn', text: 'Gather — clump destroyed', ttl: 1.6 });
        }
      }
    }
  },

  _restoreLifetime(e, futureOnly = false) {
    restoreLifetime(e, futureOnly, this.state && this.state.simTime);
  },

  _heldCore(state) {
    const rt = this._rt;
    const core = rt?.coreId != null ? state?.entities?.get(rt.coreId) : null;
    return core && refMatches(core, { id: rt.coreId, gen: rt.coreGeneration }, occupantGenerationOf) ? core : null;
  },

  _clearCoreMark() {
    const rt = this._rt;
    if (!rt) return; // destroy() before init() — nothing tracked
    const core = this._heldCore(this.state);
    if (core && core.data && core.data.gyreCore) {
      delete core.data.gyreCore;
      this._restoreLifetime(core);
      // Hull Accretion: a freed (not stuck) core sheds the graded ram scale and
      // takes its authored scale back, like _disarmBall for a thrown ball.
      if ('hullPrevImpactScale' in core.data) {
        if (core.physicsBody && core.physicsBody !== false) {
          if (core.data.hullPrevImpactScale != null) core.physicsBody.impactDamageScale = core.data.hullPrevImpactScale;
          else delete core.physicsBody.impactDamageScale;
          const rev = Number(core.physicsBody.revision);
          core.physicsBody.revision = (Number.isFinite(rev) ? Math.max(0, Math.trunc(rev)) : 0) + 1;
        }
        delete core.data.hullPrevImpactScale;
      }
      if (this.helpers && typeof this.helpers.markEntityVisualChanged === 'function') {
        this.helpers.markEntityVisualChanged(core);
      }
    }
  },

  // Adoption hand-back: another system cleared the ball's despawnAt to keep it — strip
  // the lash's marks. gyreLaunched pins permanent pull/snag/suck immunity; a left-behind
  // impactDamageScale (up to 8×) leaves a weapon-grade sleeper collider; the stashed
  // authored scale comes back rather than vanishing with the mark.
  _handBack(ball) {
    delete ball.data.gyreLaunched;
    // The launch provenance record rides launch tick + ~launchProvenanceHoldS on a
    // WeakMap — deleting the mark doesn't touch it, so an adopted body would still
    // credit wpn_gyre_snare inside the window. The hand-back contract says no lash
    // credit rides the adopter's body: clear it here (NOT in _disarmBall — the
    // evicted-but-still-marked path deliberately keeps credit to its own TTL).
    clearImpulseProvenance(ball);
    // The lash stamps its OWN flight deadline on the ball — indistinguishable from a
    // foreign-owner deadline by nullness alone, so the future-only restore would
    // preserve it and a pin landing mid-throw would still kill the body on the
    // aborted flight's ~9 s TTL. The stamped value is self-identifying via the meta:
    // drop it before the restore so the authored stash round-trips.
    if (ball.data.gyreLaunchMeta
      && ball.data.despawnAt === ball.data.gyreLaunchMeta.holdUntilSim) {
      delete ball.data.despawnAt;
    }
    // Symmetric with _restoreLifetime on drop, but future-only: the authored deadlines
    // the ball carried before the lash caught it come back ONLY while still in the
    // future and only when the new owner left despawnAt unset — a stale stash or a
    // resumed countdown would assassinate the adopter's body on the next sweep.
    this._restoreLifetime(ball, true);
    this._disarmBall(ball);
    // The adopter owns the body now — no lash credit rides it. The meta delete lives
    // HERE, not in _disarmBall: an evicted-but-still-marked ball keeps its serialized
    // shadow so a save:loaded boundary can re-stamp provenance + republish ×N/radius.
    delete ball.data.gyreLaunchMeta;
  },

  // Shed the weapon payload WITHOUT shedding the mark: an evicted-but-still-marked
  // ball keeps gyreLaunched (pull/snag/suck immunity + launch kill credit ride it to
  // its own TTL) AND its serialized launch meta — the boundary sweep re-stamps
  // provenance from it post-load. Only the 8× sleeper impact scale + its authored
  // stash shed: if a foreign owner strips the deadline while it's unwatched, the
  // orphan is a benign immune body, not a permanently-armed collider.
  _disarmBall(ball) {
    // 'gyrePrevImpactScale' is the disarm ledger: _launch always writes the key
    // (null when the authored scale was absent — it must round-trip through
    // clonePlain, which drops undefined-valued keys) and this consumes it. An
    // already-disarmed body — evicted-but-still-marked is the live case — has
    // its authored scale back in place; a second disarm would DELETE it.
    if (!ball.data || !('gyrePrevImpactScale' in ball.data)) return;
    if (ball.physicsBody && ball.physicsBody !== false) {
      if (ball.data.gyrePrevImpactScale != null) ball.physicsBody.impactDamageScale = ball.data.gyrePrevImpactScale;
      else delete ball.physicsBody.impactDamageScale;
      const rev = Number(ball.physicsBody.revision);
      ball.physicsBody.revision = (Number.isFinite(rev) ? Math.max(0, Math.trunc(rev)) : 0) + 1;
    }
    delete ball.data.gyrePrevImpactScale;
    if (this.helpers && typeof this.helpers.markEntityVisualChanged === 'function') this.helpers.markEntityVisualChanged(ball);
  },

  _sweepBoundaryResidue() {
    const ents = this.state && this.state.entities;
    if (!ents || typeof ents.forEach !== 'function') return;
    // With 2+ serialized balls, the HUD mirror adopts the YOUNGEST (freshest deadline)
    // deterministically — tracked here across the entity walk.
    let adoptScore = -Infinity;
    const mark = this.helpers && typeof this.helpers.markEntityVisualChanged === 'function'
      ? this.helpers.markEntityVisualChanged : null;
    ents.forEach((e) => {
      if (e && e.data && e.data.gyreCore) {
        delete e.data.gyreCore;
        if ('hullPrevImpactScale' in e.data) {
          if (e.physicsBody && e.physicsBody !== false) {
            if (e.data.hullPrevImpactScale != null) e.physicsBody.impactDamageScale = e.data.hullPrevImpactScale;
            else delete e.physicsBody.impactDamageScale;
            const rev = Number(e.physicsBody.revision);
            e.physicsBody.revision = (Number.isFinite(rev) ? Math.max(0, Math.trunc(rev)) : 0) + 1;
          }
          delete e.data.hullPrevImpactScale;
        }
        // simTime survives save:load — the stashed authored deadlines are still on
        // the SAME timeline, so a mid-hold-saved timed body resumes its authored
        // life on continue instead of becoming immortal debris. (Both channels
        // round-trip: an absent authored deadline restores absent.)
        this._restoreLifetime(e);
        if (mark) mark(e);
      }
      // A serialized mid-flight ball keeps gyreLaunched + its own deadline — still a
      // launched body, so keep it watched: if an adopting system later strips the
      // deadline, the retire pass hands it back instead of orphaning the mark. The
      // lifetime stashes ride with it too — consumed by the future-only hand-back
      // contract when a foreign owner finally takes the body.
      if (e && e.data && e.data.gyreLaunched) {
        // The kill-credit record lives in a WeakMap keyed on the entity OBJECT — a real
        // load rebuilds entities, so the post-load ball is provenance-blind and its impact
        // kills go unattributed. Re-stamp from the serialized meta; the ball's despawnAt
        // is the honest outer bound for the hold (a dead ball can't kill anyway).
        const meta = e.data.gyreLaunchMeta;
        // A ball serialized between _launch and the first burst tick carries the
        // mark + armed payload + stamped deadline but never FLEW — the coil-abort
        // lane's save:loaded twin. Re-adopting it as "flying" would park a static
        // armed, credited mine at the coil anchor for its whole ~9 s TTL, so it
        // takes the hand-back lane like any interrupted throw. (burst stamps on
        // the first burst tick — the throw beat — so every genuinely-flown ball
        // carries it; meta-less marks can't prove flight either.)
        if (!meta || meta.burst !== true) { this._handBack(e); return; }
        this._trackBall(e.id);
        // Skip a ball whose deadline a foreign adopter already stripped before
        // the save: it is guaranteed to hit the hand-back lane (which clears
        // provenance) on the very next tick, so stamping would only open a
        // one-tick window where a foreign-owned body carries restored lash
        // credit — collisionConsequences updates before this system.
        if (this.state && e.data.despawnAt != null) {
          const rec = recordImpulseProvenance(e, {
            actorId: meta.actorId, weaponId: meta.weaponId, tag: meta.tag,
            appliedTick: this.state.tick | 0, magnitude: meta.magnitude,
          });
          if (rec && Number.isFinite(meta.holdUntilSim) && Number.isFinite(this.state.simTime)) {
            const rem = Math.max(0, meta.holdUntilSim - this.state.simTime);
            // holdUntilSim is the ball's despawnAt — ~½ s tighter than a live launch's
            // launchProvenanceHoldS window. Deliberate: a dead ball can't kill, so the
            // flight bound is the honest outer envelope for the re-stamped hold.
            holdImpulseProvenance(e, (this.state.tick | 0) + Math.round(rem * TICKS_PER_S), this.state.tick | 0);
          }
        }
        // Re-adopt the flying ball into the HUD/clump mirror: a destroy()->init() cycle
        // on a same-timeline reload left ballId null while the body still flew, so the
        // "ball live" dot and glass-clump overlay died under it. The bounded member
        // ledger + absorb count serialize on gyreLaunchMeta — a ball launched before
        // the field existed (older saves) just falls back to silhouette + ×0.
        // With 2+ serialized balls, prefer the youngest (freshest deadline) — otherwise
        // last-writer-wins adopts whichever the map happens to iterate last.
        const rt = this._rt;
        const score = Number.isFinite(e.data.despawnAt) ? e.data.despawnAt : -Infinity;
        if (rt && e.alive !== false && e.pos && score > adoptScore) {
          adoptScore = score;
          rt.ballId = e.id;
          // launchedId is nominally the LAUNCH-burst lookup field — stamped here too so
          // the HUD's 'ball live' marker survives the boundary in OFF, where launchedId
          // is read as the flying-ball flag rather than a burst cursor.
          rt.launchedId = e.id;
          rt.ballMass = entityMass(e);
          // The thrown clump may have outgrown its core's collider — the launch-time
          // radius serialized in the meta is the honest silhouette; entity radius is the
          // floor for balls launched before the field existed.
          rt.ballClumpRadius = meta && Number.isFinite(meta.clumpRadius)
            ? meta.clumpRadius : entityRadius(e);
          // The ledger rides the meta now — a re-adopted ball republishes its real
          // absorb count + member list so the HUD ×N and the glass-clump overlay
          // survive the load instead of collapsing to the collider silhouette.
          rt.ballMembers = meta && Array.isArray(meta.members) ? meta.members : null;
          rt.ballAbsorbs = meta && Number.isFinite(meta.absorbs) ? meta.absorbs : 0;
        }
      }
    });
  },

  // Watch a launched ball. The list is bounded (8): on overflow the OLDEST watch retires —
  // a still-marked ball keeps its mark but sheds the weapon payload (_disarmBall),
  // an already-adopted one gets the full hand-back; gone/dead ids just drop.
  _trackBall(id) {
    const rt = this._rt;
    if (!rt) return; // destroy() before init() — nothing to watch
    if (!rt.ballIds.includes(id)) rt.ballIds.push(id);
    while (rt.ballIds.length > D.ballWatchMax) {
      // Dead/already-unmarked slots retire first. When EVERY slot is a live marked
      // ball, evict the oldest WITHOUT _handBack — stripping gyreLaunched mid-flight
      // would drop its pull/snag immunity + launch kill-credit while it still flies.
      // It still DISARMS: if a foreign owner strips its deadline while unwatched,
      // the orphan is a benign immune body, not a sleeper collider. Its own
      // despawnAt still retires it; the residue sweep re-watches the mark on load.
      let evict = 0;
      for (let i = 0; i < rt.ballIds.length; i++) {
        const e = this.state && this.state.entities ? this.state.entities.get(rt.ballIds[i]) : null;
        if (!e || e.alive === false || !(e.data && e.data.gyreLaunched)) { evict = i; break; }
      }
      const victim = this.state && this.state.entities ? this.state.entities.get(rt.ballIds[evict]) : null;
      if (victim && victim.alive !== false && victim.data) {
        if (!victim.data.gyreLaunched) this._handBack(victim); // already adopted — full strip
        else { this._disarmBall(victim); rt.ballOverflow += 1; } // a LIVE mark leaving the
        // watch ledger — it flies silent to TTL; the HUD names the pile's tail instead of
        // letting it die invisible.
      }
      rt.ballIds.splice(evict, 1);
    }
  },

  // Retiring the HUD mirror's primary ball must unwatch it in the same breath — an id
  // left in ballIds re-enters the retire pass next tick as a dead non-primary and
  // fires a second grave + shatter for the same body.
  // Promote the freshest surviving watched ball into the primary lane — same
  // rehydration the boundary adoption uses: entityMass + the meta's frozen
  // member ledger so the overlay/ribbon/×N read survives the retire.
  // Scored by despawnAt like the boundary sweep (adoptScore): the watch list's
  // push order is launch order at home but map-iteration order after a reload —
  // the latest deadline is the youngest flight either way.
  _promoteNextBall(rt, state, pub) {
    if (!rt || !state || !state.entities) return;
    let best = null;
    let bestScore = -Infinity;
    for (let wi = rt.ballIds.length - 1; wi >= 0; wi--) {
      const wid = rt.ballIds[wi];
      const e = state.entities.get(wid);
      if (!e || e.alive === false || !e.pos || !e.data || !e.data.gyreLaunched) continue;
      const score = Number.isFinite(e.data.despawnAt) ? e.data.despawnAt : -Infinity;
      // A live-but-expired candidate dies inside the same sweep — skip it rather
      // than promote it for one tick (self-correcting, but the flicker reads).
      if (score <= (Number.isFinite(state.simTime) ? state.simTime : -Infinity)) continue;
      if (score > bestScore) { bestScore = score; best = e; }
    }
    if (!best) return;
    const wmeta = best.data.gyreLaunchMeta;
    rt.ballId = best.id;
    rt.launchedId = best.id;
    // Seed the ribbon at the promoted ball's live spot — only when no grave is
    // blooming this tick (a dead primary keeps its last-seen pos for the ring).
    if (pub && !pub.ballGrave) { pub.ballPos.x = best.pos.x; pub.ballPos.z = best.pos.z; }
    rt.ballMass = entityMass(best);
    rt.ballClumpRadius = wmeta && Number.isFinite(wmeta.clumpRadius)
      ? wmeta.clumpRadius : entityRadius(best);
    rt.ballMembers = wmeta && Array.isArray(wmeta.members) ? wmeta.members : null;
    rt.ballAbsorbs = wmeta && Number.isFinite(wmeta.absorbs) ? wmeta.absorbs : 0;
    // The promote tick must publish ONE ball's frame: launchedId/mass/radius/
    // members already describe the survivor — re-seat its ttl + velocity too or
    // the mirror splices the dead primary's countdown/heading onto the new ball
    // for a tick. (ballPos stays last-seen on a grave tick — deliberate above.)
    if (pub) {
      pub.ballVx = finite(best.vel && best.vel.x);
      pub.ballVz = finite(best.vel && best.vel.z);
      pub.ballAngVel = finite(best.angVel); // same splice — the rubble chirality must not ride the corpse's spin for a tick
      pub.ballTtl01 = best.data.despawnAt != null && Number.isFinite(state.simTime)
        ? Math.max(0, Math.min(1, (best.data.despawnAt - state.simTime) / D.ballTtlS)) : 1;
      pub.ballTtlLeftS = best.data.despawnAt != null && Number.isFinite(state.simTime)
        ? Math.max(0, best.data.despawnAt - state.simTime) : 0;
    }
  },

  _unwatchBall(id) {
    const rt = this._rt;
    if (!rt) return;
    const i = rt.ballIds.indexOf(id);
    if (i !== -1) rt.ballIds.splice(i, 1);
  },

  // ── the verb ───────────────────────────────────────────────────────────────────
  _held(state) {
    const acts = state && state.input && state.input.actions;
    return !!(acts && acts.gyreSnare);
  },

  _playerCapable(state) {
    const player = this.helpers.player ? this.helpers.player() : (state.entities.get(state.playerId) || null);
    if (!player || player.alive === false || !player.pos) return null;
    if (player.flags && player.flags.docked) return null;
    if (state.ui && state.ui.docked === true) return null;
    return player;
  },

  _maw(player, out) {
    const rot = finite(player.rot, 0);
    out.x = player.pos.x + Math.cos(rot) * D.mawDist;
    out.z = player.pos.z + Math.sin(rot) * D.mawDist;
    return out;
  },

  _noseDir(player, out) {
    const rot = finite(player.rot, 0);
    out.x = Math.cos(rot);
    out.z = Math.sin(rot);
    return out;
  },

  /** A modal screen neutralizes flight input while the verb stays held —
   *  screenStack (any open UI), fulfillmentBlackoutActive (delivery overlay),
   *  input.blocked (foreign neutralize). Shared by the fuse freeze, the dry
   *  edge, and the suck-merge gate. */
  _modalHeld(state) {
    return !!(state.ui && state.ui.screenStack && state.ui.screenStack.length)
      || !!(state.ui && state.ui.fulfillmentBlackoutActive)
      || !!(state.input && state.input.blocked);
  },

  _cap(player) {
    // Same Number.isFinite guard as _spendCap — a NaN cap would silently deaden
    // the activate check (never >= min, never <= 0 dry).
    return (typeof player.cap === 'number' && Number.isFinite(player.cap)) ? player.cap
      : (player.data && player.data.derived && player.data.derived.cap) || 0;
  },

  // HOLD drain scales with clump mass — shared between the fuse countdown
  // (_publish) and the actual cap drain (update) so a retune can't desync the
  // displayed seconds-left from the real burn.
  _holdDrainMult(rt) {
    return rt && rt.phase === PHASE.HOLD
      ? D.capHoldMult * (1 + Math.min(rt.clumpMass / D.capMassDrainRef, D.capMassDrainMax))
      : 1;
  },

  _spendCap(player, amount) {
    // Write ONLY e.cap — the weapons convention (weapons.js): data.derived is refreshed
    // wholesale by ships.js each tick, so spending there is both a single-writer
    // violation and a silent refund. When the direct field is absent, seed it from the
    // derived read once and spend from the seed.
    const derived = player.data && player.data.derived;
    // isFinite on BOTH channels: `typeof === 'number'` passes NaN through, and a
    // NaN seed would write NaN onto e.cap — every later _cap read would fall
    // through to the derived channel forever.
    const cur = (typeof player.cap === 'number' && Number.isFinite(player.cap))
      ? player.cap
      : (derived && Number.isFinite(derived.cap) ? derived.cap : 0);
    player.cap = Math.max(0, cur - amount);
  },

  _evidence(tick) {
    const ev = this._evidenceObj || (this._evidenceObj = { kind: PROV_TAG, tick: 0, provenance: null });
    // `| 0` normalizes a minimal host's missing tick to 0 like the provenance
    // callsites, instead of writing `tick: undefined` into the evidence.
    ev.tick = tick | 0;
    return ev;
  },

  // ── Hull Accretion ─────────────────────────────────────────────────────────────
  // The mutator rides run.arenaMutators, stamped by survivalRun from the queued
  // challenge (the weekly rotation draws it on the ordinary Swarm door). Adventure
  // runs carry no such list, so the stick never arms outside a survival run and
  // Swarm never reads Adventure state.
  _accretionActive(state) {
    const run = state && state.run;
    if (!run || !Array.isArray(run.arenaMutators)) return false;
    if (run.kind != null && run.kind !== 'survival') return false;
    return run.arenaMutators.includes(ACCRETION_MUTATOR_ID);
  },

  _accretionCaps() {
    const def = SURVIVAL_MUTATOR_BY_ID[ACCRETION_MUTATOR_ID] || {};
    const bodies = Number.isInteger(def.accretionMaxBodies) && def.accretionMaxBodies > 0
      ? def.accretionMaxBodies : ACCRETION_DEFAULT_MAX_BODIES;
    const mass = Number.isFinite(def.accretionMaxMass) && def.accretionMaxMass > 0
      ? def.accretionMaxMass : ACCRETION_DEFAULT_MAX_MASS;
    return { maxBodies: bodies, maxMass: mass };
  },

  /** Stuck totals: transferred tonnes/bodies plus the clump currently carried. */
  _accretionTotals() {
    const rt = this._rt;
    const carried = rt.phase === PHASE.HOLD;
    return {
      mass: finite(rt.hullStuckMass) + (carried ? finite(rt.clumpMass) : 0),
      bodies: (rt.hullStuckBodies | 0) + (carried ? 1 + (rt.totalAbsorbed | 0) : 0),
    };
  },

  _accretionFrac() {
    const { maxMass } = this._accretionCaps();
    return clamp(this._accretionTotals().mass / Math.max(1, maxMass), 0, 1);
  },

  _hullPlayer(state) {
    const st = state || this.state;
    if (!st || !st.entities || st.playerId == null) return null;
    // Alive or dead: detach restores the captured body either way, and a recycled
    // heir carries no accretion stash of ours, so the restore no-ops on it.
    return st.entities.get(st.playerId) || null;
  },

  /** Capture the hull's pre-accretion body once (rt + a data stash for reloads). */
  _captureHullBase(player) {
    const rt = this._rt;
    if (rt.hullBase) return rt.hullBase;
    if (!player || !player.physicsBody || player.physicsBody === false) return null;
    const data = player.data || (player.data = {});
    const stashed = data.hullAccretionBase;
    // A surviving stash (system reload on the same hull) beats a fresh read: the
    // live body may already carry accretion growth.
    let base = null;
    if (stashed && Number.isFinite(stashed.mass) && stashed.mass > 0
      && Number.isFinite(stashed.inertia) && stashed.inertia > 0) {
      base = { mass: stashed.mass, inertia: stashed.inertia };
    } else {
      const mass = finite(player.physicsBody.mass, finite(player.mass));
      const inertia = finite(player.physicsBody.inertiaY);
      if (!(mass > 0)) return null;
      base = { mass, inertia: inertia > 0 ? inertia : mass * Math.max(1, entityRadius(player)) ** 2 * 0.4 };
      data.hullAccretionBase = {
        mass: base.mass, inertia: base.inertia,
        impactScale: player.physicsBody.impactDamageScale ?? null,
      };
    }
    rt.hullBase = base;
    return base;
  },

  /**
   * Reassert the grown hull body for this tick: base + stuck tonnes, inertia scaled
   * by the same ratio (mass rides the canonical writer; radius never grows — the
   * rubble reads on the carried core and the members, not a swollen hull collider).
   * Ram scale grades with the stuck fraction. Runs after ships/flight have read
   * their derived record this tick, so a mid-round refit recompute next tick is
   * re-grown here from the captured base instead of silently shedding the load.
   */
  _applyHullMass(player) {
    const rt = this._rt;
    if (!player || !player.physicsBody || player.physicsBody === false) return null;
    const base = this._captureHullBase(player);
    if (!base) return null;
    const stuck = Math.max(0, finite(this._accretionTotals().mass));
    const total = base.mass + stuck;
    const inertia = base.inertia * (total / base.mass);
    const body = syncDerivedPhysicsMass(player, total, inertia, player.physicsBody.radius);
    if (body) {
      const scale = 1 + ACCRETION_IMPACT_SCALE_PER_FRAC * this._accretionFrac();
      const cur = Number.isFinite(body.impactDamageScale) ? body.impactDamageScale : 1;
      if (Math.abs(cur - scale) > 1e-6) {
        body.impactDamageScale = scale;
        body.revision = Math.max(0, Math.trunc(finite(body.revision))) + 1;
      }
    }
    return base;
  },

  /** Restore the captured hull body exactly (detach). No stash → nothing of ours rides this hull. */
  _restoreHullMass(player) {
    const rt = this._rt;
    if (!player || !player.physicsBody || player.physicsBody === false) { rt.hullBase = null; return false; }
    const data = player.data || {};
    const stash = data.hullAccretionBase;
    const base = (stash && Number.isFinite(stash.mass) && stash.mass > 0)
      ? stash : rt.hullBase;
    if (!base || !(base.mass > 0)) { rt.hullBase = null; return false; }
    syncDerivedPhysicsMass(player, base.mass, finite(base.inertia, base.mass), player.physicsBody.radius);
    const body = player.physicsBody;
    const restored = stash && 'impactScale' in stash ? stash.impactScale : null;
    const cur = Number.isFinite(body.impactDamageScale) ? body.impactDamageScale : null;
    if (restored == null) { if (cur != null) delete body.impactDamageScale; }
    else body.impactDamageScale = restored;
    if (cur !== restored) body.revision = Math.max(0, Math.trunc(finite(body.revision))) + 1;
    if (player.data) delete player.data.hullAccretionBase;
    rt.hullBase = null;
    return true;
  },

  /** Shed every stuck tonne and restore the hull. Idempotent; the carried core is
   *  freed by the caller's _drop (alive), transferred bodies were consumed at the
   *  stick — nothing orphaned either way. */
  _detachAccretion() {
    const rt = this._rt;
    if (!rt) return false;
    const had = rt.hullStuckMass > 0 || rt.hullStuckBodies > 0 || rt.hullMembers.length > 0 || rt.hullBase != null;
    rt.hullStuckMass = 0;
    rt.hullStuckBodies = 0;
    rt.hullMembers.length = 0;
    rt.stickReady = false;
    rt.stickBearing = 0;
    this._restoreHullMass(this._hullPlayer(this.state));
    return had;
  },

  /**
   * The flight-load lane: graded counter-torque + linear damping impulses opposing
   * the helm/velocity, so stuck mass visibly slows the turn and the push while the
   * pilot keeps full authority inputs. Additive membrane writes only (the hold
   * back-reaction contract) — never overwrites the pilot's control command.
   */
  _accretionFlightLoad(dt, state, player) {
    if (!(dt > 0) || !player || player.alive === false) return;
    const frac = this._accretionFrac();
    if (!(frac > 0)) return;
    const body = player.physicsBody && player.physicsBody !== false ? player.physicsBody : null;
    const mass = entityMass(player);
    const inertia = finite(body && body.inertiaY) || mass * entityRadius(player) * entityRadius(player) * 0.4;
    const ev = this._evidence(state.tick);
    const yawDamp = ACCRETION_YAW_DAMP_PER_S * frac;
    const w = finite(player.angVel);
    if (w !== 0 && yawDamp > 0 && inertia > 0) {
      queuePhysicsTorqueImpulse(player, { x: 0, y: -w * inertia * yawDamp * dt, z: 0 }, ev);
    }
    const linDamp = ACCRETION_LIN_DAMP_PER_S * frac;
    const vx = finite(player.vel && player.vel.x), vz = finite(player.vel && player.vel.z);
    if (linDamp > 0 && (vx !== 0 || vz !== 0) && mass > 0) {
      queuePhysicsImpulse(player, { x: -vx * mass * linDamp * dt, y: 0, z: -vz * mass * linDamp * dt }, ev);
    }
  },

  /** The open beam on the light enemies: they cannot be eaten, so they get the courtesy tug the beam gives any
   *  body it cannot take (the basin, the wedge down the cone, and the ring round a held clump). */
  _rowAreas(put, state) {
    const rt = this._rt;
    const player = state.entities.get(state.playerId);
    if (state.mode !== 'flight' || !player?.pos || (rt.phase !== PHASE.BEAM && rt.phase !== PHASE.HOLD)) return;
    const nose = this._noseDir(player, { x: 1, z: 0 });
    const maw = this._maw(player, { x: 0, z: 0 });
    const wake = Math.min(1, rt.beamWake / 0.15);
    const tug = D.nonAbsorbablePull * wake;
    put({ x: maw.x, z: maw.z, r: D.basinRadius, pull: D.basinAccel * tug, fall: 1,
      swirl: D.mawSwirlAccel * rt.swirlBlend * tug, credit: true });
    const gap = D.noseGap + entityRadius(player);
    const coneLen = Math.max(1, D.mawDist - gap);
    put({ x: player.pos.x + nose.x * gap, z: player.pos.z + nose.z * gap, r: coneLen, cone: true, dir: nose, fall: 1,
      halfAngleRad: Math.atan(Math.max(Math.tan(D.coneHalfAngleRad), D.basinRadius / coneLen)),
      pull: -D.wedgeAccel * D.wedgeFalloff * wake, credit: true });
    const core = rt.phase === PHASE.HOLD && !clumpFull(rt) ? this._heldCore(state) : null;
    if (core) put({ x: core.pos.x, z: core.pos.z, r: this._suckRadius(rt), pull: D.suckAccel * tug, fall: 1, credit: true });
  },

  // Body profile for couplingScale — same mass-shrug contract fields read.
  _profile(e) {
    return {
      type: e.type,
      radius: e.radius,
      mass: entityMass(e),
      fieldResponseMult: e.physicsBody && e.physicsBody.fieldResponseMult,
      boosting: !!(e.flags && e.flags.boosting),
    };
  },

  _queueAccel(e, ax, az, mass, dt, state) {
    const a2 = ax * ax + az * az;
    if (!(a2 > 0)) return;
    const cap = D.pullMaxAccel;
    if (a2 > cap * cap) {
      const s = cap / Math.sqrt(a2);
      ax *= s; az *= s;
    }
    // Impulse = a·m·dt → Δv = a·dt (the membrane contract).
    deliverPhysicalImpulse(state, e, { x: ax * mass * dt, y: 0, z: az * mass * dt }, this._evidence(state.tick), { scaleEnvironment: false, continuous: true, dt });
  },

  // ── phases ─────────────────────────────────────────────────────────────────────

  /** Beam pull: everything loose in the basin/wedge gets dragged toward the maw.
   * `owned` (hold phase): { core, r } — the suck lane already owns the annulus within
   * `r` of the clump; bodies inside it are skipped here so the two pull lanes never
   * stack impulses on one entity past the authored pullMaxAccel ceiling. */
  _pullPass(dt, state, player, maw, nose, owned) {
    const queryRadius = this.helpers && typeof this.helpers.queryRadius === 'function'
      ? this.helpers.queryRadius : null;
    this._rt.beamWake = Math.min(0.15, this._rt.beamWake + dt); // saturates at the
    // ramp's end — every reader clamps vs 0.15, so an unbounded counter in a long
    // hold is dead bookkeeping.
    this._rt.basinCount = 0; // reset above the guard — a helper-less host must not
    this._rt.basinMass = 0;  // publish last tick's count (same rule for the heaviest meal).
    // towCount resets at the two callers: _suckPass runs
    // before this lane in HOLD and its annulus tow would be wiped by a local reset here.
    this._rt.basinSpots.length = 0; // same early reset — a helper-less host can't keep last tick's glow spots
    // On the helper-less early return only: clear the scratch so spots _suckPass
    // staged can't publish a tick late beside the next run's basin glows. (Not
    // unconditional — the scratch is the suck lane's publish channel in HOLD.)
    if (!queryRadius) { this._spotScratch.length = 0; return; }
    const ownedCore = owned && owned.core && owned.core.pos ? owned.core : null;
    const ownedR2 = ownedCore && owned.r > 0 ? owned.r * owned.r : 0;
    const reach = D.mawDist + D.basinRadius + D.queryReachWu;
    const cands = queryPhysicalBodies(state, player.pos, reach, this.helpers, this._scratch, this._livePhysicalQuery);
    const tan = Math.tan(D.coneHalfAngleRad);
    const shipVx = finite(player.vel && player.vel.x);
    const shipVz = finite(player.vel && player.vel.z);
    for (let i = 0; i < cands.length; i++) {
      const e = cands[i];
      if (!e || e.alive === false || !e.pos) continue;
      if (e.id === state.playerId) continue;
      if (!isDynamic(e)) {
        // A station, gate or landmark under the glass is not "nothing there": say it is anchored.
        if (isAnchoredPhysicalBody(e)
          && Math.hypot(e.pos.x - maw.x, e.pos.z - maw.z) <= D.basinRadius + entityRadius(e)) {
          tallyRefusal(this._rt, MATTER_REFUSAL.ANCHORED);
        }
        continue;
      }
      // physicsBody:false is an authored opt-out (dropped bombs, snare sentinels): no
      // rapier body ever materializes, so queued impulses just accumulate unread.
      if (e.physicsBody === false) continue;
      const dx = e.pos.x - maw.x;
      const dz = e.pos.z - maw.z;
      const distMaw = Math.hypot(dx, dz);
      // In the basin (the cone's wide end) or inside the wedge? The wedge's soft lip is a
      // fade band, not extra grab range: pull eases to zero at the lip so the drawn cone
      // edge IS the physics edge instead of bodies past the rim eating the full yank.
      let inBasin = distMaw <= D.basinRadius;
      let inWedge = false;
      let lipT = 0;
      if (!inBasin) {
        // The wedge is measured from the PUBLISHED apex (player.pos + nose·noseGap), not the
        // hull center — the physics cone and the drawn cone share an origin and a slope, so
        // nothing visibly outside the glass eats a pull. effTan carries the endRadius floor:
        // on a capital the drawn mouth is wider than the geometric cone and the wedge follows.
        const noseGap = D.noseGap + entityRadius(player);
        const coneLen = Math.max(1, D.mawDist - noseGap);
        const effTan = Math.max(tan, D.basinRadius / coneLen);
        const px = e.pos.x - (player.pos.x + nose.x * noseGap);
        const pz = e.pos.z - (player.pos.z + nose.z * noseGap);
        const axial = px * nose.x + pz * nose.z;
        // Clamp at the maw plane — the basin sphere owns everything past it; letting the
        // wedge reach basinRadius beyond would pull bodies an annulus wide of the drawn rim.
        if (axial > 0 && axial <= coneLen) {
          const radial = Math.abs(px * nose.z - pz * nose.x);
          const rimR = axial * effTan;
          if (radial <= rimR + D.wedgeSoftLipWu) {
            inWedge = true;
            lipT = radial <= rimR ? 0 : (radial - rimR) / D.wedgeSoftLipWu;
          }
        }
      }
      if (!inBasin && !inWedge) continue;
      if (PULL_SKIP_TYPES.has(e.type)) continue;
      // While the clump is held, the suck lane owns the annulus around the core —
      // without this skip a body inside both volumes eats basin+suck impulses same tick
      // (each clamped per queue, summing past the authored pullMaxAccel ceiling). The
      // count honors the same ownership: annulus bodies are _suckPass's suckCount.
      if (ownedCore && e.id !== ownedCore.id) {
        const sdx = e.pos.x - ownedCore.pos.x;
        const sdz = e.pos.z - ownedCore.pos.z;
        if (sdx * sdx + sdz * sdz <= ownedR2) continue;
      }
      const admission = ingestionReason(e);
      const absorbable = admission === null;
      // Why-not ledger: what stands inside the drawn glass and is not being taken, by reason.
      if (!absorbable && (inBasin || lipT === 0) && e.type !== 'projectile') tallyRefusal(this._rt, admission);
      else if (absorbable && (inBasin || lipT === 0) && this._rt.phase === PHASE.HOLD && clumpFull(this._rt)) {
        tallyRefusal(this._rt, MATTER_REFUSAL.SATURATED); // a full net eats nothing more
      }
      // Mass in the funnel: absorbable bodies already inside the cone get counted so
      // the HUD/maw can telegraph the catch before it lands ("×N IN NET").
      // The "IN NET" read names mass actually inside the glass — bodies easing through
      // the wedge's soft lip (lipT > 0, pull fading to zero past the drawn rim) don't count.
      if (absorbable
        && (inBasin || lipT === 0)
        // A capped clump has no next meal — counting these would make the HUD's +N
        // promise a feed the ball can never eat (suckCount is already gated at :785).
        && !(this._rt.phase === PHASE.HOLD && clumpFull(this._rt))
        && !(e.data && (e.data.gyreCore || e.data.gyreLaunched))
        && !(e.flags && e.flags.persistent) && !(e.data && e.data.worldRecordId)) {
        this._rt.basinCount += 1;
        this._rt.basinMass = Math.max(this._rt.basinMass, entityMass(e)); // the first-fill
        // whisper grades by the heaviest meal in the net — gravel vs a 200 t wreck
      }
      if (e.data && e.data.gyreLaunched) continue; // a thrown ball is never pulled back
      // The held core is owned by the orbit spring — a basin grab on it fights the slot and
      // makes the ball chatter instead of floating loose. Same skip rides _trySnag and the
      // suck lane — residue in any lane must not re-flag a body as immune.
      if (e.data && e.data.gyreCore) continue;
      if (!clumpFull(this._rt) && admission === 'too-heavy' && (inBasin || lipT === 0)) {
        this._rt.tooHeavyCount += 1;
        this._rt.tooHeavyLane = 'basin'; // the voice speaks where the refusal happened
      }
      // Only absorbables get the full basin grab; other dynamics get a courtesy tug so the
      // beam still reads as gravity on them.
      const couple = couplingScale(this._profile(e));
      const mass = entityMass(e);
      // The lane's accel share — the honest "how hard gravity grips it": 1 deep in
      // the basin for absorbables, nonAbsorbablePull for courtesy-tugged bodies,
      // fading to 0 at the wedge's dead lip. The pull glow scales on it.
      const pullK = inBasin
        ? (absorbable ? 1 : D.nonAbsorbablePull)
        : (1 - lipT) * (absorbable ? 1 : D.wedgeFalloff);
      let ax = 0, az = 0;
      if (inBasin) {
        const pull = (absorbable ? D.basinAccel : D.basinAccel * D.nonAbsorbablePull) * couple;
        if (distMaw > 1e-4) {
          ax -= (dx / distMaw) * pull;
          az -= (dz / distMaw) * pull;
          // Tangential swirl — the basin spirals bodies in rather than ray-shooting
          // them — eased toward the held core's revolution direction via swirlBlend:
          // the funnel stirs the way the clump circles, and a −1-rolling snag re-stirs
          // the spiral smoothly instead of reversing it mid-feed.
          // The helix tapers inside 2× snagRadius (to a 20% floor at the lip):
          // under basinDamping a light meal used to circle the last ~20 wu for a
          // beat before coring — going radial there makes the grab land when the
          // funnel's gulp language promises it. The catch edge itself is unchanged.
          const swirlTaper = 0.2 + 0.8 * Math.min(1, Math.max(0, distMaw - D.snagRadius) / D.snagRadius);
          // Co-rotating tangent: (−dz, +dx) is the +90° rotation of the outward
          // offset — positive angular momentum about the maw, the SAME direction
          // the orbit slot integrates (orbitDir·rate on (cos,sin)). The old
          // (dz, −dx) term counter-stirred the clump's revolve on every hold.
          // The courtesy discount folds into the stir too — wedge/tug fold it
          // into their base terms; without it a towed body corkscrewed ~2.3x
          // harder per unit pull than a meal.
          ax -= (dz / distMaw) * D.mawSwirlAccel * this._rt.swirlBlend * couple * swirlTaper * (absorbable ? 1 : D.nonAbsorbablePull);
          az += (dx / distMaw) * D.mawSwirlAccel * this._rt.swirlBlend * couple * swirlTaper * (absorbable ? 1 : D.nonAbsorbablePull);
        }
        // Frame damping inside the basin: settle relative to the ship so captures stick.
        ax -= (finite(e.vel && e.vel.x) - shipVx) * D.basinDamping;
        az -= (finite(e.vel && e.vel.z) - shipVz) * D.basinDamping;
      } else {
        // Wedge courtesy: gentle drift toward the maw down the cone, easing to zero at
        // the soft-lip outer edge (lipT 0 inside the drawn rim → 1 at the lip).
        const wedge = D.wedgeAccel * couple * (absorbable ? 1 : D.wedgeFalloff) * (1 - lipT);
        if (distMaw > 1e-4) {
          ax -= (dx / distMaw) * wedge;
          az -= (dz / distMaw) * wedge;
          // The funnel's promise is "matter spirals in" everywhere the glass
          // reaches — the courtesy lane corkscrews at the suck lane's share
          // (keyed to swirlBlend like the basin) instead of ray-dragging
          // straight while the motes around it twist.
          ax -= (dz / distMaw) * wedge * D.wedgeSwirlFrac * this._rt.swirlBlend;
          az += (dx / distMaw) * wedge * D.wedgeSwirlFrac * this._rt.swirlBlend;
        }
      }
      // The gravity-pull glow rides the same ledger the count does — a faint
      // brighten on each body being dragged so "increases gravity" reads on the
      // victim itself, not just the funnel. Bounded so the mirror stays small, and
      // gated on a real pull: a body at the wedge's dead lip isn't being dragged,
      // so it must not fake a glow.
      if (pullK > 0.05 && this._spotScratch.length < D.basinSpotMax * 4) {
        // heavy rides through to the victim-glow lane — a body it can never eat
        // reads refusal on the rock itself, not identical to towed loot.
        this._spotScratch.push({ x: e.pos.x, z: e.pos.z, r: entityRadius(e), k: pullK,
          abs: absorbable, heavy: admission === 'too-heavy', hostile: e.type === 'projectile' });
      }
      // Loot in tow: non-absorbable dynamics the beam drags but never eats — the HUD
      // can answer "why won't it snag?" with TOWING N instead of bare SEARCHING.
      // Projectiles excluded: fire streaking through the wedge gets the point-defense
      // tug, but a bullet isn't "loot in tow" — it would fake the retrievable count.
      // 'protected' cargo still counts as tow: the wreck IS being dragged, so
      // TOWING honestly answers 'why no snag' — pinned deliberate by the
      // protected-cargo tug test, not an oversight. (Can't-pocket is distinct
      // from can't-drag: only too-heavy double-counts in TOO HEAVY.)
      if (!absorbable && admission !== 'too-heavy' && e.type !== 'projectile' && pullK > 0.05) {
        this._rt.towCount += 1;
        this._rt.towLane = 'basin';
      }
      // Point-defense reads on its own ledger: a projectile the cone bends is the
      // verb's only defensive payoff — hostile, not towed loot, so it doesn't sit
      // in towCount and it doesn't stay silent.
      if (e.type === 'projectile' && pullK > 0.05) {
        this._rt.deflectCount += 1;
        this._rt.deflectLane = 'basin';
      }
      // The gravity edge moves at the cone's own projection speed: the glass
      // takes ~150 ms to reach the maw, so the pull eases in over the same ramp
      // — a parked body no longer starts sliding before the cone visibly arrives.
      const wake = Math.min(1, this._rt.beamWake / 0.15);
      this._queueAccel(e, ax * wake, az * wake, mass, dt, state);
    }
    // Strongest grips glow first: in a dense belt the 8 slots go to the bodies being
    // dragged hardest — a rock about to cross snagRadius mustn't lose its glow to a
    // body loitering at the dead lip. (Stable sort: equal k keeps query order.)
    if (this._spotScratch.length) {
      this._spotScratch.sort((a, b) => b.k - a.k);
      const n = Math.min(this._spotScratch.length, D.basinSpotMax);
      for (let i = 0; i < n; i++) this._rt.basinSpots.push(this._spotScratch[i]);
      this._spotScratch.length = 0;
    }
    // Belt gravel promotes through the original nearest-to-maw budget, independent of the
    // shared recipient query's wider hull/projectile coverage. Only successful admissions spend
    // a seat, so an already-live record never starves the next compact rock.
    const rocks = queryAsteroidField(state, maw, D.basinRadius, this._fieldRocks);
    if (rocks.length > 4) rocks.sort((a, b) =>
      ((a.pos.x - maw.x) * (a.pos.x - maw.x) + (a.pos.z - maw.z) * (a.pos.z - maw.z))
      - ((b.pos.x - maw.x) * (b.pos.x - maw.x) + (b.pos.z - maw.z) * (b.pos.z - maw.z)));
    let promoted = 0;
    for (let i = 0; i < rocks.length && promoted < 4; i++) {
      const rec = rocks[i];
      if (!rec || rec.alive === false || rec.liveEntityId != null) continue;
      if (promoteAsteroidFieldRock(state, rec.id, this.helpers, 'gyre_snare')) promoted++;
    }
    this._fieldRocks.length = 0;
  },

  /** Snag the closest absorbable at the maw's heart → it becomes the clump core. */
  _trySnag(state, maw) {
    const queryRadius = this.helpers && typeof this.helpers.queryRadius === 'function'
      ? this.helpers.queryRadius : null;
    if (!queryRadius) return false;
    // Same edge-agreement rule the pull lane rides: the glass projects over
    // ~150 ms (beamWake/0.15) — a body already parked at the dead lip must not
    // core on frame 1, before the funnel exists. The catch is the verb's
    // biggest early beat; it fires once the drawn edge is ~70% there.
    if (Math.min(1, this._rt.beamWake / 0.15) < 0.7) return false;
    const accretion = this._accretionActive(state);
    const cands = queryPhysicalBodies(state, maw, D.snagRadius, this.helpers, this._scratch, this._livePhysicalQuery);
    let best = null, bestD = Infinity;
    for (let i = 0; i < cands.length; i++) {
      const e = cands[i];
      if (!e || e.alive === false || !e.pos) continue;
      if (e.id === state.playerId || e.data && e.data.gyreLaunched) continue;
      // Defense-in-depth parity with the pull/suck lanes: residue from a path the
      // boundary sweep didn't reach must not re-flag a body as the held core.
      if (e.data && e.data.gyreCore) continue;
      if (ingestionReason(e) !== null) continue;
      // Same opt-out _absorb/_launch honor: a physicsBody:false absorbable has no rapier
      // body to pull or throw — coring it would freeze it in stasis while every impulse
      // queues into a record nothing consumes.
      if (e.physicsBody === false) continue;
      // A snagged core becomes the thrown ball — it needs a real collider and must never
      // be a mission/persistent body the ball's 9 s despawn could quietly delete. Pickups
      // can't reach this line at all (not absorbable); the sensor guard still covers an
      // absorbable authored with a sensor collider — it would bowl a ball that hits nothing.
      if (e.physicsBody && e.physicsBody.material === 'sensor') continue;
      if ((e.flags && e.flags.persistent) || (e.data && e.data.worldRecordId)) continue;
      // Hull Accretion caps are whole-body: a core that would breach the stuck
      // body/tonne cap is refused outright (it stays loose mass, never half-stuck).
      if (accretion) {
        const totals = this._accretionTotals();
        const caps = this._accretionCaps();
        if (totals.bodies + 1 > caps.maxBodies) { tallyRefusal(this._rt, MATTER_REFUSAL.SATURATED); continue; }
        if (totals.mass + entityMass(e) > caps.maxMass) { tallyRefusal(this._rt, MATTER_REFUSAL.SATURATED); continue; }
      }
      const d = Math.hypot(e.pos.x - maw.x, e.pos.z - maw.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) return false;
    const rt = this._rt;
    rt.phase = PHASE.HOLD;
    rt.coreId = best.id;
    rt.coreGeneration = occupantGenerationOf(best);
    rt.clumpMass = entityMass(best);
    rt.clumpRadius = entityRadius(best);
    rt.totalAbsorbed = 0; // new clump ledger — the HUD count restarts with the core
    rt.capture.reset();   // a fresh clump starts a fresh capture transaction ledger
    rt.nextAbsorbTick = 0;
    rt.fullCueLatched = false;
    rt.fuseCueLatched = false; // the latch's contract is 'once per hold' — a warn spent
                             // searching must not silence the hold it was actually for
    // Orbit seed must be finite for ANY id shape — spawnEntity passes spec.id through
    // verbatim and world data carries string ids ('poi_pwreck'); `id * 0.37` on a string
    // is NaN, which poisoned the orbit slot and silently zeroed every hold impulse.
    const idStr = String(best.id);
    let seedHash = 0;
    for (let i = 0; i < idStr.length; i++) seedHash = (seedHash * 31 + idStr.charCodeAt(i)) | 0;
    rt.orbitSeed = ((seedHash >>> 0) % 6283) * 0.001; // stable 0..2π per entity, any id type
    // Revolution direction from another hash bit — successive clumps don't all
    // circle the maw the same way.
    rt.orbitDir = (seedHash & 0x10000) !== 0 ? 1 : -1;
    // The integrated phase starts at the seed — the slot sits on the circle at the
    // seeded angle on tick one, then revolves as the angle advances per hold tick.
    rt.orbitAngle = rt.orbitSeed;
    best.data = best.data || {};
    best.data.gyreCore = true;
    // A timed body (timedWreckOrAsteroidDeadline) cored mid-hold would die at its own
    // deadline → core_lost evaporates the whole clump, members included. The lash
    // holds mass in stasis — BOTH lifetime channels are stashed + cleared on snag:
    // data.despawnAt (the data-table deadline) and entity.ttl (the sibling sweep at
    // coreSystem). A non-launch drop restores them — a strained-off core resumes its
    // authored cleanup deadline rather than becoming a permanent free body.
    // Normalize the stash: the serializer's clonePlain maps non-finite to 0,
    // NOT null — a raw Infinity despawnAt/ttl would round-trip as a 0 stash,
    // fail the absent check on restore, and insta-kill the body. Absent and
    // non-finite authored values stash as null (deadline-free), positive
    // finite values stash verbatim.
    stashLifetime(best); // both channels (aggregateLifetime.js): `ttl` belongs to the lifetime sweep, so
    // it is stashed and restored symmetrically on the drop and the future-only hand-back alike.
    if (accretion) {
      // Stick bearing in ship frame + hull base capture + ram provenance: the stuck
      // core collides as the pilot's own mass (ordinary collision damage credited to
      // the player), graded impact scale like a launched ball but held by the hull.
      const ship = state.entities ? state.entities.get(state.playerId) : null;
      if (ship && ship.pos && best.pos) {
        rt.stickBearing = Math.atan2(best.pos.z - ship.pos.z, best.pos.x - ship.pos.x) - finite(ship.rot);
      }
      rt.stickReady = true;
      if (ship) this._captureHullBase(ship);
      best.data.hullPrevImpactScale = (best.physicsBody && best.physicsBody !== false)
        ? (best.physicsBody.impactDamageScale ?? null) : null;
      recordImpulseProvenance(best, {
        actorId: state.playerId, weaponId: ACCRETION_WEAPON_ID, tag: 'hull_accretion',
        appliedTick: state.tick | 0, magnitude: rt.clumpMass * 100,
      });
      holdImpulseProvenance(best, (state.tick | 0) + Math.round(D.launchProvenanceHoldS * TICKS_PER_S), state.tick | 0);
    }
    if (this.helpers && typeof this.helpers.markEntityVisualChanged === 'function') this.helpers.markEntityVisualChanged(best);
    if (this.bus) {
      this.bus.emit(GYRE_EVENTS.snagged, {
        id: best.id, coreId: best.id, type: best.type, mass: rt.clumpMass, radius: rt.clumpRadius,
        tick: state.tick,
      });
      // Mass-graded snag voice: a pebble cracks bright, a rock the size of a
      // building thumps — same convention as the launch cue below. The grip
      // shake grades by mass too — coring a wreck lands heavier than a pebble.
      this.bus.emit('audio:cue', {
        // /2000 keeps the pitch drop grading past mid-tier snags — /500 saturated
        // at 150t so coring a big wreck sang identically to a mid rock.
        id: 'gyre_snare_snag', rate: 1.08 - Math.min(0.45, rt.clumpMass / 2000),
        position: { x: best.pos.x, z: best.pos.z },
      });
      // /200 grades against a realistic snag mass, not the 2400t cap — a ~40t
      // pebble lands ~0.12 and a 200t wreck the full 0.20; versus maxClumpMass
      // every real snag was a flat ~0.10 and the differentiation was dead code.
    }
    return true;
  },

  /** Hold phase: orbit the core around the maw; suck absorbables onto the clump. */
  _holdPass(dt, state, player, maw, nose) {
    const rt = this._rt;
    const core = this._heldCore(state);
    if (!core || core.alive === false || !core.pos) { this._drop('core_lost'); return; }
    if (hasProtectedContent(core)) { this._releaseProtectedCore(core); return; }
    const t = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;

    // Strain break first: something violent flung the ball too far off the maw — the beam slips.
    // Checking before the spring queue keeps a freed core from eating one last pull.
    const coreDistMaw = Math.hypot(core.pos.x - maw.x, core.pos.z - maw.z);
    if (coreDistMaw > D.holdBreakDist) { this._drop('strained'); return; }

    // Slot: normally the maw orbit ("loosely floating in zero G"); under Hull
    // Accretion the clump sticks to a hull-fixed bearing instead — same spring, a
    // rigid seat on the hull skin that rotates with the ship.
    const accretion = this._accretionActive(state);
    let tx, tz;
    let springK = D.holdSpringK;
    if (accretion) {
      const bearing = (rt.stickReady ? rt.stickBearing : 0) + finite(player.rot);
      // Slot centre must clear the summed collider radii (playerR + clumpR) at every
      // clump size up to maxClumpRadius (60): the old *0.9 sat the core inside the hull
      // collider past r=40 and the stick spring fought the contact impulse every tick.
      // The margin scales with the clump for ship-rotation transients; the approach
      // overshoot itself is killed by the seat's critical damping below.
      const slotR = entityRadius(player) + rt.clumpRadius + 4 + rt.clumpRadius * 0.1;
      tx = player.pos.x + Math.cos(bearing) * slotR;
      tz = player.pos.z + Math.sin(bearing) * slotR;
      springK = D.holdSpringK * ACCRETION_STICK_K_MULT;
      // Ram provenance + graded scale ride the stuck core for this tick's contacts.
      if (core.physicsBody && core.physicsBody !== false) {
        const scale = 1 + ACCRETION_IMPACT_SCALE_PER_FRAC * this._accretionFrac();
        const cur = Number.isFinite(core.physicsBody.impactDamageScale) ? core.physicsBody.impactDamageScale : 1;
        if (Math.abs(cur - scale) > 1e-6) {
          core.physicsBody.impactDamageScale = scale;
          core.physicsBody.revision = Math.max(0, Math.trunc(finite(core.physicsBody.revision))) + 1;
        }
      }
      holdImpulseProvenance(core, (state.tick | 0) + Math.round(D.launchProvenanceHoldS * TICKS_PER_S), state.tick | 0);
    } else {
      const orbitBaseR = Math.max(D.orbitRadiusMin, rt.clumpRadius * D.orbitRadiusScale);
      const orbitR = orbitBaseR
        // Lift scales with the revolve radius (capped 2x): a fixed 3.5 wu bob
        // reads as breathing on a pebble but goes invisible on a capped moon
        // orbiting at ~72 wu — the loose float must not go rigid at the climax.
        + Math.sin(t * D.orbitLiftRate + rt.orbitSeed)
          * D.orbitLiftWu * Math.min(2, orbitBaseR / D.orbitRadiusMin);
      const orbitRateEff = this._orbitRate(rt);
      // Integrated phase, not rate × absolute t: orbitRateEff derates as the clump
      // grows (orbitRatePonderR), and a rate change against absolute time would
      // teleport the slot by simTime·Δrate — a spring lurch plus a holdLag spike
      // that could false-fire the strain warn on routine mid-arc absorbs.
      rt.orbitAngle += rt.orbitDir * orbitRateEff * dt;
      const angle = rt.orbitAngle
        + Math.sin(t * D.orbitWobbleRate + rt.orbitSeed) * D.orbitWobbleRad;
      tx = maw.x + Math.cos(angle) * orbitR;
      tz = maw.z + Math.sin(angle) * orbitR;
    }
    // The spring's residual error — how far the clump rides off its slot. Zero at a
    // calm float, grows while a fast-moving ship drags the ball behind: the milder
    // "lashing" read strain01 folds in at publish (capped below the tear band).
    rt.holdLag = Math.hypot(tx - core.pos.x, tz - core.pos.z);
    // The funnel's stir chases the ball's real revolution over ~0.5 s for a full
    // sign flip (dt·4 across a range of 2) — a snag rolling -1 re-stirs the
    // vortex smoothly instead of flipping it mid-feed.
    rt.swirlBlend += clamp(rt.orbitDir - rt.swirlBlend, -dt * 4, dt * 4);

    // Spring → orbit slot, damped vs ship frame so the ball tracks the ship.
    const shipVx = finite(player.vel && player.vel.x);
    const shipVz = finite(player.vel && player.vel.z);
    // The stuck seat is critically damped (2·√k): the loose orbit's half-critical
    // damping overshoots the slot by ~20% of the snag travel, which at max clump
    // size carries the core through the hull collider. A rigid seat must arrive
    // without overshoot; the orbit keeps its authored float.
    const springDamping = accretion ? 2 * Math.sqrt(springK) : D.holdDamping;
    const spring = springAccel(core.pos.x, core.pos.z, finite(core.vel && core.vel.x), finite(core.vel && core.vel.z),
      tx, tz, shipVx, shipVz, springK, springDamping, D.holdMaxAccel, this._springScratch || (this._springScratch = { ax: 0, az: 0 }));
    const ax = spring.ax, az = spring.az;
    // The authored body carries the real clump mass (grown on every absorb via
    // syncDerivedPhysicsMass), so impulse = a·m·dt produces the authored Δv regardless of how
    // big the ball has become — the lash holds a 2400 t clump as surely as a 6 t pebble.
    const mass = entityMass(core);
    queuePhysicsImpulse(core, { x: ax * mass * dt, y: 0, z: az * mass * dt }, this._evidence(state.tick));
    // Newton's third on the lash: the spring pulls the clump toward its slot, so the
    // helm eats a small fraction of the same force in opposition. Capped by towed mass —
    // a pebble is free, a 2400 t katamari tugs like a load.
    const towMass = Math.min(mass, D.holdBackReactionMassCap) * D.holdBackReactionFrac;
    if (towMass > 0) {
      queuePhysicsImpulse(player, { x: -ax * towMass * dt, y: 0, z: -az * towMass * dt }, this._evidence(state.tick));
    }
    // A lazy tumble — steer the spin toward a small target ω so it settles into
    // floating-rubble drift instead of winding up open-loop on a long hold. The
    // target escalates with strain: a clump about to tear visibly spins up
    // instead of floating serenely through its own death throe.
    const spinErr = D.tumbleTargetRadS * (1 + this._ensurePub(state).strain01) - finite(core.angVel);
    // Torque budgets inertia, not mass: Δω needs inertiaY·spinErr (~0.4·m·r²) — at a
    // capped r=60 ball a mass-sized impulse lands at ~1/1440 of intent and the servo
    // silently dies exactly when the big ball needs it. Fall back to the same
    // approximation syncDerivedPhysicsMass writes when the authored record is absent.
    const inertia = finite(core.physicsBody && core.physicsBody.inertiaY)
      || mass * rt.clumpRadius * rt.clumpRadius * 0.4;
    queuePhysicsTorqueImpulse(core, { x: 0, y: inertia * spinErr * D.tumbleTorqueK * dt, z: 0 }, this._evidence(state.tick));

    // The beam keeps sweeping the basin toward the maw — still the funnel throat while
    // the suck lane owns the clump annulus (the clump is what "increases gravity" there).
    // towCount resets above BOTH lanes — a local reset inside _pullPass would wipe
    // the suck lane's annulus count from the same tick. deflectCount rides the same
    // reset point (its basin half lands in _pullPass too).
    rt.towCount = 0;
    resetRefuse(rt);
    rt.deflectCount = 0;
    rt.tooHeavyCount = 0;
    // The clump's merge is the one irreversible sim mutation — a wreck eaten
    // behind a modal screen can't be unseen, so only _absorb freezes with the
    // fuse. The tug/pull lanes keep running: movement is reversible, the annulus
    // keeps its gravity (no dead zone under blocked/blackout — the sim still
    // ticks there), and suckCount stays honest for the funnel read.
    this._suckPass(dt, state, player, core, rt, this._modalHeld(state));
    // Keep the wedge pull alive so the cone keeps feeding material into the ball —
    // outside the suck's annulus, which the core's own lane already owns.
    this._pullPass(dt, state, player, maw, nose, {
      core,
      // r:0 when the clump is capped — the suck lane is disabled then, so the basin
      // lane owns the annulus again rather than leaving a dead zone around the ball.
      r: clumpFull(rt) ? 0 : this._suckRadius(rt),
    });
  },

  /** Ponderous heavy: revolve rate falls off past orbitRatePonderR — a capped
   * 60 wu moon lumbers at ~0.26 rad/s (the 0.3 floor × orbitRate ≈ 25 s/orbit)
   * instead of whipping tangentially faster than a pebble. The floor exists
   * because unfloored that falloff was ~0.2 rad/s — an ~31 s orbit that reads
   * frozen at the fantasy's climax. */
  _orbitRate(rt) {
    return D.orbitRate
      * Math.max(0.3, Math.min(1, D.orbitRatePonderR / Math.max(1, rt.clumpRadius)));
  },

  /** The clump's own gravity well: it widens with the payload but stays bounded —
   * a capped katamari out-reaches the beam's basin deliberately, never ~2× past it.
   * The floor band shrinks on a fresh snag: suckBandWidth 88 alone already
   * out-reaches basinRadius 86, so the "appetite widens with mass" arc had no
   * headroom at the small end — min(88, 50 + r·rise) keeps a pebble's reach honest.
   * The two growth slopes are tuned so the 129 wu cap lands at maxClumpRadius
   * exactly — the appetite ring keeps widening for the WHOLE katamari arc
   * instead of going flat halfway through it. */
  _suckRadius(rt) {
    return Math.min(D.basinRadius * 1.5,
      rt.clumpRadius * (1 + D.suckBandMassGain)
      + Math.min(D.suckBandWidth, D.suckBandFloor + rt.clumpRadius * D.suckBandFloorRise));
  },

  /** Drag absorbables onto the clump and merge the ones that touch. */
  _suckPass(dt, state, player, core, rt, modal = false) {
    const queryRadius = this.helpers && typeof this.helpers.queryRadius === 'function'
      ? this.helpers.queryRadius : null;
    // Reset above the guard — a helper-less host must not publish a frozen +N read forever.
    rt.suckCount = 0;
    // Per-tick meal ledger: the publish carries THIS tick's biggest meal —
    // without the reset the max ratchets to the hold's lifetime wreck and every
    // later pebble over-grades the gulp reads (the last-write under-grade's twin).
    rt.absorbRadius = 0;
    if (!queryRadius) return;
    // The annulus ramps at the cone's own projection speed too — parity with
    // _pullPass for the ~3 ticks between the snag (wake 0.7) and saturation,
    // so a meal in the band doesn't eat full suck while basin siblings ramp.
    const wake = Math.min(1, this._rt.beamWake / 0.15);
    // The band widens with the ball — a capped katamari is hungrier than a fresh
    // snag (katamari escalation legibility; the presentation halo draws the same
    // reach), but stays bounded: ~1.5× the beam's own basin, never ~2× past it.
    const suckR = this._suckRadius(rt);
    const cands = queryPhysicalBodies(state, core.pos, suckR, this.helpers, this._scratch, this._livePhysicalQuery);
    const shipVx = finite(player && player.vel && player.vel.x);
    const shipVz = finite(player && player.vel && player.vel.z);
    for (let i = 0; i < cands.length; i++) {
      const e = cands[i];
      // gyreCore skip is parity with _pullPass — the id check already covers the core
      // itself, but the flag skip makes the single-flagged-body invariant local instead
      // of depending on sweep ordering.
      if (!e || e.alive === false || !e.pos || e.id === core.id || (e.data && e.data.gyreCore)) continue;
      if (e.id === state.playerId) continue;
      if (!isDynamic(e) || PULL_SKIP_TYPES.has(e.type) || e.physicsBody === false) continue;
      if (e.data && e.data.gyreLaunched) continue; // a thrown ball is never re-absorbed
      const admission = ingestionReason(e);
      const absorbable = admission === null;
      if (!absorbable && e.type !== 'projectile') tallyRefusal(rt, admission);
      if (admission === 'too-heavy') {
        // Too heavy to EAT — not too heavy to feel: falls through to the courtesy tug
        // below so the strongest gravity zone (inside owned.r, where the basin lane is
        // suppressed) has no dead spot for a heavy rock hovering at the skin.
        if (!clumpFull(rt)) { rt.tooHeavyCount += 1; rt.tooHeavyLane = 'suck'; }
      }
      const dx = core.pos.x - e.pos.x;
      const dz = core.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz);
      const er = entityRadius(e);
      if (!absorbable) {
        // A non-absorbable body inside the annulus still feels the clump's gravity —
        // courtesy tug toward the core at the same discounted rate the basin gives, or
        // a 60 wu gravity ball has a dead zone around it. The tug runs under the skin
        // too: _pullPass's owned-skip is type-agnostic, so this lane is the ONLY pull
        // a mine/projectile gets inside the annulus. (Inside the skin, rapier contact
        // does the real work; the tug just keeps the gravity story unbroken.)
        // CAP-GAITED: at full mass owned.r=0 hands the annulus back to the basin lane —
        // an ungated tug would stack basin-courtesy + suck-tug on the same body, pulled
        // toward two different anchors at ~2x the intended ceiling.
        if (dist > 1e-4 && !clumpFull(rt)) {
          const tugK = D.nonAbsorbablePull * couplingScale(this._profile(e));
          const tug = D.suckAccel * tugK * wake;
          // The courtesy tow keeps the funnel's chirality too — the absorbable
          // suck lane corkscrews at suckSwirlFrac·swirlBlend; a towed pickup
          // spiraling the basin then ray-shooting straight inside the annulus
          // broke the vocabulary at exactly the most readable range.
          // (dx,dz) here points meal→core — the INWARD radial — so the
          // co-rotating tangent is (dz, −dx): positive angular momentum about
          // the clump, matching the orbit's revolve like the basin lane.
          this._queueAccel(e,
            (dx / dist) * tug + (dz / dist) * tug * D.suckSwirlFrac * rt.swirlBlend,
            (dz / dist) * tug + (-dx / dist) * tug * D.suckSwirlFrac * rt.swirlBlend,
            entityMass(e), dt, state);
          // Same towCount the basin lane publishes — loot riding the annulus is still
          // under tow (the exclusions match _pullPass: a bullet isn't loot, and a
          // too-heavy body already fills TOO HEAVY — without it the same rock counted
          // in BOTH ledgers and both 0->1 cues fired on the same tick at one seat).
          // Without it TOWING drops to 0 exactly while the dragged mass is closest.
          // Same deliberate protected-in-tow contract as _pullPass — the drag
          // is real even when the pocket isn't.
          if (admission !== 'too-heavy' && e.type !== 'projectile' && tugK > 0.05) {
            rt.towCount += 1;
            rt.towLane = 'suck'; // the 0->1 tick speaks where the tow was grabbed
          }
          if (e.type === 'projectile' && tugK > 0.05) {
            rt.deflectCount += 1;
            rt.deflectLane = 'suck';
          }
          // Tugged mass inside the annulus glows at its discounted share too —
          // abs:false: courtesy tows can never be caught, so they never get the hot seat.
          if (this._spotScratch.length < D.basinSpotMax * 4) {
            this._spotScratch.push({ x: e.pos.x, z: e.pos.z, r: er, k: tugK,
              abs: false, heavy: admission === 'too-heavy', hostile: e.type === 'projectile' });
          }
        }
        continue;
      }
      // Surface contact → merge into the ball (mass union; radius by volume, capped). The
      // meal sticks the moment its skin crosses the clump's — katamari stick-on-touch, not a
      // nested overlap, so a fast spiral can't orbit forever inside the band.
      // Fixed epsilon, not a multiplier: a 1.15x factor scales with the ball — a capped
      // 60 wu clump would eat a 6 wu rock ~10 wu before resting contact (vacuum-at-
      // range). A flat +4 wu beats permanent sub-skin orbit without the overreach.
      if (dist <= rt.clumpRadius + er + D.absorbEpsilonWu) {
        // The merge is the one irreversible lane — it freezes under a live modal
        // (a wreck eaten behind a screen can't be unseen); the meal rests at
        // contact and lands on the first visible tick.
        if (clumpFull(rt)) tallyRefusal(rt, MATTER_REFUSAL.SATURATED); // resting at the skin, refused: full
        else if (!modal && (state.tick | 0) >= rt.nextAbsorbTick) {
          // One meal per gap: a pile already touching the core folds in as x2, x3, x4 instead of
          // one pop. The rest rest at the skin (still pulled, still in contact) until their turn.
          if (this._absorb(state, rt, core, e, dx, dz, dist)) rt.nextAbsorbTick = (state.tick | 0) + D.absorbGapTicks;
        }
        continue;
      }
      // Below the merge check: a body absorbed THIS tick is the clump's mass, not
      // incoming mass — counting it would publish it in the +N read for one frame.
      if (!clumpFull(rt)) rt.suckCount += 1;
      if (dist > 1e-4) {
        // A FULL clump can't keep another gram — stop vacuuming meals it will never
        // merge. Same gate _absorb enforces at contact, extended to the pull lane so a
        // capped ball doesn't drag leeches against its skin forever.
        if (clumpFull(rt)) { tallyRefusal(rt, MATTER_REFUSAL.SATURATED); continue; }
        const couple = couplingScale(this._profile(e));
        const pull = D.suckAccel * couple * wake;
        const mass = entityMass(e);
        let ax = (dx / dist) * pull;
        let az = (dz / dist) * pull;
        // The last stretch corkscrews, not ray-shoots: the funnel's own swirl
        // language and the basin's mawSwirlAccel both promise a spiral-in, so the
        // radial pull gets a tangential share keyed to the eased stir — a meal
        // visibly whips around the katamari once on the way in.
        ax += (dz / dist) * pull * D.suckSwirlFrac * rt.swirlBlend;
        az += (-dx / dist) * pull * D.suckSwirlFrac * rt.swirlBlend;
        // Gentle frame damping so incoming mass settles onto the ball instead of orbiting it.
        ax -= (finite(e.vel && e.vel.x) - shipVx) * D.suckDamping;
        az -= (finite(e.vel && e.vel.z) - shipVz) * D.suckDamping;
        this._queueAccel(e, ax, az, mass, dt, state);
        // The last stretch of the feed glows like a basin victim: pre-stage the spot
        // into the pull lane's scratch (_suckPass runs before _pullPass in HOLD) so a
        // spiraling meal competes for the 8 glow slots by the same k ordering.
        if (couple > 0.05 && this._spotScratch.length < D.basinSpotMax * 4) {
          // 1.25x boost keys on couple (mass response) — then folds in distance:
          // (1 + 1−dist/suckR) doubles the weight at the skin vs the annulus lip,
          // so the meal about to be eaten outranks a heavier body still crossing
          // the band for the hot seat instead of losing on raw response alone.
          this._spotScratch.push({ x: e.pos.x, z: e.pos.z, r: er,
            k: Math.min(1, couple * 1.25 * (1 + Math.max(0, 1 - dist / Math.max(1, suckR)))),
            abs: true });
        }
      }
    }
    // Belt gravel inside the annulus promotes too — the lane queried only live
    // entities, so the drawn appetite ring (up to ~129 wu on a big orbit, past
    // the 86 wu basin the pull lane promotes against) covered field rocks it
    // could never pull or eat. Top-2 nearest per tick bounds body churn on a
    // dense belt; a FULL clump stops reifying meals it can't merge.
    if (!clumpFull(rt)) {
      const rocks = queryAsteroidField(state, core.pos, suckR, this._fieldRocks);
      if (rocks.length > 2) rocks.sort((a, b) =>
        ((a.pos.x - core.pos.x) * (a.pos.x - core.pos.x) + (a.pos.z - core.pos.z) * (a.pos.z - core.pos.z))
        - ((b.pos.x - core.pos.x) * (b.pos.x - core.pos.x) + (b.pos.z - core.pos.z) * (b.pos.z - core.pos.z)));
      let promoted = 0;
      for (let i = 0; i < rocks.length && promoted < 2; i++) {
        const rec = rocks[i];
        if (!rec || rec.alive === false || rec.liveEntityId != null) continue;
        promoteAsteroidFieldRock(state, rec.id, this.helpers, 'gyre_snare');
        promoted++;
      }
      this._fieldRocks.length = 0;
    }
  },

  _absorb(state, rt, core, e, dx, dz, dist) {
    if (clumpFull(rt)) return false;
    if (ingestionReason(e) !== null) return false;
    // Hull Accretion caps bind before the reservation: a meal that would breach the
    // stuck body/tonne cap rests at the skin, whole and alive, refused saturated.
    if (this._accretionActive(state)) {
      const totals = this._accretionTotals();
      const caps = this._accretionCaps();
      if (totals.bodies + 1 > caps.maxBodies || totals.mass + entityMass(e) > caps.maxMass) {
        tallyRefusal(rt, MATTER_REFUSAL.SATURATED);
        return false;
      }
    }
    // Capture is a representation transaction: RESERVE before any mass moves. A reentrant call
    // (an event subscriber, a repeated contact, a save callback) finds the ticket and is refused,
    // so one body can never be counted twice. The ref carries the occupant generation, so a
    // recycled id is a different body.
    const reservation = rt.capture.reserve(memberRef(e, occupantGenerationOf), entityMass(e));
    if (!reservation.ok) return false;
    const before = { mass: rt.clumpMass, radius: rt.clumpRadius, total: rt.totalAbsorbed };
    try {
      return this._mergeMeal(state, rt, core, e, dx, dz, dist, reservation.ticket);
    } catch (err) {
      // A throw before the commit leaves the meal alive and the ledger as it was: give the
      // ticket back and undo the bookkeeping, then let the failure surface.
      if (rt.capture.cancel(reservation.ticket)) {
        rt.clumpMass = before.mass; rt.clumpRadius = before.radius; rt.totalAbsorbed = before.total;
      }
      throw err;
    }
  },

  _mergeMeal(state, rt, core, e, dx, dz, dist, ticket) {
    // The merge itself is the shared seam (src/matter/aggregateCapture.js): plan everything off the
    // core's pre-merge state, then perform it through the physics membrane and the entity remover.
    // The knock is a declared EXTERNAL-tool impulse — the lash is what holds the ball — and the
    // grown inertia is one number for the meal's angular momentum and the physics rebuild.
    const plan = planMeal(core, e, { mass: rt.clumpMass, radius: rt.clumpRadius }, { dx, dz, dist }, D, D.maxClumpRadius, this._planScratch || (this._planScratch = {}));
    const em = plan.em;
    const er = plan.er;
    const nx = plan.nx;
    const nz = plan.nz;
    rt.clumpMass = plan.mass;
    // Ingestion is whole-body: if the meal cannot fit it stays alive with all its mass.
    rt.clumpRadius = plan.radius;
    // Each member keeps its actual surface and approach so the clump is visibly made
    // from what the player collected. The member ceiling stops further ingestion.
    rt.totalAbsorbed += 1;
    // The gulp direction is a per-tick channel; the full ledger remains the payload.
    rt.absorbDir.x = nx; rt.absorbDir.z = nz;
    // Publish carries the tick's BIGGEST meal (last-write used to under-grade a
    // wreck-then-pebble batch — every per-meal channel grades on its own em/er
    // locals, only this publish ledger needed the max).
    rt.absorbRadius = Math.max(rt.absorbRadius || 0, er);
    if (rt.members.length < D.maxAbsorbRecords) {
      const member = { type: e.type, material: environmentMaterialOf(e),
        typeId: e.data?.typeId || null, mass: em, radius: er, nx, nz };
      const seat = { ...member, id: e.id, occupantGeneration: occupantGenerationOf(e) };
      mealSamples.set(member, { simTime: state.simTime, seat, contact: {
        ...seat, x: e.pos.x, z: e.pos.z, vx: finite(e.vel?.x), vz: finite(e.vel?.z),
      } });
      rt.members.push(member);
    }
    applyMeal({
      helpers: this.helpers, evidence: this._evidence(state.tick), ledger: rt.capture,
      markVisual: this.helpers && typeof this.helpers.markEntityVisualChanged === 'function'
        ? this.helpers.markEntityVisualChanged : null,
    }, core, e, plan, ticket);
    if (this.bus) {
      this.bus.emit(GYRE_EVENTS.absorbed, {
        id: e.id, coreId: core.id, victimId: e.id, victimType: e.type, mass: em,
        clumpMass: rt.clumpMass, clumpRadius: rt.clumpRadius,
        nx: dist > 1e-4 ? -dx / dist : 0, nz: dist > 1e-4 ? -dz / dist : 0,
        tick: state.tick,
      });
      // A dense belt feed can merge several bodies per tick — the absorb event fires for
      // every one (HUD honesty) but the glass tick is rate-gated so it stays readable
      // instead of stacking into noise.
      const nowS = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
      if (nowS - rt.lastAbsorbCueS >= D.absorbCueMinGapS) {
        rt.lastAbsorbCueS = nowS;
        // Meal size in the ear too: the tick drops pitch as the victim gets heavier — a
        // pebble ticks high, a wreck thuds low. And the whole arc creeps upward with the
        // GROWTH CURVE (mass fraction, not meal count) — a capped moon's 40th meal still
        // escalates while a pebble pile can't fake hunger at count 20.
        this.bus.emit('audio:cue', {
          // Meal size in the loudness too: a wreck gulp lands ~0.9 while belt
          // gravel keeps the quiet tick — every other meal channel (knock,
          // glint, shake, pad pulse, the rate above) already grades on em.
          id: 'gyre_snare_absorb', gain: 0.55 + 0.35 * Math.min(1, em / 160),
          rate: 1.15 - Math.min(0.5, em / 160)
            + 0.3 * Math.pow(Math.min(1, rt.clumpMass / D.maxClumpMass), 0.75),
          // The gulp speaks at the SKIN CONTACT, not the clump's heart — on a
          // capped 60 wu ball a center-seated cue sits ~60 wu off the swallow
          // (the same gap hit-side glints and the funnel dip were authored to fix).
          position: { x: e.pos.x, z: e.pos.z },
        });
        // The haptic ride shares the gate: a dense belt feed would otherwise hold the
        // pad in a continuous buzz exactly where the audio designers decided it should
        // stay a discrete tick. gyre:absorbed still fires per-meal for HUD honesty.
        this.bus.emit(GYRE_EVENTS.absorbTick, { id: core.id, coreId: core.id, mass: em, clumpMass: rt.clumpMass, tick: state.tick });
      }
      // Saturation beat: the absorb that first crosses the cap gets its own voice so
      // the FULL moment lands through the ear, not just the HUD flag.
      if (clumpFull(rt) && !rt.fullCueLatched) {
        rt.fullCueLatched = true;
        this.bus.emit('audio:cue', { id: 'gyre_snare_full', gain: 0.8 });
        // The escalation arc's ceiling beat reaches the hands too — every other
        // latch pulses the pad (absorb even lerps with mass); FULL completes it.
        this.bus.emit(GYRE_EVENTS.full, {
          id: core.id, coreId: core.id, playerId: state.playerId || null,
          mass: rt.clumpMass, tick: state.tick,
        });
      }
    }
    return true;
  },

  _releaseProtectedCore(core) {
    // A cargo/quest owner can adopt a formerly empty core while it is held. Preserve
    // that owner's current deadlines instead of restoring the pre-snag stash over them.
    delete core.data.gyreCore;
    this._restoreLifetime(core, true);
    if (this.helpers && typeof this.helpers.markEntityVisualChanged === 'function') this.helpers.markEntityVisualChanged(core);
    // Involuntary losses narrate themselves (cap_dry/strained/drained all toast or
    // voice) — the quietest path in the file shouldn't be the one where someone
    // else's cargo simply de-rezzes mid-hold.
    if (this.bus) this.bus.emit('toast', { kind: 'warn', text: 'Gather — clump reclaimed', ttl: 1.6 });
    this._drop('core_adopted');
  },

  /**
   * Accretion release: stick the carried clump to the hull. The merge is the same
   * attach call an absorb performs (planMeal/applyMeal — wire through the physics
   * membrane, consume the core entity, grow the authored body), with the PLAYER as
   * the aggregate core and the clump as the meal. Radius is capped at the hull's own
   * so the ram silhouette never swells; _applyHullMass then reasserts the canonical
   * base+stuck mass/inertia. The core entity is gone — no orphan collider — and its
   * member ledger rides the hull members for the presentation lumps.
   */
  _stickTransfer(state, player) {
    const rt = this._rt;
    const core = this._heldCore(state);
    if (!player || !core || core.alive === false || !core.pos) {
      this._drop(!player ? 'player_lost' : 'core_lost');
      return false;
    }
    if (hasProtectedContent(core)) { this._releaseProtectedCore(core); return false; }
    const base = this._captureHullBase(player);
    const playerR = entityRadius(player);
    const dx = player.pos.x - core.pos.x;
    const dz = player.pos.z - core.pos.z;
    const plan = planMeal(player, core,
      { mass: (base ? base.mass : entityMass(player)) + finite(rt.hullStuckMass), radius: playerR },
      { dx, dz, dist: Math.hypot(dx, dz) }, D, playerR,
      this._stickScratch || (this._stickScratch = {}));
    const coreMember = { type: core.type, material: environmentMaterialOf(core),
      typeId: core.data?.typeId || null, mass: finite(plan.em), radius: finite(plan.er),
      nx: finite(plan.nx), nz: finite(plan.nz) };
    const carriedMembers = rt.members.slice();
    const carriedBodies = 1 + (rt.totalAbsorbed | 0);
    applyMeal({
      helpers: this.helpers, evidence: this._evidence(state.tick), ledger: null,
      markVisual: this.helpers && typeof this.helpers.markEntityVisualChanged === 'function'
        ? this.helpers.markEntityVisualChanged : null,
    }, player, core, plan, null);
    rt.hullStuckMass += finite(plan.em);
    rt.hullStuckBodies += carriedBodies;
    rt.hullMembers.push(coreMember, ...carriedMembers);
    if (rt.hullMembers.length > 32) rt.hullMembers = rt.hullMembers.slice(0, 32);
    this._drop('stuck');
    this._applyHullMass(player);
    if (this.bus) {
      const totals = this._accretionTotals();
      const caps = this._accretionCaps();
      const capped = totals.bodies >= caps.maxBodies || totals.mass >= caps.maxMass;
      this.bus.emit('toast', {
        kind: 'info',
        text: capped ? 'Hull full — load stuck' : 'Stuck to the hull',
        ttl: 1.6,
      });
      if (capped) this.bus.emit('audio:cue', { id: 'gyre_snare_full', gain: 0.8 });
    }
    return true;
  },

  /** Release: bowl the clump along the nose. */
  _launch(state, player) {
    // Under Hull Accretion a release sticks instead of bowling — divert here so no
    // caller (release edge, dry edge, a future one) can bowl a stuck load.
    if (player && this._accretionActive(state)) { this._stickTransfer(state, player); return; }
    const rt = this._rt;
    const core = this._heldCore(state);
    if (!player || !core || core.alive === false || !core.pos) {
      this._drop(!player ? 'player_lost' : 'launch_without_core');
      return;
    }
    if (hasProtectedContent(core)) { this._releaseProtectedCore(core); return; }
    const dir = this._launchDirObj || (this._launchDirObj = { x: 1, z: 0 });
    this._noseDir(player, dir);
    rt.phase = PHASE.LAUNCH;
    rt.launchLeft = D.launchTicks;
    // The heave grades by payload like the pull distance already does: a capped
    // moon takes the longer bow (+3 ticks ≈ 150 ms) while a pebble keeps the
    // snappy ~100 ms draw — the fantasy's biggest throw visibly loads.
    // One plan for the whole throw (src/matter/aggregateMass.js): the coil, the commanded speed, the
    // impact scale and the recoil all come from the same object the preview reads, so the line the
    // pilot sees and the burst that executes cannot disagree.
    const plan = launchPlan(rt.clumpMass, D);
    rt.launchWindupTotal = plan.windupTicks;
    rt.launchWindup = rt.launchWindupTotal;
    rt.launchCarry = 0;
    // The aim freezes at the RELEASE edge — the slingshot read. The ball doesn't fly
    // for ~117 ms (windup + first burst), and re-deriving at the burst would let the
    // player steer the throw mid-coil: you aim, then the coil bows you away.
    rt.launchDir.x = dir.x;
    rt.launchDir.z = dir.z;
    // rt.coreId keeps pointing at the now-flying ball through the 5-tick burst — the
    // clump overlay + pub.coreId ride the payload until _finishLaunch clears it.
    rt.launchedId = core.id;
    rt.ballId = core.id; // outlives LAUNCH so render/HUD can track the bowling ball to its grave
    rt.basinCount = 0; // the "N in net" read is basin-only — a flying ball owns none
    rt.basinMass = 0;
    rt.suckCount = 0;  // same for the annulus half — a debugger never reads a stale +N
    rt.towCount = 0;   // no pull lane runs through LAUNCH — don't publish a stale tow
    resetRefuse(rt);
    rt.deflectCount = 0;
    rt.tooHeavyCount = 0;
    rt.holdLag = 0;    // HOLD-only channel — nothing may read a stale drag residual
    // The absorb ledger is per-tick too — _suckPass's reset stops the moment the
    // coil starts, so a meal eaten on the launch tick would pin pub.absorbR at
    // its tick-max through the whole ~11-tick windup + burst.
    rt.absorbDir.x = 0; rt.absorbDir.z = 0; rt.absorbRadius = 0;
    // basinSpots deliberately rides through LAUNCH: the victims are still real
    // free bodies at their last-dragged spots, and the presentation fades the
    // pull glows on (1 - launchWindup01) — "the well collapsing into the throw".
    // An instant clear here popped them ~11 ticks before the launched close
    // ramp even started. _finishLaunch's ledger reset owns the real clear.
    rt.ballMass = rt.clumpMass;
    // The floor itself sags with throw mass: a capped moon bowls ~22% slower than a
    // pebble — heavy reads heavy in the ARC, not just growl/recoil. Computed HERE,
    // off the frozen ballMass, so provenance/kill-credit magnitude sees the real
    // thrown Δv and the burst just consumes it.
    rt.launchSpeedEff = plan.speed;
    // The katamari lumps are part of the thrown payload — freeze the ledger so the glass
    // clump overlay keeps riding the ball through its whole flight instead of shedding at OFF.
    rt.ballMembers = rt.members.slice();
    rt.ballClumpRadius = rt.clumpRadius;
    rt.ballAbsorbs = rt.totalAbsorbed;
    this._armBall(state, core, {
      impactScale: plan.impactScale, magnitude: rt.clumpMass * rt.launchSpeedEff,
      clumpRadius: rt.clumpRadius, absorbs: rt.ballAbsorbs, members: rt.ballMembers,
      weaponId: WEAPON_ID, tag: 'gyre_launch', clearMark: 'gyreCore',
    });
    if (this.bus) {
      this.bus.emit(GYRE_EVENTS.launched, {
        id: core.id, coreId: core.id, mass: rt.clumpMass, radius: rt.clumpRadius,
        // The honest speed at the release edge is launchSpeedEff (post-mass-penalty);
        // carry isn't known until the burst, so the authored floor would lie.
        speed: rt.launchSpeedEff, dir: { x: dir.x, z: dir.z }, members: rt.members.length,
        // members is the bounded VFX-ledger count (≤28) — the honest absorb total
        // rides beside it so consumers don't silently under-report past the cap.
        absorbs: rt.totalAbsorbed,
        tick: state.tick,
      });
    }
    // The kinetic payoff (shake + Newton kick + the launch crack itself) does NOT land
    // here — it rides the first burst tick in update() so the biggest beat hits the
    // moment the coil RELEASES the ball, not while it's still winding back. The crack's
    // recipe attack is 1 ms: emitted here it would fire a beat early, against the design.
  },

  /**
   * Arm a body as a thrown aggregate: the weapon payload (authored impact scale), the kill-credit
   * provenance, a bounded flight, the serializable meta shadow and a seat in the watch ledger. One
   * seam for Gyre's own release and for an aggregate another owner (the Pull collector) throws, so a
   * thrown knot has exactly one lifecycle: watch, retire, hand-back, save, boundary sweep.
   * spec = { impactScale, magnitude, clumpRadius, absorbs, members, weaponId, tag, clearMark }.
   */
  _armBall(state, core, spec) {
    const rt = this._rt;
    // The ball becomes a weapon: authored impact scale + provenance for kill credit + a
    // bounded flight so the map doesn't keep it forever.
    const scale = spec.impactScale;
    core.data = core.data || {};
    if (core.physicsBody !== false) {
      // physicsBody===false is an authored opt-out — materializing a record here
      // would make shouldSyncPhysicsBodyEntity spawn a body the entity declined.
      core.physicsBody = core.physicsBody || {};
      // Stash any authored scale so the adoption hand-back restores it rather than
      // leaving the entity un-damped (or keeping the weapon scale) forever. ?? null:
      // clonePlain/JSON drops undefined-valued keys — a serialized ball would load
      // armed but ledger-less, and _disarmBall's 'in' gate would early-return on it
      // forever (a permanently-armed collider). null round-trips; ?? preserves an
      // authored 0 (0 ?? null === 0).
      core.data.gyrePrevImpactScale = core.physicsBody.impactDamageScale ?? null;
      core.physicsBody.impactDamageScale = scale;
      // Bump the body revision — RESOLVED_BODY_CACHE keys on (body, revision), so the
      // authored-spec write must invalidate or the resolved spec reads stale.
      core.physicsBody.revision = Math.max(0, Math.trunc(finite(core.physicsBody.revision))) + 1;
    }
    delete core.data[spec.clearMark || 'gyreCore'];
    // Launch stamps its own TTL. The authored-lifetime stashes ride on the ball so an
    // adoption hand-back can restore them — symmetric with the drop contract; a boundary
    // sweep drops them as old-timeline residue.
    core.data.gyreLaunched = true;
    core.data.despawnAt = (Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60) + D.ballTtlS;
    recordImpulseProvenance(core, {
      actorId: state.playerId,
      weaponId: spec.weaponId,
      tag: spec.tag,
      appliedTick: state.tick | 0,
      magnitude: spec.magnitude,
    });
    holdImpulseProvenance(core, (state.tick | 0) + Math.round(D.launchProvenanceHoldS * TICKS_PER_S), state.tick | 0);
    // Serializable shadow of the WeakMap record: a save:loaded ball keeps despawnAt +
    // weapon scale but loses its entity-keyed provenance — the boundary sweep re-stamps
    // kill credit from this meta. holdUntilSim rides despawnAt, the flight's outer bound.
    core.data.gyreLaunchMeta = {
      actorId: state.playerId == null ? null : state.playerId,
      weaponId: spec.weaponId,
      tag: spec.tag,
      magnitude: spec.magnitude,
      holdUntilSim: core.data.despawnAt,
      clumpRadius: spec.clumpRadius,
      // The absorb ledger serializes too — a re-adopted ball republishes its real
      // ×N and the glass-clump overlay rebuilds its lumps instead of collapsing to
      // the bare collider silhouette.
      absorbs: spec.absorbs,
      members: spec.members ? spec.members.slice() : null,
    };
    // Watch every launched id, not just the newest: a second launch or a save-load
    // that keeps the entity alive would otherwise orphan gyreLaunched + weapon scale
    // forever. AFTER the marks: the overflow scan prefers an unmarked slot, and a
    // freshly-pushed pre-mark ball would read as one and evict itself.
    this._trackBall(core.id);
    if (this.helpers && typeof this.helpers.markEntityVisualChanged === 'function') this.helpers.markEntityVisualChanged(core);
  },

  /**
   * Take a thrown aggregate from another owner (the Pull collector). The caller has already decided
   * and paid; this stamps the flight, mirrors it for the HUD/glass and watches it. The burst itself is
   * the caller's. Returns the launch plan the caller should execute, or null.
   */
  adoptThrownAggregate(core, spec) {
    const state = this.state;
    const rt = this._rt;
    if (!state || !rt || !core || core.alive === false || !core.pos) return null;
    const plan = launchPlan(spec.mass, spec.tuning || D);
    const members = Array.isArray(spec.members) ? spec.members.slice() : [];
    rt.ballId = core.id;
    rt.ballMass = spec.mass;
    rt.ballMembers = members;
    rt.ballClumpRadius = spec.radius;
    rt.ballAbsorbs = spec.absorbs | 0;
    this._armBall(state, core, {
      impactScale: plan.impactScale, magnitude: spec.mass * plan.speed, clumpRadius: spec.radius,
      absorbs: rt.ballAbsorbs, members, weaponId: spec.weaponId || WEAPON_ID, tag: spec.tag || 'gyre_launch',
      clearMark: spec.clearMark || 'gyreCore',
    });
    if (this.bus) {
      this.bus.emit(GYRE_EVENTS.launched, {
        id: core.id, coreId: core.id, mass: spec.mass, radius: spec.radius, speed: plan.speed,
        dir: spec.dir ? { x: spec.dir.x, z: spec.dir.z } : { x: 1, z: 0 }, members: members.length,
        absorbs: rt.ballAbsorbs, tick: state.tick, source: spec.source || 'external',
      });
    }
    return plan;
  },

  _finishLaunch(state) {
    const rt = this._rt;
    rt.phase = PHASE.OFF;
    // A press during the ~5-tick launch burst is a real edge, not held-through-launch
    // (launch only starts on release): if the key is held when OFF lands, clear the
    // latch so next tick's rising edge re-opens the beam instead of eating the press.
    if (this._held(state)) rt.wasHeld = false;
    rt.coreId = null;
    rt.coreGeneration = null;
    rt.clumpMass = 0;
    rt.clumpRadius = 0;
    rt.members.length = 0;
    rt.capture.reset();
    rt.absorbDir.x = 0; rt.absorbDir.z = 0; rt.absorbRadius = 0;
    rt.launchWindup = 0;
    rt.launchWindupTotal = 0;
    rt.launchCarry = 0;   // consumed by the burst — the launch ledger dies with its phase
    rt.launchFwd = 0;
    rt.launchSpeedEff = 0;
    rt.launchDir.x = 1; rt.launchDir.z = 0; // drop-path symmetry — a clean bowl leaves no stale aim
    // The beam ended in a THROW, not a release or a tear — a previous lash's 'strained'
    // must not dress a clean bowl's close ramp as a slip.
    rt.dropReason = 'launched';
    rt.fuseCueLatched = false;
    rt.strainCueNextTick = 0; // ledger symmetry with _drop — dead data, nothing stale survives
    rt.tornTrack = null;      // a completed bowl ends the previous torn body's follow,
                            // same as _drop — its rubble chase must not ride into the
                            // next hold
    rt.beamWake = 0;
    // Same live-side ledger reset _drop does: after the ball dies a core-less re-beam
    // must not publish the dead clump's count/cue state as if it were live. The frozen
    // ball ledger (ballId/ballMass/ballMembers/ballClumpRadius/ballAbsorbs) survives —
    // it is the payload's own bookkeeping, not the beam's.
    rt.totalAbsorbed = 0;
    rt.basinCount = 0;
    rt.basinMass = 0;
    rt.suckCount = 0;
    rt.towCount = 0;
    resetRefuse(rt);
    rt.deflectCount = 0;
    rt.tooHeavyCount = 0;
    rt.holdLag = 0;
    rt.basinSpots.length = 0;
    rt.orbitSeed = 0;
    rt.orbitAngle = 0;
    rt.orbitDir = 1;
    rt.swirlBlend = 1;
    rt.lastAbsorbCueS = -1e9;
    rt.strainCueLatched = false;
    rt.fullCueLatched = false;
    rt.basinCatchLatched = false;
    rt.tooHeavyLatched = false;
    rt.tooHeavyLane = null;
    rt.towLatched = false;
    rt.towLane = null;
    rt.deflectLatched = false;
    rt.deflectLane = null;
    // ballOverflow deliberately NOT reset — twin of _drop: the thrown balls die this
    // tick and the recount reaches 0 on its own within ~0.5 s; a forced zero would
    // only misreport any overflow ball still legitimately flying.
    rt.prevPreyD = Infinity; rt.snagRiserT = 0; // riser ledgers — twin of the _drop reset
    rt.catchTickPeak = 0;         // drop/finishLaunch reset symmetry — the ratchet
    // dies with the funnel: _publish's latch clear covers non-BEAM ticks anyway
    rt.prevBasinN = 0; rt.prevSuckN = 0; // and the prev-count ledgers — a re-beam
    // after a completed bowl must not diff its first counts off the thrown beam's tail
    rt.launchedId = null;
    // ballId/ballMass deliberately survive: the clump visual keeps riding the thrown mass until it
    // despawns, and the HUD's "ball live" dot reads the same flag.
    if (this.bus) {
      this.bus.emit(GYRE_EVENTS.beamOff, {
        id: (this.state && this.state.playerId) || null,
        playerId: (this.state && this.state.playerId) || null,
        phase: PHASE.LAUNCH, reason: 'launched', tick: this.state && this.state.tick,
      });
    }
  },

  // ── ball watch retire — sim-side work (emits cues, mutates entity data) ──────
  // Deliberately OUT of _publish: the mirror pass must not mutate LIFECYCLE
  // state — a publish that mutates is how a retired primary re-fired its own
  // grave the next tick. (Edge-latched emit bookkeeping — basinCatchLatched,
  // tooHeavyLatched, catchTickPeak, prevBasinN/prevSuckN, the cue latches —
  // still writes rt inside _publish by design: those gate the emits' own
  // edges, ride published values, and mutate nothing any other lane reads.)
  // Runs in update() immediately before the mirror write.
  /** The adopted-throw producer cancels through the same payload/lifetime owner as Gyre. */
  handBackThrownAggregate(core) {
    if (!core || core.alive === false || this.state?.entities?.get(core.id) !== core || !core.data) return false;
    this._handBack(core);
    this._unwatchBall(core.id);
    return true;
  },

  _sweepBallWatch(state) {
    const rt = this._rt;
    if (!rt || !state) return;
    // Lazily create the mirror like _publish — the retire pass below is SIM-SIDE
    // (unwatch + disarm + meta shed) and must not depend on a presentation mirror
    // existing first. "unwatched ⇒ disarmed" runs on the very first tick.
    const pub = this._ensurePub(state);
    // The torn-core follow window counts down HERE — _publish only reads the
    // track, so sim bookkeeping stays out of the read-only publish pass. The
    // dead-entity clear lives here too: an expired corpse ends the follow on
    // the same tick the countdown would have anyway.
    if (rt.tornTrack) {
      const torn = state.entities ? state.entities.get(rt.tornTrack.id) : null;
      const recycled = torn && rt.tornTrack.gen != null && occupantGenerationOf(torn) !== rt.tornTrack.gen;
      if ((rt.tornTrack.ticks -= 1) <= 0 || !torn || torn.alive === false || !torn.pos || recycled) rt.tornTrack = null;
    }
    // The overflow tail isn't tracked by name — recount it ~2x/s against the live
    // entity map instead of letting a quiet overflow death pin `· +N` for its whole
    // ~9 s TTL. _trackBall's increment keeps the count instant on eviction; this
    // reconcile drops it as unwatched balls die. Marked-and-not-watched IS the tail:
    // every gyreLaunched body was tracked at launch or re-watched at init.
    rt.overflowSweepT = (rt.overflowSweepT || 0) + 1;
    if (rt.overflowSweepT >= 30) {
      rt.overflowSweepT = 0;
      // No watched balls and no tail: no marked-not-watched body can exist —
      // gyreLaunched is only written in _launch immediately before _trackBall,
      // the eviction is the tail's only producer, and the boundary sweep
      // re-watches every marked body. Skip the map scan while the system sits OFF.
      if (rt.ballIds.length || rt.ballOverflow) {
        let n = 0;
        if (state.entities) for (const [id, e] of state.entities) {
          if (!e || e.alive === false || !e.data || !e.data.gyreLaunched || rt.ballIds.indexOf(id) !== -1) continue;
          // despawnAt != null: an unwatched adoptee whose deadline a foreign owner
          // stripped is an immortal disarmed body, not a ball still flying to a grave —
          // it must not pin the tail forever (watched adoptees shed via _handBack).
          if (e.data.despawnAt != null && !hasProtectedContent(e)) n++;
          // And it's not just a miscount: an adopted unwatched body skipped by the
          // recount would stay marked — pull/snag/suck-immune — until a boundary
          // sweep happened to re-watch it. Hand it back: shed the mark + the lash's
          // deadline stash so the adopter's body rejoins the field (parity with
          // the watched-adoptee hand-back lane).
          else this._handBack(e);
        }
        rt.ballOverflow = n;
      }
    }
    // Default each tick: the grave ring only blooms when the ball actually DIES — an
    // adoption hand-back (live body, deadline stripped by a foreign owner) drops
    // launchedId without a grave, and must not shatter under a still-live body.
    pub.ballGrave = false;
    // Ordering contract: this clear and _publish's graves/balls refill run
    // back-to-back inside update — a reader interposed between them would see
    // a transient-empty mirror. Keep them adjacent if a third caller ever
    // lands between the two passes.
    if (pub.graves === null) pub.graves = [];
    pub.graves.length = 0;
    // Retire pass over EVERY watched launched id — not just the HUD's primary ball:
    // a second launch or a boundary reload can orphan an older marked body, and an
    // adopted orphan (deadline stripped by encounterScripts/egress/lootShards) must not
    // keep gyreLaunched immunity + weapon scale forever.
    if (rt.ballIds.length && state && state.entities) {
      for (let i = rt.ballIds.length - 1; i >= 0; i--) {
        const e = state.entities.get(rt.ballIds[i]);
        // Collector throws and completed Gyre bursts no longer run the LAUNCH-phase adoption
        // guard. A new cargo/mission owner still takes the physical body, never its weapon payload.
        // The active Gyre coil retains its own hand-back + feedback path below in update().
        if (e && e.alive !== false && e.data?.gyreLaunched && hasProtectedContent(e)
          && !(rt.phase === PHASE.LAUNCH && this._heldCore(state) === e)) this._handBack(e);
        // A non-primary ball's quiet-TTL grave: the lifetime sweep kills and compacts it
        // later this same step, so the shatter sings HERE on its last live tick — same
        // rule the primary ballId path uses below. A 2400t ball deserves a grave.
        if (e && e.alive !== false && e.data && e.data.gyreLaunched && e.pos
          && e.data.despawnAt != null && Number.isFinite(state && state.simTime)
          && state.simTime >= e.data.despawnAt && rt.ballIds[i] !== rt.ballId) {
          if (this.bus) {
            const bdf = Math.min(1, entityMass(e) / D.maxClumpMass);
            this.bus.emit('audio:cue', {
              id: 'gyre_snare_ball_death',
              // Mass-graded like the launch voice — a pebble's shatter cracks
              // bright, a capped moon's bowls out low and heavy.
              gain: 0.45 + 0.3 * bdf, rate: 1.1 - 0.35 * bdf,
              position: { x: e.pos.x, z: e.pos.z },
            });
            this.bus.emit(GYRE_EVENTS.ballGrave, { id: e.id, tick: state && state.tick });
          }
          // Ring for the HUD mirror too: a retired non-primary ball still deserves a
          // visual grave — the lane's quiet-TTL shatter was audio-only. The id
          // rides along so the secondary overlay can tell a real death from an
          // adoption (which never publishes a grave — the body lives on).
          const meta = e.data.gyreLaunchMeta;
          pub.graves.push({
            id: e.id,
            x: e.pos.x, z: e.pos.z,
            // Symmetry with the balls[] lane (:1843): a pre-meta serialized ball
            // rings at its real collider size, not the 6 wu floor.
            r: meta && Number.isFinite(meta.clumpRadius) ? meta.clumpRadius : entityRadius(e),
          });
          // unwatched ⇒ disarmed — same invariant the overflow/adoption paths keep:
          // the payload never outlives the watch, even when the body dies this step.
          // The credit shadow sheds too: it rides the mark only while the ball can
          // still ACT — a deadline-passed body's kills are already settled.
          this._disarmBall(e);
          clearImpulseProvenance(e);
          delete e.data.gyreLaunchMeta;
          // The mark sheds too: the lifetime sweep should kill this body in the same
          // step, but if the skip path ever lets it live (unready index, a future
          // absorbable type) a marked unwatched body is pull/snag/suck-immune forever.
          delete e.data.gyreLaunched;
          if (rt.launchedId === rt.ballIds[i]) rt.launchedId = null;
          rt.ballIds.splice(i, 1);
          continue;
        }
        if (!e || e.alive === false || !e.data || !e.data.gyreLaunched || !e.pos
          || e.data.despawnAt == null) {
          // A marked non-primary that DIED in flight rings at its grave — the
          // primary gets the same on any death (pub.ballGrave below), and it
          // lives in this list too, so skip it or the ring blooms twice. Only
          // while the mark still owns the body: an adopter's stripped corpse
          // narrates for its new owner (the asymmetry documented below).
          if (e && e.alive === false && e.pos && e.data && e.data.gyreLaunched
            && rt.ballIds[i] !== rt.ballId) {
            const gMeta = e.data.gyreLaunchMeta;
            pub.graves.push({
              id: e.id,
              x: e.pos.x, z: e.pos.z,
              r: gMeta && Number.isFinite(gMeta.clumpRadius) ? gMeta.clumpRadius : entityRadius(e),
            });
          }
          if (e && e.alive !== false && e.data && e.data.gyreLaunched && e.data.despawnAt == null) {
            this._handBack(e);
          } else if (e && e.alive !== false && e.data && e.data.gyreLaunched) {
            // Live + marked + still-deadlined, spliced on a lane other than adoption
            // (e.g. missing pos): unwatched ⇒ disarmed, same as every exit path.
            this._disarmBall(e);
          } else if (e && e.data) {
            if (e.alive !== false) {
              // Live body whose mark vanished while its deadline survived (a foreign
              // adopter that kept despawnAt — documented ones strip it and get the
              // _handBack lane): same unwatched ⇒ disarmed contract — the weapon
              // scale and the lifetime stash shed with the marks, not just the keys.
              this._disarmBall(e);
              delete e.data.gyrePrevDespawnAt;
              delete e.data.gyrePrevTtl;
              // Credit rides only while our stamped deadline still owns the body —
              // an adopter that stripped despawnAt WITH the mark takes the kills.
              if (e.data.despawnAt == null) clearImpulseProvenance(e);
              // DELIBERATE asymmetry with the quiet-TTL grave lane: narration
              // follows the WATCH ledger (this splice ends it) while credit
              // follows the stamp. An unmarked body that later dies on our
              // deadline gets no shatter/grave ring — its remaining flight
              // belonged to whoever stripped the mark.
            }
            // Corpse or live, the shadow ledger is dead — shed BOTH marks so a dead
            // corpse can't re-stamp credit post-load or resurrect as a pull-immune ball.
            delete e.data.gyreLaunchMeta;
            delete e.data.gyreLaunched;
          }
          if (rt.launchedId === rt.ballIds[i]) rt.launchedId = null;
          rt.ballIds.splice(i, 1);
        }
      }
    }
    // Track a live bowling ball even in OFF: launchedId stays published until the entity is
    // gone (despawnAt/impact), so the glass-clump overlay retires with the ball, not the burst.
    if (rt.ballId != null && state && state.entities) {
      const ball = state.entities.get(rt.ballId);
      // A ball that lost its despawnAt was adopted by another system (encounterScripts,
      // egressExit, lootShards, terrainAnchors all strip it) — it is no longer the bowling
      // ball: retire it rather than pin ballId/HUD forever on a pull-immune asteroid.
      if (!ball || ball.alive === false || !ball.data || !ball.data.gyreLaunched || !ball.pos
        || ball.data.despawnAt == null) {
        // Grave vs adoption: a still-live body that lost only its deadline was handed
        // back to a foreign owner — retire the mirror with NO grave (the burst would
        // bloom under a live adopted body). Dead corpses in the map are real graves.
        // A MISSING body is a disappearance, not a watched death — a sector:exit
        // fires before the residency pass removes the outgoing sector's entities, so
        // the boundary sweep re-adopts a doomed ball for one tick; blooming the ring
        // at stale pre-swap coordinates would narrate a death that never happened.
        // Impact removals already sing through collision FX at the true spot, and a
        // quiet-TTL grave sang on its last live tick before compaction — only a
        // dead-in-map corpse needs the ring here.
        pub.ballGrave = !!(ball && ball.alive === false);
        // The ball met its grave. Only a quiet TTL expiry gets the shatter — an entity
        // left dead with its deadline passed — while impact deaths (removed, or dead with
        // no deadline pending) already sing through collision audio at the same spot.
        if (ball && ball.data && ball.data.despawnAt != null
          && Number.isFinite(state && state.simTime) && state.simTime >= ball.data.despawnAt
          && this.bus) {
          const bdf = Math.min(1, entityMass(ball) / D.maxClumpMass);
          this.bus.emit('audio:cue', {
            id: 'gyre_snare_ball_death',
            // Mass-graded like the launch voice — a pebble's shatter cracks
            // bright, a capped moon's bowls out low and heavy.
            gain: 0.45 + 0.3 * bdf, rate: 1.1 - 0.35 * bdf,
            // Sing at the live position — pub.ballPos is last tick's publish, up to
            // ~9 wu stale at launchSpeed 520.
            position: ball.pos ? { x: ball.pos.x, z: ball.pos.z } : { x: pub.ballPos.x, z: pub.ballPos.z },
          });
          this.bus.emit(GYRE_EVENTS.ballGrave, { id: ball.id, tick: state && state.tick });
        }
        // Hand-back: a live adopted body keeps nothing of ours — the shared helper
        // strips gyreLaunched and restores the stashed authored impactDamageScale.
        if (ball && ball.alive !== false && ball.data && ball.data.gyreLaunched) {
          this._handBack(ball);
        } else if (ball && ball.data) {
          // Every other retirement still sheds the shadow ledger — the primary
          // lane can't leak what the sibling splice lane strips above: a serialized
          // corpse would re-watch + re-stamp credit post-load, and a live unmarked
          // adoptee can't keep the armed scale, lifetime stash, meta or credit.
          // stillOurs: while the id sat in ballIds the splice lane ran this shed
          // FIRST — its work left nothing behind, and re-disarming would delete
          // (not restore) the just-restored authored scale. An UNWATCHED body
          // (evicted primary, boundary residue) still carries the keys.
          const stillOurs = 'gyrePrevImpactScale' in ball.data
            || 'gyreLaunchMeta' in ball.data
            || 'gyrePrevDespawnAt' in ball.data
            || 'gyrePrevTtl' in ball.data;
          if (ball.alive !== false && stillOurs) {
            this._disarmBall(ball);
            delete ball.data.gyrePrevDespawnAt;
            delete ball.data.gyrePrevTtl;
            // Credit rides only while our stamped deadline still owns the body —
            // an adopter that stripped despawnAt WITH the mark takes the kills.
            if (ball.data.despawnAt == null) clearImpulseProvenance(ball);
          }
          // Corpse or live, the shadow ledger is dead — shed BOTH marks so a dead
          // body can't re-stamp credit post-load or resurrect pull-immune.
          delete ball.data.gyreLaunchMeta;
          delete ball.data.gyreLaunched;
        }
        const retiredId = rt.ballId;
        this._unwatchBall(retiredId);
        rt.ballId = null;
        rt.launchedId = null; // don't leave a stale entity reference on the retired id
        rt.ballMass = 0;
        rt.ballMembers = null;
        rt.ballClumpRadius = 0;
        rt.ballAbsorbs = 0;
        // Promote the freshest surviving watch — with two katamari in flight the
        // younger one keeps the primary overlay/ribbon/×N ledger instead of the
        // read degrading to the lighter pub.balls[] lane.
        this._promoteNextBall(rt, state, pub);
        // Mirror hygiene parity: ballPos stays last-seen deliberately (the grave
        // ring blooms where it died) but velocity zeroes like ttl/radius — a dead
        // ball has no heading to keep. Only when nothing promoted: a survivor's
        // own vx/vz/ttl were just re-seated inside _promoteNextBall.
        if (rt.launchedId == null) { pub.ballVx = 0; pub.ballVz = 0; pub.ballAngVel = 0; }
      } else {
        pub.ballPos.x = ball.pos.x; pub.ballPos.z = ball.pos.z;
        // Live velocity too — the primary ribbon steers by it like the secondaries
        // do: after a ricochet the streak must point where the ball NOW flies, not
        // along the frozen launchDir it left on.
        pub.ballVx = finite(ball.vel && ball.vel.x); pub.ballVz = finite(ball.vel && ball.vel.z);
        // Signed spin — the primary rubble's tumble chirality, same contract the
        // balls[] lane carries (a ricochet-reversed ball can't counter-rotate).
        pub.ballAngVel = finite(ball.angVel);
        pub.ballClumpRadius = rt.ballClumpRadius;
        pub.ballTtl01 = ball.data.despawnAt != null && Number.isFinite(state.simTime)
          ? Math.max(0, Math.min(1, (ball.data.despawnAt - state.simTime) / D.ballTtlS)) : 1;
        // Seconds left in the flight — the HUD's ·Ns countdown rides this so the
        // quiet-TTL grave is telegraphed instead of the ribbon just dimming away.
        pub.ballTtlLeftS = ball.data.despawnAt != null && Number.isFinite(state.simTime)
          ? Math.max(0, ball.data.despawnAt - state.simTime) : 0;
        // TTL-imminent: the lifetime sweep marks the ball dead AND compacts it out of
        // the entity map later this same step — so next tick 'ball' is undefined and the
        // retire below goes silent. Sing the grave HERE, on the last tick the ball is
        // still live: otherwise the authored shatter is unreachable on normal expiry.
        if (ball.data.despawnAt != null && Number.isFinite(state.simTime)
          && state.simTime >= ball.data.despawnAt) {
          if (this.bus) {
            const bdf = Math.min(1, entityMass(ball) / D.maxClumpMass);
            this.bus.emit('audio:cue', {
              id: 'gyre_snare_ball_death',
              gain: 0.45 + 0.3 * bdf, rate: 1.1 - 0.35 * bdf,
              position: { x: ball.pos.x, z: ball.pos.z },
            });
            this.bus.emit(GYRE_EVENTS.ballGrave, { id: ball.id, tick: state && state.tick });
          }
          // The retire itself is a sim mutation — on a bus-less host it must still
          // disarm + shed + unwatch THIS tick instead of deferring to the !ball lane.
          pub.ballGrave = true; // its last live tick — the ring blooms as the body retires
          // unwatched ⇒ disarmed — the non-primary quiet-TTL path keeps this invariant;
          // the primary's gets it too even though the body dies moments later.
          this._disarmBall(ball);
          // The credit shadow sheds with the corpse: it rides the mark only while the
          // ball can still act — a deadline-passed body's kills are already settled.
          clearImpulseProvenance(ball);
          delete ball.data.gyreLaunchMeta;
          // The mark sheds too — the sweep should kill this body in-step, but a
          // survivor must not stay marked: pull/snag/suck-immune debris forever.
          delete ball.data.gyreLaunched;
          this._unwatchBall(rt.ballId);
          rt.ballId = null; rt.launchedId = null; rt.ballMass = 0; rt.ballMembers = null; rt.ballClumpRadius = 0; rt.ballAbsorbs = 0;
          this._promoteNextBall(rt, state, pub); // a younger flight inherits the primary lane
          // Same guard as the dead-ball lane above: zero only when nothing
          // promoted — the survivor's own heading was re-seated inside the call.
          if (rt.launchedId == null) { pub.ballVx = 0; pub.ballVz = 0; pub.ballAngVel = 0; }
        }
      }
    }
  },

  // ── presentation mirror (read-only on entity state for render/HUD; runtime-only,
  // never saved — edge-latched emits like audio:cue/gyre:strained/gyre:fuseLow ARE
  // allowed here: they ride published values and mutate nothing a reader can see) ──
  _ensurePub(state) {
    return state.gyreSnare || (state.gyreSnare = {
      phase: PHASE.OFF, nose: { x: 0, z: 0 }, maw: { x: 0, z: 0 },
      coneLen: 0, halfAngleRad: D.coneHalfAngleRad, endRadius: 0,
      coreId: null, coreMaterial: null, coreTypeId: null, clumpMass: 0, clumpRadius: 0, absorbs: 0, maxClumpMass: D.maxClumpMass,
      strain01: 0, corePos: { x: 0, z: 0 }, coreAngVel: 0, launchDir: { x: 1, z: 0 },
      members: null, launchedId: null, ballPos: { x: 0, z: 0 }, ballVx: 0, ballVz: 0, ballAngVel: 0, ballMass: 0, ballTtl01: 1,
      ballTtlLeftS: 0,
      basinCount: 0, ballClumpRadius: 0, launchWindup01: 0, launchBurst01: 0, ballGrave: false,
      graves: null, thrownBeat: false, thrownTick: 0, basinSpots: null, dropReason: null, fuseS: 0,
      liveBalls: 0, absorbDir: { x: 0, z: 0 }, absorbR: 0, balls: null,
      tornId: null, tornPos: { x: 0, z: 0 }, tornDir: { x: 0, z: 0 }, tornGentle: false,
      deflectCount: 0, deflectLane: null, ballOverflow: 0,
      // Published unconditionally at rt's rest values — a reader between
      // init and the first publish tick sees these too, not undefined.
      suckRadius: 0, swirlBlend: 1, orbitSeed: 0,
      ballTtlS: 0, full: false,
      // Hull Accretion read: stuck tonnes/bodies on the hull (carried + transferred),
      // the caps, and the stuck fraction the flight load grades by.
      hullStuckMass: 0, hullStuckBodies: 0, hullAccretionMaxMass: 0, hullAccretionMaxBodies: 0, hullFrac: 0,
      // Why the net is not taking something, by MATTER_REFUSAL code (counts this tick), and the one
      // the pilot should hear about first. The words live in explainRefusal(), not here.
      refusals: { protected: 0, 'too-heavy': 0, anchored: 0, collectible: 0, claimed: 0, saturated: 0 },
      refusal: null,
    });
  },

  /** The refusal edges: first time a class of body stands in the net and is not taken, say so once. */
  _refusalCues(state, rt) {
    if (!this.bus) return;
    const live = rt.phase === PHASE.BEAM || rt.phase === PHASE.HOLD;
    const latched = rt.refuseLatched;
    for (const code of Object.keys(latched)) {
      const count = live ? rt.refuse[code] : 0;
      if (count > 0 && !latched[code]) {
        latched[code] = true;
        const words = explainRefusal(code);
        this.bus.emit('matter:refused', {
          tool: 'gyre', code, count, short: words.short, text: words.text, tick: state.tick,
        });
      } else if (count === 0) latched[code] = false;
    }
  },

  _publish(state, player) {
    const rt = this._rt;
    const pub = this._ensurePub(state);
    if (pub.basinSpots === null) pub.basinSpots = [];
    pub.basinSpots.length = 0;
    for (let i = 0; i < rt.basinSpots.length; i++) pub.basinSpots.push(rt.basinSpots[i]);
    pub.phase = rt.phase;
    pub.dropReason = rt.dropReason;
    const materialCore = rt.coreId != null ? this._heldCore(state) : state.entities?.get(rt.ballId);
    pub.coreMaterial = materialCore?.alive !== false ? environmentMaterialOf(materialCore) : null;
    pub.coreTypeId = materialCore?.alive !== false ? materialCore?.data?.typeId || null : null;
    // Torn-core follow: ~0.5 s of the strain-freed body's live pos so the close
    // ramp can fly the rubble off WITH it. Dead entity / elapsed window -> null.
    if (rt.tornTrack) {
      const torn = state.entities ? state.entities.get(rt.tornTrack.id) : null;
      const tornOk = torn && torn.alive !== false && torn.pos
        && (rt.tornTrack.gen == null || occupantGenerationOf(torn) === rt.tornTrack.gen);
      if (tornOk && rt.tornTrack.ticks > 0) {
        pub.tornId = rt.tornTrack.id;
        pub.tornPos.x = torn.pos.x; pub.tornPos.z = torn.pos.z;
        if (rt.tornTrack.dir) { pub.tornDir.x = rt.tornTrack.dir.x; pub.tornDir.z = rt.tornTrack.dir.z; }
        else { pub.tornDir.x = 0; pub.tornDir.z = 0; } // a dir-less track (polite release) must not leak a stale whip
        pub.tornGentle = rt.tornTrack.gentle === true;
      } else { pub.tornId = null; pub.tornGentle = false; } // dead/expired read — _sweepBallWatch owns the rt clear
    } else { pub.tornId = null; pub.tornGentle = false; } // track-scoped channel — re-zero like tornDir, no stale latches
    // The funnel's drawn spiral + the clump's float phase ride the same eased stir /
    // orbit seed the sim uses — a -1 snag re-stirs the GLASS too, not just the pull.
    // Safe unconditionally: _drop/_finishLaunch already reset both to 1/0.
    pub.swirlBlend = rt.swirlBlend;
    pub.orbitSeed = rt.orbitSeed;
    // The member ledger is the cap — publish the same predicate every "full" site
    // reads so the HUD's FULL word and the physics gate can never disagree.
    pub.full = clumpFull(rt);
    // Burn-only fuse read: seconds of cap left at the CURRENT drain rate — hold drain
    // scales with clump mass, so the bigger the katamari the shorter the fuse. Regen
    // isn't counted, making it the honest worst case; the HUD draws it as a countdown.
    const drainMult = this._holdDrainMult(rt);
    pub.fuseS = (player && rt.phase !== PHASE.OFF)
      ? this._cap(player) / Math.max(0.001, D.capDrainPerS * drainMult) : 0;
    // No-live-ball hygiene: heading zeroes with the rest of the ball channels —
    // covers every exit path (boundary drops bypass the retire lanes above).
    if (rt.ballId == null) { pub.ballTtl01 = 1; pub.ballTtlLeftS = 0; pub.ballClumpRadius = 0; pub.ballVx = 0; pub.ballVz = 0; pub.ballAngVel = 0; }
    pub.launchedId = rt.ballId;
    pub.ballPos.occupantGeneration = rt.ballId == null ? null : occupantGenerationOf(state.entities.get(rt.ballId));
    pub.basinCount = (rt.basinCount || 0) + (rt.phase === PHASE.HOLD ? rt.suckCount : 0);
    pub.towCount = rt.towCount || 0;
    pub.deflectCount = rt.deflectCount || 0;
    pub.deflectLane = rt.deflectLane;
    pub.ballOverflow = rt.ballOverflow || 0;
    pub.tooHeavyCount = rt.tooHeavyCount || 0;
    // Hull Accretion totals publish every tick (OFF included — the stuck load is a
    // between-beams read, not a beam read).
    {
      const totals = this._accretionTotals();
      const caps = this._accretionCaps();
      pub.hullStuckMass = totals.mass;
      pub.hullStuckBodies = totals.bodies;
      pub.hullAccretionMaxMass = caps.maxMass;
      pub.hullAccretionMaxBodies = caps.maxBodies;
      pub.hullFrac = clamp(totals.mass / Math.max(1, caps.maxMass), 0, 1);
    }
    for (let i = 0; i < REFUSE_KEYS.length; i++) pub.refusals[REFUSE_KEYS[i]] = rt.refuse[REFUSE_KEYS[i]] | 0;
    pub.refusal = topRefusal(rt.refuse);
    this._refusalCues(state, rt);
    // Live-ball count publishes on EVERY phase incl. OFF — the HUD's '+N' counts balls
    // still flying while the lash is closed; freezing it here would pin a phantom
    // extra-ball pip until the next beam opened.
    pub.liveBalls = rt.ballIds.length;
    // Secondary live balls — a second bowl mid-flight would otherwise be silent and
    // streak-less: trail/audio/HUD mirror only the primary's pos+ttl. Bounded and
    // sorted by ttl so the soonest-dying ball owns the extra slots deterministically.
    if (pub.balls === null) pub.balls = [];
    pub.balls.length = 0;
    // Bound matches the ballIds watch list — every watched non-primary ball gets its
    // streak/rumble/countdown slot. Collect ALL live non-primaries first, then sort by
    // ttl: cap-before-sort would let a soonest-dying ball lose its slot to watch order.
    const bTmp = this._ballScratch || (this._ballScratch = []);
    bTmp.length = 0;
    for (let i = 0; i < rt.ballIds.length; i++) {
      const id = rt.ballIds[i];
      // The primary skips this lane only while it still owns the clump group —
      // either no live core at all, or the thrown ball itself riding its own mark
      // through the coil/burst (rt.coreId stays set until _finishLaunch): self-
      // publishing there double-dressed it in the primary group AND the
      // secondary overlay for ~11 ticks. A new snag mid-flight hands the overlay
      // to the fresh core — only THEN does the displaced ball join this lane.
      if (id === rt.ballId && (rt.coreId == null || rt.coreId === id)) continue;
      const e = state && state.entities ? state.entities.get(id) : null;
      if (!e || e.alive === false || !e.data || !e.data.gyreLaunched || !e.pos) continue;
      const ttlS = e.data.despawnAt != null && Number.isFinite(state && state.simTime)
        ? Math.max(0, e.data.despawnAt - state.simTime) : 0;
      const meta = e.data.gyreLaunchMeta;
      bTmp.push({
        id, occupantGeneration: occupantGenerationOf(e), x: e.pos.x, z: e.pos.z,
        vx: finite(e.vel && e.vel.x), vz: finite(e.vel && e.vel.z),
        ttlS,
        ttl01: D.ballTtlS > 0 ? Math.max(0, Math.min(1, ttlS / D.ballTtlS)) : 1,
        mass: entityMass(e),
        coreMaterial: environmentMaterialOf(e), coreTypeId: e.data?.typeId || null,
        r: meta && Number.isFinite(meta.clumpRadius) ? meta.clumpRadius : entityRadius(e),
        angVel: finite(e.angVel), // the overlay's tumble chirality — a ricochet that
                                  // reversed spin must not leave its rubble counter-rotating
        // Bounded member slice (≤12, the overlay's own lump ceiling) so a second
        // thrown katamari isn't a bare collider — and the radius-graded lump
        // count the presentation computes (4 + r/8) can actually reach ~11 on a
        // capped ball instead of clipping at the old 6-wide slice.
        members: meta && Array.isArray(meta.members) ? displayedMembers(meta.members, state, [], 12) : null,
      });
    }
    bTmp.sort((a, b) => a.ttlS - b.ttlS);
    for (let i = 0; i < bTmp.length && pub.balls.length < D.ballWatchMax; i++) pub.balls.push(bTmp[i]);
    pub.ballMass = rt.ballId != null ? rt.ballMass : 0;
    if (rt.phase === PHASE.OFF) {
      pub.coreId = null; pub.strain01 = 0;
      // OFF zeroes the other transient HOLD channels too — a lagged clump's last
      // drag or spin can't publish forever. corePos DELIBERATELY stays last-seen:
      // the strain-break ring blooms there when the close ramp starts.
      pub.coreAngVel = 0;
      // Same dead-state hygiene for the launch channels: a boundary/dock/death drop
      // landing on the single thrownBeat tick would otherwise latch it for the whole
      // OFF phase, and launchWindup01 pins at 1.0 after every launch.
      pub.thrownBeat = false; pub.launchWindup01 = 0; pub.launchBurst01 = 0;
      // The documented contract is "during HOLD (0 otherwise)" — without the
      // reset the mirror would keep the last annulus radius after a HOLD->OFF
      // close and lie to any reader that doesn't gate on phase itself.
      pub.suckRadius = 0;
      if (rt.ballId != null) {
        // Ball still flying: publish the frozen clump so the lumps/mass/count ride it out.
        pub.members = displayedMembers(rt.ballMembers, state, this._displayMembers ||= []);
        pub.clumpMass = rt.ballMass;
        pub.clumpRadius = rt.ballClumpRadius;
        pub.absorbs = rt.ballAbsorbs;
        const lm = rt.ballMembers && rt.ballMembers.length
          ? rt.ballMembers[rt.ballMembers.length - 1] : null;
        pub.absorbDir.x = lm ? finite(lm.nx) : 0;
        pub.absorbDir.z = lm ? finite(lm.nz) : 0;
        pub.absorbR = lm ? finite(lm.radius) : 0;
      } else if (rt.hullStuckMass > 0) {
        // Stuck load between beams: the member lumps ride the hull itself (corePos
        // = player pos — the same read the carried clump publishes while held).
        pub.members = rt.hullMembers.length ? rt.hullMembers : null;
        pub.clumpMass = rt.hullStuckMass;
        pub.clumpRadius = player ? entityRadius(player) : 0;
        pub.absorbs = rt.hullStuckBodies;
        if (player && player.pos) { pub.corePos.x = player.pos.x; pub.corePos.z = player.pos.z; }
        pub.absorbDir.x = 0; pub.absorbDir.z = 0; pub.absorbR = 0;
      } else {
        pub.members = null;
        pub.clumpMass = 0; pub.clumpRadius = 0; pub.absorbs = 0;
        pub.absorbDir.x = 0; pub.absorbDir.z = 0; pub.absorbR = 0;
      }
      return pub;
    }
    if (!player) return pub;
    const nose = this._noseDir(player, this._pubNose || (this._pubNose = { x: 1, z: 0 }));
    // Apex rides the hull skin, not the center — a 14 wu gap is invisible on a 14-radius
    // Hitch but sprouts the cone 30 wu inside a capital hull's mesh.
    const noseGap = D.noseGap + entityRadius(player);
    pub.nose.x = player.pos.x + nose.x * noseGap;
    pub.nose.z = player.pos.z + nose.z * noseGap;
    const maw = this._maw(player, this._pubMaw || (this._pubMaw = { x: 0, z: 0 }));
    pub.maw.x = maw.x; pub.maw.z = maw.z;
    // Fetched here (not just at the publish below) so the escalation tick can
    // position at the clump's LIVE seat — pub.corePos is one publish stale.
    const core = this._heldCore(state);
    // The +N lane deltas feed the escalation ratchet's seat pick inside the bus
    // block — but the prevN ledgers must re-seed EVERY publish tick, bus or not
    // (their field comments promise per-tick re-seed), so they live outside the
    // emit guard.
    const dBasin = rt.basinCount - rt.prevBasinN;
    const dSuck = (rt.phase === PHASE.HOLD ? rt.suckCount : 0) - rt.prevSuckN;
    rt.prevBasinN = rt.basinCount;
    rt.prevSuckN = rt.phase === PHASE.HOLD ? rt.suckCount : 0;
    // First-catch edge: the net going empty -> occupied gets a soft tick so the
    // "xN IN NET" read has ears too — positioned at the maw where the mass
    // actually entered the funnel. HOLD's absorbs have their own voice.
    if (this.bus) {
      const caught = rt.phase === PHASE.BEAM && rt.basinCount > 0;
      if (caught && !rt.basinCatchLatched) {
        rt.basinCatchLatched = true;
        rt.catchTickPeak = rt.basinCount;
        this.bus.emit('audio:cue', {
          id: 'gyre_snare_catch', gain: 0.3, rate: 1.35,
          position: { x: maw.x, z: maw.z },
        });
        // The net's first fill lands in the hands too — a whisper pulse only on
        // this edge; the +N ratchet stays audio-only or a dense belt feed would
        // buzz the pad on every arrival.
        this.bus.emit(GYRE_EVENTS.caught, { id: player.id, tick: state.tick, mass: rt.basinMass });
      } else if (!caught) rt.basinCatchLatched = false;
      // "It can't eat that": a too-heavy body crossing into the net was the one
      // arrival class with no voice — the catch tick, +N ratchet, absorb gulp,
      // snag bite and deny edges all narrate but an uneatable rock entering the
      // funnel was eyes-only (TOO HEAVY pill + warm class). A hushed descending
      // drop-tail variant on the 0->1 edge closes the why-won't-it-snag
      // channel — latch symmetry with the catch (re-arms when the net empties).
      const heavy = (rt.phase === PHASE.BEAM || rt.phase === PHASE.HOLD) && rt.tooHeavyCount > 0;
      if (heavy && !rt.tooHeavyLatched) {
        rt.tooHeavyLatched = true;
        // "It can't eat that" lands as a let-DOWN — the descending drop-tail
        // contour at whisper gain, not the rising catch tick at low pitch.
        // Position on the lane that counted it: a basin refusal speaks at the
        // maw, an annulus refusal at the clump's live seat (the +N ratchet's
        // own rule — up to ~90 wu apart).
        const heavyAt = rt.tooHeavyLane === 'suck'
          ? (core && core.pos ? core.pos : pub.corePos) : maw;
        this.bus.emit('audio:cue', {
          id: 'gyre_snare_drop', gain: 0.14, rate: 0.9,
          position: { x: heavyAt.x, z: heavyAt.z },
        });
      } else if (!heavy) rt.tooHeavyLatched = false;
      // "It's dragging but won't stick": a non-absorbable entering tow was the
      // last silent arrival class — absorbables tick, too-heavy drops, a towed
      // hulk riding the wedge was eyes-only (TOWING ×N). A hushed catch variant
      // on the 0->1 edge answers "is it doing anything?" — latch symmetry with
      // its siblings (re-arms when the tow empties), same position rule.
      const towing = (rt.phase === PHASE.BEAM || rt.phase === PHASE.HOLD) && rt.towCount > 0;
      if (towing && !rt.towLatched) {
        rt.towLatched = true;
        const towAt = rt.towLane === 'suck'
          ? (core && core.pos ? core.pos : pub.corePos) : maw;
        this.bus.emit('audio:cue', {
          id: 'gyre_snare_catch', gain: 0.2, rate: 0.8,
          position: { x: towAt.x, z: towAt.z },
        });
      } else if (!towing) rt.towLatched = false;
      // "It's bending their fire": a deflection was invisible except as tow —
      // the cone's only defensive payoff deserves its own 0->1 edge. Sharper
      // than the tow tick (hostile steel, not soft loot), quieter than a catch.
      const deflecting = (rt.phase === PHASE.BEAM || rt.phase === PHASE.HOLD) && rt.deflectCount > 0;
      if (deflecting && !rt.deflectLatched) {
        rt.deflectLatched = true;
        const defAt = rt.deflectLane === 'suck'
          ? (core && core.pos ? core.pos : pub.corePos) : maw;
        this.bus.emit('audio:cue', {
          id: 'gyre_snare_catch', gain: 0.15, rate: 1.6,
          position: { x: defAt.x, z: defAt.z },
        });
      } else if (!deflecting) rt.deflectLatched = false;
      // Pre-snag escalation gets an ear to match its eyes: while the hottest
      // ABSORBABLE closes the dead lip (~2.2x snagR -> snagR) a quiet beam-riser
      // ticks up in pitch. Only fires while it actually closes — an orbiter at
      // a fixed seat never chirps — ~5-tick gated so a circling prey shimmers
      // instead of chattering, and wake-saturated so it can't promise a grab
      // the funnel can't deliver. The lane twin of hotIdx warming + uAim lean.
      if (rt.snagRiserT > 0) rt.snagRiserT -= 1;
      if (rt.phase === PHASE.BEAM && rt.beamWake >= 0.105 && rt.basinSpots.length) {
        let dHot = Infinity, hx = 0, hz = 0;
        for (let i = 0; i < rt.basinSpots.length; i++) {
          const s = rt.basinSpots[i];
          if (!s || !s.abs) continue;
          const d = Math.hypot(s.x - maw.x, s.z - maw.z);
          if (d < dHot) { dHot = d; hx = s.x; hz = s.z; }
        }
        const band = D.snagRadius * 2.2;
        // 'closing' literally: the prev ledger must be a real prior sample —
        // Infinity (first observation, or just-left-the-band re-entry) is not
        // a measured approach, so a body statically parked in the band must
        // not chirp on its first sample.
        if (dHot < band && dHot > D.snagRadius * 0.4
          && Number.isFinite(rt.prevPreyD) && rt.prevPreyD - dHot > 0.5 && rt.snagRiserT <= 0) {
          rt.snagRiserT = 5;
          const k = 1 - clamp((dHot - D.snagRadius * 0.4) / (band - D.snagRadius * 0.4), 0, 1);
          this.bus.emit('audio:cue', {
            // 0.14 puts the whisper at the sibling floors (catch ratchet 0.16,
            // tow latch 0.2) — at 0.07 the escalation beat sits under the hum.
            id: 'gyre_snare_riser', gain: 0.14, rate: 0.9 + 0.3 * k,
            position: { x: hx, z: hz },
          });
        }
        rt.prevPreyD = dHot;
      } else rt.prevPreyD = Infinity;
      // The appetite has a voice while it builds: the shown +N (basin fold +
      // annulus arrivals during HOLD) used to climb eyes-only. A quieter
      // count-graded re-tick on each new peak lets the funnel stack be heard
      // stacking — the ratchet keys on the SHOWN count so merges (which pull
      // a body out of it) never double-narrate over the absorb's own voice.
      const shownN = (rt.basinCount || 0) + (rt.phase === PHASE.HOLD ? rt.suckCount : 0);
      // Which lane grew? The tick belongs where the arrival happened — a basin
      // arrival speaks at the maw, an annulus arrival at the clump (up to ~90 wu
      // apart — an always-maw tick points the ear at empty space during HOLD).
      // (dBasin/dSuck + the prevN re-seeds hoist above the bus guard so the
      // ledgers re-seed on bus-less hosts too — bookkeeping, not emit-gated.)
      if ((rt.phase === PHASE.BEAM || rt.phase === PHASE.HOLD) && shownN > rt.catchTickPeak) {
        rt.catchTickPeak = shownN;
        const n = Math.min(6, shownN);
        // A dense belt's later arrivals keep narrating — the grading saturates
        // at 6 but a small gain tail (~+4% per extra meal, capped) keeps each
        // new peak's voice honest instead of re-speaking the n=6 ceiling.
        const tail = Math.min(4, Math.max(0, shownN - 6));
        // The lane that grew picks the position — an annulus arrival speaks at
        // the clump's live seat (pub.corePos lags a publish; fall back to it
        // only if the entity lookup itself missed), a basin arrival at the maw.
        const at = dSuck > dBasin ? (core && core.pos ? core.pos : pub.corePos) : maw;
        this.bus.emit('audio:cue', {
          id: 'gyre_snare_catch',
          gain: 0.16 + 0.03 * n + 0.01 * tail,
          rate: 1.3 + 0.05 * n,
          position: { x: at.x, z: at.z },
        });
      }
    }
    pub.coneLen = Math.hypot(maw.x - pub.nose.x, maw.z - pub.nose.z);
    // The drawn rim may over-cover the basin (short apex on a capital hull widens the
    // mouth past the pull zone) but never under-cover it — the cone edge is the physics
    // edge, so the visual radius floors at basinRadius.
    pub.endRadius = Math.max(pub.coneLen * Math.tan(D.coneHalfAngleRad), D.basinRadius);
    pub.coreId = rt.coreId;
    pub.maxClumpMass = D.maxClumpMass;
    // The suck annulus publishes its own drawn radius — the halo reads the sim's
    // formula instead of re-computing it, so a tuning edit can't silently desync
    // the drawn ring from the real pull (same contract as endRadius above). The
    // publish rides through LAUNCH like ballMass/ballClumpRadius: rt.clumpRadius
    // is frozen for the coil+burst, so the annulus keeps its drawn reach and dies
    // on the close fade — zeroing here snapped a capped ball's ring ~129→~60 wu
    // in one frame exactly as the windup collapse began.
    pub.suckRadius = (rt.phase === PHASE.HOLD || rt.phase === PHASE.LAUNCH) && rt.coreId != null ? this._suckRadius(rt) : 0;
    // A re-beam while the thrown ball still flies keeps ITS frozen ledger — opening a fresh
    // search must not strip the old ball's lumps or collapse its eventual death-burst to
    // the 6 wu floor. The live ledger only wins while a new core is held.
    const ridingBall = rt.coreId == null && rt.ballId != null && rt.ballMembers != null;
    pub.clumpMass = ridingBall ? rt.ballMass : rt.clumpMass;
    pub.clumpRadius = ridingBall ? rt.ballClumpRadius : rt.clumpRadius;
    pub.absorbs = ridingBall ? rt.ballAbsorbs : rt.totalAbsorbed;
    // Like basinSpots this is a refilled, read-only presentation slice.
    pub.members = displayedMembers(ridingBall ? rt.ballMembers : rt.members, state, this._displayMembers ||= []);
    pub.launchDir.x = rt.launchDir.x; pub.launchDir.z = rt.launchDir.z;
    // Progress (not remaining): 0 at the release edge, rising to 1.0 on the throw
    // tick and holding through the burst — a "fully wound" cue keys on the ramp END,
    // which a remaining-fraction ramp could never publish.
    // The denominator is the graded total, not the flat field — a capped moon's
    // longer bow must still ramp 0→1 across its whole coil, not over-hold at 1.
    pub.launchWindup01 = rt.phase === PHASE.LAUNCH
      ? Math.max(0, Math.min(1, 1 - rt.launchWindup / Math.max(1, rt.launchWindupTotal || D.launchWindupTicks))) : 0;
    // Burst progress on its own channel — windup01 pins at 1.0 through the burst
    // (a "fully wound" cue needs the ramp END), so presentation lanes that want
    // to RE-GROW through the throw (the flight ribbon) need the burst clock.
    pub.launchBurst01 = rt.phase === PHASE.LAUNCH && rt.launchWindup <= 0
      ? 1 - rt.launchLeft / D.launchTicks : 0;
    // The exact throw tick — the first burst tick ONLY, the same condition the
    // gyre:thrown emit uses: launchLeft already consumed exactly once. gyre:thrown,
    // the pad thump, camera shake and the Newton kick all land here, so the grave
    // ring blooms on this same tick instead of a frame early off windup01.
    pub.thrownBeat = rt.phase === PHASE.LAUNCH
      && rt.launchLeft === D.launchTicks - 1;
    // The seq rides the same edge — publish-side edge bookkeeping, same class
    // as the cue latches: a skipped render frame cannot miss a value that only
    // ever grows (the one-tick thrownBeat flag can).
    if (pub.thrownBeat) rt.thrownSeq += 1;
    // Non-decreasing at the mirror itself — self-heals any future regression
    // path that resets rt without seeding from the surviving channel.
    pub.thrownTick = Math.max(pub.thrownTick || 0, rt.thrownSeq);
    if (core && core.pos) {
      pub.corePos.x = core.pos.x; pub.corePos.z = core.pos.z;
      pub.corePos.occupantGeneration = occupantGenerationOf(core);
      pub.corePos.vx = finite(core.vel?.x); pub.corePos.vz = finite(core.vel?.z);
      // The held body's real spin — the VFX lumps ride it instead of an authored rate.
      pub.coreAngVel = finite(core.angVel);
      // Strain is a HOLD-only read: rt.coreId stays set through the launch coil/burst
      // (cleared at _finishLaunch), so a clump released already-strained would publish a
      // phantom "beam tearing" beat on a deliberate bowl. LAUNCH reports zero like BEAM.
      pub.strain01 = rt.phase === PHASE.HOLD ? Math.max(
        // sqrt ease: the raw (dist-480)/160 ramp reads zero for 480 wu then
        // sprints a hard 160 wu to break — the warn appears only as it screams.
        // The eased curve breathes from the band's lip (≈0.3 at 20 wu in) and
        // still saturates at the tear edge, so the groan telegraphs earlier.
        Math.sqrt(clamp(
          (Math.hypot(core.pos.x - maw.x, core.pos.z - maw.z) - D.holdStrainDist)
            / Math.max(1, D.holdBreakDist - D.holdStrainDist),
          0, 1,
        )),
        // Mild second-order read: the orbit spring's residual lag shades the glass
        // while the ship drags the clump behind. The ceiling scales with payload —
        // a pebble's lag stays sub-warn, but hauling a capped katamari hard can
        // legitimately reach the 0.4 strain band: the lash IS near tearing there.
        clamp(rt.holdLag / D.holdLagRefWu, 0, 1)
          * (D.holdLagStrainMax
            + D.holdLagStrainMassGain * Math.min(1, rt.clumpMass / D.maxClumpMass)),
      ) : 0;
      // (The normalized smoothed-lag mirror channel was retired — the presentation
      // leans on corePos directly; strain01 above keeps the raw-residual read.)
    } else { pub.strain01 = 0; pub.coreAngVel = 0; }
    // The newest meal's approach direction — the gulp dips toward the side the mass
    // actually hit. Rides rt.absorbDir, not the bounded member ledger: once the
    // ledger caps out the dip must keep updating with every meal, not freeze.
    pub.absorbDir.x = finite(rt.absorbDir.x);
    pub.absorbDir.z = finite(rt.absorbDir.z);
    pub.absorbR = finite(rt.absorbRadius);
    // The capacitor's dying gasp warns the hands/ears ~3 s out — a pad-first player
    // gets no `·Ns` pill read, so the forced bowl must not arrive unattributed.
    // Latched per hold like strain; _drop/_finishLaunch re-arm it for the next lash.
    // BEAM warns too — a dying capacitor force-closes the lash there the same
    // way (cap_dry), and a pad-first player deserves the countdown in the hands
    // before the lash fires itself, not just a HUD ·Ns they never saw coming.
    if ((rt.phase === PHASE.HOLD || rt.phase === PHASE.BEAM)
      && !rt.fuseCueLatched && pub.fuseS > 0 && pub.fuseS < D.fuseLowWarnS) {
      rt.fuseCueLatched = true;
      if (this.bus) {
        this.bus.emit('audio:cue', { id: 'gyre_snare_fuse_low', gain: 0.45 });
        this.bus.emit(GYRE_EVENTS.fuseLow, {
          id: (this.state && this.state.playerId) || null,
          playerId: (this.state && this.state.playerId) || null,
          tick: state && state.tick,
        });
      }
    }
    // Strain gets its own voice on the same hysteresis the HUD uses: the glass tension
    // rises the tick the clump strains, then a softer shimmer sustains every ~0.5 s
    // while the excursion holds — a hard drag can sit in the warn band for seconds
    // and the one-shot rise can't be the whole voice. Latches quiet under 0.25.
    if (rt.phase === PHASE.HOLD && pub.strain01 > 0.4) {
      const tk = state && state.tick;
      if (!rt.strainCueLatched) {
        rt.strainCueLatched = true;
        rt.strainCueNextTick = (Number.isFinite(tk) ? tk : 0) + Math.ceil(0.5 * TICKS_PER_S);
        // The warn voice seats on the straining mass like the tear and the
        // too-heavy refusal — a hard drag can read ~480 wu off the nose.
        if (this.bus) this.bus.emit('audio:cue', {
          id: 'gyre_snare_strain', gain: 0.7,
          position: { x: pub.corePos.x, z: pub.corePos.z },
        });
        // Strain reaches the hands too — one warning pulse on the latch edge, not a rumble
        // the whole excursion (the sustained voice + HUD carry that).
        // The warn latch shares its name with the terminal drop reason 'strained'
        // (deliberate — one word for the tear at both scopes); gyre:dropped carries
        // it on payload.reason, not the event name, so the channels don't collide.
        if (this.bus) this.bus.emit(GYRE_EVENTS.strained, {
          id: (this.state && this.state.playerId) || null,
          playerId: (this.state && this.state.playerId) || null,
          tick: state && state.tick,
        });
      } else if (Number.isFinite(tk) && tk >= rt.strainCueNextTick) {
        rt.strainCueNextTick = tk + Math.ceil(0.5 * TICKS_PER_S);
        if (this.bus) this.bus.emit('audio:cue', {
          id: 'gyre_snare_strain', gain: 0.3 + 0.3 * pub.strain01, rate: 0.85 + 0.35 * pub.strain01,
          position: { x: pub.corePos.x, z: pub.corePos.z },
        });
      }
    } else if (pub.strain01 < 0.25) {
      rt.strainCueLatched = false;
    }
    return pub;
  },

  update(dt, state) {
    this.state = state;
    const rt = this._rt;
    if (!state || state.mode !== 'flight') { if (rt.phase !== PHASE.OFF) this._drop('not_flight'); this._detachAccretion(); rt.wasHeld = false; if (state) { this._sweepBallWatch(state); this._publish(state, null); } return; }
    const player = this._playerCapable(state);
    const held = this._held(state) && !!player;
    const accretionNow = this._accretionActive(state);
    // Stuck mass lives only while its run and pilot do: player loss (death) or a
    // run that no longer carries the mutator detaches everything this tick — the
    // carried core is freed alive by the drop, transferred tonnes restore.
    if ((rt.hullStuckMass > 0 || rt.hullStuckBodies > 0 || rt.hullMembers.length > 0 || rt.hullBase != null)
      && (!player || !accretionNow)) {
      if (rt.phase !== PHASE.OFF) this._drop(player ? 'released' : 'player_lost');
      this._detachAccretion();
    }
    // One state read for the whole tick — the fuse freeze, the dry edge, and the
    // release-edge deferral all read the same modal contract. (screenStack itself
    // suspends every non-keepalive system's update, so its release edge arrives
    // deferred on the first tick the sim runs again — the gate below keeps it armed.)
    const modalHeld = this._modalHeld(state);

    // Verb edges — rising opens the beam; falling bowls the clump (or just closes an empty beam).
    // The wake edge is modal-gated like the release edge: a verb press that can't be
    // seen must not commit cap or open the funnel blind (pad level-reads CAN produce
    // held under input.blocked — keyboard can't). A chord held through the lift still
    // fires on the first visible tick — the same deferred-commit contract as release.
    if (held && !rt.wasHeld && !modalHeld && rt.phase === PHASE.OFF) {
      const cap = this._cap(player);
      if (cap >= D.capActivateMin) {
        rt.phase = PHASE.BEAM;
        rt.beamWake = 0;
        rt.dropReason = null; // a fresh wake forgets why the last lash died
        if (this.bus) {
          this.bus.emit(GYRE_EVENTS.beamOn, { id: player.id, playerId: player.id, tick: state.tick });
          // The lash has its own wake voice now — a soft rising shimmer, distinct from the
          // snag bite that fires when mass actually grips.
          this.bus.emit('audio:cue', { id: 'gyre_snare_beam', gain: 0.55 });
        }
      } else if (!rt.dryDenyDone) {
        // A denied wake is still a wake attempt — the refusal needs the same voice
        // every other tool's no-cap edge gets, or the held key reads dead.
        rt.dryDenyDone = true; // the flag's contract is 'denied while held' — every
                             // deny lane sets it, not just the cap_dry close sites
        if (this.bus) {
          this.bus.emit('toast', { kind: 'warn', text: 'Gather needs charge to start', ttl: 1.6 });
          this.bus.emit('audio:cue', { id: 'ui_deny', gain: 0.7 });
          this.bus.emit('matter:refused', {
            tool: 'gyre', code: MATTER_REFUSAL.DRY, count: 1, need: D.capActivateMin, have: cap,
            short: explainRefusal(MATTER_REFUSAL.DRY).short, text: explainRefusal(MATTER_REFUSAL.DRY).text,
            tick: state.tick,
          });
        }
      }
    }
    // A denied press is not a dead key: while the verb stays held the cap climbing
    // back over the arm floor grants the wake the refusal deferred — 'needs charge'
    // already narrated; holding reads as 'wake when there's charge'. The wake still
    // fires exactly once per hold (wasHeld stays latched; dryDenyDone is spent on
    // the grant), and a released key resets both latches back to the edge contract.
    if (held && rt.wasHeld && rt.dryDenyDone && !modalHeld && rt.phase === PHASE.OFF
      && this._cap(player) >= D.capActivateMin) {
      rt.phase = PHASE.BEAM;
      rt.beamWake = 0;
      rt.dropReason = null;
      rt.dryDenyDone = false;
      if (this.bus) {
        this.bus.emit(GYRE_EVENTS.beamOn, { id: player.id, playerId: player.id, tick: state.tick });
        this.bus.emit('audio:cue', { id: 'gyre_snare_beam', gain: 0.55 });
      }
    }
    if (!held) rt.dryDenyDone = false; // a released key re-arms the deny voice
    if (!held && rt.wasHeld && !modalHeld) {
      // Deliberate release bowls a held clump; every other close (beam with no core, mid-launch,
      // or the player gone/docked) is a drop — never a launch from a dock seat or a corpse.
      if (rt.phase === PHASE.HOLD && player) this._launch(state, player);
      else if (rt.phase === PHASE.BEAM && player) this._drop('released');
      // BEAM with no player isn't a release — it falls through to the !player drop
      // below, so the reason reads 'player_lost' instead of a lie.
      // LAUNCH is exempt: the release edge that starts the bowl must not truncate its burst.
      // (Any other close — player gone, docked, dead — lands via the !player drop below.)
    }
    // Under a live modal (blocked/blackout — screenStack suspends the whole tick
    // instead) the edge and its latch both freeze: the throw is the one close the
    // player must see, so a release they can't watch stays armed and lands the
    // first tick the screen lifts — never committed blind.
    if (!modalHeld) rt.wasHeld = held;

    if (rt.phase === PHASE.OFF) {
      // Stuck mass persists between beams (the wrecking-ball phase): reassert the
      // grown hull body and keep the flight load on while the run carries it.
      if (player && accretionNow && this._accretionTotals().mass > 0) {
        this._applyHullMass(player);
        this._accretionFlightLoad(dt, state, player);
      }
      this._sweepBallWatch(state); this._publish(state, player); return;
    }
    if (!player) {
      // Docked and gone are different stories — the beamOff reason is the only record
      // of why the lash died, so keep it honest.
      const raw = this.helpers.player ? this.helpers.player() : state.entities.get(state.playerId);
      const docked = !!(raw && ((raw.flags && raw.flags.docked) || (state.ui && state.ui.docked === true)));
      this._drop(docked ? 'player_docked' : 'player_lost');
      this._sweepBallWatch(state);
      this._publish(state, null);
      return;
    }

    // Cap drain — an empty tank bowls whatever the beam is holding right now. Hold drain
    // scales with clump mass: a huge ball can out-pull the hull's regen — the bigger the
    // katamari, the shorter the fuse on your hold. LAUNCH keeps draining at 1× —
    // deliberate (pinned by test): the slingshot's energy is the capacitor's own act,
    // so the ~0.18 s coil+burst burns ~1.2 cap as the cost of the throw itself.
    const drainMult = this._holdDrainMult(rt);
    // The fuse freezes while flight input is neutralized (a screen open): the verb
    // stays held through the overlay (massline parity) but the countdown is behind
    // it — draining blind could force a _launch the player literally cannot see.
    const drain = modalHeld ? 0 : D.capDrainPerS * drainMult * dt;
    this._spendCap(player, drain);
    // Same blind-commit rule on the OTHER side of the drain: a foreign system that
    // emptied the tank while the screen was up still can't bowl behind the modal —
    // the dry edge fires on the first tick the player can see.
    const dry = !modalHeld && this._cap(player) <= 0;

    const maw = this._maw(player, this._mawObj || (this._mawObj = { x: 0, z: 0 }));
    const nose = this._noseDir(player, this._noseObj || (this._noseObj = { x: 1, z: 0 }));

    if (rt.phase === PHASE.LAUNCH) {
      // The launch's target is launch-OWNED (rt.coreId), not promote-managed
      // (rt.launchedId): if the throwing ball exits the watch ledger mid-coil
      // via an ALIVE retire — a foreign adopter strips the mark/deadline →
      // _promoteNextBall re-seats launchedId to a survivor — the survivor must
      // NOT inherit the remaining coil spring / burst impulses / carry read /
      // thrown beat / recoil along the dead ball's frozen axis. On divergence
      // (promote or null) core is null → the else truncates → _finishLaunch
      // ends the phase cleanly; the retire lane already shed what adoption took.
      const core = rt.launchedId === rt.coreId ? this._heldCore(state) : null;
      // The coil+burst takes ~11 ticks — the same protected-content contract HOLD
      // and the launch edge enforce must hold HERE too: a pin landing mid-throw
      // means the ball is a mission owner's body now, not our projectile. Hand it
      // back (mark + weapon payload + credit shadow shed, adopter's deadlines kept)
      // and drop — bowling protected cargo can never complete.
      if (core && core.alive !== false && hasProtectedContent(core)) {
        this._handBack(core);
        this._unwatchBall(core.id);
        // Involuntary losses narrate themselves — a pin landing inside the
        // ~11-tick coil/burst is the ONE adoption the player least expects;
        // it shouldn't also be the one that silently eats their throw.
        if (this.bus) this.bus.emit('toast', { kind: 'warn', text: 'Gather — clump reclaimed', ttl: 1.6 });
        this._drop('core_adopted');
      } else if (core && core.alive !== false && rt.launchWindup > 0) {
        // Wind-up beat: a ~100 ms coil that drags the clump slightly aft of the maw
        // before the burst — the release reads as a slingshot, not an instant shove.
        rt.launchWindup -= 1;
        // The graded total, not the flat field — the crescendo + tick-1 latch
        // must fire on the FIRST coil tick whatever the payload's bow length.
        const windW01 = Math.max(0, 1 - rt.launchWindup / Math.max(1, rt.launchWindupTotal || D.launchWindupTicks));
        if (this.bus) {
          // The draw CRESCENDOS in the hands too: the pad rides a low rumble
          // every coil tick, windW01-graded like the audio twin beside it — a
          // single flat-strength pulse left the arc ear-only.
          this.bus.emit(GYRE_EVENTS.windup, { id: core.id, mass: rt.ballMass, tick: state.tick, windW01 });
        }
        if (this.bus) {
          // The draw CRESCENDOS: a shimmer per coil tick, gain + rate ramping
          // 0→1 into the thrownBeat — the ~100 ms pull-back builds instead of
          // front-loading one shimmer on tick 1. Payload still grades the voice —
          // a capped moon's coil reads heavier in the ear, not just the pull-back.
          const windupFrac = Math.min(1, rt.ballMass / D.maxClumpMass);
          this.bus.emit('audio:cue', {
            id: 'gyre_snare_windup',
            position: { x: core.pos.x, z: core.pos.z },
            gain: (0.4 + 0.3 * windupFrac) * (0.35 + 0.65 * windW01),
            rate: (1.05 - 0.3 * windupFrac) - 0.25 * (1 - windW01),
          });
        }
        // The coil draw-back is absolute 13 wu — ~20% of a capped 60 wu katamari's
        // silhouette, where the bow nearly vanishes. Scale with the payload so a big
        // moon still visibly rocks back before the burst.
        const pullWu = Math.max(D.launchWindupPullWu, rt.clumpRadius * 0.4);
        // Anchor on the FROZEN launch frame the renderer draws (player.pos +
        // launchDir·mawDist), not the live maw — a hard yaw during the ~100 ms
        // coil would drag the clump laterally off the drawn glass axis right
        // before the throw, and the burst fires along launchDir regardless.
        const wx = player.pos.x + rt.launchDir.x * (D.mawDist - pullWu);
        const wz = player.pos.z + rt.launchDir.z * (D.mawDist - pullWu);
        const shipVx = finite(player.vel && player.vel.x);
        const shipVz = finite(player.vel && player.vel.z);
        const coil = springAccel(core.pos.x, core.pos.z, finite(core.vel && core.vel.x), finite(core.vel && core.vel.z),
          wx, wz, shipVx, shipVz, D.launchWindupSpringK, D.launchWindupDamping,
          D.launchWindupMaxAccel || D.holdMaxAccel, this._springScratch || (this._springScratch = { ax: 0, az: 0 }));
        const ax = coil.ax, az = coil.az;
        const mass = entityMass(core);
        queuePhysicsImpulse(core, { x: ax * mass * dt, y: 0, z: az * mass * dt }, this._evidence(state.tick));
      } else if (core && core.alive !== false && rt.launchLeft > 0) {
        const mass = entityMass(core);
        let lateralX = 0, lateralZ = 0;
        if (rt.launchLeft === D.launchTicks) {
          // The burst's impulse plan (src/matter/aggregateMass.js burstPlan — the SAME function the
          // preview integrates from). The coil's residual AFT-velocity is repaid by the burst: the
          // effective launch speed is a FLOOR on launch-direction flight speed, so an aft-moving ball
          // still lands at pace while forward residual — the ship translating into the throw — keeps
          // riding (Δv floor semantics, not a hard cap: a moving ship bowls hotter). The hold orbit's
          // sideways motion is stripped once, in the carrier's frame, so later collisions still
          // deflect the ball and deliberate strafing carries into the throw.
          const burst = burstPlan({
            mass, dir: rt.launchDir, coreVel: core.vel, refVel: player.vel,
            speed: rt.launchSpeedEff, ticks: D.launchTicks,
          });
          rt.launchCarry = burst.carry;
          rt.launchFwd = burst.fwd;
          lateralX = burst.lateral.x; lateralZ = burst.lateral.z;
        }
        // Per-tick impulse = m·(v/launchTicks): launchTicks of these sum to Δv = vEff + carry.
        const j = ((rt.launchSpeedEff + rt.launchCarry) * mass) / D.launchTicks;
        queuePhysicsImpulse(core, {
          x: rt.launchDir.x * j + lateralX,
          y: 0,
          z: rt.launchDir.z * j + lateralZ,
        }, this._evidence(state.tick));
        rt.launchLeft -= 1;
        if (rt.launchLeft === D.launchTicks - 1) {
          // The ball has FLOWN — stamp it on the serializable meta so a save
          // captured inside the coil can tell a real thrown ball from an
          // armed-but-never-flown one on reload (the sweep hands the latter back).
          if (core.data && core.data.gyreLaunchMeta) core.data.gyreLaunchMeta.burst = true;
          // First burst tick = the coil release: the weapon's biggest kinetic beat lands
          // HERE — the throw is over, not while the ball was still winding back. Pad
          // players ride gyre:thrown; gyre:launched stays the release-edge record.
          if (this.bus) {
            // Post-carry effective speed — fwd was measured THIS tick, so the thrown
            // speed is honest: launchSpeedEff + positive residual (ship translating
            // into the throw bowls hotter; an aft draw still lands the floor).
            this.bus.emit(GYRE_EVENTS.thrown, {
              id: core.id,
              tick: state && state.tick,
              speed: rt.launchSpeedEff + Math.max(0, rt.launchFwd),
              // Mass too — the pad grades its crack off this, not speed (a capped
              // moon throws SLOWER; speed-lerping would invert the intent).
              mass: rt.ballMass,
            });
            // Mass-graded launch voice lands ON the release tick with the rest of the
            // throw language — a pebble cracks bright, a capped moon bowls low and
            // heavy (emitted at the release edge before, ~100 ms ahead of the sling).
            const launchFrac = Math.min(1, rt.ballMass / D.maxClumpMass);
            this.bus.emit('audio:cue', {
              id: 'gyre_snare_launch',
              position: { x: core.pos.x, z: core.pos.z },
              rate: 1.05 - 0.45 * launchFrac,
              gain: 0.7 + 0.5 * launchFrac,
            });
            // The flight whoosh grades its own shape by payload: emitted beside the
            // launch layer (not inside it) so its playback rate can sink deeper — a
            // capped moon's tail stretches ~1.9x and darkens, a pebble keeps a short
            // bright whoosh. Inside the layer the whole stack shared one rate.
            this.bus.emit('audio:cue', {
              id: 'gyre_snare_whoosh',
              position: { x: core.pos.x, z: core.pos.z },
              rate: 1.1 - 0.55 * launchFrac,
              gain: 0.5 + 0.4 * launchFrac,
            });
          }
          // Newton: throwing a small moon pushes back. A mass-scaled counter-Δv
          // (capped 18 wu/s — a capital throw lands ~7% of cruise, a pebble ~2 —
          // a nudge, not a knockback) physically sells the heave.
          const recoilDv = launchPlan(rt.ballMass, D).recoilDv;
          const shipMass = entityMass(player);
          queuePhysicsImpulse(player, {
            x: -rt.launchDir.x * recoilDv * shipMass, y: 0, z: -rt.launchDir.z * recoilDv * shipMass,
          }, this._evidence(state.tick));
        }
      } else {
        rt.launchLeft = 0;
        rt.launchWindup = 0;
      }
      // Phase re-checked: the adoption branch above already dropped and reported —
      // _finishLaunch must not crown a thrown-out hand-back with a 'launched' close.
      if (rt.phase === PHASE.LAUNCH && rt.launchWindup <= 0 && rt.launchLeft <= 0) this._finishLaunch(state);
    } else if (rt.phase === PHASE.BEAM) {
      rt.towCount = 0;
      resetRefuse(rt);
      rt.deflectCount = 0;
      rt.tooHeavyCount = 0;
      this._pullPass(dt, state, player, maw, nose);
      // The coring edge is a visible commit — gyreCore mark + lifetime stash +
      // snag cue + shake — so it defers under a live modal like the absorb
      // merge does: a body parked on snagRadius keeps being dragged and cores
      // on the first visible tick instead of half-committing behind the screen.
      if (!this._modalHeld(state)) this._trySnag(state, maw);
    } else if (rt.phase === PHASE.HOLD) {
      this._holdPass(dt, state, player, maw, nose);
    }

    // The capacitor running dry mid-hold auto-bowls (dramatic and honest) — but say
    // why: an unattributed launch reads as "the lash fired itself". The toast lands
    // before the normal launch beat so the cause is legible at the moment of surprise.
    if (dry && rt.phase === PHASE.HOLD) {
      if (accretionNow) {
        // Drained under accretion: the load sticks instead of bowling away.
        if (this.bus) {
          this.bus.emit('toast', { kind: 'warn', text: 'Gather drained — hull took the load', ttl: 1.6 });
          this.bus.emit('audio:cue', { id: 'ui_deny', gain: 0.5 });
        }
        rt.dryDenyDone = true;
        this._stickTransfer(state, player);
      } else {
        if (this.bus) {
          this.bus.emit('toast', { kind: 'warn', text: 'Gather drained — clump away', ttl: 1.6 });
          this.bus.emit('audio:cue', { id: 'ui_deny', gain: 0.5 });
        }
        rt.dryDenyDone = true; // the drain toast IS the wake attempt's narration
        this._launch(state, player);
      }
    }
    // An empty beam dying of thirst gets the same attribution: the cone vanishes and
    // the pill goes dark — say why, or the lash reads as self-closing.
    else if (dry && rt.phase === PHASE.BEAM) {
      if (this.bus) this.bus.emit('toast', { kind: 'warn', text: 'Gather drained — off', ttl: 1.6 });
      rt.dryDenyDone = true;
      this._drop('cap_dry');
    }

    // Carried + transferred tonnes ride the hull body this tick (and the flight
    // load damps the helm by the stuck fraction) before physics reads the body.
    if (player && accretionNow && this._accretionTotals().mass > 0) {
      this._applyHullMass(player);
      this._accretionFlightLoad(dt, state, player);
    }

    this._sweepBallWatch(state);
    this._publish(state, player);
  },
};
