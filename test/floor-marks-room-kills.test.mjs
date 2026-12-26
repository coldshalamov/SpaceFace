// CX-182 — the Foundry's fire kill, from the real sim to the real floor.
//
// A body dies of fire in the Foundry only through its Burning status (a torch, an incendiary):
// CX-181 ruled that the hearth kills nothing. Such a death reaches the bus as an ordinary
// `entity:killed` whose `cause` is 'wasted', the label of every damage-over-time end, so nothing
// in the event says "fire". This boots the real headless Foundry run, lands one real Flamethrower S
// hit on a hostile, and reads what the floor lays when the burn kills it, beside a kinetic kill.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { runBotSession } from '../src/testing/bots/runner.js';
import { BOT_FRAME_DT } from '../src/testing/bots/harness.js';
import { WEAPONS } from '../src/data/weapons.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { FLOOR_MARK_CAPACITY, FLOOR_MARK_KIND, createFloorMarksSystem } from '../src/render/floorMarks.js';
import { swarmPilotHasActed } from '../src/systems/swarmSafety.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';

const ARENA = 'helios_core';
const BLAST_EVENTS = ['bombs:detonated', 'charge:detonated', 'chain:detonated', 'environment:detonated', 'swarm:broodBurst', 'combat:shockwavePass'];

