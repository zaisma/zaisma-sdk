# Paddle Up 1.1: the pickleball starter becomes a game of its own

The motion starter is now Paddle Up, a pickleball club at golden hour. Play singles or doubles, against the club's computer players or online with strangers or friends. Your own body drives your player while the game walks them to the ball, and a swing hits as hard as you swing it. The camera follows how a point is played, and the game has its own sound and its own look.

![Before: 1.0's stadium, with the player see-through](release-notes/before.webp)

![After: doubles at the club, with the paddle in the hand and the court ahead in view](release-notes/doubles.webp)

## What changed

- **Online, singles and doubles.** A Play board picks singles or doubles, then the club or online. Find a match puts you with whoever's waiting for the same game, and you warm up against the computer until the room fills. Play a friend makes a private room with a link: two players in singles, four in doubles, the third to join on your side. One judge, the game server, rules on every point for all four, and each game shows its own player at the near end. In a four-player test room, all four games kept the same score through the whole game.
- **The game menu and social kit, in the club's colours.** The game menu holds sound, settings and leave, and pauses a game against the computer. Online, the social kit adds name tags over heads, chat with the club's phrases (Nice shot!, Yours!, Good game) and the player list.
- **Doubles.** You and a computer partner against two rivals, picked on the Play board. It's scored as doubles is, with the server's number (from 0–0–2): both partners serve in turn, and a pair swaps courts on each point it wins. Computer players decide who takes each ball. They grow impatient in long dink rallies and tire in long rallies, so every point ends: across 862 simulated doubles points, none stalled, and the two sides won 424 and 438.
- **Your body, whole.** Your player is never see-through. With the camera on, your own body moves the character, and the paddle stays in its hand's grip. Passing the phone to your other hand passes the paddle with it, in one move.
- **A swing hits as hard as it's swung.** The paddle's speed at the ball comes from the phone's own turn, read every frame. It no longer depends only on where the camera sees your hand, which it sees less often and smooths. In a test of a 15 radians-a-second forehand run through the game's own paddle, a camera-tracked swing reached 17.4 m/s at the face, up from 6.0.
- **The camera is the tennis starter's, on a pickleball court.** It sits behind you, out to the side the ball comes on. On the serve it drops low behind the server. It moves to where your paddle will meet the ball, eases forward while the ball is deep on the far side, and tilts up after lobs. The far baseline never leaves the picture, and you never stand between the camera and a ball coming to you.
- **Game feel.** A put-away holds play for a beat, and a winner plays out slowed (never online). Your kitchen line glows while you stand in the kitchen with a ball you mustn't volley.
- **Sound through `@zaisma/sound`**, from a library of the game's own: the paddle's pock from a dink to a smash, the bounce, the net and the swing. Each is placed where it happens.
- **Without a phone**, the mouse, the keyboard, a gamepad and touch all drive the paddle through `@zaisma/input`.

## Taking it

It's a template: `npx @zaisma/cli pieces add @zaisma/pickleball` copies 1.1 into a new game, and those files are the game's own from then on. It needs four more pieces than 1.0, `@zaisma/sound` 1.4, `@zaisma/input` 1.16, `@zaisma/game-menu` 1.5 and `@zaisma/social-kit` 1.2; `pieces add` brings them. A game started from 1.0 keeps its copy. To take these changes, compare its files with 1.1's (`play.js`, `rally.js`, `main.js`, `paddle.js` and `hands.js` hold most of them). Copy `online.js`, `rally.js`, `court.js`, `paddle.js`, `hands.js` and `rules.js` into `zaisma-server/` too, since they're the same files there.

## What breaks

Nothing for a game already made: its copy doesn't change. In a game that takes the new files:

- The mouse's paddle has moved from `hands.js` to `pointer-hand.js`.
- `sound.js` no longer has `cheer` or `hush`, because the club makes no crowd sound.
- The scene is the club, not the stadium.
- A room online says its size when it's made (`joinData`'s `seatCount`, 2 or 4), and the judge's word on the game names its winners by team (`rallyWinnerSides`) and gives each seat's court in doubles (`seatCourtSides`). A game server from 1.0 and a game from 1.1 can't play each other, so update both together.
