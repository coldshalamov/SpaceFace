import test from 'node:test';
import assert from 'node:assert/strict';
import { audio } from '../src/audio/audioSystem.js';
const line = { active: true, targetId: 9, phase: 'loaded', load: 0.55, strain: 0.2,
  lineControl: true, reeling: true, lineLengthRate: -0.4, reelStrength: 0.6 };

test('the single mounted voice follows the same slack-to-capture transition', () => {
  const host = Object.create(audio);
  host.state = {
    mode: 'flight', playerId: 1,
    entities: new Map([[1, { id: 1, flags: {} }], [9, { id: 9, mass: 400 }]]),
    input: { moveZ: 0, moveX: 0 },
    player: { tether: { ...line, phase: 'slack', load: 0, strain: 0 } },
    settings: { video: {} },
  };
  host.rt = {
    ctx: { currentTime: 1, state: 'running' }, _paused: false,
    _elemNode: { disconnect() {} }, _elemCore: { render() {} },
    _elemVoice: { engineGain: 0, ropeGain: 0 }, sidechainDuck: 1, _priorityDuckEngine: 1,
  };
  host._pushElementaryVoices(0.25);
  const slack = { ...host.rt._elemVoice };
  assert.ok(slack.winchGain > 0 && slack.ropeGain < 0.01, 'moving winch over a whisper of slack cable');
  host.state.player.tether = { ...line, phase: 'capture' };
  host._pushElementaryVoices(0.25);
  const capture = host.rt._elemVoice;
  assert.ok(capture.ropeHz > slack.ropeHz);
  assert.ok(capture.ropeGain > slack.ropeGain);
});
