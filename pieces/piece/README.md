# @zaisma/piece

How a JavaScript piece opens its settings and hooks, the same way in every piece. A piece states them once, in its `piece.json`; this reads that statement and gives a game the two things it changes a piece through. No dependencies, and the same in a browser and on a game server.

A game never needs to add it by name: it comes with any piece that needs it.

## In a piece

State the settings and hooks in `piece.json`:

```json
"needs": [{ "name": "@zaisma/piece", "version_range": "^1.0.0", "kind": "piece" }],
"settings": [
  { "name": "jump_height_m", "value_kind": "number", "default_value": 1.2, "minimum_number": 0, "maximum_number": 50, "maximum_character_count": null, "choices": null, "summary": "How high a jump reaches, in metres." }
],
"hooks": [
  { "name": "before_jump", "hook_kind": "decision", "summary": "Asked before each jump with its height in metres; answer another height to change it." },
  { "name": "landed", "hook_kind": "event", "summary": "Told when a jump ends, with the height it reached." }
]
```

List `piece.json.js` in `file_paths` and run `npx @zaisma/cli pieces check <the piece's folder> --fix`: it writes the statement as a module, so the code reads the one statement and never a second copy of it.

```js
import statement from "./piece.json.js";
import { openPiece } from "../piece/index.js"; // from a piece of another scope: "../../@zaisma/piece/index.js"

export function createJumper(given = {}) {
  const { settings, hooks, tell, ask, refuse } = openPiece(statement, given);

  function jump() {
    const heightM = ask("beforeJump", settings.get("jumpHeightM")); // the game may change it
    if (typeof heightM !== "number") refuse("bad_jump_height", { message: "beforeJump answered something that isn't a number.", field: "beforeJump", fix: "Answer a height in metres, or nothing." });
    // ... jump heightM high ...
    tell("landed", { heightM }); // the game hears of it
  }

  return { settings, hooks, jump };
}
```

- A **setting** is anything a game would turn: a number or integer with its range, `true` or `false`, one of a few choices, text, or a colour. Every setting can be changed while playing; what can only be given once is an argument of the create call instead.
- A hook is an **event** (`tell`: the piece says what happened) or a **decision** (`ask`: the piece proposes, and what the game answers is what happens; check the answer before using it).
- If a game would have to edit the piece to change something, the piece is missing a setting or a hook.

## What a piece keeps

