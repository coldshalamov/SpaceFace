// A stock Hornet at Corsair Wing. Aim and fire with the pointer, right drag
// to catch an ace and left drag to throw it down the lane between the posts.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmAcePressFight.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { SIM_DT } from '../../src/core/clock.js';
import { isFloorLawBody } from '../../src/data/arenaFloorLaw.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { telekinesisBoxCatches, telekinesisEligible, telekinesisDeltaV, telekinesisLevelFor } from '../../src/data/telekinesis.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';

const wave = 10;
const isAce = e => e?.data?.swarmBossWing === 'corsair_wing' && e.data.swarmBossWingWave === wave
  && e.data.lootTableId === 'corsair_raider';
const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
const life = e => Math.ceil(e.hull + (e.armorHp || 0) + (e.shield || 0));
// Leave the ace plenty of hull to travel on. A centered throw into the start
// press can spend the crumple cap. Leave room for normal armor and regeneration.
const softenedForPress = e => life(e) <= 125;
const half = 16;
// The Corsair's flat blade reaches the minimum keel depth in buildKeelColliderDesc.
const keelRadius = 6;

// A straight line through the center can still clip a post. Project the
// nearest inside corner onto the normal to the flight through the throat.
export function throwLine(state, ace, throat, box, screened, approach) {
  const x = throat.pos.x - ace.pos.x, z = throat.pos.z - ace.pos.z, gap = Math.hypot(x, z);
  if (gap < 55 || gap > 310) return;
  const dx = x / gap, dz = z / gap;
  const margin = throat.halfX * Math.abs(dz) - throat.halfZ * Math.abs(dx);
  if (margin < ace.radius + 2) return;
  const budget = telekinesisDeltaV(telekinesisLevelFor(state), [box], ace);
  const across = ace.vel.x * dz - ace.vel.z * dx;
  const forward = ace.vel.x * dx + ace.vel.z * dz;
  let side = across / budget;
  if (Math.abs(side) >= 1) return;
  // A tumbling ship loses its inbound speed along the drag direction
  // (tumbleStates._cancelInboundVelocity).
  // Find the smaller correction that cancels the sideways drift after
  // that extra push. A ship already moving with the drag keeps its lead.
  const push = c => budget - Math.min(0, forward * Math.sqrt(1 - c * c) - across * c);
  if (push(side) > budget) {
    let low = 0, high = 1;
    for (let i = 0; i < 24; i++) {
      const fraction = (low + high) / 2;
      if (fraction * push(side * fraction) < budget) low = fraction;
      else high = fraction;
    }
    side *= (low + high) / 2;
  }
  const along = Math.sqrt(1 - side * side);
  const speed = along * push(side) + forward;
  if (speed < 65 || speed > 217 || gap / speed > 2.1) return;
  // A salvo spends its own impulse cancelling drift. Applying the single
  // throw's correction again sends the ace into the near column.
  let salvo = false, companion;
  for (const e of state.entityList) {
    if (e === ace || e._haul || !e.alive || !e.pos) continue;
    const hull = e.type === 'ship' || e.type === 'drone';
    const eligible = telekinesisEligible(e, state.playerId);
    if (eligible && telekinesisBoxCatches(box, e)) {
      salvo = true;
      if (hull || e.type === 'wreck') companion ??= e;
      continue;
    }
    // The two mouse drags take three steps before the release edge.
    if (approach?.solo && eligible && (hull || e.type === 'wreck') && e.vel) {
      const pos = { x: e.pos.x + e.vel.x * 3 * SIM_DT, z: e.pos.z + e.vel.z * 3 * SIM_DT };
      if (telekinesisBoxCatches(box, { pos, radius: e.radius })) companion ??= e;
    }
    // Shooting an escort can leave its wreck directly in the throw. The
    // Corsair's keel clears a settled plate, but can touch one still aloft.
    const wreck = e.type === 'wreck' && approach?.physics && isFloorLawBody(e);
    if ((!hull && !wreck) || e.collides === false || e.physicsBody === false) continue;
    const px = e.pos.x - ace.pos.x, pz = e.pos.z - ace.pos.z;
    const vx = dx * speed - (e.vel?.x ?? 0), vz = dz * speed - (e.vel?.z ?? 0);
    const t = Math.min(gap / speed, (px * vx + pz * vz) / (vx * vx + vz * vz || 1));
    if (t > 0 && Math.hypot(px - vx * t, pz - vz * t) < ace.radius + e.radius) {
      if (wreck) {
        const flight = gap / speed;
        const end = { x: ace.pos.x + vx * flight, z: ace.pos.z + vz * flight,
          y: -(e.vel?.y ?? 0) * flight };
        if (!approach.physics.sweepFloorBody({}, e, ace.pos, end, keelRadius)) continue;
      }
      screened?.(e, t);
      return;
    }
  }
  // A paired cast is still a valid salvo. Save the eight-second charge
  // for one hull when feeding the press so the two cannot hit each other.
  if (approach?.solo && companion) {
    screened?.(companion, 0);
    return;
  }
  return salvo ? throat.pos : { x: ace.pos.x + gap * (dx * along - dz * side),
    z: ace.pos.z + gap * (dz * along + dx * side) };
}

