# The ladder and a duel earn achievements

Sword fight now gives signed-in players achievements: seven for the ladder (a first rival beaten, a perfect parry, all five in a row) and one for winning a duel against another player. Zaisma shows a card over the game as each is earned, and players keep them on their profile.

## What changed

- **The ladder's are given by the page**, since it's fought alone, and **the duel's by the game server**.
- `achievements.js` is where the ladder's are decided. Change what earns one, or add your own.

## Taking it

- Run `npx @zaisma/cli pieces update @zaisma/sword-fight`.
- Make the achievements you want on your own game, with the names in the README. A name your game doesn't have gives nothing, so until you make them it plays as before.

## What breaks

Nothing.
