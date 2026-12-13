# Motion starter: tennis

Tennis played with a phone held like a racket's grip. Swing forehands and backhands as the ball comes; hold the big button to toss and swing to serve. Play a rival across the net, a friend's phone on one screen, or a friend on their own screen from a link. With a camera, Zaisma follows the phone's screen too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), and a swing is the arm's: a racket goes no faster than the hand moves it, so a flick of the wrist is a soft shot. Without a phone, the mouse or a finger swings: swipe across as the ball comes.

```
npx @zaisma/cli pieces add @zaisma/tennis
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A whole match:** one short set, first to four games by two, deuce and advantage, a tiebreak at four all, two serves, lets, and a scoreboard.
- **The phone as the racket:** the harder the swing, the faster the ball. When it's met says where it goes: early pulls it across, late pushes it wide, and too early or late misses or sprays it out. Brushing up the ball gives topspin, which dips it in; high to low slices it. The phone buzzes on every hit. The player's arm and racket follow the phone.
- **Players who run to the ball:** each shot's path is worked out the moment it's hit, and the player runs to meet it, so a player's whole game is the swing.
- **A real ball:** drag, topspin and slice, bounces off the hard court, clips off the net tape, and the lines called where it lands.
- **Three rivals,** Easy, Club and Pro, each with its own pace, aim, angles and mistakes. A short ball gets put away.
- **A stadium** at dusk: a crowd that cheers, floodlights, and sound made as it plays.

## Playing a friend

Play a friend makes a private room and shows a link to send. The friend opens it, presses Join your friend, and the two play a match across the net, each on their own screen, each with their own phone, mouse or finger.

- **Your own swing answers at once.** Your shot leaves your racket on your screen the moment you hit it and goes to the judge, who passes it on to your friend straight away.
- **The game server is the judge.** It runs its own copy of the point a quarter of a second behind, takes a shot only if the ball was there to be hit, by the side it was coming to, and calls every bounce, net, let and fault, second serves included. Neither player's game can call a point for itself, so a slow connection never costs anyone a point it didn't lose.
- **What each player sees:** the other player as their game sends them, drawn a moment behind and smoothed; their shot arrives eased onto its path instead of jumping.
- **Self-hosting:** the room link can point at your own server, and `zaisma-server/` runs there as it does on Zaisma. With no server code at all, the room's maker's game is the judge.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, a friend's room, the match point by point, and the result. |
| `play.js` | A match, drawn: the players, their arms and rackets, the ball, its trail, the bounce marks and the camera. |
| `rally.js` | One point: the serve, the rally, running to the ball, the rivals, and the call that ends it. |
| `court.js` | The court's lines and the ball's flight, and aiming a shot to land where it's sent. |
| `swing.js` | How a swing is read: from a phone's turn, or from the mouse or a finger. |
| `rules.js` | Scoring a set. |
| `online-game.js` | Your side of a friend's match: your shots out at once, theirs in, the judge's calls. |
| `online.js` | The judge of a friend's match, and the words between the two games. |
| `zaisma-server/` | The game server: the judge, run on Zaisma or your own server. `online.js`, `rally.js`, `court.js` and `rules.js` there are the same files as the game's: copy them again when you change them. |
| `sound.js` | The strings, the bounce, the net, the crowd. |
| `look/` | How it looks: the stadium and the players. Swap these to make it your own. |

## Make it yours

Start with `look/`: the court's colours, the stadium, the players' clothes and rackets. How a swing becomes a shot is in `rally.js` (`swingOf`); the rivals are a few numbers at its top. A longer set is one number at the top of `rules.js`.
