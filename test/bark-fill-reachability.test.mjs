import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BARKS, BARK_FACTIONS, BARK_SITUATIONS, BARK_EVENT_SITUATIONS, barkFor,
  HULL_RECOGNITION, hullRecognitionBarkFor,
  HISTORY_RECOGNITION, historyBarkFor,
  BAR_GREETING_BARKS, barGreetingBarkFor,
  BAR_APPROACH_BARKS, barApproachBarkFor,
  SECTOR_GREETING_BARKS, sectorGreetingBarkFor,
  WITNESS_CRIME_BARKS, witnessCrimeBarkFor,
  PURSUIT_BARKS, pursuitBarkFor,
  SURRENDER_BARKS, surrenderBarkFor,
  ESCAPE_TAUNT_BARKS, escapeTauntBarkFor,
  podHuntBarkFor,
  ORE_FLOOD_BARKS, oreFloodBarkFor,
  dockDeedBarkFor,
  rivalScavengerLineFor,
  witnessSeamLineFor,
  lawStepBarkFor,
  passengerBeatLine,
  TUMBLE_RAKE_BARKS, tumbleRakeBarkFor,
} from '../src/data/barks.js';
import { resolveBarkVoice, resolveVoiceRegister, identifyRegisterFromPcm, FACTION_VOICE_REGISTERS } from '../src/audio/barkVoice.js';
import { resolveFactionSting, resolveSectorBed } from '../src/audio/themeMatrix.js';

test('every faction line is distinct and selectable, including entries past the old 12-line cap', () => {
  const situations = [...BARK_SITUATIONS, ...BARK_EVENT_SITUATIONS];
  assert.deepEqual(Object.keys(BARKS).sort(), [...BARK_FACTIONS].sort());
  assert.ok(Object.isFrozen(BARKS));
  let longest = 0;
  for (const [faction, pack] of Object.entries(BARKS)) {
    assert.deepEqual(Object.keys(pack).sort(), [...situations].sort(), faction);
    assert.ok(Object.isFrozen(pack));
    for (const [situation, lines] of Object.entries(pack)) {
      const label = faction + '/' + situation;
      assert.ok(Array.isArray(lines) && Object.isFrozen(lines) && lines.length >= 12, label);
      assert.equal(new Set(lines).size, lines.length, label);
      longest = Math.max(longest, lines.length);
      for (const [i, line] of lines.entries()) {
        assert.ok(typeof line === 'string' && line.length && line === line.trim(), label);
        assert.equal(barkFor(faction, situation, i), line, label + '[' + i + ']');
      }
    }
  }
  assert.ok(longest > 12);
});

