# Flight and combat design sources

[Current decisions, owners and exceptions](../../../build_map.md#flight-and-combat-decisions) · [Gun ruling](../../../design/overhaul/00_RULINGS.md#r5--guns-damage-and-kick-are-a-trade-not-a-hierarchy)

The current briefs incorporate the later *Fly the gap. Bring something back.* addendum. The original section numbers below let a reader follow cross-references. The map distinguishes owner direction, trial values, later content and open questions. The foundation job list supplies the assignments.

| Addendum | Where the decision lives |
| --- | --- |
| 01, 14, 15 | Scenes, direct checks and priorities here |
| 02–03 | [01](fh2.refvid.01-gun-reliability.md) reliability and [02](fh2.refvid.02-starter-guns.md) tuning |
| 04–06 | [03](fh2.refvid.03-shot-presentation.md) shot, [04](fh2.refvid.04-foundry-opening.md) opening, [05](fh2.refvid.05-chase-closer-transition.md) camera and [10](fh2.refvid.10-camera-capture.md) comparison |
| 07–08 | [06](fh2.refvid.06-foundry-landscape.md) landmarks and [07](fh2.refvid.07-combat-information.md) feedback |
| 09–13 | [08](fh2.refvid.08-vertical-flight-core.md) controls and physics, [09](fh2.refvid.09-lower-machinery-deck.md) site and future ideas |

## 01  The two moments worth building

**The first fight.** A red lamp turns on over a blast door. The player is already pointing at it. A few shots strike the steel. The door parts and the next shots go through. A Wasp comes apart just inside the opening. The next two split around the wreck. The player follows one with a stream of blue bolts, then spots the other crossing the mouth of a stamping press. They let go of the gun because they have a better idea.

**The first salvage run.** From above, the player sees an ivory handprint on the casing of a wrecked freighter. The fingers run down a torn edge and disappear. From behind the ship they can see the rest of the print, continuing onto the floor of a service passage below. They descend, fly under a hanging motor, rise over a conveyor and free an engine. The return looks horrible with that thing in tow. Then they notice the same handprint on the underside of two enormous doors. They pull the release, daylight splits the room in half, and they take the engine out through the roof. When they return to the overhead view, the hole is still there.

The connection between these moments is choice. In the first, the player can keep shooting. In the second, they can fly back out the way they came. Give them a reason to think of something more interesting, then let it work.

### What came from whom

| Standing | Meaning for a builder |
| --- | --- |
| Owner direction | Dependable gunfire. A flurry of bullets, aiming, stronger weapons and faster fire are central pleasures. Power cooldowns make sense. Reduce the attention spent managing restrictions. Preserve the tactical overview and let close flight open up real places to explore. |
| Observed | The supplied clip shows a continuous avenue during the view change, changing exhaust, a large legible craft and obvious results at the point of action. It also shows a gun lockout. The owner rejected importing that lesson. |
| Existing SpaceFace | The earlier camera work introduced a 74° overhead view and an orbit into chase. The Foundry, physical Scrap, gun families, the Line, telekinesis and the Vesta expedition already have owners. Build on those. |
| Design decisions in this report | All new dimensions, control assignments, scenes, names, balance numbers and rewards below are my recommended first version. Treat these as concrete defaults when assigned. They remain open to owner correction. The strongest balance changes beyond heat removal are free ordinary fire, faster starters and immunity to random ion misfires. |

**Reading convention.** Metres mean game world units. Seconds mean simulation time for gameplay and elapsed displayed time for camera easing and interface fades. Rates use the game's 60 simulation steps per second. A location quoted for a level is local to that level, never a hard-coded position in the player's current sector. All percentages of the screen refer to the playable viewport after safe insets.

**How to assign a piece.** §14 maps one playable outcome to its chapters, failure cases and checks. §§09–12 give the full construction and recovery rules for the lower deck. The three later locations in §13 are separate designs. Use the surrounding project instructions for permissions and delivery.

**Source snapshot.** SpaceFace master through `4129b39ed8`, with other work in progress in the shared checkout. The recorded comparison predates subsequent instrument and prompt changes. Source names below identify where to start. If a function has moved, follow its current caller. Keep the current player-facing improvements.

### What to keep from the reference

| Reference time | Concrete observation | SpaceFace decision |
| --- | --- | --- |
| 0.0–0.5 s | An obstacle ahead breaks. The reward appears where the player is already looking. | Open on something the player can affect. Distinguish a dropped chip from credited money. |
| 1.0–2.5 s | Speed rises strongly. Boost colour fades while the craft is still moving fast. | Show current thrust at the nozzle and past motion in the wake. |
| 2.9–3.5 s | Shots, travel and the result can be followed through the picture. | Join the real muzzle, round, impact, damage and sound. |
| 4.5–4.9 s and 7.3–7.8 s | The hull and cockpit exchange visibility as the eye crosses them. | Borrow the occlusion treatment for close geometry. A cockpit is outside this first build. |
| 6.7–6.8 s | The sight warns that the guns are locked. | Leave this out. A clearly advertised interruption still interrupts the player. |
| 8–12.3 s | Roof numbers and parallel edges tell you where you are going before the camera moves. | Identify the same bays from the roof and from the street. |
| 12.28–12.91 s | A nearly aligned view changes in roughly six tenths of a second. Displayed altitude rises from roughly 117 to 135. | A view change alone cannot secretly move the ship. Let deliberate piloting produce a genuine dive. |
| 14.75–15.31 s | A rock grows rapidly in the flight path. There is room to go around it. | Give the player a clear side, an approaching edge and a visible point of passage. |
| 17.5–19 s | A close pass against a tower conveys speed while distant landmarks remain readable. | Use fixed silhouettes and real nearby structures. Keep artificial camera shake out of normal flight. |

The old comparison drove away from the gate. It establishes an opening orientation problem and shows the camera movement. It cannot establish how crowded a well-aimed pass through the fight feels. The local recording also lacks sound. Audio below is a proposed mix.

## 14  Handoff in playable pieces

This is a division of the design by player result. It does not create a second project schedule or supersede the owner's current foundation work. If assigned one piece, read the shared rules in §01, its named sections and the short scene below. Preserve the interfaces used by the next piece.

| Piece | Read | Deliver through the existing route | Reject the result if |
| --- | --- | --- | --- |
| A · Held fire | §§02–03 | Both game modes, all player weapon branches, real fittings, revised perks, old saves and retired heat UI. | A hidden capacitor, ion roll, old lock or rounded timer still cuts off the ordinary gun, or enemies inherit the buff. |
| B · Shot and reward | §§04, 08 | Muzzle to contact, sound, hit confirmation, chip and wallet. | The projectile appears to hit while the physical shot misses, or an unpaid kill flashes money. |
| C · The door | §05 | Fresh Foundry start facing the opening. Control available from the first frame. | The pilot has to make a U-turn, the camera skips its first move or a round hits through a sealed leaf. |
| D · The view | §06 | Camera, saved customization, input, target, Line, minimap and obstruction in both directions. | A held aim jumps, steering reverses, the ship moves in space from the camera button or the scene cuts first. |
| E · The street | §§07–08 | Recognisable freight route, four bearings, readable machinery, boost and a contextual throw lesson. | The fastest lane acquired an invisible wall, a warning lies about a train or a prompt occupies the sight. |
| F · The service passage | §§09–12 | A real approach and first reachable compartment at the ordinary Morrowglass site with controls, geometry, collision, camera, save and exit. | Only a debug spawn works, an ordinary gun shoots across a floor or switching views bypasses a wall. |
| G · The recovery | §§10–12 | Clamps, rotor, hatch, 3D tow, receiver, recovery from interruption and lasting exterior change. | The rope cuts through steel, the optional cargo locks the main expedition, or loading duplicates cargo or money. |
| Further locations | §13 | One complete world consequence at a time, using the same flight and persistence rules. | A location amounts to a decorative tunnel with a reward granted merely for entering it. |

Pieces F and G belong to one complete expedition release. F describes the first engineering task. Finish the site before presenting its new job. If several people work on it, one owner joins play, physics, save and presentation at the real entrance.

### Direct checks for the person making a change

Use the current project instructions for the machine-wide game lock, targeted checks, replay handling and permitted game boots. The scenes below are instructions for the assigned playthrough. They are not claims of completed testing. Avoid a new measurement campaign.

**Guns.** Exercise the firing service with a real player fitting, first by itself and then with live NPC service. Use the discharge counts in §02. Include an empty capacitor, ionized pilot, target death, one locked missile in a mixed battery, a beam, and a saved pre-change vent. Check one foe carrying the same weapon still fires with its prior values. A steady burst must still sound like separate rounds. Start from `test/weapon-heat-economy.test.mjs`, `test/weapon-heat-readability.test.mjs`, `test/infer-weapon-heat-dissip.test.mjs` and `test/infer-weapon-overheat-toast.test.mjs`. Replace obsolete player expectations with the new behaviour. Preserve real NPC and environmental coverage.

**Foundry.** Start a fresh standard game with the Hitch and Pulse Laser S explicitly selected. The Swarm door can remember a different hull or gun. Skip the wager using the ordinary prompt if offered. With the mouse centred on the gate, hold fire before the leaves open. Watch the same stream spark on metal, pass through the opening, hit a Wasp, and leave a chip. Move forward after the first slit. Use the Line on a flank rock. Return to the same gate in chase. Check the number, the painted bolt and which way the threat indicator moves. Existing anchors include `test/foundry-hall.test.mjs`, `test/foundry-opening-camera.test.mjs` and `test/foundry-gate-audio.test.mjs`.

**Matched view change.** On a clear run parallel to the freight line about 70 m to the side of its centre, establish a straight heading first. For an aligned comparison, use a north–south aisle towards a gap with the ship pointing up the screen. Show 1.8 s of overhead, toggle chase, keep the line of travel for 1.5 s, start a turn, toggle back while turning, then reverse the view 0.24 s later. Repeat the reasoning with a 180° initial mismatch when checking the camera math. A 90° approach to the railway has a longer orbit than the aligned clip. Do not misdiagnose that intended difference as a frame-rate result.

**Wreck.** Approach the real site from overhead. Fly over the closed roof, then fly under it. At the hanging motor, switch overhead and try to shoot the roof from below. Get one clamp with the gun, the other by pulling. Save in the room with the part free. Restore, open the hatch and rise with the Line trailing over a rim. Deliberately pull sideways early. Lower and recenter, clear the load and deposit it. Check the roof from above. The resulting award must be correct if saved and restored at payment. In a focused geometry check carry the same cargo back along the original passage with the hatch shut. Include the old completed expedition record and a lost rotor. Start from `test/pro-five-derelictExpedition.test.mjs` and `test/vesta-derelict-source-global.test.mjs`.

**Technical discipline.** Use the current narrow test wrappers for affected files and the project's prescribed deterministic checks for changed simulation behaviour. Keep unrelated saves and deterministic flights intact. A changed opening facing, faster projectiles and new player gun rules intentionally affect relevant flight outcomes. A presentation-only change cannot explain a different simulation. Keep the fixed simulation clock. Batch the visible effects and static forms, and limit extra 3D work to nearby bodies and swept contacts. Preserve the 60 fps goal and authored quality. No performance claim is made by this report.

### A short brief to pass on verbatim

> Build the assigned playable piece of this addendum. Read its player scene and its failure cases first. Use the existing system that owns the action, including restored saves and real input. Keep gunfire dependable, leave the pilot in control during camera motion, and make every physical obstacle agree with the picture. Make the change visible in the ordinary game. Explain any departure from the specified behaviour in terms of what a player will experience. Do not fill a gap with a new meter, hidden cooldown, forced cutscene, fake shot, invisible gate or reward that never happened in the world.

## 15  The decisions that matter most

If something must give, preserve these in order.

1. **The bullet leaves the gun.** A player who is skilful enough to keep the sight on a fast enemy earns the whole burst.
2. **The pilot owns the manoeuvre.** A camera change cannot steer, fire, release a load or select a new enemy on the pilot's behalf.
3. **A hole is a hole.** A gun, a ship, an enemy, a rope and an engine can all make different use of the same opening according to their actual size and motion.
4. **A clever shortcut counts.** If the player bypasses the expected sequence but delivers the real rotor, pay them. If they wreck it, the rest of the job remains playable.
5. **Leave evidence in the world.** An opening stays open. A stolen component leaves an empty cradle. Traffic goes through the route that was cleared. From above, the player can point to the thing they changed below.

The best ending to the first lower-deck run is a quiet one. The player is back above the wreck. The ship is drifting. A heavy copper ring is swinging slowly behind it. Through the square hole below, the two empty clamps are still visible.

---

## Historical source material

The material below preserves the analysis, alternatives and the original brief drafts. Labels such as CONVERGED record the earlier interpretation. They grant no approval, change no implementation status and create no work. Where these drafts conflict with the decisions above, use the current linked brief.

<details>
<summary>Original session digest and loot notes</summary>

# fh2-refvid-00-session-digest: owner + Codex reference-video session, preserved in full

The durable record of the 2026-12-17 session in which the owner had the Codex model analyse
`C:\Users\93rob\Downloads\Fz0BTgzowZzXJgVv.mp4` (20 s, 60 fps, 2560×1440) against SpaceFace.
Companions: briefs `fh2-refvid-01`…`fh2-refvid-10` (same folder) and `docs/systems/camera.md` §7.

**Source (primary):** `C:\Users\93rob\.codex\sessions\2026\12\17\rollout-2026-12-17T20-43-55-01a286d1-efe7-72c2-93b4-55376aab82d1.jsonl`,
26 user/assistant messages ([1]–[26] below). **Duplicate checked:**
`rollout-2026-12-17T20-57-06-…jsonl` (8 messages) — same owner ask [2], progress notes only,
ends mid-work; its two unique details are folded in marked [2057]. The Cursor transcripts folder
named in the original brief contained only this subagent's own file; nothing else was recovered there.

**Layers.** REF = Codex's claim about the reference game. PROP = Codex's proposal for SpaceFace.
OWN = owner's own words/ruling. MINE = this agent's 2026-12-17 frame/code measurements (secondary).
**Status.** CONVERGED = carried into briefs 01–10 (owner endorsed the [26] set as "converged" in his
2026-12-17 follow-up; note the rollout itself ends at [26] with no per-item owner reply after it).
CORRECTED = owner overruled Codex mid-session. SUPERSEDED = [16] version replaced by a specific
[26] version (preserved in the bank, §B). FLOATING = never decided. REJECTED = owner/Codex decided against.

---

## Session timeline

- **[1] USER** — AGENTS.md instructions blob (544 lines). No session content.
- **[2] OWNER ask (paraphrase + key lines).** A posted video of a game someone made "reminded me
  somewhat of this game… surprisingly smooth transition between regular 3D third person dogfight
  camera and the bird's-eye chase view"; "we should make the camera viewpoint… not quite perfectly
  above the ship at a 90 degree angle… angled more above the ship… easier to understand… how to
  steer… it flattens the landscape"; "I'm not convinced we should make it directly straight down".
  Also [2]: when it "drops down and the third person camera is behind the ship while it flies in
  between buildings… maybe when you drop into that third person camera the ship actually drops down
  a bit in space… an opportunity to actually force the player to enter third person mode sometimes…
  make levels wherein you simply can't get into a structure unless you drop down and move through
  it like it's a maze or something or a cave or the death star run… whole worlds of areas only
  accessible in that mode because it allows you to fly up and down… entrance to something below or
  above where the ship would be pointed… vertical control… like Eve above and then Freelancer below".
  Ask: script comparable actions, capture our game doing them, compare, assess lessons, make ours better.
- **[3]–[10] Codex progress notes.** [4] REF: at 12.3–12.9 s road stays lined up under ship, horizon
  enters, altitude readout rises; SpaceFace already has behind-ship camera on `\` or R3. [5] two old-camera
  lurches found: (a) moves fastest on the first frame; (b) orbit can reverse mid-switch when ship turns
  past opposite heading; fix = ease both ends + keep ship predictable on screen. [6] Swarm intercepted the
  camera key before the view switch; original Foundry footage used the existing controller event to reach
  the old camera, revised flight recorded with the keyboard shortcut. [7] original recording: ship slides
  sideways during switch, esp. turning near a pillar; new path accounts for hull's screen position; default
  chase brought closer/lower. [8] revised run switched 74° overhead→chase→back with the actual key; flights
  took slightly different paths, visual comparison only. [9] camera/steering/settings checks passed; a
  race-record test failed on unchanged code; Foundry replay missed its saved baseline and unchanged build
  missed a required reward event — left baseline untouched. [10] side-by-side ready (half-speed replay);
  clearest remaining difference is scenery (bright route + skyline vs Foundry's dark horizon); Swarm replay
  changed vs original code, flagged separately. [2057-5..8] unique wording: lurch (a)/(b) as above; [2057-8]
  "Players who manually recreate either historical default camera setup will get the new defaults instead."
- **[11] Codex first report — camera pass landed.** Comparison video + before/after mp4s (paths in §F).
  Table: overhead angle 60°→**74°**; third-person distance 80→**60**; height 42→**24**; transition
  "abrupt initial movement"→"eased, continuous arc" tracking ship's screen position incl. turning;
  Swarm `\`/R3 fixed. "What their game does better": spatial orientation (roads, lit edges, building
  faces); speed perception (near rushes, far static); ship presence; environmental depth (Foundry horizon
  weak); visual restraint (instruments leave room). Creative direction table [11]: overhead↔third-person
  layers per location (stations: trade/combat/tow ↔ machinery/service tunnels; asteroids: mining/claims ↔
  caverns/underground factories; capital ships: external attack ↔ hangars/internal systems; orbital cities:
  districts ↔ between skyscrapers; derelicts: salvage ↔ enter hulls/recover cargo) + showcase vignette:
  tether enemy outside capital ship, dive into maintenance trench, drag through entrance, release into
  reactor. First implementation suggested: playable industrial trench, real vertical flight, overhead
  entrances, obstacles at elevations, exit to open space, momentum retained. Verified in live Foundry +
  focused camera/input/settings tests + quick sim determinism; committed locally `4492465bb9`; Swarm replay
  changed, race-record test + AI handler error pre-existing/unresolved; "Actual vertical flight and
  enterable interiors remain future gameplay work… ship still flies on its existing plane."
- **[12] OWNER:** "give me a detailed breakdown on everything we can learn… and I'll correct you if I
  feel like any of those lessons would drag us in the wrong direction".
- **[13]–[15] Codex:** second pass incl. sound/combat/steering/interface; [14] cockpit sequence re-read
  (same heat/range/movement info shifts position per view; our HUD stays same while pilot's problem changes);
  [15] concrete find: renderer fades one distant-traffic layer in chase because flat shapes look wrong from
  the side; reference keeps a large ship visible above the city across turns = landmark/scale/destination.
- **[16] Codex: the 61-lesson breakdown.** Banked in full at §B. Headline claim: reference "considerably
  better than SpaceFace at making the simple act of flying entertaining"; ten minutes flying the city
  without a mission would be enjoyable; "I want that quality in SpaceFace"; lessons numbered for owner to
  challenge individually. Evidence limits stated: 20 s clip cannot establish physics/progression/AI/long-term
  quality; our capture is a short Foundry flight; SpaceFace systems/docs consulted alongside.
- **[17] OWNER (pivot 1, verbatim):** "yes but much of that is vague 'should' statements… most agents
  could have told you those were things this game 'should' have/do, but it doesn't… intentions mean very
  little in software development, the breakdown… needs to be more specific… most of this is so vague and
  obvious that nobody can take fault with it exactly other than to say it wouldn—" **[19] OWNER (completion):**
  "wouldn't tell a weak agent how to do it* is what I meant to finish with". **[18]/[20] Codex:** accepts;
  redo around specific moments, causes, changes; measured values separated from proposed first-try numbers;
  test per item: "An agent should be able to find the right code, make the change, and recognize a bad
  result without having to invent the design… leave the game unchanged." **[21] Codex finds own script flaw:**
  holding forward took the recorded run away from the Wasps' gate — part of empty chase view is script error,
  separate from game defects. **[22] Codex finds two wrong-direction advices of his own:** SpaceFace already
  tracks per-gun heat; destroyed ships drop Scrap before collection — useful instructions are where/when to
  show cues and what never to claim.
- **[23] OWNER (pivot 2, verbatim key lines):** "weapon heat is also kind of a dumb feature that I never
  liked that much, it interrupts the game, it doesn't 'make a rhythm' because a rhythm is established
  already by how fast the gun shoots… having to wait most the time for this weak gun… it always manifests
  itself as the gun quitting when it most pisses me off… just hobbled the gun experience completely because
  it's not a reliable weapon to lean on in a battle… The game is already pretty hard to hit anything…
  having more restrictions and heats and ammo… isn't really that great… not staring at some heat bar that
  empties in 2 seconds and then you have to fly around useless like an idiot" — while conceding power
  cooldowns make sense. **[24]/[25] Codex:** drops heat-visibility advice ("I treated the gun cutting out
  as a warning problem. You're saying the gun needs to keep firing"); traces starter gun + heat-dependent
  upgrades; finds Rapid Fire doubles rate +50% heat/shot so a cooling-stable gun starts cutting out.
- **[26] Codex final specific breakdown** §§1–10 + priority table + closing philosophy (cluster detail in §A).
  Ends: "I've left the game unchanged during this breakdown, beyond the camera work completed earlier" and
  the broader correction: "we have repeatedly tried to create gameplay by placing conditions on the
  player's ability to play… I'd much prefer… expanding what the player can accomplish… More bullets, more
  destructive weapons, more interesting upgrade combinations, more elaborate environments, more ways to
  exploit physics, and entire previously inaccessible places to fly."

---

## A. Final specific breakdown [26] — cluster detail (CONVERGED into briefs 01–09)

### A1. Weapons: heat as-found, removal, upgrade replacements [26§1–2] → brief 01
REF→PROP. As-found numbers (Codex estimates from definitions, "without other equipment, status effects
or simulation timing adjustments"): capacity 100, forced stop 1.2 s at cap. Pulse Laser S 5.5/s,
dmg 10, heat +33/s, cooling 18.4/s (≈6–7 s sustained); Autocannon S 3/s, dmg 16, +21/s, cooling 29.9/s
(indefinite); Concussion S 1.2/s, dmg 5, +12/s, cooling 27.6/s (indefinite). Rapid Fire (double rate,
−30% knockback, +50% heat/shot): Pulse ≈1–1.5 s to overheat, Autocannon ≈3 s, Concussion ≈12 s.
Owner correction incorporated [23]: "The basic gun ought to be the one thing the player can always count
on" (Codex [26§1] restating owner). Ionized: 50% chance swallow a shot while charging for it — remove
from ordinary player guns (ionization still impairs thrust). Removal spec [26§1] steps 1–8: remove
accumulation/rejection/forced vent/trigger-release cooling for player weapons in `src/systems/weapons.js`
(projectiles, beams, deployables); enemy behaviour preserved; remove energy requirement from ordinary
player direct-fire guns; keep per-gun firing intervals; keep power cooldowns/missile targeting/mine
limits; remove heat gauge/messages/vent sounds/tutorial; clear outstanding lockout on save load; leave
mining/environmental/reactor heat, engine boost, enemy overheating alone. Acceptance test verbatim:
hold trigger 30 s, gain Rapid Fire, keep holding, boost/turn/powers/camera-switch — advertised rate
throughout, "No vent, no empty-capacitor interruption and no invented automatic reload… cannot claim
victory by doubling heat capacity or hiding the heat bar." Replacement table [26§2] (keep ids/purchase
records; update shop text, comparisons, calculations together; files `src/data/modules.js`,
`src/data/pilotTree.js`, `src/systems/ships.js`, `src/data/swarmMods.js`): Hair Trigger/Rapid Fire→×2 rate,
−30% knockback kept, heat term deleted; Gunner's Drum (×2 capacity)→extra projectile every 5th shot;
Thermal Sink S (+25% cooling)→Accelerator S (+25% projectile speed); Thermal Sink M (+40%)→Accelerator M;
Cryo-Shroud Sink (+65% cooling, +5% dmg)→Cryo Accelerator (+65% projectile speed, dmg kept; accelerators
"would improve reach for continuous beams"); Overclock (faster fire, less heat)→faster fire kept, cooling
→temporary projectile-speed bonus. Status: CONVERGED, owner-corrected from [16]§32.

### A2. Starter-gun buff table [26§3] → brief 02
Current→proposed (first playable version; enemy versions preserved via separate enemy definitions in
`src/data/weapons.js`): Pulse Laser 5.5→**7.5/s**, dmg 10→10, projectile 320→**480**, range 240→**320**.
Autocannon 3→**4/s**, dmg 16→16, projectile 320→**440**, spread 2.2°→**1.2°**, range 240→**320**.
Concussion 1.2→**1.5/s**, dmg 5→5, projectile 320→**400**, impact force 1,100→1,100. Rationale example:
enemy crossing 80 m/s at 160 m needs ≈41 m lead today vs ≈27 m proposed; "I'd make this change before
any more sophisticated aiming assistance"; prediction/displayed range/projectile must share stats.

### A3. Shot/impact/exhaust presentation [26§4, §8] → brief 03
REF timestamps: 2.9–3.5 s and 5.4–6.8 s (followable shot→travel→explosion→reward). PROP: barrel-origin
flashes+projectiles on two-barrel hulls, alternate barrels for single rapid gun where hardware supports;
cosmetic bolt never claims a hit sim didn't make. Pulse bolt: white centre, saturated cyan edge, tail
≈⅓ Hitch length. Autocannon: short heavy orange tracer + mechanical muzzle kick. Directional fragments
from actual impact point (left≠right strike); flash ≈0.07 s, fragments ≈0.35 s; no stacked opaque clouds
hiding silhouette. Sound: hit sound only on confirmed impact; miss=gun, hit=+target sound, kill=heavier
explosion. Starts: `src/render/vfx/weaponImpactVfx.js`, `src/render/renderer.js` attachments,
`src/audio/audioSystem.js`. Caveat kept: our recording silent, audio is proposal. Exhaust [26§8]: REF
1–2.5 s ship 141→260 m/s, exhaust lengthens/brightens then normalizes while still fast (= momentum vs
active thrust readable). State table from `src/render/thruster/ribbon/driveEnvelope.js`: stationary/none
→small luminous cores; normal accel→bright core+expanding plume; coasting fast→reduced flame+long trail;
boost→immediate brilliant core, narrow elongated plume, secondary colour; boost released→core normalizes
≈0.2 s, trail remains; hard turn→old trail continues on old route. Keep authored engine colours.
Boost-start sound exists; boost-stop handler in `audioSystem.js` empty → short descending turbine.

### A4. Foundry opening [26§5] → brief 04
Evidence image paths `.devshots/camera-flight/preview.jpg`, `after/200.jpg`, `after/221.jpg`, `after/37.jpg`.
Geometry: start+gate in `src/data/foundryHall.js`; opening gate 280 WU behind spawn heading in recording;
script held forward → flew away from fight ([21] caveat: part of "empty view" is script error). Existing
timings: opening camera hold 1.1 s + 0.25 s transition, input dismisses; gate opens 1.9 s, release 2.2 s.
Assignment [26§5] 1–7: orient player to gate once in `src/systems/survivalRun.js` first-round setup
(keep position+gate); frame ship+gate in `src/render/foundryOpeningCamera.js`; transition at door-open,
or immediately over 0.45 s on early move; fire/steer throughout; keep pre-first-action protection;
starting rocks flank approach, centre open for Wasps. Test: default gun, forward+fire, attack directly
ahead without rotating/marker-hunting.

### A5. Camera settings + transition agreement [26§6] → brief 05 (MINE numbers labelled separately in camera.md §7)
REF timeline 11.3–12.9 s: 11.3 straight approach beside channel; 12.28 lined up, nearly overhead;
12.40 camera begins moving around ship; 12.58 horizon enters top; 12.78 ship in lower picture;
12.91 chase settled, avenue continues. Avenue as continuous direction reference through switch.
Overhead: retain 74°; circle-foreshortening stat: 60°→≈87% apparent depth/width, 74°→≈96% ("surprisingly
close to directly overhead while preserving visible sides"). Chase table: distance 60→**45**, height
24→**18**, look-ahead 28→**21**, aligned switch 0.66→**0.60 s**, half-turn extra 0.32→**0.32 s**.
Measured on Codex's capture: Hitch ≈11% screen width at current rig; aim 14–16% at ≈64% down-screen.
Code: `src/systems/racingSteer.js`, `src/render/racingCameraBlend.js`. Keep: speed pullback, turning lag,
reduced-motion, large-ship clearance, custom settings. Agreement rule: `src/systems/input.js` +
`src/ui/flightViewProjection.js` currently pick direction math by selected mode while camera still
travelling → use displayed camera orientation incl. return journey. Test verbatim: aim stick at landmark,
switch while turning, reverse halfway — aim+markers continuous, no destination-mode jump. Manual switch
retained [11] (`\`/R3 both modes after fix). Roll: [16]§6 advice "preserve a relatively stable camera
horizon during external flight. Seeing the ship rotate against the world helps" — consistent with
CX-019 zero-roll; reference's partial roll (MINE, f065) was not proposed for adoption.

### A6. Foundry landscape [26§7] → brief 06
Railway (`src/render/arenaSets/foundryLevelArchitecture.js`): sleepers every 34 WU today. Build: recessed
glowing molten channel between rails; grate every 4th sleeper interval (alternating); diagonal stripes at
bay crossings; numbered bays both sides ≈250 WU, same number roof+face ("Bay 03 overhead = Bay 03 in chase").
Structures staggered, clear avenue + side entrances, no mirrored identical rows; all path-reaching
structures solid; overhead player/routes visible. Groups: low machinery 60×90 h18 (ground movement);
loading buildings 90×140 h55 (streets/corners); smelting towers 70×70 h140 (orientation). Skyline
(`foundryStencils.js`, today mainly one wall): per-direction fixed identities — 3 furnace stacks+exhaust /
unfinished capital ship in gantries / freight interchange with tunnel trains / furnace complex+moving
machinery; world-anchored, shared geometry/animation, lights in materials, no hundreds of lights/objects.
Test: any frozen chase frame names facing direction + next destination.

### A7. Combat information [26§9] → brief 07
Problem inventory at ~8 s in capture: wave, enemy locations, wall ahead, stopping distance,
telekinesis, money, equipment, powers, weapon heat, shields, hull, tether, radar simultaneously.
First pass: remove heat instrument; cluster keeps hull/shield/speed/tether condition; firing direction +
confirmed-hit feedback near aiming point; power icons full-colour, darken on cooldown, colour reveals
progressively; numeric countdown on denied use; contextual prompts replace paragraphs. Prompt table
verbatim (kb wording; pad/touch equivalents required): not-yet-used+enemies→"Right-drag around enemies";
drawing→"Release to grab"; holding→"Left-drag to aim"; aiming→"Release to throw"; thrown→remove;
learned→no persistent tutorial. Files `src/ui/swarmTeaching.js`, `src/ui/controlPrompts.js`; drive from
telekinesis events. Scrap: REF rewards at ≈0.5/3.5/13.4/13.7 s. PROP: value label beside floating chip;
"+10 Scrap" (or actual credited) near ship on collect; confirmed award from
`src/systems/survivalRewards.js` + `src/systems/runSession.js`; never claim floating scrap as collected.

### A8. Vertical flight + Lower Machinery Deck [26§10] → briefs 08–09
REF fact + Codex caveat: altitude 117→135 m during transition; "sensation of dropping… largely created
by camera movement. I can't establish that changing view automatically changes their ship's physical
altitude." OWN idea pursued: real descent. First location: Vesta Forge **Blackbox Runs** (Counterweight
Gallery, Pressure Hold, Relay Vault; recorder, memory core, towable gear; `src/features/derelictExpedition/layout.js`).
Add optional 4th compartment underneath. Overhead read: torn hull section, faintly lit space beneath,
debris occasionally drifting out. Side profile (heights vs flight level): hull plating 0 m, underside −24 m,
interior flight −48 m, raised machinery, floor −80 m. Dims table: entrance width 100 m; clear height 56 m;
cruise 0 m; inside −48 m; max climb/descent 32 m/s; clear approach 200 m; passage 320 m; room width 180 m;
Hitch collision radius 14 (Codex figure). How flying works [26§10] 1–8: camera switch in open space keeps
position/velocity/altitude; marked vertical entrance in chase enables manual vertical flight; aim above/
below central neutral region pitches; vertical accel retains momentum, level/reverse/abandon; entering
physically goes under hull; camera closer when ceiling/walls constrain; overhead underneath = cutaway of
occupied floor, never teleport through roof; exit climbs back smoothly. Objective: intact engine component
at far end; descend, thread machinery, climb obstruction, shoot 2 clamps, tether; return towing (mass/
momentum/clearance) via entry or interior-opened external freight hatch. Rationale verbatim: "A conventional
space shooter can let you fly through a tunnel. We can let you enter a wreck, dismantle part of it, open
it from the inside and physically extract something valuable." Honest scope: vertical physics must cover
player, projectiles, obstacles, tethered objects, rope; planar systems don't establish it; rendered-model-only
= invisible collisions/impossible shots. Status: CONVERGED as direction+first location; staging per brief 08.

### A9. Priority table + closing philosophy [26] → assignment ordering
1 heat/energy removal+upgrade replacement; 2 starter rates/speeds/range/reliability; 3 shot/impact/
destruction/reward readability; 4 Foundry facing+opening-camera sync; 5 closer chase + transition-consistent
steering/targeting; 6 Foundry avenues/buildings/skyline; 7 combat-information simplification + contextual
prompts; 8 genuine vertical flight + first lower deck. Closing: stop "creating gameplay by placing
conditions on the player's ability to play"; expand what skilled players can do instead.

---

## B. The 61-lesson bank [16] — preserved, labelled (nothing dropped)

Status key: SS = superseded-by-[26] specific version (see §A); FL = floating, never decided;
RJ = rejected. Lessons keep Codex's numbering/titles; REF/PROP specifics compressed only where [26]
repeats them verbatim in §A (cross-ref given). BANKED ≠ approved.

**I. Flying pleasure.**
1. Flying as activity in itself (changing scenery, inviting obstacles, accel, turns, destructibles,
   narrow passages, visible destinations, immediate AV response; "half an hour flying around without
   accomplishing anything"). SS→[26] overall.
2. Feel like a pilot: ship presence via engine behaviour, mechanical movement, maneuvering thrusters,
   banking, acceleration response, weapon operation, damage, ship↔architecture relation; attachment to machine. FL (craft goals, no spec).
3. Expressive movement: sweeping turns, tight banks, slides, reverse thrust, dive/climb, roll openings,
   cut-engine drift, tether swings, rapid thruster direction changes; make existing momentum/Rope more
   visually expressive. FL.
4. Speed felt physically (REF 90–270 m/s readable without gauge: streaming surfaces, lengthening flames,
   colour change, camera response, closing time, audio); "500 m/s through empty starfield can feel slower
   than 100 between buildings" — design world around motion. SS→[26§8].
5. Acceleration stages table (idle cores / maneuvering jets / acceleration plume / cruise plume / boost
   drama / exceptional-speed interaction / braking reverse thrusters+load transfer); differences
   "unmistakable from ordinary gameplay distances". SS→[26§8] exhaust table.
6. Turning involves whole ship: our bank from angular velocity+speed, default max ≈24° varying by hull;
   explore more expressive banking in third person (fighter throws itself in; tug leans slowly on thrusters);
   stable camera horizon advice (see A5). FL (bank amount unquantified).
7. Momentum visible: nose vs travel vs aim vs forces vs stopping room via plumes/jets/trails/attitude/
   instruments; makes drift/slingshot/throw deliberate. FL.

**II. Camera.**
8. Three purposes table: third-person 0–4.7 s speed/pursuit; cockpit 4.8–7.4 s immersion/precision;
   overhead 7.7–12.3 s awareness/navigation; third-person 12.3–20 s exploration/combat. "SpaceFace should
   eventually have all three." FL (cockpit never converged — see §C).
9. Overhead genuinely tactical (streets/intersections/buildings/gaps/direction/positions/approaching objects
   readable); 60→74° already done, "good starting point"; keep some perspective for ship/station dimension. SS→[26§6].
10. Third person intimate: REF ship ≈30% width vs our revised ≈10–12% straight-flight; closer "under
    appropriate circumstances" to show weapons/articulation/armour/engines/damage/cargo/upgrades. SS→[26§6] (14–16% target).
11. Transitions reveal world (12.3–12.9 s: road aligned, buildings rise, skyline, planet; "world has
    suddenly expanded"); design locations for the reveal. SS→[26§6].
12. Stable reference during transitions: glowing road; SpaceFace equivalents list (freight rails, lit
    channels, docking approaches, conveyors, bridges, pipelines, station spines, debris trails, mining
    trenches). SS→[26§6-7].
13. Control continuous through switches (boost/fire/track/tether/drift/payload-swing/reverse halfway);
    input.js+flightViewProjection.js requested-vs-displayed discrepancy flagged, visible failure unproven. SS→[26§6] with test.
14. Camera understands environment: entering tunnel → closer behind, lower, anticipate corners, doorway
    sightlines, no wall swing-through, natural pull-back; matters most with interiors. SS→brief 08 step 6.
15. Cockpit worthwhile: REF ≈5.8 s instrument list (artificial horizon, compass/heading, speed, altitude,
    vertical velocity, per-engine output, radar, weapon heat, target range, weapon status, physical switches);
    families imagined (salvage fighter cramped / mining-tug industrial / military bridge expensive / racing
    stripped / pirate exposed-wiring), start few families, personalize by hull/faction/equipment/damage. FL.

**III. World worth flying through.**
16. Multi-scale composition (opening frame: immediate pilot/engines; nearby rocks/walls; local roads/
    towers/rooftops/intersections; regional districts/cranes/fires; enormous capital ship; astronomical
    moon/sun/ringed planet/stars) vs our Foundry "ship, few boxes, floor, walls, empty horizon"; "think
    about the entire image". SS→[26§7] partially; composition discipline FL.
17. Every direction interesting: REF ≈18 s turn away from avenue still rich (new district, sun, close tower,
    overhead capital ship); build for arbitrary headings incl. away from objectives. SS→[26§7] skyline test.
18. Horizon valuable (planet, moving ships, towers, lit industry, depth, sun) vs weak Foundry horizon;
    + [15] flat-traffic fade find → build real 3D distant scenery holding up from both views, efficient
    distant reps. SS→[26§7].
19. Landmarks always: REF planet jobs (beauty/scale/orientation/identity/destination) + capital ship/burning
    towers/sun; navigable-by-sight quote ("behind the broken orbital elevator… shattered moon…"). FL explicit.
20. Organized density: repeated buildings along streets, spaced towers, channel lines, grouped masses;
    organize by purpose — refinery (docks/storage/pipes/processing/waste), shipyard (berths/unfinished
    hulls/gantries/supply traffic), mining (faces/conveyors/crushers/freight), military (patrols/batteries/
    bays/protected infrastructure). SS→[26§7] partially; per-district spec FL.
21. Ground as tool: continuous marked/shadowed/numbered surfaces = constant motion info; many grounds
    (asteroid surfaces, station hulls, orbital cities, decks, capital exteriors, cloud layers, ice, platforms,
    wreck fields, traffic below); keep open-space contrast. FL (Foundry instance SS→[26§7]).
22. Architecture creates routes (straightaways/intersections/narrow avenues/tall+low obstacles/rooftops/
    alternate paths); Foundry ingredients exist (freight line, machinery, gates, partitions, side tunnels) —
    make relations deliberate; station as city+racetrack+arena+industrial+exploration simultaneously. SS→[26§7].
23. Overwhelming scale: capital ship over city barely involved yet redefines environment; fly beneath
    freighters, across km hulls, through construction skeletons, between machine teeth, along rotating-habitat
    edges, in dismantling-asteroid shadow. FL.

**IV. Art direction.**
24. Art direction > asset sophistication: REF simple/low-res assets, strong scenes via palette/motifs/
    silhouettes/repetition/lighting/vehicle-architecture coherence/fg-bg distinction; "their game currently
    produces some better-looking complete scenes than ours". FL (discipline, partially SS→[26§7]).
25. Colour organizes environment + per-location palette table: Foundry molten orange/blackened steel/cobalt/
    white-hot; Helios solar gold/ivory/deep-blue glass; Ceres rust/amber/graphite/dust/ore; Cryo Graveyard
    ice/cyan/emergency red/navy; Pirate salvaged/mismatched/spray/neon; Military controlled/regimented.
    REF palette framed: orange-yellow industrial light, deep blue/black shadow, red architecture, green
    propulsion/instruments, B/W markings, teal-orange sky. FL (table never revisited in [26]).
26. Repetition establishes identity: REF checker/stripes/teeth/warnings/numbers across ship/buildings/
    channels/vessels/instruments; our neon clockwork/spray-smiley/gear teeth/escapements/stencils/riveted
    plate/black-market mods embedded in world; manufacturer/faction habits. FL.
27. Lighting depth/drama: REF strong warm sun, silhouettes, long shadows, distance softening; wants long
    industrial shadows, interior light escape, hulls through light pools, capital-ship moving shadows,
    machinery flashes, tunnel-exit brightness, planetary reflections; "entering a capital ship's shadow =
    entering a different place". FL.
28. Environmental motion alive: REF fires/smoke/movers/lit industry; wants crane placing engine, freighter
    berthing, tow of damaged ship, patrol inspection, mining drill, conveyor delivery, refinery venting,
    repair crew on breach — visible in normal travel; economy made witnessable. FL.

**V. Combat/feedback.**
29. Weapons' physical origin (REF ≈2.9 s twin guns from ship sides): mount/direction/power/auto-vs-deliberate/
    impact/ready state visible; our variety made physical. SS→[26§4].
30. Immediate feedback loop aim→fire→impact→explosion→reward→next (REF +10 ≈0.5 s, +25 ≈3.5 s); our ≈7.8 s
    kill reported off-picture; "difference between being informed… and experiencing". SS→[26§4,§9].
31. Physics as best feedback (our surpass path): armour folded+tumbled through shopfront, tethered enemy into
    crane dropping load, projectile knocks asteroid into convoy, damaged engine spins wreck, bridge scrape+
    shedding, ruptured fuel module ignites debris. FL.
32. Weapon heat rhythm (REF cockpit 6.4–7.3 s heat climb/lock; our amber-band release [described as existing
    mechanic]; learn rhythm via sound/cadence/barrel/movement/indicator/vent/recovery). **RJ by owner [23]** —
    preserved here as the rejected position; inverted by [26§1].
33. Objects invite interaction at a glance: REF rocks/obstacles in path (shoot/avoid/approach without text);
    ours recognizable: loose cargo, movable machinery, anchors, explosives, salvage, reinforced, vulnerable-to-X,
    future ammunition; construction/behaviour/lighting teach before HUD. FL.
34. Near misses entertaining (REF ≈15 s rock fills ahead, banks past as it breaks; ≈18.6 s tower + boost):
    enhancements floated — displaced-air effect, proximity sound, light sweep on hull, nearby reflections,
    graze sparks, pursuer/character reactions, style rewards for hard maneuvers; "grinning because they
    squeezed through". FL.
35. Combat finds player: REF constantly presents objects ahead; our scripted run travelled far with enemies
    several hundred metres away as edge markers — with explicit caveat script wasn't pursuing, so spawning
    not proven wrong; arena design (approaches/gates/machinery/objectives/traffic) should create engagements
    without radar interpretation. FL (evidence caveat preserved).

**VI. Interface.**
36. Unobstructed vision: REF normal layer = small upper-left cluster (speed/altitude/scrap/temp weapon) +
    tiny bottom control strip; ours heavier (screenshot after/37.jpg); reclaim image in plain flight. SS→[26§9].
37. Info when relevant: REF heat meter appears on firing, shows lock, disappears; situation-emphasis table
    (Cruising: navigation/speed/opportunities; Fighting: threats/weapons/health/ammo; Tether: mass/tension/
    relative motion/release; Exploring: scans/entrances/hazards; Docking: alignment/distance/relative speed;
    Mining: ore/beam heat/fracture/cargo; Critical: failing systems/survival options). SS→[26§9] (heat row
    mooted by removal — principle survives).
38. Per-perspective HUD: overhead spatial awareness; third-person forward corridor/aim/closure/obstacle/
    behind-threats; cockpit physical instruments; same state, view-shaped layouts; extend racing-HUD precedent. SS→[26§9] partially.
39. Point of attention: REF cockpit ≈5.8 s target+range+heat near aim; ours split ship/cursor/target/
    lower-left/minimap/edge indicators/prompts, esp. tether combat → action info near relevant action, restrained. SS→[26§9].
40. Experiential tutorials: our persistent telekinesis paragraph over flight vs REF tiny strip + inviting
    objects; scenario: enemy alongside loose rock → Rope prompt → second enemy predictable path → release-rock
    kill discovery ("teach more than lengthy massline explanation"). SS→[26§9] prompt table (scenario itself FL).
41. Interface personality: REF pilot portrait/housings/switches/typography/ornament/humour; ours handmade
    gauges, manufacturer interfaces, worn/illegal/personalized instruments ("equipment belonging to a pilot
    who has an actual life"). FL.

**VII. Sound** (Codex listened separately; our capture silent — lessons not mix comparisons).
42. Sounds communicate gameplay: distinguishable rapid weapon reports, mechanical impacts, heavy explosions,
    engine acceleration, electronic confirmations, firing-state changes; ours already has differentiated
    weapon sounds/engine families/mass impacts/tether tension — keep distinct+intelligible in busy mixes. FL.
43. Engine as principal character (hundreds of hours): fighter spools sharp; tug deep industrial rumble;
    damaged sputter/misfire; racing high-speed whine; experimental unnerving; upgrades change sound as much
    as performance. FL.
44. Location changes flight sound: hangar reverb, low machinery vibration, tunnel engine reflections,
    hull-transmitted impacts, metallic tether resonance on heavy structures, acoustic jump exiting to space,
    capital-ship low-frequency presence; "already have environmental audio infrastructure". FL.

**VIII. Vertical/interconnected (owner [2] origin).**
45. Genuine vertical dimension: planar XZ today; region table (Open space tactical; Orbital infrastructure
    above/between structures; Surface terrain-following; Industrial districts dense 3D; Interiors shafts/
    tunnels/machinery; Underground caves/excavation/secrets); overhead players naturally meet 3D-rewarding places. SS→[26§10].
46. Seamless interior vignette: overhead at asteroid refinery → damaged transport vanishes into service
    entrance → camera swings down behind, descend under surface, follow into lit tunnel (moving rail freight,
    pressure doors, branching shaft, pursuers inside) → emerge opposite side to overhead; no momentum loss/
    loading/pursuit break; same physical place. SS→[26§10] mechanism.
47. Places genuinely requiring third person: tunnel under station, rotating-section gap, vertical shaft,
    uneven-ceiling cave, reactor trench, capital internal structure, planetary canyon, hollow asteroid;
    build on existing stern-select mission infrastructure; geometry+task make need obvious (Codex preference
    vs hard-forcing camera). SS→[26§10] (marked entrances, no auto-switch).
48. 3D controls expand naturally: ordinary handling preserved; in 3D add pitch, climb/descend, roll,
    vertical strafe, level-out, altitude hold; assisted/stable learning mode; advanced freedom later;
    "substantial physics, aiming, AI, collision, tether and save-system work". SS→[26§10] steps 2–4 (roll/strafe/assisted not in [26] — FL residue).
49. Rope in 3D (9 vignettes): swing under bridge underside; drag fighter into support column; ceiling-anchor
    drop into shaft; pull pod from moving elevator; asteroid swing over ridge; drag enemy through too-narrow
    opening; suspend load over convoy+release; tow damaged ship through station interior; launch rock down
    tunnel. FL (downstream of brief 08).
50. Ship dimensions matter: scout ventilation shafts; fighter maintenance tunnels; tug tears reinforced
    entrances; miner excavates route; freighter carries explorer craft; capital externally + infiltrator
    internally; same problem, ship-shaped solutions → reasons to own/specialize ships. FL (downstream).

**IX. Places to build (creative extrapolations, Codex-labelled).**
51. Orbital industrial cities (shape: districts/transit/freight/construction/landing/patrols/crime/workshops/
    underground; descend from above-settlement to streets). FL.
52. Capital-ship infiltration (escorts/defenses overhead → hangar breach → internal systems → escape as ship
    breaks up; alternates: cripple engines, hijack cargo, tow component). FL.
53. Asteroid interiors/excavation (crystal caverns, abandoned mines, collapsed shafts, molten lakes, pirate
    bases, buried machinery; eventually player-excavated/built navigable factories). FL.
54. Smuggling/pursuit (outrun patrols in open space OR dive district/convoy/bridge/waste tunnel, emerge behind;
    environment as escape tool). FL.
55. Racing through real world (facilities, fields, mines, yards, rotating habitats, shipping corridors,
    collapsing structures; + Rope/momentum/cargo/environmental-destruction disciplines). FL.
56. Worlds within worlds (field→station→transport network→excavation→artificial cavern→hidden settlement
    with characters/equipment/missions/economy; hours inside one map speck). FL.

**X. Cautions (Codex).**
57. Preserve mass/momentum: don't trade heavy/light differences, conservation, collision consequences, Rope
    depth for REF arcade responsiveness; make physics enjoyable+understandable. CONVERGED-as-constraint (briefs 01–03 honour it).
58. Preserve tactical freedom: REF corridor vs our orbiting/traps/retreats/flank swings/payload/group play;
    combine open+dense, move between. CONVERGED-as-constraint.
59. Contrast, not uniform busy: REF intensity suits 20 s demo; long Adventure needs quiet journeys/empty
    distances/peaceful ops/discovery/combat rhythm. CONVERGED-as-constraint.
60. Preserve identity: adopt coherence/confidence/readability/personality, not pixel aesthetic/vehicles/setting;
    SpaceFace neon-clockwork/spray-smiley punk. CONVERGED (echoed in brief 03).
61. Performance as feel: REF 60 fps encoding ≠ runtime proof; needs instancing, shared materials/atlases,
    distant reps, interior culling, streaming, batched environmental motion, distance LOD; "beautiful city at
    20 FPS undermines experience"; target 60 even fps. CONVERGED-as-constraint (brief 06 carries it).

**XI. First priorities table [16]** (superseded ordering, preserved): 1 flight smoothness/performance;
2 camera/banking/propulsion/speed sensation; 3 complete visual composition; 4 perspective HUD+combat
feedback; 5 Foundry architecture/routes; 6 genuine vertical flight+interior collision; 7 3D Rope/combat/AI;
8 cockpit+physical instrumentation; 9 interconnected cities/interiors. Demonstration candidate: Foundry —
vignette: overhead assessment → Rope enemy around tower → drop third-person under freight train → enemy hits
train → release wreck into furnace → boost service tunnel → emerge elsewhere, all ordinary play. SS→[26] table (A9).

---

## C. Rejected / never-decided — explicit list

- REJECTED: weapon-heat-as-rhythm + making heat more visible [16]§32 → owner [23]; replaced by [26§1] removal. (Mining/env heat untouched is convergence, not rejection.)
- FLOATING: cockpit view + cockpit families [16]§8/§15/§38, priority-8 row in [16]XI — absent from [26]; no owner verdict recorded.
- FLOATING: per-location palette table [16]§25; environmental/location audio [16]§44 + §42–43 engine characters; near-miss effects/rewards [16]§34; experiential tutorial scenario [16]§40; places §51–56; Rope/ship-size downstream §49–50; 3D-control residues (roll, vertical strafe, assisted mode) [16]§48.
- FLOATING (this agent, not session): proximity/altitude auto camera-switch. Session position is manual switch + geometry-created need [16]§47/[26§10].
- Codex-cautioned-against (not adopted): copying REF pixel aesthetic/vehicles/setting [16]§60; sacrificing momentum/tactical freedom [16]§57–58.

## F. Artefacts named in-session (paths as given)

Reference: `C:\Users\93rob\Downloads\Fz0BTgzowZzXJgVv.mp4`. Codex outputs (local, perishable):
`C:\Users\93rob\.codex\visualizations\2026\12\18\01a286d1-efe7-72c2-93b4-55376aab82d1\{SpaceFace-camera.mp4,before.mp4,after.mp4}`.
Repo captures: `.devshots/camera-flight/{preview.jpg,before.jpg,after.jpg,before/,after/ (frame sets incl. 37/200/221.jpg),flight.mjs,compare.mjs,compare.mp4,results.txt,sim.txt}`.
Commit: `4492465bb9`. Pre-existing fails noted [9][11]: race-record test, swarm replay baseline, AI handler error (unchanged code).

## Unrecovered / limits

Tool outputs inside the rollout (frame grabs, test logs, diffs) were not message text and are not
reproduced here; message-level claims above are complete per extraction (26/26 messages in 20:43,
8/8 in 20:57 duplicate). No owner reply after [26] exists in either rollout. MINE measurements live
only in `docs/systems/camera.md` §7 + brief 05/10 notes and are never merged into REF/PROP above.

---

## G. Addendum 2026-12-17 (late) — loot readability, UNVETTED–OWNER-DIRECTION

**Status: UNVETTED–OWNER-DIRECTION (2026-12-17).** Everything in this section is the owner's own
new workstream direction, written at his request *outside* the converged material above. It is
**not** REF/PROP, not CONVERGED, not in `fh2-jobs.json` (verified absent — see §G3), and not
foundation work. Companion construction spec: `fh2.refvid.11-loot-readability.md` (same status).
MINE audit measurements below are this agent's 2026-12-17 code reading, labelled MINE, never
owner/Codex session material. No code was changed for this addendum.

### G1. Owner direction (OWN, paraphrase + key phrases, full fidelity in brief 11 §1)

Dropped gear/items are unreadable: things blow up and turn into other things; nothing shines/glows
"look at me", floats, lights up, spins like pickups in most games; towable packages/boxes are
indistinguishable from scenery; special objects instead trigger giant intrusive popups. Blown-up
loot should be obvious glowing money that gravity-sucks into the ship and flashes on absorb.
Arcade readability beats hyper-real same-looking boxes, especially on a black space background.

Buildable form: special things GLOW, SPIN, FLOAT/BOB, distinct colour/silhouette per type, obvious
glowing money, magnet-suck into the ship, flash/pop on absorb, giant popups demoted (object itself
carries the information; at most small contextual labels at the object).

### G2. Audit summary (MINE — per-type detail + task split in brief 11 §§2–4)

Shared spine today: pickup tumble/bob/intake-stretch presentation exists
(`src/render/pickupMotionPresentation.js`, render-only); sim magnet exists but narrow — 80 WU,
small pickups only, repair canisters excluded (`src/systems/mining.js` `_updatePickups`,
`src/core/pickupKind.js`); combat loot already homes any-distance after a 0.5 s beat
(`combatLoot`/`homeAt`). Halo/ring signals are computed then **forced invisible** (CX-093
"zero drawn rims/rings"; `pickupHalo=null` in every builder) — the range-proof read is deleted by
design. Money is the dimmest hero: credit-chip body emissive 0.42, scrap 0.72, on dark
high-metal albedo over black space; repair (2.6) and power (2.8) prove the pipeline can shout.
Towables (generic `buildPayload` canister shared by cargo/custody/civilian/jettisoned/mission
payloads; recorder/core; survivor/volatile/brood families) get no idle spin/bob presentation,
no magnet (correct sim), and tow-ness lives in `scanLabel` dossier text + prompts, not light.
Swarm's 8 drops share one dark cartridge (hue-only difference, lens emissive 1.8) and are named
by a collect-time toast quip. Popup compensation (owner unnamed; ranked inference in brief 11):
`src/ui/alerts.js` one-voice top-centre floor (fed by `survivalAnnounce.js`), `discoveryPlate.js`
banner moment plate, `firstBeatCentre.js` 30px centre word, `toasts.js` quips, prompt-deck/dossier
panels. Task split ROI order (brief 11 §4): T1 unhide beacon ring → T2 money emissive → T5 absorb
flash → T4 towable identity → T7 swarm-drop silhouettes → T8 module/chit costumes → **T3 magnet
widening (SIM — replays move, lead re-records)** → T6 popup demotion (last, after objects carry
identity). T1/T3/T6 each reverse a named shipped decision (CX-093 no-rings; 80 WU magnet;
text-announces-specials) — flagged for owner vetting, not smuggled.

### G3. Plan hygiene (MINE, read-only checks 2026-12-17)

- `fh2.refvid.11` / loot-readability: **absent** from `plans/first-hour/fh2-jobs.json` (grep
  `loot-readability`, `refvid-11`, `refvid.11` — no hits). Nothing added by this pass.
- Reference-video work in the job file: assignment `reference-video-flight` (scope `first-hour`,
  tier 3, 8 parts = briefs 01–07 + 10) and `vertical-underdeck` (scope `later`, briefs 08–09).
  All ten `fh2-refvid-*` briefs have **no `domain`**; the foundation picker
  (`readFoundationJobsAt` = `briefs.filter(j => j.domain)`, via `scripts/lib/landingDeletes.mjs`)
  therefore cannot see them. `fh2-status.mjs` read-only run confirms `reference-video-flight`
  lists under `first-hour`, not foundation. Foundation picker unaffected — re-confirmed this pass.
- Floating/superseded bank items (§B FL/SS, §C FLOATING) are **not** present as refvid jobs:
  the assignment parts are exactly 01–07+10 (+08/09 under `later`). Keyword sweep of
  `fh2-jobs.json`: `cockpit` hits only the unrelated "no cockpit dashboard" field-hardware HUD
  row; `palette` hits only an Ashline palette-delete cleanup; `near miss` hits only AI prose —
  none is the banked floating lesson (cockpit view §8/§15, per-location palette table §25,
  near-miss effects §34, proximity auto-switch) turned into a job. Report only; nothing changed.
- This addendum + brief 11 touch only the two named plans files; `fh2-jobs.json` untouched.
  Working tree note: `fh2-jobs.json` was already dirty from parallel work before this pass —
  left exactly as found.

</details>

<details>
<summary>Superseded draft 01 · historical context only</summary>

# fh2-refvid-01-gun-reliability: the player's gun always fires

Lane render/sim-weapons. First hour: yes. Priority 1 of the reference-video set. movesSim: YES (weapon pacing is deterministic sim — name moved replays, lead re-records). dependsOn: none.

## 1. What the player gets

Hold the trigger and the gun keeps firing at its advertised rate for as long as they hold it — in Swarm and Adventure, with Rapid Fire fitted, while boosting, turning, using powers or switching camera. No overheat lockout, no empty-capacitor interruption, no shot silently swallowed. Upgrades that bought cooling now buy firing power instead. The basic gun is the one thing the player can always count on; everything else in this hard game stays hard.

Owner ruling behind this job (Codex session, 2026-12-17, owner correction): weapon heat "always manifests itself as the gun quitting when it most pisses me off" and hobbled the gun. This job removes the mechanic for player guns; it does not make heat more visible.

## 2. Today (read before editing)

- Player heat lives in `src/systems/weapons.js` (accumulation, rejection, forced vent, trigger-release cooling). Heat capacity 100; forced vent 1.2 s.
- Opening-weapon numbers in `src/data/weapons.js` (Codex measured, re-verify at HEAD): Pulse Laser S 5.5 shots/s, 33 heat/s generated, 18.4/s cooling (≈6–7 s sustained); Autocannon S 3/s, 21 heat/s, 29.9 cooling (indefinite); Concussion S 1.2/s, 12 heat/s, 27.6 cooling (indefinite).
- Rapid Fire in `src/data/swarmMods.js`: doubles firing rate AND +50% heat per shot → Pulse Laser overheats in ≈1–1.5 s. An upgrade that makes the gun less reliable.
- Ionized status can swallow a player shot (50%) while still charging for it (locate the exact site by grep; do not guess).
- Heat-dependent upgrades: Hair Trigger / Rapid Fire (`swarmMods.js`), Gunner's Drum, Thermal Sink S/M, Cryo-Shroud Sink, Overclock (`src/data/modules.js`, `src/data/pilotTree.js`, derived stats in `src/systems/ships.js`).

## 3. The design call (already made — do not re-litigate)

1. Remove heat accumulation, rejection, forced venting and trigger-release cooling for PLAYER weapons: projectiles, continuous beams, deployables.
2. Remove the energy requirement from ordinary player-operated direct-fire guns (otherwise rate upgrades recreate the same wall as an empty capacitor).
3. Keep each gun's firing interval, power cooldowns, missile targeting requirements and mine limits — those give specialized weapons identity. Heat was not identity, it was interruption.
4. Remove the ionized shot-swallow from ordinary player guns. Ionization still impairs thrust.
5. Enemy weapons keep their existing behaviour and firing patterns. Mining heat, environmental heat, reactor hazards, engine boost and enemy overheating are untouched.
6. Remove the player weapon heat gauge, overheating messages, vent sounds and heat tutorial hooks (grep every HUD/audio/teaching reference; delete, don't hide).
7. On save load, clear any outstanding player weapon heat lockout.
8. Replace heat upgrades in the same change (keep the same equipment ids and purchased-upgrade records so players keep their investments; update shop text, comparisons and calculations together):

| Existing item | Existing benefit | Replacement |
|---|---|---|
| Hair Trigger / Rapid Fire | ×2 fire rate, +50% heat/shot, −30% knockback | ×2 fire rate, −30% knockback (heat term deleted) |
| Gunner's Drum | ×2 heat capacity | Fire an additional projectile every fifth shot |
| Thermal Sink S | +25% cooling | Accelerator S: +25% projectile speed |
| Thermal Sink M | +40% cooling | Accelerator M: +40% projectile speed |
| Cryo-Shroud Sink | +65% cooling, +5% damage | Cryo Accelerator: +65% projectile speed, +5% damage retained |
| Overclock | Faster firing, less heat | Faster firing retained; cooling term becomes temporary projectile-speed bonus |

## 4. Verify (Tier 3)

- The owner's test, through the live route: hold trigger continuously 30 s → acquire Rapid Fire → keep holding → boost, turn, use powers, switch camera views. Every ordinary gun fires at its advertised rate throughout. No vent, no capacitor stop, no invented reload. Doubling capacity or hiding the bar does not pass.
- `node --check` on edited files; focused weapon/upgrade tests through `node scripts/test-kit/own-tree.mjs --own=<files> -- node --test <files>`.
- `npm run -s check:sim:quick` through own-tree; record moved replays for the lead. Update tests that pin the old heat rule with the new rule in their message.
- Machine safety: own-tree/game-lock only; no game boot for this job (lead boots once per batch).

## Session nuance (do not lose these)

- As-found heat math [26§1]: capacity 100, forced stop 1.2 s. Pulse +33/s vs 18.4 cooling (≈6–7 s);
  Autocannon +21 vs 29.9 (indefinite); Concussion +12 vs 27.6 (indefinite). Rapid Fire (+50% heat/shot):
  Pulse ≈1–1.5 s, Autocannon ≈3 s, Concussion ≈12 s. Estimates exclude other equipment/status/timing.
- Owner's words [23]: heat "always manifests itself as the gun quitting when it most pisses me off";
  power cooldowns conceded ("make sense") — only gun heat/energy interruptions are removed.
- Ionized 50% shot-swallow removed from player guns; thrust impairment stays.
- Accelerator upgrades also improve continuous-beam reach (no projectile travel time).
- Full session record: `fh2.refvid.00-session-digest.md` §A1 (converged, owner-corrected) and §B32 (rejected heat-rhythm position, preserved there).

</details>

<details>
<summary>Superseded draft 02 · historical context only</summary>

# fh2-refvid-02-starter-guns: starter guns you can actually hit with

Lane sim-weapons. First hour: yes. Priority 2 of the reference-video set. movesSim: YES (projectile speed/range are sim-visible; lead re-records). dependsOn: fh2-refvid-01-gun-reliability.

## 1. What the player gets

The three opening guns fire faster, reach further and — the point — connect. A crossing enemy at range needs roughly a third less lead than today, so aiming at moving targets becomes a learnable skill instead of a punishment. Enemy ship guns are unchanged, so incoming fire stays as dangerous as it was.

## 2. Today (read before editing)

- Definitions: `src/data/weapons.js`. Pulse Laser S 5.5/s, projectile speed 320, range 240. Autocannon S 3/s, speed 320, spread 2.2°, range 240. Concussion S 1.2/s, speed 320, impact force 1,100.
- The lead-target arithmetic that motivated this job (Codex session): enemy crossing at 80 m/s at 160 m needs ≈41 m of lead with today's Pulse Laser.
- Enemy versions of these weapon families exist as separate definitions — find them and preserve their statistics exactly.

## 3. The design call (first-pass values, already made)

| Property | Pulse Laser | Autocannon | Concussion Cannon |
|---|---|---|---|
| Firing speed | 5.5/s → **7.5/s** | 3/s → **4/s** | 1.2/s → **1.5/s** |
| Damage/shot | 10 → 10 | 16 → 16 | 5 → 5 |
| Projectile speed | 320 → **480** | 320 → **440** | 320 → **400** |
| Spread | — | 2.2° → **1.2°** | — |
| Range | 240 → **320** | 240 → **320** | — (unchanged) |
| Impact force | — | — | 1,100 → 1,100 |

Apply before any aiming assistance is considered. Aiming prediction, displayed range and the actual projectile must all read the changed statistics — one source, no second copy of the numbers anywhere (HUD range text, prediction code, tests).

## 4. Verify (Tier 3)

- Focused weapon tests through own-tree; `check:sim:quick` through own-tree; name moved replays for the lead.
- Sanity frame (headless is enough): crossing target at 80 m/s, 160 m — required lead ≈27 m with the new Pulse Laser vs ≈41 m before. Show the arithmetic from the live definitions, not hand-set fields.
- Enemy-definition statistics byte-identical before/after (`git diff` on enemy entries must be empty).

## Session nuance (do not lose these)

- Ordering rationale [26§3]: make this change *before* any aiming assistance; learnable lead first.
- Lead example [26§3]: 80 m/s crossing at 160 m — ≈41 m lead today vs ≈27 m proposed (Pulse Laser).
- Enemy stat preservation is via the existing separate enemy definitions — verify, don't assume.
- Full session record: `fh2.refvid.00-session-digest.md` §A2.

</details>

<details>
<summary>Superseded draft 03 · historical context only</summary>

# fh2-refvid-03-shot-presentation: every shot, hit and boost reads at a glance

Lane render/fx. First hour: yes. Priority 3 of the reference-video set. movesSim: NO (presentation only — if your diff touches sim rates or outcomes, stop and re-scope). dependsOn: fh2-refvid-02-starter-guns.

## 1. What the player gets

You can follow the whole act of shooting: muzzle flash at the actual barrel, bolt travelling, strike bursting at the exact point hit, distinct sound for miss vs hit vs kill. Boost visibly changes shape and sound the instant it engages and ends. The reference's core readability lesson, in SpaceFace's own neon-clockwork language — not its pixel style (owner ruling: preserve our visual identity).

## 2. Today (read before editing)

- Impact presentation owner: `src/render/vfx/weaponImpactVfx.js`. Weapon attachment positions: `src/render/renderer.js`. Sounds: `src/audio/audioSystem.js`.
- Propulsion state already exists: `src/render/thruster/ribbon/driveEnvelope.js` carries thrust/boost/velocity separately. The boost-stop handler in `audioSystem.js` is currently empty (Codex finding — re-verify).
- Our earlier comparison capture was silent; audio items below are design proposals, judged by the clip in §4, not by mix numbers.

## 3. The design call (already made)

Shots:
1. On hulls with two visible functioning barrels, origin muzzle flash AND projectile at those barrels; alternate barrels for a single rapid-fire weapon where the authored hardware supports it. Cosmetic bolts must never claim hits the sim didn't make — visible trajectory, damage and collision always agree.
2. Starter Pulse Laser bolt: bright white core, saturated cyan edge, luminous tail ≈⅓ of a Hitch length. Autocannon: much shorter, heavier orange tracer + visible mechanical muzzle kick.
3. Directional fragment burst from the actual impact point (left-side strike ≠ right-side strike). Impact flash ≈0.07 s; fragments persist ≈0.35 s. Repeated hits must never stack opaque clouds over the target's silhouette.
4. Sound: hit sound only on confirmed physical impact; miss = gun only; hit adds target sound; kill adds the heavier explosion.

Propulsion (same job — one presentation pass):
5. Exhaust states from `driveEnvelope.js`: idle = small luminous cores; accelerating = bright core + expanding plume; coasting fast = reduced flame + long residual trail; boost = immediate brilliant core, narrow elongated plume, secondary colour; boost released = core normalizes over ≈0.2 s, trail persists; hard turn = emitted trail continues along the old route. Keep authored per-ship engine colours/identities.
6. Boost-stop sound: short descending turbine in the empty `audioSystem.js` handler, so boost-off is heard the instant it happens.

## 4. Verify (Tier 2)

- One short clip through fh2-refvid-10's capture harness inside game-lock (Foundry: fire both starters at a rock/fighter, boost on/off, hard turn). Watch it: barrel origin, tracer shapes, impact point, boost stages all readable at gameplay distance.
- Focused render/audio tests through own-tree; `node --check` edited files.
- No sim files in the diff. If a bolt's visible origin diverges from its sim spawn, that's a bug in this job — fix the presentation to match the sim, never the reverse.

## Session nuance (do not lose these)

- Evidence caveat [26§4]: comparison capture was silent; all audio items are design proposals.
- Banked audio lessons NOT in this job's scope (floating): distinct miss/hit/kill/engine/emission sounds
  kept intelligible in busy mixes ([16]§42); per-family engine character — fighter spool, tug rumble,
  damaged misfire, racing whine, experimental alien — upgrades altering sound ([16]§43); location audio —
  hangar reverb, tunnel reflections, hull-transmitted impacts, tether resonance, space-exit acoustic jump,
  capital-ship LF presence ([16]§44). Do not silently drop these; they need their own owner call.
- Full session record: `fh2.refvid.00-session-digest.md` §A3 and §B42–44.

</details>

<details>
<summary>Superseded draft 04 · historical context only</summary>

# fh2-refvid-04-foundry-opening: the first fight is in front of you

Lane sim/render. First hour: yes. Priority 4 of the reference-video set. movesSim: LIKELY (spawn heading at first-round setup — check swarm-r1 replay; lead re-records if moved). dependsOn: none (verify with fh2-refvid-10 harness when available).

## 1. What the player gets

Start a Foundry run, hold forward, fire — and the opening attack comes straight at you. The dramatic blast-door entrance the game already built is no longer missable by doing the most natural thing a new player does.

## 2. Today (read before editing)

- Foundry start position and opening gate: `src/data/foundryHall.js`. Codex measured the opening gate **280 world units behind the spawn heading** in the recorded run (re-verify at HEAD — layout may have moved).
- Opening camera: `src/render/foundryOpeningCamera.js` — holds ≈1.1 s, then ≈0.25 s transition; any flight input dismisses it. Gate opens at ≈1.9 s, release sequence ≈2.2 s.
- First-round setup: `src/systems/survivalRun.js`.

## 3. The design call (already made)

1. In first-round setup (`survivalRun.js`), orient the player toward the actual gate position once, before control is handed over. Keep the starting position and the gate where they are.
2. In `foundryOpeningCamera.js`, frame ship AND gate together through the opening sequence.
3. Start the transition into normal flight framing when the door opens. If the player moves earlier, begin that transition immediately over 0.45 s.
4. Firing and steering work throughout the transition.
5. Keep the existing protection against enemies harming the player before their first action.
6. Arrange the existing starting rocks on either side of that approach, centre left open for the Wasps.

## 4. Verify (Tier 2–3)

- Owner's test through the live route: fresh Foundry run → default gun → hold forward and fire. Without rotating or hunting an off-screen indicator, the opening attack is directly ahead. Capture one clip via fh2-refvid-10 (inside game-lock) or world-stills; open the frame and look.
- `check:sim:quick` through own-tree if spawn/setup state changed; name any moved replay.
- Focused tests for first-round setup through own-tree. Reduced-motion path must still skip the establishing shot cleanly.

## Session nuance (do not lose these)

- Evidence caveat [21]: Codex's own capture script held forward *away* from the gate — part of the
  "empty chase view" was script error, not game design. Judge this job by the fresh test in §4, not by
  that recording. Timings as-found: opening hold 1.1 s + 0.25 s transition (input dismisses), gate at
  1.9 s, release complete 2.2 s; gate measured 280 WU behind spawn heading in `foundryHall.js` layout.
- Full session record: `fh2.refvid.00-session-digest.md` §A4.

</details>

<details>
<summary>Superseded draft 05 · historical context only</summary>

# fh2-refvid-05-chase-closer-transition: closer chase, honest transitions

Lane render. First hour: yes. Priority 5 of the reference-video set. movesSim: NO (render/input presentation only — the blend must never write sim state). dependsOn: fh2-refvid-10-camera-capture (for acceptance clip; code itself is independent).

## 1. What the player gets

Third-person sits closer and lower: the ship fills ~14–16% of frame width (today ~11% for the Hitch) around 64% down the screen, so weapons, damage, cargo and engine assemblies are actually visible. Switching views stays fluid mid-turn and mid-reverse, and aiming/markers never jump to destination-camera math while the picture is still travelling.

## 2. Today (read before editing — all verified 2026-12-17)

- Overhead tilt 74° (`OVERHEAD_TILT_DEG`, `src/data/cameraFraming.js:16`), fixed south offset (0, D·sin, −D·cos) in `src/render/camera.js` `computeOffset`. Distance 144 Adventure / 184 Swarm (`src/render/tabletopPolicy.js:621,629`). **Retain 74°** — converged decision; do not re-open the tilt.
- Stern rig default distance 60, height 24, lookAhead 28 (`RACING_RIG_DEFAULT`, `src/systems/racingSteer.js:23`; pitch ≈15° down). `racingRigOf` clamps each field and recognises two historical untouched triples (58/22/36 and 80/42/24).
- Blend: `RACING_CAMERA` in `src/render/racingCameraBlend.js:23-39` — switchS 0.66 s, half-turn extra 0.32 s, smoothstep easing, yaw-follow lag 0.13 s, speed pullback +30% / lift +22% by 460 WU/s. Polar orbit around the hull; the ship's projected position is interpolated, not raw world points.
- Camera publishes displayed pose (`stampDisplayedPose(viewKind, mix)`, `camera.js`) but `src/systems/input.js` and `src/ui/flightViewProjection.js` still choose direction math by REQUESTED mode in places (Codex finding [§13/§6] — grep every `resolveSteeringView` consumer and audit each).
- Landed precursor: commit `4492465bb9` already raised overhead 60°→74°, rig 80/42→60/24, eased arc, and fixed `\`/R3 being swallowed in Swarm. This job is the next step, not a redo.

## 3. The design call (already made)

1. Rig default: distance 60→**45**, height 24→**18**, lookAhead 28→**21**. Update `RACING_RIG_DEFAULT` AND the untouched-triple recognition in `racingRigOf` so profiles still on an old default triple migrate to the new default, while genuinely tuned triples are preserved exactly (`test/racing-refinement.test.mjs` pins this behaviour — rewrite its pins with the new rule).
2. Transition: switchS 0.66→**0.60 s** when already aligned; half-turn extra stays 0.32 s. Keep speed pullback/lift, turn lag + turn lead, drift blend, reduced-motion plain rig, large-hull distance/height floors (`camera.js` hullRadius clamp) and all player-customised settings ranges (24–140 / 6–64 / 0–120 stay).
3. Transition agreement: aiming, HUD bearing and enemy markers use the DISPLAYED camera orientation (blend mix / published pose) for the whole switch, both directions, including a mid-switch reversal. No instant jump to destination-mode direction math at switch start.
4. Manual switch only. `\`/R3 (and race auto) remain the way in; do NOT add proximity/altitude auto-switching — that was floated in analysis, never converged, and it fights the pilot's chosen view in combat. (Recorded in `docs/systems/camera.md` §7.)
5. Keep the CX-019 hard law: zero camera roll/shake from this work. The reference chase rolls with the ship; SpaceFace deliberately does not.

## 4. Verify (Tier 2)

- Owner's test: hold the controller aiming stick toward a stationary landmark, switch views while turning, then reverse the transition halfway. Aim direction and enemy markers travel continuously with the picture — no jump. (Keyboard/mouse equivalent via the live input path, not hand-set fields.)
- One acceptance clip via fh2-refvid-10 inside game-lock: overhead→stern while turning beside a pillar, reverse halfway, boost through. Open frames: Hitch ≈14–16% width, ≈64% down screen; transition ≈0.6 s aligned, longer on half-turn; no horizon flip.
- Focused tests through own-tree: `test/racing-refinement.test.mjs`, `test/third-person-controls.test.mjs`, `test/racing-render.test.mjs` (update pins only where the new values/rules require). `node --check` edited files. `check:sim:quick` only if any shared code path was touched — it should not be.

## Session nuance (do not lose these)

- Reference timeline [26§6]: 11.3 approach forming → 12.28 lined up, nearly overhead → 12.40 camera starts
  around ship → 12.58 horizon enters → 12.78 ship lower frame → 12.91 chase settled, avenue continues.
- Foreshortening stat [26§6]: ground circle apparent depth/width ≈87% at 60° vs ≈96% at 74°, centre-frame.
- Old-camera lurch mechanics fixed by `4492465bb9`, do not reintroduce [5]/[2057-5]: (a) fastest on first
  frame; (b) orbit reversal when turning past opposite heading. Plus [2057-8] known limitation: players who
  manually recreate either historical default triple get new defaults — accepted in-session.
- Hitch ≈11% width measured on `.devshots/camera-flight/after/200.jpg`; target 14–16% at ≈64% down-screen.
- Keep-list [26§6]: speed pullback, turning lag, reduced motion, large-ship clearance, custom settings.
- Full session record: `fh2.refvid.00-session-digest.md` §A5, §B8–14.

</details>

<details>
<summary>Superseded draft 06 · historical context only</summary>

# fh2-refvid-06-foundry-landscape: an avenue, districts and a skyline

Lane render/content. First hour: yes. Priority 6 of the reference-video set. movesSim: NO for dressing; YES if new solids enter flight/collision truth (declare it; lead re-records). dependsOn: none (pairs naturally after fh2-refvid-04).

## 1. What the player gets

The Foundry reads as a place with routes: a glowing molten channel runs the length of the freight railway so the eye never loses direction during a camera switch; numbered loading bays repeat overhead and in chase; three kinds of structures make streets and corners; and whichever way you turn, a distinct skyline landmark tells you where you are and where to fly next. This is the "stable visual reference during transitions" lesson built into the world.

## 2. Today (read before editing)

- Railway with sleepers every 34 WU, parallel rails, hazard rows: `src/render/arenaSets/foundryLevelArchitecture.js`.
- Far skyline ("stencils") mainly along one wall: `src/render/arenaSets/foundryStencils.js` — some chase headings currently face near-empty horizon.
- Hall layout/collision truth: `src/data/foundryHall.js`. Keep the two in agreement exactly as they do today; dressing that contradicts collision truth is a bug.
- Evidence frame: `.devshots/world-stills/adv-helios-station-t500.png` (2026-12-17 capture) shows our overhead streak over open void vs the reference's continuous avenue.

## 3. The design call (already made)

Railway:
1. Narrow recessed glowing molten channel between the two rails.
2. Grate over every fourth sleeper interval (alternating exposed/covered).
3. Large diagonal industrial stripes where the railway crosses a working bay.
4. Numbered loading bays along both sides at ≈250 WU intervals; same number on roof AND upright face (Bay 03 overhead is Bay 03 in chase).

Buildings — three staggered groups along the railway, clear main avenue + side entrances, never identical mirrored rows:

| Structure | Footprint | Height | Role |
|---|---|---|---|
| Low processing machinery | 60 × 90 | 18 | Ground movement stays readable |
| Loading buildings | 90 × 140 | 55 | Streets and corners |
| Smelting towers | 70 × 70 | 140 | Distant orientation |

Every structure reaching into the playable flight path is physically solid. Overhead, the player and all routes stay visible.

Skyline — one fixed identity per direction (world-anchored, never camera-following):
- Three enormous furnace stacks with drifting exhaust.
- An unfinished capital ship suspended between gantries.
- The freight interchange, trains entering/leaving tunnels.
- The furnace complex with enormous moving machinery.

Performance is part of the design: shared geometry/animation, lights baked into materials, no per-structure light objects, no new unbounded draw growth. The 60 fps floor is a feature of this job, not an afterthought.

## 4. Verify (Tier 2)

- Owner's test: freeze a chase-view frame flying any heading in the Foundry — you can name the direction you face from scenery and see somewhere interesting to fly next. Check all four headings, not just the composed one.
- Overhead still: player, avenue and routes all readable; no dressing occludes the pilot (clearance/occluder systems in `docs/systems/camera.md` §2 still the authority).
- One clip or still set via fh2-refvid-10 / world-stills; open and look. Focused arena tests through own-tree; declare any collision-truth change and run `check:sim:quick`.

## Session nuance (do not lose these)

- Banked context (floating, not this job's spec): per-location palette table — Foundry molten orange/
  blackened steel/cobalt/white-hot, Helios solar gold/ivory/blue glass, Ceres rust/amber/graphite,
  Cryo ice/cyan/red, Pirate salvaged/neon, Military regimented ([16]§25); multi-scale composition
  discipline ([16]§16); organized-density per-district contents ([16]§20); performance list — instancing,
  shared materials/atlases, distant reps, interior culling, streaming, batched motion, distance LOD,
  60 even fps as feel ([16]§61).
- Full session record: `fh2.refvid.00-session-digest.md` §A6 and §B16–28, §B61.

</details>

<details>
<summary>Superseded draft 07 · historical context only</summary>

# fh2-refvid-07-combat-information: know what matters, when it matters

Lane screens/render. First hour: yes. Priority 7 of the reference-video set. movesSim: NO (presentation of existing state only). dependsOn: fh2-refvid-01-gun-reliability (heat instrument removal lands there; this job consumes the freed space).

## 1. What the player gets

During combat the screen stops asking the player to read everything at once. Firing direction and confirmed hits appear at the aiming point; power readiness reads by colour at a glance; instructions describe the action the player is doing right now and then leave; killing something shows its scrap value where it fell and credits with a visible "+N Scrap" — never claiming money still floating in space.

## 2. Today (read before editing)

- Persistent telekinesis instruction paragraphs: `src/ui/swarmTeaching.js`, `src/ui/controlPrompts.js` (Codex captured one talking over flight).
- Confirmed scrap award path: `src/systems/survivalRewards.js`, `src/systems/runSession.js` (use these receipts; never infer credit from the kill event).
- HUD owners: overhead vs stern compositions already differ for racing (`docs/systems/camera.md`); extend that principle, don't fork a second HUD.

## 3. The design call (already made)

1. Heat instrument: gone (fh2-refvid-01). Main cluster keeps hull, shield, speed, tether condition.
2. Firing direction + confirmed-hit feedback at/near the aiming point.
3. Powers: full-colour icons when ready; darkened on cooldown with colour progressively revealed as it recovers; show the numeric countdown when the player tries to use an unavailable power.
4. Contextual prompts — replace persistent paragraphs with action-state instructions (keyboard wording shown; pad/touch equivalents required):

| Player state | Instruction |
|---|---|
| Hasn't used telekinesis yet, enemies in view | Right-drag around enemies |
| Drawing the selection | Release to grab |
| Holding selected enemies | Left-drag to aim |
| Aiming the throw | Release to throw |
| Throw succeeded | Remove the instruction |
| Mechanic already learned | No persistent tutorial |

Drive each state from the telekinesis system's own events, not timers.
5. Scrap: show the dropped chip's value beside the actual chip; on collect, brief "+N Scrap" near the ship with the amount actually credited (confirmed award only).

## 4. Verify (Tier 2)

- Live-route clip via fh2-refvid-10: fight sequence showing hit feedback at aim point, power cooldown reveal + denied-use countdown, prompt state changes, scrap label on drop and credit on pickup. Open the frames.
- Focused HUD/teaching tests through own-tree; `node --check` edited files.
- Negative check: no frame claims scrap collected while the chip is still uncollected; no heat UI text anywhere in Swarm or Adventure.

## Session nuance (do not lose these)

- Situation-emphasis table [16]§37 (banked): Cruising→navigation/speed/opportunities; Fighting→threats/
  weapons/health/ammo; Tether→mass/tension/relative motion/release; Exploring→scans/entrances/hazards;
  Docking→alignment/distance/relative speed; Mining→ore/beam heat/fracture/cargo; Critical→failing systems.
  Principle survives heat removal even though its example (appearing heat meter) does not.
- Attention-split inventory [16]§39: ship, cursor, target, lower-left UI, minimap, off-screen indicators,
  prompts — worst in tether combat. Experiential tutorial scenario [16]§40 (enemy+loose rock, Rope prompt,
  predictable second enemy, release-rock kill) remains floating shorthand for the prompt table.
- Full session record: `fh2.refvid.00-session-digest.md` §A7 and §B36–41.

</details>

<details>
<summary>Superseded draft 08 · historical context only</summary>

# fh2-refvid-08-vertical-flight-core: a real below-deck dimension (engine job)

Lane sim/render. First hour: NO — later scope. Priority 8a of the reference-video set. movesSim: YES by design (new capability; must be inert where no vertical volumes exist). dependsOn: fh2-refvid-05-chase-closer-transition (camera agreement first). Owner direction, Codex-session converged: "EVE above, Freelancer below" — the ship gains genuine vertical flight inside marked spaces; ordinary flight is unchanged.

## 1. What the player gets

Approaching a marked entrance (torn hull, shaft, trench mouth) in chase view, the player can pitch down and descend beneath the flight plane — momentum preserved, no loading screen — fly a machinery space underneath, and climb back out into ordinary overhead flight. Switching overhead while underneath shows a cutaway of the deck they occupy; it never teleports the ship through a roof. Camera behaviour goes with it: closer/lower under ceilings, corners anticipated, pull-back as space opens (Codex §14, final §10 steps 6–8).

## 2. Today (read before editing)

- Flight is planar XZ (`src/systems/flightV3.js`, `src/core/flight/`); Y is presentation height for structures (`docs/systems/camera.md` §2 clearance). There is no ship Y as a simulated, collided dimension — that is this job.
- Camera clearance already solves "camera must never be inside a solid" predictively (`src/render/cameraGlide.js`, roof query in `cameraClearanceGuard.js`) and applies to both views. This job extends that thinking under ceilings; it does not replace the solver.
- Input owners to extend: keyboard/mouse/pad/touch paths via `src/systems/input.js` (grep `resolveSteeringView` consumers; fh2-refvid-05 owns the transition-agreement audit — build on it).

## 3. The design call (made in the Codex session; stage it exactly like this)

1. Marked vertical volumes (authored data) enable vertical propulsion. Outside marked volumes, behaviour is bit-identical to today — no new global switch, no off-by-default feature flag; absence of volumes IS the inert state.
2. Inside a volume: aiming above/below the central neutral band pitches the ship up/down (keyboard, mouse, pad, touch all reachable); ship accelerates vertically retaining momentum; player can level out, reverse, or abandon climb. Initial climb/descent speed cap 32 m/s. Assisted feel: default stable, per existing flight-model philosophy.
3. Player collision in Y against volume geometry from day one. Projectiles, tethered bodies, the Rope, AI and saves follow in declared stages — this job lands player + camera + collision and names the follow-ons in its receipt; do not silently fake the rest (invisible collisions were called out as failure in the session).
4. Camera: under a ceiling the rig moves closer and lowers; roof-glide anticipation keeps the eye out of solids and preserves doorway sightlines; emerging expands naturally. Overhead-underneath = selective cutaway of the occupied deck (presentation only, collision truth unchanged).
5. Leaving a volume climbs smoothly back to the ordinary plane. Changing camera in open space keeps position, velocity and altitude.

## 4. Verify (Tier 3 — simulation behaviour changes)

- Determinism: `npm run -s check:sim:quick` through own-tree; behaviour-lock in a private folder for affected replays; lead re-records. Ordinary-space replay hashes must not move (volumes absent there) — if one does, that's this job's bug.
- One game-lock clip (fh2-refvid-10 harness pattern): overhead approach → chase descend through a test entrance → under-deck flight → climb out → overhead. Watch: no camera-in-solid frames, no teleport, momentum continuous.
- Old-save fixture: a pre-job Adventure save loads and flies identically in ordinary space.
- Machine safety: own-tree/game-lock only; one boot for the acceptance clip, inside game-lock.

## Session nuance (do not lose these)

- Region table [16]§45: Open space / Orbital infrastructure / Surface flight / Industrial districts /
  Interiors / Underground — overhead players should *meet* 3D-rewarding places naturally.
- Seamless-entry vignette [16]§46: follow a damaged transport into a refinery service entrance, lit tunnel
  with moving rail freight + pressure doors + branching shaft + pursuers, emerge opposite side — no momentum
  loss, loading break, or pursuit interruption; interior is the same physical place.
- 3D-control residues NOT in [26§10] steps (floating): roll, vertical strafe, altitude-hold, assisted/stable
  learning mode [16]§48. Downstream banked: 3D Rope vignettes (9) [16]§49; ship-size gating (scout shafts,
  tug tears entrances, freighter carries craft…) [16]§50.
- Full session record: `fh2.refvid.00-session-digest.md` §A8 and §B45–50.

</details>

<details>
<summary>Superseded draft 09 · historical context only</summary>

# fh2-refvid-09-lower-machinery-deck: Blackbox Runs, underneath

Lane content/sim. First hour: NO — later scope. Priority 8b (content follows engine). movesSim: YES (new compartment objectives; lead re-records Adventure fixtures as needed). dependsOn: fh2-refvid-08-vertical-flight-core.

## 1. What the player gets

A fourth compartment underneath the existing Blackbox Runs derelict freighter in Vesta Forge: fly over the wreck normally, spot the torn hull section, drop underneath in chase view, thread stationary machinery, shoot two retaining clamps, tether an intact engine component and tow it out — back the way you came, or out through a freight hatch you open from inside. The thing only SpaceFace does: extract the treasure with physics, through the hole you flew in.

## 2. Today (read before editing)

- Blackbox Runs layout (Counterweight Gallery, Pressure Hold, Relay Vault; flight recorder, reactor memory core, movable obstacles, towable equipment): `src/features/derelictExpedition/layout.js`. Extend this layout; do not fork a second expedition system.
- Hitch collision radius 14 (Codex-session figure — re-verify against the live ship definition before sizing anything from it).

## 3. The design call (dimensions made in the Codex session)

Add the Lower Machinery Deck as an optional compartment under the upper deck:

| Feature | Specification |
|---|---|
| Entrance width | 100 m |
| Entrance clear height | 56 m (flight level 0 m → underside −24 m; interior floor/machinery −48…−80 m) |
| Suggested inside altitude | −48 m |
| Climb/descent cap | 32 m/s (from fh2-refvid-08) |
| Clear approach before first obstruction | 200 m |
| First passage length | 320 m |
| Machinery room width | 180 m |

Route: descend under the broken hull → between stationary machinery → climb over one obstruction → shoot two retaining clamps → tether the engine component → exit via entry route (towing, with mass/clearance consequences) or interior release opening an external freight hatch. Overhead, the compartment reads as a faintly lit space under a torn deck with occasional debris drifting out — an invitation, not a marker.

## 4. Verify (Tier 3)

- Full-route playthrough clip inside game-lock: overhead orbit → descend → clamp shots (visible geometry, real hits) → tow out both exits → overhead. No invisible collisions: every shot, tow and scrape agrees with visible structure.
- Existing Blackbox compartments unchanged: previous objectives, saves and expedition completion still work (old-save check).
- `check:sim:quick` + behaviour-lock private folder through own-tree; name moved fixtures for the lead re-record.

## Session nuance (do not lose these)

- Overhead invitation read [26§10]: long damaged freighter, torn hull section, faintly illuminated space
  beneath upper deck, debris occasionally drifting out — discoverable without a marker.
- Side profile heights: flight level 0 m, hull underside ≈−24 m, interior cruise −48 m, machinery floor ≈−80 m.
- Full session record: `fh2.refvid.00-session-digest.md` §A8.

</details>

<details>
<summary>Superseded draft 10 · historical context only</summary>

# fh2-refvid-10-camera-capture: one repeatable comparable flight

Lane render/tooling. First hour: yes. Priority: enabler for fh2-refvid-03/04/05/06/07 acceptance. movesSim: NO (capture only; scripted inputs must use public controls). dependsOn: none.

## 1. What the player/lead gets

A landed script that flies the same short Foundry manoeuvre set every time — forward run, turn at a pillar/gate, overhead→stern switch mid-turn (`\` key), switch reversed halfway, boost through — and writes frames + a clip to `.devshots/camera-flight/`, so any camera job can be judged by watching one clip instead of inventing a new probe. This replaces the Codex session's one-off capture (`4492465bb9` era; scripts still live only in `.devshots/camera-flight/{flight,compare}.mjs`, ignored tree).

## 2. Today (read before editing)

- One-off capture exists: `.devshots/camera-flight/` (before/after frame sets, `flight.mjs`, `compare.mjs`, `preview.jpg`) and the side-by-side mp4 under the Codex session's visualization folder (local path, not repo truth — treat as perishable).
- Sanctioned stills route: `node scripts/engine/world-stills.mjs show <id>` (real renderer over replay state, no game boot). DOM-screen bench (`scripts/ui-bench.mjs`) cannot photograph flight camera.
- Boot route: anything booting the game runs inside `node scripts/fleet/game-lock.mjs run -- <cmd>`, one boot per run, no bursts (owner laptop safety). Reference capture 2026-12-17: world-stills Helios still took 203 s wall on the busy shared machine (scene-load retry, `settled=false`, frame complete) — budget for that, run once.

## 3. The design call (made here; director may adjust name/place)

Promote the one-off into landed tooling (suggested: `scripts/camera-flight-capture.mjs`, following neighbouring probe conventions in `scripts/AGENTS.md`):
1. Deterministic seed/save; public keyboard/controller inputs only (real key events, including the actual `\` switch — never call camera internals to fake the pose).
2. Fixed manoeuvre script with timestamps: straight run → turn → switch → reverse-switch → settle chase → boost. Same script Codex used conceptually, so before/after comparisons stay valid.
3. Output: PNG frames at switch moments + mp4 clip + a one-line JSON receipt (commit, seed, input list, output paths) under `.devshots/camera-flight/<label>/`. Cleanup of browser/server processes on every exit path.
4. A `--still=<world-stills-id>` convenience mode is optional; do not build a second capture system — if world-stills grows a stern-view stage, prefer it and say so in the receipt.

## 4. Verify (Tier 2)

- One run inside game-lock produces clip + frames; open them and confirm: ship centred through switch, no camera-in-solid frames, inputs visibly the scripted ones.
- Re-running with the same seed reproduces the same manoeuvre timing (paths may differ slightly under load — flag, don't chase).
- `node --check` the script; focused contract test if the repo's probe tests cover new scripts.

## Session nuance (do not lose these)

- Capture provenance [6]: original Foundry footage reached the old camera via the existing controller
  event (keyboard path was broken in Swarm then); revised flight used the real keyboard shortcut. Public
  inputs only remains the rule either way. Codex's mp4s live under `.codex\visualizations\2026\12\18\01a286d1…`
  — local/perishable, never cite as repo truth; `.devshots/camera-flight/` frames are the in-repo evidence.
- Full session record: `fh2.refvid.00-session-digest.md` §F (artefact paths) and timeline [3]–[10].

</details>
