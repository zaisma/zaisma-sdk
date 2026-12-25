# Piece 1.6: one language for the whole page

A game can now be played in the player's own language, and every piece on the page follows it. `@zaisma/language` holds the game's words and says which language the page is in; this foundation is where the other pieces hear it.

## What changed

- **`pageLanguage()`**, the page's one language: `languageCode`, `directionName` ("rtl" for Arabic and Hebrew), `say(line, values)` for the game's own lines, `choices` for a menu, and `onChanged(listener)`.
- **`openWords(pieceName, wordLoaders, onChanged)`** gives a piece words of its own. The English lines stay in its code; each other language is one file, loaded only when a player plays in it.
- **A piece says a game's line too.** `sayGiven` says a text the game handed the piece in the game's words, and `sayEither` falls back to the piece's own.

A game without `@zaisma/language` stays in English and loads nothing new.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/piece`. For more languages, add `@zaisma/language`: its README has the whole of it.

## What breaks

Nothing. A newer piece beside an older `@zaisma/piece` speaks English, as before.
