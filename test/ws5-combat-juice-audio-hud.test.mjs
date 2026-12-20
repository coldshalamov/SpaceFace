// WS5 — moment-to-moment combat audio-visual juice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { RECIPES } from '../src/data/audioRecipes.js';
import {
  maxPlayerWeaponHeatRatio,
  stepWeaponHeatWarnCue,
  detectPowerSlotReadyTransitions,
  powerSlotCueStates,
  stepShieldRegenCueState,
  isEnvironmentalKillPayload,
} from '../src/audio/combatJuiceCues.js';

function recipe(id) {
  return RECIPES.find((r) => r && r.id === id) || null;
}

test('all five new juice recipes are registered with valid envelopes', () => {
  for (const id of ['sfx_wpn_overheat_vent', 'sfx_wpn_heat_warn', 'sfx_power_slot_ready', 'sfx_shield_regen_start', 'sfx_room_kill_punch']) {
    const r = recipe(id);
    assert.ok(r, `${id} registered`);
    assert.ok(r.gainEnvelope && Number.isFinite(r.gainEnvelope.attack) && Number.isFinite(r.gainEnvelope.release), `${id} envelope`);
    if (r.distortionAmount) assert.equal(r.distortionCurve, 'tanh', `${id} distortion parity`);
  }
  assert.ok(recipe('sfx_room_kill_punch').subBass, 'room kill carries the sub drop');
  assert.notEqual(recipe('sfx_shield_regen_start').baseFreq, recipe('sfx_shield_restore').baseFreq, 'regen start distinct from restore');
});

test('power slot transitions fire only on genuine cooling -> ready edges', () => {
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'cooling' }, { a: 'ready' })], ['a']);
  // Initial mount: no prior state — no cue.
  assert.deepEqual([...detectPowerSlotReadyTransitions({}, { a: 'ready' })], []);
  // Locked/empty/unaffordable slots never cue.
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'empty' }, { a: 'ready' })], []);
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'locked' }, { a: 'ready' })], []);
  // Still cooling or already ready — no edge.
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'cooling' }, { a: 'cooling' })], []);
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'ready' }, { a: 'ready' })], []);
  // Multiple slots finishing together all report.
  assert.deepEqual([...detectPowerSlotReadyTransitions({ a: 'cooling', b: 'cooling' }, { a: 'ready', b: 'ready' })].sort(), ['a', 'b']);
});

test('powerSlotCueStates reads the canonical cooldown writers', () => {
  const state = { simTime: 10, fields: { cooldowns: { well: 14, repulsor: 8 } }, player: { massSeed: { cooldownUntil: 12 } } };
  const slots = powerSlotCueStates(state);
  assert.equal(slots['fields.well'], 'cooling');
  assert.equal(slots['fields.repulsor'], 'ready');
  assert.equal(slots.massSeed, 'cooling');
  // an edge across one frame
  const later = powerSlotCueStates({ ...state, simTime: 15 });
  assert.deepEqual([...detectPowerSlotReadyTransitions(slots, later)].sort(), ['fields.well', 'massSeed']);
});

test('shield regen cue arms only on a real break in flight and fires exactly once', () => {
  const t = {};
  // healthy shields in flight — never fires
  assert.equal(stepShieldRegenCueState(t, { mode: 'flight', alive: true, shield: 50, shieldMax: 100 }), false);
  // break arms it
  assert.equal(stepShieldRegenCueState(t, { mode: 'flight', alive: true, shield: 0, shieldMax: 100 }), false);
  // first positive tick fires once
  assert.equal(stepShieldRegenCueState(t, { mode: 'flight', alive: true, shield: 3, shieldMax: 100 }), true);
  // and never again without a new break
  assert.equal(stepShieldRegenCueState(t, { mode: 'flight', alive: true, shield: 40, shieldMax: 100 }), false);
  // unshielded ship never arms
  const u = {};
  assert.equal(stepShieldRegenCueState(u, { mode: 'flight', alive: true, shield: 0, shieldMax: 0 }), false);
  assert.equal(stepShieldRegenCueState(u, { mode: 'flight', alive: true, shield: 0, shieldMax: 0 }), false);
  // dock / menu clears the arm — no false fire on relaunch
  const d = {};
  stepShieldRegenCueState(d, { mode: 'flight', alive: true, shield: 0, shieldMax: 100 });
  stepShieldRegenCueState(d, { mode: 'dock', alive: true, shield: 0, shieldMax: 100 });
  assert.equal(stepShieldRegenCueState(d, { mode: 'flight', alive: true, shield: 50, shieldMax: 100 }), false);
  // death clears the arm — a respawn with partial shields never false-fires
  const x = {};
  stepShieldRegenCueState(x, { mode: 'flight', alive: true, shield: 0, shieldMax: 100 });
  stepShieldRegenCueState(x, { mode: 'flight', alive: false, shield: 0, shieldMax: 100 });
  assert.equal(stepShieldRegenCueState(x, { mode: 'flight', alive: true, shield: 80, shieldMax: 100 }), false);
});

