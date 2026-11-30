# @zaisma/physics

Physics that works as it's added, alone and online, for every kind of game: a shooter's arena, a valley you farm, a race, a fort you build, a room you move furniture in. One world of **bodies**, **ground**, **joints**, **vehicles** and **characters**, and every player sees it the same.

```
npx @zaisma/cli pieces add @zaisma/physics
```

It brings the online core ([`@zaisma/net`](../net)) with it. The engine under it is [Rapier](https://rapier.rs), shipped inside the piece: about 0.6 MB as Zaisma serves it. Party characters that grab, carry and throw are a piece on top of it, [`@zaisma/physics-party`](../physics-party).

Version 2 makes the world a foundation. A game on 1.x keeps working and moves when it chooses: its characters and the `feel` setting are now `@zaisma/physics-party`'s.

## A world

A world is data, in a file of its own, the same in a game and on its game server:

```js
// world.js
import { definePhysicsWorld } from "./pieces/@zaisma/physics/world.js";

export const valley = definePhysicsWorld({
  bodies: [
    { id: "ground", motionKind: "fixed", shapes: [{ shapeKind: "heightfield", dataPath: "levels/valley.heights", rowCount: 1501, columnCount: 1501, cellSizeM: 1 }] },
    { id: "gate", positionM: { x: 40, y: 1, z: 0 }, massKg: 30, shapes: [{ shapeKind: "box", sizeM: { x: 2, y: 2, z: 0.1 } }] },
    { id: "lift", motionKind: "kinematic", positionM: { x: 0, y: 0, z: 20 }, shapes: [{ shapeKind: "box", sizeM: { x: 3, y: 0.2, z: 3 } }] },
    { id: "car:1", bodyKindName: "car", positionM: { x: 10, y: 2, z: 0 } },
  ],
  bodyKinds: { car: { massKg: 900, shapes: [{ shapeKind: "box", sizeM: { x: 1.8, y: 0.6, z: 4 } }], collisionLayerName: "vehicle", wheels: [/* positionM, radiusM, isSteered, isDriven */], seats: [{ positionM: { x: -0.4, y: 0.3, z: 0 } }] } },
  joints: [{ id: "gate:hinge", jointKind: "hinge", bodyId: "gate", anchorM: { x: -1, y: 0, z: 0 }, otherAnchorM: { x: 39, y: 1, z: 0 }, axis: { x: 0, y: 1, z: 0 } }],
  collisionLayers: { world: { touches: ["world", "body", "character", "vehicle"] }, body: { touches: ["world", "body", "character", "vehicle"] }, character: { touches: ["world", "body"] }, vehicle: { touches: ["world", "body", "vehicle"] } },
  startPositionsM: [{ x: 0, y: 2, z: 0 }],
});
```

- **Bodies** are `moving` (physics moves them), `kinematic` (the game moves them: lifts, doors on rails, platforms) or `fixed`, made of shapes: `box`, `ball`, `capsule`, `cylinder`, `hull`, and for the fixed world `mesh` and `heightfield`. Metres, kilograms, +Y up. `setBody(id, { motionKind })` parks one or lets it go.
- **Ground for a big map:** a heightfield or a mesh too big to write inline is read from a data file (`dataPath`, formats in `data.js`): `loadPhysicsData(world)` in a game, `readDataFile` where the world opens on a game server. Only the ground near something that moves is laid, so a 1,500 m valley costs what the few hundred metres around its players cost. `keepGroundNear(pointM)` keeps it laid where a camera or a query looks.
- **Joints:** `fixed`, `ball`, `hinge`, `slider`, `spring` and `rope`, between two bodies, a body and a character, or a body and the world, with limits; declared, or added and let go while playing.
- **Vehicles:** a body with `wheels` and `vehicle` drives on ray-cast wheels: suspension, engine, brakes, steering. Whoever sits in seat 0 drives it from their input (`vehicleControls`, by default the stick and `isBraking`); others ride along.
- **Collision layers:** named, each saying what it touches, and changed while playing (`setBody`, `setCharacter`): how a ghost passes walls, or a thing goes out of play.
- **Queries:** `castRay`, `castBall` and `overlapBall`, answering whose body or character, where, and the surface's normal.

## Characters

A world's characters move by a **character kind**. The piece's own (`walkingCharacters`, the default) walks, runs, steps up ledges, holds to slopes it can climb and jumps; a game's own kind is its rules, on the same tools:

```js
import { defineCharacterKind, walkStep } from "./pieces/@zaisma/physics/index.js";

export const soldiers = defineCharacterKind({
  name: "soldier",
  stateFields: [{ name: "fuelPct", valueKind: "number", minimumNumber: 0, maximumNumber: 100, stepSizeNumber: 0.1, defaultValue: 100 }],
  inputFields: [
    { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
    { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
    { name: "viewYawRad", valueKind: "angle", idleMode: "hold" },
    { name: "isBoosting", valueKind: "boolean" },
  ],
  step(character, input, stepContext) {
    if (input.isBoosting && character.own.fuelPct > 0) {
      character.velocity.y = Math.max(character.velocity.y, 3);
      character.own.fuelPct -= 50 * stepContext.tickDurationSec;
    }
    walkStep(character, input, stepContext);   // or stepContext.moveAndSlide(character, movedM) for movement of its own
  },
});
```

Its fields ride the wire with the character's own, so a replay runs it exactly. `stepContext` has `moveAndSlide`, the queries, `emit`, `isInCharge`, `isReplay` and the engine. A kind can also step bodies before and after the world (`beforeWorldStep`, `afterWorldStep`), drive vehicles its way, and add calls, settings and hooks of its own: that's how `@zaisma/physics-party` is built.

## Alone

```js
import { createPhysics, loadPhysics, loadPhysicsData } from "./pieces/@zaisma/physics/index.js";
import { valley } from "./world.js";

await loadPhysics();                                   // fetches and starts the engine, once
await loadPhysicsData(valley);                         // the world's data files, from the game's folder
const physics = createPhysics(valley, { characters: soldiers });

function frame() {
  physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad, isBoosting: buttons.isHeld("boost") });
  physics.update();                                    // runs the fixed steps that are due
  for (const bodyId of physics.bodyIds()) physics.applyTo(meshes.get(bodyId), bodyId);
  const drawn = physics.drawnCharacter(physics.ownCharacterId);   // positionM, facingYawRad, isOnGround, rideBodyId, own ...
  requestAnimationFrame(frame);
}
```

## Online

The same game through a room, as a world on the online core. A game writes nothing for the sync:

```js
const net = createNet(room);                           // with a game server: createNet(room, { authorityKind: "server" })
const physics = net.use(physicsKind(valley, { characters: soldiers }));
// setInput and draw as alone; net.update() in place of physics.update()
```

- **A player's own move answers at once,** and when the room's word differs, the game goes back to it and runs the steps since again; what's drawn eases there. Everything a replay needs (motion kinds, layers, joints, wheels, seats, a kind's own fields) is in the state, so going back never drifts.
- **Other players are drawn where they are,** and what they ride or push with them.
- **A body at rest costs nothing:** said once where it stopped, then nothing until it moves. Hundreds of resting blocks send nothing.
- **On the relay** the host's game runs the world, the next host's carrying on; **with a game server** the server runs it, the same file:

