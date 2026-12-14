# Tennis 1.2: the Zaisma Open

The tennis starter becomes a match at a city stadium. A tall green wall runs round the court, with a cheering crowd and big score screens above it. A camera follows the ball to the far court and back to where your racket meets it, and a coach shows each stroke until you've played it. A Play menu offers Solo or Online, and Find a match pairs you with someone while you warm up.

![Before: 1.1's court](release-notes/before.webp)

![After: a forehand at the Zaisma Open, the ball, the strings and the court to aim at all in view](release-notes/after.webp)

## What changed

- **The stadium.** It's a show court on a sunny afternoon, lit by `@zaisma/lighting`. The wall lets the ball read against it, and above it the crowd cheers and does the wave. Score screens, shade roofs and a park and towers stand beyond.
- **The camera.** While the ball is on the far half, the camera eases forward and up to follow it. Then it eases back and over to where the racket will meet the ball, looking straight down the court, without snapping. On the serve, a close camera sits beside the server, level with the toss.
- **The racket and the ball.** The racket head is bigger than a real one and has a sweet spot, so a swing lands. The ball is plain, with a short trail and a ring where it will bounce.
- **Feel.** Hits burst and swings streak. You hear the rival's shots across the court, a speed gun reads your serve, and calls come in a broadcast voice. A match has an intro and a winner's moment, and the Zaisma Open has its own theme.
- **Built on pieces.** Sound and music come from `@zaisma/sound`, the mouse, finger, keys and gamepad from `@zaisma/input`, and the menu and settings from `@zaisma/game-menu`. Hit flashes, bounce puffs and fireworks come from `@zaisma/effects`. A gamepad now plays, and on a phone the serve is a short hold of the button, so a brushed thumb doesn't toss the ball.

## Taking it

It's a template: `npx @zaisma/cli pieces add @zaisma/tennis` copies 1.2 into a new game, and those files are the game's own from then on. It needs five more pieces than 1.1: `@zaisma/lighting` 5.0, `@zaisma/sound` 1.4, `@zaisma/input` 1.16, `@zaisma/game-menu` 1.5 and `@zaisma/effects` 3.1. `pieces add` brings them. A game started from 1.1 keeps its copy. To take these changes, compare its files with 1.2's: `main.js`, `play.js`, `rally.js`, `racket.js`, `hands.js` and `look/` hold most of them. Copy `rally.js`, `racket.js`, `hands.js` and `online.js` into `zaisma-server/` too, since they're the same files there.

## What breaks

Nothing for a game already made: its copy doesn't change. In a game that takes the new files:

- `swing.js` is gone. The racket's swing now lives in `racket.js`, and the hands in `hands.js`.
- The court's look moved into `look/stadium.js`, so changes to 1.1's `look/court.js` need carrying over.
