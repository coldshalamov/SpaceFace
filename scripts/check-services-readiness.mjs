import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { AMMO_BATCH, serviceQuote, serviceReadinessRecommendation } from '../src/ui/station/serviceQuotes.js';

const servicesSource = readFileSync(new URL('../src/ui/station/serviceQuotes.js', import.meta.url), 'utf8');
const stationAppSource = readFileSync(new URL('../src/ui/station/stationApp.js', import.meta.url), 'utf8');

function baseState(overrides = {}) {
  return {
    fuel: { current: 40, max: 100 },
    ui: { docked: true, dockedStationId: 'station_helios' },
    player: {
      credits: 500,
      cargo: { usedVolume: 0, capVolume: 40, items: {} },
      insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false },
    },
    ...overrides,
  };
}

function playerShip(overrides = {}) {
  return {
    hull: 60,
    hullMax: 100,
    armorHp: 20,
    armorMax: 60,
    ...overrides,
  };
}

function checkRefuelQuoteAllowsPartialTopOff() {
  const state = baseState({ player: { ...baseState().player, credits: 200 } });
  const quote = serviceQuote('refuel', state, playerShip());

  assert.equal(quote.buttonLabel, 'Partial Refuel', 'underfunded refuel should be labeled as partial');
  assert.equal(quote.disabled, false, 'partial refuel should remain actionable when at least one fuel unit is affordable');
  assert.equal(quote.amount, 33, 'partial refuel should request only the affordable fuel amount');
  assert.equal(quote.cost, 198, 'partial refuel should quote only the emitted affordable amount');
  assert.match(quote.detail, /partial 33\/60u/i, 'refuel detail should show partial amount vs full missing fuel');
}

function checkRefuelQuoteOffersABrokePilotEmergencyFuelOnTheNote() {
  const state = baseState({ player: { ...baseState().player, credits: 0 } });
  const quote = serviceQuote('refuel', state, playerShip());

  // A broke pilot is never stranded: the pump gives the smallest useful fill and files it as debt.
  assert.equal(quote.disabled, false, 'a pilot with no credits can still leave the berth');
  assert.equal(quote.buttonLabel, 'Refuel on the Note', 'the button should say the fuel is borrowed');
  assert.equal(quote.amount, 8, 'only the emergency fill is offered, not a full tank');
  assert.equal(quote.cost, 0, 'nothing is charged now');
  assert.equal(quote.debtCr, 48, 'the debt should be the normal price of the emergency fill');
  assert.match(quote.detail, /48 cr debt/, 'the debt should be visible before the pilot agrees');
}

function checkPartialRepairQuoteSpendsOnlyCurrentCredits() {
  const state = baseState({ player: { ...baseState().player, credits: 50 } });
  const quote = serviceQuote('repair', state, playerShip());

  assert.equal(quote.buttonLabel, 'Partial Repair', 'underfunded repair should be labeled as partial');
  assert.equal(quote.disabled, false, 'partial repair should remain actionable when credits are positive');
  assert.equal(quote.cost, 50, 'partial repair quote should spend the current wallet');
  assert.match(quote.detail, /partial/i, 'repair detail should say the result is partial');
}

function checkAmmoQuoteRespectsWallet() {
  const state = baseState({
    player: {
      ...baseState().player,
      credits: 900,
      cargo: { usedVolume: 10, capVolume: 40, items: {} },
    },
  });
  const quote = serviceQuote('ammo', state, playerShip());

  assert(quote.amount > 0, 'ammo should be purchasable when some wallet and cargo room remain');
  assert(quote.amount < AMMO_BATCH, 'ammo purchase should be clipped by the wallet instead of overquoting 100 units');
  assert.equal(quote.cost, quote.amount * 12, 'ammo cost should match the actual amount that will be requested');
  assert.match(quote.detail, new RegExp('Magazine 0 → ' + quote.amount), 'ammo detail should show what the magazine will hold');
}

function checkInsuranceQuoteShowsDeductibleGate() {
  const state = baseState({ player: { ...baseState().player, credits: 200 } });
  const inactive = serviceQuote('insurance', state, playerShip());
  assert.equal(inactive.disabled, true, 'inactive insurance should be disabled when deductible is unaffordable');
  assert.match(inactive.disabledReason, /need 300 cr/i, 'insurance should show missing deductible credits');
  assert.match(inactive.detail, /recovery on/i, 'insurance detail should name the priced hull recovery');
  assert.match(inactive.detail, /deductible/i, 'insurance detail should name the deductible it charges');
  assert.match(inactive.detail, /cargo loss still applies/i, 'insurance detail should not imply cargo is protected');

  const activeState = baseState({
    player: {
      ...baseState().player,
      credits: 0,
      insurance: { rate: 0.6, deductibleCr: 500, insuredModules: true },
    },
  });
  const active = serviceQuote('insurance', activeState, playerShip());
  assert.equal(active.disabled, false, 'active insurance cancellation should stay free');
  assert.equal(active.buttonLabel, 'Cancel', 'active insurance should expose cancel action');
  assert.match(active.detail, /deductible/i, 'active insurance detail should preserve the deductible it covers');
  assert.match(active.detail, /cargo loss still applies/i, 'active insurance detail should preserve cargo-loss copy');
}

