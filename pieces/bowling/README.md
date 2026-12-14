# Motion starter: bowling

Ten-pin bowling played with a phone held like the ball, dressed as Strike Night: one evening in a 1980s alley, league night under the house lights, then the lights go down for a cosmic session. Point to pick your spot, tip the phone to pick a curve, hold the big button, swing your arm back and through, and let go. Up to four phones bowl in turn on one screen, or up to four friends on their own screens from a link. Without a phone, the mouse or a finger bowls: pull back and flick up.

```
npx @zaisma/cli pieces add @zaisma/bowling
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A whole game:** ten frames with real scoring (strikes, spares, the tenth frame's bonus throws), a scoreboard for every bowler, and a result at the end.
- **The phone as the ball:** how fast the arm swings is how fast the ball rolls, and a sideways sweep turns its line. The curve is picked while aiming, by tipping the phone like a small wheel, and drawn as a line down the lane. The tip counts from how the phone rests once it's raised and aimed as each turn starts (never from a phone hanging at the side), so either hand curves both ways and a hand at rest rolls straight. With a camera, Zaisma follows the phone's screen and the player's body too (`zaismaMotion.setUp({ controls: ["tracked_tool", "camera"] })`), and the ball goes no faster than the hand let it go: a wrist flicked forward is no throw. Letting go with no swing keeps the ball. The phone buzzes as the ball is picked up, let go, rolls and hits the pins.
- **A throw that takes skill:** the release is judged (`judgeRelease` in `throw.js`). Letting go a little past the bottom of the swing rolls true; early pushes the ball out, late pulls it across, and the faster the swing, the smaller the window. A turn of the wrist as the ball goes adds hook or takes it away. With the camera, a step sideways moves the bowler on the approach, and leaning into the throw lets it go clean while standing up straight wobbles it. With the mouse, the flick's slant is the line, a curl at its end the hook, and holding on after the flick is late. A notch on the speed box shows when the ball went.
- **A lane that changes:** each game's oil is a little longer or shorter, and every throw wears it a little, so the ball hooks a touch earlier as the game goes. A ball that comes into the pins flat loses some of its drive: a strike wants an angle into the pocket.
- **The lane's monitor:** the whole lane from above at the side of the screen, with the line planned, the ball's path drawn as it rolls, the last throw's path beside it, which pins stand, and the angle the ball came in at, so the bend and the pins read on a laptop across the room.
- **Real pins:** the lane, gutters, pins and ball are physics bodies. Pins fall, scatter and knock each other down; the lane's dry back end turns a spinning ball's skid into a hook.
- **A live camera:** low over the bowler's shoulder while aiming, riding behind the ball down the lane, then stopping short of the pins to watch it go in, in slow motion, the deck to read what stands, and a cut to the friends on the settee for a strike. On a tall phone the view opens up so the lane stays in it.
- **Four bowlers** in 1980s clothes, each with a colour and a ball of their own, who walk up and swing with the player's arm. With the camera on, the player's whole body is the bowler's. Whoever is waiting sits on the settee, with two regulars for company when you bowl alone, and they jump up for a strike.
- **A real alley, lit:** through `@zaisma/lighting`, seven lanes under drop-ceiling tubes, ball returns, settees, score monitors and a mural over the pins. At the sixth frame the house lights go down: blacklight, glowing pins, arrows and carpet, and a mirror ball.
- **The house's own bowlers.** Dana and Mike, the regulars, can bowl against you: add them on the lineup. Each has a way of bowling (Mike throws hard and hooks big, Dana is steady), aims for the pocket or the pins left, and reads the lane as the game goes, through the same release judging, oil and pocket angle as you.
- **Menus from the phone.** The phone's Next lights the next key and Select presses it, on the title, the lineup, the result and a friends' lane, and where Zaisma's pointer finds a key, Select presses that one. Off the menus the buttons hold the ball again.
- **An interface on the alley's own hardware:** an amber score strip, the scoring machine's dot lettering for calls, green-screen monitors with a cartoon for strikes, spares and gutters, and a speed box after each throw.
- **Sound and music made in the browser:** the roll, each pin, the gutter, the ball return, the other lanes going off around you, a synth score that turns from laid back to driving when the lights go down, stings for strikes, spares, turkeys and gutters, and a sound for every key.

## Bowling with friends

Online makes a private lane and shows a link to send. Up to three friends open it and press Join your friends; whoever made the lane starts the game, and everyone takes turns on one lane, each on their own screen, with their own phone, mouse or finger.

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
| `sound.js` | The roll, the pins, the room, the interface and the stings. |
| `music.js` | The synth score and its moods. |
| `look/` | How it looks: the alley and its lights (`alley.js`), the bowlers and the regulars (`bowlers.js`), the monitors and score strip (`screens.js`) and the dot lettering (`pixel-font.js`). Swap these to make it your own. |

## Make it yours

Start with `look/`: the alley's lights and colours, the bowlers' clothes and balls, and what the monitors draw. When the lights go down is at the top of `main.js`. How a swing becomes a throw is at the top of `throw.js`; how much a ball hooks, and where the oil ends, at the top of `lane.js`.
