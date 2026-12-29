// Massline whip-impact events — read-only observer (massline rung 13).
// Runs immediately AFTER masslineThreats in UPDATE_ORDER: it reads the already-settled
// state.player.tether mirror (tetherGameplay) plus entities, and detects the payoff moment of the
// swing — the tethered (or just-released) MASS whacking into a solid body. It writes ONLY its own
// runtime subtree at state.player.masslineImpacts and emits two documented events:
// `tether:whipImpact` ({ targetId, victimId, relSpeed, massSpeed, mass, momentum, slung, severity,
// rating, pos, normal, axisSigned, vel, approach, tick, time }) and the fitted-head-only `massline:sweepImpact` ({ headId, targetId,
// victimId, transverseSpeed, reducedMass, momentum, pos, severity, rating, tick, time }). It never
// mutates entities, attachments, the tether, or sibling subtrees.
//
// What counts as a whip-impact (thresholds mirror the massline feel bars in masslineTelemetry.js):
//   • the whipped mass is the tether TARGET — either still on the line (latched) or coasting
//     ballistic inside a short post-release window (slung). The player smacking into things is
//     masslineThreats' 'collision-course' domain, not ours.
//   • the mass is doing the hitting: its WORLD speed >= 25 wu/s (the SNAP_CATCH_MIN_SPEED
//     "genuinely moving" bar). A parked tow rammed by a passing ship is not a whip.
//   • Only speed into the face crushes. The motion along the rail is still in the approach
//     vector and in the live solver, ready to carry this mass into its next contact.
//   • SG-02 already merges the manifold and admits fresh impacts. The swept disc fallback
//     is for worlds without a native solver.
// Impact records PERSIST after the run ends (impacts log + latest) — like telemetry.snapCatch,
// they are completed-trick facts that scenario predicates (rung 20 debris-sling proof) and the
// whip feedback/damage consumer (rung 14) read after the fact; each record carries tick/time so
// consumers can window them. Only the log cap trims them.

import { clamp01, finiteOr } from '../core/math.js';
import { isIntactMawWorksiteBody } from '../missions/mawWorksite.js';
import { bodyMassT } from '../data/lineProgression.js';
import { pilotHas } from '../data/pilotTree.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { publishHitstunImpulse, signedHitSide, stampAssistChain } from '../combat/impulseKernel.js';
import { liveSwarmIronMaw } from '../combat/capitalBossGeometry.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { hasRelic } from '../data/relics.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';

const WHIP_IMPACT_MIN_SPEED = 25;   // wu/s — mirrors SNAP_CATCH_MIN_SPEED ("genuinely moving")
export const WHIP_IMPACT_SOLID = 55; // wu/s relSpeed — rating floor for a 'solid' hit
const WHIP_IMPACT_CRUSHING = 95;    // wu/s relSpeed — 'crushing' floor; also the severity ceiling
const WHIP_SLING_WINDOW_S = 6;      // s — a released mass stays "the player's whip" this long
const WHIP_CONTACT_PAD = 0.5;       // wu — overlap tolerance (physics rests solids at ~touching)
const WHIP_VICTIM_TRAVEL_PAD = 32;  // wu — ordinary one-step victim motion covered by the query
const WHIP_LOG_CAP = 12;            // per-session record cap (oldest dropped)
const SWEEP_CONTACT_PAD = 0.75;      // wu — filament width/readability tolerance around hull radius
const SWEEP_ENDPOINT_MARGIN = 0.08;  // line fraction — keep endpoint body hits in whip-impact domain
// The spatial query covers the whole line plus one fixed-step of ordinary ship motion. Bodies that
// cross more than this in one step are supplemented from the already-bounded shipLike index below,
// preserving the swept-contact contract without returning to an all-entity scan.
const SWEEP_VICTIM_TRAVEL_PAD = 32;  // wu — 1,920 wu/s at the production 60 Hz fixed step
const SWEEP_LOG_CAP = 12;
const FILAMENT_STUN_S = 0.8;         // s — helm lost to any hostile crossing the live wire

// Solid bodies a whipped mass can meaningfully hit — same set as masslineThreats' collidables.
const COLLIDABLE_TYPES = new Set(['asteroid', 'ship', 'station', 'drone', 'wreck']);
const COLLIDABLE_TYPE_LIST = Object.freeze([...COLLIDABLE_TYPES]);
const _sweepShipScratch = [];
const _impactTypeScratch = [];
const _sameOccupant = (state, e) => { const cur = state?.entities?.get?.(e?.id); return !cur || cur === e; };
const SWEEP_DAMAGEABLE_TYPES = new Set(['ship', 'drone']);

const FALLBACK = Object.freeze({
  tracking: false,
  slung: false,
  massId: null,
  impacts: Object.freeze([]),
  latest: null,
});

