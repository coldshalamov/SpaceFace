import test from 'node:test';
import assert from 'node:assert/strict';
import { createMorrow } from '../src/systems/morrow.js';
import { MORROW } from '../src/data/morrow.js';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { shift } from './helpers/furnace-shift.mjs';
import { applyCampaign47aSaveBlob, serializeCampaign47aState } from '../src/story/campaign47a/campaignSchema.js';

test('Morrow greets a returning hauler once, without changing the rescue or requiring a visit', t => {
  const h = shift(t);
  h.clearMites();
  for (let i = 0; i < 3; i++) h.move(i, 0);
  assert.equal(h.state.story.beatIndex, 2, 'no trip to Morrow required');
  const { sim, state } = checkpointFlight(t, [createMorrow()]);
  const rescuer = sim.registry.get('morrow');
  const player = state.entities.get(state.playerId);
  state.run.kind = 'adventure';
  const voice = [];
  sim.bus.on('morrow:voice', p => voice.push(p));
  const fly = d => {
    state.simTime += 8;
    state.tick += 480;
    player.pos = { x: MORROW.anchor.x + d, z: MORROW.anchor.z };
    rescuer.update(1 / 60, state);
  };
  const hail = seq => sim.bus.emit('scan:pulse', { scannerId: player.id, source: 'player-scanner',
    seq, pos: { ...player.pos }, radius: 240 });
  fly(65);
  hail(1);
  assert.equal(voice.at(-1).key, 'hello');
  const old = rescuer.serialize();
  assert.equal('heardPassengers' in old, false);
  rescuer.deserialize(old);
  fly(350);
  applyCampaign47aSaveBlob(state, serializeCampaign47aState(h.state.story.campaign47a));
  fly(65);
  assert.match(voice.at(-1).text, /Same engine. More passengers./);
  hail(2);
  assert.equal(voice.at(-1).key, 'armed');
  rescuer.deserialize(JSON.parse(JSON.stringify(rescuer.serialize())));
  fly(350);
  fly(65);
  assert.equal(voice.at(-1).key, 'welcome');
  assert.equal(voice.filter(p => p.key === 'passengers').length, 1);
});
