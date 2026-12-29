// Everything that picks or marks an enemy knows swarm rows: Tab and the hand-off, the gun lead, stick assist,
// missile volleys, and on the page the lock mark, the target card and the telekinesis bracket.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { WEAPONS } from '../src/data/weapons.js';
import { nearestSelectableHostile, rankHostilesForTab, selectionMadeByPlayerEdge, tickSelection } from '../src/combat/targetSelect.js';
import { coneAimAssistTarget } from '../src/combat/aimAssist.js';
import { resolvePlayerGunTarget, tickAutoTarget } from '../src/combat/autoTargetMode.js';
import { createTargetTruth, projectTargetTruth } from '../src/combat/targetTruth.js';
import { queryPhysicalBodies } from '../src/combat/physicalEffects.js';
import { telekinesisEligible } from '../src/data/telekinesis.js';
import { createLightRowView } from '../src/render/lightCrowd.js';
import { resolveSelectionSigil } from '../src/render/selectionSigil.js';
import { drawnBodyForId } from '../src/ui/line/model.js';
import { targetDisplayName } from '../src/ui/targetPanel.js';
import { bodyOf, lightGrabOf } from '../src/core/battle/lightGrab.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { lineAcquisition } from '../src/ui/line/model.js';
import * as L from '../src/core/battle/battleLayout.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack;
const player = () => state.entities.get(state.playerId);
const table = () => h.runtime.getHelpers().lightTable();
const step = async (n = 1) => { for (let i = 0; i < n; i++) { player().flags.invuln = true; await h.send(1); } };

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) await step(4);
  pack = h.runtime.getHelpers().pack;
  h.registry.get('survivalWave')._light.nextAt = Infinity;
});
after(() => h?.dispose());

beforeEach(async () => {
  if (!pack) return;
  const p = player();
  pack.strike({ pos: { x: p.pos.x, z: p.pos.z }, radius: 6000, damage: 1e6, ownerId: state.playerId });
  await step(2);
  state.player.targetId = null;
  state.input.selectEdges = [];
  tickSelection(state);
});

/** Rows at offsets from the pilot in the nose's frame: [ahead, aside]. Held there, unhurt. */
async function rowsAt(...offsets) {
  const p = player();
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  const at = offsets.map(([a, b]) => ({ x: p.pos.x + c * a - s * b, z: p.pos.z + s * a + c * b }));
  for (const spot of at) pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, ...spot });
  await step(1);
  const t = table(), w = t.world;
  return at.map((spot) => {
    const row = lightGrabOf(state).nearestHostile(spot.x, spot.z, 60);
    assert.ok(row, 'row born');
    const i = Number(row.id.split(':')[1]);
    w.body.X[i] = spot.x - t.origin.x; w.body.Z[i] = spot.z - t.origin.z;
    w.body.VX[i] = w.body.VZ[i] = 0;
    return { id: row.id, slot: i };
  });
}
/** Refresh the grid after moving rows by hand. */
const regrid = () => table().world.call.grid();
const edge = (kind, more = {}) => {
  state.input.selectEdges = [{ kind, ...more }];
  tickSelection(state);
  state.input.selectEdges = [];
};
const kill = (row) => table().hit(row.slot, 1e6, L.C_SHOT, true);

test('Tab locks the row on the aim line, keeps it while neighbours shift, and the next press walks on', async () => {
  const p = player();
  const [ahead, beside] = await rowsAt([200, 0], [200, 90]);
  regrid();
  const aim = { x: p.pos.x + Math.cos(p.rot) * 200, z: p.pos.z + Math.sin(p.rot) * 200 };
  edge('tab', aim);
  assert.equal(state.player.targetId, ahead.id);
  assert.ok(selectionMadeByPlayerEdge(state));
  assert.equal(resolvePlayerGunTarget(state).id, ahead.id, 'the guns lead it');
  // The neighbour now sits nearer the ship: the lock does not move.
  const w = table().world, o = table().origin;
  w.body.X[beside.slot] = p.pos.x + Math.cos(p.rot) * 80 - o.x;
  w.body.Z[beside.slot] = p.pos.z + Math.sin(p.rot) * 80 - o.z;
  regrid();
  for (let i = 0; i < 20; i++) tickSelection(state);
  assert.equal(state.player.targetId, ahead.id);
  edge('tab', aim);
  assert.equal(state.player.targetId, beside.id);
});

