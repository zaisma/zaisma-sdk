# Changes

## 1.3.2

- Light bounces between surfaces again, as before lighting 7.1 turned it off by default. It takes about twice the graphics card's work and holds 60 frames a second on a laptop with built-in graphics; for less, take bounceEnabled out of play.js.

## 1.3.1

- A match between two rooms starts again when a friend who left comes back; before, it waited forever. Game calls show in a rematch, a second phone in a seat gets its button names, a player who couldn't be dressed no longer stops every later match, and the big screens are drawn only when they change.

## 1.3.0

- A swing in time always meets the ball: your player steps and stretches to it, and short swings in a small room count in full. Serves land, the camera settles before the ball arrives, a ring shows when to swing, and everyone plays as their own Zaisma avatar.

## 1.2.7

- Accepts @zaisma/lighting 7 alongside prior versions.

## 1.2.6

- Accept @zaisma/net 3 and @zaisma/body 6 alongside prior versions.

## 1.2.5

- zaisma-server/hands.js is the game's hands.js again (its copy had fallen behind on the phone's controls, which the server doesn't use).

## 1.2.4

- Takes lighting 6 too, so it sits in a collection beside pieces that need it.

## 1.2.3

- The toss names the pad's A, which serves through swing, so Zaisma's check no longer says nothing on a controller presses toss.

## 1.2.2

- The phone remote is gripped as a paddle (pickleball) or a racket (tennis): its buttons sit low, under the thumb, off the edges the hand wraps round.

## 1.2.1

- Works with lighting 4.2 and newer as well as 5, so it sits in the Motion games collection beside the sword fight starter.

## 1.2.0

- The Zaisma Open: a sunny city stadium with tall walls round the court, a cheering crowd and big score screens, a bigger racket, a coach for each stroke, broadcast calls, an intro and a winner's moment. A Play menu with Solo and Online, where Find a match pairs you while you warm up. Built on the sound, input, game menu and effects pieces, with its own sounds and theme. A camera that follows the ball to the far court and back to where your racket meets it, a serve camera level with the toss, a clearer ball, hold to serve on a phone, and gamepad play.

## 1.1.0

- The camera follows the phone (the tracked tool), and a swing is the arm's: the racket goes no faster than the hand moves it, so a flicked wrist is a soft shot; the rise is the hand's.

## 1.0.2

- A phone serves only when its big button is held for a moment, so a thumb brushing the screen while gripping the phone doesn't toss the ball.
