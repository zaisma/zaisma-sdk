# Motion starter: Paddle Up

Paddle Up is pickleball at a club at golden hour, played with the phone as the paddle: its top is the paddle's tip and its screen the face. The paddle on the court is turned exactly as the phone is, and the ball is hit only when it meets the face, coming off it as it comes off a real paddle. Play singles against a rival, or doubles with a computer partner against two; a friend's phone on one screen; or online, singles or doubles, with strangers or with friends from a link. Without a phone, the mouse or a finger holds the paddle.

```
npx @zaisma/cli pieces add @zaisma/pickleball
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **The phone is the paddle:** the paddle is turned as the phone is, a tilt for a tilt, smoothed only while it's held still. With a camera, Zaisma follows the phone's screen too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), so the paddle is where it's held: at the chest or out at arm's length, low or high, tucked in or across the body. The phone is in whichever hand is nearest it, and the arm's length is the longest the camera saw lately. Without one, the arm and body are worked out to hold it where it's turned.
- **A swing in time always hits:** the player gives when, how hard and which way; the game does the reaching. Their character steps, stretches and brings the paddle to the ball. Hard is how sharp the swing is, never how far it goes, so a flick of a bent arm in a small room is as good as a full one. Timing is the skill: on the moment, the shot goes clean, hard and where it's aimed; a bit early or late, it goes over soft and off its line, there to be punished; far too early, far too late or not at all, it's missed. Standing still never hits.
- **A serve that lands:** the button drops the ball in front of you; swing whenever it looks right, and the paddle's brought to it. No swing gives the ball back, with no fault.
- **Players who move to the ball:** each shot's flight is worked out as it's hit, and the player runs to where it can be met and stoops or stretches to its height. A ball that must bounce is waited for, so an early swing at it never loses the point.
- **The rules:** a drop serve into the service court across, past the kitchen line; the two-bounce rule; no volleys from the kitchen; side-out scoring to 11, winning by 2. In doubles both partners serve in turn, the pair swaps courts on each point it wins, and the score is called with the server's number, from 0–0–2.
- **Doubles:** you and a computer partner against two rivals. Each pair works out who takes each ball, the receiver's partner waits up at the kitchen, and down the middle is a shot of its own.
- **A real ball:** drag, topspin and backspin, low bounces, clips off the net tape, and the lines called where it lands.
- **Three rivals,** Easy, Club and Pro: deep returns while the bounces are played, then dinks, drops, drives and put-aways. A long dink rally makes them impatient, and a long rally wears on them.
- **Your body moves your player:** with a camera, your player leans, reaches, ducks and jumps as you do, while the game walks them to the ball.
- **A meeting ring** hangs where you'll meet the ball and shuts as it arrives: swing as it closes. It bursts when you hit, gold when it was clean.
- **Everyone as themselves:** you, and everyone online, play as your own Zaisma avatar (`look/avatar.js`); the computer's players keep their own looks, and the paddles' colors show the sides.
- **A camera that shows the ball:** before the ball arrives it has settled behind you, your body out of the ball's way, and it holds still while you swing; between shots it follows the rally.
- **Game feel:** a put-away holds for a beat, a winner plays out slowed and your kitchen line glows when you'd fault by volleying.
- **The club:** three courts in a park at golden hour from `@zaisma/parts`, string lights, a clubhouse terrace of members, lit by `@zaisma/lighting`.
- **Its own sound** through `@zaisma/sound`, a library of its own in `sounds/`: the paddle's pock from a dink to a smash, the bounce, the net and a whoosh, each placed where it happens; the club makes no crowd sound until it has recorded people.
- **Its own look:** a club-sign style for the title, the Play board, score and calls (cream, forest green and brass), a logo, and a loading screen with a ball bouncing on a paddle. The game menu (`@zaisma/game-menu`: sound, settings, leave) and, online, the social kit (`@zaisma/social-kit`: name tags over heads, chat with the club's phrases, the player list) wear the same colours and lettering.

## Playing online

Play opens a board: singles or doubles, then the club's computer players or online. Online, **Find a match** puts you in a room with whoever's waiting for the same mode (a warm-up against the computer plays until it fills), and **Play a friend** (**Play friends** in doubles) makes a private room with a link to send. Friends who open it press Join them and play across the net, or beside you, each on their own screen with their own phone, mouse or finger. In doubles the room's maker and the third to come share a side, against the second and the fourth.

- **Your own swing answers at once.** Your shot leaves your paddle on your screen the moment you hit it and goes to the judge, who passes it on to everyone straight away.
- **Doubles partners in different rooms:** each game walks its own player to a ball they could both take, so a close one is never left for each other; if both hit it, the first hit counts on every screen.
- **The game server is the judge.** It runs its own copy of the rally a quarter of a second behind, takes a shot only if the ball was there to be hit, by the side it was coming to, and calls every bounce, net and fault. Neither player's game can call a point for itself, so a slow connection never costs anyone a point it didn't lose.
- **What each player sees:** the other player as their game sends them, drawn a moment behind and smoothed; their shot arrives eased onto its path instead of jumping.
- **Self-hosting:** the room link can point at your own server, and `zaisma-server/` runs there as it does on Zaisma. With no server code at all, the room's maker's game is the judge.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the Play board, the phones joining, a room online, the game rally by rally, the result, and the game menu and social kit in the club's colours. |
| `play.js` | A game, drawn: the players bending to the ball, their arms reaching the paddles where the rally has them, the ball and the camera. |
| `hit-view.js` | The camera as a ball comes to you, and the meeting ring. |
| `rally.js` | One rally: the serve, where players go, the rules, the rivals, and the call that ends it. |
| `swing.js` | A swing read from how the paddle's moved: when, how hard and which way, and the paddle carried to the ball. |
| `paddle.js` | Where the paddle is, as the phone is held. |
| `court.js` | The court's lines and the ball's flight, and aiming a rival's shot. |
| `hands.js` | How the paddle is turned as the phone is. |
| `pointer-hand.js` | The paddle without a phone, through `@zaisma/input`: the mouse, the keyboard, a gamepad or a finger. |
| `rules.js` | Scoring a game, singles or doubles. |
| `online-game.js` | Your part of a game online, singles or doubles: your shots out at once, everyone else's in, the judge's calls. |
| `online.js` | The judge of a game online, its seats (two or four), and the words between the games. |
| `zaisma-server/` | The game server: the judge, run on Zaisma or your own server. `online.js`, `rally.js`, `swing.js`, `court.js`, `paddle.js`, `hands.js` and `rules.js` there are the same files as the game's: copy them again when you change them. |
| `sound.js` | The club's sound, through `@zaisma/sound`. |
| `sounds/` | The game's sound library: each sound a score to read and tune (`node pieces/@zaisma/sound/check.mjs sounds --build` checks and builds it). |
| `look/` | How it looks: the club (`club.json`, a place for `@zaisma/parts`), its light, the court, the players and the logo. Swap these to make it your own. |

## Make it yours

Start with `look/`: the club, its light, the court's colours, the players' clothes and paddles. How swings are read and timed is a few numbers at the top of `swing.js`, and how hard a shot goes at the top of `rally.js`; the rivals are at the top of `rally.js`. The same paddle makes table tennis or tennis: change the court, the ball and the paddle's size.