export const masslineImpacts = {
  id: 'masslineImpacts',
  name: 'masslineImpacts',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.registry = ctx.registry;
    // Per-run trackers. System-private, like masslineThreats' throttle state.
    // _latch tracks the mass while it is on the line; _sling tracks the last released mass for a
    // bounded ballistic window. Both carry per-victim throttles; the sling inherits them so a
    // same-mass relatch remains one run rather than re-arming damage during a cut/regrab exploit.
    this._latch = null;
    this._sling = null;
    this._impactScratch = [];
    this._sweepScratch = [];
    this._sweepQueryCenter = { x: 0, z: 0 };
    this._solved = [];
    this._unsubs = [];
    if (!this.bus?.on) return;
    this._unsubs.push(this.bus.on('physics:impact', hit => this._captureWhip(hit)));
    const retire = () => {
      this._latch = this._sling = null;
      this._solved.length = 0;
      const runtime = this.state.player?.masslineImpacts;
      if (this.state?.restoreInProgress === true) {
        // The envelope carries the pre-save mirror; re-derive the latch from the
        // restored tether so the next update mirrors the same tracking state.
        const tether = this.state.player?.tether;
        if (runtime && tether?.active && tether.targetId != null) {
          this._latch = { massId: tether.targetId, warned: new WeakMap(), sweepWarned: new Set() };
        }
        return;
      }
      if (runtime) mirrorTrackers(runtime, null, null);
    };
    for (const event of ['save:loaded', 'game:new', 'game:started', 'player:death', 'player:respawn',
      'ship:controlChanging', 'sector:exit']) this._unsubs.push(this.bus.on(event, retire));
  },

  destroy() {
    for (const off of this._unsubs.splice(0)) off?.();
    this._solved.length = 0;
  },

  // Physics emits a pooled payload before the tether mirror settles. Keep just
  // this player's solved hits until update, including pre-solve approach. The
  // mass may have stopped or reversed by the time we publish the trick.
  _captureWhip(hit) {
    if (!hit?.contactAdmitted || !(hit.preSolveClosingSpeed >= WHIP_IMPACT_MIN_SPEED)) return;
    const tether = this.state.player?.tether;
    // Capture custody at contact. A cut or another latch can land before
    // update, and neither changes the solve that already happened.
    const held = tether?.active && (hit.aId === tether.targetId || hit.bId === tether.targetId);
    const massId = held ? tether.targetId : this._sling?.massId;
    if (massId == null || (hit.aId !== massId && hit.bId !== massId)) return;
    const first = hit.aId === massId;
    const generation = first ? hit.aGeneration : hit.bGeneration;
    if (held) {
      const joint = this.state.combat?.attachments?.byId?.[tether.attachmentId];
      if (joint && (joint.state !== 'active' || joint.targetId !== massId
          || (joint.targetGeneration != null && joint.targetGeneration !== generation))) return;
    } else if (this._sling.massGeneration !== generation || this.state.simTime > this._sling.until) return;
    const victimId = first ? hit.bId : hit.aId;
    if (victimId === this.state.playerId || hit.causalActorId === victimId) return;
    const bodies = this.registry?.get?.('physics')?._sg02?.records;
    const m = bodies?.get(massId), v = bodies?.get(victimId);
    if (!m || m.entity.type === 'mine' || !v || !COLLIDABLE_TYPES.has(v.entity.type)) return;
    const mx = finiteOr(m.expected?.vx, 0), mz = finiteOr(m.expected?.vz, 0);
    const speed = Math.hypot(mx, mz);
    if (speed < WHIP_IMPACT_MIN_SPEED) return;
    const vx = mx - finiteOr(v.expected?.vx, 0), vz = mz - finiteOr(v.expected?.vz, 0);
    const len = Math.hypot(vx, vz);
    const sign = first ? -1 : 1;
    this._solved.push({
      tick: hit.tick, mass: m.entity, victim: v.entity, speed, closing: hit.preSolveClosingSpeed,
      massGeneration: generation, slung: !held,
      victimGeneration: first ? hit.bGeneration : hit.aGeneration,
      geometry: {
        pos: { ...hit.pos }, axisSigned: true,
        normal: { x: sign * hit.normal.x, z: sign * hit.normal.z },
        vel: { x: vx, z: vz }, approach: len > 1e-6 ? { x: vx / len, z: vz / len } : null,
      },
    });
  },

  update(dt, state) {
    const playerState = state.player || (state.player = {});
    const runtime = ensureImpactsSubtree(playerState);

    if (state.mode !== 'flight') {
      this._solved.length = 0;
      // Out of flight (menu/docked): drop live trackers. Completed records persist (see header).
      this._latch = null;
      this._sling = null;
      mirrorTrackers(runtime, this._latch, this._sling);
      return;
    }

    const now = Number.isFinite(state.simTime) ? state.simTime
      : (Number.isFinite(state.tick) ? state.tick / 60 : null);
    const tether = playerState.tether;
    const latchedId = tether && tether.active && tether.targetId != null ? tether.targetId : null;
    const latchedMass = latchedId == null ? null : getEntity(state, latchedId);
    const massGeneration = latchedMass?.occupantGeneration;
    if (latchedMass?.type === 'mine' && latchedMass.data?.armed && !Number.isFinite(latchedMass.data.fuseAt)) {
      this.registry?.get?.('mines')?.handleMine(latchedMass);
    }

    // Latch transitions. tetherGameplay mirrored BEFORE us this tick, so on the release tick the
    // mirror already reads inactive while the freed mass still carries its post-cut velocity —
    // exactly the moment to decide whether it left the line as a genuine sling.
    if (this._latch && (this._latch.massId !== latchedId || this._latch.massGeneration !== massGeneration)) {
      // Authority retirement, transfer and delivery also clear the mirror.
      // Only a cut releases a live joint into the player's ballistic window.
      if (!this._latch.joint || this._latch.joint.breakReason === 'tether_cut') {
        this._armSling(state, now, this._latch);
      }
      this._latch = null;
    }
    if (latchedMass && !this._latch) {
      // A relatch onto the mass we are still sling-tracking resumes the same run: the line is back
      // on the same body, so its warned set carries over and the sling slot frees up.
      if (this._sling && this._sling.massId === latchedId && this._sling.massGeneration === massGeneration) {
        this._latch = {
          massId: latchedId,
          massGeneration,
          warned: this._sling.warned,
          sweepWarned: this._sling.sweepWarned,
        };
        this._sling = null;
      } else {
        this._latch = { massId: latchedId, massGeneration, warned: new WeakMap(), sweepWarned: new Set() };
      }
    }

    // Sling expiry: window over, or the mass died/vanished.
    if (this._latch) this._latch.joint = state.combat?.attachments?.byId?.[tether.attachmentId];

    if (this._sling) {
      const mass = getEntity(state, this._sling.massId);
      if ((now != null && now > this._sling.until) || !mass?.alive
          || mass.occupantGeneration !== this._sling.massGeneration) this._sling = null;
    }

    // The jaw takes any moving body. Check this tick's solved sweep before Line recoil.
    if (liveSwarmIronMaw(state)) {
      const sling = this._sling && getEntity(state, this._sling.massId);
      const swallowed = this.registry?.get?.('capitalBossEncounters')?.scanSwarmMawIntake?.(dt, sling);
      if (swallowed && swallowed === sling) this._sling = null;
    }

    // Native contacts replace the neighbour query. A relatch can coexist with an earlier sling.
    const native = (this._latch || this._sling) && this.registry?.get?.('physics')?._sg02;
    if (this._latch) {
      const mass = latchedMass;
      if (mass && mass.type !== 'mine' && mass.alive && mass.pos && mass.vel) {
        this._scanForSweep(runtime, state, dt, now, tether, mass, this._latch.sweepWarned);
        if (!native) this._scanForImpacts(runtime, state, dt, now, mass, this._latch.warned, false);
      }
    }
    if (!native && this._sling) {
      const mass = getEntity(state, this._sling.massId);
      if (mass && mass.type !== 'mine' && mass.pos && mass.vel) {
        this._scanForImpacts(runtime, state, dt, now, mass, this._sling.warned, true);
      }
    }

    for (const hit of this._solved) {
      const { mass, victim } = hit;
      if (hit.tick !== state.tick || !mass.alive || !victim.alive
        || mass.occupantGeneration !== hit.massGeneration || victim.occupantGeneration !== hit.victimGeneration
        || getEntity(state, mass.id) !== mass || getEntity(state, victim.id) !== victim) continue;
      this._emitImpact(runtime, state, now, mass, victim, hit.closing, hit.speed, hit.slung, hit.geometry);
    }
    this._solved.length = 0;
    mirrorTrackers(runtime, this._latch, this._sling);
  },

  // A released mass becomes a tracked sling only if it left the line genuinely moving in the
  // world frame — a static drop is not a throw. Window is fixed from the release moment.
  _armSling(state, now, endedLatch) {
    if (now == null) return;
    const mass = getEntity(state, endedLatch.massId);
    if (!mass || !mass.alive || !mass.pos || !mass.vel || mass.occupantGeneration !== endedLatch.massGeneration) return;
    const speed = Math.hypot(finiteOr(mass.vel.x, 0), finiteOr(mass.vel.z, 0));
    if (speed < WHIP_IMPACT_MIN_SPEED && !this._solved.some(h => h.mass === mass && h.tick === state.tick)) return;
    if (mass.type === 'mine') {
      // The mine owns its contact, blast and kill. Do not also arm a whip
      // tracker that would produce a second damage packet for the same hit.
      this.registry?.get?.('mines')?.handleMine(mass, true);
      return;
    }
    // The throw is the player's verb: stamp the released mass hop 0 on the one assist chain, so
    // what it hits keeps paying and staying caused (Swarm's causality gate reads this) even when a
    // second throw takes the single sling slot below while this one is still flying.
    if (state.playerId != null) {
      stampAssistChain(mass, {
        rootActorId: state.playerId,
        rootVerb: 'tether_throw',
        startedAt: now,
        startedTick: Number.isFinite(state.tick) ? state.tick | 0 : null,
        hops: 0,
      });
    }
    // Single sling slot: a newer release supersedes an older one still in flight (two live slings
    // inside one 6 s window is a corner we trade away for one tracker's worth of state).
    this._sling = {
      massId: endedLatch.massId,
      massGeneration: endedLatch.massGeneration,
      until: now + WHIP_SLING_WINDOW_S,
      warned: endedLatch.warned,
      sweepWarned: endedLatch.sweepWarned,
    };
  },

  // PQ-030 Monofilament Sweep. A fitted head does not change the rope force at all; while that
  // ordinary rope is already loaded, its physical segment can cut one hostile ship/drone per latch.
  // The observer reads endpoint/victim motion and emits a receipt. Damage remains a combat-kernel
  // concern in masslineImpactDamage, and no player control or entity state is written here.
  _scanForSweep(runtime, state, dt, now, tether, mass, warned) {
    if (!tether || (tether.phase !== 'loaded' && tether.phase !== 'overload')) return;
    const attachment = activeAttachment(state, tether.attachmentId);
    if (!attachment || attachment.targetId !== mass.id) return;
    const cutter = attachment.tetherPolicy?.headId === 'monofilament_sweep';
    const filament = hasRelic(state, 'mod_resonant_massline_m');
    if (!cutter && !filament) return;

    const player = getEntity(state, state.playerId);
    if (!player || !player.alive || !player.pos || !player.vel) return;
    const playerTeam = player.team;
    const source = sweepCandidateSource(state);
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const dx = finiteOr(mass.pos.x, 0) - finiteOr(player.pos.x, 0);
    const dz = finiteOr(mass.pos.z, 0) - finiteOr(player.pos.z, 0);
    const center = this._sweepQueryCenter || (this._sweepQueryCenter = { x: 0, z: 0 });
    center.x = finiteOr(player.pos.x, 0) + dx * 0.5;
    center.z = finiteOr(player.pos.z, 0) + dz * 0.5;
    const endpointTravel = Math.max(bodySpeed(player), bodySpeed(mass)) * step;
    const queryRadius = Math.hypot(dx, dz) * 0.5
      + SWEEP_CONTACT_PAD + endpointTravel + SWEEP_VICTIM_TRAVEL_PAD;
    const candidates = queryNearbyEntities(
      state,
      center,
      queryRadius,
      this._sweepScratch || (this._sweepScratch = []),
      source,
    );

    // SpatialHash contains colliders at their current cells. Preserve the prior swept-line behavior
    // for non-colliding ship-like records and exceptional bodies that can traverse the whole query
    // padding in one fixed step, while scanning only the bounded shipLike index rather than every
    // asteroid, station, projectile, pickup, effect, and world prop.
    if (candidates !== source) {
      for (const e of source) {
        if (!e || (e.collides !== false && bodySpeed(e) * step <= SWEEP_VICTIM_TRAVEL_PAD)) continue;
        appendUniqueCandidate(candidates, e);
      }
    }

    for (const e of candidates) {
      if (!e || !e.alive || !e.pos || !e.vel || !Number.isFinite(e.radius) || !_sameOccupant(state, e)) continue;
      if (e.id === player.id || e.id === mass.id || (!filament && warned.has(e.id))) continue;
      if (!SWEEP_DAMAGEABLE_TYPES.has(e.type)) continue;
      if (!isHostileToPlayer(e, playerTeam, state)) continue;

      const contact = lineSweepContact(player, mass, e, dt, filament);
      if (!contact) continue;
      // Separation can move the victim back into the blade before this pass.
      // Leave this strike to the actual solved pair, including its kill credit.
      if (this._solved.some(hit => hit.tick === state.tick && hit.mass === mass && hit.victim === e
        && hit.massGeneration === mass.occupantGeneration && hit.victimGeneration === e.occupantGeneration)) continue;
      if (filament && contact.crossed) {
        // The Filament owns no stun clock: publish the crossing with its stated length and let
        // tumbleStates apply the limits every other stun obeys (a hull heavier than yours shakes
        // it off sooner, repeats chain and decay, continuous helm loss is capped).
        publishHitstunImpulse(this.bus, {
          source: 'filament',
          victimId: e.id,
          attackerId: player.id,
          attackerMass: bodyMassT(player),
          victimMass: bodyMassT(e),
          stunS: FILAMENT_STUN_S,
          deltaV: contact.transverseSpeed,
          dirX: contact.dirX,
          dirZ: contact.dirZ,
          hitSide: signedHitSide(e, { dirX: contact.dirX, dirZ: contact.dirZ }, { pos: contact.pos }, e.id),
          provenance: Object.freeze({
            schemaVersion: 1,
            kind: 'massline',
            source: 'filament',
            tag: 'filament_stun',
            victimId: e.id,
          }),
          tick: state.tick,
        });
      }
      if (!cutter || warned.has(e.id) || contact.transverseSpeed < WHIP_IMPACT_MIN_SPEED) continue;
      const reducedMass = twoBodyReducedMass(player, mass);
      if (!(reducedMass > 0)) continue;

      warned.add(e.id);
      this._emitSweep(runtime, state, now, mass, e, contact, reducedMass);
    }
  },

  // One entity pass for one whipped mass. The world-speed gate is per-mass (outside the loop);
  // the relative-speed gate and contact test are per-victim.
  _scanForImpacts(runtime, state, dt, now, mass, warned, slung) {
    const massSpeed = Math.hypot(finiteOr(mass.vel.x, 0), finiteOr(mass.vel.z, 0));
    if (massSpeed < WHIP_IMPACT_MIN_SPEED) return;
    const source = impactCandidateSource(state);
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const queryRadius = Math.max(0, finiteOr(mass.radius, 0)) + WHIP_CONTACT_PAD
      + massSpeed * step + WHIP_VICTIM_TRAVEL_PAD;
    const candidates = queryNearbyEntities(
      state,
      mass.pos,
      queryRadius,
      this._impactScratch || (this._impactScratch = []),
      source,
    );

    // A body moving more than the conservative query pad can begin outside the current local
    // footprint and still cross the whipped mass within this step. Preserve that edge case from
    // the previous full scan by supplementing only the existing dynamic-body index.
    if (candidates !== source) {
      for (const e of impactExceptionalSource(state, source)) {
        if (!e || bodySpeed(e) * step <= WHIP_VICTIM_TRAVEL_PAD) continue;
        appendUniqueCandidate(candidates, e);
      }
    }

    for (const e of candidates) {
      if (!e || !e.alive || !e.pos || !_sameOccupant(state, e)) continue;
      if (e.id === mass.id) continue;
      // Reeling the mass home always ends in player contact — that is the reel, not a whip; and
      // whipping yourself is threats' collision-course read. The player is never a victim here.
      if (e.id === state.playerId) continue;
      if (!COLLIDABLE_TYPES.has(e.type) || !Number.isFinite(e.radius)) continue;

      const rvx = finiteOr(mass.vel.x, 0) - finiteOr(e.vel && e.vel.x, 0);
      const rvz = finiteOr(mass.vel.z, 0) - finiteOr(e.vel && e.vel.z, 0);
      const closing = contactClosing(mass, e, rvx, rvz, dt);
      if (closing < 0) continue;
      const previous = warned.get(e);
      if (previous != null && previous >= state.tick - 1) {
        warned.set(e, state.tick);
        continue;
      }
      if (closing < WHIP_IMPACT_MIN_SPEED) continue;
      warned.set(e, state.tick);
      this._emitImpact(runtime, state, now, mass, e, closing, massSpeed, slung);
    }
  },

  // The single documented emit. The record is mirrored at runtime.latest + runtime.impacts (this
  // system's own subtree) and the emitted payload IS the mirrored record (single source of truth,
  // same discipline as telemetry.snapCatch / masslineThreats.latest).
  _emitImpact(runtime, state, now, mass, victim, relSpeed, massSpeed, slung, geometry = null) {
    const tick = Number.isFinite(state.tick) ? state.tick : null;
    const tonnage = bodyMassT(mass);
    // OVH-01c2 rigger_crane — a body still ON your line hits as if it were twice as heavy. This
    // record's momentum is the damage-relevant read every consumer routes (combat.js's whip
    // damage on the struck body, masslineImpactDamage's recoil on the club), so the towed mass
    // reads double there and nowhere else: `mass` above stays the honest tonnage, a released
    // sling (slung) is the plain throw it always was, and the tracker only ever follows the
    // player's own line.
    const towedMassMult = !slung && pilotHas(state, 'rigger_crane') ? 2 : 1;
    const rating = relSpeed >= WHIP_IMPACT_CRUSHING ? 'crushing'
      : relSpeed >= WHIP_IMPACT_SOLID ? 'solid'
      : 'glance';
    const record = {
      sourceId: state.playerId,
      targetId: mass.id,               // the whipped mass — same field name as snapCatch/reelPump
      victimId: victim.id,
      // Neither end of this event is the player: the cue targets the struck body and sources the
      // whipped mass, so cueSchema.inferRelevance has nothing to key on and falls through to its
      // distance table (0.72/0.52/0.28) — below presentationAdapters' PLAYER_LANE_RELEVANCE_FLOOR
      // of 0.8. The result was that the payoff moment of the whole swing produced sparks and a
      // crack but never a HUD readout, a caption, or a camera kick, and got quieter the further
      // out the player worked. Every record here describes the player's OWN whip (the observer
      // tracks only their tether target and its sling), so state it: 0.88 is inferRelevance's own
      // value for "the player is the source", the same value rateRelease uses for the same reason.
      // Deliberately not 1.0 — that is the "addressed TO the player" tier and it would also cross
      // the 0.9 assertive-caption bar in _applyAccessibility, turning an info-tier reward into a
      // screen-reader interrupt that pre-empts real warnings.
      playerRelevance: 0.88,
      relSpeed,
      massSpeed,
      mass: tonnage,
      momentum: tonnage * relSpeed * towedMassMult, // the damage-relevant read for the rung-14 consumer
      towedMassMult,
      slung,
      severity: clamp01(relSpeed / WHIP_IMPACT_CRUSHING),
      rating,
      tick,
      time: now,
      // INF-044 — the contact side, so every consumer reads the receipt instead of a center:
      // contact point on the victim hull facing the mass, the outward normal toward the side
      // the energy came from (signed — the mass is genuinely there), and the incoming relative
      // velocity with its unit approach. Port, starboard, head-on, and glancing contacts all
      // differ here; consumers must not re-derive them.
      ...(geometry || whipContactGeometry(mass, victim)),
      targetGeneration: mass.occupantGeneration,
      victimGeneration: victim.occupantGeneration,
    };
    runtime.impacts.push(record);
    if (runtime.impacts.length > WHIP_LOG_CAP) runtime.impacts.shift();
    runtime.latest = record;
    if (this.bus && typeof this.bus.emit === 'function') {
      // The emitted payload IS the mirrored record. A spread copy made the announcer's
      // `latest === payload` identity check fail, so the court-rock bark never spoke and a
      // restored receipt could replay after a fresh announcer start.
      this.bus.emit('tether:whipImpact', record);
      // The tether's drumbeat (F5 — creatures that react to Massline vibration): a solid-or-worse
      // whip impact is physical vibration, the same stimulus class the ecology's mining noise
      // answers. The resonant module's dead-matter signature stays the player's quiet-work
      // contract — the ecology handler keeps its own fitted-flag gate.
      if (rating !== 'glance') {
        this.bus.emit('sectorsim:impulse', {
          kind: 'massline_slam',
          sectorId: (state.world && state.world.currentSectorId) || null,
          x: Number.isFinite(record.pos && record.pos.x) ? record.pos.x
            : (victim && victim.pos ? victim.pos.x : null),
          z: Number.isFinite(record.pos && record.pos.z) ? record.pos.z
            : (victim && victim.pos ? victim.pos.z : null),
          severity: record.severity,
        });
      }
    }
  },

  _emitSweep(runtime, state, now, mass, victim, contact, reducedMass) {
    const transverseSpeed = contact.transverseSpeed;
    const rating = transverseSpeed >= WHIP_IMPACT_CRUSHING ? 'crushing'
      : transverseSpeed >= WHIP_IMPACT_SOLID ? 'solid'
      : 'glance';
    const record = {
      headId: 'monofilament_sweep',
      targetId: mass.id,
      victimId: victim.id,
      transverseSpeed,
      reducedMass,
      momentum: reducedMass * transverseSpeed,
      pos: contact.pos,
      severity: clamp01(transverseSpeed / WHIP_IMPACT_CRUSHING),
      rating,
      playerRelevance: 0.88,
      tick: Number.isFinite(state.tick) ? state.tick : null,
      time: now,
    };
    if (!Array.isArray(runtime.sweeps)) runtime.sweeps = [];
    runtime.sweeps.push(record);
    if (runtime.sweeps.length > SWEEP_LOG_CAP) runtime.sweeps.shift();
    runtime.latestSweep = record;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('massline:sweepImpact', record);
    }
  },
};

