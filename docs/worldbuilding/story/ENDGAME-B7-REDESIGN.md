**SPACEFACE — ENDGAME REDESIGN (B7: THE DEEP REACH)**

> **Implementation note (2026-07-04):** This is a story/design reference. Any references inside this
> file to `design/specs/05` or `design/specs/07` are historical mechanical-spec references only.
> Implementation must check `design/GDD_2_0.md`, `design/BUILD_PLAN_2_0.md`,
> `design/CURRENT_BUILD_STATUS.md`, and `design/spec2/*` first.

The current spec gives the player the title "Sector Baron." This is wrong for the world.

A player who has been through the HUD's three phases of complicity, who has seen the NPC ecology operating beneath the surface, who has read enough graffiti to understand what it means — that player does not want a title. A title is what the system gives to the people the system approves of. This player knows what the system is.

The endgame is not a reward. It is a recognition. Five choices, each of which is honest about what winning actually costs.

---

**THE CHOICE (presented after reaching net worth ≥100,000 credits (holdings, hull, gear and yard — not raw cash; ruling 2026-11-27: the gate should read the run's whole history) and rep ≥50 with chosen faction):**

No cutscene. No speech. A contract board update, a comms message, and a graffiti line that appears on the player's bulkhead simultaneously. Two contracts sit on the board (A, B); one graffiti line is not clickable but is there (C); one prompt appears only if the player holds the ledger and tries to leave (D); one appears only if the player declines all four and returns to the Kurtz figure's station (E). The board contracts expire the moment the player commits to any of the five paths. Nothing tells the player the fifth exists.

---

**CHOICE A: THE CLEAN UNIFORM**

Contract Board: "CONCORD AUXILIARY COMMISSION — SECTOR ADMINISTRATOR APPOINTMENT"
HUD on accept: "Appointment confirmed. Record expunged. Welcome to the service."
Graffiti on bulkhead: "They let you in. That means they need something from you."

What happens: The player's faction rep with Concord goes to +700 (Hero). Their criminal record is cleared. Station surcharges disappear. Missions unlock that only Concord Auxiliary can take. The HUD stabilizes — tags return to clear, accurate IFF readings. Everything looks clean.

What the game doesn't say out loud: The first mission offered under the new appointment is a "ROUTINE CUSTOMS OPERATION." The cargo seized is listed as "CONTRABAND — 18 UNITS." The previous owner of that cargo is listed in a secondary log the player can choose to open: it's someone they worked with. The HUD logged the seizure as "LAWFUL INTERDICTION." The manifest shows the cargo already assigned to a private buyer.

The graffiti in the next airlock the player enters: *The signature is always the same. Only the paper changes.*

Endgame loop: The player is now Concord. They run the same jobs they used to run against, from the inside. The job descriptions are different. The math is the same.

---

**CHOICE B: THE SAME SILENCE**

Contract Board: "QUIET SYNDICATE — SENIOR ROUTING POSITION (UNDISCLOSED LOCATION)"
HUD on accept: "Position confirmed. Traffic begins immediately."
Graffiti on bulkhead: "You're not a person anymore. You're a channel. That's fine. Channels last longer."

What happens: The player's identity disappears from public faction records. Their name stops appearing on contract boards. A new set of mission types unlocks — "ROUTING OVERSIGHT" jobs that involve no direct action, only logistics. The player sets up the runs and watches other pilots execute them. The cut arrives automatically.

What the game doesn't say out loud: The pilots executing the routes are running contracts that look exactly like the ones the player used to run. The graffiti from those routes will appear in the same airlocks. The player's callsign will eventually show up in someone else's graffiti: "THEY NEVER SHOWED BUT THE CARGO MOVED."

What the HUD stops showing: the player's own rep delta. Their own faction standing. Their own kill feed entries. These are not errors — the system has stopped associating those events with a named operator. The player can see the freight moving. They cannot see themselves.

Endgame loop: The player has become The Quiet. They profit from every war, every shortage, every transit that goes sideways. They are never on the kill feed. But the coordinator who profits from every failed route is also the first target when a route fails without explanation. The comms ping that comes in from an unexpected channel: they cannot know if it's a new client or the person who found out the route failed. The choice didn't give the player safety. It gave the player a room with no windows and no record of who has the door code. The HUD shows: "ROUTING ACTIVE. STATUS: STABLE." The graffiti at their old berth: "THEY NEVER SHOWED BUT THE CARGO MOVED." The graffiti at the berth below: "DON'T ASK WHO SENT IT."

---

**CHOICE C: THE ONLY HONEST OPTION**

Contract Board: none. This option is a graffiti line that appears on the player's bulkhead after B6 is complete, not a board entry. It is not clickable. It is just there.

Graffiti: *THEY KNEW THE MASS. THEY ALWAYS KNEW THE MASS.*

If the player flies to the Ashfall Reach with their full load and no active contracts and initiates a jump drive charge toward the wormhole without a destination registered, the game offers a single prompt: "JUMP WITHOUT DESTINATION?" Yes / No.

If yes: the jump completes.

The player emerges in Sector 1. Their ship is at the Pit's docking bay. The HUD loads normally. The ship's transponder ID is the same. The date is the same as the day they left. The contract board shows one entry: "CONTRACT 47-A — OPEN / PAYMENT: PENDING."

The graffiti at the airlock is the same graffiti they saw on the first day. "THEY KNEW THE MASS." The jump didn't kill them. The wormhole didn't open. The wormhole is not an exit; it is the system's way of telling you that you are already in the only place you were ever going to be. The Pit didn't close. The contract is still pending. The count never ends. The player took the one option that looked like an escape and the system filed it as a return.

No score screen. No title. The campaign resets. The HUD prints one line before the player regains control: "CARGO: STABLE."

> **DESIGN RATIONALE (scaffolding, not voice):** The ending commits to the loop and refuses the reactor death. Death is an exit, and the system doesn't grant exits — letting the player escape the moral weight of their career via a cinematic failure mode would be a mercy this world does not extend. The relentless thing isn't the job; it's the inevitability. You can jump without a destination. The system already knew where you were going.

The kill feed at loop-back reads: +1 UNKNOWN. One entry. No name. The count continues.

What the graffiti at Sector 1 says: the same thing it's always said.

---

**CHOICE D: THE LEDGER CONTINUES**

This option is available only if the player took the ledger from the Kurtz figure and has not jettisoned it.

There is no contract board entry for this choice. No comms message. The option appears as a prompt when the player has the ledger in cargo and attempts to leave Ashfall Reach for any other sector: "DEPART ASHFALL REACH?" Yes / No.

If No: the player stays. The prompt resolves. Nothing happens. The derelict station is still there. The Kurtz figure is still at their desk. If the player approaches the station again, the Kurtz figure says only: "You're still here." And later, if the player keeps returning: "You can have the desk." One day the Kurtz figure's name in the Concord database changes from "DECEASED — SECTOR INCIDENT" to "MISSING — STATUS UNRESOLVED." Nobody filed the update. The system just runs its maintenance sweep and escalates the flag.

What happens: the player becomes the next Kurtz figure. They sit at the desk. Cargo traffic keeps moving through the sectors. The patterns keep recurring. The player's ledger entry transitions from "COUNTERPARTY — ACTIVE" to "WITNESS — CURRENT." The endgame loop is now: watch, record, stay. The Kurtz figure who was there before you eventually leaves — not by dying, just by not being there when you check next cycle.

The graffiti that appears at the station airlock once the player stays: "THIS ONE STAYED."

The graffiti at the first station the player will never return to: "THEY'RE NOT COMING BACK."

What the HUD shows for the duration of Choice D: "CARGO: PERSONAL EFFECTS — 1 UNIT / 0.4t." The ledger. Still there.

---

**CHOICE E: THE NEXT RUN**

This option is available only if the player declines all four board entries (A, B, C, D) and approaches the Ashfall Reach station one final time. No contract board entry. No comms popup. The option appears as a single NPC dialog line from a courier who was not there before: "Contract settled. New one's open."

What happens:
- The player accepts the payout for Contract 47-A: +1,200 credits. Meager. Standard transaction.
- HUD: "CONTRACT 47-A: STATUS: CLOSED."
- Immediately: "CONTRACT 47-B: STATUS: PENDING."
- The transponder resets. The player flies back to the standard sector loops.
- They are not a Sector Baron. Not a shadow coordinator. Not a witness. Not a symbol.
- They are just another tired pilot in a cheap hull who needs to pay for reactor fuel.

What the game doesn't say out loud: they know exactly whose air is being cut off by the cargo they carry. They click "Accept" anyway.

Graffiti at their home station: "YOU KNEW THE MASS AND YOU TOOK THE COIN."

Endgame loop: the game continues. Not NewGame+. Not a reset. The contract board is active. The Pit is still at 14 degrees. The Silt in the lower decks is still Chalk. The ATMO DEBT balance is still climbing. The player goes back to work.

This is the ending the game most specifically deserves. It refuses death, authority, isolation, and witnessing. It offers continuation without redemption. The moral weight of the player's career is not resolved by the ending. It is carried forward. That's the only honest thing the system knows how to do.

> **DESIGN RATIONALE (scaffolding, not voice):** Choice E forces the player to live with their complicity in the very gameplay loop they spent the entire game mastering. It is the ending that most directly expresses the game's through-line.

---

**Why these choices and not one:**

These endings are not about winning or losing. They're about what kind of person you become in the process of surviving. The player who understands the system doesn't get a victory. They get a choice about which part of the system they're willing to become.

Choice A is the player becoming the institution they hated — the gray figure in a clean station who signs the orders. The mirror held up to the mirror.

Choice B is retirement into something that isn't retirement — the player becoming the system's lubricant. They make the rot run smoother. That's not nothing.

Choice C is the book closing itself — the player stopping before they become either. Whether this is dignity or waste depends on how many contracts they ran before choosing it.

Choice D is the witness — not the horror, not the man who escaped the horror, but the one who saw enough to document it and then discovered that documentation changes nothing about the fact of it. Hollowed out by what they've seen, surviving the knowledge by refusing to stop counting it. Not heroic. More honest than A or B.

Choice E is the one that refuses the other four — no authority, no invisibility, no exit, no witness's desk. Just the next contract. The player who finds it has to decline everything the game offered before the game will offer it. It is the only ending that does not require the player to become a part of the system at all. It requires them to keep working inside it anyway. That is worse.

None of these choices is rewarded with a title. None of them is presented as the "good" ending. The game ends the same way it began: with the HUD showing cargo weight that doesn't match what's actually in the hold, and graffiti that knows something the system has already decided not to record.

---

> **DESIGN RATIONALE — literary scaffolding (not voice; do not transcribe into game text):**
> The five-choice structure owes debts it does not name in the prose. Choice A is the Smiley-becomes-Karla's-mirror move: the player becomes the institution. Choice B is the retired-operative-who-is-not-retired move: the system's lubricant. Choice D is the Conrad witness — the Marlow who arrives at Kurtz's station not to find alien darkness but to find the already-known in a new context, and survives the knowledge by counting it. The presiding insight, borrowed across the whole tradition: the horror is not that bad people run the system; the horror is that the system runs fine with good people running it, and still produces the same outcomes. The prose enacts these without attribution. If the reader feels the tradition, the tradition is present; if the prose has to name it, it isn't.

---

**The Kurtz figure (Ashfall Reach):**

Before the endgame choice, in Ashfall Reach, the player must first get past the dreadnought that guards the approach — the Iron Maw, anchored to the Boss Arena Signal POI, the system's last piece of enforcement this far from the core. It spawns once per sector entry and stays defeated once killed (`world.js:_spawnBossIfDue`, gated by the sector's `poi_boss`). The dreadnought is not a narrative element; it is a mechanical gate. Treat it as the cost of admission to the part of the sector the system no longer patrols. Once it is down, the inner reaches of Ashfall are quiet.

Past the dreadnought, the player finds a derelict station with one living occupant: a former Concord administrator who has been here for eleven years. They are not hostile. They are not raving. They have a desk, a working comms unit they use to talk to no one, and a wall covered in manifests from eleven years of cargo traffic they monitored after going off-grid.

The station runs on sealed tanks and a patched recycler. The air is 14 degrees Celsius. It smells of hydraulic fluid and something organic the undersized scrubbers can't clear. This is the smell of the Pit's lower decks — the player's starting sector. The furthest point from the core is structurally identical to home. The player arrives at the end of the river not to find alien darkness but to find the already-known in a new context. The darkness at the end of the journey smells like the beginning.

Their name is in the Concord database as "DECEASED — SECTOR INCIDENT."

What they have: the complete ledger of every cargo transaction that was falsified in Sectors 1–6 over the past twenty years. Every Kessler weight discrepancy. Every Mira reroute. Every Hale clearance. Compiled in handwritten columns on paper, cross-referenced, with names attached.

On the wall above the desk: a hand-labeled chart. Twenty years of atmospheric maintenance budget allocations, sector by sector, cross-referenced with faction holdings. The column marked "THE PIT" has no entries after year 3. The column marked "HELIOS PRIME" has entries every cycle. The column that correlates with ore-contract volume is labeled "VIABILITY SCORE." Sectors that score low on viability don't get recycler maintenance. Sectors that don't get recycler maintenance become uninhabitable. Uninhabitable sectors revert to Concord. The column showing reversion is labeled "ADMINISTRATIVE CLOSURE." Vale's initial appears in the CLOSURE AUTHORITY column on every entry.

The player's name is in the ledger. Not in the recent section — in the section that begins six weeks before the player's first contract. The callsign they're flying under is already in the COUNTERPARTY column under a job that pre-dates them, filed under the transponder ID that the ship had before they got it. They are already in the record. They were in it before they arrived. The ship carries the record forward.

What they say when the player arrives: "I know what you're carrying. I knew before you got here. The mass is always the same. Only the manifest changes."

They don't want anything. They're not asking to be rescued. The information is there if the player wants it. There's no mission attached to taking it. If the player takes the ledger, nothing immediately changes. It just becomes a cargo item: "PERSONAL EFFECTS — 1 UNIT." Mass: 0.4t.

The ledger is not usable as a weapon against the factions. It's not leverage. It's a record. The game has nowhere to put it. Neither does the player. That's the point. But the player's name stays in it.

The Kurtz figure's final line, after the player takes the ledger or declines: "The count never ends. You know that. That's why you're here."

The player's ship departs. The station doesn't flag them on leaving. The derelict returns to being a blip on the sector scan. The mass of the ledger is 0.4t and it never changes, even if the player jettisons it. The manifest still shows it.

---

**Cross-reference notes:**

The mechanical spec (`design/specs/07-missions-contracts-story-spine.md`) B7 reward currently reads "title 'Sector Baron' + NewGame+ unlock." This narrative redesign replaces that reward structure. When implementing B7, the mission system's `story.beatAdvanced{fromIndex:6,toIndex:7}` event should trigger the four-contract-board update described above, not a title grant. The net-worth and rep preconditions (100k + rep ≥50) remain unchanged.

The sector navigation spec (`design/specs/05-world-sectors-navigation.md`) and the live data tag S9 (Ashfall Reach) with the dreadnought boss arena — POIs "Boss Arena Signal" (`poi_boss`, spawns the Iron Maw via `world.js:_spawnBossIfDue`) and "Ancient Vault" (`poi_vault`, hidden). These are **kept** (SPEC3-F7:111 defines Ashfall as the endgame dreadnought arena and the boss fight is CI-gated). The narrative does not remove them; it stages the Kurtz-figure encounter *behind* the boss, as the content the player reaches once the system's enforcement is down. Reconciled S9 content:

- Faction: `faction_vael` in live data (retained — see `STORY_SECTOR_MAP.md` divergence note for why this is cosmetic, not load-bearing).
- POI 1 (existing): **Boss Arena Signal** (`poi_boss`) — the dreadnought Iron Maw. Mechanical gate. Spawns once per entry, stays defeated once killed. Treat narratively as the system's last patrol.
- POI 2 (existing): **Ancient Vault** (`poi_vault`, hidden) — re-skinned in narrative as the Kurtz figure's sealed records cache. The "legendary loot" framing is dropped; the cargo the player can take is the ledger ("PERSONAL EFFECTS — 1 UNIT / 0.4t"), which the game has nowhere to spend.
- POI 3 (narrative, post-boss): **Derelict Administrative Station** — the Kurtz figure's station, reached after the dreadnought is defeated. Shows as "SCAVENGER — UNKNOWN" in the mission log on first approach.
- POI 4 (narrative): **Wormhole Threshold** — the jump-without-destination prompt for Choice C — not a normal gate.

---

**Implementation note:**

The Kurtz figure's station sits in the inner reaches of Ashfall Reach, behind the dreadnought that guards the sector's approach. A recon_scan in the outer reaches can register it early as a contact ("SCAVENGER — UNKNOWN" / "DERELICT — LONG-FORM TRANSMISSION"), but the player cannot dock until the Iron Maw is defeated — the boss is the gate. The administrator is still there next visit after the first docking. And the next. They don't go anywhere. They've been here for eleven years. A few more cycles isn't going to change anything.
