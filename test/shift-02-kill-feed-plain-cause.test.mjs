// SHIFT-02 — the kill feed says "shot down" only for a confirmed gun kill, and an unknown ending
// is still unknown.
//
// The feed used to answer "Guns" for anything it could not classify: a kill with no cause, a burn
// or poison end, a slingshot body collision all read "You shot the X". Now a kill is a gun kill
// only when the cause is kinetic or the kill's origin is a weapon (a beam or an ion bolt stamps
// `generic`, because its damage class is neither kinetic nor explosive, but its origin names the
// gun). Every payload here is the one the live `combat.kill` emits.
import assert from 'node:assert/strict';
import test from 'node:test';

import { combat } from '../src/systems/combat.js';
import { WPN } from '../src/systems/enemySpawnSpec.js';
import { formatKillFeedEntry, killFeedSentence, resolveKillCauseLabel } from '../src/ui/killFeed.js';

const vec = (x, z) => ({ x, y: 0, z, copy(o) { this.x = o.x; this.y = o.y || 0; this.z = o.z; return this; } });

function boot() {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, pos: vec(0, 0), prevPos: vec(0, 0), vel: vec(0, 0), rot: 0, flags: {},
    data: { defId: 'ship_kestrel' }, hull: 100, hullMax: 140, armorHp: 0, armorMax: 30, shield: 40, shieldMax: 55, cap: 80, capMax: 80,
  };
  const state = {
    tick: 300, simTime: 5, playerId: 1, meta: { seed: 47 }, settings: { gameplay: { difficulty: 'standard' } }, content: {},
    player: { credits: 0, cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 100 }, stats: { kills: 0 } },
    story: { persistentCargo: [] }, entities: new Map([[1, player]]), entityList: [player], combat: {},
    world: { currentSectorId: 'sector_helios_prime', activeSector: { stations: [] } },
  };
  const killed = [];
  const listeners = new Map();
  const bus = {
    on(event, fn) { if (!listeners.has(event)) listeners.set(event, []); listeners.get(event).push(fn); return () => {}; },
    emit(event, payload) {
      if (event === 'entity:killed') killed.push(payload);
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
  combat.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  let next = 20;
  function kill(lethal, { killerId = 1, data = {} } = {}) {
    const id = next++;
    const victim = {
      id, type: 'ship', alive: true, team: 1, factionId: 'faction_reach', pos: vec(0, 80), vel: vec(0, 0),
      data: { defId: 'ship_drifter', shipClass: 'gunship', ...data },
      hull: 0, hullMax: 60, armorHp: 0, armorMax: 0, shield: 0, shieldMax: 0,
    };
    state.entities.set(id, victim); state.entityList.push(victim);
    combat.kill(victim, killerId, lethal);
    const payload = killed.at(-1);
    assert.equal(payload.id, id, 'the live emitter produced this payload');
    return { payload, entry: formatKillFeedEntry(payload, state) };
  }
  return { kill };
}

const weaponOfClass = (damageType) => [...WPN.values()].find((w) => w.damageType === damageType);
const weaponLethal = (weapon) => ({ origin: { kind: 'weapon', weaponId: weapon.id }, packet: { source: { kind: 'weapon', weaponId: weapon.id } } });

test('a kinetic gun kill reads "shot down"', () => {
  const { kill } = boot();
  const { payload, entry } = kill(weaponLethal(weaponOfClass('kinetic')));
  assert.equal(payload.presentation.cause, 'kinetic');
  assert.equal(entry.cause, 'Guns');
  assert.equal(killFeedSentence(entry), `You shot down the ${entry.victim}`);
  assert.match(killFeedSentence(entry), /^You shot down the /);
  assert.match(killFeedSentence({ ...entry, playerCaused: false }), / was shot down$/);
});

test('a beam or ion kill stamps generic but its origin is a weapon, so it is still a gun kill', () => {
  const { kill } = boot();
  for (const cls of ['energy', 'ion', 'thermal']) {
    const weapon = weaponOfClass(cls);
    const { payload, entry } = kill(weaponLethal(weapon));
    assert.equal(payload.presentation.cause, 'generic', `${cls} weapons stamp generic`);
    assert.equal(entry.cause, 'Guns', cls);
    assert.match(killFeedSentence(entry), /^You shot down the /, cls);
  }
});

test('a kill with no cause, or a burn end, is not called a gun kill', () => {
  const { kill } = boot();
  const bare = kill({});
  assert.equal(bare.payload.presentation.cause, 'generic');
  assert.equal(bare.entry.cause, 'Unknown');
  assert.equal(killFeedSentence(bare.entry), `You killed the ${bare.entry.victim}`);
  assert.doesNotMatch(killFeedSentence(bare.entry), /shot/);

  const burned = kill({ origin: { kind: 'status' } });
  assert.equal(burned.payload.cause, 'wasted', 'the live emitter stamps the attrition label');
  assert.equal(burned.entry.cause, 'Unknown');
  assert.doesNotMatch(killFeedSentence(burned.entry), /shot/);
  assert.equal(killFeedSentence({ ...burned.entry, playerCaused: false }), `The ${burned.entry.victim} died`);
});

test('a station is shot, not shot "down"', () => {
  const { kill } = boot();
  const { entry } = kill(weaponLethal(weaponOfClass('kinetic')), { data: { baseKind: 'outpost' } });
  assert.equal(entry.cause, 'Guns');
  assert.match(killFeedSentence(entry), /^You shot the /);
  assert.doesNotMatch(killFeedSentence(entry), /shot down/);
});

test('label rule on payload shapes the emitter cannot make today', () => {
  // Pinned here, not through the emitter: a hand-built payload only proves the label table.
  assert.equal(resolveKillCauseLabel(null), 'Unknown');
  assert.equal(resolveKillCauseLabel({}), 'Unknown');
  assert.equal(resolveKillCauseLabel({ cause: 'kinetic' }), 'Guns');
  assert.equal(resolveKillCauseLabel({ presentation: { cause: 'body_collision' } }), 'Unknown');
  assert.equal(resolveKillCauseLabel({ cause: 'generic' }), 'Unknown');
  assert.equal(resolveKillCauseLabel({ cause: 'generic', provenance: { kind: 'weapon', weaponId: 'x' } }), 'Guns');
  assert.equal(resolveKillCauseLabel({ cause: 'generic', provenance: { kind: 'collision' } }), 'Unknown');
  assert.equal(resolveKillCauseLabel({ cause: 'explosive' }), 'Blast');
});
