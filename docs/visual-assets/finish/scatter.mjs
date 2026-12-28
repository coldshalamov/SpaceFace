// node --max-old-space-size=298 docs/visual-assets/finish/scatter.mjs [--json] [--seed=7722] [--radius=110] [--fan=12]
// Radius and fan move the chips only. Try --fan=24 for an off-axis miss or --radius=190 outside Shove.
// Focused lab. We stage existing pieces before native sync and inject one action edge.
// No natural explosion, gun, live input, tether, reward or presentation is under test.
import assert from 'node:assert/strict';
import { createSimulation } from '../../../src/core/sim.js';
import { physics } from '../../../src/core/physics.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../../../src/sim/schedule.js';
import { fields } from '../../../src/systems/fields.js';
import { actions } from '../../../src/systems/actions.js';
import { combat } from '../../../src/systems/combat.js';
import { collisionConsequences } from '../../../src/systems/collisionConsequences.js';
import { tumbleStates } from '../../../src/systems/tumbleStates.js';
import { spawnCollisionTearOff } from '../../../src/systems/hullFracture.js';

const opts = { seed: 7722, radius: 110, fan: 12 };
const args = process.argv.slice(2);
for (const arg of args) {
  if (arg === '--json') continue;
  const match = /^--(seed|radius|fan)=(\d+)$/.exec(arg);
  assert.ok(match, 'Expected --json, --seed=N, --radius=N or --fan=N');
  opts[match[1]] = Number(match[2]);
}
assert.ok(opts.seed > 0 && opts.seed <= 0xffffffff && opts.radius >= 70 && opts.radius <= 195
  && opts.fan >= 12 && opts.fan <= 75, 'Use seed 1..4294967295, chip radius 70..195 WU, fan half-angle 12..75 degrees');
const owners = [actions, tumbleStates, collisionConsequences, fields, physics, combat];
const order = ids => ids.map(id => owners.find(o => o.name === id)).filter(Boolean);
const systems = order(PRODUCTION_INIT_ORDER), updateOrder = order(PRODUCTION_UPDATE_ORDER);
assert.equal(systems.length, owners.length);
assert.equal(updateOrder.length, owners.length);
const vector = (degrees, length) => ({ x: length * Math.cos(degrees * Math.PI / 180),
  z: length * Math.sin(degrees * Math.PI / 180) });
const round = x => Number.isFinite(x) ? +x.toFixed(3) : null;
const life = (id, generation) => id + '/' + generation;
const key = e => life(e.id, e.occupantGeneration);
const peak = () => Math.ceil(process.resourceUsage().maxRSS / 1024);

