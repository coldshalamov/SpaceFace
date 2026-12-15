// A narrow real-publisher harness for headless mesh and clock tests.
import { createDisplaySample } from '../../src/render/snapshotFence.js';
import { createPresentationWorld } from '../../src/render/presentationWorld.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../../src/core/renderTable.js';

export function displayFixture(world = null, capacity = 32, transfer = false) {
  const scene = world || createPresentationWorld({ capacity });
  const display = createDisplaySample();
  const table = createRenderTable({ capacity, shared: !transfer, transfer });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(transfer ? null : table, { transfer });
  let recycled;
  let tick = 0;
  function publish(bodies, time = tick / 60, epoch = 1, rate = 1) {
    const entities = new Map(bodies.map(e => [e.id, e]));
    if (!world) scene.updateFromEntities(bodies);
    writer.writeTick({ entities }, ++tick, time, tick, null, { stepCount: tick, rate });
    if (transfer) {
      recycled = writer.takeTransfer(recycled);
      if (!reader.acceptTransfer(recycled)) throw new Error("Invalid display transfer");
    }
    const { snapshot } = reader.read(tick);
    scene.applySharedPoseTable(snapshot, true, reader);
    display.publish(scene, time, epoch, { active: true, tableReader: reader, snapshot });
    display.sample(time);
    return display;
  }
  return { display, world: scene, publish, reader };
}