// Contact this tick: already inside the padded combined radius, OR the relative ballistic path
// crosses the (unpadded) combined radius within dt (swept test — same closest-approach math as
// masslineThreats' timeToImpact, horizon = one tick, so a fast crossing can't tunnel).
export function whipContactRadius(e) {
  // The authored Maw and the opening's throw rock have wider physical shells.
  // Their contacts must be readable at those shells after collision separation.
  const raidRock = e.type === 'asteroid' && e.data?.onboarding === true
    && e.data.raidRole === 'throwRock' && e.data.typeId === 'ast_raid_throw_rock';
  return Math.max(0, (raidRock || isIntactMawWorksiteBody(e)) && Number.isFinite(e.physicsBody?.radius)
    ? e.physicsBody.radius : finiteOr(e.radius, 0));
}
function contactClosing(mass, e, rvx, rvz, dt) {
  const rx = finiteOr(e.pos.x, 0) - finiteOr(mass.pos.x, 0);
  const rz = finiteOr(e.pos.z, 0) - finiteOr(mass.pos.z, 0);
  const R = whipContactRadius(e) + whipContactRadius(mass);
  const ry = finiteOr(e.pos.y, 0) - finiteOr(mass.pos.y, 0);
  const rvy = finiteOr(mass.vel.y, 0) - finiteOr(e.vel?.y, 0);
  const rr = rx * rx + rz * rz + ry * ry;
  const Rpad = R + WHIP_CONTACT_PAD;
  const rw = rx * rvx + rz * rvz + ry * rvy;
  if (rr <= Rpad * Rpad) return rr > 1e-9 ? Math.max(0, rw / Math.sqrt(rr)) : Math.hypot(rvx, rvz, rvy);
  const ww = rvx * rvx + rvz * rvz + rvy * rvy;
  if (ww < 1e-9 || rw <= 0 || !(R > 0)) return -1;
  const disc = rw * rw - ww * (rr - R * R);
  if (disc <= 0) return -1;
  const inward = Math.sqrt(disc);
  const t = (rw - inward) / ww;
  return t >= 0 && t <= (Number.isFinite(dt) ? dt : 0) ? inward / R : -1;
}

