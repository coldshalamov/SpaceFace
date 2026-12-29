// Sker's impound guard tries to take Lot 31 back. Only a Corsair called by
// the pilot's deliberate second pulse knows this frequency or this load.
import { playerTetherLink } from './attachments.js';
import { pitchedVolleyLineOfSight } from './lineOfSight.js';
import { isSurrenderedContact } from './contactClassifier.js';
import { canFightInPassage } from '../world/passageActivity.js';

const claims = new WeakMap();

export function guardBondedLot(state, pilot, load, guard, post) {
  claims.set(state, {
    room: state.world.activeSector, pilot, load, guard, post, start: state.simTime, next: 0,
    door: { x: guard.pos.x, z: guard.pos.z },
    pilotLife: pilot.occupantGeneration, loadLife: load.occupantGeneration, guardLife: guard.occupantGeneration,
  });
}

// The guard covers the one opening in the gantry and uses its tug instead
// of shooting while the claim is live. The ordinary helm flies the approach.
export function bondedGuardPost(state, actor, out) {
  const c = claims.get(state);
  if (!c || actor !== c.guard || actor.occupantGeneration !== c.guardLife || c.room !== state.world.activeSector) return false;
  out.x = c.post.x;
  out.z = c.post.z;
  return true;
}

function valid(state, e, life) {
  return e.alive && e.pos && state.entities.get(e.id) === e && e.occupantGeneration === life;
}

function announce(bus, text) {
  bus.emit('toast', { kind: 'stunt', channel: 'stunt', ttl: 2.6, text });
}

// Run alongside the attachment service. All the motion comes from the
// two ordinary springs. Cutting your line leaves the guard holding the prize.
export function stepBondedClaim(owner) {
  const { state, bus } = owner;
  const c = claims.get(state);
  if (!c) return;
  const { guard, pilot, load, line } = c;
  const now = state.simTime;
  const lines = owner.kernel?.attachments;
  function end(text) {
    claims.delete(state);
    if (line && line.state === 'active' && lines?.get(line.id) === line) {
      const released = lines.cut(line.id, guard.id, 'impound_released');
      if (text && released?.ok) {
        announce(bus, text);
        // Back out through the same opening. Chasing a diving tug
        // immediately would drive a level ship into the shutter.
        c.post = c.door;
        c.depart = now + 2.6;
        c.line = null;
        claims.set(state, c);
      }
    }
  }
  if (!canFightInPassage(state) || c.room !== state.world.activeSector || now < c.start
      || state.playerId !== pilot.id || !valid(state, pilot, c.pilotLife) || pilot.flags?.docked
      || !valid(state, guard, c.guardLife) || guard.flags?.docked || guard.team === pilot.team || isSurrenderedContact(guard)
      || !valid(state, load, c.loadLife) || load.data?._salvaged || load.data?.missionId
      || load.data?.oneOffId !== 'vault_sker_haven_load' || load.data?.physicalCustodyOnly) return end();
  if (c.depart) {
    if (now >= c.depart || Math.hypot(guard.pos.x - c.door.x, guard.pos.z - c.door.z) < 47) end();
    return;
  }
  if (!line) {
    const tow = playerTetherLink(state);
    if (!tow || tow.targetId !== load.id || tow.targetGeneration !== c.loadLife || now - c.start > 15) return end();
    if (now - c.start < 3) return;
  } else {
    if (line.state !== 'active' || lines?.get(line.id) !== line) return end();
    if (now >= c.until) return end('Corsair let go');
    if (Math.abs(load.pos.y || 0) >= 32) return end('Freight slipped free');
  }
  if (now < c.next) return;
  c.next = now + 0.09;
  const distance = Math.hypot(guard.pos.x - load.pos.x, guard.pos.z - load.pos.z);
  const clear = distance <= (line ? 240 : 176) && pitchedVolleyLineOfSight(
    state, guard, load.pos, [load.id, pilot.id], [{ from: guard.pos, to: load.pos, radius: 1.5 }]);
  if (line) {
    if (!clear) {
      if (++c.blocked >= 2) return end('Broke their line');
      return;
    }
    c.blocked = 0;
    if (line.restLength > 45) lines.reel(line.id, -3.3, 45);
  } else if (clear && Math.abs(load.pos.y || 0) < 26 && lines) {
    const result = lines.create({ defId: 'tether_standard', controlMode: 'bonded_lot',
      ownerId: guard.id, targetId: load.id, sourceWorld: guard.pos, targetWorld: load.pos });
    if (!result?.ok) return end();
    c.line = result.attachment;
    c.blocked = 0;
    c.until = now + 6;
    announce(bus, 'Corsair hooked cargo');
  }
}
