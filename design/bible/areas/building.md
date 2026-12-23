# Building and mining

### BUILD-01 Why build?

**Decision.** A claim is a place for the things on your Rope to go. Drag wrecks home, the Winch takes them, the Smelter pours, the Press makes plate, and plate makes your next hull up to a third cheaper. It is the slow, strategic way to large money.

**Why.** A yard gives a haul somewhere to arrive.

**Check.** Drag in five wrecks and watch them become a plate.

**Now.** Partly — claims and machines are live. Row SIM-YARD-HAUL-LANDS open.

**Picture.** Yes: P22

### BUILD-02 What do I build first?

**Decision.** 600 buys the claim with its Drill. Then Winch about 490, Smelter 760, Press 710, Shuttle Pad 960. Later: gas tap, robot bay, mass driver, lattice, gantry. Each does one thing you could already do by hand, for you.

**Why.** The first five are a sentence. The rest are a career.

**Check.** A stranger builds the second machine without help.

**Now.** Partly — Winch (SIM-YARD-WINCH) and slag (ed3e47fdc2) landed.

**Picture.** Yes: P22

### BUILD-03 How do I place things?

**Decision.** Tow the machine there and let go near a lit socket. A ghost shows what it would yield before you commit. Links run from port to port by themselves. No belts to draw.

**Why.** Building is the same verb as everything else.

**Check.** Place three machines with no menu open.

**Now.** Partly — a field build mode is live with a separate planner beside it. Row STRUCT-ONE-BUILD-DOOR open.

**Picture.** Yes: P22

### BUILD-04 What is it like inside the rock?

**Decision.** You drive a small rover through a 28 by 45 grid seen from straight above: real rock, lit holes, no words. Every seam shows. Which rock you cut decides what holds, cools or feeds what is next to it: four touching faces count, corners do not. Hot machines like ice beside them. Everything else about heat and power stays quiet.

**Why.** A puzzle you can see beats a system you must read.

**Check.** Turn text off. You can still find the good seam and the way out.

**Now.** Partly — live, `docs/systems/asteroid-works.md`, `src/systems/siteThermalModel.js` holds deeper rules than this needs.

**Picture.** Yes: P22

### BUILD-05 Who attacks, and what can I lose?

**Decision.** Raids by what your yard is worth: 1,500 Knock Knock, 6,000 Ash Wednesday, 15,000 Towing Assistance, 35,000 Collection, 120,000 Condemned. 240 s of warning, only while you are in the sector. Losing one costs 20 % of the stock in the open at most and stops one machine you can fix. Never the claim.

**Why.** Owning something should make your pulse move, not your stomach.

**Check.** Leave in the middle of a raid. One fair result when you come back.

**Now.** Partly — the loss rule landed (f9fba42694). Rows PLAY-YARD-ALARM and PLAY-WORKS-SAIL-TURRET-LINE open.

**Picture.** No

### BUILD-06 Does it run without me?

**Decision.** Yes, at a fair rate, until the bin is full. Then it stops and waits. It pays about 400 an hour at first, 10,000 by hour five to ten, 72,000 by thirty. Work you do yourself is always worth doing next to it.

**Why.** A yard is a partner, not an idle game.

**Check.** Come home to a full bin and nothing broken.

**Now.** Partly — sites tick in `src/systems/asteroidSites.js`. The curve is a target; no row yet.

**Picture.** No

### BUILD-07 What can only I make?

**Decision.** Six big toys from the gantry, made of real plates you delivered: a capital Rope spool, a ram, a snare, a storm launcher, a shroud and a fire lance. Fees 60, 150 and 250 thousand, and the plates. Money alone never buys one.

**Why.** The best thing in the shop should be yours.

**Check.** Use it on somebody who used to scare you.

**Now.** Not built — designed only; no row yet.

**Picture.** No
