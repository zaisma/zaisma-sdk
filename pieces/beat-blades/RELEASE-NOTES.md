# Beat Blades 1.1: swords in your hands, stabs and songs on the beat

In front of a camera, each hand now holds a sword. It's drawn where your hand shows on the screen, points along your arm, and cuts a target wherever its blade is drawn over it. Songs are mapped again to keep to their beat, and some targets carry a ring instead of an arrow: drive a blade straight into those to stab them.

![Camera play: a teal sword in the left hand and an amber one in the right, a ringed stab target coming in](release-notes/camera-swords.webp)

![A stab target coming in: a bright point inside a ring, where the arrow would be](release-notes/stab-target.webp)

![A stab landing: the target bursts and its halves are driven away down the cave](release-notes/stab-hit.webp)

## What changed

- **Swords, judged on the screen.** The hilt sits where the hand shows, the blade (0.9 m) points from the shoulder through the hand, and a cut counts anywhere along its length once some part of it moves at least 1.2 m/s across the target as drawn at that moment. What the player sees cutting is what cuts.
- **Camera lag forgiven.** A target slows to hang 30 cm past the cut plane for a third of a second after its beat, then falls away, and a cut counts until 0.4 s after it. A camera's swing is judged at the moment it was made, by how late this device's camera is: Zaisma measures it once, as you swing along to a beat. A robot player whose swords show 0.15 s late cut 39 of 332 targets on normal and 18 of 565 on hard before; now every one. Missed targets go dark and drop out of view.
- **Songs on the beat.** `map-song.mjs` lays targets on a steady pulse with the hands taking turns, the drums' strongest off-beats on top, in four-bar phrases that come back when the music does (13 of 31 phrases repeat in Dead Space). The three songs are mapped again.
- **Stab targets.** A stab counts when the hand moves at least 25 cm toward the screen within a quarter of a second, mostly straight, with the blade within 32 cm of the target. A phone, the mouse or a finger cuts a ringed target any way.
- **Hands that hold.** A blade holds through a short tracking loss, and the camera takes over from the mouse once it sees you.

## Taking it

It's a template: `npx @zaisma/cli pieces add @zaisma/beat-blades` copies 1.1 into a new game. A game started from 1.0 keeps its own copy. To take the swords, carry over `game.js` (`swordOf`, the screen judging and the target's hold in `targetPlaceAt`), `hands.js` and `main.js` (the camera's lag, `cameraLagSec`), and the sword drawing in `stage.js`. Then map your songs again with `map-song.mjs`.

## What breaks

Nothing for a game already made. In a game that takes the new files, a swing carries the blade's places along its length (`fromEdge`, `toEdge`, `isSword`) instead of one tip, and `thrust` (null for a blade that can't stab); a chart's `cut_direction` can be `stab`. Charts mapped before don't keep to the beat until mapped again.
