# Sword fight 1.5: two players at one screen

Sword fight 1.5 is a duel on the couch. Switch on a second controller and the screen splits: each player fights over their own fighter's shoulder, in their own half. It splits without a loading screen: the duel readies behind the courtyard while the first player plays on.

![A duel at one screen: each player over their own fighter's shoulder](release-notes/split-duel.webp)

## What changed

- **A second controller or phone splits the screen.** Its player presses its button to fight; the card names the button their controller has. A controller holds the sword on its right stick.
- **Either player can drop out and come back.** When a controller goes, that player's half says so and their fighter holds a guard while the other plays on; once it's back, they press to carry on. The same holds for the first player's own controller.
- **No loading screen when someone joins.** The duel readies behind what's on screen and takes over in one frame once it runs smoothly, about a quarter of a second after the press on a MacBook Air.

![Player 2's controller goes: their fighter holds a guard while Player 1 plays on](release-notes/disconnected.webp)

## Taking it

- Run `npx @zaisma/cli pieces update @zaisma/sword-fight`. It needs `@zaisma/input` 1.17 and `@zaisma/lighting` 5.1.
- Nothing to change: the split screen comes with the piece.

## What breaks

Nothing. A game on 1.4 plays the same for one player.
