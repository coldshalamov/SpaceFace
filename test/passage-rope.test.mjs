import assert from 'node:assert/strict';
import test from 'node:test';
import { openingFlight } from './helpers/opening-flight.mjs';

for (const failure of ['broken', 'adrift']) {
  test('the first latch moves to one reachable free rock when its mark is ' + failure, t => {
    const { sim, state, pilot, bus, rail, ob, tick } = openingFlight(t);
    const first = state.entities.get(ob.rescue.ids.rock);
    const sample = sim.spawn({ type: 'wreck', mass: 25, radius: 5, pos: { x: pilot.pos.x + 20, z: pilot.pos.z },
      data: { missionTag: 'protected', contract47aSample: true } });
    const rock = sim.spawn({ type: 'asteroid', mass: 25, radius: 8, pos: { x: pilot.pos.x + 55, z: pilot.pos.z },
      data: { tetherable: true } });
    if (failure === 'broken') {
      first.alive = false;
      bus.emit('entity:killed', { id: first.id, killerId: pilot.id });
    } else first.pos.x = pilot.pos.x + 550;
    tick();
    assert.equal(rail._derelictId, rock.id);
    assert.equal(ob.rescue.ids.rock, rock.id);
    assert.equal(ob.beatDoneAt.rope, undefined);
    bus.emit('tether:latched', { ownerId: pilot.id, targetId: rock.id });
    const done = ob.beatDoneAt.rope;
    assert.ok(Number.isFinite(done));
    tick();
    bus.emit('tether:latched', { ownerId: pilot.id, targetId: rock.id });
    assert.equal(ob.beatDoneAt.rope, done);
    assert.equal(ob.rescue.current, 'swing');
    bus.emit('massline:throw', { payloadId: rock.id });
    assert.equal(ob.rescue.beats.swing.state, 'done');
    rail._finish();
    assert.ok(state.entities.get(rock.id)?.alive, 'the tutorial borrows the world rock');
    assert.ok(state.entities.get(sample.id)?.alive, 'custody is untouched');
  });
}
