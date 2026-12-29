// W-SHIFT (row 506, 03 §4.3): HOLDFAST / AN-1 — the ice-anchor holding the rift.
// Haumea's fissure kept the tools and the shift that left them. An ice-anchor
// robot stands the lip with four clamp sockets and a crack that never stops
// running. Tow a drifting ice spire into an empty socket and the seat knocks
// the meter back; seat all four before the crack tops out and the rift holds —
// and AN-1 pays one weighed Measure Engine fragment, the same verge contract
// TARE and SHEPHERD-12 stamp, because a held rift is the Line's own arithmetic
// (06: the three trial members). Top the crack out instead and it shakes the
// oldest seat loose — the holding resumes, because the holding is the job.
//
// WHAT THIS OWNS — the robot hull, the drift spires and the paid fragment
// (one-off event seams: init / deferred sector-enter / save:loaded / newGame),
// the crack meter and held/paid/gone receipts in story flags, the seat ledger
// stamped on each anchored spire, and the calendar census that advances the
// crack, seats one spire a pass, and walks the robot home through the impulse
// membrane. Nothing here writes entity.vel — even the crack-run shake
// goes through queuePhysicsImpulse.
import { HOLDFAST } from '../data/holdfast.js';
import {
  holdfastClampSpot, holdfastSpireSpot, holdfastSocketFor, holdfastCrackAfter,
  holdfastSpireOwed, holdfastDriftHome, holdfastFragmentSpot, holdfastSlipped, holdfastCatchSpeed,
} from '../characters/holdfastRules.js';
import { occupantGenerationOf } from '../core/entity.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { activeRaceMission } from './racingSteer.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { VERGE_LINE_TRIAL } from '../data/factions/vergelayers.js';

function brakeIce(spire, toSpeed, tick) {
  const vx = spire.vel?.x, vz = spire.vel?.z, speed = Math.hypot(vx, vz);
  if (!(speed > toSpeed && spire.mass > 0)) return;
  const scale = spire.mass * (toSpeed / speed - 1);
  queuePhysicsImpulse(spire, { x: vx * scale, z: vz * scale }, { tick });
}

// Debris ships its metadata at spawn. Keep just the four lit sockets in
// the active-sector mirror so a released or recycled spire cannot stay green.
function showSeats(state, spires) {
  const bag = state.world?.activeSector;
  if (!bag) return;
  const seats = Array(HOLDFAST.clampCount).fill(null);
  for (const e of spires) {
    if (e?.alive && e.data.holdfastAnchored) seats[e.data.holdfastClamp] = [e.id, occupantGenerationOf(e)];
  }
  bag.holdfastSeats = seats;
}

export function holdfastSpec() {
  return {
    type: 'drone',
    pos: { ...HOLDFAST.post }, vel: { x: 0, z: 0 },
    radius: 13, mass: 55, hull: 280, hullMax: 280,
    homeSectorId: HOLDFAST.sectorId,
    data: {
      holdfast: true, authoredCharacter: 'holdfast', parentType: 'story_prop',
      callsign: HOLDFAST.callsign,
      scanLabel: 'HOLDFAST / AN-1 — ice-anchor, four clamps, one verb',
      scannerSignalKind: 'salvage',
      homeSectorId: HOLDFAST.sectorId,
    },
  };
}

export function holdfastSpireSpec(index) {
  return {
    type: 'debris',
    pos: { ...holdfastSpireSpot(index) }, vel: { x: 0, z: 0 },
    radius: 11, mass: 90, hull: 70, hullMax: 70,
    homeSectorId: HOLDFAST.sectorId,
    data: {
      holdfastSpire: true, holdfastSpireIndex: index,
      runtimeOwner: 'holdfast', parentType: 'story_prop',
      // Debris has no native socket. The Line needs this on both the
      // working stock and the weighed fragment it pays out.
      combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      displayName: 'Drift Spire',
      callsign: 'DRIFT SPIRE',
      scanLabel: 'drift ice spire — rift shrapnel the anchor can use',
      scannerSignalKind: 'salvage',
      homeSectorId: HOLDFAST.sectorId,
    },
  };
}

