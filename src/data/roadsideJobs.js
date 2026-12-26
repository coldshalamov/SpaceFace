// The roadside jobs: twelve bodies waiting beside the lanes, no paper and no board. One table says where each
// waits, what the bar calls it, and which world fact means it is spent. The jobs live in src/systems/plants/.
import { sectorLocalToGlobalForSector } from './sectorCoordinates.js';

const row = (plant, sectorId, x, z, title, payCr, ...done) => Object.freeze({
  plant, sectorId, title, payCr, done: Object.freeze(done),
  at: Object.freeze(sectorLocalToGlobalForSector({ x, z }, sectorId)),
});

export const ROADSIDE_JOBS = Object.freeze([
  row('jobFiveMinutesLate', 'sector_helios_prime', -1380, 1460, "Benny's bus has stalled", 1100, 'bennyOwesFreeStop'),
  row('jobBorrowedAccordingToYou', 'sector_helios_prime', 1620, 1420, 'A cradle on a repo line', 900, 'cradleReturned'),
  row('jobBellLoad', 'sector_ceres_belt', -1380, 1240, 'Runaway load, Ceres Bell', 1100, 'ceresBellTrue', 'ceresBellCracked'),
  row('heistNinthMouthDoor', 'sector_ceres_belt', 1460, 1280, 'The door in the Ninth Mouth', 7500, 'ninthMouthDoorOpened'),
  row('jobWrongAddress', 'sector_tethys_junction', 1240, -980, 'Blue crate, wrong dock', 1150, 'tethysClinicLight'),
  row('jobFreeLunch', 'sector_tethys_junction', -1260, 1080, "Ansel's lunch is on the train", 1200, 'anselDishChalked'),
  row('heistWholeString', 'sector_tethys_junction', 1180, 1140, 'The whole string', 5500, 'wholeStringHeistDone'),
  row('jobColdSideFurnace', 'sector_vesta_forge', -1240, -1160, 'Cracked coolant trench', 1500, 'vestaTrenchFixed'),
  row('jobPlateWithYourName', 'sector_vesta_forge', 1320, 1180, 'Hot plate, forty-five seconds', 1400, 'vestaPlateStamped'),
  row('heistWarshipPourPlate', 'sector_vesta_forge', 1460, -1180, 'Warship plate, still glowing', 9500, 'warshipPlateFitted'),
  row('jobSecondOwnerHull', 'sector_sker_haven', 1340, 1220, 'Half a ship on the Chop Line', 1600, 'skerPilotOwesYou', 'owesVaneFavor'),
  row('heistVanesOwnHull', 'sector_sker_haven', -1380, 1260, "Vane's own hull", 14000, 'vaneStance'),
]);

// What other moments leave on the world and must not lose: debts, marks, counts and one-time doings.
const MOMENT_FACTS = ['chartPencilMarks', 'junoJobTogether', 'junoRivalLastHail', 'pl07PendingFine',
  'pl100SeedlingPlanted', 'pl13PatternKnown', 'pl16Found', 'pl16KesslerTold', 'pl17Beaten', 'pl19HiddenMouthLit', 'pl19MainCracked', 'pl19TwinCracked',
  'pl20GotThereFirst', 'pl25Headcount', 'pl27NextPourBonus', 'pl31FormationAccepted', 'pl32BestDistanceWu',
  'pl33Disrespected', 'pl33Respected', 'pl34LitWindows', 'pl74ThirdColourStripe', 'pl76KeeperNod',
  'pl82OdaApproved', 'pl84HelpedBySector', 'pl87SawTrick', 'pl92CleanPass', 'pl97TobiasSilentCheck',
  'pl98MirrorSeen', 'tolliverRemembers', 'tumblerTownNoticed', 'tumblerVaultClaimed'];
const FACTS = Object.freeze([...ROADSIDE_JOBS.flatMap(job => job.done), ...MOMENT_FACTS]);
export const ROADSIDE_PLANTS = new Set(ROADSIDE_JOBS.map(job => job.plant));

// The clinic light has other colours; only green means the crate got home.
const spent = (world, fact) => (fact === 'tethysClinicLight' ? world[fact] === 'green' : !!world[fact]);

/** The job the bar is talking about: one still open in this sector, another every ten minutes. */
export function roadsideLead(state) {
  const world = state?.world;
  const open = ROADSIDE_JOBS.filter(job => job.sectorId === world?.currentSectorId && !job.done.some(fact => spent(world, fact)));
  if (!open.length) return null;
  const { plant: id, title, payCr, at } = open[Math.floor((Number(state.simTime) || 0) / 600) % open.length];
  return { id, title, payCr, x: at.x, z: at.z };
}

/** The one place world facts from moments are saved: the set ones and nothing else. Null while there are none. */
export function saveRoadside(world) {
  const kept = {};
  for (const fact of FACTS) if (spent(world, fact)) kept[fact] = structuredClone(world[fact]);
  return Object.keys(kept).length ? kept : null;
}

export function restoreRoadside(world, kept) {
  for (const fact of FACTS) {
    const value = kept?.[fact];
    if (value) world[fact] = structuredClone(value);
    else delete world[fact];
  }
}
