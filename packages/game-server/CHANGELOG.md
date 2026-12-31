# Changelog: @zaisma/game-server

What changed in each version, newest first. Every version keeps what games already call working.

## 2.55.10

- Upkeep: nothing a game needs to change.

## 2.55.9

- Upkeep: nothing a game needs to change.

## 2.55.8

- Upkeep: nothing a game needs to change.

## 2.55.7

- A relay room's host can clear the room's name again: room.setInfo({ name: null }) was refused as bad_message.
- On your own server, a player whose connection closed while they were still being let in takes no seat: before, they stayed in the room as a player who wasn't there, and the room never closed.
- Sounds a game draws ahead of time (OfflineAudioContext) are heard at the player's volume once, and aren't silent when sound was off as the game loaded.

## 2.55.6

- Upkeep: nothing a game needs to change.

## 2.55.5

- Upkeep: nothing a game needs to change.

## 2.55.4

- Upkeep: nothing a game needs to change.

## 2.55.3

- Upkeep: nothing a game needs to change.

## 2.55.2

- Upkeep: nothing a game needs to change.

## 2.55.1

- Self-hosted real-time rooms support the second lane for latest-only updates alongside Zaisma's rooms, and drop stale out-of-order client latest-only inputs before they reach the game server.

## 2.55.0

- A room that stops without warning brings its match back about a second behind instead of five: real-time rooms save their state every second unless stateSaveIntervalSec says otherwise, less often for a very big state.
- room.startTask runs slow work, like a player's save from the database, beside the match in onTask, and onTaskDone hears the answer in turn: nobody's room waits on it. The logs name a handler that held a room up while it waited.

## 2.54.1

- play-locally no longer fails the first join of a game whose prepareCopy takes over 100 ms in one go: it says so, as meant.

## 2.54.0

- prepareCopy can be written as a generator (*prepareCopy) that yields between pieces of about 10 ms: a match goes on between them while its next copy gets ready on the same thread. play-locally says when a piece runs long.

## 2.53.0

- A test room gives one player a line of their own: join(playerId, { delayMs, jitterMs, streamLossPct }).

## 2.52.3

- Local play gives prepareCopy a start's 5 seconds of CPU, as Zaisma does. It warned that the step went past a call's 50 ms, and since that warning is said once, a tick or message that really was slow went unsaid after it.

## 2.52.2

- Local play says how much memory a game server really holds. From 80% of its 128 MB, garbage nobody has collected yet is collected before the number is read, so peak_memory_size_bytes and the bench's warning speak of what's in use, as it is when Cloudflare runs out of room and collects it.

## 2.52.1

- The first join after a start has a start's CPU, as the first tick does, on Zaisma and in play-locally: a match's world is often built as its first player comes in, and that's no longer counted against a call's 50 ms.

## 2.52.0

- Achievements: room.awardAchievement and server.awardAchievement give a player one of your game's achievements, and Zaisma shows its card over the game.

## 2.51.12

- Upkeep: nothing a game needs to change.

## 2.51.11

- Upkeep: nothing a game needs to change.

## 2.51.10

- Upkeep: nothing a game needs to change.

## 2.51.9

- Upkeep: nothing a game needs to change.

## 2.51.8

- Local play knows the two addresses Zaisma's game page builds a game's graphics programs from before Play, and serves nothing there.

## 2.51.7

- Upkeep: nothing a game needs to change.

## 2.51.6

- Upkeep: nothing a game needs to change.

## 2.51.5

- Upkeep: nothing a game needs to change.

## 2.51.4

- Upkeep: nothing a game needs to change.

## 2.51.3

- Upkeep: nothing a game needs to change.

## 2.51.2

- Upkeep: nothing a game needs to change.

## 2.51.1

- Upkeep: nothing a game needs to change.

## 2.51.0

- Blind players on the test bench: a player whose game runs, steps, sends and answers as any player's does, with nothing drawn, so a room full of real players fits on one computer. Add one from Add a player or with is_blind on POST /bench/api/open-players, and show or blind anyone while they play with the Blind button or PATCH /bench/api/open-players/<player_number>.

## 2.50.5

- Upkeep: nothing a game needs to change.

## 2.50.4

- The player's camera motion and first-person view width settings in the SDK it serves for local play.

## 2.50.3

- Upkeep: nothing a game needs to change.

## 2.50.2

- Upkeep: nothing a game needs to change.

## 2.50.1

- Upkeep: nothing a game needs to change.

## 2.50.0

- room.grantAvatarItem and server.grantAvatarItem give a player one of your game's avatar items, safe to repeat; a guest is refused with AvatarItemError account_needed. On your own server the Node runner grants with ZAISMA_KEY.

## 2.49.0

- onPurchase and onRefund hand a guest who bought on Zaisma their purchases, as an account's: a guest who buys keeps one player ID in that browser.

## 2.48.5

- Upkeep: nothing a game needs to change.

## 2.48.4

- The test bench is a smaller download: it carries only the pages it draws, and its chat filter lets every message through, as the rest of the bench does.

## 2.48.3

- Upkeep: nothing a game needs to change.

## 2.48.2

- Playing locally behind an HTTPS relay on the same computer (tailscale serve, a local proxy) gives the game's pages HTTPS addresses, so a device reaching it over HTTPS loads the game.

## 2.48.1

- Upkeep: nothing a game needs to change.

## 2.48.0

- zaismaMotion.cameraLagMs(): how late the camera shows a hand on this device, estimated from how fast it reads the camera

## 2.47.9

- Local play serves the camera tracker's heaviest model, which comes in two parts

## 2.47.7

- Motion: a hand the camera alone sees comes steadied every frame and isn't carried ahead by lead_ms, so fast swings no longer zigzag.

## 2.47.6

- play-locally: a phone joins the bench through zaisma.com's own phone link, from any network and with iPhone's motion sensors, instead of only over Wi-Fi with --on-network; no game file leaves the computer.

## 2.43.0

The local bench (`play-locally`):

- **Two benches never cross.** Before it starts, the bench checks each of its four ports is free, on both addresses a
  browser's `localhost` can go to (127.0.0.1 and ::1), so another program on one of them can no longer take the game's
  frame and show "not found". With `--port`, a port that's held stops it, naming the port and what holds it (another
  test bench, or which program). Without `--port`, it takes the first four free ports from 4800 (then 4810, 4820, …)
  and says which.
- A stop says its fix once: `play-locally` printed each error's fix and code twice.

## 2.41.0

- Brings the SDK's `Zaisma.player.getAvatar`. On the local bench, every player has a random look made from their
  player ID, as a guest has on Zaisma.

## 2.39.0

The local bench (`play-locally`):

- **A reload keeps players in their room.** When a saved file reloads every player's game at once, each one goes back
  into the room it was in, as a reload of the game page on Zaisma does, instead of `quickJoin` giving each player a room
  of their own.
- **A test hook for scripts and AIs, on the bench only.** `GET /bench/api/open-players/<player_number>/game` answers what
  that player's game holds in its own frame: its localStorage, sessionStorage, IndexedDB names and last 500 console lines.
  `GET /bench/api/rooms/<room_code>` answers a room's state as the game server holds it, with its players. The script
  behind it (`_zaisma/test-hook.js`) is the bench's alone: Zaisma never serves it.
- **`has_rooms`** in `GET /bench/api`: `false` for a game server that runs no rooms (requests, schedules or webhooks
  alone).
- **Moving a player checks the room code.** `POST /bench/api/open-players/<player_number>/moves` refuses a code the game
  page would ignore (`bad_room_code`), one with O, 0, I or 1.
