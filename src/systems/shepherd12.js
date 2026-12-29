// W-SHIFT (row 506, 03 §4.3): SHEPHERD-12 — the broken shepherd herding debris
// flocks. Orcus Shadow's Tide pins debris in a slow ring around the shadow, and a
// burned-out Verge Shepherd Engine walks its edge. It cannot pull the flock, so it
// does the one thing a shepherd with no coil can still do — it counts. Push the
// strays back inside the ring and the census reports them home; when every living
// member stands inside, it says the truth it was built to say: FLOCK: PRESENT. The
// first whole flock pays one weighed Measure Engine fragment — the same
// verge_measure_fragment + weighedMass contract TARE's scale stamps — because a
// Shepherd Engine is the Line's kin and its count IS a weighing (06: SHEPHERD-12
// is one of the three members that unlock a Line Class trial). Then the tide waits
// a while and shies the next strays loose, because the count never ends.
//
// WHAT THIS OWNS — the shepherd hull, the flock members it stamped, and its paid
// fragment (one-off event seams: init / deferred sector-enter / save:loaded /
// newGame), the flock/stride ledgers in story flags, the patrol walk through the
// impulse membrane, and the calendar census that counts shy members home. Nothing
// here writes entity.vel — patrol and shelter braking use queuePhysicsImpulse.
import { SHEPHERD12 } from '../data/shepherd12.js';
import {
  shepherd12MemberSpot, shepherd12StraySpot, shepherd12FragmentSpot, shepherd12Member,
  shepherd12Shy, shepherd12MemberOwed, shepherd12PatrolLeg, shepherd12PatrolDeltaV,
  shepherd12ShyLine, shepherd12HomeLine, shepherd12Cast,
} from '../characters/shepherd12Rules.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { occupantGenerationOf } from '../core/entity.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { activeRaceMission } from './racingSteer.js';
import { VERGE_LINE_TRIAL } from '../data/factions/vergelayers.js';

export function shepherd12Spec() {
  return {
    type: 'drone',
    pos: {
      x: SHEPHERD12.flockCenter.x + SHEPHERD12.patrolRadius,
      z: SHEPHERD12.flockCenter.z,
    },
    vel: { x: 0, z: 0 },
    radius: 14, mass: 70, hull: 300, hullMax: 300,
    homeSectorId: SHEPHERD12.sectorId,
    data: {
      shepherd12: true, authoredCharacter: 'shepherd_12', parentType: 'story_prop',
      callsign: SHEPHERD12.callsign,
      scanLabel: 'SHEPHERD-12 — broken shepherd, herding the tide',
      scannerSignalKind: 'salvage',
      homeSectorId: SHEPHERD12.sectorId,
    },
  };
}

export function shepherd12MemberSpec(index, straySeq) {
  // A member is a piece of The Tide's debris: a strut of hull the ring pinned.
  // `memberIndex` is its authored seat; `straySeq` is the tide's serial — indexes
  // are data stamps, never entity ids, so a recycled id inherits nothing.
  const stray = straySeq != null;
  const spot = stray
    ? shepherd12StraySpot(straySeq, SHEPHERD12.flockCenter)
    : shepherd12MemberSpot(index, SHEPHERD12.flockCenter);
  return {
    type: 'debris',
    pos: { x: spot.x, z: spot.z },
    vel: { x: 0, z: 0 },
    radius: 9, mass: 26, hull: 60, hullMax: 60,
    homeSectorId: SHEPHERD12.sectorId,
    data: {
      shepherdFlock: true, shepherdMemberIndex: index,
      runtimeOwner: 'shepherd_12', parentType: 'story_prop',
      combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      displayName: 'Flock strut',
      callsign: 'FLOCK MEMBER',
      scanLabel: 'tide debris — one of the flock SHEPHERD-12 counts',
      scannerSignalKind: 'salvage',
      homeSectorId: SHEPHERD12.sectorId,
    },
  };
}