export function holdfastFragmentSpec(spot, robotId, simTime) {
  return {
    type: 'debris',
    pos: { x: spot.x, z: spot.z }, vel: { x: 0, z: 0 },
    radius: 6, mass: 12, hull: 40, hullMax: 40,
    homeSectorId: HOLDFAST.sectorId,
    data: {
      holdfastFragment: true, runtimeOwner: 'holdfast', parentType: 'story_prop',
      combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      displayName: 'Measure Fragment',
      callsign: 'MEASURE FRAGMENT',
      scanLabel: 'Measure Engine fragment — held. Rope it: your Rope goes up a Class',
      scannerSignalKind: 'anomaly',
      homeSectorId: HOLDFAST.sectorId,
      typeId: VERGE_LINE_TRIAL.fragmentTypeId,
      weighedMass: 12, weighedBy: robotId, weighedAt: simTime,
    },
  };
}

export function createHoldfast() {
  return {
    name: 'holdfast',
    init(ctx) {
      this.destroy();
      this.state = ctx.state; this.bus = ctx.bus; this.helpers = ctx.helpers || {};
      this._unsubs = [];
      this._announced = false;
      this._guided = false;
      this._tow = null;
      this._lastT = null; // crack baseline — re-anchored on every seam, never dt-guessed
      const on = (event, fn) => {
        const off = this.bus?.on(event, fn); if (typeof off === 'function') this._unsubs.push(off);
      };
      const seam = () => { this._announced = this._guided = false; this._lastT = null; this._tow = null; };
      on('sector:enter', () => {
        seam();
        this._sync();
      });
      on('save:loaded', () => { seam(); this._sync(); });
      on('game:newGame', () => { seam(); this._sync(); });
      on('entity:killed', (p) => this._onKilled(p));
      on('tether:latched', (p) => {
        if (!this._adventure() || p?.sourceId !== this.state.playerId) return;
        const e = this._entity(p.targetId);
        this._tow = null;
        if (!e?.alive || occupantGenerationOf(e) !== p.targetGeneration) return;
        if (e.data?.holdfastSpire) this._tow = p;
        if (e.data?.holdfastFragment && this._flags()?.[HOLDFAST.waitingFlag]) {
          delete this._flags()[HOLDFAST.waitingFlag];
        }
      });
      on('tether:cut', (p) => this._catchIce(p));
      on('tether:released', () => { this._tow = null; });
      on('tether:broke', () => { this._tow = null; });
      this._sync();
    },
    _catchIce(p) {
      const tow = this._tow;
      this._tow = null;
      if (!tow || tow.targetId !== p?.targetId || !this._adventure()) return;
      const spire = this._entity(tow.targetId);
      if (!spire?.alive || occupantGenerationOf(spire) !== tow.targetGeneration) return;
      const { robot, spires } = this._snapshot();
      if (!robot?.pos) return;
      const claimed = this._claimedOf(spires);
      for (let i = 0; i < HOLDFAST.clampCount; ++i) {
        if (claimed.has(i)) continue;
        const speed = holdfastCatchSpeed(spire, holdfastClampSpot(i, robot.pos));
        if (speed == null) continue;
        brakeIce(spire, speed, this.state.tick);
        break;
      }
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      this._removeOwned();
    },
    _flags() {
      const flags = this.state?.story?.flags;
      return flags ? flags : (this.state?.story ? (this.state.story.flags = {}) : null);
    },
    _adventure() {
      const run = this.state?.run;
      return (!run || !run.kind || run.kind === 'adventure' || run.kind === 'campaign')
        && this.state?.world?.currentSectorId === HOLDFAST.sectorId;
    },
    _entity(id) {
      const s = this.state;
      return s?.entities?.get?.(id) || (s?.entityList || []).find((e) => e && e.id === id) || null;
    },
    _robot() {
      for (const e of this.state?.entityList || []) {
        if (e?.alive && e.data?.holdfast === true) return e;
      }
      return null;
    },
    _spires() {
      return (this.state?.entityList || []).filter((e) => e?.alive && e.data?.holdfastSpire === true);
    },
    _anchored() {
      return this._spires().filter((e) => e.data?.holdfastAnchored === true);
    },
    _claimed() {
      const claimed = new Set();
      for (const e of this._anchored()) {
        const i = Number(e.data?.holdfastClamp);
        if (Number.isInteger(i)) claimed.add(i);
      }
      return claimed;
    },
    // One roster pass for the census: the first live anchor in list order
    // (the _robot pick) and every live spire in list order (the _spires
    // filter), same predicates. Anchored/claimed derive from this snapshot
    // by re-reading the live stamps, exactly as the old re-scans did.
    _snapshot() {
      let robot = null, fragment = null;
      const spires = [];
      for (const e of this.state?.entityList || []) {
        if (!e?.alive) continue;
        if (robot === null && e.data?.holdfast === true) robot = e;
        if (e.data?.holdfastSpire === true) spires.push(e);
        if (e.data?.holdfastFragment === true) fragment = e;
      }
      return { robot, spires, fragment };
    },
    _anchoredOf(spires) {
      return spires.filter((e) => e?.alive && e.data?.holdfastAnchored === true);
    },
    _claimedOf(spires) {
      const claimed = new Set();
      for (const e of this._anchoredOf(spires)) {
        const i = Number(e.data?.holdfastClamp);
        if (Number.isInteger(i)) claimed.add(i);
      }
      return claimed;
    },
    _removeOwned() {
      for (const e of this.state?.entityList || []) {
        if (e?.alive && (e.data?.holdfast === true || e.data?.holdfastSpire === true
            || e.data?.holdfastFragment === true)) {
          this.helpers?.removeEntity?.(e.id);
        }
      }
    },
    _say(id, text, ttl = 7) {
      this.bus?.emit('comms:popup', {
        id, sender: HOLDFAST.sender, category: 'story', text, ttl, persist: false,
      });
    },
    _guide(s, spires) {
      const p = this._entity(s.playerId);
      if (!p?.alive || !p.pos || p.flags?.docked || s.player?.tether?.active || activeRaceMission(s)) return;
      let ice, range = 240;
      for (const e of spires) {
        if (!e?.pos || !e.alive || e.data?.holdfastAnchored) continue;
        const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
        if (d < range) { range = d; ice = e; }
      }
      if (!ice) return;
      this._guided = true;
      const key = resolveActionLabel(s, 'tether', { empty: 'Line' });
      const dir = playerBearingLetter(ice.pos.x - p.pos.x, ice.pos.z - p.pos.z);
      this._say('holdfast_tow', `${key} rope the blue spire ${dir} ${Math.ceil(range)} m. Tow at amber. ${key} cut on white.`);
    },
    /** Top the drift stock back to the authored count — a spire the clamps seat
     *  or violence breaks is owed back to the rift, which keeps spalling. Free
     *  seat indexes come from data stamps, never entity ids. */
    _housekeep(spiresIn) {
      if (!this.helpers.spawnEntity) return 0;
      const spires = (spiresIn || this._spires())
        .filter((e) => e?.alive && e.data?.holdfastSpire === true);
      const anchored = spires.filter((e) => e.data?.holdfastAnchored === true).length;
      const owed = holdfastSpireOwed(spires.length - anchored, anchored);
      if (owed <= 0) return 0;
      const taken = new Set();
      for (const e of spires) {
        const i = Number(e.data?.holdfastSpireIndex);
        if (Number.isInteger(i)) taken.add(i);
      }
      let spawned = 0;
      for (let i = 0, n = 0; i < HOLDFAST.spireCount && n < owed; i += 1) {
        if (taken.has(i)) continue;
        this.helpers.spawnEntity(holdfastSpireSpec(i));
        n += 1;
        spawned += 1;
      }
      return spawned;
    },
    _sync() {
      if (!this.state?.story) return;
      if (!this._adventure()) { this._removeOwned(); return; }
      const flags = this._flags();
      const gone = flags?.[HOLDFAST.goneFlag] === true;
      let snap = this._snapshot();
      if (!gone && !snap.robot && this.helpers.spawnEntity) {
        this.helpers.spawnEntity(holdfastSpec());
        // The spawn announce ran live listeners over the roster; the old
        // housekeep re-read the spires after it. Mirror that one re-read.
        snap = this._snapshot();
      }
      this._housekeep(snap.spires);
      showSeats(this.state, snap.spires);
      // A trip or load retires transient debris. Restore only a previously
      // earned, still uncollected payment. Legacy paid receipts stay spent.
      const waiting = flags?.[HOLDFAST.paidFlag] === true && flags[HOLDFAST.waitingFlag] === true;
      if (waiting && !gone && snap.robot?.alive && !snap.fragment) {
        this.helpers.spawnEntity?.(holdfastFragmentSpec(holdfastFragmentSpot(), snap.robot.id, this.state.simTime));
      }
      if (!gone && !this._announced) {
        this._announced = true;
        const held = flags?.[HOLDFAST.heldFlag] === true;
        this._say('holdfast_announce', waiting ? HOLDFAST.heldLine : held ? HOLDFAST.holdingLine : HOLDFAST.announce, 9);
      }
    },
    /** Kill reports read the victim by id. A dead spire frees nothing but its
     *  body — an anchored one's socket simply stands empty again when the seat
     *  ledger re-reads the live stamps. A dead anchor robot is durable: the
     *  seated ice stays seated, but nothing holds the post. */
    _onKilled(p) {
      if (!this._adventure() || !p) return;
      const victim = this._entity(p.id);
      if (!victim || !victim.data || victim.data.holdfast !== true) return;
      const flags = this._flags();
      if (flags && flags[HOLDFAST.goneFlag] !== true) {
        flags[HOLDFAST.goneFlag] = true;
        this._say('holdfast_gone', HOLDFAST.goneLine, 9);
      }
    },
    /** The calendar census: walk the robot home, seat the first spire parked in
     *  an empty socket (one seat per pass — the clamps close deliberately), then
     *  run the meter. A seat knocks the crack back before it climbs; topping it
     *  out shakes the lowest seat loose through the impulse membrane and the
     *  meter falls to the run floor. All four sockets claimed is RIFT HELD —
     *  the first time pays the fragment; later holds speak the verb. */
    update(dt, state) {
      const s = state || this.state;
      if (!s || !this._adventure()) return;
      let snap = this._snapshot();
      // A housekeep spawn announced live listeners that may have taken the
      // anchor down, seated stock loose, or thinned the spires; every old
      // read below happened after housekeep. Refresh once on a spawn tick.
      if (this._housekeep(snap.spires) > 0) snap = this._snapshot();
      const robot = snap.robot;
      const spires = snap.spires;
      if (!robot || !robot.pos) return;
      const flags = this._flags();
      if (!flags) return;
      if (!this._guided && !flags[HOLDFAST.paidFlag] && s.mode === 'flight') this._guide(s, spires);
      const dv = holdfastDriftHome(robot);
      if (dv && robot.mass > 0) {
        queuePhysicsImpulse(robot, { x: dv.x * robot.mass, z: dv.z * robot.mass }, { tick: s.tick });
      }
      // The slip pass: a spire dragged past the band lets go — its stamp rides
      // the seat recorded at anchor time, so the clamp frees even if the
      // robot has since walked on. A slip re-arms the hold like a run does.
      for (const e of this._anchoredOf(spires)) {
        if (!holdfastSlipped(e)) continue;
        e.data.holdfastAnchored = false;
        delete e.data.holdfastClamp;
        delete e.data.holdfastClampAt;
        this._say(`holdfast_slip_${s.tick}`, HOLDFAST.seatSlippedLine, 5);
        break; // one slip per pass — the clamps close deliberately
      }
      // The seat pass: one spire per census, lowest free socket it parks in.
      const claimed = this._claimedOf(spires);
      if (claimed.size < HOLDFAST.clampCount) {
        for (const e of spires) {
          const socket = holdfastSocketFor(e, robot.pos, HOLDFAST.clampCount, claimed);
          if (socket < 0) continue;
          brakeIce(e, 0, s.tick);
          e.data.holdfastAnchored = true;
          e.data.holdfastClamp = socket;
          e.data.holdfastClampAt = holdfastClampSpot(socket, robot.pos);
          e.data.holdfastAnchoredBy = robot.id;
          e.data.holdfastAnchoredAt = Number(s.simTime) || 0;
          flags[HOLDFAST.crackFlag] = holdfastCrackAfter(flags[HOLDFAST.crackFlag], 0, 1);
          this._say(`holdfast_seat_${socket}_${s.tick}`, HOLDFAST.seatLine, 6);
          claimed.add(socket);
          break;
        }
      }
      // The crack climbs on elapsed sim time — the baseline re-anchors on seams
      // so a save/enter never bills the meter for time it did not run.
      const now = Number(s.simTime) || 0;
      const last = this._lastT == null ? now : this._lastT;
      this._lastT = now;
      const crack = holdfastCrackAfter(flags[HOLDFAST.crackFlag], Math.max(0, now - last), 0);
      flags[HOLDFAST.crackFlag] = crack;
      if (crack >= HOLDFAST.crackMax) {
        // The run: the lowest seat gives — unstamp it and throw it off the lip
        // through the impulse membrane (a fast body is mid-throw, never a seat).
        flags[HOLDFAST.crackFlag] = HOLDFAST.crackRunFloor;
        const anchored = this._anchoredOf(spires).sort((a, b) => a.data.holdfastClamp - b.data.holdfastClamp)[0];
        if (anchored) {
          anchored.data.holdfastAnchored = false;
          delete anchored.data.holdfastClamp;
          delete anchored.data.holdfastClampAt;
          const dx = anchored.pos.x - robot.pos.x, dz = anchored.pos.z - robot.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          const shake = HOLDFAST.seatSpeed * 3;
          if (anchored.mass > 0) {
            queuePhysicsImpulse(anchored, { x: (dx / d) * shake * anchored.mass, z: (dz / d) * shake * anchored.mass }, { tick: s.tick });
          }
        }
        this._say(`holdfast_ran_${s.tick}`, anchored ? HOLDFAST.crackRanLine : HOLDFAST.crackRanEmptyLine, 7);
      }
      // RIFT HELD — every socket claimed while the robot stands. The flag is the
      // durable receipt; the fragment pays once ever; later re-holds speak the verb.
      const full = this._claimedOf(spires).size >= HOLDFAST.clampCount;
      showSeats(s, spires);
      if (full && flags[HOLDFAST.heldFlag] !== true) {
        flags[HOLDFAST.heldFlag] = true;
        if (flags[HOLDFAST.paidFlag] !== true) {
          flags[HOLDFAST.paidFlag] = true;
          flags[HOLDFAST.waitingFlag] = true;
          if (this.helpers.spawnEntity) {
            this.helpers.spawnEntity(holdfastFragmentSpec(holdfastFragmentSpot(), robot.id, s.simTime));
          }
          this._say('holdfast_held', HOLDFAST.heldLine, 9);
        } else {
          this._say(`holdfast_holding_${s.tick}`, HOLDFAST.holdingLine, 7);
        }
      } else if (!full) {
        flags[HOLDFAST.heldFlag] = false; // a shaken seat re-arms the hold
      }
    },
  };
}

export const holdfast = createHoldfast();
