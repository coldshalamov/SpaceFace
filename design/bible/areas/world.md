# The world

### WORLD-01 How big is Adventure at its first release?

**Decision.** Three home districts fully dressed: **Helios, Ceres, Tethys**. **Vesta** (with the Morrowglass) and **Charon** are real, connected story stops. All 25 sectors, their saves and links stay. The others are open as they are now, are never advertised, and get better one at a time. Do not wall players in, and do not claim 25 finished places.

**Why.** Three thick places make a world feel big. Nothing a player already has is taken away.

**Check.** Fly Helios, Vesta, Charon and back with a load. No dead end.

**Now.** Partly — sectors and gates are live, `src/data/sectors.js`.

**Picture.** Yes: P21

### WORLD-02 What does every place need?

**Decision.** One moving landmark you see from the gate. One toy for a verb you own. Three residents who want something. The local law. One danger. Two jobs, one for each view. One place above or below. One thing sold nowhere else. One change that stays after you leave.

**Why.** Nine lines, and you have a place instead of a backdrop.

**Check.** Ten minutes with no job. You found something to do.

**Now.** Partly — sector sheets landed in part. Row FX-SECTOR-WONDER and CONTENT-TWO-VIEW-JOBS open.

**Picture.** Yes: P21

### WORLD-03 What is Helios?

**Decision.** A crescent of lamps on the sheltered side, barges crossing, a tower far off counting freight. You start at (1,400, −520). Nobody attacks unprovoked inside 1,400. A loose tow is the first thing you can help, ignore or steal. Later you can pull the tower's lift off its rail and lose your own file.

**Why.** Home should be the one place that never needs you to fight.

**Check.** Watch one barge finish a trip without you. Then interrupt it.

**Now.** Partly — `src/data/lanternWardHardware.js` and its neighbours. Rows FX-DIRECTORATE-TOWER and SIM-TOWER-POST-LIFT open.

**Picture.** Yes: P21

### WORLD-04 What do the neighbours ask of my hands?

**Decision.** **Ceres**: a mined cathedral of nine mouths, thread it with a load. **Tethys**: three feeder lanes and Scale 4, cross moving freight. **Vesta**: a crown of molten metal pours through passing hulls, time it. **Charon**: a terraced graveyard, be gentle or pay.

**Why.** Skill, timing, nerve, restraint: four moods with one Rope.

**Check.** A still of each tells you which it asks.

**Now.** Partly — all four exist in some form. ab0001baf2 is Vesta's crown.

**Picture.** Yes: P21

### WORLD-05 What of the other twenty sectors?

**Decision.** One verb each, and it must change the trip home. Ice: tow in the comet's shadow. Pallas: sling a stone through the loom. Nyx: hide your papers in the Hush. Kepler: swing from a capsized market. Sker: pull your own plate off the wall. Io: steal the flag. Hyperion: slip the Cut. Triton: ride the Wake. Rhea: steal heat. Haumea: climb the updraft. Eris: run the fence. Sedna: lay the lit path. Others wait until they have one.

**Why.** Fifteen empty destinations are worse than none.

**Check.** You choose where to go by what it lets you do.

**Now.** Partly — wonder sites have code. Row FX-CAPSIZED-BAZAAR and others open.

**Picture.** No

### WORLD-06 What happens without me?

**Decision.** One timed event near you at a time, on a clock you can learn, made of things you can Rope, and it moves one price afterwards: the candle barge, the customs comb, the rock rain, the long change, the ingot train, the scrap bell. A bell, a line on the radio, and there it is. No pop-up. You may join, rob or ignore it.

**Why.** A world that has plans.

**Check.** Skip one. The queue at the dock, the talk and the price all agree it happened.

**Now.** Partly — the runner and chart marks landed (SIM-WORLD-EVENT-RUNNER, PLAY-WORLD-EVENT-CHART). Each event is an open row.

**Picture.** No

### WORLD-07 Who comes back?

**Decision.** Killed people are replaced by a ship you can see arrive at a gate. Worked rock recovers over about four hours of play elsewhere in the belt. Rock you built on never resets. What you wrecked stays wrecked until someone is paid to fix it. Nothing appears out of nowhere.

**Why.** Owner ruling R16. A world that heals in secret has no memory.

**Check.** Leave for ten minutes. Same dents.

**Now.** Partly — no-silent-respawn is a ruling with code in `src/systems/livedWorldDirector.js`.

**Picture.** No

### WORLD-08 How does travel feel?

**Decision.** 60 to 90 s across a sector, something to look at every 20. You ride a jump for 4 to 6 s through closing arms, with your load. No loading picture. Autopilot stops for danger and for anything interesting.

**Why.** Distance is part of weight, until it is dull.

**Check.** Fly it with a tow and without. Neither made you alt-tab.

**Now.** Partly — gates and autopilot are live. Row FX-GATE-TRANSIT open.

**Picture.** No

### WORLD-09 How does height work?

**Decision.** Lanes are flat. Marked places have up and down: 32 WU/s, 64 to start, 80 to brake, nose 24 degrees at most. Two keys. You must clear the lip to leave. The camera never moves the ship. The first is the lower deck under the Morrowglass, and it turns the lane you have flown for an hour into a ceiling.

**Why.** Height is a place, not a control scheme.

**Check.** Stop under an overhang and look from above. You know where the way out is.

**Now.** Partly — height state landed (SIM-HEIGHT-STATE). Rows SIM-HEIGHT-COMBAT, PLAY-RISE-DESCEND and CONTENT-UNDERDECK-SHELL open.

**Picture.** Yes: P19

### WORLD-10 What makes finding things good?

**Decision.** C scans 1,200, every 8 s. A clue first, then you act. Three bearings at least 350 apart when you have to triangulate. The mark shows a direction, never the prize. The Morrowglass opens by four clamps and a rotor. Rumours point at real places.

**Why.** Finding is a thing you do, not a bar you fill.

**Check.** Find one place by its glint alone.

**Now.** Partly — rumours (00003cde81) and scan are live. Row CONTENT-FINDS-OPEN-DOORS open.

**Picture.** No

### WORLD-11 How alien is it?

**Decision.** Pearl in layers with one tooth missing. Iron dust that lines up before anything touches. Machines that follow old orders. Living ground, the Bloom, that spreads in five stages and changes which way you can go. Never a face, a rune or a voice.

**Why.** Strange and mechanical, so it belongs in the same game.

**Check.** Someone asks "is it alive?" and the answer is not obvious.

**Now.** Partly — `src/data/alienEcology.js`, `src/data/bloomLadder.js`.

**Picture.** No

### WORLD-12 How does the law treat me?

**Decision.** One verdict for one seen act, witness within 450. An accident is not assault. A second hit, a deadly ram, a theft or a bad scan opens one file. Wanted 1 to 5: a fine, hunters, nets, stronger nets, impound. Fine 150 + 100 × level. Losing them ends the chase, not the record. Being wanted changes how people talk to you before it makes them shoot. No law in the Pit.

**Why.** Crime is a story only when you know what you did.

**Check.** Graze a cop by accident, then steal in plain sight. One understandable change.

**Now.** Partly — live, `docs/systems/law.md`. Rows CONTENT-WANTED-WORLD and SIM-IMPOUND-HOOK open.

**Picture.** No