function getEntity(state, id) {
  return state.entities && state.entities.get ? state.entities.get(id) : null;
}

function activeAttachment(state, attachmentId) {
  const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
  const attachment = attachmentId != null && byId ? byId[attachmentId] : null;
  return attachment && attachment.state === 'active' ? attachment : null;
}

// Test a victim point/body against the moving line during this fixed step. The current segment
// supplies the nearest interior point. Signed perpendicular motion is rewound one dt so a fast
// crossing cannot tunnel from one side of a narrow filament to the other between samples.
function lineSweepContact(owner, target, victim, dt, filament = false) {
  const ax = finiteOr(owner.pos.x, 0);
  const az = finiteOr(owner.pos.z, 0);
  const dx = finiteOr(target.pos.x, 0) - ax;
  const dz = finiteOr(target.pos.z, 0) - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq < 1e-9) return null;
  const length = Math.sqrt(lengthSq);
  const rx = finiteOr(victim.pos.x, 0) - ax;
  const rz = finiteOr(victim.pos.z, 0) - az;
  const ay = finiteOr(owner.pos.y, 0), dy = finiteOr(target.pos.y, 0) - ay;
  const ry = finiteOr(victim.pos.y, 0) - ay;
  const t = (rx * dx + rz * dz + ry * dy) / (lengthSq + dy * dy);
  if (t <= SWEEP_ENDPOINT_MARGIN || t >= 1 - SWEEP_ENDPOINT_MARGIN) return null;
  // A short line's fractional margin can end inside either physical hull.
  // Use actual 3D separation so the exposed flank can still cut.
  const r = Math.max(0, finiteOr(victim.radius, 0));
  const near = r + Math.max(0, finiteOr(owner.radius, 0));
  const far = r + Math.max(0, finiteOr(target.radius, 0));
  if (rx * rx + ry * ry + rz * rz <= near * near
    || (rx - dx) ** 2 + (ry - dy) ** 2 + (rz - dz) ** 2 <= far * far) return null;

  const nx = -dz / length;
  const nz = dx / length;
  const signedDistance = rx * nx + rz * nz;
  const lineVx = finiteOr(owner.vel.x, 0)
    + (finiteOr(target.vel.x, 0) - finiteOr(owner.vel.x, 0)) * t;
  const lineVz = finiteOr(owner.vel.z, 0)
    + (finiteOr(target.vel.z, 0) - finiteOr(owner.vel.z, 0)) * t;
  const signedTransverseSpeed = (finiteOr(victim.vel.x, 0) - lineVx) * nx
    + (finiteOr(victim.vel.z, 0) - lineVz) * nz;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const previousSignedDistance = signedDistance - signedTransverseSpeed * step;
  const radius = Math.max(0, finiteOr(victim.radius, 0)) + SWEEP_CONTACT_PAD;
  if (Math.min(signedDistance, previousSignedDistance) > radius
    || Math.max(signedDistance, previousSignedDistance) < -radius) return null;

  let transverseSpeed = Math.abs(signedTransverseSpeed);
  let crossed = previousSignedDistance !== 0 && previousSignedDistance * signedDistance <= 0;
  const relativeY = finiteOr(victim.vel.y, 0) - finiteOr(owner.vel.y, 0) * (1 - t) - finiteOr(target.vel.y, 0) * t;
  // The second normal is perpendicular to the rope and the horizontal
  // normal. Measure both distances at the SAME instant. A craft that has
  // already flown past the rope when it descends cannot take a cut.
  if (dy || ry || relativeY) {
    const length3 = Math.sqrt(lengthSq + dy * dy);
    const height = (ry - dy * t) * length3 / length;
    const along = (finiteOr(victim.vel.x, 0) - lineVx) * dx + (finiteOr(victim.vel.z, 0) - lineVz) * dz;
    const climb = (relativeY * length - along * dy / length) / length3;
    const speedSq = signedTransverseSpeed ** 2 + climb ** 2;
    const rewind = speedSq ? (signedDistance * signedTransverseSpeed + height * climb) / speedSq : 0;
    const when = Math.max(0, Math.min(step, rewind));
    const side = signedDistance - when * signedTransverseSpeed;
    const up = height - when * climb;
    if (side * side + up * up > radius * radius) return null;
    transverseSpeed = Math.sqrt(speedSq);
    crossed = speedSq > 0 && rewind >= 0 && rewind < step;
  }
  if (!filament && transverseSpeed < WHIP_IMPACT_MIN_SPEED) return null;
  const sign = signedTransverseSpeed < 0 ? -1 : 1;
  const pos = { x: ax + dx * t, z: az + dz * t };
  if (ay || dy) pos.y = ay + dy * t;
  return { transverseSpeed, crossed, pos, dirX: nx * sign, dirZ: nz * sign };
}

