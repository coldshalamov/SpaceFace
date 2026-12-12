import assert from 'node:assert/strict';
import test from 'node:test';
import { installAchievements } from '../src/systems/achievements.js';
import { CORSAIR_WING_BREAK_TICKS } from '../src/data/swarmBossTricks.js';
import { corsairs } from './helpers/swarm-wing.mjs';

for (const broken of [false, true]) test(`Corsair clear ${broken ? 'after two scatters' : 'by guns'} pays only earned marks`, t => {
  const { state, bus, scatter, step } = corsairs(t);
  const ledger = installAchievements({ state, bus, shell: null, voice: false,
    storage: { getItem() { return null; }, setItem() {} } });
  t.after(() => ledger.dispose());
  const beats = [], words = [], lines = [], marks = [];
  bus.on('hero:beat', beat => beats.push(beat));
  bus.on('swarm:word', row => words.push(row.word));
  bus.on('toast', row => lines.push(row.text));
  bus.on('feat:earned', row => marks.push(row.id));
  if (broken) {
    scatter();
    step(CORSAIR_WING_BREAK_TICKS);
    scatter();
    step();
    assert.equal(beats.filter(row => row.cause === 'wingBreak').length, 1);
    assert.equal(lines.filter(line => line === 'Five minds. Now none.').length, 1);
    assert.deepEqual(words.filter(word => word === 'FORMATION BROKEN'), ['FORMATION BROKEN']);
  }
  assert.ok(!marks.includes('corsair_break'));
  bus.emit('run:waveCleared', { wave: 10 });
  assert.equal(marks.includes('corsair_break'), broken);
});
