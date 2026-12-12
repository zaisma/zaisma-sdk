# Motion starter: bowling

Ten-pin bowling played with a phone held like the ball. Point to pick your spot, tip the phone to pick a curve, hold the big button, swing your arm back and through, and let go. Up to four phones bowl in turn on one screen. Without a phone, the mouse or a finger bowls: pull back and flick up.

```
npx @zaisma/cli pieces add @zaisma/bowling
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A whole game:** ten frames with real scoring (strikes, spares, the tenth frame's bonus throws), a scoreboard for every bowler, and a result at the end.
- **The phone as the ball:** how fast the arm swings is how fast the ball rolls, and a sideways sweep turns its line. The curve is picked while aiming, by tipping the phone like a small wheel, and drawn as a line down the lane. The tip counts from how the phone rests as each turn starts, so either hand curves both ways and a hand at rest rolls straight. Letting go with no swing keeps the ball. The phone buzzes as the ball is picked up, let go, and rolls.
- **Real pins:** the lane, gutters, pins and ball are physics bodies. Pins fall, scatter and knock each other down; the lane's dry back end turns a spinning ball's skid into a hook.
- **A live camera:** behind the bowler while aiming, riding behind the ball down the lane, and a short slow-motion beat as it meets the pins.
- **Four bowlers**, each with a colour, a face and a ball of their own, who walk up and swing with the player's arm.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, the frames in turn, and the result. |
| `play.js` | A throw, drawn: the bowler walking up and swinging, the aiming line, the cameras and the slow motion. |
| `throw.js` | How a throw is read: from a phone's turn, or from the mouse or a finger. The lane never sees a phone. |
| `lane.js` | The lane, pins and ball on physics, the hook, and which pins are down. |
| `rules.js` | Scoring ten frames. |
| `sound.js` | The roll, the pins, the chimes. |
| `look/` | How it looks: the alley and the bowlers. Swap these to make it your own. |

## Make it yours

Start with `look/`: the alley's lights and colours, and the bowlers' clothes and balls. How a swing becomes a throw is at the top of `throw.js`; how much a ball hooks, and where the oil ends, at the top of `lane.js`.