function twoBodyReducedMass(a, b) {
  const am = bodyMassT(a);
  const bm = bodyMassT(b);
  return am > 0 && bm > 0 ? (am * bm) / (am + bm) : 0;
}

function bodySpeed(entity) {
  return Math.hypot(finiteOr(entity && entity.vel && entity.vel.x, 0), finiteOr(entity && entity.vel && entity.vel.z, 0));
}

function sweepCandidateSource(state) {
  const lane = entityIndexLane(state, 'shipLike');
  if (lane) return lane;
  return queryLane(state, 'shipLike', _sweepShipScratch,
    state && Array.isArray(state.entityList) ? 'list' : 'map');
}

function impactCandidateSource(state) {
  const lane = entityIndexLane(state, 'collidables');
  if (lane) return lane;
  return queryTypes(state, COLLIDABLE_TYPE_LIST, _impactTypeScratch,
    state && Array.isArray(state.entityList) && state.entityList.length > 0 ? 'list' : 'map');
}

function impactExceptionalSource(state, fallback) {
  return entityIndexLane(state, 'spatialDynamics') || fallback;
}

function appendUniqueCandidate(candidates, entity) {
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] === entity || candidates[i] && candidates[i].id === entity.id) return;
  }
  candidates.push(entity);
}

function mirrorTrackers(runtime, latch, sling) {
  runtime.tracking = !!(latch || sling);
  // Collision consequences already read the held mass from player.tether.
  // Keep the moving release visible there even while towing the next body.
  runtime.slung = !!sling;
  runtime.massId = sling?.massId ?? latch?.massId ?? null;
}

