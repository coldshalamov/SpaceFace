// A captive lends the pilot its gun, never its hull. The wave, AI, lock,
// damage and grapple owners all keep seeing the original hostile life.
import { playerTetherLink } from '../combat/attachments.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { isSwarmRun } from '../core/runState.js';
import { pilotHas } from '../data/pilotRecord.js';
import { isHostileToPlayer } from './scannerReadModel.js';

const RELEASE_S = 0.5;

function enemy(state, pilot, ship) {
  if (!ship?.alive || ship.type !== 'ship' || !ship.pos || ship === pilot || ship.team === pilot.team) return false;
  // A taken row deliberately has no hunt order. The row owner verifies its life.
  return (ship.team === 1 && ship.data?.lightRow && lightGrabOf(state)?.isHeld(ship.id))
    || isHostileToPlayer(ship, pilot.team, state);
}

function canTurn(state, pilot, ship) {
  return enemy(state, pilot, ship) && !ship.data?.boss && !ship.data?.missionTag
    && !ship.data?.nemesis && ship.data?.weapons?.length > 0;
}

// A rack's player lock, a deployable and a scripted attack never change hands.
function gunRange(w, def) {
  const tracking = w.tracking || def?.tracking || 'fixed';
  if (!def || (tracking !== 'fixed' && tracking !== 'auto_turret')
    || (w.continuous ?? def.continuous) || def.emergentPrimitive || def.coneHalfAngleDeg > 0) return 0;
  return w.range ?? def.range ?? 0;
}

function distance2(a, b) {
  return (a.pos.x - b.pos.x) ** 2 + (a.pos.z - b.pos.z) ** 2 + ((a.pos.y || 0) - (b.pos.y || 0)) ** 2;
}

export function turncoatGunInRange(e, w, def, target) {
  const range = gunRange(w, def);
  return range > 0 && target.alive !== false && distance2(e, target) <= range * range;
}

export function bindTurncoats(weapons, on) {
  const { state, registry } = weapons.ctx;
  const ships = new Map();
  let pilot, token, wave;

  function reset() {
    ships.clear();
    pilot = null;
  }

  function ready() {
    const next = state.run;
    if (!isSwarmRun(next) || next.phase !== 'active' || state.mode !== 'flight'
        || !pilotHas(state, 'evolution_turncoat')) return false;
    const owner = state.entities.get(state.playerId);
    if (!owner?.alive) return false;
    // A kill award replaces the run object, including while a final volley
    // is still in flight. Its token changes only on a genuine new run.
    if (pilot !== owner || token !== next.retireToken || wave !== next.wave) {
      ships.clear();
      pilot = owner;
      token = next.retireToken;
      wave = next.wave;
    }
    return true;
  }

  function claim(ship) {
    if (!canTurn(state, pilot, ship)) return;
    let held = ships.get(ship);
    if (!held || held.life !== ship.occupantGeneration) {
      held = { life: ship.occupantGeneration };
      ships.set(ship, held);
    }
    held.gripped = true;
    held.until = null;
    return held;
  }

  function rope() {
    const line = playerTetherLink(state);
    if (!line || (line.defId !== 'tether_standard' && line.defId !== 'attachment_massline')
        || (line.ownerGeneration != null && line.ownerGeneration !== pilot.occupantGeneration)) return;
    const ship = state.entities.get(line.targetId);
    if (line.targetGeneration != null && line.targetGeneration !== ship?.occupantGeneration) return;
    const held = claim(ship);
    if (held) held.line = line.id;
  }

  function box() {
    if (state.player?.telekinesis?.phase === 'aim') registry?.get?.('telekinesis')?.forEachBoxedShip?.(claim);
  }

  // A complete grab and throw may arrive in one input packet. These receipts
  // run while both ends still name the actual occupants, before the cast clears.
  on('telekinesis:cast', () => { if (ready()) box(); });
  on('tether:latched', () => { if (ready()) rope(); });
  // A cut lands after weapons in the flight step. Start the grace clock
  // on the actual break so a ready shot at exactly half a second is theirs.
  on('tether:broken', event => {
    if (!ships.size || event?.ownerId !== state.playerId) return;
    const held = ships.get(state.entities.get(event.targetId));
    if (held && held.line === event.attachmentId && held.life === event.targetGeneration) {
      held.until ??= state.simTime + RELEASE_S;
    }
  });
  for (const edge of ['run:ended', 'run:started', 'game:newGame', 'player:death', 'save:loaded']) on(edge, reset);

  function update() {
    if (!ready()) {
      if (pilot) reset();
      return null;
    }
    for (const held of ships.values()) held.gripped = false;
    rope();
    box();
    for (const [ship, held] of ships) {
      if (!held.gripped) held.until ??= state.simTime + RELEASE_S;
      if (ship.occupantGeneration !== held.life || state.entities.get(ship.id) !== ship
          || !canTurn(state, pilot, ship)
          || (!held.gripped && state.simTime + 1e-9 >= held.until)) ships.delete(ship);
    }
    return ships.size ? ships : null;
  }

  function fire(ship, dt) {
    let radius = 0;
    // A fixed gun needs a target only when it can shoot. Turret cradles
    // still need their bearing between discharges to track the next shot.
    for (const w of ship.data.weapons) {
      if (!w) continue;
      const def = weapons._byId.get(w.defId);
      if (w._cooldown > 1e-9 && w.facing !== 'turret' && (w.tracking || def?.tracking) !== 'auto_turret') continue;
      radius = Math.max(radius, gunRange(w, def));
    }
    if (!(radius > 0)) return;
    const { x, z } = ship.pos;
    let target = lightGrabOf(state)?.nearestHostile(x, z, radius);
    if (target && distance2(ship, target) > radius * radius) target = null;
    let best = target ? distance2(ship, target) : radius * radius;
    for (const other of entityIndexLane(state, 'ships') || state.entityList) {
      if (other.type !== 'ship' || !other.pos || ships.has(other)) continue;
      const d = distance2(ship, other);
      if (d > best || (d === best && target) || !enemy(state, pilot, other)) continue;
      best = d;
      target = other;
    }
    // No target still owns the trigger. Never fall through to the old aim at the pilot.
    weapons._serviceShip(ship, !!target, false, dt, state, null, target);
  }

  return { update, fire };
}

export function claimTurncoatShot(shot, e, pilot) {
  // Core stamps attackSource on publication. The original muzzle can face
  // back through its own ship, so retain its life separately for the sweep.
  shot.data.turncoatEmitter = { id: e.id, life: e.occupantGeneration };
  shot.data.ownerId = shot.ownerId = pilot.id;
  shot.team = pilot.team;
  shot.factionId = pilot.factionId;
}