test('heat warning hysteresis fires once per arming with cooldown', () => {
  const t = {};
  assert.equal(stepWeaponHeatWarnCue(t, 0.5, 0), false);
  assert.equal(stepWeaponHeatWarnCue(t, 0.81, 1), true, 'crossing 80% fires');
  assert.equal(stepWeaponHeatWarnCue(t, 0.85, 1.5), false, 'no stutter while hot');
  assert.equal(stepWeaponHeatWarnCue(t, 0.6, 2), false, 'drop below 0.72 rearms silently');
  assert.equal(stepWeaponHeatWarnCue(t, 0.82, 2.1), false, 'cooldown blocks instant refire');
  assert.equal(stepWeaponHeatWarnCue(t, 0.82, 3.5), true, 'fires again after cooldown');
});

test('maxPlayerWeaponHeatRatio reads entity weapon mounts', () => {
  const state = { playerId: 1, entities: new Map([[1, { id: 1, weapons: [{ heat: 8, heatMax: 10 }, { heat: 1, heatMax: 10 }] }]]) };
  assert.ok(Math.abs(maxPlayerWeaponHeatRatio(state) - 0.8) < 1e-9);
  assert.equal(maxPlayerWeaponHeatRatio({}), 0);
});

test('environmental kill classifier matches room kills and rejects bullets and others kills', () => {
  for (const cause of ['thrown', 'terrain', 'collision', 'field', 'hazard', 'furnace', 'crusher', 'sinkhole', 'corona', 'reentry']) {
    assert.equal(isEnvironmentalKillPayload({ cause, killerId: 1 }, 1), true, cause);
  }
  assert.equal(isEnvironmentalKillPayload({ cause: 'direct', killerId: 1 }, 1), false, 'plain bullet kill');
  assert.equal(isEnvironmentalKillPayload({ cause: 'kinetic', killerId: 1 }, 1), false);
  assert.equal(isEnvironmentalKillPayload({ cause: 'thrown', killerId: 2 }, 1), false, 'someone elses rock');
  assert.equal(isEnvironmentalKillPayload({ cause: 'thrown' }, 1), false, 'unattributed');
  assert.equal(isEnvironmentalKillPayload({ cause: 'thrown', causedByPlayerId: 1 }, 1), true, 'player-caused attribution');
  assert.equal(isEnvironmentalKillPayload(null, 1), false);
});

test('weapons:vent has no HUD toast (player guns never vent now); audioSystem only sags a spooling railgun', () => {
  // Supersedes the WS5 vent-hiss wiring: Wave B deleted player heat, so hud.js's
  // player-only weapons:vent toast was dead and is removed. NPC vent feedback keeps
  // its owners (vfx _onWeaponVent, ships.js, and audioSystem's railgun sag below) —
  // no second voice, and never the generic ui_deny click.
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.ok(!hud.includes("on('weapons:vent'"), 'the dead player vent toast is gone from hud.js');
  const audio = readFileSync(new URL('../src/audio/audioSystem.js', import.meta.url), 'utf8');
  const asVent = audio.slice(audio.indexOf("bus.on('weapons:vent'"), audio.indexOf("bus.on('weapons:vent'") + 260);
  assert.ok(asVent.includes("phase === 'start'"), 'audio system sags a spooling railgun on the vent start');
  assert.ok(!/this\.play\(/.test(asVent), 'audio system is not a second voice for the vent');
  assert.ok(!asVent.includes("ui_deny"), 'generic deny click is never the vent voice');
});

test('shieldDown keeps the HUD flicker and the alert floor speaks once', () => {
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const block = hud.slice(hud.indexOf("on('shieldDown'"), hud.indexOf("on('shieldDown'") + 600);
  assert.ok(block.includes('sf-hud--blowout'), 'break flicker remains wired');
  assert.ok(!block.includes('alerts.raise'), 'the HUD yields notices to the alert floor');
});

test('live weapon _heat shape reads def heatMax (WS6 fix)', () => {
  const state = { playerId: 1, entities: new Map([[1, { id: 1, data: { weapons: [{ defId: 'wpn_pulse_laser_m', _heat: 82 }] } }]]) };
  const ratio = maxPlayerWeaponHeatRatio(state);
  assert.ok(ratio > 0.5, `live _heat shape reads hot (got ${ratio})`);
  assert.ok(ratio <= 1, 'ratio capped');
  // cold mount reads cold
  const cold = { playerId: 1, entities: new Map([[1, { id: 1, data: { weapons: [{ defId: 'wpn_pulse_laser_m', _heat: 0 }] } }]]) };
  assert.equal(maxPlayerWeaponHeatRatio(cold), 0);
});

test('bomb bay cooldowns feed the power-slot detent (WS6)', () => {
  const state = { simTime: 10, bombs: { cooldowns: { bay: 14 } } };
  const slots = powerSlotCueStates(state);
  assert.equal(slots['bombs.bay'], 'cooling');
  const later = powerSlotCueStates({ ...state, simTime: 15 });
  assert.deepEqual([...detectPowerSlotReadyTransitions(slots, later)], ['bombs.bay']);
});