async function play() {
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, seed: 73311, wave });
  const { state, bus, pilot, aimAt, send, step } = h;
  try {
    const arena = h.sim.registry.get('survivalArena');
    const ram = arena._toys.find(t => t.id === 'foundry_start_press_ram');
    assert.ok(ram?.usable && ram.trap, 'the opening press must be working');
    const { anvil } = ram;
    const throat = activeFoundryHall(state).presses.find(p => p.id === ram.pressId);
    assert.ok(throat?.halfX && throat.halfZ && throat.yaw % 2 === 0);
    const approach = { solo: true, physics: h.sim.helpers.combatPhysics };
    assert.ok(approach.physics?.sweepFloorBody, 'Missing loose-body collision query');
    const boxAt = ({ x, z }) => ({ x0: x - half, z0: z - half, x1: x + half, z1: z + half });
    const start = state.tick, age = () => state.tick - start;
    const body = id => state.entities.get(id);
    const at = e => [e.id, Math.round(e.pos.x - anvil.x), Math.round(e.pos.z - anvil.z),
      Math.round(e.vel.x), Math.round(e.vel.z), life(e)];
    const dist = e => distance(e.pos, pilot.pos);
    const row = { wave, shots: 0, kills: 0, casts: [], bites: [], lost: [], rewards: [], bonus: [] };
    const mouse = (button, down, pos) => {
      const cursorWorld = aimAt(pos);
      send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld });
    };
    const drag = (button, a, b) => {
      mouse(button, true, a);
      step();
      mouse(button, false, b);
      step();
    };
    let target, fired = false;
    let released;
    const seen = new Set();
    const softened = new Set();
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id && !e.detonation) row.shots++; });
    bus.on('physics:impact', e => {
      if (!released || !row.casts.length) return;
      const id = e.aId === released.id ? e.bId : e.bId === released.id ? e.aId : null;
      if (id == null) return;
      const other = body(id), cast = row.casts.at(-1);
      if (cast.impacts?.length >= 4) return;
      (cast.impacts ??= []).push([age(), id, other?.data?.foundryHallPieceId ?? other?.type,
        Math.round(e.preSolveClosingSpeed)]);
    });
    bus.on('combat:crushed', e => {
      if (isAce(body(e.entityId))) row.bites.push({ tick: age(), id: e.entityId,
        owner: e.attackerId, lethal: e.lethal, speed: e.speed, damage: e.damage, press: e.machineId });
    });
    bus.on('combat:rewardPaid', e => {
      if (e.playerId === pilot.id && isAce(body(e.victimId))) row.rewards.push([age(), e.victimId, e.xp]);
    });
    bus.on('entity:killed', e => {
      const foe = body(e.id);
      if (!isAce(foe)) return;
      row.lost.push([age(), e.id, e.cause, e.provenance?.kind]);
      if (e.cause === 'crusher' && e.provenance?.kind === 'crusher_jaws' && e.killerId === pilot.id
        && e.id === released?.id && foe.occupantGeneration === released.gen) {
        row.pressed = { tick: age(), id: e.id, press: e.provenance.id };
      }
    });
    bus.on('run:awarded', e => {
      if (e.reason === 'kill') row.kills++;
      if (e.reason === 'swarm:flourish') row.bonus.push(e.credits);
    });
    bus.on('swarm:roundFacts', e => { if (e.wave === wave) row.ledger = !!e.facts.module.pressedAce; });

    const flank = passAcross(h);
    const throughClear = process.argv.includes('--clear');
    const limit = Number(process.argv.find(a => a.startsWith('--ticks='))?.split('=')[1]) || (throughClear ? 7200 : 1950);
    while (pilot.alive && age() < limit && state.run.phase === 'active') {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => dist(a) - dist(b));
      const wing = foes.filter(isAce);
      for (const ace of wing) seen.add(ace.id);
      if (age() % 75 === 1) (row.samples ??= []).push([age(), at(pilot), target?.id, ...wing.map(at)]);
      if (row.pressed && !throughClear) break;
      const damaged = wing.filter(softenedForPress);
      for (const ace of damaged) if (!softened.has(ace.id)) {
        softened.add(ace.id);
        (row.wounded ??= []).push([age(), ...at(ace)]);
      }
      const now = state.player.telekinesis;
      const ready = !row.pressed && age() > 180 && (now?.readyAt ?? 0) <= state.simTime;
      let crossing;
      const ace = ready && damaged.find(e => throwLine(state, e, throat, boxAt(e.pos), (other, t) => {
        const blocked = row.screened ??= [];
        const last = blocked.at(-1);
        if (last?.ace === e.id && last.by === other.id) last.until = age();
        else if (blocked.length < 12) blocked.push({ tick: age(), ace: e.id, by: other.id,
          crossing: at(other), type: other.type, eta: Math.round(t * 60) });
        if (!isAce(other) && foes.includes(other)) crossing ??= other;
      }, approach));
      if (ace && !fired) {
        const box = boxAt(ace.pos);
        const cast = { tick: age(), from: at(ace), pilot: at(pilot) };
        drag(2, { x: box.x0, z: box.z0 }, { x: box.x1, z: box.z1 });
        const from = { ...ace.pos };
        mouse(0, true, from);
        step();
        cast.release = at(ace);
        const aim = throwLine(state, ace, throat, box) || anvil;
        mouse(0, false, aim);
        step();
        cast.out = at(ace);
        const lastCast = state.player.telekinesis?.lastCast;
        if (lastCast?.tick > start + cast.tick) cast.ids = lastCast.ids;
        cast.to = [Math.round(aim.x - anvil.x), Math.round(aim.z - anvil.z)];
        row.casts.push(cast);
        if (cast.ids?.includes(ace.id)) {
          released = { id: ace.id, gen: ace.occupantGeneration };
          // Follow the throw. Firing into a coasting target could steal the kill.
          for (let i = 0; i < 170 && age() < limit && pilot.alive && ace.alive
              && ace.occupantGeneration === released.gen && state.run.phase === 'active'; i++) {
            const d = distance(ace.pos, anvil);
            cast.nearest = Math.min(cast.nearest ?? Infinity, Math.round(d));
            if (cast.nearest < ram.anvilRadius && d > ram.anvilRadius) break;
            step();
          }
          cast.end = at(ace);
          if (!row.pressed) released = null;
        }
        continue;
      }
      // Fire on an escort crossing the press lane before spending the throw.
      if (!ace && crossing) target = crossing;
      // After the press kill there is no reason to keep a wounded ace
      // alive or to chase it past a closer wingman for the whole fight.
      if (row.pressed) target = wing[0] ?? foes[0];
      else if (!target?.alive || (isAce(target) && softenedForPress(target))) target = null;
      target ??= wing.find(e => !softenedForPress(e)) ?? foes.find(e => !isAce(e));
      const aim = target ? gunLead(h, target) : anvil;
      const loaded = !row.pressed && target && isAce(target) && life(target) <= 164 && state.entityList.some(e =>
        e.alive && e.type === 'projectile' && e.ownerId === pilot.id);
      const fire = !!target && !ace && !loaded;
      if (fire !== fired) {
        mouse(0, fire, aim);
        fired = fire;
      } else aimAt(aim);
      if (row.pressed && target && age() % 6 === 0) flank(target, age() % 360 < 180 ? 1 : -1);
      step();
    }
    Object.assign(row, { ticks: age(), phase: state.run.phase, alive: pilot.alive,
      wing: [...seen], pilot: at(pilot), target: target?.alive ? at(target) : null });
    try {
      assert.equal(seen.size, 5);
      assert.ok(row.pressed && row.pressed.press === ram.id, 'No pilot-owned press kill on the thrown ace');
      assert.ok(row.bites.some(b => b.id === row.pressed.id && b.tick === row.pressed.tick
        && b.lethal && b.owner === pilot.id), 'Missing the lethal press impact');
      assert.equal(row.rewards.filter(([tick, id, xp]) => tick === row.pressed.tick
        && id === row.pressed.id && xp > 0).length, 1);
      if (throughClear) {
        assert.equal(row.phase, 'cleanup');
        assert.equal(row.ledger, true);
        assert.deepEqual(row.bonus, [50]);
      }
    } catch (err) {
      row.failure = err.message.split('\n')[0];
      throw err;
    } finally {
      const line = ['R10', row.failure ?? 'Put a thrown ace through the opening press',
        Math.round(row.ticks / 6) / 10 + 's', row.shots + ' shots', softened.size + ' wounded',
        row.casts.length + (row.casts.length === 1 ? ' throw' : ' throws'),
        row.bites.length + (row.bites.length === 1 ? ' press hit' : ' press hits')];
      if (row.bonus.length) line.push('+' + row.bonus[0] + ' Scrap');
      console.log(JSON.stringify({ summary: line.join(' · '), ...row }));
    }
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await play();
