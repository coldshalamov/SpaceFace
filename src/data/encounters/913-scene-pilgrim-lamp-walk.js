import { defineEncounter } from './catalog.js';
import { compileVignette } from '../../systems/vignetteInterpreter.js';
import { customAmbientScene } from '../ambientScenes.js';

const { spec, encounterOrder, trigger, body } = customAmbientScene('pilgrim_lamp_walk');
const { cast, choices, phases } = spec;
cast.forEach((member, index) => { member.dx = -90 * index; member.dz = 0; });
// Offer at rest; even late acceptance retains the finite column leg.
Object.assign(phases.find((phase) => phase.id === 'run'), { verb: 'noop' });
const offer = phases.find((phase) => phase.id === 'offer');
offer.motion = null;
offer.onChoice.a = 'escort_instruction';
const hail = 'CANTOR: Three lamps are ready. Will you follow the last through the dark?';
phases.find((phase) => phase.id === 'hail').line = hail;
body.primaryLine = hail;
phases.find((phase) => phase.id === 'a0').line = 'The lamp line waits for your answer.';
choices[1].label = 'Dismiss the cantor (-1 Choir standing)';
choices[1].playerLine = 'Your procession is not worth my time.';
choices[2].label = 'Decline the escort';
choices[2].playerLine = 'Not this passage. Keep your lamps together.';
const refusal = 'The cantor heard your dismissal and closed the channel.';
const decline = 'You declined the escort. The lamp line remains the crew\'s work.';
phases.find((phase) => phase.id === 'say_b').line = body.receipts.b = refusal;
phases.find((phase) => phase.id === 'say_c').line = body.receipts.c = decline;
choices[0].label = 'Escort the last lamp';
choices[0].playerLine = 'I will follow the last pilgrim and match its drift.';
const receipt = "You matched the last pilgrim's wake. The Choir acknowledges your escort.";
phases.find((phase) => phase.id === 'say_a').line = receipt;
body.receipts.a = receipt;
phases.push(
  { id: 'escort_instruction', verb: 'say', channel: 'info',
    line: 'CANTOR: Stay 60–180 m behind PILGRIM 3 and match its drift. Hold the wake for eight seconds once we\'re underway; wait for my acknowledgment.',
    next: 'escort_launch' },
  { id: 'escort_launch', verb: 'motion', motion: 'column', seconds: 1,
    next: 'escort_last_lamp' },
  { id: 'escort_last_lamp', verb: 'await', keepMotion: true, timeoutS: 120,
    timeoutLine: 'CANTOR: The escort ended unfinished. No courtesy is owed.',
    steps: [{ kind: 'trail', of: 'ship_2', min: 60, max: 180,
      maxRelSpeed: 8, holdS: 8, leaderProgress: 100 }],
    next: 'say_a' },
);

const compiledRuntime = compileVignette(spec);
export const runtime = Object.freeze({
  ...compiledRuntime,
  fire(d, live, state) {
    const axis = live.data && live.data.sceneAxis;
    const length = axis && Math.hypot(axis.ux, axis.uz);
    const ux = length > 0 && Number.isFinite(length) ? axis.ux / length : 1;
    const uz = length > 0 && Number.isFinite(length) ? axis.uz / length : 0;
    // Only initial spawn coordinates rotate. Native navigation owns every later pose.
    const aligned = { ...spec, cast: spec.cast.map((member) => ({
      ...member, dx: member.dx * ux - member.dz * uz,
      dz: member.dx * uz + member.dz * ux,
    })) };
    compileVignette(aligned).fire(d, live, state);
  },
});
export { spec, encounterOrder, trigger };
export default defineEncounter(trigger, body);
