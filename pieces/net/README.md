# @zaisma/net

The online core. One room carries every kind of sync a game uses: **characters**, **worlds** of bodies many players act on at once, **objects**, **events** and **turns**. Each piece says what it shares, never how, and the same game code runs on Zaisma's relay (no server code), on a game server in Zaisma's rooms, and on that game server run on your own machine. Only one word changes between them.

```
npx @zaisma/cli pieces add @zaisma/net
```

This is version 2, made again from scratch. A game on version 1 keeps working and moves when it chooses (`pieces update`); the two don't share a room.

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
- **Fair hits:** the server keeps a second of where everyone was; `stateAt(targetId, viewTickNumber(attackerId))` is where the attacker saw the target.
- **On the relay,** each player's game is the word on its own character and the host's on the bots, handed to the next host when it leaves.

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

A simulation of your own, like a physics engine's, goes in `open` instead of `step`: it answers `{ add, remove, read, write, step, isResting }`, and the core reads what's true after each step and writes the word back when it must go back (`index.d.ts`, `OpenedSimulation`). A body at rest is said once, then not at all until it moves.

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

It's plain game server code, so it runs the same in Zaisma's rooms, in `npx @zaisma/cli play-locally`, and on your own server. The game and its server must declare the same kinds and the same `ticksPerSec`; when they don't, the hook `mismatch` (and the console) says so, with the fix.

## What it costs, and how it holds up

- **Nothing while nothing changes.** Whoever is the word on something says only what changed, only to who doesn't have it yet, as changes from what they're known to have, packed in bits. A room where everyone stands still sends nothing either way.
- **A player holding a direction says so five times a second,** not every step; a room bills each message a player sends.
- **When it doesn't all fit** (`maximumSnapshotSizeBytes`), the most urgent goes first and the rest next time; the hook `entityPriority` says what's urgent for whom, or hides a thing from a viewer.
- **A late joiner is sent only what moved.** Things declared in `entities` are in every game from the start.
- **A bad connection:** what's lost is said again; what arrives late or out of order is put in its place or dropped; a stall is ridden through on the last input. On your own server's fast lane the same frames go as datagrams.
- **A drop, a restart, a host that leaves:** a player back after a drop gets what they missed; a game server that restarts carries on from what the room kept (`state.net`); on the relay the next host's game carries the world on from where it had it.

## Settings and hooks

Opened like every piece's ([`@zaisma/piece`](../piece)): `net.settings.set({ snapshotsPerSec: 30 })` while playing, `net.hooks.on("corrected", ...)`. With a game server, the server's own settings rule the room. `index.d.ts` lists each with what it does.

**A kind of your own** that speaks in its own messages is made with `defineKind`.

`index.d.ts` and `server.d.ts` are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
