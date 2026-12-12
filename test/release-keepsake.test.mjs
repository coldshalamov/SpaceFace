import test from 'node:test';
import assert from 'node:assert/strict';
import { shift } from './helpers/furnace-shift.mjs';
import { applyCampaign47aSaveBlob, serializeCampaign47aState } from '../src/story/campaign47a/campaignSchema.js';
import { furnaceCableSliver } from '../src/story/campaign47a/campaignReceipts.js';
import { spineRoadFrom } from '../src/story/campaign47a/storySpine.js';

for (const route of ['coupling', 'strainer']) {
  test('one cable sliver follows a settled furnace shift through reload via the ' + route, t => {
    const h = shift(t);
    const hold = { ...h.state.player.cargo.items };
    const notes = [];
    h.bus.on('toast', p => { if (p.text?.includes('Cable sliver')) notes.push(p.text); });
    assert.equal(furnaceCableSliver(h.state), null);
    for (let i = 0; i < 3; i++) {
      if (route === 'coupling') h.move(i, 0);
      else {
        const pod = h.pod(i);
        pod.alive = false;
        h.bus.emit('entity:killed', { id: pod.id, entity: pod, killerId: 'npc' });
      }
    }
    assert.equal(furnaceCableSliver(h.state), null);
    h.clearMites();
    assert.equal(h.mission.status, 'completed');
    assert.equal(notes.length, 1);
    assert.ok(notes[0].includes(route));
    const restored = { story: {} };
    applyCampaign47aSaveBlob(restored, JSON.parse(JSON.stringify(serializeCampaign47aState(h.state.story.campaign47a))));
    assert.ok(furnaceCableSliver(restored).includes(route));
    assert.equal(spineRoadFrom(restored).cite.split('Cable sliver').length, 2);
    assert.deepEqual({ ...h.state.player.cargo.items }, hold);
  });
}
