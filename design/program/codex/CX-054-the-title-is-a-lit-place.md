# CX-054: The title is a lit place. The first ten seconds sell the game

Chunk: H/I · Wave 3 (pairs with CX-002, which delivers the speed) · Owners: the title screen
(`src/ui/orrery/titleDoorsLayouts.js`, bench `title`, `mainMenu`), and the title scene renderer

## The bar
§8.1: "From launch, the first picture is bright, specific and moving; the title is a lit place; nothing reads as a
black screen, a loading bar over wireframes, or a developer prompt." The owner's show opens on it.

## Creative call (made)
- **Approaches considered:**
  - (A) a hangar mouth with your ship under a work light;
  - (B) a slow orbit of Helios at dawn;
  - (C) the Foundry mid-pour with Wasps circling;
  - (D) a drifting wreck field with a tug latching;
  - (E) a cockpit view out.
- **Chosen:** A+D. **The hangar mouth:**
  - the camera looks across a deck at your current hull, under a single warm work-light that lands on the deck and
    hull;
  - beyond the open hangar mouth, a wreck field drifts;
  - every 8-12 s, a tug in the distance latches a wreck with a glowing Line and swings it: the game's verb, in the
    first picture;
  - the two doors (Swarm, Adventure) are the existing title doors, kept.
- **Amplified:** the hull on the deck is **your** last-flown hull with its scars and kill tally (a fresh save gets the
  Kestrel), so the title remembers you.
- **Anchor:** the Halo 3 title (Master Chief standing in a lit place), and Hades' doors-as-menu.

## Build
1. The title scene: the deck, the hangar mouth, the wreck field (instanced), the work-light (one shadowed spot) and
   the tug latch loop (a scripted presentation loop; no sim needed).
2. **Performance:** the title scene costs ≤ 6 ms GPU at preset Low, and it doubles as the shader warm-up for the first
   run (CX-002 step 3).
3. **The remembered hull:** read the save's last hull and its scars (CX-038's decals).
4. **Bench and look:** `title`, `title-save` and `mainMenu` pass. Make a filmstrip of 12 frames over 12 s.

## Targets
| Target | Measure |
|---|---|
| The title appears ≤ 10 s from launch (CX-002) and is moving within its first second | the probe and frames |
| The title holds 60 fps on the laptop, preset Low | the probe |
| A filmstrip where the lead names the game's verb (latch and swing) from the frames alone | the frames |

## Don'ts
- No logo-on-black. No text wall. No bloom blobs.
