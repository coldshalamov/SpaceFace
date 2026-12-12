// Swarm pilot choices are presentation only; every pilot starts with the same run.
import { portraitAssetForContact } from './portraits.js';

export const SWARM_PILOT_LOOKS = Object.freeze([
  Object.freeze({ id: 'kessler', name: 'Kessler', portrait: portraitAssetForContact({portraitKey: 'kessler'}), livery: 'pilot_kessler', quip: 'Keep the scales honest.' }),
  Object.freeze({ id: 'rook', name: 'Rook', portrait: portraitAssetForContact({portraitKey: 'rook'}), livery: 'pilot_rook', quip: 'Put it on my tab.' }),
  Object.freeze({ id: 'voss', name: 'Voss', portrait: portraitAssetForContact({portraitKey: 'voss'}), livery: 'pilot_voss', quip: 'I know a shorter way through.' }),
  Object.freeze({ id: 'hale', name: 'Hale', portrait: portraitAssetForContact({portraitKey: 'hale'}), livery: 'pilot_hale', quip: 'Stay in formation.' }),
  Object.freeze({ id: 'mira', name: 'Mira', portrait: portraitAssetForContact({portraitKey: 'mira'}), livery: 'pilot_mira', quip: 'Let’s make our own route.' }),
  Object.freeze({ id: 'slate', name: 'Slate', portrait: portraitAssetForContact({portraitKey: 'slate'}), livery: 'pilot_slate', quip: 'I can fix what’s left.' }),
  Object.freeze({ id: 'drift', name: 'Drift', portrait: portraitAssetForContact({portraitKey: 'drift'}), livery: 'pilot_drift', quip: 'I’ll put it in the ledger.' }),
  Object.freeze({ id: 'quinn', name: 'Quinn', portrait: portraitAssetForContact({portraitKey: 'quinn'}), livery: 'pilot_quinn', quip: 'Count on me.' }),
]);
