# Changelog: @zaisma/cli

What changed in each version, newest first. Every version keeps what games already call working.

## 0.200.1

- Upkeep: nothing a game needs to change.

## 0.200.0

- try-online gives each player's game a browser of its own, so heavy games no longer hold each other up and read as lag. When the computer is still too busy to play that many players fairly, it says so (is_computer_too_busy, and the note computer_too_busy) instead of blaming the connection.

## 0.199.0

- try-online says how many of the jumps and standstills came of the connection (connection_jump_count, connection_standstill_count).

## 0.198.6

- Upkeep: nothing a game needs to change.

## 0.198.5

- Upkeep: nothing a game needs to change.

## 0.198.4

- Upkeep: nothing a game needs to change.

## 0.198.3

- Upkeep: nothing a game needs to change.

## 0.198.2

- Upkeep: nothing a game needs to change.

## 0.198.1

- Upkeep: nothing a game needs to change.

## 0.198.0

- zaisma play-long: before you publish, your game plays for ten minutes on your computer, and it says what kept growing (textures, sounds, page elements, script memory and more), where in your code it was made and how to let go of it. That's what makes a phone's browser close a game.
- Says how to find what a game piles up over a long play, before publishing and once it's live.

## 0.197.3

- Upkeep: nothing a game needs to change.

## 0.197.2

- `zaisma picture --kind update_picture` takes several files in one call and a `--focus`, and says each picture's id.

## 0.197.1

- Upkeep: nothing a game needs to change.

## 0.197.0

- A big update can have its own page: `zaisma picture <file>... --game <slug> --kind update_picture` sends its pictures and `zaisma update-clip <file> --game <slug>` its clip, then your AI's set_update_page makes it.

## 0.196.7

- Upkeep: nothing a game needs to change.

## 0.196.6

- pieces add and pieces update carry on by themselves when a piece has more files than the calls a minute takes, where they stopped with slow_down.

## 0.196.5

- zaisma pieces sync runs (it answered that it was one word too many); zaisma rooms shows each room's labels; an upload of very many files waits and carries on when Zaisma asks it to slow down, instead of stopping; zaisma links says when a link waits for your account to be established, where it said undefined; zaisma kept-rooms says until when a deleted world can come back.
- The skill's error list says where API keys are made (Developer settings) and which picture kind a listed game needs (gallery_picture).

## 0.196.4

- Upkeep: nothing a game needs to change.

## 0.196.3

- Upkeep: nothing a game needs to change.

## 0.196.2

- Upkeep: nothing a game needs to change.

## 0.196.1

- Upkeep: nothing a game needs to change.

## 0.196.0

- zaisma try-online: before you publish, a room full of bots on ordinary, weak phone and far-away connections plays your game on your computer, and it says how it felt to each, what's likely behind anything that wasn't smooth and what to do.

## 0.195.2

- Upkeep: nothing a game needs to change.

## 0.195.1

- Upkeep: nothing a game needs to change.

## 0.195.0

- Pictures take achievement_art, and the skill covers achievements.

## 0.194.14

- Upkeep: nothing a game needs to change.

## 0.194.13

- Upkeep: nothing a game needs to change.

## 0.194.12

- Upkeep: nothing a game needs to change.

## 0.194.11

- Upkeep: nothing a game needs to change.

## 0.194.10

- Upkeep: nothing a game needs to change.

## 0.194.9

- Upkeep: nothing a game needs to change.

## 0.194.8

- Upkeep: nothing a game needs to change.

## 0.194.7

- Upkeep: nothing a game needs to change.

## 0.194.6

- Upkeep: nothing a game needs to change.

## 0.194.5

- The Chrome that `zaisma check` opens never takes the computer's own cursor: a game that locks the pointer gets a pretend lock.

## 0.194.4

- Upkeep: nothing a game needs to change.

## 0.194.3

- Upkeep: nothing a game needs to change.

## 0.194.2

- Upkeep: nothing a game needs to change.

## 0.194.1

- Upkeep: nothing a game needs to change.

## 0.194.0

- zaisma upload packs the code a game of many files starts with into a few, in what it sends, so it opens sooner; --code-packing off sends it as it is.

## 0.193.1

- The skill's guide to the test bench says how many blind players fit on a computer: memory decides, since each still holds its whole game.

## 0.193.0

- A bot match draws one player and plays the rest blind, the same game with nothing drawn, so each keeps its pace; --shown-player-count draws more of them, or none. Each player's answer says is_blind.

## 0.192.4

- Upkeep: nothing a game needs to change.