A piece with something of the player's to bring back next time (the controls they rebound, the sensitivity they chose) opens it with `openKept` and puts it on itself as `kept`. Any save keeps it beside the game's progress and gives it back when the game opens ([`@zaisma/save`](https://www.npmjs.com/package/@zaisma/save)'s `keptPieces`).

```js
const { kept, changed } = openKept(statement, settings, {
  settingNames: ["mouseLookRadPerPx"], // the player's own choices, never what the game tunes
  readState: () => ({ skinName }),
  restoreState: (keptState) => { skinName = keptState?.skinName ?? "plain"; }, // null: back to how it was made
});
return { settings, hooks, kept, setSkin(name) { skinName = name; changed(); } };
```

A kept setting is kept only once it differs from what it was when the piece was made. Raise `keptFormatVersionNumber` when the shape of the state changes: `restoreState` gets the number it was kept with, and a save keeps a newer version's record as it is.

## What a piece costs

A piece counts the calls a game makes every frame into the page's frame ledger, so a game drawn by Zaisma's engine sees what each piece costs it a frame (`engine.measure().pieces`) and what's its own:

```js
return countWork("@you/jumper", { settings, hooks, update, dispose }, ["update"]);
```

Work a piece gives the graphics card itself (compute passes on the engine's device) only the piece can time: it says what that takes a frame with `noteGraphicsWork("@you/jumper", 1.4)`, in milliseconds, and says it again as it changes, at least once a second.

Time inside a call of another piece counts to that other piece, so each millisecond is counted once. Work that isn't one method (a listener, a timer) goes between `beginWork("@you/jumper")` and `endWork()`, the second in a `finally`.

## What the cameras see

Work that only shows (a pose, a moving part) can ease off where no camera looks. Zaisma's engine says what each camera sees at every draw, and a piece asks how far a spot is from the nearest camera that has it in view:

```js
const distanceM = seenDistanceM({ x, y, z }, 2); // a ball 2 m round the spot
if (distanceM === Infinity) return; // in no camera's view: skip this frame's pose
```

`Infinity` is in no view; `0` is when nothing has said what it sees, so a piece never eases off on a guess. In view isn't seen (a wall may stand between), so what's far can ease off too. The default body works its pose out every frame up close, every third frame past 60 m and six times less often out of view. Whatever draws a game without the engine says its own with `showView(viewKey, planes, eyeM)`.

`nearestEyeM({ x, y, z })` answers where the camera nearest a spot is, or `null`: for what happens to the eye itself, such as going under water.

## The game clock

One clock for the whole game, read by every piece: slow motion, a hit-stop, a freeze or a pause is set once and physics, characters, animation, effects, sound and the camera all follow.

```js
import { gameClock } from "./pieces/@zaisma/piece/index.js";

const clock = gameClock(); // the page's one clock
clock.hitStop({ durationSec: 0.08 }); // a sword lands: everything stands still for a moment
clock.slowMotion({ timeScalePct: 25, durationSec: 2, easeDurationSec: 0.3 }); // the last hit of the round
clock.setTimeScale({ timeScalePct: 50 }); // half speed until it's set again
clock.pause(); // the game's own pause: wins over everything
clock.resume();
clock.freeze(); // a time-stop power, until unfreeze()
clock.unfreeze();
const stop = clock.onTimeScaleChanged(({ timeScalePct, isPaused }) => showPauseScreen(isPaused));
```

- **Requests stack as a player expects.** A hit-stop during slow motion returns to the slow motion. A pause holds everything, the slow motion's own length included, and it's held by name (`pause({ holderName: "cutscene" })`), so the game menu's pause and the game's own never undo each other. `reset()` drops everything asked.
- **Two lines of time.** What's seen and heard (animation, effects, sound, the camera, everything drawn) always follows the time scale. The fixed steps (characters, physics, the online core, the engine's rules) follow it while the game plays alone: slowed steps are the very same steps, later, so the world after a hundred steps is the same world.
- **In a room the shared game keeps going.** Only what this player sees and hears slows: the picture falls behind the room, up to 3 seconds (`MAXIMUM_SEEN_LAG_SEC`; a pause holds it still), and catches up a little faster than the room once the time scale is back, never with a jump. A game that wants the whole game to slow says so on the online core (`roomTimeScaleEnabled`: the clock of the game in charge is the room's, and every player's game follows the same pace) or, with a game server, in the server's own code (`setRoomTimeScale`). Alone in a room it's in charge of, a game's clock is the room's.
- **A game changes nothing else.** Each piece moves the clock as it updates (the first of a frame does) and passes the times a game gives it through the clock, so a game that passes `requestAnimationFrame`'s timestamp and its `deltaSec` as before follows the clock too. A game's own code reads `clock.seenTimeMs(nowMs)` and `clock.seenDurationSec(deltaSec)` where it animates something itself. Input, the game menu and what counts a frame's cost stay on the device's clock.
- **On a game server** there is no page and no clock to set: a room's pace is kept in the room's own state.

In a piece, pass the time through before using it; while nothing is asked of the clock, each answers exactly what it was given:

```js
import { seenDurationSec, seenTimeMs, stepTimeMs } from "../piece/index.js";

function update(deltaSec, nowMs) {
  const seenSec = seenDurationSec(deltaSec); // what animates and shows
  const dueTickIndex = Math.floor(stepTimeMs(nowMs) / tickDurationMs); // a piece that counts fixed steps of its own
}
```

A piece that calls another piece's `update` gives it the time it was given itself, never the scaled one: each piece scales once, at its own door. `createGameClock({ readRealMs })` makes a clock of its own for a test, moved with `advance()`.

Where each piece's time comes from: net, character, physics (and physics-party through it), tools and parts' working links step by the steps' time; body (and the skeleton and moves through it), camera, effects, lighting (and the engine's own moving looks it draws), breaking's debris, combat's swings and sound follow what's seen and heard. A game that drives the engine itself, with no lighting, passes the clock's times on: `world.advance(clock.stepTimeMs(nowMs))` and `engine.draw(scene, camera, clock.seenTimeMs(nowMs))`. Bots and the game server's pieces read no clock: a room's pace is the server's.

## The page's language

One language for the whole page, read by every piece. A game with [`@zaisma/language`](../language) says which it is; without it everything stays in English, as written, and nothing is loaded.

A piece with words of its own opens them once. The English is in its code, and each other language is a file loaded only when it's the one in use:

```js
import { openWords } from "../piece/index.js";

const words = openWords("@studio/shop", {
  es: () => import("./words/es.js"), // export default { "Buy for {price}": "Comprar por {price}" }
  lt: () => import("./words/lt.js"),
}, () => draw()); // called whenever the words are another language's

button.textContent = words.say("Buy for {price}", { price: 40 });
title.textContent = words.sayGiven(item.title); // a line the game gave, said in the game's own words
panel.dir = words.directionName; // "rtl" in Arabic and Hebrew
words.letGo(); // when the piece goes
```

A game says a piece's line its own way with an entry that ends in the piece's name: `"Buy for {price} || @studio/shop"`. `pageLanguage()` is the page's language itself, for a piece that shows only what the game gives it: `say`, `languageCode`, `directionName` and `onChanged`.

## In a game

Every piece made this way is changed the same way:

```js
const jumper = createJumper({ settings: { jumpHeightM: 2 }, hooks: { landed: () => playThud() } });

jumper.settings.set({ jumpHeightM: 12 }); // a super jump, turned up while playing
jumper.settings.get("jumpHeightM"); // 12
jumper.settings.list(); // every setting: what it takes, its default, what it is now
const stop = jumper.hooks.on("beforeJump", (heightM) => (isOnMoon ? heightM * 6 : heightM));
```

Names are the statement's in JavaScript's style: `jump_height_m` is `jumpHeightM`. A setting or hook the piece doesn't have is refused with a `PieceError` whose `fix` lists the ones it does; so is a value outside what a setting takes.

`index.d.ts` is the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
