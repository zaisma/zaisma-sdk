# Bowling 1.2: Strike Night

Bowling 1.2 is Strike Night: one evening in a 1980s alley. It starts as league night under the house lights, and at the sixth frame the lights go down for a cosmic session, with blacklight, glowing pins, arrows and carpet, and a mirror ball.

![League night: over the bowler's shoulder, seven lanes under the tubes](release-notes/league-night.webp)

## What changed

- **A real alley, lit.** Seven lanes, ball returns, settees, score monitors and a mural over the pins, lit through `@zaisma/lighting`. The room's even light costs nothing per lamp, so it holds 60 frames a second on a MacBook Air.
- **New cameras.** Low over the shoulder while aiming, riding behind the ball and watching it go into the pins from the same side, in slow motion, the deck to read what stands, and a cut to the settee for a strike. On a tall phone the view opens up so the lane stays in it.
- **The whole body through the camera.** The camera is on with the phone: the player's body is the bowler's, the ball sits in the hand that holds the phone, a step sideways moves the bowler on the approach, and leaning into the throw lets it go clean.
- **Dana and Mike bowl against you.** Add the house's regulars on the lineup, alone or with friends' phones: each has a way of bowling and reads the lane as the game goes.
- **Menus from the phone.** Next and Select on the phone work every menu, the result has a key back to the title, and the title's Online names the friends' lane plainly.
- **A throw that takes skill.** When the ball is let go is judged (early pushes it out, late pulls it across, a tighter window the faster the swing), the wrist's turn at the release adds or takes away hook, the oil wears a little through the game, and a ball that comes into the pins flat loses some of its drive. The phone's resting tilt is read once it's raised to aim, never while it hangs at the side. A notch on the speed box shows when the ball went.
- **The lane's monitor.** The lane from above at the side of the screen: the line planned, the ball's path as it rolls, the last throw's, the pins that stand and the angle into them.
- **Friends on the settee.** Whoever is waiting sits there, with two regulars for company when you bowl alone, and they jump up for a strike.
- **An interface on the alley's own hardware.** An amber score strip, the scoring machine's dot lettering for calls, green-screen monitors with a cartoon for strikes, spares and gutters, and a speed box after each throw.
- **Music and sound.** A synth score that turns from laid back to driving when the lights go down, stings for strikes, doubles, turkeys, spares and gutters, a sound for every key, the other lanes going off around you, the ball return and the pinsetter.
- **Pins that stay down.** A pin still falling when the throw ends counts as down, and the pinsetter stands exactly the pins the score counted, lowering them onto the deck instead of making them appear.

![The cosmic session](release-notes/cosmic-session.webp)

## Taking it

- It's a template: a game made from it keeps its own copy. To take the new look, copy `look/`, `index.html`, `main.js`, `play.js`, `lane.js`, `sound.js` and `music.js` from the new version over yours.
- It needs `@zaisma/lighting` 6 and `@zaisma/engine` 1.15.

## What breaks

The page's screens are new: a game that changed `index.html` or the interface in `main.js` keeps its own until it copies these. The camera is now on with the phone, so the player's page asks for it.