export function shepherd12FragmentSpec(spot, robotId, simTime) {
  return {
    type: 'debris',
    pos: { x: spot.x, z: spot.z }, vel: { x: 0, z: 0 },
    radius: 6, mass: 12, hull: 40, hullMax: 40,
    homeSectorId: SHEPHERD12.sectorId,
    data: {
      shepherdFragment: true, runtimeOwner: 'shepherd_12', parentType: 'story_prop',
      combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      displayName: 'Measure Fragment',
      callsign: 'MEASURE FRAGMENT',
      scanLabel: 'Measure Engine fragment — counted. Rope it: your Rope goes up a Class',
      scannerSignalKind: 'anomaly',
      homeSectorId: SHEPHERD12.sectorId,
      // The Class-trial contract (src/systems/lineProgression.js _takeTrial): a
      // fragment on the player's Line whose mass a Line machine has recorded.
      typeId: VERGE_LINE_TRIAL.fragmentTypeId,
      weighedMass: 12, weighedBy: robotId, weighedAt: simTime,
    },
  };
}

export function createShepherd12() {
  return {
    name: 'shepherd12',
    init(ctx) {
      this.destroy();
      this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers || {};
      this._unsubs = [];
      this._announced = false;
      this._casts = new Map();
      this._tow = this._guided = null;
      this._shy = new Set();   // member objects currently counted out
      this._leg = null;        // which patrol leg it is walking (re-derived on seam)
      const on = (event, fn) => {
        const off = this.bus?.on(event, fn); if (typeof off === 'function') this._unsubs.push(off);
      };
      const seam = () => {
        this._announced = false;
        this._casts.clear();
        this._tow = this._guided = null;
        this._shy = new Set();
        this._leg = null;
      };
      on('sector:enter', () => {
        seam();
        this._sync();
      });
      on('save:loaded', () => { seam(); this._sync(); });
      on('game:newGame', () => { seam(); this._sync(); });
      on('entity:killed', (p) => this._onKilled(p));
      on('tether:latched', p => this._takeLine(p));
      on('tether:cut', p => this._cast(p));
      on('tether:released', () => { this._tow = null; });
      on('tether:broke', () => { this._tow = null; });
      this._sync();
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      this._shy = new Set();
      this._casts?.clear();
      this._tow = null;
      this._removeOwned();
    },
    _takeLine(p) {
      const state = this.state;
      if (p?.sourceId !== state?.playerId || !this._adventure()) return;
      this._tow = null;
      const e = this._entity(p.targetId);
      if (!e?.alive || occupantGenerationOf(e) !== p.targetGeneration) return;
      if (e.data?.shepherdFragment && this._flags()?.[SHEPHERD12.waitingFlag]) {
        delete this._flags()[SHEPHERD12.waitingFlag];
      }
      if (!shepherd12Member(e)) return;
      this._casts.delete(e);
      if (activeRaceMission(state) || !this._robot()) return;
      this._tow = { e, life: p.targetGeneration };
      this._guided = e;
      const key = resolveActionLabel(state, 'tether', { empty: 'Line' });
      const brake = resolveActionLabel(state, 'brake', { empty: 'Brake' });
      this._say('shepherd12_guide_' + state.tick, `${brake} brake inside the ring or ${key} cast when the strut shines white.`, 5);
    },
    _cast(p) {
      const grip = this._tow;
      this._tow = null;
      if (!grip || !this._adventure() || !grip.e.alive || grip.e.id !== p?.targetId
          || this._entity(p.targetId) !== grip.e || occupantGenerationOf(grip.e) !== grip.life
          || activeRaceMission(this.state)) return;
      if (!shepherd12Shy(grip.e) || shepherd12Cast(grip.e, this._robot())) {
        this._casts.set(grip.e, { life: grip.life, until: this.state.simTime + SHEPHERD12.castSeconds + .5 });
      }
    },
    _settle(s) {
      const c = SHEPHERD12.flockCenter;
      const tow = this._tow, line = s.player?.tether;
      // A free-swinging load otherwise overtakes a braking pilot and
      // punches through the formation. In the ring, hold the airbrake
      // to feather the strut too. Outside, the Line behaves as usual.
      if (tow && s.input?.brake && line?.active && line.targetId === tow.e.id && !activeRaceMission(s)) {
        const e = tow.e;
        if (shepherd12Member(e) && this._entity(e.id) === e && occupantGenerationOf(e) === tow.life
            && Math.hypot(e.pos.x - c.x, e.pos.z - c.z) <= SHEPHERD12.flockRadius) {
          const v = Math.hypot(e.vel.x, e.vel.z);
          if (v > 0) {
            const k = -e.mass * Math.min(1, 130 / v);
            queuePhysicsImpulse(e, { x: e.vel.x * k, z: e.vel.z * k }, { tick: s.tick });
          }
        }
      }
      for (const [e, cast] of this._casts) {
        if (!shepherd12Member(e) || this._entity(e.id) !== e || occupantGenerationOf(e) !== cast.life
            || s.simTime > cast.until || activeRaceMission(s)
            || (s.player?.tether?.active && s.player.tether.targetId === e.id)) {
          this._casts.delete(e);
          continue;
        }
        if (Math.hypot(e.pos.x - c.x, e.pos.z - c.z) > SHEPHERD12.flockRadius) continue;
        this._casts.delete(e);
        // One local brake. It cannot aim a cast or force the count.
        if (e.mass > 0 && Math.hypot(e.vel?.x, e.vel?.z) <= SHEPHERD12.castLimit) {
          queuePhysicsImpulse(e, { x: -e.vel.x * e.mass, z: -e.vel.z * e.mass }, { tick: s.tick });
        }
      }
    },
    _guide(s, shy, fragment) {
      const p = this._entity(s.playerId);
      if (s.mode !== 'flight' || !p?.alive || !p.pos || p.flags?.docked || s.player?.tether?.active || this._casts.size
          || s.nav?.autopilot?.active || activeRaceMission(s)) return;
      let goal, range = 1150;
      const waiting = s.story?.flags?.[SHEPHERD12.waitingFlag];
      for (const e of waiting ? [fragment] : shy) {
        if (!e?.alive || !e.pos) continue;
        const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
        if (d < range) { range = d; goal = e; }
      }
      if (!goal || (this._guided && !waiting && shy.has(this._guided)) || this._guided === goal) return;
      this._guided = goal;
      const bearing = playerBearingLetter(goal.pos.x - p.pos.x, goal.pos.z - p.pos.z);
      const key = resolveActionLabel(s, 'tether', { empty: 'Line' });
      const name = waiting ? 'gold fragment for a Line Class' : 'amber strut';
      this._say('shepherd12_find_' + s.tick, `${key} rope the ${name} · ${bearing} ${Math.ceil(range)} m.`, 6);
    },
    _flags() {
      const flags = this.state?.story?.flags;
      return flags ? flags : (this.state?.story ? (this.state.story.flags = {}) : null);
    },
    _adventure() {
      const run = this.state?.run;
      return (!run || !run.kind || run.kind === 'adventure' || run.kind === 'campaign')
        && this.state?.world?.currentSectorId === SHEPHERD12.sectorId;
    },
    _entity(id) {
      const s = this.state;
      return s?.entities?.get?.(id) || (s?.entityList || []).find((e) => e && e.id === id) || null;
    },
    _robot() {
      for (const e of this.state?.entityList || []) {
        if (e?.alive && e.data?.shepherd12 === true) return e;
      }
      return null;
    },
    _members() {
      return (this.state?.entityList || []).filter((e) => e?.alive && shepherd12Member(e));
    },
    // One roster pass for callers that need both halves: the first live
    // shepherd in list order (the _robot pick) and every live member in
    // list order (the _members filter), same predicates — one walk, not two.
    _snapshot() {
      let robot = null, fragment = null;
      const members = [];
      for (const e of this.state?.entityList || []) {
        if (!e?.alive) continue;
        if (robot === null && e.data?.shepherd12 === true) robot = e;
        if (e.data?.shepherdFragment) fragment = e;
        if (shepherd12Member(e)) members.push(e);
      }
      return { robot, members, fragment };
    },
    _removeOwned() {
      for (const e of this.state?.entityList || []) {
        if (e?.alive && (e.data?.shepherd12 === true || e.data?.shepherdFlock === true
            || e.data?.shepherdFragment === true)) {
          this.helpers?.removeEntity?.(e.id);
        }
      }
    },
    _say(id, text, ttl = 7) {
      this.bus?.emit('comms:popup', {
        id, sender: SHEPHERD12.sender, category: 'story', text, ttl, persist: false,
      });
    },
    _nextStraySeq() {
      const flags = this._flags();
      const seq = (Number(flags?.shepherd_straySeq) || SHEPHERD12.flockCount);
      if (flags) flags.shepherd_straySeq = seq + 1;
      return seq;
    },
    /** The two housekeeping passes: top the flock back up to the authored count —
     *  a member shot to pieces comes back as a new stray, because the tide replaces
     *  what violence removes — and, once the last flock reported whole, wait the
     *  authored beat and shy the next strays loose. The count never ends. */
    _housekeep(membersIn) {
      if (!this.helpers.spawnEntity) return { members: membersIn || this._members(), spawned: 0 };
      const flags = this._flags();
      let members = membersIn || this._members();
      let spawned = 0;
      // First materialization lays the authored flock: three strays already shy,
      // four riding the ring. Every later restock comes back SHY — the tide
      // re-pins what violence removes, but it never hands a member back inside.
      if (flags && flags.shepherd_seeded !== true && members.length === 0) {
        for (let i = 0; i < SHEPHERD12.flockCount; i += 1) {
          this.helpers.spawnEntity(shepherd12MemberSpec(i, null));
          spawned += 1;
        }
        flags.shepherd_seeded = true;
        members = this._members();
      }
      const owed = shepherd12MemberOwed(members.length);
      for (let i = 0; i < owed; i += 1) {
        const seq = this._nextStraySeq();
        this.helpers.spawnEntity(shepherd12MemberSpec(seq, seq));
        spawned += 1;
      }
      // The wave: a whole flock earns a quiet beat, then the tide gives new strays.
      // Returns the flock as the census must see it: the caller's snapshot,
      // re-read once after any spawn announce (which ran live listeners over
      // the roster) — the same re-reads the old housekeep/census made.
      if (!flags) return { members: spawned > 0 ? this._members() : members, spawned };
      const waveAt = Number(flags[SHEPHERD12.waveFlag]);
      if (!Number.isFinite(waveAt) || this.state.simTime < waveAt) {
        return { members: spawned > 0 ? this._members() : members, spawned };
      }
      // Re-read the flock: restocked strays are shy by construction, and a wave
      // must never loose extra strays into a flock already shy — the cap counts
      // the shy the restock just made, not the snapshot before it.
      if (spawned > 0) members = this._members();
      const shyNow = members.filter((m) => shepherd12Shy(m)).length;
      if (shyNow > 0) { delete flags[SHEPHERD12.waveFlag]; return { members, spawned }; }
      const straysToLoose = Math.min(SHEPHERD12.waveStrays, SHEPHERD12.strayCap - shyNow);
      for (let i = 0; i < straysToLoose; i += 1) {
        const seq = this._nextStraySeq();
        this.helpers.spawnEntity(shepherd12MemberSpec(seq, seq));
        spawned += 1;
      }
      delete flags[SHEPHERD12.waveFlag];
      return { members: straysToLoose > 0 ? this._members() : members, spawned };
    },
    _sync() {
      if (!this.state?.story) return;
      if (!this._adventure()) { this._removeOwned(); return; }
      const flags = this._flags();
      const gone = flags?.[SHEPHERD12.goneFlag] === true;
      let snap = this._snapshot();
      if (!gone && !snap.robot && this.helpers.spawnEntity) {
        this.helpers.spawnEntity(shepherd12Spec());
        // The spawn announce ran live listeners over the roster; the old
        // housekeep re-read the flock after it. Mirror that one re-read.
        snap = this._snapshot();
      }
      this._housekeep(snap.members);
      if (flags?.[SHEPHERD12.paidFlag] && flags[SHEPHERD12.waitingFlag] && !gone && snap.robot?.alive && !snap.fragment) {
        this.helpers.spawnEntity?.(shepherd12FragmentSpec(shepherd12FragmentSpot(), snap.robot.id, this.state.simTime));
      }
      if (!gone && !this._announced) {
        this._announced = true;
        this._say('shepherd12_announce', SHEPHERD12.announce, 9);
      }
    },
    /** Kill reports read the victim by id — the bus hears it after alive=false, so
     *  a live-only scan never sees its own corpse. A lost member is a shy member
     *  the tide owes back. A killed shepherd is durable: it never re-walks the
     *  ring, and the flock outlives it the way the lamps outlive the lamplighter. */
    _onKilled(p) {
      if (!this._adventure() || !p) return;
      const victim = this._entity(p.id);
      if (!victim || !victim.data) return;
      if (victim.data.shepherd12 === true) {
        const flags = this._flags();
        if (flags && flags[SHEPHERD12.goneFlag] !== true) {
          flags[SHEPHERD12.goneFlag] = true;
          this._say('shepherd12_gone', SHEPHERD12.goneLine, 9);
        }
        return;
      }
      if (victim.data.shepherdFlock === true) {
        this._shy.delete(victim);
        this._say(`shepherd12_lost_${victim.id}`, SHEPHERD12.lostLine, 5);
      }
    },
    /** The calendar census: walk the patrol leg (impulse-membrane steering, never
     *  a vel write), keep the flock stocked, and count the shy. A member the ledger
     *  last counted out that now stands inside the ring is ONE HOME; a census with
     *  nobody shy is FLOCK: PRESENT — the first of those pays the fragment, every
     *  one of them arms the next wave. */
    update(dt, state) {
      const s = state || this.state;
      if (!s || !this._adventure()) return;
      const snap = this._snapshot();
      const kept = this._housekeep(snap.members);
      // A housekeep spawn announced live listeners that may have taken the
      // shepherd down or stood a second one up; the old _robot() read after
      // housekeep saw that. Re-read only on a spawn tick.
      const robot = kept.spawned > 0 ? this._robot() : snap.robot;
      if (!robot || !robot.pos) return;
      const flags = this._flags();
      if (!flags) return;
      // The patrol: a broken engine still walks the edge it cannot pull. The leg is
      // in-memory — a seam re-derives it from where the hull actually stands.
      if (this._leg == null) this._leg = shepherd12PatrolLeg(robot.pos);
      const dv = shepherd12PatrolDeltaV(robot, this._leg);
      if (dv) {
        if (dv.arrived) this._leg += 1;
        if (robot.mass > 0) {
          queuePhysicsImpulse(robot, { x: dv.x * robot.mass, z: dv.z * robot.mass }, { tick: s.tick });
        }
      }
      // The count. `this._shy` keys member OBJECTS, not ids — a recycled id can
      // never inherit a stray's shame. PRESENT is a state, not an event: it is
      // counted once per shy→whole transition via the durable whole flag, so a
      // quiet census never re-speaks a flock already reported.
      const members = kept.members;
      this._settle(s);
      const shyNow = new Set(members.filter((m) => shepherd12Shy(m)));
      const cameHome = [...this._shy].filter((m) => !shyNow.has(m));
      this._shy = shyNow;
      const stillOut = shyNow.size;
      this._guide(s, shyNow, snap.fragment);
      if (stillOut > 0) {
        const wasWhole = flags.shepherd_whole === true;
        flags.shepherd_whole = false;
        if (wasWhole) {
          this._say(`shepherd12_shy_${flags[SHEPHERD12.flocksFlag]}`, shepherd12ShyLine(stillOut), 6);
        }
        if (cameHome.length > 0) {
          this._say(`shepherd12_home_${s.tick}`, shepherd12HomeLine(stillOut, cameHome.length), 5);
        }
        return;
      }
      if (members.length === 0 || flags.shepherd_whole === true) return;
      // Nobody shy — every living member is inside. Say the count.
      flags.shepherd_whole = true;
      flags[SHEPHERD12.flocksFlag] = (Number(flags[SHEPHERD12.flocksFlag]) || 0) + 1;
      const first = flags[SHEPHERD12.paidFlag] !== true;
      if (first) {
        flags[SHEPHERD12.paidFlag] = true;
        flags[SHEPHERD12.waitingFlag] = true;
        if (this.helpers.spawnEntity) {
          this.helpers.spawnEntity(shepherd12FragmentSpec(
            shepherd12FragmentSpot(), robot.id, s.simTime));
        }
        this._say('shepherd12_paid', SHEPHERD12.paidLine, 9);
      } else {
        this._say(`shepherd12_flock_${flags[SHEPHERD12.flocksFlag]}`, SHEPHERD12.flockPresent, 7);
      }
      // The tide's patience: a beat of quiet, then new strays — the count resumes.
      flags[SHEPHERD12.waveFlag] = (Number(s.simTime) || 0) + SHEPHERD12.waveDelay;
    },
  };
}

export const shepherd12 = createShepherd12();
