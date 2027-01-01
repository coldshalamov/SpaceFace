// Agent-facing ids for the UI bench. The page (`tools/ui-bench.js`) mounts `screen`.
// A shot id can be the screen id or a surface id from scripts/ui-grammar-surfaces.mjs.
// Backdrops are committed stills — the bench never boots the game to get a background.

export const BACKDROPS = Object.freeze({
  title: '../assets/ui/generated/title/hangar-x3.webp',
  shell: '../assets/ui/backdrops/backdrop-shell.jpg',
  // Rendered without the flight display. The hall is GitHub's own hall/hall-start.png (look.mjs hall-start); swap it when the hall changes.
  world: '../tools/bench-frames/helios.webp',
  foundry: '../tools/bench-frames/foundry.webp',
  space: '../assets/ui/backdrops/backdrop-space.jpg',
});

/** `ruleset` picks the Crucible run a draft/refit shot seeds (tools/ui-bench.js seedCrucibleShot).
 *  `drill` / `base` pick the populated seeds (seedDrillShot / seedBaseShot). `defeat` picks the
 *  Game Over fixture (seedGameOverShot): 'populated' mounts a real buildDefeatReceipt plate,
 *  'empty' the clean state. `seed` overrides the run seed a shot writes into state.meta.seed.
 *  `bestBuild` mounts the fit shot over a pilot whose best Swarm build is on the profile
 *  (seedBestBuildShot in tools/ui-bench.js), so the Best Swarm block is in the photograph.
 *  `marketHistory: 'none'` leaves a market shot without the trace the sim lane serves.
 *  @type {readonly {id: string, screen: string, backdrop: keyof typeof BACKDROPS, tab?: string, overlay?: string, focus?: string, row?: string, features?: string, ruleset?: string, chart?: string, route?: string, drill?: string, base?: string, manifestStake?: number, mobile?: string, defeat?: string, lawFine?: string, seed?: number, heldRanks?: boolean, bestBuild?: string, photo?: boolean, marketHistory?: string}[]} */
