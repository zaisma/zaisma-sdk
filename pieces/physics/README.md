# @zaisma/physics

Physics that works as it's added, alone and online. One world of **bodies** (the floor, the walls, the furniture) and **characters** that walk, jump, push, grab, carry and throw in it. How the world behaves is one setting, **feel**: `realistic`, `cartoony`, or `floppy`, the loose blend of physics party games.

```
npx @zaisma/cli pieces add @zaisma/physics
```

It brings the online core ([`@zaisma/net`](../net)) with it. The engine under it is [Rapier](https://rapier.rs), shipped inside the piece: about 0.6 MB as Zaisma serves it.

## A world

A world is data, in a file of its own:

```js
// world.js
import { definePhysicsWorld } from "./pieces/@zaisma/physics/world.js";

export const livingRoom = definePhysicsWorld({
  bodies: [
    { id: "floor", motionKind: "fixed", positionM: { x: 0, y: -0.5, z: 0 }, shapes: [{ shapeKind: "box", sizeM: { x: 30, y: 1, z: 30 } }] },
    { id: "sofa", positionM: { x: 3, y: 0.4, z: 0 }, massKg: 60, shapes: [{ shapeKind: "box", sizeM: { x: 2.4, y: 0.8, z: 0.9 } }] },
    { id: "lamp", positionM: { x: -2, y: 0.8, z: 1 }, massKg: 4, shapes: [{ shapeKind: "cylinder", radiusM: 0.15, heightM: 1.6 }] },
  ],
  startPositionsM: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }],
});
```

A body is `moving` (physics moves it, and characters push, grab and carry it) or `fixed` (the world that never moves), and is made of shapes: `box`, `ball`, `capsule`, `cylinder`, `hull` (the simple shape round some points) and, for the fixed world, `mesh` (a level's ground and walls as they are). Metres, kilograms, +Y up.

Bodies that are alike, and bodies added while playing, are made from the world's `bodyKinds`:

```js
definePhysicsWorld({
  bodyKinds: { crate: { massKg: 8, shapes: [{ shapeKind: "box", sizeM: { x: 0.6, y: 0.6, z: 0.6 } }] } },
  bodies: [{ id: "crate:1", bodyKindName: "crate", positionM: { x: 1, y: 0.3, z: 0 } }],
});
physics.addBody({ id: "crate:2", bodyKindName: "crate", positionM: { x: 0, y: 4, z: 0 } });   // where the world is run
```

Every player's game has the world's declaration, so a body added while playing sends only its place.

## Alone

```js
import { createPhysics, loadPhysics } from "./pieces/@zaisma/physics/index.js";
import { livingRoom } from "./world.js";

await loadPhysics();                                   // fetches and starts the engine, once
const physics = createPhysics(livingRoom, { settings: { feel: "floppy" } });

function frame() {
  physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad, isGrabbing: buttons.isHeld("grab"), jump: buttons.wasPressed("jump") });
  physics.update();                                    // runs the fixed steps that are due
  for (const bodyId of physics.bodyIds()) physics.applyTo(meshes.get(bodyId), bodyId);   // three.js objects, where each body is drawn
  const drawn = physics.drawnCharacter(physics.ownCharacterId);                          // positionM, facingYawRad, speedMPerSec, isOnGround, heldBodyId ...
  requestAnimationFrame(frame);
}
```

A character's input is a stick (`moveX`, `moveY`), where the player looks (`viewYawRad`), how high the hands are (`liftPct`), `isGrabbing` held, and `jump` and `throw` pressed. What `drawnCharacter` answers is what [`@zaisma/body`](../body)'s `playMovement` takes, so the default body walks, runs and jumps from it.

## Carrying together

A character's hands hold a body by the point they took it at, and pull as hard as the character is strong (`carryStrengthKg`, the weight it carries with ease) and no harder. So:

- what's light is lifted, carried and thrown by one;
- what's too heavy for one only tips or drags, and a full load slows the character;
- several characters on one thing add their pulls: two take a sofa by its ends and walk it across the room.

Nothing is special-cased for it: it's the same hands on the same body.

## Online

The same game, through a room, as a world on the online core's `worldKind`. A game writes nothing for the sync:

```js
import { createNet } from "./pieces/@zaisma/net/index.js";
import { loadPhysics, physicsKind } from "./pieces/@zaisma/physics/index.js";
import { livingRoom } from "./world.js";

await loadPhysics();
const room = await Zaisma.joinRoom();
const net = createNet(room);                           // with a game server: createNet(room, { authorityKind: "server" })
const physics = net.use(physicsKind(livingRoom, { settings: { feel: "floppy" } }));

function frame() {
  physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad, isGrabbing: buttons.isHeld("grab") });
  net.update();                                        // in place of physics.update()
  // draw as alone
}
```

- **A player's own push answers at once.** Their game steps the same world a little ahead of the room's word. When the word arrives and agrees, nothing happens; when it doesn't, the game goes back to it, runs the steps since again, and what's drawn eases there instead of jumping. The online core does all of it.
- **Other players are drawn where they are.** A game runs ahead only for its own player; everyone else's character is drawn where the room has it now, and what another player carries or pushes is drawn in their hands or against them. Draw from `drawnCharacter`, `drawnBody` and `applyTo`, and it's so.
- **A body at rest costs nothing.** It's said once where it stopped. A room where nothing moves sends nothing, and takes no time on a game server.
- **On the relay** (`createNet(room)`), the host's game runs the world and the next host's carries on when it leaves: no server code, no game server time. The world waits while the host's tab is hidden.
- **With a game server** (`authorityKind: "server"`), the server runs it, so nobody's tab holds the world up and nobody's game can cheat it:

```js
// zaisma-server/index.js: world.js is copied into zaisma-server/ as it is
import { defineNetServer } from "./pieces/@zaisma/net/server.js";
import { physicsKind } from "./pieces/@zaisma/physics/server.js";
import { livingRoom } from "./world.js";

const physics = physicsKind(livingRoom, { settings: { feel: "floppy" } });
export default defineNetServer({ kinds: [physics], ticksPerSec: 30 });
```

`physics.onServer(state, room)` gives the game server's own code the world: `bodyState`, `setBody`, `addBody`, `setCharacter`, a bot's `setInput`. It runs the same in Zaisma's rooms, in `npx @zaisma/cli play-locally`, and on your own server.

## Settings and hooks

Opened like every piece's ([`@zaisma/piece`](../piece)), and changed while playing: `physics.settings.set({ feel: "cartoony", gravityPct: 16 })`.

| Setting | What it turns |
| --- | --- |
| `feel` | `realistic`, `cartoony` or `floppy` (the default) |
| `gravityPct` | how strongly things fall, as a share of the feel's own gravity |
| `walkSpeedMPerSec`, `jumpHeightM` | how fast a character moves, and how high it jumps whatever the gravity |
| `carryStrengthKg` | the weight one character carries with ease |
| `reachM`, `throwSpeedMPerSec` | how far it reaches to grab, and how fast a thrown thing leaves its hands |

Online, whoever runs the world decides them, and every player's game takes them as they change.

Hooks: `beforeGrab` and `beforePutBack` are asked where the world is run (refuse a grab, choose where something that fell out of the world comes back); `grabbed`, `released` and `bodyHit` are told in every player's game, for sounds and effects. The online core's own `beforeInput` and `corrected` cover a player's input and a game going back to the room's word.

`index.d.ts` and `server.d.ts` are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed; Rapier is Apache-2.0 licensed (`rapier/LICENSE.txt`).
