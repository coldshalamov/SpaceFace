import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { calculateHoldWorth, resolveCargoSellPrice } from '../src/ui/market/tradeLogic.js';
import { DRAWER_TABS } from '../src/ui/asteroid/asteroidScreen.js';
import { MISSION_STANDING_LADDER, STORY_BEATS } from '../src/data/missionsData.js';
import { STORY_PARTS } from '../src/data/storyParts.js';
import { EMBODIED_MISSIONS } from '../src/story/campaign47a/embodiedMissions.js';
import { TECH_NODES } from '../src/data/tech.js';

test('SCAN RISK is removed completely from src/ui/hud.js', () => {
  const hudPath = resolve('src/ui/hud.js');
  const hudContent = readFileSync(hudPath, 'utf8');

  assert.doesNotMatch(hudContent, /SCAN RISK/i, 'hud.js must contain no SCAN RISK text');
  assert.doesNotMatch(hudContent, /gaugeRisk/i, 'hud.js must contain no gaugeRisk code');
  assert.doesNotMatch(hudContent, /sf-gauge-risk/i, 'hud.js must contain no sf-gauge-risk element');
  assert.doesNotMatch(hudContent, /hasContraband\s*\?\s*0\.75/i, 'hud.js must contain no hardcoded 75% scan risk calculation');
});

test('Plain labels are applied across codebase', () => {
  const hudPath = resolve('src/ui/hud.js');
  const hudContent = readFileSync(hudPath, 'utf8');

  // The retired full-screen cargo hold that carried Cargo loaded / In the hold: / You paid:
  // and the u vol space label was deleted in bdea0a951a (the compact cargo bag replaced it),
  // so none of the old shouty labels may return to hud.js.
  assert.doesNotMatch(hudContent, /MANIFEST ACQUIRED/, 'hud.js does not display MANIFEST ACQUIRED');
  assert.doesNotMatch(hudContent, /HOLD READS:/, 'hud.js does not display HOLD READS:');
  assert.doesNotMatch(hudContent, /Avg Basis:/, 'hud.js does not display Avg Basis:');
  assert.doesNotMatch(hudContent, /u vol/, 'hud.js does not display u vol');

  // R0-R1 local hauling -> Short hauls
  const recoveryRung = MISSION_STANDING_LADDER.find((r) => r.name === 'Recovery Work');
  assert.ok(recoveryRung, 'Recovery Work rung exists');
  assert.match(recoveryRung.unlocks, /Short hauls/, 'Recovery Work rung says Short hauls');
  assert.doesNotMatch(recoveryRung.unlocks, /R0-R1 local hauling/, 'Recovery Work does not say R0-R1 local hauling');

  // Payload Conduction -> Cargo handling, Attack Topology -> Attack angles
  const techCargo = TECH_NODES.find((t) => t.id === 'tech_payload_conduction');
  const techAttack = TECH_NODES.find((t) => t.id === 'tech_attack_topology');
  assert.equal(techCargo?.name, 'Cargo handling', 'tech_payload_conduction is named Cargo handling');
  assert.equal(techAttack?.name, 'Attack angles', 'tech_attack_topology is named Attack angles');

  // Two screens called Ledger: asteroid drawer renamed to Record while tab key stays ledger
  const asteroidPath = resolve('src/ui/asteroid/asteroidScreen.js');
  const asteroidContent = readFileSync(asteroidPath, 'utf8');
  assert.ok(asteroidContent.includes("ledger: 'Record'"), 'asteroid screen drawer tab label is Record');
});

test('Hold value sums destination prices when nav waypoint is set', () => {
  const state = {
    player: {
      credits: 1000,
      cargo: {
        capVolume: 40,
        usedVolume: 12,
        items: {
          cmdty_ore_iron: 8,
          cmdty_fuel_cells: 4,
        },
      },
    },
    nav: {
      waypoint: {
        stationId: 'station_forge',
      },
    },
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: 'sector_tethys_junction' },
  };

  const ctx = {
    state,
    registry: {
      get: (id) => {
        if (id === 'economy') {
          return {
            quote: (stationId, cmdtyId, side, _qty) => {
              if (side === 'sell' && stationId === 'station_forge') {
                if (cmdtyId === 'cmdty_ore_iron') return { unit: 120 };
                if (cmdtyId === 'cmdty_fuel_cells') return { unit: 200 };
              }
              return null;
            },
          };
        }
        return null;
      },
    },
  };

  const hold = calculateHoldWorth(state, ctx);
  // 8 * 120 = 960; 4 * 200 = 800; total = 1760
  assert.equal(hold.used, 12);
  assert.equal(hold.cap, 40);
  assert.equal(hold.totalWorth, 1760);
  assert.equal(hold.hasUnsellable, false);
  assert.equal(hold.towedCount, 0);
  assert.equal(hold.text, 'HOLD 12/40 · ≈ 1,760 cr');
});

