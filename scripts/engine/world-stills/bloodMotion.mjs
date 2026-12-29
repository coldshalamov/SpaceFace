// One direct-runtime Foundry flight. Keep the same table boundary as the browser worker:
// a live enemy that never makes it to the submitted frame must fail the sheet.
import { needsRoomPose } from '../../../src/core/entityQuery.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter, fillLightPicture } from '../../../src/core/renderTable.js';
import { getActivePoseFeed, setActivePoseFeed } from '../../../src/core/simPoseTable.js';
import { archetypeIndexOf } from '../../../src/data/archetypeKeys.js';
import { LIGHT_MARK_RGB } from '../../../src/render/lightSwarm.js';
import { fillCommittedLine } from '../../../src/runtime/combatLineFrames.js';
import { setSteeringView } from '../../../src/ui/racingControls.js';
import { resolveSteeringView } from '../../../src/systems/racingSteer.js';
import { collectJournalPresentationEntities } from '../../../src/world/journalEntities.js';

export function bloodMotion(c, pl) {
  const { state } = c, { brood, pack, bus } = c.system('battle');
  const { x, z } = pl.pos;
  setSteeringView(state, bus, 'overhead');
  // Start with live targets. Their deaths must create the real salvage that a second drone can weld.
  const pairs = [[-35, -33], [32, -68], [16, -121]];
  for (const [u, v] of pairs) brood.spawn('repair_drone', x + u + 11, z + v);
  c.step(120); // Let the welders finish their normal initial cooldown before the first wreck falls.
  const targets = pairs.map(([u, v]) => brood.spawn('repair_drone', x + u, z + v));
  brood.spawn('charger', x - 15, z - 165);
  brood.spawn('formation_drone', x + 56, z - 25);
  for (const side of [-1, 1]) {
    for (const [i, enemyId] of ['reaver_pirate', 'wasp_swarmer', 'lancer_sniper', 'detonator_dart'].entries()) {
      pack.spawn({ enemyId, x: x + side * (64 + i * 46), z: z + 18 - i * 28, vx: -side * 105, vz: 0 });
    }
  }
  const rock = c.spawn({ type: 'asteroid', pos: { x: x + 42, z: z + 36 }, vel: { x: -55, z: 0 },
    radius: 10, mass: 125, hull: 4000, hullMax: 4000, collides: true, data: { typeId: 'ast_common_rock', tetherPayload: true } });
  c.pilot((tick) => {
    if (tick === 12 || tick === 24 || tick === 36) {
      const t = targets[tick / 12 - 1];
      if (brood.pos(t)) pack.wound(`light:${t.slot}:${t.gen}`, 100, pl.id, 'direct');
    }
    if (tick === 22) c.system('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: pl.id, targetId: rock.id });
    if (tick === 48) setSteeringView(state, bus, 'racing');
    if (tick === 84) state.settings.video.motionReduce = true;
    return { keys: new Set([tick < 48 ? 'KeyW' : 'ShiftLeft']), aim: { x: pl.pos.x, z: pl.pos.z - 250 } };
  });
  // A pre-step lets the renderer see the first native rows while the room settles.
  return { preCaptureSteps: 1, strip: 9, holdFrames: 90, review: reviewBattle(state) };
}

function reviewBattle(state) {
  const table = createRenderTable({ shared: false });
  const writer = createRenderTableWriter(table, { include: needsRoomPose, archetypeOf: (_, e) => archetypeIndexOf(e),
    groups: { light: fillLightPicture, tether: fillCommittedLine } });
  const reader = createRenderTableReader(table);
  const previousFeed = getActivePoseFeed();
  const panels = [];
  let lastTick, lastEnd;
  return {
    publish(journal) {
      // Direct stills bypass the presentation runner. Both prepare and the final
      // motion reset request a fresh journal, even on the same simulation tick.
      if (journal?.getRebuildInProgress()) return;
      const rebuild = journal?.needsRebuild();
      if (rebuild && !journal.rebuildFrom(collectJournalPresentationEntities(state), state.tick)) {
        throw new Error('Foundry motion could not rebuild the presentation journal');
      }
      const end = journal?.getWriteSequence();
      if (!rebuild && lastTick === state.tick && lastEnd === end) return;
      writer.writeTick(state, state.tick, state.simTime, 0, journal);
      const { snapshot, advanced } = reader.read(performance.now());
      setActivePoseFeed({ active: snapshot.valid, snapshot, advanced, frame: state.tick, tableReader: reader });
      lastTick = state.tick;
      lastEnd = end;
      // A rebuild drops the old prefix. Give the publisher the new range,
      // otherwise it sees a gap and requests another rebuild every frame.
      if (rebuild) return {
        journal, journalStart: journal.getLastRebuildStart(), journalEnd: end,
        journalFullRebuild: true, journalRebuildGeneration: journal.getRebuildGeneration(),
      };
    },
    picture(owner, submitted) {
      const { camera, lightSwarm: swarm } = state.render;
      const slot = owner._snapshotFence.pair.slotB;
      const v = camera.position.clone();
      function visible(batch, i) {
        if (!batch.mesh.visible || !batch.mesh.material.visible || i >= batch.mesh.count) return false;
        v.fromArray(batch.matrices, i * 16 + 12).project(camera);
        return Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) <= 1;
      }
      let brood = 0, welds = 0, painted = 0, edge = 0;
      for (const batch of swarm?.batches.bodies || []) {
        if (!batch) continue;
        for (let i = 0; i < batch.count; i++) {
          if (!visible(batch, i)) continue;
          if (batch.plates) brood++;
          const { color, aGlow } = batch.mesh.geometry.attributes;
          if (batch.ball && color?.normalized && aGlow?.normalized) {
            painted++;
            if (Math.max(Math.abs(v.x), Math.abs(v.y)) >= .8) edge++;
          }
        }
      }
      const jaws = swarm?.batches.marks.jaws;
      for (let i = 0; i < (jaws?.count || 0); i++) {
        if (visible(jaws, i) && LIGHT_MARK_RGB.weld.every((c, j) => Math.abs(c - jaws.colors[3 * i + j]) < .001)) welds++;
      }
      panels.push({ tick: state.tick, view: resolveSteeringView(state), brood, welds, painted, edge,
        rope: slot?.tetherCount || 0, calm: !!state.settings.video.motionReduce,
        floor: !!owner._foundrySet?.root?.visible, submitted: submitted && slot?.tick === state.tick,
        drops: (swarm?.stats.droppedBodies || 0) + (swarm?.stats.droppedMarks || 0) + (swarm?.stats.badSkins || 0) });
    },
    report() {
      if (getActivePoseFeed()?.tableReader === reader) setActivePoseFeed(previousFeed);
      const missing = ['brood', 'welds', 'painted', 'edge', 'rope', 'calm'].filter(key => !panels.some(p => p[key]));
      for (const view of ['overhead', 'racing']) {
        if (!panels.some(p => p.view === view && p.brood && p.painted)) missing.push(view);
      }
      if (panels.length !== 9 || panels.some((p, i) => !p.submitted || !p.floor || p.tick <= panels[i - 1]?.tick)) missing.push('nine submitted Foundry panels');
      if (reader.lightDrops() || panels.some(p => p.drops)) missing.push('complete rows');
      return { ok: !missing.length, missing, panels };
    },
  };
}
