// What the clerk says over a sale, a refusal or a short purse. CONTENT-STATION-FACES-DATA appends
// these after each face's own lines (brief section 9).
import { hash32 } from '../core/rng.js';
import { STATION_BY_ID } from './sectors.js';

export const COUNTER_LINES = Object.freeze({
  concourse: Object.freeze({
    sale: Object.freeze([
      'Counted twice. Agreed once.',
      "Chit's on the spike.",
      'Scale liked that one.',
      "Ink's dry. It's gone.",
      'Logged under your berth.',
      'Paid in full. Rare.',
      "Freight's somebody else's now.",
      "Tray's empty. Deal's done.",
    ]),
    refusal: Object.freeze([
      "We don't weigh that here. Not on this spike.",
      'No form for that. No form, no freight.',
    ]),
    short: Object.freeze([
      '{item} is {short} cr past your purse.',
      'The scale wants {short} cr more for {item}.',
    ]),
  }),
  smelter: Object.freeze({
    sale: Object.freeze([
      'Into the ladle. Paid.',
      "Slag's ours. The rest is yours.",
      'Weighed hot. Paid cold.',
      "Assay's fair. Pour's waiting.",
      'Stamped before it cooled.',
      "Gloves off. Deal's done.",
    ]),
    refusal: Object.freeze([
      "That won't melt. We don't buy what won't melt.",
      'Not for the furnace. The furnace has standards.',
    ]),
    short: Object.freeze([
      "{short} cr short on {item}. The pour won't wait.",
      "{item} costs {short} cr more. Heat's not free.",
    ]),
  }),
  plateshop: Object.freeze({
    sale: Object.freeze([
      'Within tolerance. Paid.',
      'Torqued, tagged, paid.',
      'Measured twice. Paid once.',
      "Fits the jig. It's yours.",
      "Bench signed. It's gone.",
      'Cut clean. Billed clean.',
    ]),
    refusal: Object.freeze([
      "Out of tolerance. The bench won't touch it.",
      'Wrong spec. The jig says no.',
    ]),
    short: Object.freeze([
      '{item}: {short} cr short. The torque wrench waits.',
      '{short} cr shy of {item}. Purse out of tolerance.',
    ]),
  }),
  claim: Object.freeze({
    sale: Object.freeze([
      'Dry weight. Paid.',
      'Bagged, sealed, sold.',
      "Dust's ours now.",
      "Shift ledger's square.",
    ]),
    refusal: Object.freeze([
      "Claim doesn't buy that. Claim barely buys ore.",
      'Not ore. Not ours.',
    ]),
    short: Object.freeze([
      "{short} cr short for {item}. Dust doesn't lend.",
      '{item} needs {short} cr more. The seal stays shut.',
    ]),
  }),
});

const COUNTER_FOR_TYPE = Object.freeze({ trade_hub: 'concourse', refinery: 'smelter', fab: 'plateshop', mining: 'claim' });

/**
 * One line from this station's counter ('sale' | 'refusal' | 'short'), the same one for the same
 * seed. '' where nobody has written for that kind of counter yet: the caller keeps its plain words.
 */
export function counterLine(stationId, kind, tokens = {}, seed = '') {
  const lines = COUNTER_LINES[COUNTER_FOR_TYPE[STATION_BY_ID.get(stationId)?.type]]?.[kind];
  if (!lines) return '';
  const short = Math.max(1, Math.ceil(Number(tokens.short) || 0)).toLocaleString('en-US');
  return lines[hash32(stationId, kind, seed) % lines.length]
    .replace('{short}', short).replace('{item}', tokens.item);
}
