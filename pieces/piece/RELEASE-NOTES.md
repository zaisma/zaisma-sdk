# Piece 1.7: where the camera is

Some of what a piece draws happens to the eye itself: it goes under water, into smoke, behind a wet pane.

## What changed

- **`nearestEyeM(toM, into)`** answers where the camera nearest a place is, as last drawn, or null while nothing has said what it sees. `@zaisma/water` uses it to know when somebody's view goes under and comes up again.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/piece`.

## What breaks

Nothing.
