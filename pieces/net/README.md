# @zaisma/net

The online core. One room carries every kind of sync a game uses: **characters**, **worlds** of bodies many players act on at once, **objects**, **events** and **turns**. Each piece says what it shares, never how, and the same game code runs on Zaisma's relay (no server code), on a game server in Zaisma's rooms, and on that game server run on your own machine. Only one word changes between them.

```
npx @zaisma/cli pieces add @zaisma/net
```

This is version 2.1. A game on 2.0 keeps working and moves when it chooses (`pieces update`): 2.1 adds to it, and the two don't share a room. A game on version 1 moves the same way.

## In the game

```js
import { createNet, eventsKind, objectsKind, turnsKind } from "./pieces/@zaisma/net/index.js";
import { walker } from "./walker.js";

const room = await Zaisma.joinRoom();
const net = createNet(room);                 // with a game server: createNet(room, { authorityKind: "server" })
const characters = net.use(walker);          // every kind right away, before the first net.update()
const objects = net.use(objectsKind());
const events = net.use(eventsKind({ eventNames: ["emote"] }));
const turns = net.use(turnsKind());

function frame() {
  characters.setInput({ moveX: stick.x, yaw: camera.yaw, jump: buttons.justPressed("jump") });
  net.update();                              // every frame: runs the fixed steps that are due, sends, eases
  for (const characterId of characters.ids()) drawCharacter(characterId, characters.drawn(characterId));
  requestAnimationFrame(frame);
}
```

## What a character shares

A character module declares what a character shares and how it moves in one fixed step. It never says how it's sent:

```js
// walker.js
import { charactersKind } from "./pieces/@zaisma/net/index.js";

export const walker = charactersKind({
  stateFields: [
    { name: "x", valueKind: "number", minimumNumber: -500, maximumNumber: 500, stepSizeNumber: 0.001, snapAboveNumber: 3 },
    { name: "y", valueKind: "number", minimumNumber: -100, maximumNumber: 500, stepSizeNumber: 0.001, snapAboveNumber: 3 },
    { name: "upSpeedMPerSec", valueKind: "number", minimumNumber: -60, maximumNumber: 60, stepSizeNumber: 0.001 },
    { name: "yaw", valueKind: "angle" },
    { name: "isGrounded", valueKind: "boolean", defaultValue: true },
    { name: "animation", valueKind: "choice", choices: ["idle", "run", "jump"] },
  ],
  inputFields: [
    { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
    { name: "yaw", valueKind: "angle" },
    { name: "jump", valueKind: "press" },
  ],
  step(state, input, { tickDurationSec }) {
    // move by the input, from the state alone: no clock, no random numbers
    return state;
  },
});
```

From that:

- **With a game server, the server is the word.** Each player's own character moves at once from their input, a few steps ahead of the server, so each input is there before its step. When the server's word for a step arrives and matches what the game had at that step, nothing happens; when it differs, the game goes back to that step and runs its inputs since again, and what was off eases away (`correctionSmoothingSec`) instead of jumping. Both sides keep the state on the same steps, so a game that ran the same inputs as the server is never corrected at all.
- **The server takes one input a step, never more,** so nobody runs faster than time, whatever their game does. It holds the last one a moment when one is late, and never loses a press.
- **Everyone else's characters are drawn a moment behind, blended,** as little behind as their snapshots' lateness allows (`minimumInterpolationDelayMs`): never stalling, jumping or going backwards.
- **Fair hits:** the server keeps a second of where everyone was; `stateAt(targetId, viewTickNumber(attackerId))` is where the attacker saw the target. Each input keeps the step its player was drawing everyone else at, one clock a player shared by every kind, so a hit is judged right across kinds, late inputs and stalls (up to `maximumRewindMs`, 500 by default).
- **On the relay,** each player's game is the word on its own character and the host's on the bots, handed to the next host when it leaves.

### Bigger characters, what's only the player's, and what happened in a step

