# Screens and glass

### UI-01 What is on the glass in a fight?

**Decision.** Five things, in the places they have now: hull and shield, round and ships left, Scrap, the power rail, and the tag on what you aim at. Everything else leaves, including the radar in the Pit. The middle of the picture is empty.

**Why.** Polish, not a redesign: owner ruling. The fight is the interface.

**Check.** Delete one of the five. If nobody misses it, it stays deleted.

**Now.** Partly — FX-HUD-FIGHT-TIER and FX-HUD-NO-UNITS-GLASS landed. Row FX-PIT-GLASS-TRIM open.

**Picture.** Yes: P17

### UI-02 How do I see threats off the picture?

**Decision.** A hot wedge on the edge that widens as the threat closes and splits its tip when it is about to act. Packs merge into one. Six at most. No distances.

**Why.** Nothing may kill you from a place you were not warned about.

**Check.** Every hit from off the glass had a wedge first.

**Now.** Partly — rows FX-THREATS-OFF-GLASS and FX-HUD-NO-UNITS-EDGES open.

**Picture.** Yes: P17

### UI-03 What marks my target?

**Decision.** One marker, on the locked thing only: teeth of light that tick round it. Red for an enemy, grey for an object. No other ring anywhere in the game.

**Why.** Owner ruling. One marker means one meaning.

**Check.** Search a crowded frame for circles. One.

**Now.** Partly — the one marker is live (64e33f5e7a, `src/render/selectionSigil.js`). The Arc Coil still draws a ring: row FX-R-FEEL-ENVIRONMENT-TOTEM-GLB-LOADER.

**Picture.** Yes: P4

### UI-04 What does the aim tag say?

**Decision.** TOW, TUG or ANCHOR, and "slips" when a boss is only partly holdable. Lower down, in Adventure, a name. Never a number in the Pit.

**Why.** Three words teach weight for the whole game.

**Check.** Ask what happens if you Rope it. The tag answered.

**Now.** Partly — three words are live in `src/ui/lineRelation.js`. "Slips" is row PLAY-ROPE-NO-SILENT-NO-SLIP.

**Picture.** No

### UI-05 What is the pointer?

**Decision.** An alien nanobot swarm bonds to the tug's targeting computer. Its bullseye is the pointer, drawn over the scene at the exact aim point. Tiny motes shear off the rim and fall back into shape. No simulated follower, smoothing on the centre, magnetism, steering or lag. At reduced motion keep the pin and contact shape.

**One name at a time.** A mark answers “what is under my hand?” The attached line answers “what am I towing?” A lock is a separate ring. Keep key names in Controls and the first lesson. The route tracker names a guided destination. The radar can keep the bearing, diamond and spoken range without repeating its title.

**In the hand.** Tab sends a streak to the selected enemy and settles into a broken ring underneath it. Keep the sight free. On a legal grab the rim closes into a grip: a small claw on the Rope just short of the load, never wound round it. F sends a filament to that same target. The Rope looks like the swarm turning to thin blue glass, reddening with strain. If F already holds a load, release immediately, even mid-transition. The picture answers the input and never delays it.

**Why.** The pilot should feel a second intelligence at work without having to wrestle it for the mouse.

**Check.** Aim at one thing with another selected. Whip through a busy pack, release, wheel to chase and grab again. Neither the effect nor target selection may shift the hit point. Show invalid reach before the press. Keep the aim pin legible against furnace glare and in the dark.

**Now.** Partly implemented in `src/ui/flightCursor.js`. The grip, mark and filament must use the existing target and attachment decisions. No extra targeting simulation.

**Picture.** Yes, P4. Use the live sight as the starting reference.

### UI-06 How many screens are there?

**Decision.** Swarm: title, door, ledge, pause, sheet. Adventure: dock with four stations (Jobs, Market, Shipyard, Bar), Rig, Chart, Works, pause. Settings is shared. Everything else is folded in or goes.

**Why.** Every screen is a place to get lost.

**Check.** From any screen, Esc twice is flight or the title.

**Now.** Not built — many more exist. Rows STRUCT-DOOR-UI and STRUCT-CUT-DOORLESS-MODES open.

**Picture.** Yes: P17

### UI-07 How do lists look without panels?

