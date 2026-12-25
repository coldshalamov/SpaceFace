import { deepFreeze, defineEncounter } from './catalog.js';
import { lazyVignette } from '../../systems/vignetteInterpreter.js';

// Campaign interludes share one approach and log sequence. Phase IDs are
// saved mid-scene. Only The Hand brings a skiff that keeps working nearby.
function interludePhases({ prop, hail, timeoutLine, log, skiff }) {
  const phases = [];
  const motion = skiff ? 'weave' : 'hold';
  if (skiff) phases.push({ id: 'spawn', verb: 'spawn', next: 'prop' });
  phases.push(
    { id: 'prop', verb: 'prop', ...prop, next: 'hail' },
    { id: 'hail', verb: 'say', line: hail, channel: 'info', primary: true,
      next: skiff ? 'work' : 'await_approach' },
  );
  if (skiff) phases.push({ id: 'work', verb: 'motion', seconds: 5, motion, next: 'await_approach' });
  phases.push({
    id: 'await_approach', verb: 'await', timeoutS: 480, timeoutLine,
    ...(skiff && { keepMotion: true }),
    steps: [{ kind: 'near', of: 'prop', dist: skiff ? 120 : 110 }],
    next: 'log_0',
  });
  for (let i = 0; i < log.length; i++) {
    const last = i + 1 === log.length;
    phases.push({ id: `log_${i}`, verb: 'say', line: log[i], channel: 'info', next: last ? 'done' : `beat_${i}` });
    if (!last) phases.push({ id: `beat_${i}`, verb: 'motion', seconds: 4, motion, next: `log_${i + 1}` });
  }
  phases.push({ id: 'done', verb: 'resolve', outcome: 'seen' });
  return phases;
}

export function defineInterlude(scene) {
  const { id, title, choice, skiff, hail, receipt } = scene;
  const factionId = 'faction_free';
  const choices = [{ id: 'a', ...choice }];
  const trigger = deepFreeze({
    id, tier: 'ambient', deck: 'civilian', weight: 1, zoneTypes: ['trade_lane'],
    script: 'selfRegistered', fallbackScript: 'whisper', pressureCost: 6,
    cooldownS: 900, proximity: true, rare: true, gates: { externalOnly: true },
  });
  let phases;
  const runtime = lazyVignette({
    id, title, factionId, start: skiff ? 'spawn' : 'prop',
    cast: skiff ? [{ role: 'hull_0', archetype: 'mule_trader', factionId, dx: 0, dz: 0, scanLabel: skiff }] : [],
    choices, timeoutChoice: 'a',
    get phases() { return phases ??= interludePhases(scene); },
  });
  const encounter = defineEncounter(trigger, {
    shape: { situation: 'salvage', place: 'trade_lane', twist: 'none', actor: skiff ? factionId : 'none' },
    livedVignette: true, motive: 'lane_courtesy', engagementTrigger: 'found',
    title, primaryLine: hail, factionId, choices, timeoutChoice: 'a', receipts: { seen: receipt },
  });
  return { trigger, runtime, encounter };
}