// Re-stage the final free coast in a new world. Do not copy provenance, field,
// damage, commands or attachment data. Confirm actual native closing, never assume it.
const tolerance = 0.05; // WU/s absolute comparison tolerance, not a game rule
const motion = (e,tick) => e && ({tick, vx:e.vel.x, vz:e.vel.z, speed:Math.hypot(e.vel.x,e.vel.z), spin:e.angVel});
const pose = (e,tick) => e && ({...motion(e,tick), x:e.pos.x, z:e.pos.z, rot:e.rot});
async function trial(mode, reference = null) {
  const sim = createSimulation({seed: opts.seed, systems, updateOrder});
  const {state, bus, registry} = sim, native = registry.get('physics');
  try {
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_helios_prime';
    state.input.actions = {};
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const ship = (pos, team, mass) => sim.spawn({ type:'ship', team, pos, vel:vector(0,0),
      mass, radius:10, hull:500, hullMax:500, shield:0, armorHp:0, collides:true,
      data:{combatProfileId:'combat_profile_standard_ship'} });
    const pilot = ship(vector(0,0), 0, 28);
    state.playerId = pilot.id;
    const donor = sim.spawn({ type:'wreck', pos:vector(180,500), vel:vector(0,0),
      mass:120, radius:16, collides:true, hull:100, hullMax:100,
      physicsBody:{shape:'capsule',dynamic:true,mass:120,radius:16}, data:{} });
    const pieces = spawnCollisionTearOff(sim, { victimId:donor.id, pos:donor.pos, vel:donor.vel,
      radius:donor.radius, mass:donor.mass, normal:{x:1,z:0}, closingSpeed:50, tick:state.tick,
      count:3, pieceCap:3, dyingHullRupture:true });
    assert.equal(pieces?.length, 3, 'Could not mint the staged three-slab fixture');
    const live = new Map();
    const rows = pieces.map((chip, i) => {
      const angle = (i-1)*opts.fan;
      assert.ok(chip.data.collisionTearOff);
      Object.assign(chip.pos, vector(angle, opts.radius));
      Object.assign(chip.vel, vector(angle, mode === 'drift' ? 100 : 0));
      chip.angVel = 0;
      const start = reference?.rows[i].coast;
      if (start) {
        Object.assign(chip.pos, {x:start.x,z:start.z});
        Object.assign(chip.vel, {x:start.vx,z:start.vz});
        chip.rot = start.rot;
        chip.angVel = start.spin;
      }
      const bearing = (i-1)*12;
      const target = ship(vector(bearing,235),1,16);
      for (const e of [chip,target]) live.set(key(e),e.id);
      return { angle, bearing, chip:key(chip), target:key(target), mass:round(chip.mass),
        fieldSteps:0, firstField:null, maxSpeed:0, impacts:[], consequences:[], damage:[] };
    });
    const casts = [], direct = [], unexpected = [];
    const byChip = new Map(rows.map(r=>[r.chip,r])), byTarget = new Map(rows.map(r=>[r.target,r]));
    const current = l => {const e = state.entities.get(live.get(l)); return e?.alive && key(e) === l ? e : null;};
    bus.on('fields:deployed', p => casts.push({tick:state.tick, kind:p.kind, radius:p.radius, center:{...p.center}}));
    bus.on('fields:contacts', p => {
      for (const c of p.contacts) {
        const id = life(c.targetId,c.generation), row = byChip.get(id);
        if (row) {row.firstField ??= state.tick; row.lastField = state.tick; row.fieldSteps++;}
        else if (byTarget.has(id) || id === key(pilot)) direct.push({id,tick:state.tick});
      }
    });
    bus.on('physics:impact', p => {
      const a = life(p.aId,p.aGeneration), b = life(p.bId,p.bGeneration);
      const row = byTarget.get(a) || byTarget.get(b);
      if (!row) return;
      const from = a === row.target ? b : a;
      row.impacts.push({tick:p.tick, from, backend:p.backend, closing:p.preSolveClosingSpeed, impulse:round(p.impulse),
        normal:{...p.normal}, point:{...p.pos}});
      if (from !== row.chip || p.backend !== 'rapier-dynamic') unexpected.push({from,to:row.target,tick:p.tick});
    });
    bus.on('combat:collisionConsequence', p => byTarget.get(life(p.targetId,p.targetGeneration))?.consequences.push({
      tick:p.tick, from:life(p.otherId,p.otherGeneration), actor:p.provenance?.actorId ?? null,
      tag:p.provenance?.tag, uncaused:!!p.uncaused, deltaV:round(p.deltaV), ramDeltaV:round(p.ramDeltaV),
      hullDamage:round(p.hullDamage) }));
    bus.on('combat:damage', p => {
      const row = byTarget.get(life(p.targetId,p.targetGeneration));
      if (row) row.damage.push({tick:state.tick, actor:p.attackerId ?? null, origin:p.origin?.kind,
        from:life(p.impactorId,p.impactorGeneration), hull:round(p.hullDamage), after:round(p.after?.hull)});
    });
    assert.equal(await native.prepareBackend(state), true, 'Rapier backend required');
    if (mode === 'shove') state.input.actions.deployRepulsor = true;
    const history = rows.map(() => []);
    for (let tick = 0; tick < 180; tick++) {
      const before = rows.map((r,i) => {
        if (mode === 'shove' && !r.impacts.length) {
          history[i].push(pose(current(r.chip),state.tick));
          if (history[i].length > 4) history[i].shift();
        }
        return motion(current(r.target),state.tick);
      });
      sim.step();
      for (const [i,r] of rows.entries()) {
        const chip = current(r.chip);
        if (chip) r.maxSpeed = Math.max(r.maxSpeed, Math.hypot(chip.vel.x,chip.vel.z));
        else r.retired ??= state.tick;
        const target = current(r.target);
        r.hullLeft = round(target?.hull);
        const age = state.tick - r.impacts[0]?.tick;
        if (age === 0) {
          r.receiver = { before:before[i], after:motion(target,state.tick) };
          if (mode === 'shove' && r.impacts[0].from === r.chip) {
            r.coast = history[i].find(s => s && s.tick >= r.lastField) ?? null;
          }
        }
        if (age === 1 || age === 4) r.receiver['plus'+age] = motion(target,state.tick);
      }
    }
    const flags = [];
    if (casts.length !== (mode === 'shove' ? 1 : 0)) flags.push('cast count changed');
    if (direct.length) flags.push('receiver or pilot felt the field directly');
    if (unexpected.length) flags.push('check non-paired or non-native contact');
    for (const r of rows) {
      r.maxSpeed = round(r.maxSpeed);
      if (mode === 'still' && (r.impacts.length || r.damage.length)) flags.push(r.target + ' baseline contact');
      if (mode === 'drift' && r.angle === 0 && !r.impacts.length) flags.push('ownership control missed');
      if (reference) {
        const ref = reference.rows.find(q => q.chip === r.chip);
        const a = ref.impacts[0], b = r.impacts[0];
        const diff = b?.closing - a?.closing;
        const matched = !!ref.coast && a?.from === r.chip && b?.from === r.chip
          && a.backend === 'rapier-dynamic' && b.backend === a.backend && Math.abs(diff) <= tolerance;
        r.match = { coastFromTick:ref.coast?.tick, referenceClosing:a?.closing, deltaClosing:Number.isFinite(diff) ? diff : null,
          status:matched ? 'matched' : !a ? 'no reference hit' : !ref.coast ? 'no free coast' : !b ? 'miss' : 'mismatch' };
        if (a && !matched) flags.push(r.target + ' ' + r.match.status);
      }
      if (mode === 'shove' && r.fieldSteps && !r.impacts.length) r.outcome = 'field, no contact';
      else r.outcome = r.damage.length ? 'damaged' : r.impacts.length ? 'contact only' : 'no contact';
      for (const d of r.damage) {
        if ((d.actor === pilot.id) !== (mode === 'shove' && r.fieldSteps > 0)) flags.push(r.target + ' check actor');
        if (!r.impacts.some(p => p.from === d.from && p.tick === d.tick)) flags.push(r.target + ' unpaired damage');
      }
    }
    return {mode, pilot:pilot.id, pilotSpeed:round(Math.hypot(pilot.vel.x,pilot.vel.z)), casts, direct, unexpected, rows, flags};
  } finally {
    native._disableSg02DynamicAuthority();
    for (const owner of [...registry.systems].reverse()) owner.destroy?.();
    sim.dispose();
  }
}

