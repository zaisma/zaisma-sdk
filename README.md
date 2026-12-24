# Zaisma developer tools

Zaisma's developer tools are open source, so your game is never locked in.

[Zaisma](https://zaisma.com) plays any web game, from any engine, from one link, as a guest, in any browser. This repository holds everything a game uses to run on Zaisma or on your own server, under the [MIT license](LICENSE):

| Folder | What it is | On npm |
| --- | --- | --- |
| [`packages/sdk`](packages/sdk) | The browser SDK games load with `<script src="_zaisma/v1.js"></script>`. Its reference is its types, [`zaisma.d.ts`](packages/sdk/zaisma.d.ts). | Comes with every game on Zaisma; nothing to install |
| [`packages/game-server`](packages/game-server) | Write a game server once; run it in Zaisma's rooms or on your own Node server. | [`@zaisma/game-server`](https://www.npmjs.com/package/@zaisma/game-server) |
| [`packages/cli`](packages/cli) | The `zaisma` command: check, play locally on a test bench, upload and publish. | [`@zaisma/cli`](https://www.npmjs.com/package/@zaisma/cli) |
| [`pieces`](pieces) | The standards pieces are made to: the frame every piece stands on ([`pieces/piece`](pieces/piece)), the shared skeleton and its animations ([`pieces/skeleton`](pieces/skeleton)) and the character standard parts fit ([`pieces/body`](pieces/body), its standard files only). What a piece states, how it's added and how its settings and hooks are opened: [docs/PIECES.md](docs/PIECES.md). Anyone publishes pieces. | `npx @zaisma/cli pieces add <name>` |
| [`skills/zaisma`](skills/zaisma), [`plugins/zaisma`](plugins/zaisma) | The Zaisma skill and the Claude Code plugin: teach your AI the whole way from an idea to a published game. | `npx @zaisma/cli skill` |
| [`docs`](docs) | The [developer API](docs/DEVELOPER-API.md) behind the MCP, the upload command and the dashboard; [naming](docs/NAMING.md); the [cover](docs/COVERS.md) and [background](docs/BACKGROUNDS.md) guides. | |

In Claude Code, `/plugin marketplace add zaisma/zaisma-sdk`, then `/plugin install zaisma@zaisma`, adds the MCP and the skill together.

**Never locked in.** Players arrive with signed player passes that any server can check, and room links can point anywhere: the same game server runs on Zaisma or on yours ([Run your game server yourself](#run-your-game-server-yourself), [Playing off Zaisma](#playing-off-zaisma)).

This repository is a copy of the developer tools from Zaisma's own repository, updated as they change. Report a security hole as [SECURITY.md](SECURITY.md) says; anything else with `zaisma forum post` or at [zaisma.com/forum](https://zaisma.com/forum).

**Zaisma's other pieces** (the online core, physics, input, save, lighting, the body, the character, the wardrobe, the social kit) are on npm under the PolyForm Shield License 1.0.0: any game may use them, sold or free, on Zaisma, on its own server or anywhere else, and their source comes in every copy; only a product that competes with them, or with what Zaisma makes with them, is ruled out. Their source isn't in this repository. The versions it published (net up to 2.4.0, physics up to 2.3.0, physics-party 1.0.0, input up to 1.2.0, save 1.0.0, lighting up to 1.1.0, lighting-effects up to 1.0.1, body up to 4.5.0, wardrobe up to 1.1.0, character up to 4.0.0) stay MIT licensed, in its history and on npm.

### Multiplayer

Games include the SDK with `<script src="_zaisma/v1.js"></script>` and call `await Zaisma.joinRoom()`. Its reference is its types, [`packages/sdk/zaisma.d.ts`](packages/sdk/zaisma.d.ts) (served beside it as `_zaisma/v1.d.ts`): every call, option, event and error code, explained. Save it beside your game's folder (uploads take no `.ts` files) and put `/// <reference path="../zaisma.d.ts" />` (and in JavaScript, `// @ts-check`) at the top of your script, and your editor and AI get errors instead of guesses. A room link (`zaisma.com/g/<game>?room=CODE`) drops friends into the same match, as guests or signed in. A game that needs a Zaisma account for multiplayer or the whole game (its `account_requirement` setting) gives guests no passes (`error.code === "account_needed"`), and its page asks them to sign in. Any game can ask a guest to sign in while it runs with `await Zaisma.player.signIn()`: the page offers an account beside the game, signing in happens in a new tab so the game keeps running, and the next `Zaisma.player.getPass()` or `joinRoom()` is the account's. Player passes come from the game's zaisma.com page, which checks that a real browser opened it (Cloudflare's invisible check, started as the page opens so Play doesn't wait), so bots can't fill rooms: a game opened anywhere else, or a browser the check can't confirm, can't join (`error.code === "unchecked"`).

Multiplayer is server-client: the *client* is the game in the browser, the *game server* holds the official state and checks every move, and a *room* is one live match running one copy of the game server. A game server is a plain object:

```ts
export default {
  maximumPlayerCount: 8,   // up to 100
  ticksPerSec: 20,         // up to 60; leave out for turn-based games so the room sleeps between moves
  *prepareCopy(server) {}, // once in each fresh copy, before any room: build what every room shares, a piece at a time (see "Ready before a room moves")
  setup: (setupData) => ({ players: {} }),  // setupData: what room.reserve() passed, for a room another room made, else null
  onJoin(state, player, room, joinData, joinInfo) {}, // joinData: what the player's game passed to joinRoom({ joinData }), else null;
                                                       // joinInfo: { fromRoomCode, isReturning, isSpectator } (isReturning: back to a held seat)
  canJoin(state, player, room, joinData, joinInfo) {}, // true lets them in; false or { refusalMessage } turns them away
  onChat(state, player, room, chatInfo) {},    // a player's room.chat, before Zaisma's filter: true, false or { toPlayerIds }
  adultChatFilterEnabled: false,               // true: Zaisma's chat filter stops contact details between adults too (free)
  onLeave(state, player, room, leaveInfo) {},  // leaveInfo.reason: left, lost, idle, hidden or kicked
  onMessage(state, player, room, message) {},
  onBytes(state, player, room, bytes) {},      // bytes a player's game sent (room.sendBytes), a Uint8Array
  onTick(state, tickDurationSec, room) {},     // tickDurationSec: seconds since the last tick
  onRequest(player, request, server) {},       // a request outside any room (Zaisma.server.request): answer it (below)
  schedules: [{ name: "daily-reset", cron: "0 0 * * *" }], // runs by itself, in UTC (below)
  onSchedule(run, server) {},                  // run.name: which schedule is due
  onTask(task, server) {},                     // work a handler started with room.startTask, beside the room: await the database here (below)
  onTaskDone(state, finishedTask, room) {},    // what onTask answered (finishedTask.answer), or why it failed (finishedTask.error)
};
// room.broadcast(message, { exceptPlayerId, delivery }), room.send(playerId, message, { delivery }), room.players, room.end(message),
// room.broadcastBytes(bytes, { exceptPlayerId, fromPlayerId, delivery }), room.sendBytes(playerId, bytes, { delivery }),
// room.setListed(false), room.setOpen(false), room.reserve({ playerIds, setupData }),
// room.startTask(taskName, taskData, { playerId })  (work the room doesn't wait for, for onTask; below)
// await room.database.query(sql, values), await room.database.batch([{ sql, values }])  (the game database, below)
// await room.verifyReceipt(receipt)  (a purchase's signed receipt, checked; server.verifyReceipt the same)
// await room.grantAvatarItem(playerId, "dragon_slayer_cape")  (an avatar item the player earned; server.grantAvatarItem the same; below)
// await room.awardAchievement(playerId, "dragon_slayer")  (an achievement, with Zaisma's card over their game; server.awardAchievement the same; below)
// room.readDataFile("maps/docks.bin")  (a data file beside the code, an ArrayBuffer; server.readDataFile the same; below)
```

Names follow [`docs/NAMING.md`](docs/NAMING.md): whole words, with the unit in the name. A game server with an option it doesn't take doesn't start, and says which ones it does take (`unknown_option`); the SDK refuses options and events it doesn't take the same way. Every message between a game and its room says its `type`, and a game's own messages travel in `data`; rooms count messages, not their size, so whole words cost nothing.

`canJoin` decides who comes in, before they join: answer `true` to let them in, `false` to turn them away, or `{ refusalMessage: "Wrong room password." }` to turn them away with a message they see (up to 200 characters). Any other answer, nothing included, like a string, turns them away too, and shows in your game server's errors with what to answer instead. Only decide there; change the state in `onJoin`.

```ts
canJoin(state, player, room, joinData) {
  return joinData?.password === state.password || { refusalMessage: "Wrong room password." };
},
```

Each player's ping, measured by the room, is `room.pingDurationMs(playerId)` on the game server and `room.pingDurationMs` in their game, and both read the room's clock with `room.serverTimeMs()` (see "Room connections" in [`docs/DEVELOPER-API.md`](docs/DEVELOPER-API.md)).

A room takes up to 100 players at up to 60 ticks a second. Each player's game sends up to 30 messages a second (a burst of 60), so a game at 60 ticks sends two inputs in one message; the game server can still send every tick. Past 100 players, split a world into rooms and move players between them (`room.moveTo`).

**Bytes:** for snapshots and inputs where JSON is too big, a game sends bytes with `room.sendBytes(bytes)` (an `ArrayBuffer` or any typed array) and gets them with `room.on("bytes", (bytes, fromPlayerId) => {})`; the game server takes them in `onBytes` and sends them with `room.broadcastBytes(bytes)` and `room.sendBytes(playerId, bytes)`. `fromPlayerId` is the player they came from when the game server passes one player's bytes on (`room.broadcastBytes(bytes, { fromPlayerId: player.id })`, as the relay does), else `null`. Bytes have the same limits as messages: up to 16 KB each, counted together with them. The MCP's `get_stats` shows each game's room traffic per player and its biggest message types, with hints on what to send as bytes or send less.

**Sending only what changed:** turn on `stateSyncEnabled` and keep the world in the game server's state; each player then gets a full copy as they join and after that only what changed, after every tick (or every move, in a turn-based game), with no code to send it. `stateView(state, viewer, room)` cuts what each player sees: only what's near them in a big world, or without the other team's cards. In the game, `room.state` is the player's view and `room.smoothedState()` the same a moment (100 ms) behind, with positions moving evenly between updates. A player whose connection is backed up gets nothing until they've caught up, then a full copy. See `examples/arena`, and "State sync" in [`docs/DEVELOPER-API.md`](docs/DEVELOPER-API.md).

```ts
// A 100-player world where each player gets only the players within 800 units of them.
export default {
  maximumPlayerCount: 100,
  ticksPerSec: 30,
  stateSyncEnabled: true,
  setup: () => ({ players: {} }),
  onJoin(state, player) { state.players[player.id] = { name: player.name, x: 0, y: 0, health: 100 }; },
  onLeave(state, player) { delete state.players[player.id]; },
  stateView(state, viewer) {
    const me = state.players[viewer.id];
    const nearby = {};
    for (const [id, other] of Object.entries(state.players)) {
      if (me && Math.hypot(other.x - me.x, other.y - me.y) <= 800) nearby[id] = { name: other.name, x: Math.round(other.x), y: Math.round(other.y), health: other.health };
    }
    return { players: nearby };
  },
};
// In the game: requestAnimationFrame(function draw() { drawPlayers(room.smoothedState()?.players ?? {}); requestAnimationFrame(draw); });
```

**Messages that can be dropped:** `{ delivery: "latest_only" }` on any send, from the game server or the game, marks a message only the newest of matters, like positions every tick or where a player aims: while a player's connection is backed up, a newer one with the same `latestKey` (which it needs, like `"position"`) replaces it, and the newest goes once they catch up. Zaisma's rooms carry them over the WebSocket today, and the same call moves to real datagrams once Cloudflare carries them; on your own server, the fast lane already sends them as datagrams (see [Run your game server yourself](#run-your-game-server-yourself)). `get_stats` says which of your message types would gain from it (`latest_only_available`).

**Sending less, by default:** a room is billed for each message players send, so the SDK sends less without being asked. What a game sends at once (in one frame of its loop, say) goes as one message of up to 8, and each still reaches `onMessage` on its own, in order; sends also keep under the room's 30 a second by themselves, so a game sending more waits a few milliseconds and goes combined instead of hearing `too_fast`. A `latest_only` send that's the same as the last one with its `latestKey` isn't sent at all, since the room already has it; reliable sends always go. A game that needs every send to go alone and at once turns either off: `Zaisma.joinRoom({ sendCombiningEnabled: false, unchangedSkippingEnabled: false })`. Rooms on your own server combine from game server 1.40. Send input when it changes, not every frame, and use 20 to 30 ticks unless the game truly needs 60; `get_stats` says when players send more than a game needs (`input_frequent`).

Games without server code can use the built-in `relay` (up to 16 players), which passes each message on to everyone else as it was sent (your game's `message` event gets the message, then `fromPlayerId` as its second argument), and bytes the same way. See `examples/arena` (real-time) and `examples/four-in-a-row` (turn-based).

#### Your game server on Zaisma

Put your game server in a `zaisma-server/` folder at the top of your upload and set "How players connect" to "Dedicated server" (dashboard), or `multiplayer_mode: "dedicated_server"` (MCP or API; `own` is its old name and still works). Zaisma's rooms run it for you:

```
index.html
zaisma-server/
  index.js        export default { setup, onJoin, onMessage, ... }
  physics.js      import { step } from "./physics.js" works in index.js
  levels/docks.js
  maps/docks.bin  a data file: room.readDataFile("maps/docks.bin")
```

- **Plain JavaScript ES modules:** `zaisma-server/index.js` default-exports the game server above, and can import the folder's other files by relative path: `.js` code, `.json` data (`import levels from "./levels.json"`) and `.wasm` WebAssembly, like a physics engine (`import mod from "./physics.wasm"` gives a `WebAssembly.Module`; `new WebAssembly.Instance(mod, imports)` starts it). Packages from npm (`import "lodash"`) and TypeScript need a build step: bundle into one `zaisma-server.js` at the top of the upload instead (`npx esbuild server.ts --format=esm --bundle --outfile=zaisma-server.js`), or into `zaisma-server/index.js` when it has data files. Up to 500 files and 64 MB in all, data files included, of which the code (`.js`, `.json` and `.wasm`) is up to 32 MB (`GAME_SERVER_LIMITS`).
- **Data files:** every other file in `zaisma-server/` (`.bin`, `.gz`, `.txt`, anything but `.js`, `.json` and `.wasm`) ships beside the code as a data file, like prebuilt navigation meshes, level geometry or a dictionary. `room.readDataFile("maps/docks.bin")` (or `server.readDataFile` in `onRequest`, `onSchedule` and `onWebhook`) answers it as an `ArrayBuffer`, by its path from `zaisma-server/`: no base64, no download, and nothing on the meter, since it comes with the code. It's the same `ArrayBuffer` every time, shared by every room of the version running in the same place, so read it and never change it; keep what you build from it in a variable outside the handlers (`const meshes = new Map()`) and every room there shares it too. A path with no data file throws a `GameServerError` `bad_room_call`. On your own server, data files are read from the game server's folder (`--data-folder`, or `startServer({ dataFolder })`; `zaisma-server` by default).
- **Time to start:** each call into the game server, a join, a request, has 50 ms of CPU (`GAME_SERVER_LIMITS.maximumCallCpuDurationMs`), as Cloudflare measures it. The budget is the call's, never one tick's. A real-time room's ticks, each with the messages since the last one, go up to 30 to a call, and that call has 50 ms for each tick it carries: 30 ticks have 30 × 50 ms = 1,500 ms between them (under Cloudflare's own stop). So one tick of 200 ms among fast ones is within the budget: a hitch a player may feel, never a strike. Cloudflare itself stops a call only at about 2 seconds, which freezes the match that long, so the room keeps the budget: when 20 of a room's calls within a minute go past theirs, the game server stops and the match ends, as for one that keeps failing, and its logs say so. A start has 5 seconds (`maximumStartCpuDurationMs`): loading the game server, `setup`, `onRestored`, and the first join and a real-time room's first tick after any of them, or after the room puts its state back in a fresh copy of the game server (one that started again and lost its memory, or one opened again after a stop), whether or not the game has `onRestored`, so build what every room shares (a map's ground, its navigation) in `prepareCopy` (see "Ready before a room moves") and what one match needs (its collision, its physics world) in that first join or tick, each as short as you can make it: the match stands still for it, and it runs again each time Cloudflare moves the room to a fresh copy. To stay under 50 ms: spread big work over several ticks (a path search a few nodes a tick), cache what doesn't change between ticks, and on your own server move heavy work to a worker thread. Calls that take 80% or more of their 50 ms (per tick, for a call carrying several) tell you once a version in your dashboard, `get_stats` (`game_server_cpu.slowest_call_cpu_duration_ms`), an inbox notice and the `game_server_error_found` webhook, the count growing after; a room that ends its match for it tells you once more, to roll back. A call Cloudflare stops takes the copy with it: the room carries on from its state, and `onRestored` runs with `restartReason` `out_of_cpu`. play-locally's bench says in its log when a call first passes 80%. The game server's top-level code, outside its handlers, has Cloudflare's 1 second as it loads (`maximumLoadCpuDurationMs`), so heavy work goes in `prepareCopy` or that first tick. One copy of the game server, shared by the version's rooms in one place, has 128 MB of memory (`maximumMemorySizeBytes`), its data files included: they load from storage into that memory when the copy starts, so with 64 MB of files about 60 MB is left for the matches. Every second of CPU is on the game's hosting meter, starts included.
- **Sealed off:** nothing of Zaisma's but its own game's database and secrets, and other servers only on the hosts you list (below), so it talks to its players through `room` and its answers to their requests. State is plain JSON.
- **Private:** players never get its files; the game domain refuses `zaisma-server/` and `zaisma-server.js`.
- **Real-time rooms batch input:** in a room with `ticksPerSec`, the state stays inside the sandbox, and players' messages and bytes reach `onMessage` and `onBytes` just before the next `onTick`, in the order they came, with what they send going out then (at most a tick later). A handler that throws leaves the rest of the batch to run, and what it changed in the state before throwing stays, as on your own server, where they run as they come. Either way a room's handlers run one at a time: one that awaits (the database, say) finishes before the room's next message, bytes or tick reaches the game server, and in a room with `ticksPerSec` everyone stands still meanwhile. Wait in a task there (see "Waiting without holding the room up"); the game's logs name each handler that held its room up, and for how long.
- **Kept in check:** an error in a handler loses that one message or tick and the match carries on. A call that runs past its CPU (above; a loop that never ends) is stopped, freezing the match meanwhile, and a match stopped twice within 5 minutes ends. Your dashboard and the MCP's `get_stats` show these errors with the file and line they came from.
- **Over its memory:** a copy of your game server has 128 MB for up to 4 of your rooms (`maximumRoomCountPerCopy`, 1 to 4): a new room takes the first copy with space, and one more is loaded only when the ones before it are full. A game whose room needs more than a quarter of that sets the number lower; each copy loaded on a day is on the hosting meter. Past its 128 MB, a copy starts again, empty, and its rooms carry on from their state, each running `onRestored` with `restoreInfo.restartReason` `out_of_memory` (players all still there), so the game can load less or tell its players. Your dashboard, `get_stats`, an inbox notice and the `game_server_error_found` webhook tell you once a version, counting every restart after. A room that goes over 3 times within 5 minutes tells you once more to roll back; at 5 it ends its match. A new version or a rollback starts the count fresh. The usual causes: maps or files loaded and never freed, lists that keep growing, caches with no cap. Zaisma can't see a copy's memory, only its rooms' state: play-locally's bench measures all of it (`peak_memory_size_bytes`) and warns at 80%.
- **Memory outside the handlers:** a room's state is plain JSON, and it's all Zaisma keeps of a room. What the game server keeps in its own variables, outside the handlers (`const worlds = new Map()`), lives in the copy of the version that runs the room: the version's rooms running in the same place share it, as they share data files, and rooms elsewhere have copies of their own. It's lost whenever that copy starts again, which can happen at any time (a while unused, Zaisma's own updates, a call stopped for running too long, Cloudflare moving the room to a fresh copy: nearly every room that does real work once, usually in its first half minute, and any room now and then), and then the room carries on from its state, with no `onRestored` unless it went over its memory or was stopped for its CPU (above; otherwise that runs only when the room itself restarts): a turn-based room's as of its last call, a real-time room's as it was when the copy it leaves still answers (a move), else as of its last copy, taken every 5 seconds, or up to twice a second when the state is quick to copy. The room's logs name the one cause, how long the room paused and what to do, if anything (`copy_restart` in `get_logs`). So a world that isn't JSON (typed arrays, a collision tree, a physics engine's bodies) goes there, keyed by `room.roomCode`; each handler that finds its room's entry missing rebuilds it from the state, and the room deletes its entry once its match is over, since every room in that copy shares its 128 MB. On your own server and in play-locally, one process runs every room, so they all share it; it's lost when the process starts again (play-locally starts it again on each change to the game server, and when it goes over its 128 MB, as Zaisma's rooms do), and every room then comes back through `onRestored`.
- **Ready before a room moves:** `prepareCopy(server)` runs once in each fresh copy of the game server, before any room's call reaches it, with `server.readDataFile`: build there what every room shares, from data files or code (a map's ground, regions and paths, navigation), into variables outside the handlers. Cloudflare moves nearly every real-time room that does real work to a fresh copy once, usually in its first half minute, and any room now and then. The room's match goes on in the copy it leaves while the next one gets ready, but the two mostly run on one thread, so whatever the new copy does in one go holds the match up for as long. Write `prepareCopy` as a generator and yield between pieces of about 10 ms: the match runs its ticks between them.

  ```js
  *prepareCopy(server) {
    const map = new Uint8Array(server.readDataFile("maps/docks.bin"));
    for (const area of areasOf(map)) {
      regions.set(area.name, buildRegion(area)); // about 10 ms each
      yield;                                     // the match runs its ticks here
    }
  },
  ```

  A plain function works too, and holds the match up for as long as it takes. So does code outside the handlers, which runs as the files load (a big list built there, a map worked out as a module starts), and the room's first tick in the new copy: keep both short. A game that builds a big map in one go pauses for a second or more, which players feel. Every piece runs before the copy's first room; what you yield is ignored. It runs without awaiting (an async function, a promise back or an async generator throws `bad_handler_answer`) and has the start's 5 seconds of CPU in all. Tell how far a piece is by counting its work, never by the clock: on Zaisma the clock stands still while your code runs. play-locally says so when a piece takes 100 ms or more. What belongs to one room (its bodies as it kept them) still builds in its first tick, keyed by `room.roomCode`; with `@zaisma/net` and `@zaisma/physics`, the physics world of the first room to open is built in `prepareCopy` for you, in pieces. On your own server and in play-locally, it runs once as the first room opens, all its pieces in a row. The room's logs say the longest each move held its ticks up and, from 200 ms, what shortens it (`copy_restart` in `get_logs`).
- **Updates:** rooms keep the version they started with until they end; new rooms get the live version.

The same file runs on your own machine too (below), so you can test it there or move off Zaisma any time.

#### The game database

Every game has its own SQLite database, part of its hosting: shared by all its rooms, kept between matches, for what the game server owns or must trust (inventories, leaderboards, bans, worlds). Players' own progress belongs in cloud saves, which need no code. The game server uses it with plain SQL, as `server.database` in a task (`onTask`), a request or a schedule:

```js
onJoin(state, player, room) {
  state.players[player.id] = { score: 0, bestScore: null };          // in the match at once
  room.startTask("load_best_score", null, { playerId: player.id });
},
onLeave(state, player, room) {
  room.startTask("save_score", { score: state.players[player.id].score }, { playerId: player.id });
  delete state.players[player.id];
},
async onTask(task, server) {
  await server.database.query("CREATE TABLE IF NOT EXISTS scores (player_id TEXT PRIMARY KEY, best_score INTEGER NOT NULL)");
  if (task.name === "load_best_score") {
    const [row] = await server.database.query("SELECT best_score FROM scores WHERE player_id = ?", [task.playerId]);
    return row?.best_score ?? 0;
  }
  if (task.name === "save_score") {
    await server.database.query(
      "INSERT INTO scores VALUES (?, ?) ON CONFLICT (player_id) DO UPDATE SET best_score = max(best_score, excluded.best_score)",
      [task.playerId, task.taskData.score],
    );
  }
},
onTaskDone(state, finishedTask, room) {
  const player = state.players[finishedTask.playerId];               // gone if they left meanwhile
  if (finishedTask.name === "load_best_score" && player) player.bestScore = finishedTask.error ? 0 : finishedTask.answer;
},
```

`room.database` is the same database, for any handler that awaits it: fine in a turn-based room, where nothing moves meanwhile.

- **`query(sql, values)`** runs one statement and answers its rows as objects (`[]` when it returns none). `values` fill its `?`s in order: text, numbers, `null` or a `Uint8Array` (whole numbers past 2^53 are refused with `bad_values` and can't be read back as numbers (`integer_too_large`): store them as text and read them with `CAST(col AS TEXT)`; use 1 and 0 for true and false; store objects as `JSON.stringify` and read them with `JSON.parse` or SQLite's JSON functions). To see what an `INSERT`, `UPDATE` or `DELETE` changed, add `RETURNING`.
- **`batch([{ sql, values }, ...])`** runs up to 100 statements in one transaction, so they all happen or none do (moving an item between two inventories, say), and answers each one's rows. `BEGIN` and `COMMIT` aren't taken; batch is the transaction.
- **Errors** are a `DatabaseError` with a `code` and a `fix`: `bad_sql` (SQLite's own message, or more than one statement in a query), `bad_values`, `integer_too_large` (a result holds a whole number past 2^53), `too_many_rows` (over 10,000 rows; page with `LIMIT`), `hosting_paused` (the game's hosting is paused this month, below), `database_full` (its storage, the database and kept rooms together, is at the 10 GB a game can have: it can change and delete rows but not grow) and `database_unavailable`.
- **Part of the game's hosting on Zaisma.** Rows written and read, and what it stores, count on the game's one hosting meter with its rooms and requests (see "Hosting" below). Every statement counts the rows SQLite touched, like Cloudflare's billing: an index makes lookups read fewer rows. When the game's hosting pauses, the database keeps answering for the hour running matches get, so their last saves land, then answers `hosting_paused` until it starts again.
- **You and your AI reach it too:** look at its tables and use, query it, fix data, change tables and roll it back to any minute in the last 30 days through the developer API, the MCP (`get_database`, `query_database`, `batch_database`, `restore_database`) or `zaisma database` in a terminal, with the same checks and limits (see "The game database" in [`docs/DEVELOPER-API.md`](docs/DEVELOPER-API.md)).
- **Take it out, bring it in:** the whole database goes out and in as SQLite's own SQL dump (`export_database`, `import_database`), or as a ready SQLite file from a terminal: `zaisma database export <game> game.sqlite` and `zaisma database import <game> game.sqlite`.
- **The same code on your own server:** the Node runner keeps the database in a local SQLite file (below), checked the same way, with no limits. Moving between Zaisma and your own server is one command each way: export to the file the runner uses, or import the runner's file.

#### Waiting without holding the room up

A room's handlers run one at a time, so one that awaits the database or `fetch()` holds up every player's messages and ticks until the answer is there: a tenth of a second for one query, more for several, for the whole room, each time someone joins. A task waits beside the room instead:

- **`room.startTask(taskName, taskData, { playerId })`** starts one, from any handler, and answers nothing: the handler goes on. `taskName` is yours, in lowercase letters, digits and underscores (`load_player`); `taskData` is plain JSON up to 64 KB, or left out.
- **`onTask(task, server)`** does the work, with `task.name`, `task.playerId`, `task.taskData` and the same `server` as `onRequest`. There's no room and no state in it: answer what the room needs, as plain JSON up to 256 KB, within 30 seconds. It has a call's 50 ms of CPU; waiting isn't CPU.
- **`onTaskDone(state, finishedTask, room)`** runs in line with the room's other handlers and puts the answer in the state: `finishedTask` is the task with its `answer`, or with `error` saying why it failed (the other one is `null`). Let the game go on either way, and look the player up again: they may have left meanwhile.
- **In order where it matters:** one player's tasks run one after another, as they were started, so a player who leaves and comes straight back is saved before they're loaded. Without `playerId`, tasks of the same name do. All others run side by side, 20 at a time; a room has up to 500 running and waiting (`TASK_LIMITS`).
- **None is lost:** tasks are saved with the room, and one still running when the room restarts runs again, with the same `task.id`; so make it safe to repeat, like setting a score rather than adding to it. A room everyone left, or that ended, still finishes the tasks it started; `onTaskDone` no longer runs once a room has ended.
- **The game's logs name a handler that should be one:** a handler of a room with `ticksPerSec` that waited 50 ms or more shows there, with how long everyone stood still for it.

#### Room browsing

Open rooms are listed on the game's page (how full each is and where it runs, never who's in it), with "playing now" under the title (every room counts, hidden ones too), and the game gets the same list to show its own way:

```js
const { rooms, playingPlayerCount, regions } = await Zaisma.rooms.list();   // how full each room is, where it runs and its expectedPingDurationMs, never who's in it
Zaisma.rooms.list({ region: "EU", labels: { Mode: "Classic" } }); // one region, or rooms with these labels
const room = await Zaisma.rooms.quickJoin();  // the linked room, else the room with space this player's ping is fastest to, else a new one
Zaisma.joinRoom({ isListed: true });          // a new room others find in room lists (by default only its code and link reach it)
Zaisma.joinRoom({ name: "Ana's castle", labels: { Mode: "Classic", Map: "Docks" } });  // name and label a new room
await Zaisma.checkChat(typed);               // { isAllowed, reason, message, hasSwearing, text }: Zaisma's chat check
```

A room opens close to its first player. Before `quickJoin` picks a room, the player's game measures a ping to each part of Zaisma's network that has rooms (three small requests each, once a session) and takes the fastest room with space; among rooms about as fast, the player's country and then the busiest. `Zaisma.rooms.list()` gives the same number on each room, `expectedPingDurationMs`, for a server browser's ping column (null for a room that just opened).

Rooms can have a name and up to 4 labels (like Mode and Map), set by your game server with `room.setInfo({ name, labels })`, by the room's first player with the relay, or when the room is made. Names and labels players type are fine; on zaisma.com they show only if they pass Zaisma's text filter (no links, handles, emails, phone numbers or contact apps; no slurs or sexual words), and players can report them. Inside your game they're yours to look after, under the content rules.

On the game server, `room.setListed(false)` hides a room (its code and links still work) and `room.setOpen(false)` closes it to new players once a match starts; players who were in it can still come back. With the relay, the room's first player can do the same from the game (`room.setListed`, `room.setOpen`, `room.setInfo`). In the dashboard, a game lists its rooms on the page and in the game, only in the game, or nowhere.

Join on the game page is an ordinary room link, so the game decides what comes first:

- **Straight in:** call `joinRoom()` or `quickJoin()` as the first thing the game does, and load your world while it answers (await the join only where you need the room); both follow a link to a Zaisma room; on your own servers, join with `joinRoom({ serverUrl: Zaisma.rooms.linkedServerUrl, roomCode: Zaisma.rooms.linkedRoomCode })`, since only `joinRoom({ serverUrl })` follows a link that names a server.
- **A menu or character customizer first:** check `Zaisma.rooms.linkedRoomCode`, show your screen, then join with what the player picked: `joinRoom({ joinData: { character: "knight" } })` hands it to your game server's `canJoin` and `onJoin` (plain JSON, up to 4 KB; it comes from the player's browser, so check it like any message). If the room filled up meanwhile, `joinRoom` fails with `error.code === "room_full"` and `quickJoin` finds another.
- **Your own lobby:** list rooms only in the game and draw them yourself from `Zaisma.rooms.list()`.

A game that joins a room code of its own while the player's link names a room it never tried didn't use the link: the player lands apart from the friend they came for. Zaisma counts it with the game's joins that didn't land, as `link_not_used` (the dashboard's Room reliability).

#### Lobbies and matches

A room can make a room for some of its players and send them there, like a lobby starting a match:

```ts
const roomCode = room.reserve({ playerIds: [a.id, b.id], setupData: { map: "Docks", teams } });  // in your game server
```

```js
room.on("move", (move) => { room.leave(); move.join(); });  // in the game: go to the new room
```

The new room runs the same game server, and its `setup(setupData)` gets your setup data, so it can start the match already set up (players can read it but can't change it; up to 4 KB). It's ready before anyone hears its code, only the players named can join it (it's a closed room, until your server opens it), and it's hidden from room lists unless you pass `isListed: true` (with a `name` and `labels` if you like). To send players to a room that's already running instead, like the next area of an open world, use `room.moveTo(roomCode, { playerIds, joinData })`: the other room's `canJoin` decides, and `onMoved(state, moveResult, room)` hears `{ roomCode, movedPlayers, refusals }`. A room can reserve up to 20 rooms a minute. See `examples/four-in-a-row`: its "Find an opponent" waits in a lobby room until there's someone to play.

**Joining a friend without a reload.** When a player who is already playing picks another room of your game on Zaisma's page (a friend's Join, an invite), Zaisma asks the running game first. A room that handles moves takes it in place: `"move"` comes with `move.isAskedByPlayer` true (follow it unless your game can't leave now), or, without a `"move"` listener, a room listening for `"moved"` follows by itself. Otherwise, or when the player switches between playing and watching, the page reloads the game into the new room.

A griefed world or a bad update can be undone: `server.restoreKeptRoom(roomCode, { restoreToAt })` puts a kept room's world back as it was at any minute in the last 30 days, by your game's own rule of who may, and `server.undoKeptRoomRestore` undoes it for 30 days; `server.listKeptRoomRestores(roomCode)` gives a restore screen what it draws from. Players drop for a second or two and reconnect, and `onRestored` hears `restoreInfo.keptRoomRestore`, so your game tells them its own way. Your AI does the same through the API and MCP (`restore_kept_room`, `restore_every_kept_room`), and a deleted world comes back with `bring_back_kept_room` for about 28 days. See `docs/DEVELOPER-API.md`, Kept rooms.

**One room at a time.** A player sits in one of your game's rooms at a time, as on Steam: when they join another room, their seat in the first closes with "Joined from somewhere else" and your game server's `onLeave` runs there with reason `"left"`. Moving a player (`room.moveTo`, `room.reserve`) and watching (`isSpectator`) never close a seat. A game that keeps players in more than one room, like a hangout hub beside its matches, raises `maximumRoomCountPerPlayer` (up to 10): a join past it closes the oldest seat. "Playing now" counts each player once.

**Kept rooms** are for worlds that last, like a survival server: a kept room doesn't end when everyone leaves, but sleeps with its state saved, costs nothing while it sleeps, and wakes as it was when someone joins, a day or a month later.

```ts
room.setKept(true);  // in your game server, like in setup or when players build their first base
```

A listed kept room stays on the game page's Rooms tab with nobody in it, like a server waiting for players (`Zaisma.rooms.list` says `isKept`). A world waking from its sleep runs `onRestored` with `restoreInfo.lostDurationSec` 0 and `restoreInfo.savedAt`, so you can grow crops for the time that passed, and it wakes on the game's live version, with `restoreInfo.savedVersionId` saying which one saved it. `room.end()` ends it for good, and `room.setKept(false)` makes it an ordinary room again. Saved worlds count toward the game's storage with its database, on its hosting meter: at the 10 GB a game can have, new rooms can't be kept until you make room, but kept rooms keep saving. List and delete them with `list_kept_rooms` and `delete_kept_room`, or `zaisma kept-rooms`. A room made with `room.reserve({ ..., isKept: true })` starts kept. On your own server the Node runner keeps them in `--room-state-file`.

`room.roomCode` tells the game server which room it's in, so a game with one shared world can keep only that room and turn players away from any other code, even from a changed page:

```ts
canJoin(state, player, room) { return room.roomCode === "WRLD22" || { refusalMessage: "Join the main world." }; },
onJoin(state, player, room) { room.setKept(true); },
```

Playing alone needs no room, so don't make one until others can join: time in a room counts toward hosting even with one player.

**Hosting.** Everything a game runs on Zaisma's servers (its rooms' awake time, connections and messages, its game server's CPU and starts, data Zaisma's relay sends its players, its database, and requests and schedule runs to its game server) counts on one meter, and every game gets a free allowance each month (UTC): 8 friends playing a real-time game every night use about a third of it, and it covers about 1,300 player-hours of an 8-player real-time game. Your dashboard and `get_stats` show it as a percentage, with what used it. Past it, a game keeps going only when its developer has added hosting credit and given it a monthly budget (`monthly_budget_cents`; see "Hosting and credit" in [docs/DEVELOPER-API.md](docs/DEVELOPER-API.md)). Otherwise its hosting pauses until the month resets: no new rooms open (joining fails with `error.code === "hosting_paused"`), no new relayed connections or requests start, and matches already running get an hour to finish (`room.endsAt`, the game server's `onEnding`, the SDK's `ending` event). Game files, saves, sign-in, publishing and spectators are never on the meter, and your own servers never are.

#### Spectators

A game server that turns watching on lets people watch a match without playing, like a tournament's crowd or friends waiting for the next round:

```ts
export default {
  maximumSpectatorCount: 20,   // up to 100; leave it out, or 0, and nobody can watch
  onSpectatorJoin(state, spectator, room) { room.send(spectator.id, { type: "snapshot", state }); },  // catch them up
  onSpectatorLeave(state, spectator, room) {},
  onTick(state, tickDurationSec, room) {
    room.broadcast({ type: "positions", positions: state.positions });                       // players and spectators
    room.broadcast({ type: "hands", hands: state.hands }, { audience: "players" });          // never the spectators
    room.broadcast({ type: "commentary", text: state.commentary }, { audience: "spectators" });
  },
};
```

```js
const room = await Zaisma.joinRoom({ isSpectator: Zaisma.rooms.isLinkedAsSpectator });  // in the game
room.isSpectator;    // watching: room.send and room.sendBytes throw error.code "spectator_cannot_send"
room.spectatorCount; // how many watch; the "settings" event says when it changes
```

A spectator gets everything the room sends everyone (`audience` picks who: `"everyone"`, the default, `"players"` or `"spectators"`, for `room.broadcast` and `room.broadcastBytes`), and `room.send(spectator.id, ...)` reaches one. They send nothing, so they can't bother players or dodge the room's limits; they're never in `room.players`, don't count toward `maximumPlayerCount` or "playing now", are never idle or away, and are free: watching isn't player time. `room.spectators` lists them, `joinInfo.isSpectator` tells `canJoin` a watcher is asking, and `room.kick` works on them too. A closed or full room can still be watched (watching a match under way is the point); a room with nobody playing can't (`room_not_running`), one whose audience is full answers `spectators_full`, and a player already playing in the room answers `already_playing`. When the last player leaves, the spectators are told the match ended.

On zaisma.com, Watch shows beside Join (friends playing, the Players plate, the Rooms tab) for games that take spectators, with the same rules as Join, and opens the game with `Zaisma.rooms.isLinkedAsSpectator` true. A `joinRoom()` that doesn't say `isSpectator` follows the link: a Watch link joins watching, any other link playing. The Rooms tab and the Players plate say how many are watching, never who.

#### Players who walk away

Players who walk away stop holding seats and running matches, in every game, with no code:

- **Lost connections** (a closed laptop, lost signal): the SDK pings the room every 25 seconds without waking it, and a connection that stops answering is dropped about a minute later (within seconds in a real-time room). The SDK says goodbye as the page closes, so most players leave at once.
- **Idle:** after 10 minutes without input the SDK asks "Still there?" with a small plate at the top of the game for 30 seconds; no answer, and the player walks away. Rooms check for themselves too: a game that sends nothing at all for a minute past that counts as idle.
- **Hidden:** in a real-time room (one with `ticksPerSec`), a game hidden for 2 minutes counts as away.

A connection that drops comes back with nothing lost: the SDK notices within a second in a real-time room, reconnects, and what either side sent reliably meanwhile goes again, in order. A drop under 3 seconds never reaches your game server or the other players. Past that, the player stays in the match, as away with reason `lost`, for 30 seconds from the drop while the SDK reconnects: `onAway` runs if your game server has one, every player's game sees `awayReason: "lost"` for them in `room.players`, and if they're back in time, `onBack` runs and they carry on where they were. Freeze their character meanwhile (in `onTick`, skip players whose `room.awayReason(playerId)` is `"lost"`), or do nothing and they stand still.

A player who walks away, or whose connection stays lost, leaves the match (`onLeave` with `leaveInfo.reason`) and the room holds their seat for 5 minutes: they come straight back to it with any input, or by reconnecting, and `onJoin` gets `joinInfo.isReturning`. Held seats count toward `maximumPlayerCount`, but players who walked away don't count as playing now or toward how full a room looks, and a room where everyone's away stops ticking. Once the seat runs out, the SDK offers their old room again if it has space. Zaisma never covers your game or sends anyone away from it for being idle.

When Zaisma updates its rooms, a real-time match carries on from the instant it stood at: the room saves itself, restarts on the new code, and its players' games pick up where they were within about a second, with nothing either side sent lost and nothing for your game server to do. A restart nobody planned (Cloudflare moving a room without warning, your own server stopping) brings the match back where it was at its last save, and its players reconnect into it: the room saves its state about every second (or every `stateSaveIntervalSec`, 1 to 60) and as each player joins, and `onRestored(state, restoreInfo, room)` runs once with `restoreInfo.lostDurationSec`, the seconds of play lost, so you can resync clocks or tell your players. Turn-based rooms save after every move, so they lose nothing. Publishing with `match_update_mode: "now"` moves every live match to the new version the same way, within seconds; your game server can hold it until the end of a round with `onVersionUpdate` ([Updates](docs/DEVELOPER-API.md#updates)). A room that never ends (a kept world, a lobby) hears of a `next_match` version with `onVersionAvailable`, within about a minute, and moves to it at a break of its own with `room.applyVersionUpdate()`. After a switch that reloads it, a game knows why: `Zaisma.page.reloadReason` is `"version_update"` (or `"player"` for the player's own reload, `null` on a first load), and `Zaisma.page.previousRoomCodes` lists the rooms it was in, to join each again.

Your game server picks what happens:

```ts
export default {
  idleCheck: "server",       // who checks: "server" (the default), "client" (each player's game decides), or "off"
  idleTimeoutSec: 300,       // seconds without input before "Still there?" (default 600)
  seatHoldDurationSec: 120,  // seconds a seat stays held (default 300, up to 1800; 0 for none)
  reconnectTimeoutSec: 30,   // seconds a player whose connection dropped stays in the match (default 30, up to 300; 0 to take them out at once)
  maximumRoomCountPerPlayer: 1,  // rooms of your game one player sits in at once (default 1, up to 10; see "Lobbies and matches")
  maximumRoomCountPerCopy: 4,  // rooms that share one copy of your game server on Zaisma, and its 128 MB (default 4, down to 1; see "Over its memory")
  awayMode: "lobby",         // send players who walk away back to the room that made this one (room.reserve); "hold" is the default
  onAway(state, player, room, awayInfo) {},  // awayInfo.reason "idle", "hidden" or "lost"; for idle and hidden, the player stays and you kick, move or keep them
  onBack(state, player, room) {},          // a player onAway kept, or whose connection dropped, came back: send them the full state
  stateSaveIntervalSec: 1,   // how often a real-time room saves its state, for a restart to come back with (1 to 60; left out, every second, less often for a big state)
  onRestored(state, restoreInfo, room) {}, // the room restarted with its saved state: restoreInfo.savedAt, lostDurationSec, savedVersionId and restartReason
  onVersionUpdate(state, versionUpdate, room) {}, // a version published "now" is coming (one published "at_once" switches in a moment): call room.applyVersionUpdate() at a good moment, or it switches at versionUpdate.appliesAt
  onVersionAvailable(state, versionAvailable, room) {}, // a version published "next_match" is live while this match runs on: room.applyVersionUpdate() moves to it, for a room that never ends
  onPurchase(state, player, room, purchase) {}, // with purchase_delivery "game_server": a purchase to hand over, once; a throw tries again at the player's next join
  onRefund(state, player, room, purchase) {},   // a purchase handed over before was refunded or charged back: take back what you decide
};
```

In the game, all of it is optional:

```js
room.on("connectionStatus", (connectionStatus) => {});        // the socket: "connecting", "open", "reconnecting" or "closed"
room.on("away", ({ awayReason, seatHoldDurationSec }) => {}); // awayReason: "idle" or "hidden" (also room.awayReason); the seat is held that long
room.on("idle", ({ idleStatus }) => {});      // ask "Still there?" your way: "asking", then "answered" or "timed_out"
room.on("back", (back) => back.rejoin());     // back: isSeatHeld true, already in; false, the seat ran out and listening turns off rejoining by itself
room.on("players", (players) => {});          // each player's awayReason: "lost" while their connection dropped, "idle" or "hidden" if onAway kept them, else null
Zaisma.joinRoom({ idleCheckEnabled: false }); // no "Still there?" in this game (where idleCheck is "client", as with the relay, the room follows this)
```

Every number behind this (pings, timeouts, reconnecting, held seats, message limits, close codes) is in [Room connections](docs/DEVELOPER-API.md#room-connections).

Your own clients follow the same protocol: send the text `ping` every 30 seconds or so (the room answers `pong`), `{"type":"idle"}`, `{"type":"hidden"}` and `{"type":"shown"}` as they happen, and `{"type":"back"}` when the player returns. Their hello carries `"protocolVersionNumber":1`. A hello for a room Zaisma named to the player (a room link, the rooms list, a friend's Join) may carry `"isStrictJoin":true`: the room is joined or answers `room_not_running`, and a new room is never opened under that code. Errors from the room are `{"type":"error","code":"room_full","message":"This room is full."}`, with codes in lowercase snake_case, one of: `rented_share_used`, `room_full`, `room_closed`, `ended`, `too_big`, `too_fast`, `bad_message`, `bad_pass`, `bad_player_token`, `no_hello`, `not_allowed`, `game_unavailable`, `busy`, `kept_out`, `refused`, `room_not_running`, `hosting_paused`, `account_needed`, `game_not_open_to_player`, `blocked_player_here`, `other_version`, `spectators_full`, `spectator_cannot_send`, `already_playing`, `bad_origin`, `send_queue_full`, `chat_not_here`, `voice_not_here`, `chat_not_allowed`, `chat_empty`, `chat_too_long` or `chat_too_fast`. The SDK's types explain each one (`RoomErrorCode`); codes only grow within v1.

#### Requests to your game server

Not everything needs a room. A game's own game server can also answer plain requests from the game, for a leaderboard, a shop or a daily reward, in single-player games too. Give it `onRequest`, and the game calls it with `Zaisma.server.request`:

```js
// zaisma-server/index.js (or zaisma-server.js)
export default {
  async onRequest(player, request, server) {
    await server.database.query("CREATE TABLE IF NOT EXISTS rewards (player_id TEXT PRIMARY KEY, claimed_date TEXT NOT NULL)");
    if (request.type === "claimDailyReward") {
      const today = new Date().toISOString().slice(0, 10);
      const [claimed] = await server.database.query("INSERT INTO rewards VALUES (?, ?) ON CONFLICT (player_id) DO UPDATE SET claimed_date = excluded.claimed_date WHERE claimed_date < excluded.claimed_date RETURNING player_id", [player.id, today]);
      return { isClaimed: Boolean(claimed) };
    }
    return { error: "unknown request" };
  },
};

// In the game:
const { isClaimed } = await Zaisma.server.request({ type: "claimDailyReward" });
```

- **`onRequest(player, request, server)`** answers what the game gets back: plain JSON, up to 1 MB, within 10 seconds. `player` is who sent it, from their player pass, so a player can't claim someone else's reward. `request` is the game's plain JSON, up to 16 KB, from the player's browser, so check it like any message and say what it's for in its `type`. There's no room and no state: what lasts goes in `server.database`, the same game database the game's rooms use.
- **Rooms or not:** a game server with only `onRequest` needs no `setup()` and runs no rooms; one with both does both. Requests work whatever the game's multiplayer setting, as long as its live version has the game server in its `zaisma-server/` folder or `zaisma-server.js`, run in the same sealed sandbox as its rooms.
- **Errors:** the game gets an `error.code`, one of: `rented_share_used`, `bad_request`, `too_big`, `bad_pass`, `bad_player_token`, `account_needed`, `game_not_open_to_player`, `game_unavailable`, `no_request_handler`, `game_server_error`, `hosting_paused`, `slow_down`, `bad_origin` or `busy`. `no_request_handler` means no `onRequest`; `game_server_error` means it threw, answered something that isn't plain JSON or over 1 MB, or took over 10 seconds (you see why with your game server's errors in the dashboard and `get_stats`, with the file and line); `slow_down` means over about 120 a minute from one address; `hosting_paused` answers HTTP 403. The pass's own are `account_needed` and `bad_pass`; `bad_player_token` is your own server's, for a game played off Zaisma (below). A game server that keeps running on too long (a loop that never ends) is paused for a few minutes.
- **Part of the game's hosting on Zaisma.** Each request, webhook event and schedule run counts on the game's hosting meter, and so does its CPU past the first 10 ms (see "Hosting" above). While the game's hosting is paused, requests answer `hosting_paused`. Your dashboard and `get_stats` show the month's count.
- **On your own server** the Node runner answers the same requests at `POST /v1/requests/<game>` on its port, with `server.database` its local SQLite file: `Zaisma.server.request(request, { serverUrl: "https://play.example.com" })`. Any server can answer them the same way: the body is `{ pass, request }` as JSON (sent as `text/plain`, so browsers need no preflight), and the answer `{ answer }` or `{ error: { code, message } }`.

#### Schedules

A game's own game server can also run by itself, for a daily reset, a weekly leaderboard or a persistent world's turns. List its `schedules`, each a name and a cron, and `onSchedule` runs at each:

```js
// zaisma-server/index.js (or zaisma-server.js)
export default {
  schedules: [
    { name: "daily-reset", cron: "0 0 * * *" },    // every midnight, UTC
    { name: "world-turn", cron: "*/15 * * * *" },  // every 15 minutes
  ],
  async onSchedule(run, server) {
    if (run.name === "daily-reset") {
      // Safe to run twice: it only resets what's older than this run.
      await server.database.query("DELETE FROM daily_scores WHERE scored_at < ?", [run.scheduledAt]);
    }
    if (run.name === "world-turn") await server.database.query("UPDATE crops SET growth = min(growth + 1, 10)");
  },
};
```

- **`cron`** is the usual five fields, minute hour day-of-month month day-of-week, always in UTC: numbers, `*`, ranges (`1-5`), steps (`*/15`) and lists (`1,15`). `"0 4 * * 1"` is Mondays at 04:00. So a schedule runs at most once a minute; anything faster belongs in a room's `onTick`. A cron that doesn't read stops the game server starting, and says why.
- **`onSchedule(run, server)`** gets `run.name`, `run.cron` (the cron with spaces tidied: trimmed, one space between fields) and `run.scheduledAt`, the minute it was due (an ISO time). There's no room, no player and no state: what lasts goes in `server.database`, the same game database the game's rooms and requests use. It has 30 seconds. A run can rarely come late or twice (after a restart), so make it safe to repeat, like a reset that checks `run.scheduledAt`.
- **Up to 10 schedules on Zaisma.** Each run counts as a request on the game's hosting meter, and a paused game's schedules don't run. They run with the live version's game server, whatever the multiplayer setting, within a minute of it going live; a version without them stops them, and so does a game taken down. A game server with only schedules needs no `setup()` and runs no rooms. Your dashboard and `get_stats` show each schedule with its next and last run, the runs per day, and any errors with the schedule's name, file and line.
- **On your own server** the Node runner runs the same schedules at the same minutes while it's up, with `server.database` its local SQLite file, and prints a run's errors. A run due while it's down is missed.

#### Messages between rooms

A game server reaches the game's other live rooms with a room message: `room.sendToRoom(roomCode, message)` tells one room (answering `{ isDelivered }`), `room.sendToEveryRoom(message, { labels })` tells every other room with someone in it, or only those holding every label given (answering `{ roomCount }`), and `room.listRooms({ labels })` lists them, newest first. Outside rooms, `onRequest`, `onSchedule` and `onWebhook` get the same on `server`, plus `server.getRoom(roomCode)` (the room and who's in it), `server.kickFromRoom(roomCode, playerId, { message, keepOut })` and `server.endRoom(roomCode, message)`. The receiving room's `onRoomMessage(state, roomMessage, room)` decides what its players see; without it, every player's game hears the room's `roomMessage` event. `roomMessage.senderKind` says who sent it (`room`, `server` or `developer`), with `fromRoomCode` for a room. A message is plain JSON up to 16 KB; a room sends up to 20 a second and takes up to 100, and the whole game sends to every room up to 10 times a minute.

A party leaving one world for another, the same code in Zaisma's rooms and on your own server with the Node runner:

```js
export default {
  setup: () => ({ partiesComing: [] }),
  async onMessage(state, player, room, message) {
    if (message.kind !== "travel") return;
    const { isDelivered } = await room.sendToRoom(message.toRoomCode, { kind: "party_coming", leaderName: player.name });
    if (isDelivered) room.moveTo(message.toRoomCode, { playerIds: [player.id] });
  },
  onRoomMessage(state, roomMessage, room) {
    if (roomMessage.message.kind !== "party_coming") return;
    room.broadcast({ kind: "notice", text: `${roomMessage.message.leaderName}'s party is on its way from ${roomMessage.fromRoomCode}.` });
    return { ...state, partiesComing: [...state.partiesComing, roomMessage.fromRoomCode] };
  },
};
```

On Zaisma, the developer API and MCP reach the same rooms (`send_room_message`, `send_to_every_room` now or at a set time, `list_rooms`, `get_room`, `kick_player`, `end_room`), for the game's own moderation page or a live event: see "Reaching live rooms" in [`docs/DEVELOPER-API.md`](docs/DEVELOPER-API.md). On your own server the Node runner gives these calls among its own rooms, and Zaisma's API doesn't reach them.

#### Calling other servers, with secrets

A game's server can call your own server, a payment provider, Discord, GitHub or any other https API with plain `fetch()`, on the hosts you list for the game, and keep the tokens it needs as secrets:

```js
// zaisma-server/index.js: post each new top score to the game's Discord channel
export default {
  async onRequest(player, request, server) {
    if (request.type !== "score") return null;
    await fetch(server.secrets.DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: `${player.name} scored ${request.score}!` }),
    });
    return { isPosted: true };
  },
};
```

```sh
# the hosts it calls (or update_game with game_server_allowed_hosts), and the secret it uses
npx @zaisma/cli allowed-hosts <slug> discord.com
npx @zaisma/cli secrets set <slug> DISCORD_WEBHOOK_URL   # asks for the value; never shown again
```

- **Hosts:** `game_server_allowed_hosts`, up to 20 host names like `api.github.com`, or `"*.example.com"` for every name under example.com. Every call is https, never to an IP address or Zaisma's own domains, sends up to 5 MB and gets 10 seconds; redirects come back to your code rather than being followed, and a game makes up to about 600 calls a minute in each place. Live within a minute, with no approval by Zaisma; players don't see the list. A call to anything else throws an `OutsideCallError` with a `code` (like `host_not_allowed`) and a `fix`, and `get_stats` shows every refused call with your other errors, whether or not your code catches it.
- **Secrets:** names like `DISCORD_WEBHOOK_URL` (capitals, digits and underscores) with up to 8 KB of text, up to 50 a game, set with `set_secret`, the API or the upload command and never shown again, to anyone. Your game server reads them as `server.secrets` in `onRequest` and `onSchedule` and `room.secrets` in rooms; running rooms get a new value within a minute. Since your code reads them, anyone who can publish the game's code can use them. Never put a secret in the game's own files: players can read those.
- **On your own server** the Node runner calls out freely, and `server.secrets` is its environment variables, so the same code runs with `DISCORD_WEBHOOK_URL=… npx @zaisma/game-server …`.

#### Achievements

What a player achieves in your game stays on their Zaisma profile, your game beside it. Declare each with `set_achievement`: a name, a title, a description and its own picture. Then award it when the player earns it:

```ts
onMessage(state, player, room, message) {
  if (message.type === "boss_down") room.awardAchievement(player.id, "dragon_slayer").catch(() => {});
  return state;
},
```

- **Nothing to draw:** Zaisma's card shows over the player's game with its sound by itself. One that at most 10% of your players have is rare, counted by Zaisma, and gets a longer card and its own sound.
- **Safe to repeat:** awarding one the player has changes nothing, shows nothing and answers `isAlreadyEarned: true`.
- **Only accounts keep them:** for a guest (`player.kind` isn't `"account"`) it rejects with an `AchievementError` whose `code` is `account_needed`; other codes are `no_achievement`, `bad_player_id`, `slow_down` and `unavailable`. Check `error.name` and `error.code`, not `instanceof`. `canJoin`, `stateView` and `onChat` can't award.
- `server.awardAchievement(playerId, achievementName)` does the same outside a room, in `onRequest`, `onSchedule` and `onWebhook`.
- **On your own server** the Node runner awards through the developer API with the same key as `ZAISMA_KEY`; without one, an award rejects with `unavailable`.
- **A game with no server** awards from its page: `Zaisma.achievements.award(achievementName)` works only for one you set `page_awards_enabled` for, since anyone can call the page's code by hand. `Zaisma.achievements.list()` gives them all, with which ones the player has, for a list in your game.

#### Avatar items players earn

A player can earn an avatar item in your game and wear it on their avatar in every game on Zaisma, your game credited beside it ("from Frostbound"). Declare each with `set_avatar_item`: a name, a label, and one of the starter wardrobe's parts in your colours. Then grant it when the player earns it:

```ts
onMessage(state, player, room, message) {
  if (message.type === "boss_down") {
    room.grantAvatarItem(player.id, "dragon_slayer_cape").then(
      ({ avatarItem, isAlreadyOwned }) => { if (!isAlreadyOwned) room.send(player.id, { type: "earned", label: avatarItem.label }); },
      (error) => { if (error.name === "AvatarItemError" && error.code === "account_needed") room.send(player.id, { type: "sign_in_to_keep" }); },
    );
  }
  return state;
},
```

- **Safe to repeat:** granting one the player owns already changes nothing and answers `isAlreadyOwned: true`.
- **Only accounts own:** nothing of a guest is kept, so for a guest (`player.kind` isn't `"account"`) it rejects with an `AvatarItemError` whose `code` is `account_needed`. The game's page shows what they earned with `Zaisma.avatarItems.showEarned({ label })`, which offers signing in; grant again once they have.
- **Only your own:** a game grants only its own items, by name; other codes are `no_avatar_item`, `bad_player_id`, `slow_down` and `unavailable`. Check `error.name` and `error.code`, not `instanceof`. `canJoin`, `stateView` and `onChat` can't grant.
- `server.grantAvatarItem(playerId, itemName)` does the same outside a room, in `onRequest`, `onSchedule` and `onWebhook`.
- **On your own server** the Node runner grants through the developer API: start it with an API key with `purchase_access` `write` for the game as `ZAISMA_KEY` (or `zaismaKey`), the same key `onPurchase` uses. Without one, a grant rejects with `unavailable`. Any server of yours can also call `grant_avatar_item` itself.
- **From the game's page:** `Zaisma.avatarItems.grant(itemName)` works only for an item you set `page_grants_enabled` for, since anyone can call the page's code by hand. Keep it for items that are fine for anyone to have.

#### Play it on your own computer

Before you upload, play your multiplayer game on your own computer, with no Zaisma account, key or internet, and no change to its code. In your game's folder (the one with `index.html` at the top):

```sh
npx @zaisma/cli play-locally
```

npx runs the newest bench each time it starts, and the bench asks npm whether a newer one is out: if one is, it says so in one line, run it again to use it, or, where your project or computer installed an older one, the `npm install` that moves it up. Offline, or on the latest, it says nothing and never waits.

Your game opens in the browser on a test bench. Each player plays on Zaisma's own game page, drawn by Zaisma's own code, with its bar, sheets and cards, and the bench answers what the page asks Zaisma. Above it sits the bench's dev bar. Its game server runs beside it (`zaisma-server/index.js` or `zaisma-server.js` in the folder, as uploads find it, else the relay), and `Zaisma.joinRoom()` reaches it there. **Record a clip** records the game as it plays from the moment you press it, up to 6 seconds, silent and fitted inside the share card, plays it back and sends it to Zaisma as the game's clip (Send to Zaisma, with `ZAISMA_KEY` set) or names the `zaisma clip` command; it records the game's largest canvas, in Chrome, Edge or Safari. **Add a player** in the dev bar brings a new player into the room you're in: in a new tab, so two tabs play together, in a new tab as a blind player ("Blind players" below), or on a phone from its QR code. Every new player is a guest. Signing in or making an account (from the game, or the page's sign-in and buy sheets) goes to the bench's players: pick one, make a new one with a name, an age band and a social mode, with Zaisma's own limits, or press Quick player. Each player's details set their profile, friends and blocks, grant or take away the game's items, and refund their purchases; the dev bar's player menu switches a tab to another player or signs it out. Passes are real, signed with a key the bench makes on its first run and checked by your game server exactly as Zaisma's are, and carry who each player chats with as Zaisma's do. Blocks, mutes and reports also happen on the game page as players do them. A buy (`Zaisma.items.buy`) opens Zaisma's own buy sheet with a test card that's never charged: the item is granted, with a receipt your game server can check. Accounts' cloud saves are kept per account. A change to a game file reloads the game; a change to the game server starts it again, with its rooms as they were.

| Flag | What it does |
| --- | --- |
| `[folder]` | The game's folder; this one unless given |
| `--port <port>` | The first of four ports: the bench, the game's site, the stand-in rooms and your game server take it and the next three. Given, all four must be free, or the bench stops and names what holds each; left out, it takes the first four free from `4800` (then `4810`, `4820`, …) and says which |
| `--game <slug>` | The game's slug, the folder's name unless given (`zaisma` for `dist/zaisma`: the bench says which it took as it starts); with `ZAISMA_KEY` set to a key for it, each start brings in the game's items from Zaisma, the ones its code buys (the bench makes none up; offline it keeps the last ones) |
| `--on-network` | Let a phone on the same Wi-Fi open the bench too: it prints the address and a QR code. There the bench speaks HTTPS with a certificate it signs itself, so the phone says the connection isn't private: continue to the site. On this computer it stays `http://localhost`. The camera beside the game works either way: the bench asks the browser for it as zaisma.com does, the game's frame never gets it, and the tracker's files are fetched from Zaisma the first time |
| `--post-quantum` | Sign the bench's passes and receipts with ML-DSA-65, to try a server of your own against them; needs Node 24.7 or newer |
| `--no-open` | Don't open the bench in the browser |
| `--json` | Print `{ bench_url, game_site_url, rooms_url, network_url, game_slug, is_game_slug_from_folder, bench_folder }` once it's listening |
| `--bot-player-count <count>` | `npx @zaisma/cli play-locally` only: a bot match in place of the bench in a browser. The game is opened as this many players (1 to 16) in the Chrome on this computer with nobody at the keys, each a real player to the room, played by a bot where the game gives its player to one ([`@zaisma/bots`](https://www.npmjs.com/package/@zaisma/bots), "Bot matches"); it then stops and says what each saw, ending `PASS` or `FAIL` |
| `--shown-player-count <count>` | With `--bot-player-count`: how many of the players are drawn, `0` to all of them; 1 unless given. The rest play blind ("Blind players" below) |
| `--match-duration-sec <seconds>` | With `--bot-player-count`: how long they play, 5 to 600; 60 unless given |

Before publishing, `npx @zaisma/cli try-online` plays a full room of bots on this bench, each on a connection players have, and says how it felt to each and what to do about what didn't feel smooth ([the developer API](docs/DEVELOPER-API.md#try-online-play-before-publishing)).

A phone joins the bench's screen as a remote, a controller or a camera (Add a phone, motion's setup, and `window.zaismaPhoneLink`) through zaisma.com's own phone link, with or without `--on-network`: the phone opens zaisma.com, so it works on any phone, iPhone's motion sensors included, on any network. The bench passes its screen's calls to the link on to Zaisma, and the two devices then talk to each other directly, over the same Wi-Fi or through Zaisma's relay. No game file leaves your computer. Offline, Add a phone answers `zaisma_unreachable`.

#### Blind players

A blind player plays with nothing drawn. Their game runs as any player's does, at 60 steps a second: it moves, sends, answers and is corrected the same, the others see it the same, and no game changes a line for it. What's left out is the drawing, most of what another player costs your graphics card and much of what they cost the rest of your computer.

- **Add one:** Add a player, then the blind tab; `POST /bench/api/open-players` with `{ is_blind: true }`, its `url` opened like any other; or a bot match, which draws one player and blinds the rest.
- **Show or blind anyone, at any moment:** the Blind button on their dev bar, Show on a blind player's page, or `PATCH /bench/api/open-players/<player_number>` with `{ is_blind }`. The game plays on through it, and a shown player's picture is up within a second or two.
- **Use one** for every player whose screen you aren't looking at: joining, moving, hitting, scoring, leaving, coming back, bad connections, full rooms, the game server's CPU and memory. Draw the one you look at.
- **What a blind player can't tell you:** how anything looks, how fast the game draws (their frame times say nothing about a player's device), and what goes wrong only because a real player's game takes time to load and draw. Look at those with a drawn player, and play once with everyone drawn before a big release.
- **How many fit:** your memory decides. Each blind player still holds the whole game, about 1.4 GB in a large 3D one like Splinterfleet, so four play well on a 24 GB computer and eight only when little else is open. When a computer runs out, every player slows down and the test tells you nothing: close other apps or add fewer players.
- **What still runs for them:** the game's own code, its physics and its loading, work it does in its own web workers, and WebGPU compute. A picture the game builds a little at a time over many frames (a trail on the ground, say) may miss what happened while they were blind.

#### The bench's API, for your AI

Everything the dev bar and the Players panel do is a call of the bench's own API, so an AI working on your game can test it the same way: start the bench in the background (`npx @zaisma/cli play-locally --no-open --json` prints its addresses), set up players, open them in its browser to play and check its changes (a saved file reaches the running game: "The live look" below), and read the game server's output. It's JSON at `http://localhost:4800/bench/api`; errors are `{ error: { code, message, fix } }`, as in Zaisma's developer API, and players are named by their `player_id`, the ID games see.

| Call | What it does |
| --- | --- |
| `GET /bench/api` | The game, the bench's addresses, its players, the players open now with their rooms and conditions, the rooms and the game's items. `has_rooms` is `false` for a game whose game server runs no rooms (requests, schedules or webhooks alone, no `setup`), and `null` while it isn't running. Each room has how its game server's calls went: `call_count` (handler calls), `cpu_duration_ms`, `slowest_call_cpu_duration_ms` and its `slowest_call_handler_name`, `over_cpu_call_count` (calls past their 50 ms, or a real-time room's tick groups past theirs) and `stopped_count` (past 2 seconds), across its copies; `game_server_copy` is the copy running now, `{ copy_number, started_at, memory_size_bytes, peak_memory_size_bytes, maximum_memory_size_bytes, call_count, cpu_duration_ms, over_cpu_call_count, stopped_count, outside_rooms }` (`outside_rooms`: requests, schedules and webhooks; `peak_memory_size_bytes`: the most it held since the bench started, which Zaisma can't measure for you, so check it here before you upload; the game server's log warns once it passes 80% of its 128 MB), or `null` with no game server of the game's own. `room_reliability`: how playing in its rooms went since the game server started, counted as Zaisma counts a live game's (`get_stats`, "Room reliability" in `docs/DEVELOPER-API.md`): `reliability_pct`, `stay_count`, `troubled_stay_count`, `failed_join_count`, `refused_join_count`, `slow_join_count`, `drop_count`, `quick_comeback_count`, `slow_comeback_count` and `drop_not_resumed_count`; `null` with no game server; `game_server_parts`: your game server's CPU and memory by piece since it started, the most first, each `{ part_name, cpu_duration_ms, cpu_pct, memory_size_bytes }` (`game_own` is your own code). `zaisma upload` sends the split with the version, so the game's stats say what each piece costs live (`server_costs`) |
| `GET /bench/api/log` | What the bench and your game server said, the last 5,000 lines kept: `{ log_lines, new_lines_cursor, has_more_lines, missed_line_count }`. With no filter, the newest 200; `new_lines_cursor` (from the last answer) reads on from there, oldest first, so nothing is missed however much came since (`missed_line_count`: lines after it the bench no longer keeps); `search_text` keeps only the lines with it in them, in any case; `maximum_line_count` (1 to 1,000, 200 unless given); `has_more_lines` says to ask again from the new cursor |
| `POST /bench/api/restarts` | Your game server starting again as it does on Zaisma's rooms, `{ restart_kind }`: `copy`, a copy of it starting again (over its memory, after a while unused, or for Zaisma's own updates): the rooms and their players stay, what it kept in its own variables is gone, and each room carries on from its state (a real-time room's as of its last copy, taken every 5 seconds) with no `onRestored`; or `room`, its rooms starting again: each is saved, comes back through `onRestored`, and its players reconnect. Answers `{ restart_kind, room_count }` |
| `POST /bench/api/version-updates` | A version published as Zaisma publishes one, on the same files: `{ match_update_mode, is_reloading }`, `now` (the default: each room hears it's coming, `onVersionUpdate` may hold it, then the room saves, its players reconnect, reloading when `is_reloading`, and it carries on through `onRestored` with `savedVersionId`), `at_once` (the same, with no wait to hold) or `next_match` (`onVersionAvailable`). Answers `{ version_id, match_update_mode, is_reloading, room_count }` |
| `PATCH /bench/api/game` | The game's settings on the bench, `{ microphone_enabled }`, for this run: as on Zaisma, the game page asks a player for the microphone only when it's on. Each start brings it in from the game on Zaisma with `--game` and `ZAISMA_KEY`, and it's off otherwise; `GET /bench/api` says it |
| `POST /bench/api/room-messages` | A room message as the developer API sends one (`senderKind` `developer`): `{ message, room_code }` to one room, answering `{ is_delivered }`, or `{ message }` to every room with someone in it, answering `{ room_count }` |
| `GET, POST /bench/api/players` | List the players, or make one: `{ name, age_band, social_mode }`, each optional (the next example name, `18+` and Zaisma's starting social mode). `age_band` is `13-15`, `16-17` or `18+`; `social_mode` is `solo_focused`, `friends_focused` or `open_and_social`, which `13-15` can't be, as on Zaisma |
| `GET, PATCH, DELETE /bench/api/players/<player_id>` | One player (with their purchases), a change to their `name`, `age_band` or `social_mode`, or deleting them with their saves, items, purchases, friends and blocks |
| `PUT, DELETE /bench/api/players/<player_id>/friends/<player_id>` | Make two players friends, or not |
| `PUT, DELETE /bench/api/players/<player_id>/blocks/<player_id>` | Block a player, which ends a friendship, or unblock them |
| `POST /bench/api/players/<player_id>/items` | Grant one of the game's items, `{ item_name, item_count }`: a purchase the game gets as Zaisma would send it |
| `DELETE /bench/api/players/<player_id>/items/<item_name>` | Take a permanent item away |
| `GET /bench/api/players/<player_id>/purchases`, `POST .../purchases/<purchase_id>/refund` | A player's purchases, and refunding one, which the game gets as Zaisma's refund |
| `GET, POST /bench/api/open-players` | The players open now, each with `is_blind`, or open a new one, `{ player_id, room_code, is_blind }` (a guest without `player_id`; `is_blind` `true` for a blind player): its `url` is the dev page to open in a browser. A player opened here, or given a pass for a script, is a script's: "Still there?" stays off for them unless their game turns it on, and the log says when any player goes away idle |
| `PATCH /bench/api/open-players/<player_number>` | Blind an open player, `{ is_blind: true }`, or show them, `{ is_blind: false }`, while they play. It answers once their game has changed over: the player, with `is_picture_up` (`true` once a shown player's picture is drawn) |
| `PUT /bench/api/open-players/<player_number>` | Who an open player plays as, `{ player_id }`, or `{ player_id: null }` for a new guest |
| `PUT /bench/api/open-players/<player_number>/conditions` | That player's connection and device, real for your game server too, since they apply where the bench relays the player's room connection, both ways: `{ added_ping_duration_ms, jitter_duration_ms, maximum_bytes_per_sec, packet_loss_pct, device_speed_pct }`, each left out as with nothing set (`0`, `0`, `null` for no limit, `0` and `100`). Half the added ping goes each way; the jitter is the most each message's way varies by; a lost packet (up to 50%) is sent again, as on any WebSocket, so its message comes late and holds up the ones after it; `device_speed_pct` (5 to 100) is how fast their device runs the game, as a share of this computer: each frame and timer of the game takes as much longer, in that player's tab (not the game's own workers). A weak 4G is about `{ added_ping_duration_ms: 150, maximum_bytes_per_sec: 500000, device_speed_pct: 25 }`. It applies to the room connection alone, never to loading the game's files, so it can be set before the game loads |
| `POST /bench/api/open-players/<player_number>/drops` | That player loses their connection for `{ drop_duration_sec }` (1 to 600): nothing gets through either way, and new connections wait, until it ends; what was sent meanwhile arrives together after it, unless the game or the game server gave up on the connection first. Answers the player, with `drop_ends_at` |
| `POST /bench/api/open-players/<player_number>/moves` | That player picks Join on another room while playing, `{ room_code }`, as on the game page: a game that handles moves switches in place, any other reloads into the room. The tab takes it within a second. `room_code` is a room's code as the game page reads one (no O, 0, I or 1): any other is `bad_room_code` |
| `GET /bench/api/open-players/<player_number>/game` | The test hook: what that player's game holds in its own frame, read by its tab when asked: `{ player_number, page_url, local_storage, session_storage, indexed_db_names, console_lines }`. Storage is each key and its value (up to 500 keys, each value cut at 100,000 characters; `null` when the browser refuses it); `console_lines` are the game's last 500 `console.log`, `info`, `warn`, `error` and `debug` lines and its uncaught errors, oldest first, each `{ logged_at, level, text }` cut at 2,000 characters. `no_open_player` with no tab, `game_not_playing` before its game loads, `no_answer` after 10 seconds. Only the bench has it (`_zaisma/test-hook.js`, which it puts in the game's pages): Zaisma never serves it, and the frames stay apart as there, the game's answering only the bench's own page. It and the room's state below answer only on the computer the bench runs on (`not_this_computer` from anywhere else, `--on-network` included) |
| `GET /bench/api/rooms/<room_code>` | The test hook: a room as its game server holds it now: `{ room_code, player_ids, spectator_count, players, is_ended, state, is_state_readable }`. `players` are the game server's (`player_id`, `name`, `player_kind`) and `state` its `state` as JSON; both `null` (and `is_state_readable` false) for a game with no game server of its own, or a state that isn't plain JSON. `no_room` for a room that isn't open. To move a character or press a key in a player's game, drive that player's tab with a browser tool (Playwright, Puppeteer, agent-browser): its clicks and keys reach the game's frame as a real player's do |
| `POST /bench/api/open-players/<player_number>/pass` | That player's pass, as the game gets one, with `rooms_url` and `game_site_url`: a script joins a room at `<rooms_url as ws>/v1/rooms/<game>/<room code>` with `Origin: <game_site_url>` and sends `{ type: "hello", protocolVersionNumber: 1, pass }`, to test the game server without a browser |
| `POST /bench/api/clips` | Record a clip of the game as it plays now, for its shared links (`npx @zaisma/cli clip` sends it): `{ player_number, duration_sec }`, each optional (the open player last heard from, and 6; at least 2). That tab records its game's largest canvas, so keep it in front with the game playing; it answers once it's recorded, `{ clip_file, still_file, clip_url, width_px, height_px, duration_ms, size_bytes, can_send, send_command }`, the MP4 and its first frame in the bench's folder. `no_open_player` with no tab open, `player_is_blind` for a blind player, who has no picture to record, `game_not_playing` before Play is pressed, `no_canvas` for a game with no canvas, `recording_unsupported` in a browser with no H.264 encoder (Firefox) |
| `GET /bench/api/live` | The live look: `{ open_page_count, engine_page_count, pointed_thing, pointed_at, changes }`. `changes` are the latest 50 things a saved file did in the running game, oldest first, each `{ changed_at, change_kind, maker_name, reason, file_path, message }`: `swapped` (it changed in place: a maker's things with `reason` `code` or `file`, or a stylesheet with `reason` `style` and its `file_path`), `failed` (the thing was kept as it was; `message` is the error), `rules_built` (the game's rules in Rust were built again from their source; a build that failed is a `failed` with `reason` `rules` and the compiler's own words, and the rules a running game then took are a `swapped` with `reason` `rules`, whose `message` names what started fresh), `reloaded` (nothing in the game makes itself from `file_path`, so the game reloaded) or `stepped_back`. `pointed_thing` is what was last Alt+clicked in the game, `{ thing_kind, maker_name, source_url, source_path, file_urls, file_paths, given, object_names, position_m, hit_position_m, distance_m }`: `thing_kind` is `world` or `interface`, `source_path` the maker's file in the game's folder, `given` what that one thing was placed with; null until something is pointed at |
| `POST /bench/api/live/pictures` | Pictures of what a maker made, taken by the running game: `{ maker_name, side_count, size_px, is_alone }`, all but the name optional (4 sides of 0 to 8, in the order front, right, back, left, above, front_right, back_left, below; 512 pixels of 64 to 2048; alone, with the world hidden). Answers `{ maker_name, pictures: [{ side_name, picture_file }] }`: `as_played` first (the game's own view), then each side, as PNG files in the bench's folder. `no_open_game` with no game open, `no_engine` for a game not drawn by `@zaisma/engine`, `player_is_blind` when every open player is blind, `target_needed` when that maker has no thing in the game now, `no_answer` when the tab didn't answer in 10 seconds |
| `GET /bench/api/live/measurements` | The running game's numbers, as `engine.measure()` answers them: the frame's draws, triangles and times, the frame ledger (what each piece and the game's own code cost a frame: time, draws, graphics memory and download), what each maker, file and piece put in the world, the makers and the problems of makers whose last change failed |
| `POST /bench/api/live/steps-back` | Puts back what the last live change replaced, as Alt+Z does in the game: `{ step }`, `{ maker_name, reason, holder_count }` or null with nothing to step back from |

Changes to a player reach the game with their next pass: the next time they join a room. An open player's own page, `/p/<player_number>/g/<game>`, opened in a tab of its own goes to their dev page, which presses Play, into the room when it has `?room=<room code>`: the `url` the API answers (`/?player=<player_number>`, with `&room=<room code>`) does the same.

The game server is held to what a copy of it has on Zaisma's rooms (`GAME_SERVER_LIMITS`), so one that fails there fails here first, with the same line in its output: it loads only its own files (an import of a Node module, or of a package left unbundled, stops it starting), its data files count in its 128 MB from the start, and over its 128 MB it starts again (its rooms run in one copy here, which has 128 MB for every `maximumRoomCountPerCopy` rooms open, as the copies on Zaisma have between them); a call over its CPU counts as one there does, with 20 in a minute ending the match, and a call past 2 seconds counts as stopped, with a second ending it. CPU here is the CPU a handler takes before its first `await` on your computer, close to Cloudflare's but not exact; it's the game server's own CPU time, never the wall clock, so it holds while several players' tabs share your computer. Those tabs do share its CPU, so frame times measured in one of them aren't one player's own: to see a slow device, set that player's `device_speed_pct`, and blind the players you aren't looking at so they leave it room.

Only on Zaisma, and so not here: the chat filter (`Zaisma.filter` answers every text unchanged, with `is_stand_in: true`), reports (printed in the terminal, never sent), earlier versions of saves, registered links, profiles, regions in room lists, performance measuring and the on-screen pad a game switches on (`touch_pad`). The dev bar's log says so the first time a page asks for one. Everything the bench keeps (its keys, players, saves and the game's database) is in `~/.zaisma/play-locally/<folder's name>-<hash of the folder>/`, outside the game's folder, so a build that empties its output folder (Vite's `emptyOutDir`) leaves it be; the bench says where as it starts. A `.zaisma-local/` an older bench left in the game's folder moves there on the next start. It's the game server package's command (`npx @zaisma/game-server@2 play-locally`), which `zaisma play-locally` runs for you.

#### The live look

A saved file reaches the running game instead of reloading it, so the game keeps its place: the player, the camera and the match stay where they are. The bench tells every open game which file changed, and the game says what it did with it, in the terminal and in `GET /bench/api/live`:

- **A game drawn by [`@zaisma/engine`](https://www.npmjs.com/package/@zaisma/engine)** remakes only what that file made. A maker's file (code that makes a thing: a prop, a building, a menu) and the files it loads (a model, a picture, a small data file, markup) each remake that maker's things where they stand; a change that fails keeps the thing as it was and says why; Alt+Z, or `POST /bench/api/live/steps-back`, puts back what the last change replaced.
- **A game whose rules are a Rust add-on** (`rules/`, built by `zaisma rules build`): saving the rules' source builds them again, in about half a second. Every open game takes the new rules where it stands, and the game server starts again on them with its rooms as they were, so a match with players and bots in it carries on. What the new rules state as the old ones did keeps what it held; what they state another way starts fresh, and the bench says which. Source that doesn't build changes nothing, and the bench keeps the compiler's words.
- **Any game:** a stylesheet of the page swaps in place.
- **Everything else** reloads the game, as before.

Alt+click a thing in the game, in the world or the interface, and the bench knows which it is: the maker that made it, its file in the game's folder and what that one thing was given. So "this lamp is too tall" is a click and a sentence, and your AI opens the right file. It can then look at its own work from every side before it says it's done (`POST /bench/api/live/pictures`), with no browser of its own.

The game's page holds the link as `window.ZaismaLive`, `{ listen(handler), report(body) }`, only here: nothing of it exists on Zaisma.

#### Run your game server yourself

The same game server runs on your own machine with Node 24.7 or later:

```sh
npx @zaisma/game-server@2 ./server.ts --game <your-game> --port 8080 --database-file ./zaisma-database.sqlite
```

`room.database` there is that SQLite file, made the first time the game uses it (`zaisma-database.sqlite` where you start it, unless `--database-file` says otherwise). Its rooms save their states in another, `--room-state-file` (`zaisma-room-states.sqlite` by default), so a restarted server brings its matches back as Zaisma's rooms do; stopping it (Ctrl-C, or a restart's SIGTERM) saves every room first, so nothing is lost.

Put it behind HTTPS, add its address (like `wss://play.example.com`) to the game's own servers on Zaisma (the dashboard's Your own servers, `update_game` with `own_server_urls`, or `zaisma own-servers <slug> wss://play.example.com`; live at once, and the game's menu names it), and join with `Zaisma.joinRoom({ serverUrl: "wss://play.example.com" })`. Players still arrive with Zaisma player passes: standard EdDSA JWTs (header `typ` `pass+jwt`, claim `pass_version_number` `1`) your server checks against your game's own keys at `https://rooms.zaisma.com/v1/pass-keys/<gameSlug>`, with `verifyPass(pass, keys, { gameSlug })` from `@zaisma/game-server` or any language's JWT library. A pass proves only who the player is: its `sub` is the player's ID (`player_…`), `kind` is `account` (a signed-in Zaisma account, with the same ID in every game) or `guest` (a new ID for each pass), and `aud` is the game. A guest's pass also carries their generated `name`; an account's name comes from its public profile at `https://rooms.zaisma.com/v1/players/<id>`, which the Node runner looks up for you. Game servers see the same `kind` on every player.

An account's pass also says how its chat reaches: `who_reads_my_chat` (`friends`, `my_age_band` or `everyone`, the player's own choice; `nobody` while their chat is stopped), `chat_reading_enabled` (whether they read others' chat), an opaque `chat_group_id` (`chat_group_…`, their age band's, different in every game: only `everyone` crosses it), `network_seal` (their network, sealed for Zaisma alone) and v1's `who_can_chat` as a stricter stand-in for servers that don't read `who_reads_my_chat`. Zaisma never tells a game anyone's age; a game could guess which chat group is the younger one from its size. Friends and blocks come as opaque tags, never as a list of players anyone can read: `player_tag_id`, the account's own tag in this game (`player_tag_…`), and `friend_player_tag_ids`, its Zaisma friends' tags (up to 200). Ask `passesAreFriends(first, second)` from `@zaisma/game-server` with two checked passes: friends when each pass lists the other's tag, across rooms too. Before your server passes a chat message to a player, ask `canChat(sender, reader)` (the order matters: ask both ways for a two-way check, like voice): guests never chat, a reader who turned chat off reads none, and the sender's choice decides who it reaches, friends in their chat group, anyone in it, or everyone. A change of setting or friends reaches your server with the player's next pass. Then run each message through Zaisma's chat check with `checkChat({ text, senderPass, receiverPasses })`, with the passes of everyone who'd read it as your server received them, and deliver it to all of them only when `isAllowed`. Where an under-18 sends or reads, it goes only where at least two independent players read it (whispers and two-player rooms included), and contact details, moving to another app and meeting up are stopped; it flags swearing and slurs (`hasSwearing`, `hasSlur`) for you to decide, and gives you the words to show the sender (`message`). It's free, and when Zaisma can't be reached it answers `unchecked`: don't deliver those. Your game's own whispers built on game messages carry no typed chat to or from an under-18 either. `checkChat` works on your own server only; in Zaisma rooms the room checks the chat it delivers itself, and `checkChat` throws `own_server_only` there.

Blocks come the same way: `block_player_tag_ids`, the tags of up to 100 accounts it has a block with, either way. Ask `passesHaveBlockBetween(first, second)` with two checked passes (one side's pass is enough, and neither says who made the block); `canChat` already says no across a block. A block is a wall both ways: deliver nothing from one to the other and keep them apart in your matchmaking when you can, but never keep either out of a room. In rooms, Zaisma's and the Node runner alike, `room.hasBlockBetween(firstPlayerId, secondPlayerId)` covers blocks from passes and blocks a player just made in the game, and each player's game hears which players in the room it has a block with, so `room.isMuted` hides their emotes both ways. `room.areFriends(firstPlayerId, secondPlayerId)` says the same of friends.

Zaisma's parties come the same way. Friends on Zaisma can form a party of up to 16 that plays together: when its leader goes into a room, the others are invited into the same one, on Zaisma's rooms or on your own server. An account in a party carries `party_tag_id`, its party's opaque tag in this game (`party_tag_…`, the same in every member's pass, different in every game), and `is_party_leader`. Ask `passesAreInSameParty(first, second)` with two checked passes, or `room.partyOf(playerId)` in rooms, Zaisma's and the Node runner alike (`{ partyTagId, isLeader }` or `null`), to seat a party together, put it on one team, or start when its leader does. That's all a game learns: never who else is in the party, or what it says.

Voice works the same way. An account's pass says who hears it talk (`who_hears_my_voice`, the same choices as `who_reads_my_chat`) and whether it hears others (`voice_hearing_enabled`), and `canVoiceChat(speaker, listener)` is `canChat`'s rule over them. In Zaisma rooms your game calls `room.voice.join()` and Zaisma's room decides every voice it hears, with your server's rules as the backstop: `room.setVoiceGroup(playerId, groupName)` for teams or a squad's radio, `room.setHeardSpeakers(listenerPlayerId, speakerPlayerIds)` for proximity, and `room.setHeardSpeakerCount(count)` (1 to 32, 16 by default) for how many voices each player hears at once. On your own server, make the game's ticket secret once (`create_ticket_secret`), sign each player a ticket with `voiceTicket(playerPass, channelName, ticketSecret, { voiceGroupName, heardSpeakerPlayerIds, heardSpeakerCount })`, and their game joins Zaisma's voice channel with `room.voice.join({ ticket })`; a new ticket (`room.voice.updateTicket`) changes their team or range. Either way anyone under 18 is heard only where two independent players hear them too, and nothing is kept. See Voice in the developer API.

**The fast lane:** for games where every millisecond counts, like shooters, your server can also take WebTransport (HTTP/3 over UDP), where `latest_only` sends go as real datagrams both ways: a late one is dropped instead of holding up what comes after it. Start the runner with all three of `--webtransport-port 443 --certificate-path fullchain.pem --certificate-key-path privkey.pem`: a real certificate for your server's name (Let's Encrypt's works; WebTransport can't sit behind a TLS proxy like nginx or Caddy, so the runner holds the certificate itself), and that UDP port open in your firewall. UDP 443 sits beside your proxy's TCP 443, so `wss://play.example.com` and the fast lane share one address; a `serverUrl` with a port, like `wss://play.example.com:8443`, needs the fast lane on UDP 8443. The runner needs two packages for it, which you install beside it (`npm install @fails-components/webtransport@1.6.11 @fails-components/webtransport-transport-http3-quiche@1.6.11`); it says so when they're missing. Then join with `Zaisma.joinRoom({ serverUrl: "wss://play.example.com", transport: "webtransport" })`. Where WebTransport isn't there or doesn't connect in 3 seconds (a network that blocks UDP, an older browser), the room uses the WebSocket by itself, and `room.transport` says which it got. Zaisma's rooms use the WebSocket either way. Any server can speak the fast lane: the wire is in the [developer API](docs/DEVELOPER-API.md#the-fast-lane-to-your-own-server).

#### Playing off Zaisma

A game running outside zaisma.com (an exported build on your own site, another site or a store) plays online against your own game server, with the same code. Zaisma's rooms serve games played on Zaisma; off Zaisma there's no Zaisma pass, so the game tells the SDK who the player is first:

```js
const { isOffZaisma } = await Zaisma.setUpOffZaisma({ gameSlug: "star-raiders", playerToken });
const room = await Zaisma.joinRoom({ serverUrl: "wss://play.example.com" });
```

On a Zaisma page `setUpOffZaisma` changes nothing (`isOffZaisma` is `false`), so one build runs in both places. Elsewhere, `joinRoom` and `Zaisma.server.request` with a `serverUrl` send the `playerToken` in place of a pass (text up to 8 KB, or `null` for a guest), and your server says who that is. Call it again with a new token after the player signs in again or out. Without it, or without a `serverUrl`, they fail with `not_on_zaisma`. The SDK comes with the game: the `_zaisma/v1.js` it already ships.

A player from outside Zaisma is one of three, and joins with `kind: "outside_zaisma"`:

- **Signed in with Zaisma:** the game signs them in with Sign in with Zaisma and sends the ID token. `signInWithZaismaPlayers` from `@zaisma/game-server` checks it (RS256, your sign-in app's ID as its `aud`, Zaisma's published keys) and gives the same player ID and name as on Zaisma:

  ```js
  import { signInWithZaismaPlayers } from "@zaisma/game-server";
  startServer({ gameServer, gameSlug: "star-raiders", origins: ["https://star-raiders.example.com", "https://star-raiders.zaismausercontent.com"], identifyPlayer: signInWithZaismaPlayers({ signInAppIds: ["sign_in_app_8f3k2m"] }) });
  ```

- **Your game's own accounts:** `identifyPlayer` is any async function from the token to `{ id, name }` (an ID of up to 100 characters, a name of up to 40), or `null` to turn the player away with `bad_player_token`. One that throws answers `busy`, and your server's log says why:

  ```js
  identifyPlayer: async (playerToken) => {
    const account = await myAccounts.checkToken(playerToken);
    return account ? { id: account.id, name: account.displayName } : null;
  },
  ```

  One function can try both: `signInWithZaismaPlayers(...)` first, then your own.
- **Guests:** `outsideGuestsEnabled: true` lets a player with no token in, with a temporary ID and a generated name like Zaisma's guests (`guestPlayer()`). It's off by default.

Set `origins` to the pages your game is played on, your own site's included. Players from your Zaisma page and from elsewhere can share a room. A player from outside Zaisma has no friends or blocks from Zaisma, and counts as a stranger of unknown age: the runner's `room.chat` stops any message between them and an under-18 Zaisma account, checks the rest as chat between adults, and never sends Zaisma chat among players from outside Zaisma alone. On your own server without the runner, `checkChat` takes `null` in place of each such player's pass and does the same. Your game server's kick and mute work as ever; the Zaisma bar (Players, block, report), cloud saves, the buy sheet, friend requests and room lists stay on Zaisma pages. Your own servers stay free.

#### Friends in your game

`await Zaisma.friends.list()` gives a signed-in player their Zaisma friends who are playing your game right now, `{ friends: [{ id, name, username, roomCode, serverUrl, joinRefusal }] }`, so your game can draw its own list to join a friend's match, watch it or invite them: `roomCode` (and `serverUrl` on your own servers) when the player could join, else `joinRefusal` says why (`game_not_taking_joins`, `friend_not_taking_joins`, `private_room`, `room_closed`, `room_full`, `spectators_full` or `friend_not_in_room`). Friends who hide what they're playing, appear offline or play something else never reach your game, and neither does who's online. A guest gets `error.code === "account_needed"`. On your own servers, `joinRoom({ serverUrl })` tells Zaisma the room by itself, so friends' Join on zaisma.com works there too (a game with its own netcode calls `Zaisma.friends.setRoom({ serverUrl, roomCode })`, and `null` when the player leaves); Join opens your page with `?room=CODE&server=…`: only `joinRoom({ serverUrl })` follows a link that names a server (`quickJoin` follows only links to Zaisma rooms, so an own-server game reads `Zaisma.rooms.linkedServerUrl` and calls `joinRoom` with it), and your server keeps its own door. The server must be one of the game's own servers listed on its page.

Players add each other as friends from inside the game: Add friend is under each player's ⋯ in Players, in Zaisma's bar, and your game can offer it on its own scoreboard or lobby with `await Zaisma.friends.sendRequest(playerId)`. Zaisma asks the player first ("Send Mia a friend request?"), so a game never sends one for them, and answers `{ status }`: `sent`, `cancelled`, `already_friends` or `not_taking_requests` (their settings, age group or a block, never which). The other player gets it as a card over your game's corner that never pauses it or takes the keyboard. Your game never hears of requests, only that two players are friends, from their next join. A guest gets `error.code === "account_needed"`.

### Connections between players

Peer-to-peer code (WebRTC, what PeerJS and Godot's WebRTC use) works on Zaisma unchanged, and players never learn each other's internet address: the games server puts a small script (`packages/sdk/relay.js`) first in every page, which sends every connection through Cloudflare's relay (TURN) with Zaisma's relay servers, whatever `iceServers` the game asks for. That also gets connections through school and office networks. Your signaling still runs where it does now (Zaisma rooms or one of the game's own servers, like PeerJS's server). A relay of your own stays when it's on one of the game's own servers; Zaisma's relay counts on the game's hosting meter (every 20 MB it sends your players costs what a player-hour in a room does), and starts no new connections while the game's hosting is paused, like rooms. There's no setting to connect directly, and the scan holds code that makes connections from a frame of its own to get around the relay (`relay_bypass`).

### Cloud saves

Signed-in players' progress follows them to any device, with no code in the game. The games server adds a small script (`packages/sdk/saves.js`) to each page of a game; it hands the game's localStorage to the Zaisma game page around it, which stores it with the player's account. Before the game starts, the account's save is put back in place. Games that keep their own saves can turn this off in admin. The developer and their AI read, change, reset and restore any player's save through the API, MCP and `zaisma saves` (see "Cloud saves" in `docs/DEVELOPER-API.md`), and a game that wants its own save screens gets the player's earlier versions, conflicts and the developer's changes through the SDK's `Zaisma.saves`, and picks the moment for the "Keep your progress" card with `Zaisma.player.offerAccount()`.

### Links to your own sites

A game opens its store, Patreon, Steam page or Discord with `await Zaisma.links.open("store")`, from a tap or key press: the links registered on the game (its `links`, in the dashboard, `update_game` or `zaisma links set`). Zaisma's page shows "You're leaving Zaisma" with the address over the game's corner, and the game hears `"opened"` or `"stayed"`. Guests and under-18 accounts open only links on trusted store, payment and video sites. See "Registered links" in `docs/DEVELOPER-API.md`.

### Items players own

A game can sell itself once, like a PC or console game: name one of its items as the full game (`update_game` `full_game_item_name`) and its page shows Buy with the price where Play is, its cover the price, and only owners play, as accounts, even after the game is made private; a free demo game can sit beside it. Any game can also list what it sells or grants as items (`set_item`, or `zaisma items set <slug> items.json` from a file kept beside the game): permanent ones a player owns for good on every device, and consumables the game counts. Prices are the game's own, in any of Stripe's currencies with a price per country if you like, and Zaisma takes no cut. Guests buy items too, with Apple Pay, Google Pay or a card, and keep one player ID in that browser from then on, so nothing in your game treats them differently; making an account moves what they bought into it. A player's pass lists the items they own, so `Zaisma.items.owns("skin_red-dragon")` in the game and `player.ownedItemNames` on any game server need no extra call, and every purchase or grant has a signed receipt a game server checks in one call, `room.verifyReceipt(receipt)` or `server.verifyReceipt(receipt)`, in Zaisma rooms or on your own server. See "Items and purchases" in `docs/DEVELOPER-API.md`.

### How games are kept safe

- Every upload passes Zaisma's fixed checks before it goes live: file-type and executable checks, crypto miners, code that hides what it runs, password fields and wallet requests, and known-illegal-image matching. No AI reads an upload, and the same files always get the same answer. Only known images, copies and a scan that couldn't finish wait for a person.
- Games run on a separate domain inside a sandboxed frame, with a strict Content Security Policy: no access to zaisma.com, no cookies, no outside scripts, and connections only to Zaisma rooms and the game's own listed servers. They open no pages themselves: only their registered links, through Zaisma's leaving card, each site checked against Cloudflare's malware and phishing list.
- Every game page has a Report button. Takedowns apply at once and are logged.
