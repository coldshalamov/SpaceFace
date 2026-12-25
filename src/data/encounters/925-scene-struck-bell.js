import { defineEncounter } from './catalog.js';
import { createStruckBellRuntime } from '../../systems/struckBellRuntime.js';
import { customAmbientScene } from '../ambientScenes.js';

const { spec, encounterOrder, trigger, body } = customAmbientScene('struck_bell');
const { phases } = spec;
const offsets = [[-20, 150], [130, 160], [-140, -160]];
spec.cast.forEach((member, i) => { [member.dx, member.dz] = offsets[i]; });
spec.choices = [{"id": "a", "label": "Strike the practice bell", "playerLine": "I will release the marked stone toward your practice bell."}, {"id": "b", "label": "Hold Vael bearing · Choir disapproves", "playerLine": "I will hold a quiet bearing for eight measured readings."}, {"id": "c", "label": "Leave the lesson", "playerLine": "I will leave your practice set alone."}];
phases.length = 0;
body.choices = spec.choices;
body.primaryLine = "CANTOR: Our practice bell is not the Shrine’s song. Throw your stone, or log a bearing for Vael; the keepers will resent that record.";
body.receipts = {"a": "Your released stone struck the practice bell. The keepers heard the real impact; the Shrine’s song remains its own work.", "b": "You held the observer’s quiet bearing for eight measured readings. No song fragment was claimed.", "c": "You left Cantor’s practice lesson untouched."};

export const runtime = createStruckBellRuntime(spec);
export { spec, encounterOrder, trigger };
export default defineEncounter(trigger, body);