test('a dead row ends the lock and hands it to the next row by the pointer', async () => {
  const [first, second] = await rowsAt([200, 0], [220, 60]);
  regrid();
  const spot = bodyOf(state, first.id).pos;
  edge('pick', { x: spot.x, z: spot.z });
  assert.equal(state.player.targetId, first.id);
  kill(first);
  assert.equal(bodyOf(state, first.id), null);
  state.input.aimWorld = { ...state.input.aimWorld, ...bodyOf(state, second.id).pos };
  tickSelection(state);
  assert.equal(state.player.targetId, second.id);
  kill(second);
  tickSelection(state);
  assert.equal(state.player.targetId, null);
});

test('the nearest hostile is a row when it is nearer than every ship, and the Tab list is short', async () => {
  const p = player();
  const many = Array.from({ length: 60 }, (_, i) => [150 + (i % 10) * 30, (Math.floor(i / 10) - 3) * 30]);
  for (const [a, b] of many) pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: p.pos.x + a, z: p.pos.z + b });
  await step(1);
  assert.ok(nearestSelectableHostile(state).lightRow);
  const ranked = rankHostilesForTab(state, { x: p.pos.x + 300, z: p.pos.z });
  const rows = ranked.filter((r) => r.e.lightRow);
  assert.ok(rows.length >= 24 && rows.length <= 32, `rows offered: ${rows.length}`);
});

test('stick assist takes a row in the cone and does not flick between neighbours', async () => {
  const p = player();
  const [a, b] = await rowsAt([300, -8], [300, 8]);
  regrid();
  const stick = p.rot;
  const first = coneAimAssistTarget(state, p, stick - 0.02);
  assert.equal(first.id, a.id);
  state.input.aimAssistTargetId = first.id;
  assert.equal(coneAimAssistTarget(state, p, stick + 0.01).id, a.id, 'a slightly better rival does not take it');
  assert.equal(coneAimAssistTarget(state, p, stick + 0.1).id, b.id, 'a clearly better one does');
  delete state.input.aimAssistTargetId;
});

test('a swarm volley deals its missiles over different rows', async () => {
  const def = WEAPONS.find((w) => w.swarmSeekers === true && w.tracking === 'homing');
  assert.ok(def, 'a swarm rack exists');
  const rows = await rowsAt([200, 0], [240, 30], [240, -30], [280, 60]);
  regrid();
  const spot = bodyOf(state, rows[0].id).pos;
  edge('pick', { x: spot.x, z: spot.z });
  const p = player();
  const weapons = h.registry.get('weapons');
  const saved = p.data.weapons;
  p.data.weapons = [{ ...saved[0], defId: def.id, tracking: 'homing', range: 900, _cooldown: 0, facing: 'front' }];
  p.data.cap = p.data.capMax = 1e6;
  p.data.combat.lockTarget = rows[0].id;
  p.data.combat.lockProgress = 1;
  p.data.combat.lockTargetGeneration = bodyOf(state, rows[0].id).occupantGeneration;
  const before = new Set(state.entityList.map((e) => e.id));
  weapons._serviceShip(p, true, true, 1 / 60, state, p.rot, null, null);
  const sent = state.entityList.filter((e) => !before.has(e.id) && e.type === 'projectile').map((e) => e.data.targetId);
  p.data.weapons = saved;
  assert.ok(sent.length > 1, `missiles: ${sent.length}`);
  assert.equal(new Set(sent).size, Math.min(sent.length, rows.length), sent.join(' '));
});

/** The page: no table, only the drawn picture and the mirrored selection. */
function pageState(row) {
  const t = table(), w = t.world;
  w.call.publish();
  const count = w.h[L.H_PN];
  const slot = { light: w.p.slice(0, count * L.P_W), lightCount: count, lightOriginX: t.origin.x, lightOriginZ: t.origin.z };
  const pair = { slotA: slot, slotB: slot, alpha: 1, spanS: 1 / 60 };
  const view = createLightRowView(() => pair);
  const me = player();
  return {
    playerId: state.playerId, simTime: state.simTime, tick: state.tick, settings: state.settings,
    entities: new Map([[state.playerId, me]]), entityList: [me], input: { aimWorld: { x: 0, z: 0 } },
    player: { targetId: row, targetKind: 'hostile', team: me.team },
    render: { rowBody: view.body, rowsNear: view.near },
  };
}

