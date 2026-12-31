// SIM-HELD-BODY-BLOCKS — what you hold is a shield.
//
// A body the pilot holds (on the Rope, in a Telekinesis orbit, or pinned by the Pin) stands
// between hostile fire and the pilot: it publishes a disc surface of its own radius in
// `state.heldShields`, a third mirror of the one shield query
// (src/combat/pylonShieldQuery.js), so every attack path that already respects a panel
// respects the held body with no new geometry. The surface's owner is the pilot, so the
// pilot's own and friendly shots pass it and hostile fire is stopped, by the unchanged
// relation rule. Each tick the summed intercepted damage is dealt back to the held body
// through the damage router as one packet per original shooter, so the hull chips and, when
// spent, the body dies through the ordinary death and fracture path.
//
// A haul with ships aboard already stops shots by its own colliders, so a body whose `_haul`
// is 'core' or 'aboard' is never listed here: two owners of one shield would stop a shot
// twice. A body is listed only while alive and at least half the pilot ship's mass, which
// keeps chaff and debris from making the pilot immune. A Swarm ship's ballast is left out of that,
// so a Hitch can still hide behind a Wasp. Runtime only, never saved, like
// state.shieldBells; this system is the mirror's only writer.

import { occupantGenerationOf } from '../core/entity.js';
import { isHeldBody } from '../combat/heldBodyGrip.js';
import { makePanel, writePanel, sweptPanelBounds } from '../combat/pylonShieldGeometry.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { PYLON_STATES } from '../data/shieldPylons.js';

export const HELD_SHIELD_MIRROR_KEY = 'heldShields';
const POOL = 1e9;

function mirrorOf(state) {
  let m = state[HELD_SHIELD_MIRROR_KEY];
  if (m && m.schemaVersion === 1) return m;
  m = { schemaVersion: 1, bells: [], blocking: 0 };
  state[HELD_SHIELD_MIRROR_KEY] = m;
  return m;
}

function bodyMass(entity) {
  const m = Number(entity.physicsBody?.mass ?? entity.mass);
  return Number.isFinite(m) ? m : 0;
}

