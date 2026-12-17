# Kart 1.1: physics karts, jump ramps, and 8-player online racing

Zaisma Grand Prix now runs on `@zaisma/physics` (`vehicleFeel: "kart"`) over a real 3D circuit mesh with jump ramps and 8-player online multiplayer through `@zaisma/net`.

## What changed

- **3D physics karts (`world.js`):** eight 160 kg karts on wide-tyre ray-cast wheels with suspension, slip-curve grip, held drift with blue/orange boost charging, air levelling, and surface grip/speed curves (`road`, `kerb`, `grass`).
- **Jump ramps and barriers:** two chevron-painted launch ramps on the straights for airtime and air control, plus two-sided 1.6 m barrier walls and real kart-to-kart collisions.
- **Online for up to 8 players (`online.js`, `zaisma-server/`):** authoritative game server running the exact same physics world and race judge, automatically filling empty seats with Easy, Club, or Pro rival bots.
- **Full 3D look and camera:** karts pitch, roll, and lift over ramps from `physics.drawnBody`, with a 3D chase camera and eight distinct drivers on the grid.

## Taking it

Add `@zaisma/kart` to a new game with `npx @zaisma/cli pieces add @zaisma/kart` (it pulls in `@zaisma/physics ^3.2.0` and `@zaisma/net ^3.0.0`). Existing games keep their own copied template files unchanged.
