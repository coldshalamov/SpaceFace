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
      'Off the scale. Next.',
      'Every last coin.',
      "Freight's somebody else's now.",
      "Tray's empty. Deal's done.",
    ]),
    refusal: Object.freeze([
      "I haven’t got a scale for that.",
      'Take that back off my counter.',
    ]),
    short: Object.freeze([
      'Short {short} cr for {item}.',
      'Another {short} cr buys the {item}.',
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
      'That’ll foul the whole pour.',
    ]),
    short: Object.freeze([
      "{short} cr short on {item}. The pour won't wait.",
      "{item} costs {short} cr more. Heat's not free.",
    ]),
  }),
  plateshop: Object.freeze({
    sale: Object.freeze([
      'Good fit. Paid.',
      'Torqued, tagged, paid.',
      'Measured twice. Paid once.',
      "Fits the jig. It's yours.",
      "Bench is clear. Next.",
      'Cut clean. Billed clean.',
    ]),
    refusal: Object.freeze([
      "Out of tolerance. The bench won't touch it.",
      'Won’t fit my jig.',
    ]),
    short: Object.freeze([
      '{item} stays here till I see {short} cr.',
      'You’re {short} cr shy of {item}.',
    ]),
  }),
  claim: Object.freeze({
    sale: Object.freeze([
      'Dry weight. Paid.',
      'Bagged, sealed, sold.',
      "Dust's ours now.",
      "That squares us.",
    ]),
    refusal: Object.freeze([
      "Try the yard. I buy rock.",
      'Not ore. Not ours.',
    ]),
    short: Object.freeze([
      "{short} cr short for {item}. No tabs.",
      'Another {short} cr and I’ll unseal the {item}.',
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