export const heldShield = {
  name: 'heldShield',

  init(ctx) {
    for (const off of this._subs || []) { if (typeof off === 'function') off(); }
    this._subs = [];
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._pinned = new Map();
    if (this.bus && typeof this.bus.on === 'function') {
      const clear = () => this._pinned.clear();
      this._subs = [
        this.bus.on('massSeed:staked', p => {
          if (p && p.targetId != null) {
            this._pinned.set(p.targetId, { id: p.targetId, generation: p.targetGeneration ?? null });
          }
        }),
        this.bus.on('massSeed:stakeReleased', p => {
          if (p && p.targetId != null) this._pinned.delete(p.targetId);
        }),
        this.bus.on('game:new', clear),
        this.bus.on('sector:exit', clear),
        this.bus.on('save:loaded', clear),
        this.bus.on('player:death', clear),
      ];
    }
  },

  destroy() {
    for (const off of this._subs || []) { if (typeof off === 'function') off(); }
    this._subs = [];
    this._pinned = new Map();
  },

  hasWork(state) {
    const mirror = state[HELD_SHIELD_MIRROR_KEY];
    // The first tick owns mirror creation and the last one must retire any panels.
    return mirror?.schemaVersion !== 1 || mirror.bells.length > 0 || mirror.blocking !== 0
      || this._pinned.size > 0 || !!state.player?.tether?.active || !!state.player?.telekinesis?.orbit?.length;
  },

  update(dt, state) {
    if (state.mode !== 'flight') return;
    const pilot = state.entities?.get(state.playerId);
    if (!pilot || pilot.alive === false) return;
    const { mass: fitted = 1, ballastMass = 0 } = pilot.data?.derived || {};
    const floor = 0.5 * (Number(pilot.mass) || 0) * (1 - ballastMass / fitted);
    if (!(floor > 0)) return;
    const wanted = new Map();
    const consider = entity => {
      if (!entity || entity.alive === false || entity._haul === 'core' || entity._haul === 'aboard') return;
      if (!(bodyMass(entity) >= floor)) return;
      wanted.set(entity.id, entity);
    };
    const tether = state.player?.tether;
    if (tether?.active && tether.targetId != null) {
      const target = state.entities.get(tether.targetId);
      if (isHeldBody(state, target)) consider(target);
    }
    const orbit = state.player?.telekinesis?.orbit;
    if (Array.isArray(orbit)) {
      for (const slot of orbit) {
        if (slot && slot.id != null) consider(state.entities.get(slot.id));
      }
    }
    if (this._pinned.size) {
      for (const [id, pin] of this._pinned) {
        const entity = state.entities.get(id);
        if (!entity || entity.alive === false
          || (pin.generation != null && occupantGenerationOf(entity) !== pin.generation)) {
          this._pinned.delete(id);
          continue;
        }
        consider(entity);
      }
    }

    const mirror = mirrorOf(state);
    const bells = mirror.bells;
    for (let i = bells.length - 1; i >= 0; i--) {
      if (!wanted.has(bells[i].bellId)) bells.splice(i, 1);
    }
    for (const [id, entity] of wanted) {
      let surface = null;
      for (const s of bells) if (s.bellId === id) { surface = s; break; }
      if (!surface) {
        surface = {
          id: `held_${id}`, bellId: id, ownerId: state.playerId,
          state: PYLON_STATES.ACTIVE, energy: POOL, capacity: POOL, pending: 0,
          a: { id, life: occupantGenerationOf(entity) }, b: null,
          panel: null, prevPanel: null, moving: false, bounds: null,
          inbox: [],
        };
        surface.b = surface.a;
        bells.push(surface);
      }
      surface.ownerId = state.playerId;
      const x = entity.pos.x, z = entity.pos.z;
      const h = Number(entity.radius) || 6;
      if (!surface.panel) {
        surface.panel = makePanel(x, z, x, z, h);
        surface.prevPanel = makePanel(x, z, x, z, h);
        surface.moving = false;
      } else {
        const cur = surface.panel;
        writePanel(surface.prevPanel, cur.ax, cur.az, cur.bx, cur.bz, cur.h);
        writePanel(cur, x, z, x, z, h);
        surface.moving = Math.hypot(cur.ax - surface.prevPanel.ax, cur.az - surface.prevPanel.az) > 1e-6;
      }
      surface.bounds = sweptPanelBounds(surface.prevPanel, surface.panel, 0, surface.bounds);
      surface.a.id = id;
      surface.a.life = occupantGenerationOf(entity);
    }
    mirror.blocking = bells.length;

    // Drain each surface's inbox: one packet per original shooter, summed over the tick.
    const route = this.helpers?.routeCombatDamage;
    for (const surface of bells) {
      const inbox = surface.inbox;
      if (!inbox.length) continue;
      const body = state.entities.get(surface.bellId);
      const bySource = new Map();
      for (const rec of inbox) {
        const key = rec.sourceId != null ? rec.sourceId : state.playerId;
        let group = bySource.get(key);
        if (!group) { group = { damage: 0, kind: rec.kind, x: rec.x, z: rec.z }; bySource.set(key, group); }
        group.damage += rec.amount;
      }
      inbox.length = 0;
      surface.pending = 0;
      if (!body || body.alive === false || typeof route !== 'function') continue;
      for (const [attackerId, group] of bySource) {
        if (!(group.damage > 0)) continue;
        const packet = scalarHitToDamagePacket({
          damage: group.damage,
          damageType: group.kind === 'blast' ? 'explosive' : 'kinetic',
          pos: { x: group.x, z: group.z },
        });
        // A held rock or wreck is a legitimate target here even though the damage verb's
        // type allowlist refuses loose asteroids and wrecks for ordinary fire.
        packet.flags = { allowAnyTarget: true };
        route({ attackerId, targetId: body.id, packet, origin: { kind: 'held_shield', id: surface.bellId } });
      }
    }
  },
};
