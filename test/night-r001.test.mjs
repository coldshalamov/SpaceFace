import assert from 'node:assert/strict';
import test from 'node:test';

import { SquadCommander } from '../src/ai/squad.js';
import { ContactKind, ObjectiveKind } from '../src/ai/contracts.js';

// R001 parity pins for the landed hunks only: winner-only tactic selection (traced
// commanders still get the full sorted order), frozen merge first-objective /
// best-tether picks without sorting contacts, and the fused wounded-ward scan.

function memberDef(id, preferredRole, capabilities = ['drive', 'sensor', 'weapon']) {
  return { id, preferredRole, capabilities };
}

function perception(id, {
  hullFraction = 1,
  contacts = [],
  capabilities = ['drive', 'sensor', 'weapon'],
  pos = { x: 0, z: 0 },
} = {}) {
  return {
    tick: 60,
    self: {
      id,
      team: 1,
      pos,
      vel: { x: 0, z: 0 },
      rot: 0,
      hullFraction,
      disabled: false,
      tethered: false,
      capabilities,
      factionBehavior: null,
    },
    contacts,
    events: [],
  };
}

function objectiveContact(id, objectiveValue) {
  return {
    id,
    kind: ContactKind.OBJECTIVE,
    confidence: 1,
    hostile: false,
    objectiveValue,
    pos: { x: 0, z: 0 },
    tags: [],
  };
}

function tetherContact(id) {
  return {
    id,
    kind: ContactKind.TETHER,
    confidence: 0.9,
    hostile: false,
    exposed: true,
    ownedBySelf: true,
    pos: { x: 0, z: 0 },
    tags: ['cuttable_by_self'],
  };
}

test('untraced tactic selection matches the traced full sort across seeds (empty picture)', () => {
  const squadDef = {
    id: 'r001_parity_wing',
    doctrine: 'scavenger',
    faction: 'fixture',
    members: [memberDef(11, 'leader'), memberDef(12, 'striker')],
  };
  const frames = () => new Map([
    [11, perception(11, { pos: { x: 0, z: 0 } })],
    [12, perception(12, { pos: { x: 40, z: 0 } })],
  ]);
  const summarize = (result) => [...result.directives.values()]
    .map((directive) => [directive.memberId, directive.objective.kind, directive.objective.targetId]);

  for (let seed = 1; seed <= 12; seed++) {
    let tracedEntry = null;
    const traced = new SquadCommander({
      seed,
      config: { minTacticTicks: 0, switchMargin: 0 },
      trace: {
        emit: (entry) => {
          tracedEntry = {
            selectedId: entry.selected.id,
            candidates: entry.candidates.map((candidate) => [candidate.id, candidate.utility]),
          };
        },
      },
    });
    traced.registerSquad(squadDef);
    const plain = new SquadCommander({ seed, config: { minTacticTicks: 0, switchMargin: 0 } });
    plain.registerSquad(squadDef);

    const tracedResult = traced.update('r001_parity_wing', 60, frames());
    const plainResult = plain.update('r001_parity_wing', 60, frames());

    assert.equal(tracedEntry.candidates.length, 8, `seed ${seed}: all tactic candidates traced`);
    assert.equal(plainResult.tactic, tracedResult.tactic, `seed ${seed}`);
    assert.equal(plainResult.tactic, tracedEntry.selectedId, `seed ${seed}`);
    assert.equal(plainResult.tactic, 'hold_formation', `seed ${seed}: no contacts, no hostiles`);
    assert.deepEqual(summarize(plainResult), summarize(tracedResult), `seed ${seed}`);
    for (let i = 1; i < tracedEntry.candidates.length; i++) {
      const [prevId, prevUtility] = tracedEntry.candidates[i - 1];
      const [id, utility] = tracedEntry.candidates[i];
      assert.ok(prevUtility > utility
        || (prevUtility === utility && prevId.localeCompare(id) < 0),
      `seed ${seed}: traced candidates stay utility-desc, id-asc at ${i}`);
    }
  }
});

test('frozen merge keeps the sorted first-objective value; live merge keeps insertion order', () => {
  const caps = ['drive', 'sensor', 'weapon', 'tug'];
  const run = (freezeResults) => {
    let entry = null;
    const commander = new SquadCommander({
      seed: 47,
      config: { minTacticTicks: 0, switchMargin: 0, freezeResults },
      trace: { emit: (caught) => { entry = caught; } },
    });
    commander.registerSquad({
      id: 'r001_obj_wing',
      doctrine: 'scavenger',
      faction: 'fixture',
      members: [memberDef(11, 'leader', caps)],
    });
    commander.update('r001_obj_wing', 60, new Map([[11, perception(11, {
      capabilities: caps,
      contacts: [objectiveContact('obj_b', 0.9), objectiveContact('obj_a', 0.1)],
    })]]));
    return entry.candidates.find((candidate) => candidate.id === 'screen_tug_steal').utility;
  };

  const frozenUtility = run(undefined);
  const liveUtility = run(false);
  // Same seed, squad and tick, so the per-candidate jitter cancels: the frozen merge
  // reads obj_a (0.1) as the first objective in kind|stableId order, the live merge
  // reads obj_b (0.9) first, and screen_tug_steal weighs that value by 0.2.
  assert.ok(Math.abs((liveUtility - frozenUtility) - 0.16) < 1e-6,
    `expected a 0.16 first-objective delta, got frozen=${frozenUtility} live=${liveUtility}`);
});