test('in the real Foundry run a body the burn kills leaves one slag splash, and a kinetic kill one scorch', async (t) => {
  const torch = WEAPONS.find((weapon) => weapon.id === 'wpn_flamethrower_s');
  assert.ok(torch && torch.damageType === 'thermal', 'the Flamethrower S is a shipped thermal weapon');

  const facts = { hit: null, victims: [], kills: [], statuses: [], blasts: [], marks: [], error: null };
  await runBotSession({
    mode: 'swarm', route: 'first-hour', persona: 'rigger:expert', seed: 73311, rounds: [1, 999], maxTicks: 420,
    instrumentation({ rt, state, bus, bot, bridge }) {
      const fm = createFloorMarksSystem(new THREE.Scene());
      fm.bindBus(bus, state);
      const ctx = { active: true, state, hallCenter: null };
      // The renderer anchors the hall from survivalArena:hallBuilt and hands that centre to
      // floorMarks every update (renderer.js _syncFloorMarks). Without it the kill-scorch
      // path tests against a hall centred on the origin and drops deaths past |z|=2000;
      // the burn-slag path has no hall test, which masked the omission.
      const refreshHallCenter = () => {
        const hall = activeFoundryHall(state);
        if (hall && hall.at) ctx.hallCenter = hall.at;
      };
      fm.update(0, ctx);
      t.after(() => fm.dispose());
      bus.on('combat:statusApplied', (p) => facts.statuses.push({ tick: state.tick, statusId: p && p.statusId, targetId: p && p.targetId }));
      bus.on('entity:killed', (p) => {
        if (!p || !facts.victims.some((victim) => victim.id === p.id)) return;
        facts.kills.push({ tick: state.tick, id: p.id, type: p.type, cause: p.cause ?? null, damageType: p.damageType ?? null, x: p.pos.x, z: p.pos.z });
      });
      // A body's death can itself be an explosion (a charge goes up with it): the floor lays a
      // scorch for that too, and the test must not mistake it for one laid by the death.
      for (const name of BLAST_EVENTS) {
        bus.on(name, (p) => { if (p && p.pos) facts.blasts.push({ tick: state.tick, name, x: p.pos.x, z: p.pos.z }); });
      }

      // The ledger of what the floor lays, read the moment after each sim step. Primed before the
      // hits land, so it holds only what came after them.
      const seen = new Map();
      const readFloor = (record) => {
        const ring = fm.ring;
        for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
          if (ring.active[i] !== 1 || seen.get(i) === ring.birthOrder[i]) continue;
          seen.set(i, ring.birthOrder[i]);
          if (record) facts.marks.push({ tick: state.tick, kind: ring.kind[i], x: ring.worldX[i], z: ring.worldZ[i], heat: ring.heat0[i] });
        }
      };

      let landed = false;
      const land = () => {
        if (state.run?.arenaId !== ARENA || state.run?.phase !== 'active') return;
        const hostiles = [...state.entities.values()]
          .filter((entity) => entity && entity.alive !== false && entity.type === 'ship' && entity.team !== 0 && entity.id !== state.playerId);
        if (hostiles.length < 2 || !swarmPilotHasActed(state)) return;
        // Fire on the first legal tick. Waiting for tick 150 let a second
        // impact kill the burning target before the first burn tick.
        landed = true;
        bot.decide = () => ({});
        // Two ships as far apart as the pack stands, so the shot one's wreck does not reach the burning one.
        const [burned] = hostiles;
        const away = (e) => Math.hypot(e.pos.x - burned.pos.x, e.pos.z - burned.pos.z);
        const shot = hostiles.slice(1).sort((a, b) => away(b) - away(a))[0];
        facts.victims = [{ id: burned.id, how: 'burn' }, { id: shot.id, how: 'kinetic' }];
        readFloor(false);
        const helpers = rt.getHelpers();
        // The rest of the pack leaves: a wingmate flying into the burning ship would finish it first.
        for (const other of hostiles) {
          if (other !== burned && other !== shot) helpers.removeEntity(other.id, { immediate: true, reason: 'test_fixture' });
        }
        // One hit from the torch as the weapon system routes it, on a hull the fire will finish.
        burned.hull = 4;
        const torchPacket = scalarHitToDamagePacket({
          damage: torch.dmg, damageType: torch.damageType, penetration: torch.armorPierce,
          pos: { x: burned.pos.x, z: burned.pos.z }, source: { kind: 'weapon', weaponId: torch.id }, statuses: torch.statuses,
        });
        const burnReceipt = helpers.routeCombatDamage({
          attackerId: state.playerId, targetId: burned.id, packet: torchPacket,
          origin: { kind: 'weapon', weaponId: torch.id, sourceEntityId: state.playerId },
        });
        const shotReceipt = helpers.routeCombatDamage({
          attackerId: state.playerId, targetId: shot.id,
          packet: scalarHitToDamagePacket({ damage: 999, damageType: 'kinetic', pos: { x: shot.pos.x, z: shot.pos.z }, source: { kind: 'weapon', weaponId: 'wpn_autocannon_s' }, statuses: [] }),
          origin: { kind: 'weapon', weaponId: 'wpn_autocannon_s', sourceEntityId: state.playerId },
        });
        readFloor(true);
        facts.hit = { tick: state.tick, burnReceipt, shotReceipt, burnedHull: burned.hull };
      };

      const drain = bridge.drainActionReceipts;
      bridge.drainActionReceipts = function step(...args) {
        const out = drain.apply(this, args);
        refreshHallCenter();
        if (!landed) fm.update(0, ctx); // flush hallCenter into the marks system before any hit lands
        if (!landed) land();
        else {
          fm.update(BOT_FRAME_DT, ctx);
          readFloor(true);
        }
        return out;
      };
      t.after(() => { bridge.drainActionReceipts = drain; });
    },
  });

  assert.equal(facts.error, null, facts.error ?? '');
  assert.ok(facts.hit, 'the round went live and both hits were landed');
  assert.equal(facts.hit.burnReceipt?.ok, true, `the torch hit reached the hull: ${JSON.stringify(facts.hit.burnReceipt)}`);
  assert.equal(facts.hit.shotReceipt?.ok, true, `the kinetic hit landed: ${JSON.stringify(facts.hit.shotReceipt)}`);

  // What the sim reported.
  const [burned, shot] = facts.victims;
  const burnKill = facts.kills.find((kill) => kill.id === burned.id);
  const shotKill = facts.kills.find((kill) => kill.id === shot.id);
  assert.ok(burnKill, 'the burn killed its body');
  assert.ok(shotKill, 'the shot killed its body');
  assert.ok(burnKill.tick > facts.hit.tick, 'the hull survives the direct hit');
  assert.equal(burnKill.cause, 'wasted', 'a death through a damage-over-time status carries that label and nothing that says fire');
  assert.equal(burnKill.damageType, null);
  assert.ok(facts.statuses.some((status) => status.targetId === burned.id && status.statusId === 'status_burning' && status.tick <= burnKill.tick),
    'and the body was Burning when it died');

  // What the floor laid at each death: only what the death itself owes, beside any explosion.
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 3;
  const at = (kill) => facts.marks.filter((mark) => near(mark, kill));
  const blastsAt = (kill) => facts.blasts.filter((blast) => near(blast, kill) && Math.abs(blast.tick - kill.tick) <= 1).length;

  const burnMarks = at(burnKill);
  assert.equal(burnMarks.filter((mark) => mark.kind === FLOOR_MARK_KIND.slagSplash).length, 1,
    `a hull the fire killed leaves one slag splash: ${JSON.stringify(burnMarks)}`);
  assert.equal(burnMarks.find((mark) => mark.kind === FLOOR_MARK_KIND.slagSplash).heat, 1, 'molten when laid');
  assert.equal(burnMarks.filter((mark) => mark.kind === FLOOR_MARK_KIND.scorch).length, blastsAt(burnKill),
    `the burn lays no scorch of its own: every scorch here is an explosion's ${JSON.stringify({ burnMarks, blasts: facts.blasts })}`);

  const shotMarks = at(shotKill);
  assert.equal(shotMarks.filter((mark) => mark.kind === FLOOR_MARK_KIND.scorch).length, 1 + blastsAt(shotKill),
    `a body shot down leaves its scorch, beside any explosion's: ${JSON.stringify(shotMarks)}`);
  assert.equal(shotMarks.find((mark) => mark.kind === FLOOR_MARK_KIND.scorch).heat, 0, 'soot is cold from its first frame');
  assert.equal(shotMarks.filter((mark) => mark.kind === FLOOR_MARK_KIND.slagSplash).length, 0, 'and no slag: nothing burned');
});