test('prototype-keyed ids take the documented fallback at every selector — never a crash or an inherited member', () => {
  // 'toString'/'constructor'/'__proto__' are valid strings a hostile or corrupted factionId can
  // carry; every corpus lookup must answer with its contracted fallback, not an Object.prototype
  // member, a TypeError, or the literal text "undefined". Guards are Object.hasOwn throughout.
  for (const key of ['toString', 'constructor', '__proto__']) {
    assert.ok(BARKS.faction_free.scan.includes(barkFor(key, 'scan', 0)), `barkFor(${key}) must speak faction_free`);
    assert.ok(BARKS.faction_scn.scan.includes(barkFor('faction_scn', key, 0)),
      `barkFor(faction_scn, ${key}) must fall back to the scan cell, not adopt a prototype member`);
    // The selector replaces {ship}/{class} tokens on the way out — compare post-replacement.
    const expectedHull = HULL_RECOGNITION.faction_free.map((l) => l.replace(/\{ship\}/g, 'that hull').replace(/\{class\}/g, 'hull'));
    assert.ok(expectedHull.includes(hullRecognitionBarkFor(key, 0, {})), `hullRecognitionBarkFor(${key}) must speak faction_free`);
    assert.ok(BAR_GREETING_BARKS.faction_free.any.includes(barGreetingBarkFor(key, key, 0)), `barGreetingBarkFor(${key}) must speak faction_free.any`);
    assert.ok(BAR_APPROACH_BARKS.faction_free.includes(barApproachBarkFor(key, 0)), `barApproachBarkFor(${key}) must speak faction_free`);
    // kills>0 qualifies the 'kills' family — a prototype key must still reach faction_free,
    // not return '' and silently eat the line on the live scan path.
    const expectedHistory = HISTORY_RECOGNITION.faction_free.kills.map((l) =>
      l.replace(/\{ship\}/g, 'that hull').replace(/\{kills\}/g, '2').replace(/\{captain\}/g, 'the captain'));
    assert.ok(expectedHistory.includes(historyBarkFor(key, { hasHistory: true, kills: 2 }, 0)), `historyBarkFor(${key}) must speak faction_free`);
    assert.equal(sectorGreetingBarkFor(key, 0), null, `sectorGreetingBarkFor(${key}) must return null for an unknown sector`);
    assert.equal(lawStepBarkFor(key), null, `lawStepBarkFor(${key}) must return null for an unknown event`);
    assert.equal(passengerBeatLine(key, 0), '', `passengerBeatLine(${key}) must return '' for an unknown kind`);
    assert.ok(WITNESS_CRIME_BARKS.faction_free.includes(witnessCrimeBarkFor(key, 0)), `witnessCrimeBarkFor(${key}) must speak faction_free`);
    assert.ok(PURSUIT_BARKS.faction_free.includes(pursuitBarkFor(key, 0)), `pursuitBarkFor(${key}) must speak faction_free`);
    assert.ok(SURRENDER_BARKS.faction_free.includes(surrenderBarkFor(key, 0)), `surrenderBarkFor(${key}) must speak faction_free`);
    assert.ok(ESCAPE_TAUNT_BARKS.faction_free.includes(escapeTauntBarkFor(key, 0)), `escapeTauntBarkFor(${key}) must speak faction_free`);
    assert.equal(podHuntBarkFor(key, key, 0), null, `podHuntBarkFor(${key}) must return null for an unknown key`);
    const expectedOre = ORE_FLOOD_BARKS.working.map((l) => l.replace(/\{ore\}/g, 'iron'));
    assert.ok(expectedOre.includes(oreFloodBarkFor(key, 0, 'iron')), `oreFloodBarkFor(${key}) must speak the working register`);
    assert.equal(dockDeedBarkFor(key, 0, { deed: 'x' }), null, `dockDeedBarkFor(${key}) must return null for an unknown tone`);
    assert.equal(rivalScavengerLineFor(key, 0), '', `rivalScavengerLineFor(${key}) must return '' for an unknown kind`);
    assert.equal(witnessSeamLineFor(key, 5), null, `witnessSeamLineFor(${key}) must return null for an unknown tracker`);
    assert.equal(resolveVoiceRegister(key).id, FACTION_VOICE_REGISTERS.faction_free.id, `resolveVoiceRegister(${key}) must fall back to faction_free`);
    assert.equal(resolveBarkVoice({ factionId: key, situation: 'scan', line: 'x' }).registerId, 'faction_free', `resolveBarkVoice(${key}) must fall back to faction_free`);
    assert.equal(resolveFactionSting(key), null, `resolveFactionSting(${key}) must return null`);
    assert.match(resolveSectorBed(key).id, /^bed_/, `resolveSectorBed(${key}) must take the hashed-bed path`);
  }
  assert.equal(identifyRegisterFromPcm(null), null, 'identifyRegisterFromPcm(null) must return null, not throw');
  assert.equal(identifyRegisterFromPcm([]), null, 'identifyRegisterFromPcm([]) must return null, not throw');
  // Index selectors wrap negatives into range like pickIndex — lines[-1] must never be null.
  assert.ok(TUMBLE_RAKE_BARKS.includes(tumbleRakeBarkFor(-1)), 'tumbleRakeBarkFor(-1) must wrap into the corpus');
  assert.ok(SECTOR_GREETING_BARKS.sector_helios_prime.includes(sectorGreetingBarkFor('sector_helios_prime', -2)),
    'sectorGreetingBarkFor(-2) must wrap into the sector cell');
});

