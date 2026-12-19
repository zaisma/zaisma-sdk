# Paddle Up 1.2: swings that connect

A swing at the right moment now always meets the ball. Before, the paddle had to pass through it, so players in a small room swung and missed.

![A clean hit: the paddle meets the ball as the ring bursts](release-notes/swing.jpg)

## What changed

- **A swing in time always hits.** The player says when, how hard and which way. The character steps, stretches and brings the paddle to the ball. How hard is how sharp the swing is, not how far it travels, so a short swing from a bent arm in a small room counts in full.
- **Timing is the skill.** On the moment, a shot goes clean, hard and where it's aimed. A bit early or late, it still goes over, soft and off its line. Far too early, far too late, or no swing at all is a miss.
- **Serving works the first time.** The button drops the ball in front of you, and you swing whenever it looks right. No swing gives the ball back with no fault. In simulated play with short, shaky, badly timed swings, every serve went in, and first-time players returned 86 to 99 of every 100 balls.
- **A camera that holds still.** It settles behind the player before the ball arrives, with their body out of its way, and stays put through the swing. A ring hangs where you'll meet the ball and closes as it comes: swing as it shuts.
- **Everyone's own Zaisma avatar.** You, and everyone online, play as yourselves. The computer's players keep their own looks.
- **Every point ends.** A long rally wears on everyone's legs.
- **Fingers.** The paddle goes where the finger lands, so a swipe either way is a swing from anywhere on the screen.

## Taking it

It's a template: `npx @zaisma/cli pieces add @zaisma/pickleball` copies this version into a new game, and those files are the game's own from then on. A game started from an earlier version keeps its copy. To take these changes, copy `swing.js`, `hit-view.js` and `look/avatar.js` (new), and compare `rally.js`, `paddle.js`, `play.js`, `main.js` and `online-game.js`. `swing.js` goes into `zaisma-server/` too.

## What breaks

Nothing for a game already made: its copy doesn't change. In a game that takes the new files, `paddle.js` no longer has `meet`: the rally decides a hit from the swing. Both players online need the same version.
