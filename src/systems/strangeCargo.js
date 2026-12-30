// Runs strange cargo in Adventure (data/strangeCargo.js says what each one is). One row per spot in the
// saved `state.player.strange.rows`: no row means it is still lying where it was made; `out` is where the
// pilot left it; `gone` is when another will have grown. This system is the only writer of
// `state.player.strange`, and moves its bodies only by impulse.
//   { rows: { [spotId]: {s:'out', sectorId, x, z} | {s:'gone', at} }, told: {[kind]: true},
//     held: spotId|null, lit: {id, until}|null, deafUntil, bodies: ids in the world now, for the renderer }
import { syncEntitySectorMembership } from '../core/entityIndex.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { tickTowedLurePursuits } from '../ai/towedLure.js';
import { ballastStakedBody, unballastStakedBody } from './massSeed.js';
import {
  STRANGE_KINDS, STRANGE_SPOTS, STRANGE_REGROW_S, STRANGE_WAKE_WU, STRANGE_SLEEP_WU, STRANGE_BUY_WU,
  heartstoneHome, strangeBuyerPos, strangeMouths,
} from '../data/strangeCargo.js';
import { distXZ, finite } from '../core/math.js';

const HOLD_OMEGA = 18, HOLD_MAX_ACCEL = 12000; // a rooted seed: as stiff as a Pin stake
const REST_OMEGA = 5, REST_MAX_ACCEL = 60;     // one nobody has roped yet stays about where it lies
const CATCH_S = 1.4;                           // how long the dock hands take to pull one in

export const freshStrange = () => ({ rows: {}, told: {}, held: null, lit: null, deafUntil: 0, bodies: [] });

