# Piece 1.5: one game clock for slow motion, hit-stops and pauses

Every Zaisma piece used to count its own time, so a game that wanted slow motion had to slow each piece by hand, and most couldn't be slowed at all. Now there is one game clock for the page. Set slow motion, a hit-stop, a freeze or a pause on it once, and characters, physics, animation, effects, sound and the camera all follow.

## What changed

- **`gameClock()`**, the page's one clock: `setTimeScale({ timeScalePct })` from 0 to 400, `slowMotion({ timeScalePct, durationSec, easeDurationSec })` that eases in and out, `hitStop({ durationSec })`, `freeze()` and `unfreeze()`, `pause()` and `resume()` held by name, `reset()`, and `onTimeScaleChanged(listener)` for a game's own code.
- **Requests stack.** A hit-stop during slow motion goes back to the slow motion, and a pause wins over everything. Durations are real seconds, never slowed ones.
- **Alone, the whole game slows.** Slowed fixed steps are the very same steps, taken later, so the world after a hundred steps is the same world.
- **Online, the shared game goes on.** Only what this player sees and hears slows: the picture falls up to 3 seconds behind the room and catches up smoothly afterwards. For the whole room to slow, `@zaisma/net` shares the pace (`roomTimeScaleEnabled` on the relay, `setRoomTimeScale` on a game server).
- **For pieces:** `seenTimeMs`, `seenDurationSec`, `stepTimeMs` and `stepDurationSec` pass a time through the clock. While nothing is asked of the clock they answer exactly what they were given. `createGameClock({ readRealMs })` makes a clock of its own for a test.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/piece`, then update the pieces that read the clock. A game changes nothing else: each piece moves the clock as it updates. Input, the game menu and frame costs stay on the device's clock.

## What breaks

Nothing. A piece beside an older `@zaisma/piece` runs by the time it's given, as before.
