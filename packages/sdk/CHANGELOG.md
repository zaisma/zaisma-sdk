# Changelog: @zaisma/sdk

What changed in each version, newest first. Every version keeps what games already call working.

## 1.24.0

- **Messages that come before your listener are kept for it.** A `message` or `bytes` event a room gets before the game
  calls `room.on("message")` (or `room.on("bytes")`), such as one the game server sends in `onJoin`, is held and handed to
  the first listener as it's added, in order. Up to 200 are held per event; past that the oldest goes, and the console
  says so once. A console warning says so too when held messages wait over 10 seconds for a listener.
- **A room taken over by another tab says so.** When the same player joins the room from somewhere else (another tab
  or device), the room this tab had emits `replaced`, `{ message }`, and then the player's leaving, as `left` does,
  where before it closed with no event. `room.on("replaced", …)` is in the types.
