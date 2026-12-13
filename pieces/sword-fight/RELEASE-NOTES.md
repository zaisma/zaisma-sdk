# Sword fight 1.4: cuts that mean it, lunges with the body, a straight-arm stab

Sword fight 1.4 makes the fight read the player's intent better. A cut has to be a real swing to land with power: wiggling the phone from the wrist only flicks. A lunge darts the fighter in with the whole body, online too. With the phone tracked by the camera, a full stab is a straight arm. And the screens around the fight are steered with the phone.

![A perfect parry: the cutter staggered, the sword knocked aside](release-notes/perfect-parry.webp)

## What changed

- **A cut's power builds going one way.** Power comes from a swing that keeps its direction; a back-and-forth wiggle of the wrist resets it, so only flicks come out. Rounds are won with swings, not shaking.
- **The lunge.** A real surge forward darts the fighter in with the body, nearer than a step, and online the other player sees the same lunge. A small lean no longer counts as one.
- **A straight-arm stab.** With the tracked phone (the camera following the phone as well as the body), the sword arm reaches the phone on the player's own arm lengths, so pushing the phone all the way out is a straight arm on screen.
- **Your fighter stands where your feet put it.** Online, the player's own fighter is moved only by their footwork, never pulled by the room's steps on top of it, so it no longer drifts or jumps.
- **The phone steers the screens.** Between fights a cursor on the phone moves through the menus and the courtyard's choices; in a fight it's put away.
- **Faster first frame** (1.4.1): the courtyard's flagstones are painted in memory, so a device with no graphics card no longer waits to read them back.

![The courtyard, where players walk between fights and pick one by standing in a ring](release-notes/courtyard.webp)

## Taking it

It's a template: `npx @zaisma/cli pieces add @zaisma/sword-fight` copies 1.4 into a new game, and those files are the game's own from then on. A game started from an earlier version keeps its copy; to take these changes, compare its files with 1.4's (`fight.js`, `play.js`, `controls.js` and `main.js` hold most of them), and copy `fight.js` and `online.js` into `zaisma-server/` too, as they're the same files there.

## What breaks

Nothing for a game already made: its copy doesn't change. In a game that takes the new files, a wiggled wrist that used to build up a full cut now only flicks, which is the point.