## 0.192.3

- The skill knows the player's camera motion and first-person view width settings.

## 0.192.2

- Upkeep: nothing a game needs to change.

## 0.192.1

- Upkeep: nothing a game needs to change.

## 0.192.0

- zaisma upload makes a game's models' simpler copies with the game's own engine, for a game on @zaisma/engine 1.26 or newer: each big mesh carries them in its primitive's extras.simpler_copies, so far things are drawn with fewer triangles from their first frame.
- zaisma upload compresses a game's pictures for the graphics card, for a game on @zaisma/engine 1.25 or newer: a KTX2 copy beside each, listed in zaisma-pictures.json, a model's stand-in of its colour; --picture-compression high_quality (the default), small or off.
- The skill's references cover avatar items.

## 0.191.19

- The skill's references say guests buy items too, and keep them in that browser.

## 0.191.18

- Upkeep: nothing a game needs to change.

## 0.191.17

- Upkeep: nothing a game needs to change.

## 0.191.16

- Upkeep: nothing a game needs to change.

## 0.191.15

- Upkeep: nothing a game needs to change.

## 0.191.14

- Upkeep: nothing a game needs to change.

## 0.191.13

- Upkeep: nothing a game needs to change.

## 0.191.12

- Upkeep: nothing a game needs to change.

## 0.191.11

- Upkeep: nothing a game needs to change.

## 0.191.10

- upload and picture try a dropped connection again with growing waits (about two minutes) instead of failing while a scan runs or between pictures; a picture the game already shows isn't sent again, and one whose answer was lost is found rather than sent twice; each connection attempt gets 2 seconds instead of Node's 250 ms, and the error names what failed.

## 0.191.9

- play-locally: a phone joins the bench through zaisma.com's own phone link, from any network and with iPhone's motion sensors, instead of only over Wi-Fi with --on-network; no game file leaves the computer.

## 0.191.8

- The skill's references carry the developer API, error and naming docs as they are now.

## 0.191.7

- A refusal with a link to answer on (a piece waiting for the developer's yes, a passkey to confirm) prints the link on its own line

## 0.191.6

- pieces add leaves a piece's release notes and their pictures out of the game

## 0.191.2

- The skill's references name the player's Resolution settings.

## 0.191.0

- `zaisma pieces update` writes the connection lines a piece's new version offers that the game hadn't had, and `zaisma pieces add` writes them for a piece the game already has, so a missing line in `pieces/connections.js` no longer leaves two pieces unconnected.

## 0.182.0

- `play-locally --port` says what the bench does with its ports: given, all four must be free, or the bench stops and
  names what holds each; left out, it takes the first four free from 4800 and says which.

## 0.175.0

- The skill's pieces list names the new terrain piece: land made from a short recipe while a game is made, kept as one file the game streams.

## 0.174.0

- The skill's naming guide names the character piece's new calls: shapes the level moves, a parked character, a
  level's reach, the camera's own ray test, what's on screen and the room a step is in.

## 0.173.0

- The command starts again: 0.172.0 left a file it needs out of the package, so every command stopped at once with a missing module.
- The skill's naming reference lists the new names of the camera, the game menu, the prompts and sound (their lock button place, game panels, flat range and pill opacity, stream and playlist).

## 0.171.0

- **`zaisma picture`** sends a game's pictures from files on your computer: a cover or square cover (`--small` for the
  small size), a share picture, gallery pictures (several at once, `--screenshot` to tag them) or a wide or phone
  background (`--show` shows it once it passes). Every file is checked first with the API's own rules, and nothing is sent
  if one fails. `zaisma picture remove <image_id> --game <slug>` takes one away.
- **`zaisma pieces add` takes several pieces** in one run: what they share is brought once, and nothing changes if any
  one can't be added.
- **A piece version whose code doesn't parse is refused**: `zaisma pieces check` (`code_does_not_parse`), and `pieces
  add` and `pieces update` (`piece_code_unparsed`, nothing changed).
- **`zaisma check`**:
  - fails a game whose pieces hold code that doesn't parse (`piece_code_unparsed`);
  - fails code that calls `Zaisma.` when no page of the game loads the SDK (`sdk_not_loaded`);
  - notes pieces that have newer versions and what to run (`piece_notes`, never a failure);
  - no longer flags an address inside a comment as an outside file (the pieces' copy of three.js has one).
- **Bot matches** (`play-locally --bot-player-count`) play as the same bench players every run (Bot 1, Bot 2…), so
  their saves carry over, and pass a game whose game server runs no rooms, without waiting for one.
