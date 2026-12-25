// W1 comms-feed regression: four persistent receipts plus an ordinary line, then a repeated
// load. The durable act record is state.story.journeyActs, so Continue adds no live act row and
// the ordinary line keeps its slot under the four-line cap.
// Run: node --test test/w1-comms-feed.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createComms } from '../src/ui/comms.js';
import { missions as missionsProto } from '../src/systems/missions.js';
import { installDom, textOf, liveRows, liveText } from './helpers/arenaCommsDocument.mjs';

test('four persistent receipts cannot starve an ordinary line, and a repeated load adds no act row', () => {
  const dom = installDom();
  const bus = createBus();
  const state = {
    mode: 'station',
    ui: { docked: true },
    settings: {},
    nav: null,
    onboarding: null,
    simTime: 10,
    playerId: 1,
    player: { tether: { active: false } },
    entities: { get: () => null },
    factions: {},
    story: {
      beatIndex: 4,
      branch: 'traders',
      flags: {
        journey_act_I_announced: true,
        journey_act_II_announced: true,
        journey_act_III_announced: true,
      },
      journeyActs: { seen: ['I', 'II', 'III'], current: 'III' },
    },
  };
  const comms = createComms({ bus, state });
  try {
    for (let i = 1; i <= 4; i += 1) {
      bus.emit('comms:popup', {
        id: 'persist:' + i,
        sender: 'THE BOOK',
        text: 'Persistent line ' + i,
        category: 'story',
        persist: true,
        storyReceipt: true,
      });
    }
    bus.emit('comms:popup', { sender: 'CHN', text: 'Ordinary line survives', category: 'ambient' });
    const feed = dom.doc.getElementById('sf-comms');
    const active = liveRows(feed);
    assert.equal(active.length, 4, 'the live cap still holds four rows');
    assert.match(liveText(feed), /Ordinary line survives/,
      'the ordinary line is not inserted only to be evicted by the persistent receipts');
    assert.equal(active.filter((row) => /Persistent line/.test(textOf(row))).length, 3,
      'the oldest persistent receipt yields its live slot; the backlog still keeps it');

    // Continue twice on an already-announced act: journeyActs is the durable record, so the
    // load path republishes nothing and the ordinary line keeps its place.
    const system = {
      state,
      bus,
      _reconcileJourneyAct: missionsProto._reconcileJourneyAct,
      _publishJourneyAct: missionsProto._publishJourneyAct,
    };
    system._reconcileJourneyAct();
    system._reconcileJourneyAct();
    assert.match(liveText(feed), /Ordinary line survives/, 'the ordinary line survives repeated loads');
    assert.doesNotMatch(liveText(feed), /ACT III · THREE DOORS/, 'an announced act is not republished on load');
  } finally {
    comms.destroy();
    dom.restore();
  }
});
