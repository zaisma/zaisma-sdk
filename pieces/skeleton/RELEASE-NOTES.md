# Skeleton: moves that feel the world

A walk was the same walk in a storm, in deep snow and on a calm day. Now every move answers what touches the body, and swimming and jumping are done over.

![Running into a storm, from ahead and from behind](release-notes/storm.jpg)

## What's new

- **`surroundings`** on the gait's `update`: wind, water and its waves, snow, mud, a pull, a drop under the feet. They add up, in every move: it leans into the wind and gets an arm up before its face, lifts its knees through snow, wades with its arms clear, and braces in a long fall. Small things do little; a breeze bends nothing.
- **Nine swimming strokes** in place of two: treading, a crawl, a breaststroke, a backstroke, and under the surface hovering, a glide, a dolphin kick, rising and sinking. `mover.swimStroke` says which, and how far round it is.
- **A short hop and a long leap** are jumps of their own: give `isJumpCut` when a jump is let go early.
- **`steadyPct`** keeps the back, head and arms still while a game aims.

![A crawl along the surface](release-notes/swim.jpg)

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/skeleton`. With `@zaisma/body` or `@zaisma/character`, take those too: they tell it what touches the body. On its own, give `surroundings` yourself; without it, walking and running are as they were.

## What breaks

Nothing. A swimmer moves differently, with no setting to go back.