const trials = [];
for (const mode of ['still','drift','shove']) trials.push(await trial(mode));
trials.push(await trial('unowned',trials[2]));
const report = { ...opts, receiverDistance:235, ticks:180, class:'focused-explicit', peakMiB:peak(),
  method:'Unowned replays up to four free steps from Shove chip pose, velocity and spin. No reference hit means no replay for that chip. Compare native normal closing in WU/s. Receiver vx/vz in WU/s and spin in rad/s at step boundaries.',
  limits:'Staged Adventure pieces and injected action. Speed match does not clone contact history or subsequent survival. No natural breakup, F, rewards, Swarm or presentation.',
  tolerance, trials };
if (args.includes('--json')) console.log(JSON.stringify(report,null,2));
else {
  console.log(report.method, report.limits);
  console.log(opts, 'Receiver distance 235 WU, 180 steps, peak MiB',report.peakMiB);
  for (const t of trials) {
    console.log(t.mode, 'pilot ID', t.pilot,'pilot speed',t.pilotSpeed,'casts',t.casts,'direct',t.direct.length,'unexpected',t.unexpected.length);
    console.table(t.rows.map(r=>({angle:r.angle, chip:r.chip, mass:r.mass, field:r.fieldSteps, peak:r.maxSpeed,
      target:r.target, outcome:r.match?.status ?? r.outcome, tick:r.impacts[0]?.tick ?? '-', closing:round(r.impacts[0]?.closing) ?? '-',
      cause:r.consequences[0]?.tag ?? '-', actor:r.damage[0]?.actor ?? '-', hullLeft:r.hullLeft, chipGone:r.retired ?? '-'})));
    const center = t.rows[1];
    if (center.receiver) {
      console.log('Centre native impulse',center.impacts[0].impulse,'consequence Δv',center.consequences[0]?.deltaV,
        'ram Δv', center.consequences[0]?.ramDeltaV);
      console.table(center.receiver);
    }
    if (center.match) console.log('Centre closing match', center.match, 'tolerance',tolerance);
    if (t.flags.length) console.warn(t.flags);
  }
}