function ensureImpactsSubtree(playerState) {
  if (!playerState.masslineImpacts) playerState.masslineImpacts = freshRuntime();
  return playerState.masslineImpacts;
}

function freshRuntime() {
  return {
    tracking: false,
    slung: false,
    massId: null,
    impacts: [],
    latest: null,
  };
}

// INF-044 — contact geometry for a whip impact, read once at the emit site from the two
// bodies the observer already holds. No collision math is invented here: the mass and the
// victim overlap (or the swept path crossed) by the time _emitImpact runs, so the side the
// mass is on IS the contact side. Pure, allocation-light (one small object per emit, not per
// tick), deterministic.
function whipContactGeometry(mass, victim) {
  const mvx = finiteOr(mass && mass.pos && mass.pos.x, 0);
  const mvz = finiteOr(mass && mass.pos && mass.pos.z, 0);
  const vvx = finiteOr(victim && victim.pos && victim.pos.x, 0);
  const vvz = finiteOr(victim && victim.pos && victim.pos.z, 0);
  const rvx = finiteOr(mass && mass.vel && mass.vel.x, 0) - finiteOr(victim && victim.vel && victim.vel.x, 0);
  const rvz = finiteOr(mass && mass.vel && mass.vel.z, 0) - finiteOr(victim && victim.vel && victim.vel.z, 0);
  // Outward normal: victim center -> mass. Degenerate (coincident centers) falls back to the
  // side the energy came from, i.e. against the relative motion; a true zero stays +X.
  let nx = mvx - vvx;
  let nz = mvz - vvz;
  if (!(Math.hypot(nx, nz) > 1e-6)) {
    nx = -rvx;
    nz = -rvz;
  }
  let nlen = Math.hypot(nx, nz);
  if (!(nlen > 1e-6)) {
    nx = 1;
    nz = 0;
    nlen = 1;
  }
  nx /= nlen;
  nz /= nlen;
  const victimRadius = whipContactRadius(victim);
  const speed = Math.hypot(rvx, rvz);
  const approach = speed > 1e-6 ? { x: rvx / speed, z: rvz / speed } : null;
  const pos = { x: vvx + nx * victimRadius, z: vvz + nz * victimRadius };
  const vy = finiteOr(victim.pos?.y, 0), my = finiteOr(mass.pos?.y, 0);
  if (vy || my) {
    const distance = Math.hypot(mvx - vvx, mvz - vvz, my - vy);
    const ratio = distance > 1e-6 ? victimRadius / distance : 0;
    pos.x = vvx + (mvx - vvx) * ratio;
    pos.y = vy + (my - vy) * ratio;
    pos.z = vvz + (mvz - vvz) * ratio;
  }
  return {
    pos,
    normal: { x: nx, z: nz },
    axisSigned: true,
    vel: { x: rvx, z: rvz },
    approach,
  };
}

export { FALLBACK, lineSweepContact };