export function createStrangeCargo() {
  return {
    name: 'strangeCargo',
    init(ctx) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.registry = ctx.registry || null;
      this.helpers = ctx.helpers || {};
      this._live = new Map(); // spotId -> { entity, still, root, grip, keep, catchAt }
      this._sector = null;
      this._away = true;
      this._dressed = new Set();
      this._unsubs = [];
      const forget = () => { this._live.clear(); this._dressed.clear(); this._sector = null; };
      for (const event of ['save:restoring', 'game:new', 'game:newGame']) {
        const off = this.bus?.on?.(event, forget);
        if (typeof off === 'function') this._unsubs.push(off);
      }
      const off = this.bus?.on?.('save:loaded', () => { forget(); Object.assign(this._strange(), { lit: null, bodies: [] }); });
      if (typeof off === 'function') this._unsubs.push(off);
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      this._live?.clear();
    },
    _strange() {
      const player = this.state.player;
      if (!player.strange || typeof player.strange !== 'object') player.strange = freshStrange();
      return player.strange;
    },
    _list() { this._strange().bodies = Array.from(this._live.values(), (live) => live.entity.id); },
    _body(spotId) {
      const live = this._live.get(spotId);
      if (!live) return null;
      if (live.entity.alive === false || this.state.entities.get(live.entity.id) !== live.entity) {
        this._live.delete(spotId);
        return null;
      }
      return live;
    },
    _spawn(spot, pos, vel = null) {
      const k = STRANGE_KINDS[spot.kind], sectorId = this.state.world.currentSectorId;
      const entity = this.helpers.spawnEntity?.({
        type: 'payload', name: k.name, team: 2,
        pos: { x: pos.x, z: pos.z }, vel: { x: finite(vel?.x), z: finite(vel?.z) },
        radius: k.radius, mass: k.mass, hull: 1, hullMax: 1, collides: true, homeSectorId: sectorId,
        physicsBody: { dynamic: true, radius: k.radius, mass: k.mass },
        flags: { invuln: true },
        data: {
          strangeKind: spot.kind, strangeSpot: spot.id, masslineTetherable: true, physicalCustodyOnly: true,
          packagedPropFile: k.file, packagedPropSlot: 'place', packagedPropRadius: k.radius,
          runtimeOwner: 'strangeCargo', homeSectorId: sectorId, scanLabel: k.name,
        },
      });
      if (!entity) return null;
      const live = { entity, still: 0, root: null, grip: null, keep: null, catchAt: null };
      this._live.set(spot.id, live);
      this._list();
      return live;
    },
    /** A piece that was on the line when the game was saved comes back as a body of its own: take it up again. */
    _adopt(entityList) {
      for (const entity of entityList || []) {
        const spotId = entity?.data?.strangeSpot, k = STRANGE_KINDS[entity?.data?.strangeKind];
        if (!spotId || !k || entity.alive === false || this._body(spotId)) continue;
        if (entity.data.strangeRooted) {
          unballastStakedBody(entity, { mass: k.mass, entityMass: k.mass, inertiaY: 0.5 * k.mass * k.radius * k.radius });
          entity.data.strangeRooted = false;
        }
        entity.data.strangeLit = false;
        this._live.set(spotId, { entity, still: 0, root: null, grip: null, keep: null, catchAt: null });
      }
      this._list();
    },
    _remove(spot) {
      const live = this._body(spot.id);
      this._live.delete(spot.id);
      if (!live) return;
      this._loose(live);
      const drop = this.helpers.removeEntity || this.helpers.despawnEntity;
      if (typeof drop === 'function') drop(live.entity.id); else live.entity.alive = false;
      this._list();
    },
    _gone(spot, strange, now) {
      this._remove(spot);
      strange.rows[spot.id] = { s: 'gone', at: now + STRANGE_REGROW_S };
    },
    /** The wreck or rack it lies beside, once per visit to the sector. */
    _dress(spot) {
      const active = this.state.world?.activeSector, sector = this.state.world?.sectors?.[spot.sectorId];
      const world = this.registry?.get?.('world');
      if (!spot.host || this._dressed.has(spot.id) || !world?._spawnPlaceProp || !Array.isArray(active?.dressing) || !sector) return;
      this._dressed.add(spot.id);
      if (active.dressing.some((row) => row.environmentalMachineryId === spot.id)) return;
      const h = spot.host;
      const ent = world._spawnPlaceProp(active, sector, h.placeId, { ...h.pos }, { rot: h.rot, name: h.name, radius: h.radius, worldOneOff: true });
      const row = ent && active.dressing.find((item) => item.id === ent.id);
      if (row) row.environmentalMachineryId = spot.id;
    },
    /** Whatever was on the line comes through the gate or out of the dock with the ship, still on it. */
    _bring(spot, ship) {
      const old = this._body(spot.id)?.entity.id, lines = old != null && this._lines();
      for (const a of (lines && lines.listForEntity?.(ship.id, true)) || []) {
        if (a.targetId === old) lines.breakAttachment?.(a, 'sector_exit', ship.id);
      }
      this._remove(spot);
      const k = STRANGE_KINDS[spot.kind], v = ship.vel || { x: 0, z: 0 }, speed = Math.hypot(finite(v.x), finite(v.z));
      const dx = speed > 1 ? -v.x / speed : -Math.cos(finite(ship.rot)), dz = speed > 1 ? -v.z / speed : -Math.sin(finite(ship.rot));
      const gap = finite(ship.radius) + k.radius + 22;
      this._spawn(spot, { x: ship.pos.x + dx * gap, z: ship.pos.z + dz * gap }, v);
    },
    _lines() {
      const get = (id) => this.registry?.get?.(id)?.kernel;
      return (get('actions') || get('combat'))?.attachments || null;
    },
    /** Put the ship's own line back on it. The Rope adopts it when it next looks. */
    _relatch(live, ship) {
      const lines = this._lines();
      if (!lines?.create || (lines.listForEntity?.(ship.id, true) || []).some((a) => a.ownerId === ship.id && a.targetId === live.entity.id)) return;
      lines.create({ defId: 'tether_standard', ownerId: ship.id, targetId: live.entity.id });
    },
    update(dt, state) {
      const s = state || this.state;
      if (s.mode !== 'flight' || s.ui?.docked || s.jump?.state === 'JUMPING') { this._away = true; return; }
      const ship = s.entities?.get?.(s.playerId), sectorId = s.world?.currentSectorId;
      if (!ship || !ship.pos || !sectorId) return;
      const strange = this._strange(), now = s.simTime, line = s.player.tether;
      if (ship.alive === false) { strange.held = null; return; } // it stays where the pilot died
      const back = this._away; // out of a dock, a gate or a menu: the line is let go of only by the pilot
      this._away = false;
      if (this._sector !== sectorId) {
        if (this._sector === null) this._adopt(s.entityList);
        this._sector = sectorId;
        this._dressed.clear();
      }
      for (const spot of STRANGE_SPOTS) this._tickSpot(spot, strange, s, ship, line, sectorId, now, dt, back);
      if (strange.lit && !(now < strange.lit.until)) this._burnOut(strange, s, now);
    },
    _tickSpot(spot, strange, s, ship, line, sectorId, now, dt, back) {
      let row = strange.rows[spot.id];
      if (row?.s === 'gone') {
        if (now < row.at) return;
        delete strange.rows[spot.id];
        row = undefined;
      }
      let live = this._body(spot.id);
      const wasHeld = strange.held === spot.id;
      if (wasHeld && (!live || distXZ(live.entity.pos, ship.pos) > STRANGE_SLEEP_WU)) {
        this._bring(spot, ship);
        live = this._body(spot.id);
        if (!live) return;
        strange.rows[spot.id] = { s: 'out', sectorId, x: live.entity.pos.x, z: live.entity.pos.z };
        live.settle = now + 1;
      } else if (wasHeld && back) live.settle = now + 1;
      const lies = row ? row : spot;
      if (!live) {
        const at = row || spot.pos;
        if (lies.sectorId !== sectorId || distXZ(at, ship.pos) > STRANGE_WAKE_WU) return;
        this._dress(spot);
        this._spawn(spot, at);
        return;
      }
      const e = live.entity, k = STRANGE_KINDS[spot.kind];
      const held = !!line?.active && line.targetId === e.id;
      if (!held && !wasHeld && (distXZ(e.pos, ship.pos) > STRANGE_SLEEP_WU || e.data.homeSectorId !== sectorId)) {
        this._leave(spot, live, strange, e.data.homeSectorId);
        return;
      }
      if (held) {
        if (!strange.told[spot.kind]) {
          strange.told[spot.kind] = true;
          this.bus?.emit?.('toast', { text: k.line, kind: 'info', ttl: 6 });
        }
        strange.held = spot.id;
        live.catchAt = null; live.still = 0; live.settle = null;
        if (e.data.homeSectorId !== sectorId || e.homeSectorId !== sectorId) {
          e.data.homeSectorId = sectorId;
          e.homeSectorId = sectorId;
          syncEntitySectorMembership(s.entityIndex, e);
        }
        if (!row) row = strange.rows[spot.id] = { s: 'out', sectorId, x: e.pos.x, z: e.pos.z };
        if (spot.kind === 'heartstone') this._pull(e, sectorId, k.linePull, k, dt, s, true);
      } else if (wasHeld && live.settle && now < live.settle) {
        this._relatch(live, ship); // a new body takes a tick to be something a line can hold
      } else if (wasHeld) {
        strange.held = null;
        live.settle = null;
        if (this._atBuyer(spot, e, sectorId)) live.catchAt = now + CATCH_S;
        else if (spot.kind === 'drum') this._light(live, k, strange, s, now);
      }
      if (row) { row.sectorId = sectorId; row.x = e.pos.x; row.z = e.pos.z; }
      if (live.catchAt != null) { this._catch(spot, live, strange, now, dt, s); return; }
      if (!row) { this._hold(e, spot.pos, REST_OMEGA, REST_MAX_ACCEL, dt, s); return; }
      if (spot.kind === 'seed') this._tickSeed(spot, live, k, held, sectorId, now, dt, s);
      else if (spot.kind === 'heartstone' && !held && !live.settle) this._pull(e, sectorId, k.freePull, k, dt, s, false);
    },
    /** The pilot has flown off. A heartstone does not wait: it gets to its gate and waits there. */
    _leave(spot, live, strange, sectorId) {
      const row = strange.rows[spot.id], e = live.entity;
      if (row) {
        const home = spot.kind === 'heartstone' ? heartstoneHome(sectorId) : null;
        let x = e.pos.x, z = e.pos.z;
        if (home) {
          const d = distXZ(home, e.pos), w = STRANGE_KINDS.heartstone.waitsFrom;
          if (d > w) { x = home.x + (x - home.x) / d * w; z = home.z + (z - home.z) / d * w; }
        }
        Object.assign(row, { sectorId, x, z });
      }
      if (strange.lit?.id === e.id) strange.lit = null;
      this._remove(spot);
    },
    _push(e, ax, az, dt, s, why) {
      const m = finite(e.physicsBody?.mass) || finite(e.mass) || 1;
      queuePhysicsImpulse(e, { x: ax * m * dt, z: az * m * dt }, { tick: s.tick, provenance: why });
    },
    _hold(e, at, omega, cap, dt, s, vx = 0, vz = 0) {
      let ax = omega * omega * (at.x - e.pos.x) + 2 * omega * (vx - finite(e.vel?.x));
      let az = omega * omega * (at.z - e.pos.z) + 2 * omega * (vz - finite(e.vel?.z));
      const a = Math.hypot(ax, az);
      if (a > cap) { ax *= cap / a; az *= cap / a; }
      this._push(e, ax, az, dt, s, 'strange_hold');
    },
    _pull(e, sectorId, accel, k, dt, s, onLine) {
      const home = heartstoneHome(sectorId);
      if (!home) return;
      const dx = home.x - e.pos.x, dz = home.z - e.pos.z, d = Math.hypot(dx, dz);
      if (!onLine && d < k.waitsFrom * 1.6) { // it waits by the gate, leaning
        const at = { x: home.x - dx / (d || 1) * k.waitsFrom, z: home.z - dz / (d || 1) * k.waitsFrom };
        this._hold(e, at, 2, accel, dt, s);
        return;
      }
      if (d < 1) return;
      const ux = dx / d, uz = dz / d;
      if (onLine) { this._push(e, ux * accel, uz * accel, dt, s, 'strange_pull'); return; }
      // Thrown fast it flies as thrown; slow, it turns and goes.
      const vx = finite(e.vel?.x), vz = finite(e.vel?.z);
      if (Math.hypot(vx, vz) > k.homeSpeed * 1.15) return;
      const ex = ux * k.homeSpeed - vx, ez = uz * k.homeSpeed - vz, err = Math.hypot(ex, ez);
      if (err < 0.5) return;
      const a = Math.min(accel, err / Math.max(dt, 1e-3));
      this._push(e, ex / err * a, ez / err * a, dt, s, 'strange_pull');
    },
    _light(live, k, strange, s, now) {
      if (now < strange.deafUntil) return; // nobody falls for the next one yet, so it stays dark and stays a drum
      const e = live.entity;
      e.data.strangeLit = true;
      strange.lit = { id: e.id, until: now + k.litS };
      this.bus?.emit?.('audio:cue', { id: 'sfx_bomb_thermite_ignite', position: { x: e.pos.x, z: e.pos.z }, gain: 0.9 });
      strange.deafUntil = now + k.litS + k.deafS;
      tickTowedLurePursuits(s, s.player.tether, strange.lit);
    },
    _burnOut(strange, s, now) {
      const spot = STRANGE_SPOTS.find((row) => this._body(row.id)?.entity.id === strange.lit.id);
      const e = spot && this._body(spot.id).entity;
      strange.lit = null;
      if (e) e.data.strangeLit = false;
      tickTowedLurePursuits(s, s.player.tether, strange.lit); // every gun gets its own fight back
      if (spot) this._gone(spot, strange, now);
    },
    _loose(live) {
      if (live.keep) unballastStakedBody(live.entity, live.keep);
      live.keep = null; live.root = null; live.grip = null; live.still = 0;
      live.entity.data.strangeRooted = false;
    },
    _tickSeed(spot, live, k, held, sectorId, now, dt, s) {
      const e = live.entity;
      if (live.root) {
        const host = live.grip && s.entities.get(live.grip.id);
        if (now >= live.root.until || (live.grip && (!host || host.alive === false || host !== live.grip.entity))) {
          this._loose(live);
          live.tired = true; // it takes hold again only once somebody has moved it
          this.bus?.emit?.('audio:cue', { id: 'sfx_undock_release', position: { x: e.pos.x, z: e.pos.z }, gain: 0.5 });
          return;
        }
        this._hold(e, host ? gripPoint(live.grip, host) : live.root, HOLD_OMEGA, HOLD_MAX_ACCEL, dt, s, finite(host?.vel?.x), finite(host?.vel?.z));
        return;
      }
      if (held) { live.grip = null; live.tired = false; return; }
      if (live.tired) return;
      if (strangeMouths(sectorId).some((m) => distXZ(m, e.pos) < k.clearOf)) { live.still = 0; live.grip = null; return; }
      if (!live.grip) live.grip = this._feelForHull(e, k, s);
      const host = live.grip && s.entities.get(live.grip.id);
      if (host && host === live.grip.entity && host.alive !== false) {
        this._hold(e, gripPoint(live.grip, host), 8, 900, dt, s, finite(host.vel?.x), finite(host.vel?.z));
        live.still += dt;
      } else {
        live.grip = null;
        live.still = Math.hypot(finite(e.vel?.x), finite(e.vel?.z)) < k.stillSpeed ? live.still + dt : 0;
      }
      if (live.still < k.rootAfterS) return;
      for (const other of this._live.values()) if (other !== live && other.root) this._loose(other); // one post at a time
      live.root = { x: e.pos.x, z: e.pos.z, until: now + k.holdS };
      live.keep = ballastStakedBody(e);
      e.data.strangeRooted = true;
      this.bus?.emit?.('audio:cue', { id: 'sfx_hitch_latch', position: { x: e.pos.x, z: e.pos.z }, gain: 0.8 });
    },
    /** A big hull it has come to rest against: a freighter, a wreck, a rock. Never the pilot's own. */
    _feelForHull(e, k, s) {
      for (const h of s.entityList || []) {
        if (!h || h === e || h.alive === false || !h.pos || !(h.radius >= k.hostRadius) || h.id === s.playerId || h.data?.isGate) continue;
        if (h.type !== 'ship' && h.type !== 'wreck' && h.type !== 'asteroid') continue;
        if (distXZ(h.pos, e.pos) > h.radius + e.radius + k.gripGap) continue;
        if (Math.hypot(finite(h.vel?.x) - finite(e.vel?.x), finite(h.vel?.z) - finite(e.vel?.z)) > k.gripSpeed) continue;
        const c = Math.cos(finite(h.rot)), n = Math.sin(finite(h.rot)), dx = e.pos.x - h.pos.x, dz = e.pos.z - h.pos.z;
        return { id: h.id, entity: h, x: dx * c + dz * n, z: -dx * n + dz * c };
      }
      return null;
    },
    _atBuyer(spot, e, sectorId) {
      const at = strangeBuyerPos(spot.kind);
      if (!at || at.sectorId !== sectorId) return false;
      const buyer = STRANGE_KINDS[spot.kind].buyer;
      let r = 90;
      for (const st of this.state.entityList || []) if (st.type === 'station' && st.data?.stationId === buyer) { r = finite(st.radius) || r; break; }
      return distXZ(at, e.pos) < r + STRANGE_BUY_WU;
    },
    _catch(spot, live, strange, now, dt, s) {
      const e = live.entity, k = STRANGE_KINDS[spot.kind];
      if (now < live.catchAt) {
        const at = strangeBuyerPos(spot.kind), d = distXZ(at, e.pos) || 1;
        this._hold(e, e.pos, 4, 400, dt, s, (at.x - e.pos.x) / d * 90, (at.z - e.pos.z) / d * 90);
        return;
      }
      this.bus?.emit?.('economy:grantCredits', { amount: k.payCr, reason: `strange:${spot.kind}` });
      this.bus?.emit?.('toast', { text: `${k.sold}. +${k.payCr} cr`, kind: 'good', ttl: 4 });
      this._gone(spot, strange, now);
    },
  };
}

function gripPoint(grip, host) {
  const c = Math.cos(finite(host.rot)), n = Math.sin(finite(host.rot));
  return { x: host.pos.x + grip.x * c - grip.z * n, z: host.pos.z + grip.x * n + grip.z * c };
}

export const strangeCargo = createStrangeCargo();
