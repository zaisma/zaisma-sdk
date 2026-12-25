# Changelog: @zaisma/sdk

What changed in each version, newest first. Every version keeps what games already call working.

## 1.37.0

- Player settings have languageCode and voiceLanguageCode: the language a player picked in any game's menu, kept for every game.

## 1.36.0

- Zaisma.page.safeArea says how far the notch, the clock and the home bar reach into the game, with a safeArea event as the phone turns.

## 1.35.5

- Upkeep: nothing a game needs to change.

## 1.35.4

- Upkeep: nothing a game needs to change.

## 1.35.3

- Real-time rooms over WebSockets open a second lane for latest-only updates so a single lost packet on weak mobile or busy Wi-Fi connections no longer stalls the room, while keeping reliable messages and ordering intact.

## 1.35.2

- Upkeep: nothing a game needs to change.

## 1.35.1

- Upkeep: nothing a game needs to change.

## 1.35.0

- Achievements: Zaisma.achievements.list and award. An avatar wearing something newer than the game's character piece comes in the closest one the game has.

## 1.34.1

- The default avatars wear the new hairstyles and new skin tones.

## 1.34.0

- The player's settings say more of how to draw: graphicsMode can be "ultra", and frameRateMode, maximumFramesPerSec, shadowsMode, effectsMode, reflectionsMode and motionBlurMode are new.

## 1.33.1

- Upkeep: nothing a game needs to change.

## 1.33.0

- Two of the player's own settings: cameraMotionPct and firstPersonFieldOfViewPct.

## 1.32.2

- Upkeep: nothing a game needs to change.

## 1.32.1

- Upkeep: nothing a game needs to change.

## 1.32.0

- Zaisma.avatarItems: list the avatar items a player owns in your game, grant one from the page where you switched page grants on, and show what they earned (showEarned offers a guest signing in); a profile carries the avatar items worn in its look (wornAvatarItems).

## 1.31.0

- Guests buy items too: Zaisma.items.owns, owned and the purchase event work for a guest who bought in that browser, with no change to a game.

## 1.30.2

- Upkeep: nothing a game needs to change.

## 1.30.1

- Upkeep: nothing a game needs to change.

## 1.30.0

- zaismaPhoneLink.showGameScreen, hideGameScreen and showFace, and window.zaismaScreenLink on a game's own page shown on a phone. A phone's pointer presses into a game's menu drawn in a shadow root, as a mouse does. showFace takes "controller" too.

## 1.29.1

- `Zaisma.player.getAvatar`'s notes say the character piece dresses players in their avatar by default.

## 1.29.0

- Game voice holds up better: each voice keeps at least 200 ms buffered, so a Wi-Fi stall plays a little late instead of cutting out, and the microphone cancels the echo of everything the computer plays where the browser can (Chrome 141 and newer), the game's sound included.

## 1.28.0

- Players on the same Wi-Fi connect straight to each other by names their network hides; and Zaisma's page can muffle a game's sound (a lowpass, voices kept clear) while it waits for a player's phone.

## 1.27.0

- Zaisma.playerSettings has resolutionMode and resolutionPct.

## 1.25.0

- **A player's avatar, for a game that chooses it.** `Zaisma.player.getAvatar()` gives this tab's player's look, and
  `getAvatar(playerId)` anyone's: an account's is the look they keep on Zaisma (a random one until they choose), a
  guest's is random for the time they play, made from their guest ID so every tab in the room draws them the same and
  nothing about them is kept or sent. Dress a character in it with `@zaisma/character`'s `dressAvatar`. No game has to.
- **Profiles carry the look and the headshot.** `getProfile` answers `avatar` and `headshotUrl` too.

## 1.24.0

- **Messages that come before your listener are kept for it.** A `message` or `bytes` event a room gets before the game
  calls `room.on("message")` (or `room.on("bytes")`), such as one the game server sends in `onJoin`, is held and handed to
  the first listener as it's added, in order. Up to 200 are held per event; past that the oldest goes, and the console
  says so once. A console warning says so too when held messages wait over 10 seconds for a listener.
- **A room taken over by another tab says so.** When the same player joins the room from somewhere else (another tab
  or device), the room this tab had emits `replaced`, `{ message }`, and then the player's leaving, as `left` does,
  where before it closed with no event. `room.on("replaced", …)` is in the types.