function checkInsuranceCancelIsConfirmed() {
  // This is a visible StationApp contract. serviceQuote only computes the active, free Cancel
  // quote; the live control must require an explicit confirmation before it emits ui:service.
  assert.match(stationAppSource, /vitalActHtml\('insurance'/,
    'the live Station vitals must expose the insurance action');
  assert.match(stationAppSource, /typeMap\s*=\s*\{[^}]*insurance:\s*'insurance'/,
    'the live Station must map the insurance vital to the canonical service type');
  assert.match(stationAppSource, /type === 'insurance'[\s\S]*confirm\(/,
    'active insurance cancellation must await the shared confirmation dialog');
  assert.match(stationAppSource, /title:\s*'Cancel hull insurance\?'/,
    'insurance cancellation confirmation must name the destructive action');
  assert.match(stationAppSource, /confirmLabel:\s*'Cancel Insurance'/,
    'insurance cancellation confirmation must name its destructive commit');
  assert.match(stationAppSource, /cancelLabel:\s*'Keep Insurance'/,
    'insurance cancellation confirmation must provide the safe escape');
  assert.match(stationAppSource, /if \(!ok\)[\s\S]{0,160}return;/,
    'declining insurance cancellation must return before a service intent is emitted');
}
function checkReadinessRecommendsPartialRefuel() {
  const state = baseState({
    fuel: { current: 10, max: 100 },
    player: { ...baseState().player, credits: 200 },
  });
  const rec = serviceReadinessRecommendation(state, playerShip({ hull: 100, armorHp: 60 }), ['refuel', 'repair']);

  assert.equal(rec.service, 'refuel', 'low fuel should recommend refuel first when hull is safe');
  assert.equal(rec.type, 'refuel', 'available low-fuel recommendation should be actionable');
  assert.equal(rec.amount, 33, 'readiness action should reuse the partial refuel quote amount');
  assert.equal(rec.actionLabel, 'Partial Refuel', 'readiness action should preserve the precise service label');
  assert.match(rec.reason, /Fuel is at 10%/i, 'readiness copy should state the fuel problem plainly');
}

function checkReadinessPrefersCriticalRepair() {
  const state = baseState({ fuel: { current: 90, max: 100 } });
  const rec = serviceReadinessRecommendation(state, playerShip({ hull: 20, hullMax: 100, armorHp: 20, armorMax: 60 }), ['refuel', 'repair']);

  assert.equal(rec.service, 'repair', 'critical hull should outrank non-critical service work');
  assert.equal(rec.type, 'repair', 'available critical repair should be actionable');
  assert.equal(rec.actionLabel, 'Repair Hull', 'readiness action should use the normal repair button label');
  assert.match(rec.title, /Repair before undock/i, 'critical repair should use explicit departure-blocking language');
}

function checkReadinessSurfacesUnavailableRefuel() {
  const state = baseState({ fuel: { current: 10, max: 100 } });
  const rec = serviceReadinessRecommendation(state, playerShip({ hull: 100, armorHp: 60 }), ['repair']);

  assert.equal(rec.service, 'refuel', 'low fuel should still surface when this station lacks refuel');
  assert.equal(rec.type, null, 'unavailable refuel recommendation should not emit a service action');
  assert.equal(rec.actionLabel, 'Unavailable', 'unavailable recommendation should render as disabled guidance');
  assert.match(rec.reason, /does not offer Refuel/i, 'unavailable recommendation should explain the station limitation');
}


function checkReadinessAllClear() {
  const state = baseState({ fuel: { current: 90, max: 100 } });
  const rec = serviceReadinessRecommendation(state, playerShip({ hull: 100, armorHp: 60 }), ['refuel', 'repair']);

  assert.equal(rec.service, null, 'healthy fuel and hull should not invent a service upsell');
  assert.equal(rec.type, null, 'all-clear recommendation should be non-actionable');
  assert.equal(rec.kind, 'ok', 'all-clear recommendation should be positive');
  assert.match(rec.reason, /Choose a job or trade route/i, 'all-clear copy should point back to the player-facing loop');
}

checkRefuelQuoteAllowsPartialTopOff();
checkRefuelQuoteOffersABrokePilotEmergencyFuelOnTheNote();
checkPartialRepairQuoteSpendsOnlyCurrentCredits();
checkAmmoQuoteRespectsWallet();
checkInsuranceQuoteShowsDeductibleGate();
checkInsuranceCancelIsConfirmed();
checkReadinessRecommendsPartialRefuel();
checkReadinessPrefersCriticalRepair();
checkReadinessSurfacesUnavailableRefuel();
checkReadinessAllClear();

console.log('Services readiness checks OK');