test('restored runtime state bags re-home to null-prototype — record-derived keys write own keys', async () => {
  const { witnessState, observeStuntWitnesses, sampledStuntWitnesses } = await import('../src/combat/stuntWitnesses.js');
  const { barkDirector } = await import('../src/systems/barkDirector.js');

  // A restored save adopts titles.stuntWitnessing wholesale — every field the loop
  // dereferences normalizes instead of crashing the 60 Hz tick.
  const state = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: null, reports: 'corrupt', sequence: 'NaN', lastTick: 'x' } } } };
  const own = witnessState(state);
  assert.equal(Object.getPrototypeOf(own.episodes), null, 'episodes bag must be null-prototype');
  assert.deepEqual(own.reports, []);
  assert.equal(own.sequence, 0);
  assert.doesNotThrow(() => observeStuntWitnesses(state), 'a malformed restored bag must not crash the tick');

  // An own '__proto__' episode key (JSON round-trip) resolves the row, not Object.prototype.
  const restored = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: JSON.parse('{"__proto__":{"rootId":"__proto__","rootTick":0}}') } } } };
  witnessState(restored);
  const ep = restored.story.titles.stuntWitnessing.episodes;
  assert.equal(Object.getPrototypeOf(ep), null);
  assert.equal(ep['__proto__'].rootId, '__proto__', 'the restored row survives as an own key');
  assert.doesNotThrow(() => sampledStuntWitnesses(restored, { rootId: '__proto__', tick: 0 }),
    'a restored episode row must not crash the witness sampler');

  // Primitive episode values and null observer rows skip — they must not throw mid-tick.
  const prim = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: { root7: 7 } } } } };
  witnessState(prim);
  assert.doesNotThrow(() => sampledStuntWitnesses(prim, { rootId: 'root7', tick: 0 }),
    'a primitive episode value must skip, not throw');
  const nullRow = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: { r1: { observers: { w: null } } } } } } };
  witnessState(nullRow);
  assert.doesNotThrow(() => sampledStuntWitnesses(nullRow, { rootId: 'r1', tick: 0 }),
    'a null observer row must skip, not throw');

  // barkDirector.update re-homes restored plain-prototype bags through the public seam.
  const dir = Object.create(barkDirector);
  const dstate = { mode: 'flight', tick: 0, simTime: 0, playerId: 'p1', entities: new Map(), story: {}, settings: {}, combat: {},
    barkDirector: {
      entities: { toString: { entityId: 'e', said: {} } },
      ambientBySector: { toString: { quietSince: 0 } },
      stuntRecognition: { speakers: { toString: { titleEncounter: null, lines: [] } } },
    } };
  assert.doesNotThrow(() => dir.update(1 / 60, dstate));
  assert.equal(Object.getPrototypeOf(dstate.barkDirector.entities), null);
  assert.equal(Object.getPrototypeOf(dstate.barkDirector.ambientBySector), null);
  assert.equal(Object.getPrototypeOf(dstate.barkDirector.stuntRecognition.speakers), null);
  assert.equal(dstate.barkDirector.entities['toString'].entityId, 'e', 'restored rows survive the re-home');

  // raiderEscapesSaid: a 'toString' custody id speaks once then dedupes — a plain-proto bag
  // would read the inherited member and stay silent forever.
  const dir2 = Object.create(barkDirector);
  const estate = { mode: 'flight', tick: 0, simTime: 0, playerId: 'p1', entities: new Map(), story: {},
    barkDirector: { raiderEscapesSaid: {} } };
  dir2.state = estate;
  assert.equal(dir2._speakRaiderEscape({ custodyId: 'toString', qty: 2 }), true, 'the first escape report must speak');
  assert.equal(dir2._speakRaiderEscape({ custodyId: 'toString', qty: 2 }), false, 'the second must dedupe');
  assert.equal(Object.getPrototypeOf(estate.barkDirector.raiderEscapesSaid), null);
});

