# Motion starter: tennis

Tennis played with a phone held like a racket's grip. Swing forehands and backhands as the ball comes; press the big button to toss and swing to serve. Play a rival across the net, or a friend's phone on one screen. Without a phone, the mouse or a finger swings: swipe across as the ball comes.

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

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, the match point by point, and the result. |
| `play.js` | A match, drawn: the players, their arms and rackets, the ball, its trail, the bounce marks and the camera. |
| `rally.js` | One point: the serve, the rally, running to the ball, the rivals, and the call that ends it. |
| `court.js` | The court's lines and the ball's flight, and aiming a shot to land where it's sent. |
| `swing.js` | How a swing is read: from a phone's turn, or from the mouse or a finger. |
| `rules.js` | Scoring a set. |
| `sound.js` | The strings, the bounce, the net, the crowd. |
| `look/` | How it looks: the stadium and the players. Swap these to make it your own. |

## Make it yours

Start with `look/`: the court's colours, the stadium, the players' clothes and rackets. How a swing becomes a shot is in `rally.js` (`swingOf`); the rivals are a few numbers at its top. A longer set is one number at the top of `rules.js`.
