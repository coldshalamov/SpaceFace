# CX-049: Salvage. Every wreck is a physical prize you can tow, crack open and sell

Chunk: F/E · Wave 4 · Owners: the wreck systems (memory `wreck-aftermath-pack`, `hull-burst-physics-overhaul`), cargo,
and the market

## Build
1. **Wrecks persist** as physics bodies (CX-018's kill leaves them). Each has salvage value by hull class and the
   weapons it carried.
2. **Cracking:** tow a wreck into a station's salvage yard, or Shove it into rock hard enough. It breaks into 3-6 loot
   bodies (parts, cargo, a gun chance), each towable or collectible.
3. **Pirate salvage** (the owner's "you can also be a pirate"): a disabled hauler (CX-028) can be towed whole to a
   fence station for its cargo's value. Concord standing drops if you are seen (CX-039's detection).
4. **Market:** parts sell, guns go to the catalogue (CX-036) if new, and cargo follows market events (CX-037).

## Targets
| Target | Measure |
|---|---|
| A towed wreck cracked by a Shove into rock yields 3-6 loot bodies | a sim test |
| Salvage income for a salvager persona sits in CX-037's Labour band | `economy-sim` |
| Filmstrip: tow, crack, the loot spray, collect | the frames |

## Don'ts
- No loot-rarity colour tiers (a refusal). Wrecks must not pile up forever: retire unseen wrecks after 10 min, oldest
  first.
