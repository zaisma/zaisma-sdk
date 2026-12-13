# Motion starter: bowling

Ten-pin bowling played with a phone held like the ball. Point to pick your spot, tip the phone to pick a curve, hold the big button, swing your arm back and through, and let go. Up to four phones bowl in turn on one screen, or up to four friends on their own screens from a link. Without a phone, the mouse or a finger bowls: pull back and flick up.

```
npx @zaisma/cli pieces add @zaisma/bowling
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A whole game:** ten frames with real scoring (strikes, spares, the tenth frame's bonus throws), a scoreboard for every bowler, and a result at the end.
- **The phone as the ball:** how fast the arm swings is how fast the ball rolls, and a sideways sweep turns its line. The curve is picked while aiming, by tipping the phone like a small wheel, and drawn as a line down the lane. The tip counts from how the phone rests as each turn starts, so either hand curves both ways and a hand at rest rolls straight. With a camera, Zaisma follows the phone's screen too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), and the ball goes no faster than the hand let it go: a wrist flicked forward is no throw. Letting go with no swing keeps the ball. The phone buzzes as the ball is picked up, let go, and rolls.
- **Real pins:** the lane, gutters, pins and ball are physics bodies. Pins fall, scatter and knock each other down; the lane's dry back end turns a spinning ball's skid into a hook.
- **A live camera:** behind the bowler while aiming, riding behind the ball down the lane, and a short slow-motion beat as it meets the pins.
- **Four bowlers**, each with a colour, a face and a ball of their own, who walk up and swing with the player's arm.

## Bowling with friends

Bowl with friends makes a private lane and shows a link to send. Up to three friends open it and press Join your friends; whoever made the lane starts the game, and everyone takes turns on one lane, each on their own screen, with their own phone, mouse or finger.

- **Every throw is seen live.** The bowler's own game plays the throw (the ball and the pins fall there) and sends how the lane looks twenty times a second; everyone else watches it a moment behind, smoothed, from the same cameras, with the sound made from how the pins move.
- **The scores are shared.** When the pins settle, the bowler's game tells the judge how many fell. The judge (the game server) keeps the turns and the score, and takes a count only from the bowler whose turn it is, never more than were standing.
- **Coming and going:** someone who joins mid-game watches, and bowls from the next one. A bowler who leaves is taken off the lane and the game goes on.
- **Self-hosting:** the room link can point at your own server, and `zaisma-server/` runs there as it does on Zaisma. With no server code at all, the lane's maker's game is the judge.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, a friends' lane, the frames in turn, and the result. |
| `play.js` | A throw, drawn: the bowler walking up and swinging, the aiming line, the cameras and the slow motion; and another bowler's throw, watched. |
| `throw.js` | How a throw is read: from a phone's turn, or from the mouse or a finger. The lane never sees a phone. |
| `lane.js` | The lane, pins and ball on physics, the hook, and which pins are down. |
| `rules.js` | Scoring ten frames. |
| `online-game.js` | Your side of a friends' lane: your throws shown, theirs watched, the judge's turns. |
| `online.js` | The judge of a friends' lane, and the words between the games. |
| `zaisma-server/` | The game server: the judge, run on Zaisma or your own server. `online.js` and `rules.js` there are the same files as the game's: copy them again when you change them. |
| `sound.js` | The roll, the pins, the chimes. |
| `look/` | How it looks: the alley and the bowlers. Swap these to make it your own. |

## Make it yours

Start with `look/`: the alley's lights and colours, and the bowlers' clothes and balls. How a swing becomes a throw is at the top of `throw.js`; how much a ball hooks, and where the oil ends, at the top of `lane.js`.
