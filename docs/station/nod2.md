# Harmony, PMA-2 and PMA-1

`scripts/station/nod2.py`, `pma2.py`, `pma1.py`; parts that they share are in
`scripts/station/kit/node.py`. How to build and look at a cell: [kit.md](kit.md).

## What is where

- **PMA-2** (z 20.65 to 22.78). An off-centre cone, wide at Harmony. Forward: the ring,
  petals and hooks of the port, and the ship's hatch (`pma2:lazarus:crank`). The port's
  own hatch is strapped back to starboard, with the docking target on it. Its lamps are
  weak and cold, and a lamp at Harmony's hatch stands in for the light from next door.
- **Harmony** (z 13.45 to 20.65), from aft: systems racks, four crew quarters, the hub with
  its four hatchways, stowage racks, the forward end with the sticker wall and pouches.
- **PMA-1** (z -3.08 to -4.50). A cone with a square hatchway to Unity and a round one to
  Zarya, stowage bags under bungees all round.

## Things to know

- The hose and the wires cross from Harmony to PMA-2 at `HOSE` and `WIRES`. Both files
  hold these two points: change them together.
- The tunnels to Columbus and Kibo end at x = ±2.95. Harmony makes the hatchways; the
  doors `hatch:n2-col` and `hatch:n2-jpm` belong to those two modules.
- `node.Cone` puts things on a cone: `p` gives a point on the wall, `at` a frame to place a
  part in, `write` bends letters round it. Flat labels cut into the wall: use `write` or
  `stencil`.
- `node.hold_down` drops a bungee on to a bag by casting rays at its cloth. Give it the same
  size and seed as the bag.
- The doors of the crew quarters stand open from the start. The game sets that from each
  control's `value`; `kit-lab.html` does not, so open them there with `kit.open(id, value)`.
- `quilt` draws its stitching as thin strips, because the cushions alone disappear in even
  light.
- The hose and the wires really cross the hatchway `n2-fwd`, so that door closes through them. The lines to Columbus and
  Kibo end at x = ±2.95, so a door there closes clear of them.
- What it costs at 3024 x 1890 over an empty view, in the quietest runs: Harmony about 7 ms (Destiny 10 to 11.5 in the same
  run), PMA-2 3 to 8, PMA-1 3.5 to 6.
