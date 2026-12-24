import assert from 'node:assert/strict';
import test from 'node:test';
import { deepReachBriefing } from '../src/story/campaign47a/deepReachBriefing.js';
import { getDeepReachOperation } from '../src/story/campaign47a/embodiedMissions.js';
import { harness, operationOffer } from './helpers/operationOffer.mjs';

const copy = value => structuredClone(value);
const withoutCopy = ({title, brief, ...terms}) => terms;
function cachedOffer(outcome = 'custody') {
  const h = harness(outcome), offer = operationOffer(h);
  offer.title = 'ASHFALL: SLUNG CORE'; offer.brief = 'OLD BRIEF';
  offer.params.reckoning = { rows: [{id:'b3_sling_in', mass:96, kind:'core'}], bodies: {historical:123} };
  offer.reward_cr = 2345; offer.collateral_cr = 78; offer.expiresAtEpoch = 987;
  return {h, offer, board:h.state.missions.boards[h.expected.stationId]};
}
for (const outcome of ['custody','force','free']) test(`cached ${outcome} copy refreshes without changing terms or parameter identity`, () => {
  const {h, offer, board} = cachedOffer(outcome), terms = withoutCopy(copy(offer)), params = offer.params;
  const rows = params.reckoning.rows, bodies = params.reckoning.bodies;
  h.state.story.campaign47a.flags.spine = {v:1,solved:{'6':{asset:'trader'}}};
  const expected = deepReachBriefing(getDeepReachOperation(outcome, h.expected.branch), rows);
  assert.equal(h.missions._syncEmbodiedStoryOffer({id:h.expected.stationId}, board, 900), true);
  const refreshed = board.slots.find(row=>row.id===offer.id);
  assert.equal(refreshed.title, expected.title.toUpperCase()); assert.equal(refreshed.brief, expected.brief);
  assert.doesNotMatch(refreshed.brief,/trader ballast/);
  assert.deepEqual(withoutCopy(refreshed), terms); assert.equal(refreshed.params, params);
  assert.equal(refreshed.params.reckoning.rows, rows); assert.equal(refreshed.params.reckoning.bodies, bodies);
  const snapshot = copy(board);
  for(let i=0;i<3;i++) assert.equal(h.missions._syncEmbodiedStoryOffer({id:h.expected.stationId},board,901+i),false);
  assert.deepEqual(board,snapshot); assert.equal(board.slots.find(row=>row.id===offer.id),refreshed);
});
test('active accepted operation and same-tag cached row remain untouched',()=>{
  const {h,offer,board}=cachedOffer();
  const active={...copy(offer),status:'active'}; h.state.missions.active.push(active);
  const before=copy(active), cached=copy(offer);
  assert.equal(h.missions._syncEmbodiedStoryOffer({id:h.expected.stationId},board,900),false);
  assert.deepEqual(active,before);assert.deepEqual(board.slots.find(row=>row.id===offer.id),cached);
  assert.equal(h.state.missions.active[0],active);
});
for(const [field,value] of [['source','other'],['stationId','other'],['type','other'],['storyOperation','other'],['destStationId','other'],['destSectorId','other'],['assetId','other']]) test(`mismatching cached ${field} is not rewritten`,()=>{
  const {h,offer,board}=cachedOffer();if(field==='assetId')offer.params.assetId=value;else offer[field]=value;
  const before=copy(offer);
  assert.equal(h.missions._syncEmbodiedStoryOffer({id:h.expected.stationId},board,900),false);
  assert.deepEqual(board.slots.find(row=>row.id===offer.id),before);
});
test('legacy absent callbacks do not invent current callback pieces',()=>{
 const {h,offer,board}=cachedOffer();delete offer.params.reckoning;
 const params=offer.params;
 assert.equal(h.missions._syncEmbodiedStoryOffer({id:h.expected.stationId},board,900),true);
 const fresh=board.slots.find(row=>row.id===offer.id);assert.equal(fresh.params,params);assert.equal(fresh.params.reckoning,undefined);assert.doesNotMatch(fresh.brief,/Nearby:/);
});