test('the page marks, names and brackets a row from the drawn picture alone', async () => {
  const [row] = await rowsAt([200, 0]);
  regrid();
  const sim = bodyOf(state, row.id);
  const page = pageState(row.id);
  assert.equal(lightGrabOf(page), null);
  const drawn = bodyOf(page, row.id);
  assert.ok(Math.hypot(drawn.pos.x - sim.pos.x, drawn.pos.z - sim.pos.z) < 0.5);
  assert.equal(targetDisplayName(drawn, { state: page }), sim.data.name);
  const truth = projectTargetTruth(page, createTargetTruth());
  assert.equal(truth.selectedId, row.id);
  assert.equal(resolveSelectionSigil(page)?.id, row.id);
  assert.equal(drawnBodyForId(page, row.id).pos.x, drawn.pos.x);
  const caught = queryPhysicalBodies(page, drawn.pos, 80, null, [], { readOnly: true, lightRows: 12 });
  assert.ok(caught.some((body) => body.id === row.id && telekinesisEligible(body, page.playerId)));
  // The sim takes the same one.
  const taken = lightGrabOf(state).near(drawn.pos, 80, [], { limit: 12 });
  assert.deepEqual(caught.map((b) => b.id).sort(), taken.map((b) => b.id).sort());
  assert.equal(bodyOf(page, 'light:9999:1'), null);
  // The Rope's circle: the sim's pick of a row outranks a mesh the page's own pick found near the pointer.
  const aim = { active: true, pickId: null, pickGeneration: null, screenX: 10, screenY: 10 };
  page.masslineAcquisition = { aim, validUntil: page.simTime + 1,
    selected: { targetId: row.id, pointerPick: true, status: 'ready' } };
  const own = { aim: { ...aim, pickId: 7 }, selected: { targetId: 7, status: 'ready' } };
  assert.equal(lineAcquisition(page, { ...own, aim }).selected.targetId, row.id);
});

test('G auto mode keeps its mark on a locked row and swings the nose gun round to it', async () => {
  const [row] = await rowsAt([-220, 0]);
  regrid();
  const spot = bodyOf(state, row.id).pos;
  edge('pick', { x: spot.x, z: spot.z });
  const p = player();
  const weapons = h.registry.get('weapons');
  const gun = p.data.weapons[0];
  gun._cooldown = 0;
  p.data.cap = p.data.capMax = 1e6;
  const had = new Set(state.entityList.map((e) => e.id));
  state.input.autoFire = true;
  state.input.fire = true;
  state.input.aimFromStick = false;
  tickAutoTarget(state, 1 / 60, h.runtime.bus);
  assert.equal(state.input.autoAim?.targetId, row.id);
  weapons.update(1 / 60, state);
  const mark = state.input.autoAim?.targetId;
  const sent = state.entityList.filter((e) => !had.has(e.id) && e.type === 'projectile');
  state.input.autoFire = state.input.fire = false;
  assert.equal(mark, row.id, 'the guns did not throw the mark away');
  const toward = sent.map((e) => e.vel.x * (spot.x - p.pos.x) + e.vel.z * (spot.z - p.pos.z));
  assert.ok(toward.some((v) => v > 0), `a round left toward the row behind: ${toward.join()}`);
});

test('the Tab key, through the live input system, locks a row', async () => {
  const [row] = await rowsAt([200, 0]);
  regrid();
  const spot = { ...bodyOf(state, row.id).pos };
  const at = () => ({ x: spot.x, z: spot.z, active: true, pickId: null, pickGeneration: null });
  const event = (d) => ({ kind: 'domEvent', d });
  player().flags.invuln = true;
  await h.send(1, event({ type: 'cursorProjection', x: spot.x, z: spot.z, tetherPointer: at() }),
    event(flightKeyDownDescriptor(state, { code: 'Tab' }, at)));
  await h.send(1, event(flightKeyUpDescriptor({ code: 'Tab' })));
  assert.equal(state.player.targetId, row.id);
  assert.equal(state.player.targetKind, 'hostile');
});
