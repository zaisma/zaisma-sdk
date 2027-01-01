# Covers that show your game

The cover guide, also at [zaisma.com/developers/covers](https://zaisma.com/developers/covers) with its pictures (`brand/cover-guide/`). Keep the two in step (`apps/site/src/cover-guide.ts`; the sizes come from `LISTING_MEDIA_GUIDE` in `packages/core/src/trailers.ts`).

Give your game two things and Zaisma does the rest: **key art**, your game's own picture with no words on it, and a **logo** on a clear background. Zaisma shows the art at full strength on its big cards, your game page and the loading screen, lays your logo on it, and makes every cover from the two. This guide is advice from what tends to work, none of it required: the style, words and look are yours, and a cover you made yourself always takes the made one's place. The only rules for pictures and titles are the content rules and no fake rewards, at the end.

## Sizes, and where each shows

What to make each picture and video at, and the widths Zaisma draws it at in each place, on a phone (320 to 430 px wide) and a big screen (1440 to 2560 px wide). A sharp screen has two or three pixels to each of those, which the sizes to make them at allow for. A cover and a square cover each come large and, if you like, small (`add_image` with `is_small`): small cards draw the small one, read at a glance, and bigger ones draw the large one, with room for art. Without a small one, the large one is drawn everywhere.

### Key art

**Make it at** 3840 by 2160 px (1.3 to 2.4 times as wide as tall), at least 1600 wide. Your game's own picture, with no words on it. It's cropped to every shape it fills, so mark the point to keep: a face, or the middle of the action.

- **Home, the big cards:** the card's width on a phone, 440 to 1600 px on a big screen.
- **Game page, behind the glass and its first screen:** the whole screen on a phone, the whole screen on a big screen.
- **Loading and Play:** the whole player on a phone, the whole player on a big screen.

### Tall key art (optional)

**Make it at** 1440 by 2560 px (1.3 to 2.4 times as tall as wide), at least 1200 tall. The same world made for a phone held upright. Keep your subject in its top half: your logo and Play cover the bottom. An upright phone shows it with no video over it. Without it, phones show the wide one, cropped round its point.

- **Home's big card, the game page and loading:** the whole card or screen on a phone, not shown on a big screen.

### Logo

**Make it at** 1600 px wide or more, a PNG or WebP with nothing behind the letters. Your game's name, drawn your way. Zaisma lays it on the key art and never prints the title beside it. The empty edges are cut off for you.

- **On your key art, everywhere it shows:** up to the card's width on a phone, up to 580 px on a big screen.

### Cover (large)

**Make it at** 2560 by 1440 px (16:9), at least 1280 by 720. Your game's wide picture, made for you from your key art and logo; send one only to use your own, and send a square cover with it. The large one has room for art.

- **Home, the big cards (when there's no key art or background):** the card's width on a phone, 440 to 1600 px on a big screen.
- **Game page, first in the gallery (after a trailer):** 236 to 306 px on a phone, 790 to 960 px on a big screen.
- **Home, This week's cards (when there's no small cover):** 136 to 196 px on a phone, 330 to 410 px on a big screen.
- **Home, every row of games (on a phone, your square cover):** not shown on a phone, about 340 to 620 px on a big screen.
- **Game page rows (when there's no small cover):** 108 to 314 px on a phone, 183 to 256 px on a big screen.

### Cover (small, optional)

**Make it at** 960 by 540 px (16:9, like the large one), at least 640 by 360. Read at a glance: every wide card no wider than 960 device pixels draws it, and the large cover keeps the big spaces, except a featured game on a screen that isn't sharp, which draws the small one too. Without one, the large cover is drawn on cards too.

- **Home, every row of games, on a screen that isn't sharp:** not shown on a phone, about 340 to 620 px on a big screen.
- **Game page rows:** 108 to 314 px on a phone, 183 to 256 px on a big screen.
- **Home, This week's cards:** 136 to 196 px on a phone, 330 to 410 px on a big screen.

### Square cover (large)

**Make it at** 1024 by 1024 px, at least 512 by 512. What players browse by: your game on Browse, and in home's rows on a phone. Compose it for a square, your subject big and your game's name whole on it, never your wide cover cropped. Made for you from your key art and logo; if you sent your own cover, send this too. Without one, your wide cover shows there whole but small, on its own colors blurred.

- **Browse:** about 105 px in a list, 140 px in a row on a phone, about 180 to 320 px on a big screen.
- **Home, every row of games (on a computer, your wide cover):** about 140 to 190 px on a phone, not shown on a big screen.
- **A player's games and the guide's games, three across:** about 80 to 130 px on a phone, about 100 to 160 px on a big screen.
- **Small cards: search results, friends playing, a player's card:** 64 px on a phone, 64 px on a big screen.

### Square cover (small, optional)

**Make it at** 480 by 480 px, at least 256 by 256. Read at a glance at its smallest; drawn wherever the square is needed no wider than 480 device pixels, which is most phones and any screen that isn't sharp. Without one, the large square is drawn.

- **Every square card above:** 64 to 190 px on a phone, 64 to 320 px on a big screen.

### Icon (optional)

**Make it at** 256 by 256 px, at least 128 by 128. Your game where Zaisma draws it tiny: a notice's tile and an inbox row. Made to read at that size: one bold shape or your logo's mark, no small words. Without one, your small square cover shows there, else your square cover, else your cover's middle.

- **A notice over a game, its picture:** 38 px on a phone, 46 px on a big screen.
- **The inbox and the guide's inbox, each row's tile:** 44 px on a phone, 44 px on a big screen.

### Gallery picture

**Make it at** 2560 by 1440 px, at least 1280 by 720 (or 720 by 1280 upright). Any picture of the game, made or captured, with or without words. The game page's gallery shows each in turn by itself, and opens it large when pressed.

- **Game page, the gallery's large space:** 236 to 306 px on a phone, 790 to 960 px on a big screen.
- **Game page, the row under it:** 92 px on a phone, 139 to 156 px on a big screen.
- **The light box, pressed:** the screen's width on a phone, up to 960 px on a big screen.
- **Home, the featured game, after its cover and video:** 240 to 310 px on a phone, 880 to 1070 px on a big screen.

### Key art video

**Make it at** 1920 by 1080 px MP4 (H.264), up to 30 seconds and 40 MB. Optional: your key art, moving. A silent loop of one calm scene over your key art, on home's stage cards and behind your game page's first screen. Not the trailer or a cut of it. No words on it, and nothing where your logo and Play sit, in its bottom left. Without one, a trailer file of your own stands in there. A phone held upright shows your tall key art instead, when you have one.

- **Home, the large cards:** the card's width, its middle on a phone, 880 to 1070 px on a big screen.
- **Your game page's first screen:** the screen's height, its middle on a phone, the window's width on a big screen.

### Trailer

**Make it at** 1920 by 1080 px MP4 (H.264, sound welcome), up to 3 minutes and 95 MB; or a YouTube link. The video that sells your game, with its sound: Watch trailer beside Play opens it large, and it's first in the gallery: your own video under Zaisma's controls, a YouTube one in YouTube's player. While your game has no key art video, your own also stands in for it, silent until a player turns the sound on, over your key art on home and behind your page's first screen, from the moment you choose. Not the key art video, the clip or the share picture.

- **Game page, first in the gallery:** 236 to 306 px on a phone, 790 to 960 px on a big screen.
- **The light box, pressed, with its sound:** the screen's width on a phone, up to 960 px on a big screen.
- **Home, the featured game, muted (your own only):** 240 to 310 px on a phone, 880 to 1070 px on a big screen.

### Clip

**Make it at** 1200 by 630 px MP4 (H.264, no sound), up to 6 seconds. Up to 6 silent seconds that a shared link unfolds into, playing, in iMessage, Discord and Telegram, and the home's featured video when there's no trailer. It plays small: a few large subjects read, busy scenes don't. Make it loop: fade the join, or end where it starts.

- **A shared link in a chat:** about 240 to 300 px on a phone, about 300 to 400 px on a big screen.
- **Home, the featured game, when there's no trailer of your own:** 240 to 310 px on a phone, 880 to 1070 px on a big screen.

### Share picture

**Make it at** 1200 by 630 px, at least 600 by 315. The still picture a shared link unfolds into in chats, social sites and search results, in place of your cover. Not the clip (which moves) or the trailer.

- **A shared link: chats, social sites, search results:** about 240 to 300 px on a phone, about 300 to 550 px on a big screen.

### Background

**Make it at** 3840 by 2160 px wide (1.3 to 2.4 times as wide as tall), and 1440 by 3120 for phones. Your game's world behind Zaisma's glass on its page, with no words. The glass runs across the middle, up to 1680 px wide.

- **Game page, the whole screen behind the glass:** the whole screen (the phone background) on a phone, the whole screen on a big screen.

Pictures are PNG, JPEG or WebP, up to 10 MB. `preview_game_page` shows yours in place on a laptop and a phone, and the dashboard's Art page shows your art and logo as players see them.

## Show your game well

Whatever the game, from painted PC-scale art to a blocky battleground, great covers tend to do the same five things:

1. One subject from the game, big.
2. The game's name, big enough to read on a phone.
3. The game's own art and colors.
4. A simple background, with room around the subject.
5. Still clear as a small card.

Players browse by square covers, so make the square one with the same care: move the subject and the name to fit it, with the whole name inside.

The page shows them with `emberfall-painted.webp` (painted like a PC store's art: one knight, big, and the name), `brick-brawl-blocky.webp` (a blocky battleground: its fighters, bright colors and a name that reads small), and Zaisma's demo games with real captures and their names: `good-four-in-a-row.webp` (a real board from the game) and `good-arena.webp` (the game's own arena). Let the picture promise the game you'll play. A blocky battleground sells itself with a blocky battle: a real moment from the game, or a scene staged in it, makes better key art than a painting of a game it isn't. These each look like the game they are, on their store pages: [Hades](https://store.steampowered.com/app/1145360/Hades/), [Hollow Knight](https://store.steampowered.com/app/367520/Hollow_Knight/), [Celeste](https://store.steampowered.com/app/504230/Celeste/), [Octopath Traveler](https://store.steampowered.com/app/921570/OCTOPATH_TRAVELER/), [Dead Cells](https://store.steampowered.com/app/588650/Dead_Cells/) and [Balatro](https://store.steampowered.com/app/2379780/Balatro/).

## What tends to read best

A cover is seen small and fast, among many others, so the ones that stand out usually keep it simple. All of this is advice: a cover that does otherwise is still yours to use.

- **Let the name do the talking.** The game's name, maybe a subtitle and your studio's logo usually read best. Callouts ("NEW LEVELS!"), update banners, feature lists, counts ("100 STAGES") and prices crowd the name at a card's size (`lava-leap-fine.webp` beside `lava-leap-extra-text.webp`); your short description and gallery have room for them.
- **Leave the picture clear.** Buttons, shop panels, badges, stickers and arrows laid over the art tend to make a cover look like an ad rather than a game (`lava-leap-overlay.webp`).
- **Busy and bright works too.** Bright colors, busy art, shocked faces, piles of coins and an AI-made look are all yours to choose (`coin-cascade-busy-fine.webp`: loud, with only the title).

## Your gallery

Your game page's gallery is yours (`add_image` kind `gallery_picture`, up to 8): any picture of the game, made or captured, with or without words on it. Tag a capture of the game as it plays Screenshot (`is_screenshot` true), and players see the tag (`screenshot-fine.webp`: a capture, tagged Screenshot; `screenshot-not-fine.webp`: words and arrows over a capture, a picture for the gallery without the tag).

## Backgrounds

A background is your game's world behind Zaisma's glass on your game page: a picture, or a shader that paints it live. With key art, you don't need one: the art shows there. It carries no title, logo or words (words that are part of the scene, like a sign on a building, are fine). Without a phone background, phones show the wide one. The background guide ([`docs/BACKGROUNDS.md`](BACKGROUNDS.md), also at [zaisma.com/developers/backgrounds](https://zaisma.com/developers/backgrounds)) says how to compose for the glass and what reads well under it, with live backgrounds whose sources are open to start from.

## Titles

A title that only names the game tends to read best. Tags like [UPDATE] or NEW, and lists of what the game is ("Neon Rush: Racing Drift Car Driving Simulator"), take room the name needs; your short description and genres say what it is, search finds those too, and patch notes say what's new. "Car Mechanic Simulator" is a name, however long.

## The rules

Pictures show as soon as image matching has checked them for known abuse material (`add_image`, then `get_game`), and new words at once. Nothing judges their style. What does apply to every picture, title and description:

- **No fake rewards.** Nothing promising free Robux, V-Bucks, gift cards or cash. A title or description with those words is refused when you send it (`fake_reward_words`, quoting them); a picture with them is taken down when a player reports it and a person at Zaisma agrees.
- **The content rules.** Covers, share pictures and gallery pictures are seen by everyone, signed out too, so no lifelike gore on them, whatever the game's age setting. The [content rules](https://zaisma.com/legal/content-rules) say the rest.
- **Screenshot means a capture.** A picture tagged Screenshot that isn't one can be reported, and an upheld report counts against your account's standing.

A new developer's game reaches home, All games, browse and search engines once real players have played it for a few quiet days (`is_waiting_for_zaisma_lists`). Characters, logos and names that belong to someone else aren't checked: Zaisma acts on them only when the owner sends a notice. If a person's decision looks wrong, `message_zaisma` with the `game_slug`; a person's decision stands.