**Decision.** As things a dock has. Jobs are paper slips under one clip with a stamped price, best one on top. The Market is a painted steel price board with number tiles that flip. Structure comes from alignment and one thin rule. No floating rectangles, no cards, no icons for decoration.

**Why.** The style bans dashboards, and a player still needs to compare eight prices.

**Check.** Find the dearest thing you can sell in five seconds.

**Now.** Not built — `design/frontend/STATION_STANDARD.md` bans panels, and Jobs and Market still use them. No row yet.

**Picture.** Yes: P17

### UI-08 What is the map?

**Decision.** One chart. The wheel goes from your ship to the whole region with no cut. It is a clockwork relief of the real ground, with routes as chain links and what you did painted on by hand. It replaces the galaxy map, sector map and radar page.

**Why.** Owner ruling. One place you know how to leave.

**Check.** Zoom from your ship to a gate two sectors away and back.

**Now.** Partly — `src/ui/chart/`.

**Picture.** Yes: P19

### UI-09 What does pause do?

**Decision.** Freezes the picture inside 100 ms. Shows your ship as it is, your cards, Resume, Settings, Leave, and exactly what leaving costs. Resuming counts half a second.

**Why.** Nobody should die to a doorbell.

**Check.** Pause mid-throw, wait, resume. The throw lands as it would have.

**Now.** Partly — row PLAY-PAUSE-KEEPS-YOUR-RUN open.

**Picture.** No

### UI-10 One kit or two?

**Decision.** One set of tokens, `--dp-*`: black #05070A, bone #E8E2D4, phosphor #DFEEFF, amber #F2B950, hot #FF5038. The `--fh-*` names fold into it and are deleted. One motion law, ART-06.

**Why.** Two near-identical palettes always drift.

**Check.** Search for `--fh-`. Nothing.

**Now.** Not built — both live, `assets/ui/kit/`.

**Picture.** No

### UI-11 Which sizes must work?

**Decision.** 1280×720, 1366×650, 1280×800, 1920×1080, and a phone sideways at 844×390. Menus also upright at 390×844. Nothing overlaps, nothing scrolls sideways, every control can be reached by pad.

**Why.** Those are the screens people will really use.

**Check.** One photo of each screen at each size, looked at.

**Now.** Partly — the screen bench covers these sizes. Row PLAY-HANDHELD-GLASS open.

**Picture.** Yes: P18

### UI-12 How are controls taught on screens?

**Decision.** The real key is drawn on the thing it works. The last device used decides the drawing. One accept, one back, always the same. No row of hints at the bottom.

**Why.** The button and its label should be one object.

**Check.** Swap from mouse to pad on every screen.

**Now.** Partly — live prompts follow the device, `src/data/inputBindingLabels.js`.

**Picture.** No

### UI-13 How does a number get shown?

**Decision.** In the Pit: no units, no decimals, short forms over ten thousand. In Adventure: units once, at the head of a column. Money, weight and time each have one form everywhere.

**Why.** A number you have to parse is not information yet.

**Check.** Read the glass aloud. No unit words.

**Now.** Partly — the glass is done (FX-HUD-NO-UNITS-GLASS landed). Row FX-HUD-NO-UNITS-EDGES open.

**Picture.** No

### UI-14 What is on the title?

**Decision.** The hall, alive, with your own ship and your own last mess in it. The name, sprayed. Two doors: Swarm and Adventure. Continue first if there is something to continue. Settings and Quit, small. Nothing blinks, nothing sells, no news.

**Why.** It is the first thing a stranger sees and the last thing you see each night.

**Check.** Three seconds, one press, you know where you are going.

**Now.** Partly — a title is live. Rows STRUCT-DOOR-UI and STRUCT-LAND-DOORS open.

**Picture.** Yes: P8

### UI-15 What is a dock like?

**Decision.** Your real ship fills it. Round it four places: Jobs, Market, Shipyard, Bar, and Undock always in the same spot. Trying a fit shows on the ship at once and can be undone. A warning appears only for a real risk, and leaving never takes money by surprise.

**Why.** You come to a dock to see your ship and spend on it.

**Check.** Take a job, sell a stack, try a gun, undo it, leave, all on a pad.

**Now.** Partly — docks are live, `design/frontend/STATION_STANDARD.md`. More terminals exist than four.

**Picture.** Yes: P17
