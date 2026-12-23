# @zaisma/game-server

Write a game server once; run it in Zaisma's rooms or on your own Node server. Rooms, players, state sync, chat, the game's database and its requests behave the same in both.

To play your multiplayer game on your own computer before you upload it, run `npx @zaisma/game-server@2 play-locally` in the game's folder (or `npx @zaisma/cli play-locally`, which runs it). At start it says in one line when npm has a newer bench, and how to move to it (run it again, or the `npm install` for one your project or computer installed); offline, or on the latest, it says nothing and never waits. It serves the game, runs its game server, and opens a test bench: each player on Zaisma's own game page, guests until they sign in with a name, and a dev bar whose Add a player opens another tab as a new player, with passes signed by a key of its own, so two tabs play together with no account, key or internet. A player can play blind, the same game with nothing drawn, and be shown again at any moment, so a full room fits on one computer. Flags: `[folder]`, `--port 4800`, `--game <slug>`, `--on-network`, `--post-quantum`, `--no-open`, `--json`; Zaisma's README has the whole of it under "Play it on your own computer".

```ts
// server.ts
import { defineGameServer } from "@zaisma/game-server";

export default defineGameServer({
  ticksPerSec: 20,
  setup: () => ({ scores: {} }),
  onJoin: (state, who, room) => ({ ...state, scores: { ...state.scores, [who.id]: 0 } }),
});
```

On your own server (Node 24.7 or later):

```
npx @zaisma/game-server@2 ./server.ts --game <your-game-slug> --port 8080
```

or from code:

```ts
import { startServer } from "@zaisma/game-server/node";
import gameServer from "./server.ts";

const running = startServer({ gameServer, gameSlug: "your-game-slug", port: 8080 });
// Later: await running.close(); every room saves first.
```

A game server that imports a `.wasm` file (a physics engine, rules compiled from Rust) gets a `WebAssembly.Module` from it in Zaisma's rooms and from the command above. Imported from your own code, Node gives it something else: call `loadWasmModules("zaisma-server")` from `@zaisma/game-server/node` once first, then import the game server with `await import(...)`. A bundler that bundles the game server leaves `.wasm` imports out of the bundle (esbuild: `--external:*.wasm`) and ships each file at the same path beside it.

For the fast lane (WebTransport, where `latest_only` sends go as datagrams), install its two optional packages beside the runner and give it all three of `--webtransport-port`, `--certificate-path` and `--certificate-key-path` (`startServer({ webtransportPort, certificatePath, certificateKeyPath })`):

```
npm install @fails-components/webtransport@1.6.11 @fails-components/webtransport-transport-http3-quiche@1.6.11
npx @zaisma/game-server@2 ./server.ts --game <your-game-slug> --port 8080 --webtransport-port 443 --certificate-path fullchain.pem --certificate-key-path privkey.pem
```

Games join it with `Zaisma.joinRoom({ serverUrl, transport: "webtransport" })`, and fall back to the WebSocket by themselves where it doesn't connect.

To test a game server in your own tests, with no network and no waiting, `@zaisma/game-server/testing` runs it in a room in memory with players over links that delay, jitter, lose and stall what they carry, on a clock the test moves:

```ts
import { createTestRoom } from "@zaisma/game-server/testing";

const world = createTestRoom({ gameServer, delayMs: 75, jitterMs: 15, datagramLossPct: 1, tickLateMs: 20 });
const ana = world.join("ana");             // a stand-in for Zaisma.joinRoom()'s room, for your game's own code
world.run(1000);                           // a second of play: deliveries, the server's ticks, every player's frames
world.setStalled("ana", true, "down");     // her connection stalls; false passes on what waited, all at once
world.traffic("ana");                      // a copy of the bytes and frames each way, in all and byKind (net, state, messages, bytes)
```

It runs your real game server: give it `findDataFile` (its data files: maps, collision), `database` and `secrets`, and `streamLossPct` to lose packets of in-order sends, each sent again and holding what's behind it as a WebSocket does. `join(playerId, { delayMs, jitterMs, streamLossPct })` gives one player a line of their own, so a room can hold a phone on a poor connection beside somebody on fibre. A game with `stateSyncEnabled` gets `room.state` and its "state" events. A room that reserves another, or moves players to one (`addRoom` starts one), runs it in the same test: each player's game follows the move and hears "moved", and `roomCodes()` and `roomOf(roomCode)` reach every room. A room where every player is away (dropped, or their game hidden) stops ticking, as Zaisma's rooms do, so a drop test of one player shows nothing moving.

A test room doesn't hide a game server that failed: when your game server's own code throws (in a handler, a tick, a hook), the call that ran it (`join`, `run`, `runUntilTrue`) throws that error, and an async handler's is thrown by the room's next call. `gameServerErrorMode: "log"` only writes it to the console, as a real room does, for a test of what players see then. With `isRepeatable: true`, `Math.random` is seeded from `seedNumber` and `Date.now` is the room's clock while the room's calls run, so a game server that rolls dice or reads the time runs the same every time. Each call gets a `room` object of its own, as on Zaisma's rooms, where the room a handler is given is new every call: memory kept by the room object (a `WeakMap` keyed by it) starts empty at each call there, and does here too. Keep it by the room's state instead, which the room keeps from call to call.

A mistake in your game server's code becomes a coded error in the game's logs, never a silent success, and the Node runner behaves the same as Zaisma's rooms. Versions follow semver: within 2.x the package only gains things. Your own server needs Node 24.7 or newer, to check post-quantum passes before Zaisma signs any: an older Node is refused at its start (`needs_newer_node`). Servers on 1.x keep working, but on an older Node would refuse players if Zaisma moves to those passes. `play-locally` needs Node 22.18 or newer; below 24.7 npm warns that the version isn't the one the package asks for, and the bench still runs.

- The game server, handler by handler: the "Multiplayer" section of the [README](https://github.com/zaisma/zaisma-sdk#multiplayer) and [`docs/DEVELOPER-API.md`](https://github.com/zaisma/zaisma-sdk/blob/main/docs/DEVELOPER-API.md).
- Every name and option follows [`docs/NAMING.md`](https://github.com/zaisma/zaisma-sdk/blob/main/docs/NAMING.md).

MIT licensed.
