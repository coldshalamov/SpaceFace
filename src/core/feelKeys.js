// Off-by-default keys for gameplay changes while they are being built in the shared checkout.
//
// Several agents edit this one folder at once and all of them run the behaviour-lock replays. A
// gameplay change that is half built would turn every other agent's check red, so each one is
// written behind its own key here. The key stays false until the change lands: the landing commit
// deletes the key and its branch (the new behaviour becomes the only behaviour) and the lead
// re-records the replays in that same commit. A key that has landed must not linger here.
//
// Turning a key on while building:
//   node tests:            globalThis.__SF_FEEL__ = { bowlingKills: true }
//   behaviour-lock / sims: SF_FEEL=bowlingKills,pressTrap node scripts/engine/behaviour-lock.mjs ...
// Deterministic code only reads the key; it never reads wall time or Math.random.

const DEFAULTS = Object.freeze({
  /** R13-1: a Line-thrown hull strikes a hull under the terrain crumple law a thrown rock uses. */
  bowlingKills: false,
  /** R13-2: round-1 ammo between the start and the door, big enough to see. */
  roundOneAmmo: false,
  /** R13-3: Swarm Easy uses the Line's Easy help; an Easy press waits for the next window. */
  swarmEasyThrow: false,
  /** R13-6: the start press bites a hostile or a throw that enters its bed. */
  pressTrap: false,
  /** R45-MAW-CREDIT: the Maw pays full only for what the player fed it. */
  mawCredit: false,
  /** R45-MAW-AIM: a throw aimed roughly at the open jaw bends into it. */
  mawAim: false,
  /** R45-MAW-END: when a Swarm boss dies its pack routs and the round closes. */
  bossRout: false,
  /** R45-RUNOVER-BOSS: Run Over says how much the boss had left (only if it moves a replay digest). */
  runOverBossLine: false,
  /** LOOK-6: the start press is heard (only if it moves a replay digest). */
  pressAudio: false,
  /** ADVENTURE-1: the Wasp hull is warm before the first haul (only if it moves a replay digest). */
  waspWarm: false,
  /** ADVENTURE-3: the guide never tells a new pilot to shoot the lawful or onboarding cast. */
  guideQuiet: false,
  /** ADVENTURE-5: one short first-haul hint and a receipt that tells the truth. */
  firstHaulCopy: false,
  /** UI-JOB-1: the first Helios job has a one-line title (only if it moves a replay digest). */
  warmCargoTitle: false,
});

let envOverrides = null;
function readEnvOverrides() {
  if (envOverrides) return envOverrides;
  envOverrides = {};
  const raw = typeof process !== 'undefined' && process?.env ? process.env.SF_FEEL : '';
  if (raw) for (const name of String(raw).split(',')) if (name.trim()) envOverrides[name.trim()] = true;
  return envOverrides;
}

/** True when the named gameplay change is on. Unknown names are an error, not a silent false. */
export function feelKey(name) {
  if (!(name in DEFAULTS)) throw new Error(`feelKey: unknown key "${name}"`);
  const live = globalThis.__SF_FEEL__;
  if (live && live[name] != null) return live[name] === true;
  const env = readEnvOverrides();
  if (env[name]) return true;
  return DEFAULTS[name];
}

export const FEEL_KEY_NAMES = Object.freeze(Object.keys(DEFAULTS));