```js
export const soldier = charactersKind({
  stateFields: [
    { name: "x", valueKind: "number", minimumNumber: -500, maximumNumber: 500, stepSizeNumber: 0.001 },
    { name: "ammoCount", valueKind: "integer", minimumNumber: 0, maximumNumber: 500, audience: "own" },   // only its player gets it
    { name: "loadout", copyCount: 2, fields: [{ name: "weaponNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 50 }] },
  ],
  inputFields: [
    { name: "aimYaw", valueKind: "angle", idleMode: "hold" },   // kept while inputs pause, instead of going back to 0
    { name: "fire", valueKind: "press" },
  ],
  eventNames: ["shot"],
  step(state, input, { emit }) {
    if (input.fire && state.ammoCount > 0) { state.ammoCount -= 1; emit("shot", { yaw: input.aimYaw }); }
    return state;   // state.loadout is a list of two objects
  },
});
```

- **Up to 256 fields,** in groups (`{ name, fields, copyCount }`) that a step reads as lists of objects; only what changed is sent, as a short list when few did.
- **`audience: "own"`** keeps a field to the character's player: everyone else gets nothing of it, and nothing at all when only those fields changed.
- **`roomFields`** are what the whole room shares (which arena, where its walls stand): the game server sets them (`setRoom`), every character's step reads them (`stepContext.room`), and a late joiner gets them as they are.
- **`othersStepSizeNumber`** sends a number exact to the character's own player and coarser to everyone else, who only draw it (a place to the millimetre for its player's replay, on a 1/64 m grid for the rest): one kind, no proxy.
- **`emit(eventName, payload)`** in a step says what happened. The player's game hears it once, as it predicts (`characters.on("emitted", ...)`), never again on a replay; the server reads it in its `onTick` with the step and what the player saw (`onServer(state, room).takeEmitted()`), to judge a hit.
- **A step is told where it runs:** `isInCharge` (the server, or the relay's host) and `isReplay`.
- **A number a hair past its range is held to it,** with one warning that names the field, instead of stopping the game. A name that isn't a field is still refused; `stateShape.pick(state)` takes only the declared ones.
- **One player can move several things at once,** like a character and the car they drive: every thing they control reads the same input for a step. `setInput(input, { characterId })` names which.
- **Reused, not made again:** a step gets the same state and input objects each time. Change them in place, and keep nothing of them past the step.

## A world many players act on at once

A character steps on its own. A **world** is things that step together: crates two players push from both sides, a sofa carried by four, a physics engine's bodies. One place is the word on all of it (the game server, or with no server code the host's game), and every player's game steps the whole world ahead, from its own inputs at once and everyone else's last known ones. A player's own push answers at once, two players' pushes on one body meet in the same place on every screen, and other players are drawn where they are, never ahead of it.

```js
// crates.js
import { worldKind } from "./pieces/@zaisma/net/index.js";

export const crates = worldKind({
  name: "crates",
  entityKinds: {
    mover: { stateFields: [{ name: "x", valueKind: "number", minimumNumber: -200, maximumNumber: 200, stepSizeNumber: 0.001 }], hasInput: true },
    crate: { stateFields: [{ name: "x", valueKind: "number", minimumNumber: -200, maximumNumber: 200, stepSizeNumber: 0.001 }] },
  },
  inputFields: [{ name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 }],
  entities: [{ id: "crate:1", entityKindName: "crate", state: { x: 10 } }],   // there from the start, in every game: never sent until it moves
  playerEntityKindName: "mover",                                               // every player gets one as they join
  step(world, { tickDurationSec }) {
    // one fixed step of everything: world.ids(), world.state(id) to change in place, world.input(id)
  },
});
```

A simulation of your own, like a physics engine's, goes in `open` instead of `step`: it answers `{ add, remove, read, write, step, isResting }`, and the core reads what's true after each step and writes the word back when it must go back (`index.d.ts`, `OpenedSimulation`). A body at rest is said once, then not at all until it moves. `open` gets the room; with `isStateOnSteps` the core keeps the state on every step, so going back to the server's word never drifts. Everything a replay needs must be in the state, and exact on the wire's numbers (`stepSizeNumber`). `net.use(kind, { simulation })` adopts one the game opened itself.

A crowded world stays cheap. Another player's new input moves their thing in every game from the moment it arrives, without going back; a game runs the steps since again only when the word for a step is further off what it ran than the world's `toleranceStepCount`, and spends at most `maximumReplayPct` (50 by default) of the steps it runs forward doing so. Past that, a correction waits a step or two for room, so ten players and their bots never starve a phone.

A thing removed and added again with the same id in one step (a car swapped for a new one) is a new thing on every side.

## Objects, events, turns

