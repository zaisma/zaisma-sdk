# Motion starter: tennis

The Zaisma Open: tennis played with the phone as the racket's grip: its top points up the racket to the head and its screen faces the way the strings do. The racket on the court turns as the phone does, and a swing in time always meets the ball: your player steps, stretches and brings the racket to it. Hold the big button to toss, and swing to serve; without a phone, a click or a finger held still for a moment tosses. Play a rival across the net, a friend's phone on one screen, whoever's waiting online, or a friend on their own screen from a link. Without a phone, the mouse or a finger holds the racket.

```
npx @zaisma/cli pieces add @zaisma/tennis
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A whole match:** one short set, first to four games by two, deuce and advantage, a tiebreak at four all, two serves, lets, and a scoreboard.
- **The phone is the racket's grip:** the racket is turned as the phone is, a tilt for a tilt, smoothed only while it's held still. With a camera, Zaisma follows the phone's screen too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), so the racket is where it's held: at the chest or out at arm's length, low or high, up over the head to serve. The phone is in whichever hand is nearest it. Without one, the arm and body are worked out to hold it where it's turned. The phone buzzes on every hit.
- **A swing in time always hits:** the player gives when, how hard and which way; the game does the reaching. Their character steps, stretches and brings the racket to the ball. Hard is how sharp the swing is, never how far it goes, so a flick of a bent arm in a small room is as good as a full one. Timing is the skill: on the moment, the shot goes clean, hard and where it's aimed; a bit early or late, it goes over soft and off its line, there to be punished; far too early, far too late or not at all, it's missed. Standing still never hits.
- **A serve that lands:** the toss goes up in front of you and the server stands still under it; swing whenever it looks right, and the racket's brought to it. No swing gives the ball back, with no fault.
- **Everyone as themselves:** you, and a friend online, play as your own Zaisma avatar (`look/avatar.js`); the rivals keep their own looks.
- **Players who run to the ball:** each shot's flight is worked out as it's hit, and the player runs to where it can be met, high balls taken on the rise.
- **A real ball:** drag, topspin and slice, bounces off the hard court, clips off the net tape, and the lines called where it lands.
- **Three rivals,** Easy, Club and Pro, each with its own pace, aim, angles and mistakes. A short ball gets put away.
- **A city stadium on a sunny afternoon:** a tall dark-green wall round the court, as at a show court, so the ball is seen against it; above it a crowd in summer clothes that cheers and does the wave, big screens with the score, shade roofs, flags, a park and towers beyond, lit by `@zaisma/lighting`.
- **Made to feel good:** a camera that eases forward and up while the ball is on the far half, so it's followed all the way, then settles behind you before it arrives, your body out of its way, and holds still while you swing; a close camera beside the server, level with the toss; a ring where you'll meet the ball that shuts as it arrives, and bursts gold on a clean hit; a plain ball with a short trail and a ring where it will bounce; hit bursts and swing streaks, the rival's shots heard across the court, a serve speed gun, broadcast calls, an intro and a winner's moment, the Zaisma Open's own theme, and a coach that shows each stroke until you play it.
- **Built on pieces:** sound and music from `@zaisma/sound`, the mouse, finger, keys and gamepad from `@zaisma/input`, the menu and its settings from `@zaisma/game-menu`, the hit flashes, bounce puffs and fireworks from `@zaisma/effects`. On a computer: the mouse is the racket, a click serves, Space or a gamepad's A serves and swings. On a phone: a finger drags the racket, and held still for a moment serves.

## Playing online

Find a match puts you in a listed room with a free seat, or opens one, through Zaisma's quick join. Until someone comes you warm up against the solo rival, with a chip at the top saying it's looking; when they come, the warm-up stops and the match starts.

Play a friend makes a private room and shows a link to send. The friend opens it, presses Join your friend, and the two play a match across the net, each on their own screen, each with their own phone, mouse or finger.

- **Your own swing answers at once.** Your shot leaves your racket on your screen the moment you hit it and goes to the judge, who passes it on to your friend straight away.
- **The game server is the judge.** It runs its own copy of the point a quarter of a second behind, takes a shot only if the ball was there to be hit, by the side it was coming to, and calls every bounce, net, let and fault, second serves included. Neither player's game can call a point for itself, so a slow connection never costs anyone a point it didn't lose.
- **What each player sees:** the other player as their game sends them, drawn a moment behind and smoothed; their shot arrives eased onto its path instead of jumping.
- **Self-hosting:** the room link can point at your own server, and `zaisma-server/` runs there as it does on Zaisma. With no server code at all, the room's maker's game is the judge.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the play menu, the game menu's settings, the phones joining, finding a match, a friend's room, the match point by point, and the result. |
| `play.js` | A match, drawn: the players, their arms and rackets, the ball, its trail, the bounce marks and the camera. |
| `hit-view.js` | The camera as a ball comes to you, and the meeting ring. |
| `rally.js` | One point: the serve, the rally, running to the ball, the rivals, and the call that ends it. |
| `court.js` | The court's lines and the ball's flight, and aiming a shot to land where it's sent. |
| `swing.js` | A swing read from how the racket's moved: when, how hard and which way, and the racket carried to the ball. |
| `racket.js` | Where the racket is, as the phone is held. |
| `hands.js` | How the racket is turned: as the phone is, or from the mouse or a finger. |
| `rules.js` | Scoring a set. |
| `online-game.js` | Your side of a friend's match: your shots out at once, theirs in, the judge's calls. |
| `online.js` | The judge of a friend's match, and the words between the two games. |
| `zaisma-server/` | The game server: the judge, run on Zaisma or your own server. `online.js`, `rally.js`, `swing.js`, `court.js`, `racket.js`, `hands.js` and `rules.js` there are the same files as the game's: copy them again when you change them. |
| `sound.js` | The strings, the bounce, the net and the crowd, placed where they happen, through the sound piece. |
| `sounds/` | The game's own sound library: its sounds and the Zaisma Open's theme, checked and built by the sound piece. |
| `music.js` | The music: the theme's sections and cues for each moment, made as it plays, nothing to download or license. |
| `coach.js` | The moving pictures that show each stroke until you play it. |
| `look/` | How it looks: the court and its sunny day (`court.js`, lit by `@zaisma/lighting`), the stadium, crowd and city (`stadium.js`), the players and rackets (`players.js`), and the hit effects (`effects.js`). Swap these to make it your own. |

## Make it yours

The match is the Zaisma Open: its crest is on the title screen (`index.html`), and its name on the stadium's boards and screens (`look/stadium.js`). Put your own there. Then `look/`: the court's colours, the stadium, the players' clothes and rackets. How swings are read and timed is a few numbers at the top of `swing.js`; the rivals are at the top of `rally.js`. A longer set is one number at the top of `rules.js`.
