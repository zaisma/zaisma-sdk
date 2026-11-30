# @zaisma/physics-party

Party characters for [`@zaisma/physics`](../physics): they walk with momentum and push as hard as they're strong; their hands take hold of the nearest thing in reach and carry it; and they throw. How the world behaves is one setting, **feel**: `realistic`, `cartoony`, or `floppy`, the loose blend of physics party games.

```
npx @zaisma/cli pieces add @zaisma/physics-party
```

It brings `@zaisma/physics` and the online core with it. It's a character kind on the physics piece's hooks and joints, nothing special-cased: the same file in a game and on its game server.

## In the game

```js
import { createNet } from "./pieces/@zaisma/net/index.js";
import { loadPhysics, physicsKind } from "./pieces/@zaisma/physics/index.js";
import { partyCharacters } from "./pieces/@zaisma/physics-party/index.js";
import { livingRoom } from "./world.js";

await loadPhysics();
const net = createNet(await Zaisma.joinRoom());
const physics = net.use(physicsKind(livingRoom, { characters: partyCharacters({ settings: { feel: "floppy" } }) }));

function frame() {
  physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad, liftPct: 60, isGrabbing: buttons.isHeld("grab"), jump: buttons.wasPressed("jump"), throw: buttons.wasPressed("throw") });
  net.update();
  const drawn = physics.drawnCharacter(physics.ownCharacterId);   // ... heldBodyId, handPositionM, loadPct
  requestAnimationFrame(frame);
}
```

Alone, `createPhysics(livingRoom, { characters: partyCharacters() })` and `physics.update()`. What `drawnCharacter` answers is what [`@zaisma/body`](../body)'s `playMovement` takes.

## Carrying together

A character's hands hold a body by the point they took it at, and pull as hard as the character is strong (`carryStrengthKg`) and no harder. So what's light is lifted, carried and thrown by one; what's too heavy for one only tips or drags, and a full load slows the character; and several characters on one thing add their pulls: two take a sofa by its ends and walk it across the room.

## Settings and hooks

Where the world is run, `physics.characterSettings.set({ feel: "cartoony" })`; every player's game takes it.

| Setting | What it turns |
| --- | --- |
| `feel` | `realistic`, `cartoony` or `floppy` (the default) |
| `gravityPct` | how strongly things fall, as a share of the feel's own gravity |
| `carryStrengthKg` | the weight one character carries with ease |
| `reachM`, `throwSpeedMPerSec` | how far it reaches to grab, and how fast a thrown thing leaves its hands |

Hooks: `beforeGrab` is asked where the world is run (refuse a grab); `grabbed` and `released` are told in every player's game, for sounds and effects.

A game moving from `@zaisma/physics` 1.x: add this piece, pass `characters: partyCharacters({ settings })` where `settings` held `feel`, and read the feel settings from `characterSettings`. The input, the drawn character and the hooks are as they were.

`index.d.ts` is the reference. MIT licensed.