test('Hold value falls back to nearest buyer when no destination is set', () => {
  // Real producers: station entities carry data.stationId + pos; the market
  // record carries lastSell — the same fields unitPrice reads on the trade
  // screen. The FAR station bids more (300) than the NEAR station (150); the
  // honest fallback must quote the nearest buyer, not the maximum.
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const near = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_near' } };
  const far = { id: 3, type: 'station', alive: true, pos: { x: 900, z: 0 }, data: { stationId: 'station_far' } };
  const state = {
    playerId: 1,
    player: {
      credits: 500,
      cargo: {
        capVolume: 40,
        usedVolume: 10,
        items: {
          cmdty_ore_iron: 10,
        },
      },
      marketMemory: {
        station_far: {
          cmdty_ore_iron: {
            sell: 300,
            seenAt: 10,
          },
        },
      },
    },
    entities: new Map([[1, player], [2, near], [3, far]]),
    entityList: [player, near, far],
    economy: {
      markets: {
        station_near: { cmdty_ore_iron: { lastSell: 150 } },
        station_far: { cmdty_ore_iron: { lastSell: 300 } },
      },
    },
  };

  const hold = calculateHoldWorth(state, { state });
  // 10 * 150 = 1500 — the near buyer's quote, not the remembered 300 far bid.
  assert.equal(hold.totalWorth, 1500);
  assert.equal(hold.hasUnsellable, false);
  assert.equal(hold.text, 'HOLD 10/40 · ≈ 1,500 cr');
});

test('Cargo nobody nearby buys counts as 0 and flags unsellable', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const near = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_near' } };
  const state = {
    playerId: 1,
    player: {
      credits: 500,
      cargo: {
        capVolume: 40,
        usedVolume: 15,
        items: {
          cmdty_ore_iron: 10,
          cmdty_obscure_waste: 5, // nobody buys this
        },
      },
    },
    entities: new Map([[1, player], [2, near]]),
    entityList: [player, near],
    economy: {
      markets: {
        station_near: { cmdty_ore_iron: { lastSell: 100 } },
      },
    },
  };

  const hold = calculateHoldWorth(state, { state });
  // iron = 10 * 100 = 1000; obscure waste = 0; hasUnsellable = true
  assert.equal(hold.totalWorth, 1000);
  assert.equal(hold.hasUnsellable, true);
  assert.equal(hold.text, "HOLD 15/40 · ≈ 1,000 cr · some cargo can't be sold");
});

test('Hold worth quotes only the free units of a commodity with sealed freight', () => {
  const mission = {
    id: 'fuel-freight',
    type: 'cargo_delivery',
    status: 'active',
    preloadedCargo: true,
    destStationId: 'station_tethys',
    params: { cmdtyId: 'cmdty_fuel_cells', qty: 8, sealAccounted: true, sealedRemaining: 8 },
  };
  const state = {
    player: { cargo: { capVolume: 250, usedVolume: 10, items: { cmdty_fuel_cells: 10 } } },
    economy: { markets: { station_tethys: { cmdty_fuel_cells: { lastSell: 100 } } } },
    nav: { waypoint: { stationId: 'station_tethys' } },
    missions: { active: [mission] },
  };

  const hold = calculateHoldWorth(state, { state });
  assert.equal(hold.totalWorth, 200);
  assert.equal(hold.hasUnsellable, true);
  assert.equal(hold.text, "HOLD 10/250 · ≈ 200 cr · some cargo can't be sold");

  mission.status = 'completed';
  const after = calculateHoldWorth(state, { state });
  assert.equal(after.totalWorth, 1000);
  assert.equal(after.hasUnsellable, false);
});

test('Hold value follows the mission top-level destStationId', () => {
  // missionsData carries the canonical destination at mission.destStationId.
  // The destination's quote (400) must win over the nearer station's (150).
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const near = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_near' } };
  const dest = { id: 3, type: 'station', alive: true, pos: { x: 900, z: 0 }, data: { stationId: 'station_dest' } };
  const state = {
    playerId: 1,
    player: {
      credits: 500,
      cargo: {
        capVolume: 40,
        usedVolume: 10,
        items: {
          cmdty_ore_iron: 10,
        },
      },
    },
    missions: {
      active: [
        { id: 'mission_haul_1', status: 'active', destStationId: 'station_dest' },
      ],
    },
    entities: new Map([[1, player], [2, near], [3, dest]]),
    entityList: [player, near, dest],
    economy: {
      markets: {
        station_near: { cmdty_ore_iron: { lastSell: 150 } },
        station_dest: { cmdty_ore_iron: { lastSell: 400 } },
      },
    },
    ui: {},
  };

  const hold = calculateHoldWorth(state, { state });
  assert.equal(hold.destStationId, 'station_dest');
  assert.equal(hold.totalWorth, 4000, 'destination quote 400 * 10, not the nearer 150');
  assert.equal(hold.text, 'HOLD 10/40 · ≈ 4,000 cr');
});

