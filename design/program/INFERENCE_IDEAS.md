<!-- LIFETIME: ACTIVE_PROGRAM -->
# INFERENCE ideas • Finishing work

The [build map](../../build_map.md) carries the large work. These are small, independent finishes on existing surfaces. Use the first-hour [briefs](../../plans/first-hour/README.md) for changes to rules, saves, input and performance. Keep the local surface's existing accessibility, translations and data source. An already working detail needs no second implementation.

## SEED SHIFT • 12 December 2026

Take a clean owner, check that the ordinary route uses it and make the named difference. Keep the file boundary small. For visuals look at the result on the existing surface. For language preserve localisation keys. If the underlying data is missing, leave the reason here for the lead instead of fabricating it. Update the row when the change lands.

| Id | Player-visible change | Paths | Done | Do not | Status |
|---|---|---|---|---|---|
| SHIFT-01 | **Travel line** · Append the destination sector once when the job is elsewhere | `src/ui/hud.js` | A local objective has no suffix and a distant one names the sector | No extra HUD row | OPEN |
| SHIFT-02 | **Plain cause** · Say “Shot down” for a confirmed gun kill with no weapon name | `src/ui/killFeed.js` | An unknown impact is still unknown | Never guess attribution | OPEN |
| SHIFT-03 | **Salvage** · Give salvage a three-shard silhouette in the shared glyph set | `src/ui/glyphs.js` | Readable beside a cargo crate at the smallest receipt size | No new font | OPEN |
| SHIFT-04 | **Unconfirmed** · Leave the top corner of an unconfirmed contact open | `src/ui/glyphs.js` | Confirmed and unknown differ in greyscale | Keep team colours | OPEN |
| SHIFT-05 | **Clean caption** · Use the flight mode alone when no sector name exists | `src/ui/windowTitle.js` | No trailing separator during a jump | Keep build identity | OPEN |
| SHIFT-06 | **Cargo grades** · Cut two keel slots into the top grade and one into the middle | `src/ui/icons/commodityGlyphs.js` | Three grades stay distinct at inventory size | Do not change prices | LANDED |
| SHIFT-07 | **Medicine** · Use a recessed cut through the medical cross | `src/ui/icons/commodityGlyphs.js` | It cannot be mistaken for an add button | Keep the atlas footprint | LANDED |
| SHIFT-08 | **Tow** · Hang the small load below the tug with visible cable slack | `src/ui/icons/missionGlyphs.js` | Tow and escort cards differ in a single colour | No new objective type | LANDED |
| SHIFT-09 | **Magnet** · Leave a gap between magnet and salvage plate | `src/ui/icons/missionGlyphs.js` | The plate reads separately at small size | No animation loop | LANDED |
| SHIFT-10 | **Bar** · Put one missing chip in the rim of the bar glass | `src/ui/icons/stationGlyphs.js` | Silhouette survives the selected state | Keep the hit box | OPEN |
| SHIFT-11 | **Arrival risk** · Spell out the existing security tier beside its colour | `src/ui/sectorPostcard.js` | A muted palette still gives risk | No new risk calculation | OPEN |
| SHIFT-12 | **Empty country** · Use “No public berth” where the actual public berth count is zero | `src/ui/sectorPostcard.js` | A sector without a berth never suggests a dock | Unknown data stays blank | OPEN |
| SHIFT-13 | **Jump** · Give the existing spool cue a short “Drive winding up” caption | `src/ui/captions.js` | One caption per actual spool | No countdown prediction | OPEN |
| SHIFT-14 | **Pay** · Use the shared money formatter for salvage-rights gains | `src/ui/floatingText.js` | Large payments keep their sign and grouping | No wallet changes | OPEN |
| SHIFT-15 | **Reserve** · Name the nearest already-known refuel berth in the warning if available | `src/ui/fuelReserveWarning.js` | Empty-route fallback still makes sense | Never search the world from HUD | OPEN |
| SHIFT-16 | **Scuffed ink** · Allow one clipped print edge on the existing loss plate brand | `src/ui/brandMark.js` | The name remains legible at 720p | No new mascot | OPEN |
| SHIFT-17 | **Discovery** · Use the existing exploration glyph for a discovery receipt | `src/ui/toasts.js` | A discovery differs from a bounty | Keep reward priority | OPEN |
| SHIFT-18 | **Bounty** · Replace research jargon in the existing bounty lead with the actual quarry name | `src/ui/alerts.js` | A named lead and unnamed lead both fit | No invented identity | OPEN |
| SHIFT-19 | **Responsibility** · Put the initiating faction before the verb in a declared-war headline | `src/ui/worldNewsBeats.js` | The two sides are unambiguous in one line | Keep source and target order | OPEN |
| SHIFT-20 | **Short fare** · Give the missing credit amount in a denied jump | `src/ui/jumpNotice.js` | The gap equals fare less available credits | Do not alter eligibility | OPEN |
| SHIFT-21 | **Caller** · Prefix an interrupted transmission with the callsign already on the packet | `src/ui/comms.js` | A resumed line retains its speaker | Do not repeat the whole message | OPEN |
| SHIFT-22 | **Hurry** · Leave a dim steady pilot lamp between warning pulses | `src/render/beaconLampLife.js` | A still at the trough still reads armed | No extra light | OPEN |
| SHIFT-23 | **Entry** · Break the inbound beacon pattern at the actual berth mouth | `src/render/dockApproachBeacons.js` | The approach reads inward without arrows | No collision edits | OPEN |
| SHIFT-24 | **Deck** · Let the brightest edge graze the docking lip | `src/render/stationBerthLights.js` | A dark hull separates from the floor | Use current light seats | OPEN |
| SHIFT-25 | **Scorch** · Orient the long scratch in a boss scorch along the supplied hit direction | `src/render/floorMarks.js` | A sideways blow leaves a sideways mark | Keep pool capacity | OPEN |
| SHIFT-26 | **Recovery** · Clear tint on a recycled mesh before applying a new flash | `src/render/hullHitFlash.js` | A reused ship starts clean | Do not clone materials | OPEN |
| SHIFT-27 | **Safety culture** · Change one service stencil to “KEEP HANDS. CLEAR.” | `src/render/arenaSets/foundryStencils.js` | Readable close to a working press | Never print over a hazard edge | OPEN |
| SHIFT-28 | **Kiln counts** · Use an open mechanical digit slot for a blank score | `src/render/arenaSets/foundryTallyBoard.js` | An empty slot differs from zero | No second score source | OPEN |
| SHIFT-29 | **Door weight** · Let the last visible safety tooth settle with the existing close phase | `src/render/arenaSets/foundryDoorMotion.js` | The gate looks seated on the blocking tick | No delayed collision | OPEN |
| SHIFT-30 | **Warning** · Keep a distinct dark gap between already scheduled pulses | `src/render/arenaSets/foundryEventLight.js` | Two pulses read as two against the floor | No new flicker event | OPEN |
| SHIFT-31 | **Patchwork** · Break a stripe at a repaired panel seam on outlaw liveries | `src/render/illustratedLivery.js` | Clean civil hulls keep straight paint | Never cover the player mark | OPEN |
| SHIFT-32 | **Handles** · Concentrate wear on exposed attachment edges | `src/render/illustratedWear.js` | A lit edge reads polished beside recessed paint | No overall noise layer | OPEN |
| SHIFT-33 | **Worked stone** · Expose a lighter mineral face on a fresh broken variant | `src/render/rockSurfaceLibrary.js` | A mined face differs from untouched rock | Reuse existing material roles | OPEN |
| SHIFT-34 | **Rope jaw** · Separate the clamp teeth with an unlit notch | `src/render/lineHardware.js` | Attachment reads even against bright plate | No new meshes in flight | OPEN |
| SHIFT-35 | **Loot** · Reserve the upper lamp segment for recoverable salvage | `src/render/salvageLamp.js` | A spent wreck stops advertising loot | Read eligibility only | OPEN |
| SHIFT-36 | **Cold iron** · Remove a stale heat accent on final wreck resolution | `src/render/vfx/wreckResolveRead.js` | A cleared wreck leaves no burning highlight | Keep the wreck itself | OPEN |
| SHIFT-37 | **Load** · Separate the numeric mass from the word for strain | `src/ui/lineStrainReadout.js` | A heavy anchor at rest does not look like a snap warning | Do not estimate new forces | OPEN |
| SHIFT-38 | **Promotion** · Name the first newly useful load beside the class change | `src/ui/lineClassMoment.js` | The example comes from actual new limits | No bonus stats | OPEN |
| SHIFT-39 | **Cooldown** · Put the ready tooth on the same side of every power cell | `src/ui/powerRail.js` | The last unfilled notch is consistent | Keep current hotkeys | OPEN |
| SHIFT-40 | **Shield** · Use a broken shield glyph when shields are depleted | `src/ui/targetCondition.js` | An unshielded target never shows a recharge promise | No hull changes | OPEN |
| SHIFT-41 | **Velocity** · Call excessive approach speed “Brake before docking” | `src/ui/dockDenyBanner.js` | Other denials keep their own reasons | No new speed threshold | OPEN |
| SHIFT-42 | **Second hand** · Print the last legitimate owner on a salvaged component if known | `src/ui/shipLedgerPanel.js` | Unknown provenance stays anonymous | No change to title | OPEN |
| SHIFT-43 | **Pricing** · Name the current shortage before its modifier | `src/ui/marketDriverPresenter.js` | A settled shortage loses its urgent label | No extra market query | OPEN |
| SHIFT-44 | **Yesterday** · Print “Ended” on a resolved price shock | `src/ui/marketNews.js` | The same cause no longer looks active | No wall clock | OPEN |
| SHIFT-45 | **Seal** · Give a broken seal a slash through its existing glyph | `src/ui/cargoBag.js` | An intact lot and a damaged lot differ without colour | Keep slot order | OPEN |
| SHIFT-46 | **Time** · Show which leg actually starts the clock | `src/ui/missionPreflight.js` | Untimed work has no deadline chip | Use contract terms | OPEN |
| SHIFT-47 | **Stale work** · Use the last known place when a completed contact is gone | `src/ui/screens/missionLog.js` | No raw station id in the archive | No change to live objectives | OPEN |
| SHIFT-48 | **Long absence** · Lead the return sentence with the last completed action | `src/ui/logbookRecap.js` | No recap when history is empty | Skip unverified events | OPEN |
| SHIFT-49 | **Signature** · Keep the last signed line attached to its speaker at narrow widths | `src/ui/endingEpilogue.js` | No orphaned signature at 720p | No change to ending choice | OPEN |
| SHIFT-50 | **Short load** · Print delivered units over quoted units for an actual partial fill | `src/ui/station/tradeReceipt.js` | A full fill keeps one quantity | No repeat purchase | OPEN |
| SHIFT-51 | **Unpaid** · Name the outstanding item instead of saying “Blocked” | `src/ui/station/stationDepartureModel.js` | A player can name the missing action | Do not create a new restriction | OPEN |
| SHIFT-52 | **Return** · Name the current berth on the paused station subtitle | `src/ui/screens/pause.js` | In flight the ship name remains | Do not replace Resume | OPEN |
| SHIFT-53 | **Recovery** · Use “Previous save kept” only when a previous generation exists | `src/ui/saveFeedback.js` | First-save failure does not promise a backup | No new storage writes | OPEN |
| SHIFT-54 | **Time** · Distinguish an unknown save date from a brand-new save | `src/ui/screens/saveNotices.js` | A missing timestamp never displays “just now” | Do not infer time | OPEN |
| SHIFT-55 | **Again** · Pair Retry with the actual last arena name when room permits | `src/ui/screens/gameOver.js` | Long arena names never crowd Back | Preserve focus | OPEN |
| SHIFT-56 | **Read the loss** · Keep killer and counter together in a single wrapping block | `src/ui/orrery/crucibleResultsLayouts.js` | Both lines fit at 720p | Do not shrink body text | OPEN |
| SHIFT-57 | **Machine name** · Use the local room's hazard noun in the next-round line | `src/ui/swarmTeaching.js` | Cryo never instructs the pilot to find a factory wall | Use existing room data | OPEN |
| SHIFT-58 | **Arrival** · Drop the distance suffix when a contact is docked at the current berth | `src/ui/watchlistHud.js` | Docked does not read zero metres away | No new watch polling | OPEN |
| SHIFT-59 | **Full** · Replace a progress percentage with “Hold full” when capacity blocks pickup | `src/ui/miningHud.js` | A depleted seam still says depleted | No automatic sale | OPEN |
| SHIFT-60 | **Keeper** · Name the actual component in the salvage action | `src/ui/wreckChoicePrompt.js` | A generic wreck keeps the generic action | No new item offer | OPEN |
| SHIFT-61 | **Customs** · Name the authority already present in the law record | `src/ui/sectorLawPresenter.js` | A neutral sector never borrows the last faction | No standing edits | OPEN |
| SHIFT-62 | **Lost signal** · Retain the last confirmed callsign in the failed hail sentence | `src/ui/hailTarget.js` | A missing ship is never called a stranger after identification | No fabricated reply | OPEN |
| SHIFT-63 | **Known route** · Use distinct solid and dashed keys for known and proposed travel | `src/ui/chart/chartLegend.js` | The legend matches the existing route styles | No new map layer | OPEN |
| SHIFT-64 | **Home** · Give the player's berth a cut-out mooring glyph when already tracked | `src/ui/chart/chartMinimap.js` | The same place stays recognisable at local zoom | Use shared chart symbols | OPEN |

