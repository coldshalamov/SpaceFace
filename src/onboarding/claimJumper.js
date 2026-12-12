import { makeEnemySpawnSpec } from '../systems/enemySpawnSpec.js';

// The first ambush and its prebound visual stock use the same ship and mount layout.
export function claimJumperSpec(wing, pos, startedTick) {
  const spec = makeEnemySpawnSpec(wing ? 'wasp_swarmer' : 'reaver_pirate', 1, pos, { startedTick });
  if (!spec) return null;
  if (wing) {
    spec.name = "Claim Jumper's Wing";
    spec.hull = spec.hullMax = 60;
    spec.shield = spec.shieldMax = 0;
    spec.shieldRegenRate = 0;
    spec.data = spec.data || {};
    spec.data.onboarding = true;
    spec.data.onboardingRaidWing = true;
    // Its resolved kit keeps only the pulse mount — defanged in place so a hit stings
    // and never shoves the tow (impulsePerHit 0). Combat reads defId/dmg/rof at fire time.
    const mounts = Array.isArray(spec.data.weapons) ? spec.data.weapons : [];
    const pulse = mounts.find((w) => w && w.defId === 'wpn_pulse_laser_s');
    if (pulse) {
      pulse.dmg = 2; pulse.rof = 2; pulse.impulsePerHit = 0;
      spec.data.weapons = [pulse];
    } else {
      spec.data.weapons = [];
    }
    spec.data.ai = {
      ...(spec.data.ai || {}),
      roe: 'hold_fire', spawnContext: 'onboarding_raid', squadId: 'claim_jumper_wing',
    };
  } else {
    // Lesson body: real enough to be the fantasy (a hostile mid-raid), tuned so the taught
    // throw kills and a starter-gun refusal is a long deliberate grind.
    spec.hull = spec.hullMax = 150;
    // Crippled by the ram attempt: a slow drifter the starter hull can actually catch.
    spec.maxSpeed = 45;
    spec.combatSpeed = 40;
    // Real mass so the taught throw carries momentum: whip recoil scales with it
    // (momentum = mass x relSpeed), and a near-massless raider shrugs the lesson off.
    spec.mass = 220;
    spec.shield = spec.shieldMax = 0;
    spec.shieldRegenRate = 0;
    spec.data = spec.data || {};
    spec.data.name = 'Claim Jumper';
    spec.data.onboarding = true;
    spec.data.onboardingRaid = true;
    spec.data.weapons = [];
    // Dead in space after the ram attempt: no drive (a live AI velocity-drives the
    // hull every tick and cancels any tow), no guns — a drifting hulk to throw.
    spec.data.ai = {
      ...(spec.data.ai || {}),
      passive: true, roe: 'hold_fire', spawnContext: 'onboarding_raid', motive: 'crippled',
      // X-02: the wing answers for its crew — same squad marks the raider an own-wingmate
      // under fireDiscipline, so the wing's pulse never finds the tow.
      squadId: 'claim_jumper_wing',
    };
  }
  return spec;
}
