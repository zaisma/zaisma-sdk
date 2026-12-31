# Changes

## 1.7.1

- seenDistanceM takes what the clock says as a third argument, for a piece that asks of hundreds of places in one frame and reads it once.

## 1.7.0

- nearestEyeM(toM, into) answers where the camera nearest a place is and which way it looks, as last drawn, for what happens to the eye itself: going under water, or into smoke.

## 1.6.0

- One language for the whole page: pageLanguage() says which it is and tells pieces when it changes, and openWords() gives a piece words of its own in other languages.

## 1.5.4

- The message for a piece made with something that isn't an object is written in plain letters, so the file takes half the memory where it's loaded.

## 1.5.3

- noteGraphicsWork says what a piece's own passes take the graphics card, so the frame ledger counts them and the picture's size leaves room for them.

## 1.5.2

- Asking the game's clock again in the same frame costs nothing.

## 1.5.1

- noteRoomMessage and takeNetworkWork count the time a page spends reading room messages, for the engine's frame panel.

## 1.5.0

- One game clock for the page (gameClock): slow motion, hit-stops, freezes and pauses set once, followed by every piece; online only what each player sees and hears slows unless the game shares the pace.

## 1.4.2

- takeWork and showView make nothing a frame: takeWork answers the same object at every take, written over by the next
