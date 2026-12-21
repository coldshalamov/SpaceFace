# Loot visibility options

[Build map decision](../../../build_map.md#flight-and-combat-decisions) · Design options only. No implementation assignment.

**Keep the request.** Players need to spot dropped value while aiming, tell what can be towed and see what actually entered the wallet. The treatments below have different costs and do not travel as a bundle.

| Option | Disposition |
| --- | --- |
| T2 visible money, T5 collection response | First visual candidates. Brighten the existing object and respond once to an accepted collection. Keep zero-value, refused and already-counted events silent. Retain current amounts and pickup behavior. |
| T1 persistent rings | Conflicts with CX-093. Keep the existing silhouette and avoid a second outline on everything. Reconsider only as an explicit change to that visual decision. |
| T4 towability, T7 Swarm silhouettes, T8 gear | Keep as separate recognition ideas. Use real eligibility and existing item identity. A marker cannot make a body towable. |
| T3 attraction and automatic repair | Changes reach, survival and progression. Excluded from visibility work. |
| T6 suppressing popups | Keep current receipts. Removing the only confirmation of a payment can make the HUD less trustworthy. |

## Original options and evidence

The proposals below are source material. The table above controls their use.

OWN = owner direction (this pass's brief, paraphrase + key phrases). MINE = this agent's
2026-12-17 code audit (secondary, labelled per row). REF/PROP/Codex layers from briefs 01–10 do
not apply here. Companion: `fh2.refvid.00-session-digest.md` addendum G (same date, same status).

No gameplay/render code was changed for this brief. All file:line references are as-read on
2026-12-17 against the working tree (dirty shared checkout; lines may drift).

---

## 1. Owner direction (OWN, 2026-12-17 — full fidelity)

Verbatim complaint as relayed: dropped gear/items are unreadable — things blow up and turn into
other things, nothing shines/glows "look at me", floats, lights up, spins like pickups in most
games; he can't tell towable packages/boxes from scenery; special objects instead trigger giant
intrusive popups; blown-up loot should be obvious glowing money that gravity-sucks into the ship
and flashes on absorb; arcade readability beats hyper-real same-looking boxes, especially on a
black space background.

Direction, restated as buildable rules:

1. **Special things GLOW.** Every collectible/towable has an unmissable emissive read at flight
   camera range on a black background. Dim-but-tasteful is a fail.
2. **They SPIN and FLOAT/BOB.** Idle motion on every pickup and towable, so the eye catches them
   even peripheral. A static box in space reads as scenery.
3. **Distinct colour/silhouette per type.** Money ≠ scrap ≠ repair ≠ power ≠ cargo ≠ towable
   mission object ≠ ammo-remains. No two gameplay classes share one costume.
4. **Blown-up loot is obvious glowing money.** A kill burst reads instantly as "money fell out":
   gold, bright, moving. Not grey metal that happens to be collectible.
5. **Magnet-suck into the ship.** Loot gravity-drifts/spirals into the hull from a generous range
   (arcade vacuum), not a nose-precision scoop.
6. **Flash/pop on absorb.** Collection lands with a visible flash/pop at the hull so the player
   feels the money arrive.
7. **Giant popups demoted.** The object itself carries the information. Centre/top giant text for
   loot-adjacent specials goes away or shrinks to small contextual labels at/near the object.
   Keep at most small contextual labels; danger-critical alerts are not loot and are out of scope.
8. **Arcade readability beats hyper-real same-looking boxes**, especially on black space.

Honest tension to record, not hide: the shipped look deliberately chose the opposite taste in
places (CX-093: "every glow from its own material, zero drawn rims/rings"; hazard/loot `pickupHalo`
forced invisible in the motion pass; owner-noted 2026-11-23 "no orbiting rings" in
`visualFactory.js`). This direction supersedes that taste call **for loot readability** if the
owner confirms at vetting. Tasks below mark exactly where they reverse a CX-093 decision so the
vetting is informed, not silent.

---

## 2. Audit (MINE, 2026-12-17 code reading — what exists today)

Shared presentation spine (all `type:'pickup'` unless noted):

- Motion: `src/render/pickupMotionPresentation.js` — tumble (3-axis, per-drop hashed rates),
  BV `pickupMotionTarget`, zero-G bob (`sin * 0.45`, 0.15 when magnetised), tractor spiral
  offset (visual range follows `presentationTableDrawWu`, fallback 200 WU), intake alignment
  inside 28 WU (spin settles, stretches lengthwise, compresses scale inside 25 WU), eject
  materialise overshoot (0.35 s), transponder double-flash scale ping (0.035, volatile 0.058).
  **Render-only; never writes sim.**
- Magnet (sim): `src/systems/mining.js` `_updatePickups` — homing vacuum (inherits player
  velocity + relative approach, impulse via physics authority). Small pickups only
  (`src/core/pickupKind.js`: `SMALL_PICKUP_MAGNET_RANGE_WU = 80`, radius ≤3.5, mass <5;
  repair canisters explicitly excluded). Combat loot (`data.combatLoot`, kill bursts) homes from
  **any distance** after a 0.5 s beat (`LOOT_HOMING_BEAT_S`) — see `mining.js:1760,1810,2633`.
  Swarm "Magnet" drop widens the vacuum for 5 s (`swarmDropMagnetRange`, `state.swarmDropMagnetUntil`).
  Enormous exclusions: payloads, anchored, claimed/npcMiningSource, `tetherPayload` without
  salvage pool, heist capsules, switchyard cars, physical-custody-only, latched pickups.
- Halo/ring: **suppressed by design.** `resolvePickupHaloPose` still computes glow/kick, but the
  motion pass forces `pickupHalo.visible=false`, opacity 0, and hides `worthBand`
  (`pickupMotionPresentation.js:410-420`); every builder sets `pickupHalo = null`
  (`visualFactory.js` credit chip / repair / power / swarm-drop / cargo). The worth-read double
  band for rich lots (`src/render/pickupWorthRead.js`) therefore never draws. CX-093's stated
  reason: material light on the body carries the read; no drawn rims.
- Labels: no world-anchored name label floats over a plain pickup. Identity is silhouette +
  material only. Scan/target path gives `scanLabel` text into the entity dossier
  (`src/ui/entityLinks.js` sheet, laid out in `src/ui/orrery/popupsLayouts.js`).
- Collect feedback: intake stretch/compress (above) + `pickup:collected` VFX recipe
  (`src/render/vfx/actionEventRecipes.js:73` — "transfer/connection", 0.58 s pale green) +
  floating text at the object (`src/ui/floatingText.js: pickupFloatingTextSpec` — `+N cr` for
  chips, `+N <name>` for commodities; repair/custody/unknown float **nothing**) + cash counter
  tick. No hull flash owned by the pickup itself.

### Per-type table

| Type (entity `kind`/`payloadType`) | Spawn owner | Render owner | Glow today | Spin/bob today | Magnet today | On collect | Spawn/collect popup | Why it fails the owner test |
|---|---|---|---|---|---|---|---|---|
| **Credit chip** `credit_chip`/`credits` (Adventure kill money; Swarm run chip via `survivalRewards` entitlement) | `lootShards.js`→`loot:drop`→`mining._onLootDrop`; Swarm: `survivalRewards._dropRunChip` | `visualFactory.buildCreditChip` (gold hex stack, stamp emissive 0.85, body 0.42, metalness 0.88) | Weak warm gold; mostly dark metal under key light | Yes — shared pickup tumble/bob | Yes if small (radius 2.2, mass 0.1): 80 WU; combat loot any-distance after beat | Intake stretch + `+N cr` float | None on spawn; float on collect | The money is the dimmest hero object in the game: emissive <1 on high-metal gold reads near-black on black space at chase distance |
| **Ore / commodity pickup** `ore` + `commodityId` (mining yields, kill-burst materials, cargo spill) | `mining._spawnPickup` / `_spawnLootBurstPickup`; `lootShards` recipes (`killRewards.js`) | `buildPickup` gem branch + `pickupShapes.js` per-category silhouettes (16 shapes, flat-shaded) | Per-commodity colour, emissive 1.15 (rich 1.55), worth tiers dim junk to ×0.72 glint (`pickupWorthRead.js`) | Yes | Yes (small) | Float `+N name` | None | Colour exists but is dark-tinted (`color×0.55 lerp to brown`, metalness 0.82); 16 category silhouettes at radius 2.2 are indistinguishable specks at flight range; halo that would separate them is hidden |
| **Scrap metal** `scrap`/`cmdty_scrap_metal` | Same lanes as ore | `buildPickup` scrap branch: warm-metal chunk, emissive `#a86c28` ×0.72 | Dull bronze glint only | Yes | Yes (small) | Float as commodity | None | Scrap — the most common drop — is deliberately the quietest read; reads as debris/scenery, the exact owner complaint |
| **Salvage-rights chit** `salvage_rights` | `stuntGrammar.js` via `loot:drop` | Falls through generic gem (no bespoke builder found) | Generic commodity colour path | Yes | Yes (small) | Float `+N SALVAGE RIGHTS` | None | A money-like entitlement with no money costume; same speck as ore |
| **Repair canister / swarm repair cell** `repair_canister`/`swarm_repair` (payload form too) | `swarmSupply.js` (Swarm); sandbox/Adventure canisters; thrown heal-on-hit | `buildSwarmRepairCell`: barrel + green-white lit band (emissive 2.6 pulse) + white weld 2.4 + mint crown cross 2.0 | **Strong** — brightest shipped pickup family | Yes (pickup form); payload form via physics only | **No** — explicitly excluded from small-magnet (`isSmallMagnetPickup` returns false; mass 12) | Heal + owner receipts; floats nothing in `floatingText` | Heal receipt via owners, no loot popup | Glow is right, vacuum is absent: the one pickup you most want sucked in when hurt must be nose-scooped. Cross/band legible only fairly close |
| **Power charge / charge cell** `power_charge`/`charge_cell` (pickup + payload) | `combat.js:761` payload spawn; plants/mercies | `buildPowerChargeCell`: dark cage + violet core emissive 2.8 pulse | Strong violet core | Yes / physics-only as payload | Pickup form: classified power-first, small-magnet excludes repair only — charge pickups can magnet; payload form no | Cargo/charge credit via owners | None | Good core, dark housing vanishes; payload form loses idle spin/bob read |
| **Cargo canister / custody pod** `cargo`, `freightCustodyPod` | `lootShards` civilian-manifest payloads, spills, plants | `buildPickup`→`buildPayload` generic canister (shared cylinder+collars) + amber placard 2.3 + transponder 1.6; custody clone pulses amber 2.2 | Placard/transponder only; shell unlit grey-blue or commodity×0.45 | **No idle presentation spin/bob** (payload path; physics drift only) | **No** (payload/large; requires Line or direct scoop) | `_collectPayload` drains salvagePool on overlap; custody rules gate NPCs | Scan → dossier sheet; otherwise none | The worst offender: dozens of mission/civilian/custody meanings share **one** grey canister costume; placard is a small dorsal patch invisible from half the headings; nothing marks "tow me / mine / stolen" at a glance in-world |
| **Sealed payload (generic towable)** `payload` default | `spawnPayloadEntity` (`industrialBeam.js`) callers everywhere | `buildPayload` (above) | As cargo | No idle spin | No — by design (`tetherPayload` skipped in magnet) | Overlap only if it carries collectible content | `scanLabel` in dossier | Towable = same canister as scenery-adjacent cargo; tow verb taught by prompts/dossier, not by the object's look |
| **Volatile pod** (`volatileClass`/`volatileLamp`) | `lootShards` (PQ-148.01) + spills | `buildVolatilePod`: pressure bottle + containment cage, lamp colour per volatile class | Lamp-driven; silhouette-first hazard read | Physics only as payload | No as payload | Slam/corrosive/field consequences in sim | None in-world | Silhouette doctrine ("hazard bottle") is sound but still a quiet shell on black; lamp is small |
| **Brood remains** `brood_remains` payloads | `combat.js:699` on brood-family deaths | `buildBroodRemainVisual` per-kind builders, family paint, emissive 0.55 shell + glow bead | Family emissive, modest | Physics only (latchable ammo, ordnance tumble when latched) | No (payload) | Thrown impact consequences | None | Actually the closest to owner direction (kind IS the silhouette) — but remains are ammunition, not money; quiet at range |
| **Survivor pod** `survivor_pod` payload | `survivorPod.js` ejection loop | `buildSurvivorPod`: capsule, viewport burn 0.9, red mayday lamp strobe (per-pod clone) | Lamp strobe is the read; shell plain | Physics only | No (payload; tow/rescue by Line) | Rescue/tow consequences | Mayday comms/barks | Person-vs-cargo distinction exists in code comments ("never a canister") but at chase range it's another capsule with a blinking dot |
| **Swarm drops (8)** `swarm_drop` (`full_rack, heavy_hands, dead_weight, magnet, big_bang, double_scrap, loose_cannon, free_forge`) | `swarmDrops.js` — 1 per 12 credited kills, max 2 live, TTL 12 s | `buildSwarmDrop`: dark hex cartridge + one lit lens, per-drop hue (gold→icy), emissive 1.8 pulse + cartridge spin 1.6 rad/s; lens-up wobble keeps lens to camera (`SWARM_DROP_WOBBLE_RAD`) | Lens glows; shell `0x3a3530` emissive **0** | Wobble only (no full tumble by design); spin via pulse binder | Pickup form can magnet (small, mass 0.1) unless dropMagnet rules say otherwise; TTL pressure instead | Effect applies + **`toast` quip line** (`swarmDrops._applyDrop`: e.g. "Reload, darling.", ttl 2.5) | Collect toast; spawn vent-chime audio only | Best-in-game effort, still fails: all eight share one dark cartridge (hue is the only difference, lens small), 12 s TTL with no blink-out warning read, identity told by a toast *after* pickup instead of by the object before |
| **Mission towables: flight recorder + reactor core** (Blackbox Runs) | `derelictExpedition/layout.js` loot bodies (mass 180 / 360), `runtime.js` spawn | Authored assets (`pod_cargo_container` / interactive core), `scanLabel` "FLIGHT RECORDER / tow to receiver" | Asset-dependent; no loot-glow contract | No idle spin/bob contract | No (physical tow only — correct sim, unreadable presentation) | Deliver to receiver (brake inside, 2.5 s) | Objective lines + `scanLabel` dossier; presentation titles (`RECORDER FREE` etc.) | The owner's "engine component" case: a 900/1400-cr objective reads as wreck dressing until scanned; tow-ness lives in text, not in light/motion |
| **Module drop** `module` kind | Various loot lanes (pickup carries def id in `commodityId`) | Generic octahedron, flat `#9b6cff` (`commodityColor` module/cargo branch) | Flat violet emissive via gem path | Yes | Yes (small) | Float `+N <module name>` | None | One purple octahedron for every module in the game; name only appears after collection |
| **Salvage wreck** (beam-drain remains, not a pickup) | `mining._onShipDestroyed` aftermath | Wreck visuals + pool drain | "Glowing debris mass" per `mining.js:2038` comment | Static | N/A — hold beam on it | Beam drain pays pool directly | None | Out of loot scope strictly, but the owner sentence "things blow up and turn into other things" lands here too: wreck vs fresh debris vs scenery separation is a wreck-presentation question, noted not tasked below |
| **Loose Cannon turret** (post-pickup payload) | `swarmDrops._applyLooseCannon` | Payload path (turret body by asset/scene) | — | — | Towable payload | Auto-fires 60 s | Toast quip on the drop that made it | Spawned *by* collecting; readability is the drop's problem (above), listed for completeness |

Also audited, no separate row: `unlitDrop` caches (deliberately dark — smuggler dead-drop; any
re-glow must exempt them), NPC crew piles / titled spills in `mining.js` (magnet-excluded by
claim, correct), switchyard freight/rail (rail-bound scenery-machinery, correctly non-magnet),
station fuel tanks (structures, `masslineTetherable:false`), furnace/slate worksite pods
(`scanLabel` towables on the generic payload costume — same failure as cargo row).

### Tow interaction readability (specific)

- **Finding a towable:** nothing in-world distinguishes "Line this" from "ignore this" except
  (a) bespoke silhouettes for survivor/volatile/brood/station families, (b) the generic
  canister's amber placard (heading-dependent, small), (c) authored mission assets (recorder),
  (d) scan → dossier `scanLabel`. The telekinesis/latch candidate set
  (`tetherGameplay.js` eligibility: `masslineTetherable`, type exclusions) is a sim answer with
  no matching glow answer.
- **Latching:** contextual prompts exist (`src/ui/controlPrompts.js` / `swarmTeaching.js` prompt
  table banked in digest A7 — "Right-drag around enemies" → "Release to grab" → …), driven by
  telekinesis events. The rope itself is readable once attached; the *pre-latch* invitation is
  text, not light.
- **While towing:** rope/tension presentation carries it; the load's own identity still doesn't
  announce itself (no pulse, no bob authority, no "this is the objective" beacon). Blackbox
  objective titles compensate in text.
- Verdict: towability is currently a **data flag + paragraph** read. Owner direction requires it
  to be a **light + motion** read.

### The popup-compensation mechanism (named)

The owner did not name a file; these are the centre/top surfaces that fire on specials instead of
the object speaking. In likely-blame order for "giant intrusive popups" on special objects:

1. **`src/ui/alerts.js` one-voice floor** (top-centre `#alerts`, presented from `voice:surface`):
   every finite-ttl `alert` and every `voice:say` line lands here. Fed for loot-adjacent specials
   by `src/systems/survivalAnnounce.js` (wave openers, boss arrival danger line, elite-affix
   first-sight tells, hive-sac lesson — priority-routed through `voiceArbiter.js`, per-wave budget
   5). This is the recurring giant centre text during fights.
2. **`src/ui/discoveryPlate.js` moment plate**: `stage.show('banner', …)` plate (title 23 px,
   max-width 380 px, `hudSkin.js`) fired immediately on `setPiece:staged` and queued receipts on
   `discovery:plateUnlocked` / `uniqueWreck:bearingFixed` / ace encounters. Special places and
   objects announce as plates because the objects don't.
3. **`src/ui/firstBeatCentre.js`**: 30 px, letter-spaced centre word at 13vh for 1.3 s
   (`callout:firstBeat`) — first-success celebrations (first throw, first collect-class beats).
4. **`src/ui/toasts.js` receipt lane** (bottom lane, max 2–3): swarm-drop collect quips
   (`swarmDrops._applyDrop` → `toast {text: dropDef.line, kind:'good', quip:true}`), plus the
   mechanical `+N` receipts. Smaller than 1–3 but this is where drop *identity* is told — after
   the fact.
5. **Prompt deck + dossier** (`src/ui/promptDeck.js` decisions; `entityLinks.js`/`popupsLayouts.js`
   sheet): tow/scan/meet specials explain themselves in panels (`scanLabel` text) rather than in
   the world.

Demotion target is 1–3 for loot-adjacent specials (keep danger), 4 shrinks to the object's own
float/label, 5 keeps decisions-with-verbs (prompt deck is the correct home for choices) but stops
being the *identity* carrier.

### Why the player can't tell them from scenery (synthesis, MINE)

1. **Size:** pickups are radius ≈2.2 WU against chase-camera distances where the ship itself is
   ~11–16% of screen width (digest A5). A 2.2 WU speck cannot carry silhouette detail; only
   light + motion survive that range, and light is tuned below visibility.
2. **Emissive tuned for a lit scene, not black space:** money/scrap emissives are 0.42–0.72 on
   high-metalness dark albedo. On a black background with no key light pooling, they render as
   dark metal. The strong cases (repair 2.6, power 2.8, placard 2.3) prove the pipeline *can*
   shout — the common drops simply weren't given that budget.
3. **Rings/halos deliberately deleted (CX-093):** the one range-proof signal (a luminous ring
   readable when the body is 6 px) is computed then forced invisible. Worth-tier double band
   likewise never draws.
4. **One costume per problem:** generic canister = cargo = custody = jettisoned = civilian
   manifest = furnace pod = towable. Generic octahedron = every module. Dark cartridge =
   eight different run-changing effects. Colour differences that do exist sit below glance
   threshold at spawn distance.
5. **Magnet range contradicts the visual story:** presentation spiral reads to ~200–350 WU, sim
   magnet is 80 WU for small loot and zero for canisters/payloads. The eye promises a vacuum the
   sim doesn't deliver (repair/power/cargo excluded), so loot feels inert until you're on top
   of it — then suddenly snaps in via intake. Combat loot's any-distance homing is the honourable
   exception and still starts invisible at 80 WU+ for non-combat sources (ore spills, drops).
6. **Identity arrives as text after the fact** (collect toast quip, float text, dossier,
   announcer lines) instead of as light before the fact (§2 popup list).

---

## 3. Target behaviour per type (OWN direction, buildable form)

| Type | Glow target | Spin/float target | Magnet target | Absorb target |
|---|---|---|---|---|
| Credit chip (money) | **Hero gold**: emissive ≥ repair-band class, saturated | Fast tumble + bob (shipped motion, keep) | Combat: any-distance (shipped). Non-combat money: widened range (T3) | Intake + hull flash + `+N cr` float (shipped float, add flash T5) |
| Scrap / ore / salvage chit | Bright per-category colour light; junk tier **not** dimmed below glance (reverse worth-dim for common drops; rich still hottest) | Shipped tumble/bob | Widened small-loot range (T3, sim) | Flash + float |
| Repair canister | Keep shipped strong band/cross | Keep | **Magnet on** (sim change: remove exclusion; mass/thrown-heal rules preserved) | Heal flash at hull |
| Power charge | Keep violet core; lighten housing edge so cage reads | Keep; payload form gains idle spin (T4) | Payload form stays tow-only; pickup form magnet (shipped) | Flash |
| Cargo / custody / generic payload | Amber placard grows into a full luminous band/collar visible all headings; custody gets distinct pulse colour vs free cargo | **Idle spin/bob presentation for payloads** (render-only pose, sim untouched) | Stays Line-only (correct), but tow-candidate highlight in latch range (T4) | Scoop = drain; flash on first drain |
| Volatile / survivor / brood | Keep silhouettes; raise lamp/bead emissive to glance class | Idle spin presentation for payloads | Stays payload rules | — |
| Swarm drops (8) | Per-effect **silhouette** differs (not hue-only): 8 shapes or shape+lens-count code; lens emissive up; TTL blink-out in last 3 s | Full tumble allowed (lens-up wobble only when reduced-motion asks) | Keep small-magnet; Magnet-drop window unchanged | Keep effect; replace quip toast with object float naming the drop (T6) |
| Recorder / core / mission towables | Objective beacon contract: dedicated emissive trim + slow pulse **before** scan; heavier = larger pulse | Idle spin/bob presentation | Tow-only (correct); receiver gets matching beacon so the pair reads | Deliver flash at receiver |
| Module | Per-module silhouette or category shape (reuse `pickupShapes` kit) + violet light | Keep | Keep | Float names it (shipped) |

Universal: `unlitDrop` caches stay dark (authored stealth, exempt by flag). Reduced-motion /
reduced-flash settings keep working (motion pass already gates spin/strobe; new glow must respect
`flashReduce` — steady bright, no strobe).

---

## 4. Task split (smallest dispatchable, ROI order)

ROI = player-visible readability gain ÷ effort ÷ risk. Each task is independently landable.
Verification is one still/clip per task (lead captures once per batch per repo rules; builders do
not boot-loop). "Render-only" = no sim state writes, no replay movement. "SIM" = moves pickups in
`mining._updatePickups` or spawn data the sim integrates — replay hashes **will** move; needs
`check:sim:quick` + behaviour-lock in a private dir, lead re-records goldens.

### T1 — Unhide the beacon ring for small loot `[render-only, reverses CX-093 no-rings]`
- **Files:** `src/render/pickupMotionPresentation.js` (halo/worthBand force-hide), `src/render/visualFactory.js` (`pickupHalo=null` sites in chip/repair/power/swarm-drop/cargo builders), `src/render/pickupWorthRead.js` (tier floors), `src/render/pickupShapeData.generated.js` only if ring geometry is baked (prefer live torus geometry in factory).
- **Current → target:** halo pose computed but invisible → thin luminous torus ring per pickup, precessing (shipped `resolvePickupHaloPose` maths), floor by worth tier, double ring for rich. Geometry ring, **not** a sprite/glow card (VFX standard: no glow card as the object). Exempt `unlitDrop`.
- **Sim risk:** none. Presentation pose only.
- **Verify:** one Foundry still: kill burst at ~150 WU — gold ring constellation readable against black; rich lot double-ring visible.

### T2 — Money stops being dark metal `[render-only]`
- **Files:** `src/render/visualFactory.js` (`buildCreditChip` materials; scrap branch of `buildPickup`), `src/render/pickupWorthRead.js` (junk glintHeat 0.72 → ≥1.0 floor decision at vetting).
- **Current → target:** chip body emissive 0.42 / stamp 0.85, scrap 0.72 dull bronze → chip emissive into the 2+ class with saturated gold; scrap bright warm-metal glint that reads as money-adjacent debris, still distinct from chips. Keep metalness drama second to emissive.
- **Sim risk:** none.
- **Verify:** one still, black-background sector: chips vs scrap vs ore distinguishable by colour alone at ≥100 WU.

### T3 — Vacuum widening + repair joins the magnet `[SIM — replays move]`
- **Files:** `src/core/pickupKind.js` (`SMALL_PICKUP_MAGNET_RANGE_WU`, `isSmallMagnetPickup` repair exclusion, mass/radius gates), `src/systems/mining.js` (`_updatePickups` reach + `playerPickupMagnetRange` fallback), `src/render/pickupMotionPresentation.js` (align visual spiral range to the new sim range — kill the 80-vs-350 lie).
- **Current → target:** 80 WU small-only, repair excluded → generous arcade range for all small loot incl. repair canisters (thrown-heal canisters keep their mass/throw rules; magnet only when free in space, never while latched — latched exclusion already exists). Payloads/towables stay Line-only. Exact range is a vetting number; shipped combat-loot any-distance homing is the precedent.
- **Sim risk:** **HIGH — pickup motion is sim.** Expect replay/golden movement; `check:sim:quick` + private behaviour-lock; lead re-records. Magnet-clear edge (Swarm round sweeps) unaffected semantically.
- **Verify:** one short clip: ore spill + repair cell spiral in from beyond old 80 WU without nose precision; replays deterministic run-to-run.

### T4 — Towables announce themselves `[render-only mostly; pulse/spin pose only]`
- **Files:** `src/render/visualFactory.js` (`buildPayload` generic costume split: distinct shells/trims for custody vs free cargo vs mission payload; placard→band; recorder/core emissive trim hooks), payload idle-motion owner (`pickupMotionPresentation` payload path or `ordnanceMotionPresentation.js` — whichever poses payloads today), latch-range highlight in the telekinesis/tether presenter (find via `tetherGameplay` latch events → render highlight ring on candidate in range).
- **Current → target:** one grey canister, no idle motion, tow-ness in dossier text → per-class emissive trim visible all headings; payloads get render-only idle spin/bob (pose offset, sim body untouched); in-range latch candidates pulse. Recorder/core get objective pulse pre-scan.
- **Sim risk:** none if pose-only (must not write entity pos/vel — follow `pickupMotionPresentation` contract). Latch *eligibility* unchanged.
- **Verify:** one still in a derelict hold: recorder pulsing vs surrounding debris; one clip: grey cargo vs custody pod vs survivor pod told apart at 100 WU.

### T5 — Absorb flash `[render/audio-only]`
- **Files:** `src/render/vfx/actionEventRecipes.js` (`pickup:collected` recipe), `src/render/renderer.js` chip/intake seats (scrap-clear flight already exists for sweeps), `src/ui/floatingText.js` (keep `+N cr`).
- **Current → target:** pale connection line, intake stretch only → saturated flash/pop burst at hull intake in the pickup's own colour + existing stretch; money chips flash gold. Sound: existing collect cues, no new switch.
- **Sim risk:** none.
- **Verify:** one clip: chip spirals in, gold pop at hull, `+N cr` float — cause and payoff in one beat.

### T6 — Demote loot popups to object labels `[UI-only; many callers — do last]`
- **Files:** `src/systems/swarmDrops.js` (collect quip toast → world float naming drop), `src/ui/discoveryPlate.js` (moment plate for loot-adjacent specials), `src/ui/firstBeatCentre.js`, `src/systems/survivalAnnounce.js` (loot-adjacent tells only; wave/boss/danger lines stay), `src/ui/alerts.js` (no behaviour change; callers change).
- **Current → target:** identity by centre/top text → identity by the object (T1/T2/T4 glow + small world-anchored label at the object for named specials, e.g. swarm-drop name + TTL bar). Danger alerts, wave structure lines, and prompt-deck *decisions* unchanged.
- **Sim risk:** none (presentation/UI). Risk is caller sprawl — grep every `toast`/`voice:say`/`alert` loot-adjacent emit before touching; keep per-wave budget logic intact.
- **Verify:** one clip: swarm drop falls, name/TTL label rides the cartridge, collect = flash + float, zero centre text.

### T7 — Swarm-drop silhouettes (8 effects, 8 reads) `[render-only]`
- **Files:** `src/render/visualFactory.js` (`buildSwarmDrop`, `SWARM_DROP_HUES` → per-drop shape code: lens count/frame shape per effect, authored in the same procedural style), `src/render/pickupMotionPresentation.js` (allow full tumble; keep lens-up only under reduced motion), TTL blink in last 3 s (material pulse by `despawnAt`, sim time read-only).
- **Current → target:** one dark cartridge, hue-only difference → eight glance-distinct cartridges; effects readable *before* pickup (the point of a drop you plan a route to).
- **Sim risk:** none. Data (`swarmDrops.js` defs) gains presentation fields only.
- **Verify:** one still-grid clip: all 8 drops spawned via dev placements, named correctly from silhouette+colour at 80 WU.

### T8 — Module & chit costumes `[render-only, depends on T1]`
- **Files:** `src/render/visualFactory.js` (module branch → category shape + violet light; salvage-rights chit bespoke builder reusing chip stack language in rights colour).
- **Current → target:** purple octahedron for all modules, generic gem for rights → module silhouettes per family; rights chit reads as paper-money-token distinct from gold chips.
- **Sim risk:** none.
- **Verify:** one still: module drop vs chip vs rights chit side by side.

**Suggested dispatch order:** T1 → T2 → T5 (one render wave, biggest glance win) → T4 → T7 → T8
(render wave 2) → T3 (sim wave, alone, lead re-records) → T6 (after objects carry identity).
T3 must not be bundled with render waves: sim-risk isolation per repo rules.

---

## 5. What this brief is not

- Not vetted, not in `fh2-jobs.json`, not foundation-picked, not committed as a job. Owner vets.
- Not a tuning pass on existing numbers only: T1/T3/T6 reverse shipped decisions (CX-093
  no-rings, 80 WU magnet, text-announces-specials). Say so at dispatch; don't smuggle reversals.
- Salvage-wreck readability, offscreen loot markers, minimap pickup icons: **not audited this
  pass** (see §6) and not tasked above. Don't expand scope into them without owner say-so.

## 6. Could not find / verify this pass (MINE honesty list)

- No game boot / no fresh capture (per brief: machine slots reserved). All glow/visibility claims
  are material-value readings, not pixel measurements. Emissive numbers quoted are code values;
  tone-mapping/bloom interaction at chase distance was **not** measured — T1/T2 first stills must
  confirm the numbers actually shout on screen, and may need a second iteration.
- Which exact surface the owner experiences as "giant popup" per incident was not reproduced;
  §2 ranks candidates by size/trigger, labelled inference. T6 dispatch should start by capturing
  the owner's actual offending popup (one clip) before demoting anything.
- Payload idle-motion owner for every payload family (some pose via ordnance motion, some
  authored `updateAuthoredMotion`) was mapped only at the factory/motion-pass level; T4 must
  name the per-family pose seam before coding.
- Salvage-rights chit builder: no bespoke builder found by grep (`buildCreditChip` is chip-only);
  if a rights visual exists under another name T8's file list needs the correction.
- Recorder/core authored-asset emissive behaviour (GLB materials) not inspected — T4 may need a
  trim-mesh overlay rather than material edits if the assets are metalness-dark by authoring.
- Pricing/worth tiers for non-commodity drops (chips, modules) return "plain" by design in
  `pickupWorthRead.js` — whether money should outrank rich ore in the ring hierarchy is a vetting
  call, flagged in T1/T2, not decided here.
