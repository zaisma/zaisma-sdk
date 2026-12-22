# Changes

## 1.5.2

- Asking the game's clock again in the same frame costs nothing.

## 1.5.1

- noteRoomMessage and takeNetworkWork count the time a page spends reading room messages, for the engine's frame panel.

## 1.5.0

- One game clock for the page (gameClock): slow motion, hit-stops, freezes and pauses set once, followed by every piece; online only what each player sees and hears slows unless the game shares the pace.

## 1.4.2

- takeWork and showView make nothing a frame: takeWork answers the same object at every take, written over by the next