```js
// zaisma-server/index.js: world.js and the character kind's file copied here as they are
import { defineNetServer } from "./pieces/@zaisma/net/server.js";
import { physicsKind } from "./pieces/@zaisma/physics/server.js";
import { valley } from "./world.js";

const physics = physicsKind(valley, { characters: soldiers });
export default defineNetServer({ kinds: [physics], ticksPerSec: 30 });
```

`physics.onServer(state, room)` gives the game server's code the world: `bodyState`, `setBody`, `addBody`, `removeBody` (an id freed is free again at once), `addCharacter`, `setCharacter`, `seatCharacter`, joints, queries, and a bot's `setInput`.

## Settings and hooks

Opened like every piece's ([`@zaisma/piece`](../piece)), and changed while playing: `physics.settings.set({ gravityMPerSecPerSec: 4 })`.

| Setting | What it turns |
| --- | --- |
| `gravityMPerSecPerSec` | how fast things fall; 9.81 is Earth's |
| `bouncePct`, `gripPct` | how bouncy and grippy surfaces are, for bodies that don't say |
| `walkSpeedMPerSec`, `jumpHeightM` | the walking characters' speed and jump; a kind of the game's own reads them as `tuning` |
| `characterMassKg` | how heavy a character is beside what it pushes |

Online, whoever runs the world decides them. Hooks: `beforePutBack` (where something that fell out of the world comes back) and `bodyHit` (for a thud or dust). A character kind adds its own (`characterSettings`, `characterHooks`).

`index.d.ts`, `server.d.ts` and `rapier/rapier.d.ts` (the engine, through `physicsEngine()`) are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed; Rapier is Apache-2.0 licensed (`rapier/LICENSE.txt`).
