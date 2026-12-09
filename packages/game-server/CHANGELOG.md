# Changelog: @zaisma/game-server

What changed in each version, newest first. Every version keeps what games already call working.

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