export const UI_BENCH_SHOTS = Object.freeze([
  { id: 'title', screen: 'mainMenu', backdrop: 'title' },
  // TITLE-01: the title with a life on file (the Adventure door reads Continue; New Game stands on it).
  { id: 'title-stopped', screen: 'mainMenu', backdrop: 'title', stopped: true },
  { id: 'title-save', screen: 'mainMenu', backdrop: 'title', saves: 'filed' },
  { id: 'mainMenu', screen: 'mainMenu', backdrop: 'title' },
  { id: 'new-game', screen: 'newGame', backdrop: 'title' },
  { id: 'newGame', screen: 'newGame', backdrop: 'title' },
  // fh2-feel-swarm-curve-31: a Swarm run mid-flight holding ranked picks, so the held-ranks
  // strip under the brief stats is in the photograph (tools/ui-bench.js seedCrucibleShot).
  { id: 'pause', screen: 'pause', backdrop: 'title', heldRanks: true },
  { id: 'pause-slow-machine', screen: 'pause', backdrop: 'title', heldRanks: true, slowOffer: true },
  // The Adventure pause carries sixteen rows, so it is the one that runs out of height at 720p.
  { id: 'pause-adventure', screen: 'pause', backdrop: 'world' },
  // fh2-converge-photo-mode-way-in: pause over the held world with Photo entered the way a
  // player does it (the real P keydown through pause's own window listener, tools/ui-bench.js),
  // so the clean frame — HUD hidden, photo bar up — is in the photograph.
  { id: 'pause-photo', screen: 'pause', backdrop: 'world', photo: true },
  { id: 'raceBoard', screen: 'raceBoard', backdrop: 'space' },
  { id: 'settings', screen: 'settings', backdrop: 'title' },
  // The GAMEPLAY tab, scrolled to the Line release-assist row and its marked default. Production
  // flags so the row is the enabled control a player meets, not the bench's legacy-profile disable.
  { id: 'settings-release-assist', screen: 'settings', backdrop: 'title', focus: 'Gameplay', row: 'Line release assist', features: 'production' },
  // CONTROLLER-1: the ACCESS tab at the handheld Large-text preset (130%) — the
  // Steam-Deck-class readability claim has to be a photograph, not an assertion.
  { id: 'settings-gameplay-end', screen: 'settings', backdrop: 'title', focus: 'Gameplay', row: 'Reset this page', features: 'production' },
  { id: 'settings-audio', screen: 'settings', backdrop: 'title', focus: 'Audio' },
  { id: 'settings-video', screen: 'settings', backdrop: 'title', focus: 'Video' },
  { id: 'settings-controls', screen: 'settings', backdrop: 'title', focus: 'Controls' },
  { id: 'settings-access', screen: 'settings', backdrop: 'title', focus: 'Access' },
  { id: 'settings-large-text', screen: 'settings', backdrop: 'title', focus: 'Access', textScale: 1.3 },
  { id: 'flight-large-text', screen: 'flight', backdrop: 'world', textScale: 1.3 },
  // `saves: 'filed'` loads with two lives on file (tools/ui-bench-saves.js); -empty is a fresh machine.
  { id: 'save-load', screen: 'saveLoad', backdrop: 'title', saves: 'filed' },
  { id: 'saveLoad', screen: 'saveLoad', backdrop: 'title', saves: 'filed' },
  { id: 'save-load-empty', screen: 'saveLoad', backdrop: 'title' },
  // Mid-run (Esc -> Save/Load): the same two lives on file, and Save here is live.
  { id: 'save-load-live', screen: 'saveLoad', backdrop: 'title', saves: 'filed', live: true },
  { id: 'help', screen: 'help', backdrop: 'title' },
  { id: 'codex', screen: 'codex', backdrop: 'title' },
  // The Figures tab over a lived-in Record: fourteen deeds, two already told (tools/ui-bench-record.js).
  { id: 'codex-record', screen: 'codex', backdrop: 'title', record: true },
  { id: 'mission-log', screen: 'missionLog', backdrop: 'title' },
  { id: 'missionLog', screen: 'missionLog', backdrop: 'title' },
  // Settled receipts open: a voided failure's refund, a race DNF, a forfeit, an expiry (tools/ui-bench-receipts.js).
  { id: 'mission-log-receipts', screen: 'missionLog', backdrop: 'title', receipts: true },
  { id: 'credits', screen: 'credits', backdrop: 'title' },
  { id: 'achievements', screen: 'achievements', backdrop: 'title' },
  { id: 'statistics', screen: 'statistics', backdrop: 'title' },
  { id: 'game-over', screen: 'gameOver', backdrop: 'title', defeat: 'populated', seed: 4242 },
  { id: 'gameOver', screen: 'gameOver', backdrop: 'title', defeat: 'populated', seed: 4242 },
  // The same screen with nothing recorded — the honest empty plate on a varied seed, not the
  // populated receipt with its fields blanked (tools/ui-bench.js seedGameOverShot).
  { id: 'gameOver-empty', screen: 'gameOver', backdrop: 'title', defeat: 'empty', seed: 7331 },
  { id: 'tech-tree', screen: 'techTree', backdrop: 'title' },
  { id: 'techTree', screen: 'techTree', backdrop: 'title' },
  // A career some hours in: six nodes researched and research points banked (tools/ui-bench.js).
  // The Pilot Tree (T): Adventure some hours in with points to spend; Swarm mid-run and on Run Over.
  { id: 'pilot-tree', screen: 'pilotTree', backdrop: 'title', pilotTree: 'adventure' },
  { id: 'pilot-tree-fresh', screen: 'pilotTree', backdrop: 'title', pilotTree: 'fresh' },
  { id: 'pilot-tree-swarm', screen: 'pilotTree', backdrop: 'title', pilotTree: 'swarm' },
  { id: 'pilot-tree-run-over', screen: 'pilotTree', backdrop: 'title', pilotTree: 'run-over' },
  { id: 'tech-tree-progress', screen: 'techTree', backdrop: 'title', research: ['tech_combat_basics', 'tech_strike_craft', 'tech_fire_control', 'tech_deflector_theory', 'tech_industrial_mining', 'tech_drive_tuning'] },

  { id: 'flight', screen: 'flight', backdrop: 'world' },
  { id: 'power-rail', screen: 'flight', backdrop: 'world' },
  // The lead entry on the power bar: Telekinesis first, its fill the recharge. ready / half / cooling.
  { id: 'power-rail-tk', screen: 'flight', backdrop: 'world', tk: 'half' },
  { id: 'power-rail-tk-ready', screen: 'flight', backdrop: 'world', tk: 'ready' },
  { id: 'power-rail-tk-cooling', screen: 'flight', backdrop: 'world', tk: 'cooling' },
  // Time nearly stopped (a Telekinesis cast): tools/ui-bench.js seeds state.timeScale=0.1,
  // so the HUD slow pass sets data-sf-timestop and radar/objective/cluster step back.
  { id: 'flight-timestop', screen: 'flight', backdrop: 'world', timestop: true, tk: 'ready' },
  // Packet 02 target truth: a hostile SELECTED while another hangs on the Massline and owns the guns
  // — the lead pip and the LINE TARGET tag ride the line's hull, not the selection.
  { id: 'flight-line-target', screen: 'flight', backdrop: 'world' },
  // ...and the same line with its shot BLOCKED (a rock or a hostile shield panel on the line): the pip is
  // struck through and the tag says so. Composition only; the query is tested in gun-line-denial.
  { id: 'flight-line-blocked', screen: 'flight', backdrop: 'world' },
  // A locked fighter on screen with the sim's lead drawn ahead of it: the pip, the radar mark and the lock circle agree.
  { id: 'flight-lead-pip', screen: 'flight', backdrop: 'world' },
  // Packet 02 contact marks: living hulls too small to read by silhouette wear one mark in the
  // radar's IFF shapes (triangle hostile, diamond friendly, square neutral worker); debris none.
  { id: 'flight-contacts', screen: 'flight', backdrop: 'world' },
  // The boost tank: a notch per kick. Full, one whole kick and a part of the next with a burner winding back, dry.
  { id: 'flight-boost-full', screen: 'flight', backdrop: 'world', boostTank: { hull: 'ship_warden', energy: 1 } },
  { id: 'flight-boost-part', screen: 'flight', backdrop: 'world', boostTank: { hull: 'ship_kestrel', energy: 0.5, burner: 0.4 } },
  { id: 'flight-boost-dry', screen: 'flight', backdrop: 'world', boostTank: { hull: 'ship_mule', energy: 0.12 } },
  // The phone deck over the flight HUD (ui-bench --phone). `mobile` is the pose a thumb holds.
  { id: 'mobile-flight', screen: 'mobileFlight', backdrop: 'world', mobile: 'idle' },
  { id: 'mobile-save-retry', screen: 'mobileFlight', backdrop: 'world', mobile: 'retry' },
  { id: 'mobile-stick', screen: 'mobileFlight', backdrop: 'world', mobile: 'stick' },
  { id: 'mobile-boost', screen: 'mobileFlight', backdrop: 'world', mobile: 'boost' },
  { id: 'mobile-brake', screen: 'mobileFlight', backdrop: 'world', mobile: 'brake' },
  { id: 'mobile-wheel', screen: 'mobileFlight', backdrop: 'world', mobile: 'wheel' },
  { id: 'mobile-wheel-pinned', screen: 'mobileFlight', backdrop: 'world', mobile: 'wheel-pinned' },
  { id: 'mobile-line', screen: 'mobileFlight', backdrop: 'world', mobile: 'line' },
  { id: 'mobile-mine', screen: 'mobileFlight', backdrop: 'world', mobile: 'mine' },
  { id: 'mobile-back', screen: 'mobileFlight', backdrop: 'world', mobile: 'back' },
  { id: 'crucibleHud', screen: 'crucibleHud', backdrop: 'foundry' },
  { id: 'comms-radial', screen: 'flight', overlay: 'comms', backdrop: 'world' },
  { id: 'comms', screen: 'flight', overlay: 'speaker', backdrop: 'world' },
  { id: 'flight-speaker', screen: 'flight', overlay: 'speaker', backdrop: 'world' },
  { id: 'wingman-radial', screen: 'flight', overlay: 'wingman', backdrop: 'world' },
  { id: 'hail-resident', screen: 'flight', overlay: 'hail-resident', backdrop: 'world' },
  // The Hitch ticket's moment: one answering contact in hail range and NOTHING selected — the HAIL
  // chip lights through hailTarget.js's nearest-contact watch. -offer is the channel the tap opens:
  // the scanner's real availability and offer builders, the prompt in the Stage's prompt slot.
  { id: 'flight-hail-chip', screen: 'flight', overlay: 'hail-chip', backdrop: 'world' },
  { id: 'flight-hail-offer', screen: 'flight', overlay: 'hail-offer', backdrop: 'world' },
  // Popups: the layers that rise over a screen — confirmation, find palette, tier-2 tooltip, dossier drawer.
  { id: 'popup-decision', screen: 'flight', overlay: 'decision', backdrop: 'world' },
  { id: 'popup-cargo', screen: 'flight', overlay: 'cargo', backdrop: 'world' },
  { id: 'popup-receipt', screen: 'flight', overlay: 'receipt', backdrop: 'world' },
  { id: 'popup-story-choice', screen: 'flight', overlay: 'story-choice', backdrop: 'world' },
  { id: 'popup-confirm-retire', screen: 'pause', heldRanks: true, overlay: 'confirm-retire', backdrop: 'title' },
  { id: 'popup-confirm', screen: 'station', overlay: 'confirm', backdrop: 'shell' },
  { id: 'swarm-run-card', screen: 'station', overlay: 'swarm-card', backdrop: 'shell' },
  { id: 'popup-confirm-danger', screen: 'station', overlay: 'confirm-danger', backdrop: 'shell' },
  { id: 'popup-find', screen: 'station', overlay: 'find', backdrop: 'shell' },
  { id: 'popup-tooltip', screen: 'station', overlay: 'tooltip', backdrop: 'shell' },
  { id: 'popup-dossier', screen: 'station', overlay: 'dossier', backdrop: 'shell' },
  // In-flight overlays (tools/ui-bench-overlays.js): the small surfaces a first-hour pilot meets over
  // the HUD — Swarm's teaching card, chain and round words, stunt column and kill feed; the alert
  // pills, the jettison confirm, the sector postcard, the tutorial card, the two prompt-deck
  // adapters, the hold plates; and the station's trade strip.
  // The Rope's lines, each beside the thing it names: three ships stuck to the haul, and round 1's crate;
  // then the pilot who is stuck: a dead ship to rope, and the ship his haul bounced off.
  { id: 'swarm-teach', screen: 'crucibleHud', overlay: 'teach-haul', backdrop: 'foundry' },
  { id: 'swarm-teach-wreck', screen: 'crucibleHud', overlay: 'teach-wreck', backdrop: 'foundry' },
  { id: 'swarm-teach-bounce', screen: 'crucibleHud', overlay: 'teach-bounce', backdrop: 'foundry' },
  { id: 'swarm-round1', screen: 'crucibleHud', overlay: 'teach', backdrop: 'foundry' },
  { id: 'swarm-practice', screen: 'crucibleHud', overlay: 'practice', backdrop: 'foundry' },
  { id: 'swarm-chain', screen: 'crucibleHud', overlay: 'swarm-chain', backdrop: 'foundry' },
  { id: 'swarm-edges', screen: 'crucibleHud', overlay: 'swarm-edges', backdrop: 'foundry' },
  { id: 'swarm-level', screen: 'crucibleHud', overlay: 'swarm-level', backdrop: 'foundry' },
  { id: 'swarm-crowd-100', screen: 'crucibleHud', overlay: 'swarm-crowd-100', backdrop: 'foundry' },
  { id: 'swarm-crowd-500', screen: 'crucibleHud', overlay: 'swarm-crowd-500', backdrop: 'foundry' },
  { id: 'swarm-roped-hit', screen: 'crucibleHud', overlay: 'swarm-roped-hit', backdrop: 'foundry' },
  { id: 'swarm-freight', screen: 'crucibleHud', overlay: 'swarm-freight', backdrop: 'foundry' },
  { id: 'swarm-haul-word', screen: 'crucibleHud', overlay: 'swarm-haul-word', backdrop: 'foundry' },
  { id: 'swarm-haul-burst', screen: 'crucibleHud', overlay: 'swarm-haul-burst', backdrop: 'foundry' },
  { id: 'swarm-combo', screen: 'crucibleHud', overlay: 'swarm-combo', backdrop: 'foundry' },
  { id: 'swarm-slam', screen: 'crucibleHud', overlay: 'swarm-slam', backdrop: 'foundry' },
  { id: 'swarm-slam-1', screen: 'crucibleHud', overlay: 'swarm-slam-1', backdrop: 'foundry' },
  { id: 'swarm-slam-2', screen: 'crucibleHud', overlay: 'swarm-slam-2', backdrop: 'foundry' },
  { id: 'swarm-slam-5', screen: 'crucibleHud', overlay: 'swarm-slam-5', backdrop: 'foundry' },
  // fh2-content-first-hour-zone-chapter-plates: round 11 opens zone two — THE WING in
  // stencil with its banked stars, the debut line and Kiln's chapter line on the slam.
  { id: 'swarm-slam-11', screen: 'crucibleHud', overlay: 'swarm-slam-11', backdrop: 'foundry' },
  { id: 'swarm-clear', screen: 'crucibleHud', overlay: 'swarm-clear', backdrop: 'foundry' },
  { id: 'swarm-floor', screen: 'crucibleHud', overlay: 'swarm-floor', backdrop: 'foundry' },
  { id: 'swarm-boss', screen: 'crucibleHud', overlay: 'swarm-boss', backdrop: 'foundry' },
  // fh2-feel-swarm-curve-17: the round's affixed champion wearing its stencilled
  // name + trick over its hull (and on the boss plate), fed through the live
  // juice HUD with a real stamped champion body in the entity bag.
  { id: 'swarm-champion', screen: 'crucibleHud', overlay: 'swarm-champion', backdrop: 'foundry' },
  { id: 'swarm-feed', screen: 'crucibleHud', overlay: 'feed', backdrop: 'foundry' },
  { id: 'swarm-tally', screen: 'crucibleHud', overlay: 'swarm-tally', backdrop: 'foundry' },
  { id: 'flight-alerts', screen: 'flight', overlay: 'alerts', backdrop: 'world' },
  // DSK-B8: the Adventure-flight collisions on one frame — the BLACKBOX RUNS instrument, the WANTED
  // banner over the Field Build chip, and the kill feed under the custody deck.
  { id: 'flight-hud-overlaps', screen: 'flight', overlay: 'hud-overlaps', backdrop: 'world' },
  { id: 'flight-jettison', screen: 'flight', overlay: 'jettison', backdrop: 'world' },
  { id: 'flight-postcard', screen: 'flight', overlay: 'postcard', backdrop: 'world' },
  { id: 'flight-tutorial-card', screen: 'flight', overlay: 'tutorial-card', backdrop: 'world' },
  { id: 'flight-first-use', screen: 'flight', overlay: 'first-use', backdrop: 'world' },
  { id: 'popup-inspection', screen: 'flight', overlay: 'prompt-inspection', backdrop: 'world' },
  { id: 'popup-tow', screen: 'flight', overlay: 'prompt-tow', backdrop: 'world' },
  { id: 'popup-recovery', screen: 'flight', overlay: 'prompt-recovery', backdrop: 'world' },
  // TIDY-3E: the live Ratchet bench card (8 choices) on page 2, reached with the real MORE key.
  { id: 'popup-rig-bench', screen: 'flight', overlay: 'prompt-rig-bench', backdrop: 'world' },
  { id: 'popup-rig-field', screen: 'flight', overlay: 'prompt-rig-field', backdrop: 'world' },
  { id: 'flight-focus-loss', screen: 'flight', overlay: 'focus-loss', backdrop: 'world' },
  { id: 'flight-world-hold', screen: 'flight', overlay: 'world-hold', backdrop: 'world' },
  { id: 'station-trade-cleared', screen: 'station', tab: 'market', overlay: 'trade-cleared', backdrop: 'shell' },

  { id: 'ship', screen: 'ship', backdrop: 'world' },
  // Footprint over a lived-in record (tools/ui-bench-footprint.js): wanted by default (heat T3 outside the
  // search zone, a bounty, three open chains), marked (a bounty only) and clean (a settled record).
  { id: 'footprint', screen: 'footprint', backdrop: 'world', footprint: 'wanted' },
  { id: 'footprint-marked', screen: 'footprint', backdrop: 'world', footprint: 'marked' },
  { id: 'footprint-clean', screen: 'footprint', backdrop: 'world', footprint: 'clean' },
  { id: 'range', screen: 'range', backdrop: 'world' },
  // The drone bestiary drawer, opened as a player would with its Bestiary key: the pilot's card for a drone.
  { id: 'range-bestiary', screen: 'range', backdrop: 'world', focus: 'Bestiary' },
  // The chart over the paused flight it was opened from: Helios Prime with its stations, the starter
  // seam's rocks and local traffic (tools/ui-bench-chart.js). `route` plots a course with the game's
  // own planner, the way ENGAGE ROUTE would find it.
  { id: 'chart', screen: 'galaxyMap', backdrop: 'space', chart: 'seeded' },
  { id: 'galaxyMap', screen: 'galaxyMap', backdrop: 'space', chart: 'seeded' },
  { id: 'chart-galaxy', screen: 'galaxyMap', focus: 'galaxy', backdrop: 'space', chart: 'seeded' },
  // fh2-d-chart-renderer: the same place at three scales of the one continuous zoom —
  // the whole system of sectors, the ship's sector, and the rocks beside the ship.
  { id: 'chart-system', screen: 'galaxyMap', focus: 'galaxy', backdrop: 'space', chart: 'seeded' },
  { id: 'chart-sector', screen: 'galaxyMap', focus: 'system', backdrop: 'space', chart: 'seeded' },
  { id: 'chart-local', screen: 'galaxyMap', focus: 'local', backdrop: 'space', chart: 'seeded' },
  { id: 'chart-route', screen: 'galaxyMap', focus: 'galaxy', backdrop: 'space', chart: 'seeded', route: 'sector_io_reach' },

  { id: 'station', screen: 'station', backdrop: 'shell' },
  { id: 'station-dock', screen: 'station', backdrop: 'shell' },
  // The four-door concourse. `station` itself lands on Jobs (first-dock); this shot asks navigate
  // for the hub so the bench can photograph the bay, not the board.
  { id: 'station-hub', screen: 'station', tab: 'concourse', backdrop: 'shell' },
  { id: 'station-shutter', screen: 'station', tab: 'concourse', backdrop: 'shell', shutterAt: 95 },
  // The Market as a docked player meets it: every listing carries the trace the sim lane serves
  // (seedMarketHistoryShot in tools/ui-bench-market.js).
  { id: 'station-market', screen: 'station', tab: 'market', backdrop: 'shell' },
  // The bare board, no price history: only a lane-less or failed backfill reads like this.
  { id: 'station-market-nohistory', screen: 'station', tab: 'market', backdrop: 'shell', marketHistory: 'none' },
  { id: 'station-shipworks', screen: 'station', tab: 'shipworks', backdrop: 'shell' },
  { id: 'rig-adventure', screen: 'station', tab: 'shipworks', rig: 'adventure', backdrop: 'shell' },
  // fh2-gap-build-round-trip fix: over a pilot whose best Swarm build (Gunline: +1 Shot flown
  // 2 / held 1, Bounce flown 2 / held 0, first ticket settled so Helios stocks Bank Shot) the
  // rig screen lists priced — the Best Swarm block must be in this photograph
  // (seedBestBuildShot in tools/ui-bench.js).
  { id: 'station-shipworks-fit', screen: 'station', tab: 'shipworks', backdrop: 'shell', bestBuild: 'gunline' },
  { id: 'station-shipworks-impound', screen: 'station', tab: 'shipworks', backdrop: 'shell', impound: 'lot' },
  { id: 'station-shipworks-ransom', screen: 'station', tab: 'shipworks', backdrop: 'shell', impound: 'ransom' },
  { id: 'station-industry', screen: 'station', tab: 'industry', backdrop: 'shell' },
  { id: 'station-contracts', screen: 'station', tab: 'contracts', backdrop: 'shell' },
  // POLISH-2: a routine-tier job (the board snapshot posts none), where the risk scale's reading
  // used to land directly above its own "ROUTINE" end stop.
  { id: 'station-contracts-routine', screen: 'station', tab: 'contracts', backdrop: 'shell', risk: 'routine' },
  // FIRST-DOCK-BOARD-1: a New Game Hitch's first Helios dock (race, Ice Volatiles and the starter job
  // posted by the game's own owner): the board leads with the pilot's own starter job.
  { id: 'station-contracts-first-dock', screen: 'station', tab: 'contracts', backdrop: 'shell', risk: 'firstDock' },
  // fh2-content-first-hour-episode-board-card + fh2-content-first-hour-yard-raid-round: the
  // Helios board with the yard-raid episode posted by the game's own starter sync from the
  // shipped episode table (the bench seeder's 'episode' kind settles the Hitch's first ticket
  // step, then runs the real sync — no synthetic offer).
  { id: 'station-contracts-episode', screen: 'station', tab: 'contracts', backdrop: 'shell', risk: 'episode' },
  // fh2-content-first-hour-sluice-run-episode: the same Helios board after the yard raid is
  // cleared — the real starter sync posts the Cinder Sluice run (episode two) from the shipped
  // table (the 'sluiceEpisode' seeder kind clears episode one in the save bag, then runs the
  // real sync — no synthetic offer).
  { id: 'station-contracts-episode-sluice', screen: 'station', tab: 'contracts', backdrop: 'shell', risk: 'sluiceEpisode' },
  { id: 'station-hub-first-dock', screen: 'station', tab: 'concourse', backdrop: 'shell', risk: 'firstDock' },
  { id: 'station-factions', screen: 'station', tab: 'factions', backdrop: 'shell' },
  { id: 'station-bar', screen: 'station', tab: 'bar', backdrop: 'shell' },
  { id: 'station-bar-noticed', screen: 'station', tab: 'bar', backdrop: 'shell', noticed: 'kessler' },
  { id: 'station-bar-coreborn', screen: 'station', tab: 'bar', backdrop: 'shell', focus: 'Koda Craine' },
  { id: 'station-bar-beltborn', screen: 'station', tab: 'bar', backdrop: 'shell', dock: 'station_ceres' },
  { id: 'station-bar-pitborn', screen: 'station', tab: 'bar', backdrop: 'shell', dock: 'station_forge' },
  { id: 'manifest', screen: 'manifest', backdrop: 'shell' },
  { id: 'manifest-hand', screen: 'manifest', backdrop: 'shell', manifestStake: 25 },
  // Story-reward readers (tools/ui-bench.js seedStoryRewardShot): the Concord docket officer for a
  // held Lost Ledger at Helios; the Cassandra Treaty line on the Choir's own berth.
  { id: 'station-bar-story-buyer', screen: 'station', tab: 'bar', backdrop: 'shell', story: 'ledger' },
  { id: 'station-factions-treaty', screen: 'station', tab: 'factions', backdrop: 'shell', story: 'treaty', dock: 'station_depot3' },
  { id: 'station-ledger', screen: 'station', tab: 'ledger', backdrop: 'shell' },
  // A wanted pilot's fine on the counter: the docked law desk mounted in the station head's crown.
  { id: 'station-law-desk', screen: 'station', tab: 'market', backdrop: 'shell', lawFine: 'offered' },

  { id: 'crucible', screen: 'crucible', backdrop: 'world' },
  { id: 'crucible-door', screen: 'crucible', backdrop: 'world' },
  { id: 'crucible-door-first', screen: 'crucible', backdrop: 'world', firstDoor: true },
  { id: 'crucible-door-upgrades', screen: 'crucible', backdrop: 'world', openUpgrades: true,
    scrap: { earned: 4830, paid: { hull: [400], guns: [500, 1500] }, settled: ['bench'] } },
  { id: 'crucible-door-bought', screen: 'crucible', backdrop: 'world', openUpgrades: true, buy: 'repair',
    scrap: { earned: 4830, paid: { hull: [400], guns: [500, 1500] }, settled: ['bench'] } },
  { id: 'crucible-door-seven', screen: 'crucible', backdrop: 'world', sevenShips: true },
  ...[
    ['hitch', 'ship_kestrel', 1.42, 2.24],
    ['mule', 'ship_mule', 1.44, 2.42],
    ['shiv', 'ship_wasp', 1.18, 2.12],
    ['hornet', 'ship_hornet', 1.52, 1.88],
    ['hawser', 'ship_hawser', 1.95, 2.75],
    ['ironback', 'ship_ironback', 1.8, 2.75],
    ['atlas', 'ship_atlas', 1.28, 2.32],
    ['ranger', 'ship_ranger', 1.75, 2.55],
  ].flatMap(([name, demoHull, before, after]) => [before, after].map((demoAt, index) => ({
    id: `crucible-door-demo-${name}-${index + 1}`, screen: 'crucible', backdrop: 'world', demoHull, demoAt,
  }))),
  { id: 'crucible-door-all-ships', screen: 'crucible', backdrop: 'world' },
  { id: 'crucible-door-saucer-outline', screen: 'crucible', backdrop: 'world' },
  { id: 'crucible-door-saucer-owned', screen: 'crucible', backdrop: 'world' },
  { id: 'swarm-play', screen: 'swarmPlay', backdrop: 'world' },
  { id: 'rig-swarm', screen: 'swarmPlay', rig: 'swarm', backdrop: 'world' },
  { id: 'crucible-rearm', screen: 'crucibleDraft', backdrop: 'world', ruleset: 'block' },
  // OVH-01b: the Pilot Tree cards over the between-round draft (a seeded hand; `pilot` picks which).
  { id: 'pilot-cards', screen: 'pilotCards', backdrop: 'world' },
  { id: 'pilot-cards-short', screen: 'pilotCards', backdrop: 'world', pilot: 'short' },
  { id: 'pilot-cards-two', screen: 'pilotCards', backdrop: 'world', pilot: 'two' },
  { id: 'pilot-cards-work', screen: 'pilotCards', backdrop: 'world', pilot: 'work' },
  { id: 'pilot-cards-capstone', screen: 'pilotCards', backdrop: 'world', pilot: 'capstone' },
  // fh2-feel-swarm-curve-05: a hand of three rank-2 picks that all compose with each other,
  // and a hand carrying a rare-framed legendary (job 12 deals those in a run).
  { id: 'pilot-cards-ranked', screen: 'pilotCards', backdrop: 'world', pilot: 'ranked' },
  { id: 'pilot-cards-legendary', screen: 'pilotCards', backdrop: 'world', pilot: 'legendary' },
  // fh2-x-god-deck: the first earned hand (+1 Shot / Long Reel / a Mind card), then the new pairs.
  { id: 'pilot-cards-deal', screen: 'pilotCards', backdrop: 'world', pilot: 'deal' },
  // FX-R-GAP-BETWEEN-ROUND-PLATE: Kiln's one bet for the next round, on its line under the hand.
  { id: 'pilot-cards-kiln', screen: 'pilotCards', backdrop: 'world', pilot: 'kiln' },
  { id: 'crucible-refit', screen: 'crucibleRefit', backdrop: 'world' },
  { id: 'crucibleRefit', screen: 'crucibleRefit', backdrop: 'world' },
  { id: 'crucible-refit-swarm-bench', screen: 'crucibleRefit', backdrop: 'world', ruleset: 'swarm', bench: true },
  { id: 'crucible-refit-swarm', screen: 'crucibleRefit', backdrop: 'world', ruleset: 'swarm' },
  { id: 'crucible-results', screen: 'crucibleResults', backdrop: 'world' },
  { id: 'crucibleResults', screen: 'crucibleResults', backdrop: 'world' },
  // CX-024: the run ended early (End run from pause) — no death, so the right half is the
  // "Your run" panel instead of the Fatal blow; the case the Director's review called thin.
  { id: 'crucible-results-walked', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', walked: true },
  { id: 'crucible-results-early', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', early: true },
  // C01-03: the round-30 Swarm win (THE PIT IS YOURS / Take the win / Keep going).
  { id: 'crucible-results-win', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', win: true },
  // fh2-feel-swarm-curve-31: the Run Over plate carrying its held-ranks strip under the build.
  { id: 'run-over-test-flight', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true },
  { id: 'run-over-flown', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm' },
  { id: 'run-over', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true },
  // META-01: the run's Scrap over the five upgrades. Mid-pour, able to buy, just bought, short, all fitted.
  { id: 'run-over-pour', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true, kept: 1430, pourAt: 1210,
    scrap: { earned: 1610, paid: {}, settled: ['a'] } },
  { id: 'run-over-buy', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true, kept: 1430,
    scrap: { earned: 1430, paid: {}, settled: ['a'] } },
  { id: 'run-over-bought', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true, kept: 1430, buy: 'repair',
    scrap: { earned: 4430, paid: { hull: [400], guns: [500], repair: [300] }, settled: ['a', 'b', 'c', 'd'] } },
  { id: 'run-over-short', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true, kept: 340,
    scrap: { earned: 6060, paid: { hull: [400, 1200], guns: [500, 1500], powers: [450], repair: [300, 1000] }, settled: ['a', 'b', 'c', 'd'] } },
  { id: 'run-over-fitted', screen: 'crucibleResults', backdrop: 'world', ruleset: 'swarm', heldRanks: true, kept: 38650,
    scrap: { earned: 400000, settled: ['a', 'b', 'c', 'd'], paid: { hull: [400, 1200, 3500, 9000, 24000, 60000],
      guns: [500, 1500, 4500, 12000, 30000, 75000], powers: [450, 1500, 6000, 20000], repair: [300, 1000, 4000, 15000], card: [8000] } } },

  { id: 'asteroid-works', screen: 'drill', backdrop: 'world', drill: 'claimed' },
  { id: 'drill', screen: 'drill', backdrop: 'world' },
  // A worked claim: staked site with a survey, Core + 2 machines on one lane, heat ~40%,
  // charge ~65%, half-full hold, one ledger event (tools/ui-bench.js seedDrillShot). -build
  // is the same claim with the build palette open.
  { id: 'drill-claimed', screen: 'drill', backdrop: 'world', drill: 'claimed' },
  { id: 'drill-build', screen: 'drill', backdrop: 'world', drill: 'build' },
  // The same claim with the drawer open on Site: the machines, what they earn and what is wrong.
  { id: 'drill-site', screen: 'drill', backdrop: 'world', drill: 'site' },
  // Same claim with every ring dug hollow and the site ticked live, so the seeded machines sit in
  // thermal throttle/fault and the 3D heat tick ring (fh2-u-site-heat-machines fix round) is in frame.
  { id: 'drill-heat', screen: 'drill', backdrop: 'world', drill: 'heat' },
  { id: 'base', screen: 'base', backdrop: 'shell' },
  // A managed body: one staked claim, 2/5 module slots built, a relay identity with stored
  // goods and a convoy in flight (tools/ui-bench.js seedBaseShot).
  { id: 'base-claimed', screen: 'base', backdrop: 'shell', base: 'claimed' },
  // The boot overlay mid-load: ring at 62% with 4 stage ticks over the tableaux field.
  // Not a screen — the bench stages #boot-overlay directly (mountLoadingShot).
  // `loading` is Continue (the Helios harbour); -swarm is the Swarm door's Foundry room; -adventure a
  // New Game; -boot and -pressed share the title hangar.
  { id: 'loading', screen: 'bootOverlay', backdrop: 'title' },
  { id: 'runtime-reconnecting', screen: 'bootOverlay', backdrop: 'space', loading: 'reconnecting' },
  { id: 'runtime-failure', screen: 'bootOverlay', backdrop: 'space', loading: 'interrupted' },
  { id: 'startup-failed', screen: 'bootOverlay', backdrop: 'title', loading: 'startup-failed' },
  { id: 'loading-swarm', screen: 'bootOverlay', backdrop: 'title', loading: 'swarm' },
  // The same Swarm launch, then the simulation dies: one message over the dark.
  { id: 'loading-failed', screen: 'bootOverlay', backdrop: 'title', loading: 'failed' },
  { id: 'loading-adventure', screen: 'bootOverlay', backdrop: 'title', loading: 'adventure' },
  // The late load's counted pass: `Warming the lights` with the texture upload complete, where the
  // shell used to print a finished count beside a 90 % bar (POLISH-2 / FRAME-QA-2 row 3).
  { id: 'loading-counted', screen: 'bootOverlay', backdrop: 'title', loading: 'adventure', counted: true },
  { id: 'loading-boot', screen: 'bootOverlay', backdrop: 'title', loading: 'boot' },
  { id: 'loading-pressed', screen: 'bootOverlay', backdrop: 'title', loading: 'opening-screen' },
  { id: 'automation', screen: 'automation', backdrop: 'shell', outposts: 'first-drone' },
  { id: 'automation-outposts', screen: 'automation', backdrop: 'shell', outposts: 'stocked', focus: 'outposts' },

  { id: 'sandbox', screen: 'sandbox', backdrop: 'title' },
]);

const BY_ID = new Map(UI_BENCH_SHOTS.map((shot) => [shot.id, shot]));

export function resolveShot(id) {
  return BY_ID.get(id) || null;
}

export function listShotIds() {
  return UI_BENCH_SHOTS.map((shot) => shot.id);
}