## Earlier unresolved reports

These reports predate the current plan. Confirm the symptom on its current owner before using one. Historical batches and their original ids remain in Git at `6c218c0453a:design/program/INFERENCE_IDEAS.md`.

- RC-49 · Station tabs never hide their last row behind the tab rail · the station shell in `src/ui/station/` and its stylesheet · Market, bar and industry at 1280×720 are fully visible; `npm run check:ui:layout` passes · Shrink the rail · `station-market.png`, `station-bar.png` · OPEN — zcode-inf20 measured the residual at 1280x720 (one 43px2 head-band text-overlap, station-market/industry; see DEMO ledger D-row) and released it to the ORRERY lane
- SEED-SE-02 · Accepting or finishing a contract says so — the mission stingers play while their authored 'Mission accepted.'/'Mission complete.' rows sit unreachable · `src/audio/audioSystem.js` (`mission:accepted`/`completed`/`failed`/`expired` handlers), `src/ui/captions.js` (`EXPLICIT_RECIPE_CAPTIONS`) · A seed-4242 accept emits 'Mission accepted.' and complete emits 'Mission complete.'; failed and expired each emit one refusal-register caption; a focused test pins the four · Retune the stingers or the duck; double up where SE-01's generic emit already speaks — a handler-named caption wins; caption the board toast the player already reads · BLOCKED — only src/audio/audioSystem.js hears mission accept/complete
- SEED-SE-05 · A WANTED crossing or clear says its band — the sirens sound while the one 'Wanted.' caption row is dead, fed by a `vfx.wanted` id nothing emits · `src/audio/audioSystem.js` (`_onHeatChanged`), `src/audio/environmentMix.js` (`VISUAL_EVENT_CUES`), `src/ui/captions.js` · A seed-4242 band-crossing escalation emits one caption and the clear emits one; a focused test pins one caption per crossing and zero on inside-band heat packets · Caption every `heat:changed` packet — crossings and band-climbs only; resurrect the `vfx.wanted` visual-event route — the heat packet is the owner · BLOCKED — only src/audio/audioSystem.js hears heat band crossings
- SEED-PC-04 · No Man's Sky — a creature crosses ordinary space: fauna leave the alien-ecology sites · `src/data/alienFauna.js`, `src/systems/alienEcology.js` · One drifter-role species can appear unmoored in an ordinary populated sector pocket, posture/flee behavior unchanged, `collides: false` throughout · Site behavior changes; combatants; swarm-ring behavior; any collision · BLOCKED — appearance requires src/systems/alienEcology.js
- SEED-WL-05 · A settled Coldburn race leaves a record — `coldburnRey:raceSettled` gains its first listener · `src/systems/coldburnRey.js` (emit :91, `lastOutcome` write :120), `src/ui/marketNews.js` (`citeTrafficHeadline` pattern) · One listener turns the emit into a persistent cited line naming the winner and whether the run was sabotaged (or the next bid summary names the last winner read from the record); today zero listeners and a ~6 s popup is the whole receipt · Do not change race rules, bid math, or `coldburnRey:playerDelivered`; no standings screen · BLOCKED — coldburn race record only in untracked coldburnRey.js
