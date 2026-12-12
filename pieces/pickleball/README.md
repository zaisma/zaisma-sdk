# Motion starter: pickleball

Pickleball played with the phone as the paddle: its top is the paddle's tip and its screen the face. The paddle on the court is turned exactly as the phone is, and the ball is hit only when it meets the face, coming off it as it comes off a real paddle. Play a rival across the net, or a friend's phone on one screen. Without a phone, the mouse or a finger holds the paddle.

```
npx @zaisma/cli pieces add @zaisma/pickleball
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **The phone is the paddle:** the paddle is turned as the phone is, a tilt for a tilt, smoothed only while it's held still. With a camera, Zaisma follows the phone's screen too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), so the paddle is where it's held: at the chest or out at arm's length, low or high, tucked in or across the body. Without one, the arm and body are worked out to hold it where it's turned. The ball has to meet the face. A harder swing sends it faster, the face aims it, low to high lifts it with topspin and high to low chops it. A still paddle only blocks, and a paddle moving backward sends the ball backward. Shots get a little help over the net; where they go across the court stays the player's.
- **A serve you can reach:** the drop puts the ball just in front of the paddle's face, wherever it's held.
- **Players who move to the ball:** each shot's flight is worked out as it's hit, and the player runs to where it can be met and stoops or stretches to its height, so it comes through the paddle's swing. The swing is the player's.
- **The rules:** a drop serve into the service court across, past the kitchen line; the two-bounce rule; no volleys from the kitchen; side-out scoring to 11, winning by 2.
- **A real ball:** drag, topspin and backspin, low bounces, clips off the net tape, and the lines called where it lands.
- **Three rivals,** Easy, Club and Pro: deep returns while the bounces are played, then dinks, drops, drives and put-aways.
- **A stadium** at dusk: a crowd that cheers, floodlights, and sound made as it plays.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, the game rally by rally, and the result. |
| `play.js` | A game, drawn: the players bending to the ball, their arms reaching the paddles where the rally has them, the ball and the camera. |
| `rally.js` | One rally: the serve, where players go, the rules, the rivals, and the call that ends it. |
| `paddle.js` | The paddle, and the ball meeting it. |
| `court.js` | The court's lines and the ball's flight, and aiming a rival's shot. |
| `hands.js` | How the paddle is turned: as the phone is, or from the mouse or a finger. |
| `rules.js` | Scoring a game. |
| `sound.js` | The paddle's pock, the bounce, the net, the crowd. |
| `look/` | How it looks: the stadium and the players. Swap these to make it your own. |

## Make it yours

Start with `look/`: the court's colours, the stadium, the players' clothes and paddles. How a paddle sends the ball is a few numbers at the top of `paddle.js`; the rivals are at the top of `rally.js`. The same paddle makes table tennis or tennis: change the court, the ball and the paddle's size.