test('malformed values inside restored bags are dead data — no tick crash, no silent wedge', async () => {
  const {
    witnessState, observeStuntWitnesses, deliverWitnessReports, sendWitnessReports,
    boundStuntNarrative, qualifyStuntTitles, stuntDossierForNetwork, knownStuntTitles, observerProfile,
  } = await import('../src/combat/stuntWitnesses.js');
  const { bindStuntEvidence, unbindStuntEvidence } = await import('../src/combat/stuntEvidence.js');
  const { barkDirector } = await import('../src/systems/barkDirector.js');

  // The episodes bag itself can be a primitive — witnessState rebuilds it wholesale.
  const corruptOwn = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1', story: { titles: { stuntWitnessing: 7 } } };
  assert.doesNotThrow(() => witnessState(corruptOwn), 'a primitive restored bag must be rebuilt, not dereferenced');
  assert.equal(Object.getPrototypeOf(corruptOwn.story.titles.stuntWitnessing.episodes), null);

  // The parent hops are restored-state too — a truthy primitive at story/titles must not
  // TypeError the leaf write inside the 60 Hz tick.
  const primParents = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1', story: 7 };
  assert.doesNotThrow(() => witnessState(primParents), 'a primitive story must normalize, not throw');
  const primTitles = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1', story: { titles: 'x' } };
  assert.doesNotThrow(() => witnessState(primTitles), 'a primitive titles must normalize, not throw');

  // A live journal root plus malformed episode rows: the sweep must drop dead rows and the
  // root walk must replace them — not crash on row.rootTick or mint observers onto a number.
  const state = { mode: 'flight', tick: 10, simTime: 0, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: { junk: null, live: 7, stale: 'x', nan: { rootTick: NaN }, arr: [] }, reports: [], sequence: 0, lastTick: -1 } } } };
  const journal = bindStuntEvidence(state);
  journal.roots.set('live', { id: 'live', actorId: 'p1', tick: 0, sourceId: 's1', sourceLife: 'life:s1', nodes: [] });
  state.entities.set('p1', { id: 'p1', type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} });
  state.entities.set('s1', { id: 's1', type: 'payload', alive: true, pos: { x: 5, z: 0 }, data: {} });
  assert.doesNotThrow(() => observeStuntWitnesses(state), 'malformed episode rows must not crash the tick');
  assert.equal(state.story.titles.stuntWitnessing.episodes.junk, undefined, 'a null episode row is dropped by the sweep');
  assert.equal(state.story.titles.stuntWitnessing.episodes.nan, undefined, 'a non-finite rootTick can never expire — dropped');
  assert.equal(state.story.titles.stuntWitnessing.episodes.arr, undefined, 'an array row can never expire — dropped');
  assert.equal(typeof state.story.titles.stuntWitnessing.episodes.live, 'object', 'a primitive row at a live root is replaced');
  unbindStuntEvidence(state);

  // The report queue ejects null/primitive packets instead of crashing the delivery tick —
  // and a non-finite or unreachable deliveryTick cannot wedge one of the 8 slots forever.
  const delivery = { mode: 'flight', tick: 10, simTime: 0, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: {}, reports: [null, 7, {}, { deliveryTick: Infinity }, { deliveryTick: 1e15 }], sequence: 0, lastTick: -1 }, stuntIncidents: 'x' } } };
  assert.doesNotThrow(() => deliverWitnessReports(delivery, null));
  assert.deepEqual(delivery.story.titles.stuntWitnessing.reports, [], 'dead packets drain from the queue');

  // Senders skip null/primitive witness rows; narrative binding skips dead incident fields.
  const sender = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titles: { stuntWitnessing: { episodes: {}, reports: [], sequence: 0, lastTick: -1 },
      stuntIncidents: [null, { id: 'a', chain: [null, 7], witnesses: [null], reports: [null], reportedNetworks: 'x', titleIds: 5 }] } } };
  for (let i = 0; i < 9; i++) sender.story.titles.stuntIncidents.push(null);
  assert.doesNotThrow(() => sendWitnessReports(sender, { id: 'a', witnesses: [null, 7] }, null));
  assert.doesNotThrow(() => boundStuntNarrative(sender), 'null incident/chain/report rows must not crash the binder');
  assert.doesNotThrow(() => stuntDossierForNetwork(sender, 'net'), 'malformed title fields must not crash the dossier');
  assert.doesNotThrow(() => knownStuntTitles(sender, { id: 'o', type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} }),
    'malformed byId rows must not crash the known-title scan');

  // Qualify a real title through corrupted byId/stuntProgress/titlesSeen — the fields
  // normalize and the award still lands.
  const qualify = { mode: 'flight', tick: 1, entities: new Map(), playerId: 'p1',
    story: { titlesSeen: 5,
      titles: { byId: 7, stuntProgress: 'x',
        stuntIncidents: [], stuntWitnessing: { episodes: {}, reports: [], sequence: 0, lastTick: -1 } } } };
  assert.doesNotThrow(() => qualifyStuntTitles(qualify, { id: 'i1', trickId: 'bolas', consequence: { killed: true }, visibility: 'reported', tick: 1 }, null));
  assert.equal(qualify.story.titles.byId.title_bolas?.status, 'held', 'the bolas title still earns through normalized fields');
  assert.equal(qualify.story.titlesSeen.length, 1);

  // barkDirector: primitive/shapeless entity records, pending entries, and speaker rows are
  // rebuilt or dropped — a shapeless pending entry used to wedge the stunt-bark queue forever.
  const dir = Object.create(barkDirector);
  const dstate = { mode: 'flight', tick: 0, simTime: 0, playerId: 'p1', entities: new Map(), story: {}, settings: {}, combat: {},
    barkDirector: {
      entities: { e1: 7, e2: {} },
      stuntRecognition: { pending: [null, {}, 7, 'x'], recentTicks: [null], deliveredIds: [], speakers: { s1: 7 } },
      raiderEscapesSaid: { c1: 7 },
    } };
  dstate.entities.set('e1', { id: 'e1', type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: { ai: {} }, factionId: 'faction_scn' });
  dir.state = dstate; dir.helpers = { voice: { say: () => true } };
  assert.doesNotThrow(() => dir._speak(dstate.entities.get('e1'), 'warn', 'probe'), 'a primitive entity record must not crash _speak');
  assert.doesNotThrow(() => dir._speak({ id: 'e2', type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: { ai: {} }, factionId: 'faction_scn' }, 'warn', 'probe'),
    'a shapeless entity record must not crash _speak');
  const record = dstate.barkDirector.stuntRecognition;
  assert.equal(record.pending.length, 0, 'shapeless pending entries drain — the queue cannot wedge');
  assert.doesNotThrow(() => dir._advanceStuntBarks());
  record.pending.push({ id: 'q1', speakerIdentity: 's1', status: 'queued', expiresTick: 9999, tick: 0, eligibleTick: 0 });
  assert.doesNotThrow(() => dir._completeStuntBark(record.pending[0], 'voice'), 'a primitive speaker row must be rebuilt, not crash');
  assert.equal(typeof record.speakers.s1, 'object');
  assert.equal(dir._speakRaiderEscape({ custodyId: 'c1', qty: 2 }), true, 'a corrupt said row must not mute the custody id forever');

  // Array custody rows are dead data too — arrays pass typeof==='object' but dedupe nothing.
  const dir3 = Object.create(barkDirector);
  const estate3 = { mode: 'flight', tick: 0, simTime: 0, playerId: 'p1', entities: new Map(), story: {},
    barkDirector: { raiderEscapesSaid: { c2: [] } } };
  dir3.state = estate3;
  assert.equal(dir3._speakRaiderEscape({ custodyId: 'c2', qty: 1 }), true, 'an array said row must not mute the custody id');

  // A restored non-finite nextTick must not wedge the stunt-bark queue forever.
  const dir4 = Object.create(barkDirector);
  const wstate = { mode: 'flight', tick: 0, simTime: 0, playerId: 'p1', entities: new Map(), story: {}, settings: {}, combat: {},
    barkDirector: { stuntRecognition: { nextTick: NaN, pending: [], recentTicks: [], deliveredIds: [] } } };
  assert.doesNotThrow(() => dir4.update(1 / 60, wstate));
  assert.equal(wstate.barkDirector.stuntRecognition.nextTick, 0, 'a non-finite nextTick normalizes to 0');

  // A restored non-finite safeSince never satisfies the 72-tick settle gate — null re-arms it.
  const dir5 = Object.create(barkDirector);
  const nstate = { mode: 'flight', tick: 5, simTime: 0, playerId: 'p1', entities: new Map(), story: {}, settings: {}, combat: {},
    barkDirector: { stuntRecognition: { safeSince: 'Infinity', nextTick: 0, pending: [], recentTicks: [], deliveredIds: [] } } };
  assert.doesNotThrow(() => dir5.update(1 / 60, nstate));
  assert.equal(nstate.barkDirector.stuntRecognition.safeSince, null, 'a non-finite safeSince re-arms the settle gate');

  // A suppressed recognition entry must NOT mark the cited incident delivered — its incidentId
  // is the citation, not the recognition. voice + captions off drives the suppression path.
  const dir6 = Object.create(barkDirector);
  const sstate = { mode: 'flight', tick: 1000, simTime: 0, playerId: 'p1',
    entities: new Map(), story: {}, settings: { audio: { muted: true }, accessibility: { captions: false } }, combat: {},
    barkDirector: { stuntRecognition: { pending: [
      { id: 'q', incidentId: 'cited-incident', recognition: true, status: 'queued',
        speakerId: 's1', speakerLife: null, eligibleTick: 0, expiresTick: 2000, text: 'x' }],
      recentTicks: [], deliveredIds: [], nextTick: 0 } } };
  sstate.entities.set('s1', { id: 's1', type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} });
  const speakerLife = observerProfile(sstate, sstate.entities.get('s1')).lifeId;
  sstate.barkDirector.stuntRecognition.pending[0].speakerLife = speakerLife;
  dir6.state = sstate;
  dir6._advanceStuntBarks();
  assert.equal(sstate.barkDirector.stuntRecognition.pending.length, 0, 'the suppressed entry drains');
  assert.equal(sstate.barkDirector.stuntRecognition.deliveredIds.includes('cited-incident'), false,
    'a suppressed recognition must not consume the cited incident bark slot');
  sstate.barkDirector.stuntRecognition.pending.push(
    { id: 'q2', incidentId: 'own-incident', status: 'queued', speakerId: 's1', speakerLife,
      eligibleTick: 0, expiresTick: 3000, text: 'y' });
  dir6._advanceStuntBarks();
  assert.deepEqual(sstate.barkDirector.stuntRecognition.deliveredIds, ['own-incident'],
    'a real incident bark still records delivery');

  // A restored ambient row with non-finite nextAt suppresses a sector's greetings forever;
  // a restored non-finite post-combat silence permanently mutes flavor barks.
  const dir7 = Object.create(barkDirector);
  const astate = { mode: 'flight', tick: 0, simTime: 100, playerId: 'p1', entities: new Map(), story: {}, settings: {},
    world: { currentSectorId: 'sec1' },
    barkDirector: { ambientBySector: { sec1: { quietSince: 'x', lastAt: NaN, nextAt: Infinity, lastGap: null } },
      postCombatSilenceUntil: Infinity, entities: {}, stuntRecognition: {} } };
  dir7.state = astate;
  assert.equal(dir7._isSuppressed({ id: 'p2', pos: { x: 0, z: 0 } }, 'taunt', {}), false,
    'a non-finite post-combat silence must not suppress flavor barks forever');
  dir7._isSuppressed({ id: 'p2', pos: { x: 0, z: 0 } }, 'patrol-greeting', {});
  const amb = astate.barkDirector.ambientBySector.sec1;
  assert.deepEqual([amb.quietSince, amb.lastAt, amb.nextAt, amb.lastGap].map(Number.isFinite), [true, true, true, true],
    'ambient timing fields normalize to finite values');
  dir7._enterPostCombatSilence();
  assert.equal(Number.isFinite(astate.barkDirector.postCombatSilenceUntil), true,
    'a fresh combat outcome heals a corrupt silence horizon');
});