test('Nav waypoint still outranks the mission destination for hold value', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const wp = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_wp' } };
  const dest = { id: 3, type: 'station', alive: true, pos: { x: 900, z: 0 }, data: { stationId: 'station_dest' } };
  const state = {
    playerId: 1,
    player: {
      credits: 500,
      cargo: {
        capVolume: 40,
        usedVolume: 10,
        items: {
          cmdty_ore_iron: 10,
        },
      },
    },
    nav: { waypoint: { stationId: 'station_wp' } },
    missions: {
      active: [
        { id: 'mission_haul_1', status: 'active', destStationId: 'station_dest' },
      ],
    },
    entities: new Map([[1, player], [2, wp], [3, dest]]),
    entityList: [player, wp, dest],
    economy: {
      markets: {
        station_wp: { cmdty_ore_iron: { lastSell: 250 } },
        station_dest: { cmdty_ore_iron: { lastSell: 400 } },
      },
    },
    ui: {},
  };

  const hold = calculateHoldWorth(state, { state });
  assert.equal(hold.destStationId, 'station_wp');
  assert.equal(hold.totalWorth, 2500, 'waypoint quote 250 * 10 beats the mission 400');
});

test('Loose towed cargo on the Line counts and displays as + 1 towed', () => {
  const podEntity = {
    id: 99,
    type: 'payload',
    alive: true,
    data: {
      kind: 'payload',
      payloadType: 'cargo_pod',
      commodityId: 'cmdty_ore_iron',
      amount: 4,
    },
  };
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const near = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_near' } };

  const state = {
    playerId: 1,
    player: {
      credits: 0,
      cargo: {
        capVolume: 40,
        usedVolume: 8,
        items: {
          cmdty_ore_iron: 8,
        },
      },
      tether: {
        active: true,
        targetId: 99,
      },
    },
    entities: new Map([[1, player], [2, near], [99, podEntity]]),
    entityList: [player, near, podEntity],
    economy: {
      markets: {
        station_near: { cmdty_ore_iron: { lastSell: 120 } },
      },
    },
  };

  const hold = calculateHoldWorth(state, { state });
  // Hold: 8 * 120 = 960
  // Towed: 4 * 120 = 480
  // Total: 960 + 480 = 1440
  assert.equal(hold.used, 8);
  assert.equal(hold.cap, 40);
  assert.equal(hold.towedCount, 1);
  assert.equal(hold.totalWorth, 1440);
  assert.equal(hold.hasUnsellable, false);
  assert.equal(hold.text, 'HOLD 8/40 · ≈ 1,440 cr + 1 towed');
});

test('Book handover copy names what arrives, in plain words', () => {
  // FND-CONTENT-STORY-PAYS: the frag charges and the named parts are handed over, never
  // sold back to the pilot as homework — and no def id reaches the glass.
  const infested = EMBODIED_MISSIONS[1].bookContracts.find((c) => c.stepId === 'infested');
  assert.match(infested.brief, /Six frag charges are in ship stores/, 'the brief distinguishes ship stores from the trade hold');
  assert.doesNotMatch(infested.brief, /Buy frag/, 'no buy-your-own-ordnance detour');
  // b6ed99a7c3 moved giver/line off the beat reward into the named story part set:
  // reward.part selects the set, whose giver and per-hull row lines carry the copy.
  for (const beat of [STORY_BEATS[0], STORY_BEATS[2]]) {
    const set = STORY_PARTS[beat.reward.part];
    assert.ok(set && set.giver, `beat ${beat.beat} names its giver`);
    const lines = [...Object.values(set.byHull).flat(), ...set.any].map((r) => r.line);
    assert.ok(lines.length > 0, `beat ${beat.beat} part set has giver lines`);
    for (const line of lines) {
      assert.ok(line.split(/\s+/).length <= 12, 'one line, twelve words or fewer');
      assert.doesNotMatch(line, /mod_|wpn_|bomb_/, 'no def id in the giver line');
    }
  }
});

test('Hold panel row worth helper gives row format', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const near = { id: 2, type: 'station', alive: true, pos: { x: 120, z: 0 }, data: { stationId: 'station_near' } };
  const state = {
    playerId: 1,
    player: {
      cargo: {
        items: {
          cmdty_ore_iron: 8,
        },
      },
    },
    entities: new Map([[1, player], [2, near]]),
    entityList: [player, near],
    economy: {
      markets: {
        station_near: { cmdty_ore_iron: { lastSell: 120 } },
      },
    },
  };

  const price = resolveCargoSellPrice(state, { state }, 'cmdty_ore_iron');
  assert.equal(price.unitSell, 120);
  const rowWorth = 8 * price.unitSell;
  assert.equal(rowWorth, 960);
});