```js
objects.create("door", { isOpen: false });                         // this player owns it
objects.set("door", { isOpen: true });                             // only its owner may
objects.on("changed", (object) => drawDoor(object.properties));

events.send("emote", { name: "wave" });
events.on("emote", (payload, fromPlayerId) => showEmote(fromPlayerId, payload.name));

turns.on("changed", (turnsNow, reason) => showTurn(turnsNow.turnPlayerId, turnsNow.deadlineMs));
turns.move({ column: 3 });                                          // in this player's turn; whoever's in charge checks it
```

A late joiner gets every object and the turns as they are; a leaver's objects are removed or handed on (`objectsOwnerLeftMode`) and their turn passes. Objects are for what changes now and then: what moves every step is a character or a thing in a world.

## With a game server

`pieces add` puts the server half in `zaisma-server/pieces/@zaisma/net/`. Give it the same kinds; a game's own declaration (`walker.js`) is copied into `zaisma-server/` too, since players never get its files:

```js
// zaisma-server/index.js
import { defineNetServer, eventsKind, objectsKind } from "./pieces/@zaisma/net/server.js";
import { walker } from "./walker.js";

export default defineNetServer({
  kinds: [walker, objectsKind(), eventsKind({ eventNames: ["emote"] })],
  ticksPerSec: 30,
  hooks: { beforeObjectChange: (isAllowed, { changes }) => isAllowed && !(changes?.x > 100) },
  onTick(state, tickDurationSec, room) {
    const characters = walker.onServer(state, room);
    for (const characterId of characters.ids()) if (characters.state(characterId).y < -20) characters.set(characterId, { x: 0, y: 2 });
  },
});
```

The server steps by the clock: a busy tick runs the steps it owes (up to 8 at once, the hook `ticksCaughtUp` says when it skipped), never more than time allows. Each tick, the kinds step, then your `onTick` runs, then the snapshot goes out, so what `onTick` sets is in it. Module memory is shared by every room of a version, so keep a room's things in its state.

Kinds made in one file and imported by both halves (or by two copies of the piece) are the same kinds: any copy opens them. A host is anything with the room's five calls (`NetServerRoom` in `server.d.ts`), so a test can stand one in (`@zaisma/game-server/testing`).

It's plain game server code, so it runs the same in Zaisma's rooms, in `npx @zaisma/cli play-locally`, and on your own server. The game and its server must declare the same kinds and the same `ticksPerSec`; when they don't, the hook `mismatch` (and the console) says so, with the fix.

## What it costs, and how it holds up

- **Nothing while nothing changes.** Whoever is the word on something says only what changed, only to who doesn't have it yet, as changes from what they're known to have, packed in bits. A room where everyone stands still sends nothing either way.
- **A player holding a direction says so five times a second,** not every step; a room bills each message a player sends.
- **When it doesn't all fit** (`maximumSnapshotSizeBytes`), the most urgent goes first and the rest next time; the hook `entityPriority` says what's urgent for whom, or hides a thing from a viewer.
- **A late joiner is sent only what moved.** Things declared in `entities` are in every game from the start.
- **A stall isn't jitter.** Draw delay follows how late snapshots usually are, leaving a stall's burst out, so it doesn't widen after one. `interpolationDelayMode: "fixed"` keeps it at `minimumInterpolationDelayMs`; `maximumInterpolationDelayMs` caps it. The hook `inputsLate` says when this player's inputs reach the server late; `newestTickIndex(id)` is the newest step heard of a thing.
- **A bad connection:** what's lost is said again; what arrives late or out of order is put in its place or dropped; a stall is ridden through on the last input. On your own server's fast lane the same frames go as datagrams.
- **A drop, a restart, a host that leaves:** a room where every player is away (dropped, or their game hidden) stops ticking, so a test that drops its one player sees nothing move; a player back after a drop gets what they missed; a game server that restarts carries on from what the room kept (`state.net`); on the relay the next host's game carries the world on from where it had it.

## Settings and hooks

Opened like every piece's ([`@zaisma/piece`](../piece)): `net.settings.set({ snapshotsPerSec: 30 })` while playing, `net.hooks.on("corrected", ...)`. With a game server, the server's own settings rule the room. `index.d.ts` lists each with what it does.

**A kind of your own** that speaks in its own messages is made with `defineKind`.

`index.d.ts` and `server.d.ts` are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