test('frozen merge keeps the sorted best-tether tie; live merge keeps insertion order', () => {
  const caps = ['drive', 'sensor', 'weapon', 'counter_tether_cut'];
  const run = (freezeResults) => {
    const commander = new SquadCommander({
      seed: 47,
      config: { minTacticTicks: 0, switchMargin: 0, freezeResults },
    });
    commander.registerSquad({
      id: 'r001_tether_wing',
      doctrine: 'scavenger',
      faction: 'fixture',
      members: [memberDef(11, 'leader', caps)],
    });
    return commander.update('r001_tether_wing', 60, new Map([[11, perception(11, {
      capabilities: caps,
      contacts: [tetherContact('att_z'), tetherContact('att_a')],
    })]]));
  };

  const frozen = run(undefined);
  const live = run(false);
  assert.equal(frozen.tactic, 'cut_and_scatter');
  assert.equal(live.tactic, 'cut_and_scatter');
  assert.equal(frozen.directives.get(11).objective.targetId, 'att_a',
    'equal exposed/confidence tethers resolve to the first kind|stableId key when frozen');
  assert.equal(live.directives.get(11).objective.targetId, 'att_z',
    'equal exposed/confidence tethers keep the first sighting on the live path');
});

test('withdrawal ward is the lowest hull, ties by id, independent of perception map order', () => {
  const run = (hulls, reverse) => {
    const commander = new SquadCommander({
      seed: 47,
      config: { minTacticTicks: 0, switchMargin: 0 },
    });
    commander.registerSquad({
      id: 'r001_wounded_wing',
      doctrine: 'scavenger',
      faction: 'fixture',
      members: [memberDef(21, 'leader'), memberDef(22, 'striker'), memberDef(23, 'striker')],
    });
    const rows = [[21, hulls[0]], [22, hulls[1]], [23, hulls[2]]];
    if (reverse) rows.reverse();
    const perceptions = new Map(rows.map(([id, hullFraction]) => [id, perception(id, {
      hullFraction,
      pos: { x: id, z: 0 },
    })]));
    return commander.update('r001_wounded_wing', 60, perceptions);
  };

  const lowest = run([1, 0.3, 0.1], false);
  assert.equal(lowest.directives.get(23).objective.kind, ObjectiveKind.RETREAT);
  assert.equal(lowest.directives.get(23).objective.reason, 'wounded_corridor');

  const reversed = run([1, 0.3, 0.1], true);
  assert.equal(reversed.directives.get(23).objective.kind, ObjectiveKind.RETREAT);
  assert.equal(reversed.directives.get(23).objective.reason, 'wounded_corridor');

  const tie = run([1, 0.2, 0.2], false);
  assert.equal(tie.directives.get(22).objective.kind, ObjectiveKind.RETREAT);
  assert.equal(tie.directives.get(22).objective.reason, 'wounded_corridor',
    'equal hull fractions take the smaller id, matching the old sort order');
  assert.notEqual(tie.directives.get(23).objective.reason, 'wounded_corridor');
});

test('scratch reuse across updates leaves retained results unchanged (heal, then re-enter)', () => {
  const commander = new SquadCommander({
    seed: 47,
    config: { minTacticTicks: 0, switchMargin: 0 },
  });
  commander.registerSquad({
    id: 'r001_recycle_wing',
    doctrine: 'scavenger',
    faction: 'fixture',
    members: [memberDef(21, 'leader'), memberDef(22, 'striker'), memberDef(23, 'striker')],
  });
  const frames = (hull23) => new Map([
    [21, perception(21, { hullFraction: 1, pos: { x: 21, z: 0 } })],
    [22, perception(22, { hullFraction: 1, pos: { x: 22, z: 0 } })],
    [23, perception(23, { hullFraction: hull23, pos: { x: 23, z: 0 } })],
  ]);

  const first = commander.update('r001_recycle_wing', 60, frames(0.1));
  const firstObjective = first.directives.get(23).objective;
  assert.equal(firstObjective.kind, ObjectiveKind.RETREAT);

  const healed = commander.update('r001_recycle_wing', 61, frames(1));
  assert.equal(healed.directives.get(23).objective.kind, ObjectiveKind.HOLD);
  assert.equal(first.directives.get(23).objective, firstObjective,
    'a later update reusing squad scratch must not mutate the retained result');
  assert.equal(firstObjective.kind, ObjectiveKind.RETREAT);

  const rewounded = commander.update('r001_recycle_wing', 62, frames(0.1));
  assert.equal(rewounded.directives.get(23).objective.kind, ObjectiveKind.RETREAT);
  assert.notEqual(rewounded.directives, first.directives,
    'each update publishes its own directives map');
});
