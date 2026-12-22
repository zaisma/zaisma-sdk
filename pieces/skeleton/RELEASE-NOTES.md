# Skeleton 1.11: a better walk, run and jump, and emotes

Walking, running, sprinting, sidestepping, jumping and falling are gone over from the hips out, and there are now emotes and live pointing.

![A character at a run, seen in the character workbench](release-notes/running.webp)

## What changed

- **Every movement again:** the hips and chest turn against each other, the arms bend and swing from the shoulder, and a jump, a fall and a landing each have a shape of their own.
- **Sidestepping** crosses the feet and turns the hips the way they go.
- **Long legs run with long strides.** `longLegsNumber` tells a pose how far a model's legs are from the standard ones.
- **`emotePose`, `isEmoteOver` and `readEmote`** (in `emotes.js`, and in `hands.js` too) play an emote or a held pose from its file.
- **Pointing** puts an arm and the head to a place the game gives.
- **A layer can hold the feet** (`feetOffsetM`): they stay where they are while the hips move.
- **Hands hold a thing inside the fist,** and an arm that reaches bends at the elbow the way an arm does.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/skeleton`. Take `@zaisma/body` 6.4 and `@zaisma/character` 7.7 with it for emotes, pointing and holding in a game.

## What breaks

Nothing in the game's code. Characters move differently from before.
