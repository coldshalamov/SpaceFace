/**
 * PQ-206.00 — the duel audit's historical ~12 s "ttk" was the pilot death
 * clock. Run the audit itself, including its live, armed Corsair. Keep the
 * original timing, damage budget, untouched capital defenses and zero allied
 * damage checks separate so a later change in combat is visible.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { WEAPONS } from '../src/data/weapons.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { scaleCombatant } from '../src/systems/combat.js';
import {
  driveDuelPilot, duelLevelFor, duelTtkSeconds, recordDuelEvents, simulateCrucibleDuel,
} from '../scripts/lib/bench/crucibleBench.mjs';

const SEEDS = [4242, 8008];
const ARCHETYPE_ID = 'dreadnought_boss';
const LOADOUT_ID = 'energy_baseline';
const TICK_CAP = 3600;

test('PQ-206.00 only a death that resolves the duel counts toward time to kill', () => {
  const ally = { side: 'ally' }, player = { side: 'player' }, enemy = { side: 'enemy' };
  assert.equal(duelTtkSeconds({ stopReason: 'tick_cap', deaths: [ally] }, TICK_CAP), null);
  assert.equal(duelTtkSeconds({ stopReason: 'tick_cap', deaths: [ally, enemy] }, TICK_CAP), null);
  assert.equal(duelTtkSeconds({ stopReason: 'wing_dead', deaths: [ally] }, 720), null);
  assert.equal(duelTtkSeconds({ stopReason: 'player_dead', deaths: [enemy] }, 720), null);
  assert.equal(duelTtkSeconds({ stopReason: 'player_dead', deaths: [ally, player] }, 721), 12.02);
  assert.equal(duelTtkSeconds({ stopReason: 'wing_dead', deaths: [enemy] }, 900), 15);
});

test('PQ-206.00 duel pilot uses live keys and the fitted gun speed for lead', () => {
  const player = { id: 1, rot: 0, pos: { x: 0, z: 0 }, data: { weapons: [{ defId: 'wpn_pulse_laser_s' }] } };
  const target = { id: 2, pos: { x: 48, z: 0 }, vel: { x: 0, z: 10 } };
  const state = { playerId: player.id, entities: new Map([[target.id, target]]), settings: { controls: {} } };
  const inputSys = {};
  const aim = {};
  const drive = (tick) => driveDuelPilot({
    tick, state, player, inputSys, aim, loadoutId: 'massline_rig', verbCadence: 30, enemies: [target.id],
  });
  drive(30);
  assert.equal(aim.z, 1, '48 WU at the starter gun’s 480 WU/s');
  assert.equal(inputSys._keys.KeyX, true);
  assert.equal(inputSys._keys.KeyF, true);
  assert.ok(!inputSys._keys.Digit0 && !inputSys._keys.Space);
  state.settings.controls.bindings = { brake: ['KeyJ'] };
  player.data.weapons[0].projSpeed = 960;
  drive(100);
  assert.equal(aim.z, 0.5, 'the actual fitted weapon takes precedence');
  assert.equal(inputSys._keys.KeyJ, true);
  assert.equal(inputSys._keys.Digit4, true);
  assert.ok(!inputSys._keys.KeyX && !inputSys._keys.KeyF);
});

test('PQ-206.00 same-step pooled hits keep their original attackers, victims and weapons', () => {
  const bus = createBus();
  const drain = recordDuelEvents(bus, () => 12);
  const p = { attackerId: 1, targetId: 4, origin: { kind: 'weapon', weaponId: 'laser' } };
  bus.emit('combat:damage', p);
  p.attackerId = 3;
  p.targetId = 3;
  p.origin.weaponId = 'torpedo';
  bus.emit('combat:damage', p);
  const death = { id: 2, killerId: 3 };
  bus.emit('entity:killed', death);
  death.id = 4;
  const [first, second, killed] = drain();
  assert.equal(first.tick, 12);
  assert.deepEqual(first.payload, { attackerId: 1, targetId: 4, origin: { kind: 'weapon', weaponId: 'laser' } });
  assert.deepEqual(second.payload, p);
  assert.equal(killed.payload.id, 2);
  assert.deepEqual(drain(), [], 'a new frame never replays the previous hits');
});

async function runDreadnoughtWingCell(seed) {
  const events = [];
  let last;
  const { duel } = await simulateCrucibleDuel({
    archetypeId: ARCHETYPE_ID, enemyWing: 2, playerWing: 2, seed,
    tickCap: TICK_CAP, arenaId: 'helios_core', loadoutId: LOADOUT_ID,
    onTick(frame) {
      // This fixed encounter has no reinforcements. A recycled wing slot
      // must not let a passing Adventure freighter into the damage ledger.
      if (frame.tick === 1 || frame.tick % 60 === 0) {
        for (const ship of frame.state.entities.values()) {
          if (ship.type !== 'ship' && ship.type !== 'freighter') continue;
          assert.ok(ship.type === 'ship' && (ship.id === frame.state.playerId
            || frame.allyIds.has(ship.id) || frame.enemyIds.has(ship.id)),
          `unexpected ${ship.type} #${ship.id} in the duel at tick ${frame.tick}`);
        }
      }
      for (const event of frame.events) {
        if (event.ev === 'combat:damage' || event.ev === 'entity:killed' || event.ev === 'player:death') {
          events.push(event);
        }
      }
      last = frame;
    },
  });
  const { state, tick: resolveTick, allyIds, enemyIds } = last;
  const { stopReason } = duel;
  // Attribute the recorded bus events.
  const playerId = state.playerId;
  const dmgToPlayer = [];
  const dmgToCapitalsByAttacker = new Map();
  const capitalKills = [];
  const allyDeaths = [];
  const playerDeaths = [];
  for (const { tick, ev, payload: p } of events) {
    if (!p || typeof p !== 'object') continue;
    if (ev === 'combat:damage' && enemyIds.has(p.targetId)) {
      const key = `${p.attackerId == null ? 'null' : p.attackerId}|${p.origin ? p.origin.kind : 'none'}`;
      const row = dmgToCapitalsByAttacker.get(key) || {
        applied: 0, events: 0, firstHit: { tick, target: p.targetId, weapon: p.origin?.weaponId ?? p.weaponId },
      };
      row.applied += p.applied || 0;
      row.events += 1;
      dmgToCapitalsByAttacker.set(key, row);
    }
    if (ev === 'combat:damage' && p.targetId === playerId) {
      dmgToPlayer.push({
        attackerId: p.attackerId,
        originKind: p.origin ? p.origin.kind : null,
        weaponId: p.origin ? (p.origin.weaponId || p.origin.id) : null,
        applied: p.applied || 0,
      });
    }
    if (ev === 'entity:killed') {
      if (enemyIds.has(p.id)) capitalKills.push({ tick, killerId: p.killerId });
      else if (allyIds.has(p.id)) allyDeaths.push({ tick: tick / 60, killerId: p.killerId });
    }
    if (ev === 'player:death') playerDeaths.push({ tick: tick / 60, payload: p });
  }

  const finalVitals = [...enemyIds].map((id) => {
    const e = state.entities.get(id);
    return {
      id,
      alive: e ? e.alive !== false : false,
      hull: e ? e.hull : 0,
      hullMax: e ? e.hullMax : 0,
      armor: e ? e.armorHp : 0,
      armorMax: e ? e.armorMax : 0,
      shield: e ? e.shield : 0,
      shieldMax: e ? e.shieldMax : 0,
    };
  });
  const allyState = [...allyIds].map((id) => {
    const e = state.entities.get(id);
    // Aftermath may restage the killed body (wreck) under the same id, so record what it is now.
    return { id, alive: e ? e.alive !== false : false, type: e ? e.type : 'gone' };
  });

  return {
    duel, seed, stopReason, resolveTick, seconds: +(resolveTick / 60).toFixed(2),
    playerId,
    playerDeaths, dmgToPlayer, dmgToCapitalsByAttacker, capitalKills, allyDeaths,
    finalVitals, allyState, events,
  };
}

const DREAD_DEF = ENEMY_TYPES.find((e) => e.id === ARCHETYPE_ID);
const DREAD_WEAPONS = new Set(DREAD_DEF.weapons.map((w) => w.id));

test('PQ-206.00 data leg: the 2v2 cell fields 39,008 EHP against the 75 DPS starter gun', () => {
  assert.ok(DREAD_DEF, 'dreadnought_boss archetype exists');
  const level = duelLevelFor(DREAD_DEF);
  assert.equal(level, 8, 'the bench clamps the level-10..15 capital to level 8');
  const s = scaleCombatant(DREAD_DEF, level);
  assert.equal(s.hull, 11040, 'scaled hull (6000 x 1.84)');
  assert.equal(s.armor, 4048, 'scaled armor (2200 x 1.84)');
  assert.equal(s.shield, 4416, 'scaled shield (2400 x 1.84)');
  const combinedEhp = s.hull + s.armor + s.shield;
  assert.equal(combinedEhp * 2, 39008, 'two capitals = 39,008 EHP in the cell');
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((row) => row.id === LOADOUT_ID);
  const gun = WEAPONS.find((row) => row.id === starter.loadout[0].defId);
  assert.equal(gun.id, 'wpn_pulse_laser_s');
  assert.equal(gun.dmg * gun.rof, 75);
  assert.equal(gun.dps, gun.dmg * gun.rof);
  assert.ok(combinedEhp / gun.dps > 60, 'paper starter fire would take minutes per capital');
});

// Boot each fixed-seed cell ONCE, then pin each claimed mechanism against the captured result.
// The boots live INSIDE the first test because node:test finalizes its collection before
// module-scope top-level awaits settle — tests registered after an await never run under
// `node --test`. Registered tests run sequentially in order, so this bootstrap test completes
// before every assertion test below reads RESULTS.
const RESULTS = new Map();
test('PQ-206.00 boot: run the audited dreadnought 2v2 cell on the fixed seeds', { timeout: 300000 }, async () => {
  for (const seed of SEEDS) {
    RESULTS.set(seed, await runDreadnoughtWingCell(seed));
  }
  for (const seed of SEEDS) {
    assert.ok(RESULTS.get(seed), `seed ${seed} cell ran`);
  }
});

// Keep the assertion text stable for the queue. The test reporter prints this
// extra field on failure, without another simulation or a log of every hit.
function wingTrace(r) {
  const death = (rows) => rows.length ? Math.round(rows[0].tick * 60) : '-';
  const damage = (amount) => Number.isFinite(amount) ? +amount.toFixed(3) : '-';
  const hits = new Map();
  for (const { tick, ev, payload: p } of r.events) {
    if (ev !== 'combat:damage' || !p || !r.finalVitals.some((v) => v.id === p.targetId)) continue;
    const source = `${p.attackerId ?? '-'}>${p.targetId} ${p.origin?.weaponId ?? p.weaponId ?? p.origin?.kind ?? '-'}`;
    if (!hits.has(source)) hits.set(source,
      `${tick} ${source} ${[p.hullDamage, p.armorDamage, p.shieldDamage].map(damage).join('/')} ${p.subsystemId ?? '-'}`);
  }
  return `death ticks pilot=${death(r.playerDeaths)} ally=${death(r.allyDeaths)}, first capital hits (tick shooter>target weapon H/A/S subsystem) ${[...hits.values()].join(', ') || '-'}`;
}

for (const seed of SEEDS) {
  const check = (title, assertions) => test(title, () => {
    const r = RESULTS.get(seed);
    assert.ok(r, 'boot result present');
    try { assertions(r); } catch (error) {
      error.wingTrace = wingTrace(r);
      throw error;
    }
  });

  check(`PQ-206.00 seed ${seed}: the ~12 s wing cell resolves by PILOT DEATH, not capital death`, (r) => {
    assert.equal(r.stopReason, 'player_dead',
      `cell must resolve by pilot death (got ${r.stopReason} at ${r.seconds}s)`);
    assert.equal(r.duel.ticks, r.resolveTick, 'the bench reports the completed step');
    assert.equal(r.duel.ttkSeconds, r.seconds, 'the death clock is the real resolution time');
    assert.ok(r.seconds >= 5 && r.seconds <= 40, `pilot dies in a bounded window (got ${r.seconds}s)`);
    assert.equal(r.capitalKills.length, 0, 'no capital is ever killed in this cell');
    assert.equal(r.playerDeaths.length, 1, 'exactly one pilot death resolves the cell');
    const death = r.playerDeaths[0].payload || {};
    assert.ok(r.finalVitals.some((v) => v.id === death.killerId),
      'the pilot death killer is one of the two capitals');
    assert.ok(death.weaponId && DREAD_WEAPONS.has(death.weaponId),
      `the killing weapon is an authored dreadnought weapon (got ${death.weaponId})`);
  });

  check(`PQ-206.00 seed ${seed}: every point of pilot damage is capital turret fire (weapon origin)`, (r) => {
    assert.ok(r.dmgToPlayer.length > 0, 'the pilot was actually shot at');
    for (const hit of r.dmgToPlayer) {
      assert.ok(hit.attackerId != null && r.finalVitals.some((v) => v.id === hit.attackerId),
        'attacker is in the enemy wing');
      assert.equal(hit.originKind, 'weapon', `origin kind is weapon (got ${hit.originKind})`);
    }
    const weapons = new Set(r.dmgToPlayer.map((h) => h.weaponId));
    for (const w of weapons) {
      assert.ok(DREAD_WEAPONS.has(w), `all pilot damage comes from dreadnought weapons (got ${w})`);
    }
  });

  check(`PQ-206.00 seed ${seed}: both capitals end the cell alive at FULL hull and armor; only the pilot ever scratched them`, (r) => {
    assert.equal(r.finalVitals.length, 2);
    for (const v of r.finalVitals) {
      assert.ok(v.alive, `capital ${v.id} survives the cell`);
      assert.equal(v.hull, v.hullMax, `capital ${v.id} hull untouched (hull ${v.hull}/${v.hullMax})`);
      assert.equal(v.armor, v.armorMax, `capital ${v.id} armor gate never even scratched (armor ${v.armor}/${v.armorMax})`);
    }
    // The pilot concentrates on one capital, so assert wing-level shield attrition, not per-ship.
    assert.ok(r.finalVitals.some((v) => v.shield < v.shieldMax),
      'the pilot was landing hits (some capital shield dented)');
    // Attribution: the ONLY attacker that ever damaged a capital is the pilot's weapon.
    for (const [key, row] of r.dmgToCapitalsByAttacker) {
      assert.ok(key.startsWith(`${r.playerId}|weapon`),
        `capital damage must come from the pilot's weapon only (got ${key} ${JSON.stringify(row)})`);
      assert.ok(row.applied < 2000,
        `pilot total on capitals is a rounding error vs 39,008 EHP (got ${row.applied})`);
    }
    assert.ok(r.dmgToCapitalsByAttacker.size >= 1, 'the pilot did land some hits (shields dented)');
  });

  check(`PQ-206.00 seed ${seed}: no wingmate DPS exists — the ally dies first having dealt zero, so the bench's printed ttk was the pilot death`, (r) => {
    assert.equal(r.allyState.length, 1);
    // The ally's kill event (entity:killed) is the truthful death record; the entity slot may be
    // restaged afterwards (aftermath wreck), so the end-state read is informational only.
    const allyAttackerKeys = [...r.dmgToCapitalsByAttacker.keys()]
      .filter((k) => k.startsWith(`${r.allyState[0].id}|`));
    assert.deepEqual({
      allyHits: allyAttackerKeys.map((key) => r.dmgToCapitalsByAttacker.get(key)),
      allyDeaths: r.allyDeaths.length,
      pilotDeaths: r.playerDeaths.length,
      allyFirst: r.allyDeaths[0]?.tick < r.playerDeaths[0]?.tick,
    }, { allyHits: [], allyDeaths: 1, pilotDeaths: 1, allyFirst: true },
    `the Corsair must deal zero damage and die before the pilot (${r.stopReason} at ${r.seconds}s)`);
    // The pilot-only assertion above still rejects self-splash and all other sources.
    assert.equal(r.capitalKills.length, 0, 'the misread: nothing died but the pilot (and ally)');
  });
}
