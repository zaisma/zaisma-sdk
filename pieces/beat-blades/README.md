# Motion starter: remote and nunchuk

Zaisma Beat Blades: cut targets to real songs with a blade in each hand, a phone in each hand. Each song plays in a world made for its kind of music; the world follows the song, holds its breath through a build and turns over at the drop. Arrows say which way to cut. One phone is one blade that cuts every target; without a phone the mouse or a finger is the blade.

```
npx @zaisma/cli pieces add @zaisma/beat-blades
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **Cut to choose:** the title is two geodes in the cave, Solo and Together; swing through one to choose it (or press its name). Then a tracklist: each song's shape at a glance (how loud each part is, where its drops land), a preview from its build into the drop, three difficulties and your best rank.
- **Solo or together:** Solo is one player, a phone in each hand (or one phone, the mouse or a finger). Together is two players with a phone each: the first joined takes amber, the second teal, each cutting their own colour, and the result shows who cut what.
- **Two phones, two blades:** each phone held as a remote is the blade in that hand, pointing where its tip is on the cut plane. Zaisma's own window joins the phones (`zaismaMotion.setUp({ controls: ["phone_remote"], maximum_person_count: 2 })`); the first phone joined is the right hand, the second the left. Each buzzes on its own cuts, harder on a wrong way. With one phone (or the mouse, or a finger) there's one blade, and every target takes its colour. In front of a camera your own hands are the two blades, no phone needed; a phone in one hand takes that hand's blade, even mid-song. On easy any way through cuts, and targets show a round mark.
- **Stabs, in depth:** in front of a camera the swords drive toward the targets with your reach, and a target with a ring is met by driving the blade straight into it (35 cm or so in a fifth of a second, more forward than sideways). Every drop lands with both blades stabbing; on normal and hard a lone target after a rest is now and then a stab. A phone, the mouse or a finger cuts a ringed target any way.
- **Swords in your hands:** in front of a camera each hand holds a sword that shows where your hand is and points along your arm, and it cuts anywhere along its length where it meets a target. A phone, the mouse or a finger is a blade's point, cutting where the target shows.
- **Cuts that count the swing:** a blade cuts a target when it crosses it fast enough, near its moment. The right way scores fully, more for a cut on the beat and a clean line; the wrong way knocks it away whole and breaks the combo.
- **Every cut feels its swing:** how hard a swing hits (its speed), how near the middle it ran and how well it was timed change what happens. A light cut parts the geode gently with a high crack; a hard one holds for a blink, rings out a shockwave, flings its halves, kicks the view and lands a thump of bass; off-centre, one half is a sliver that flies faster; a perfect cut flashes white with sparks and a chime. Phones buzz to match. A fast swing whooshes, its trail brighter and wider; a missed geode goes dark. The combo's multiplier climbs 1, 2, 4, 8; health rises with cuts and falls with misses.
- **Songs on the audio clock:** each song is decoded whole and played on the audio clock, less the speakers' delay, so targets land on the beat on any device.
- **A world for its music:** the Crystal Cavern, for dubstep and heavy bass: a rock tunnel streaming over black water, its crystal clusters throbbing on every beat. Through a build they dim and flicker faster; at the drop the cave wakes in magenta and white and stays awake while the song stays loud. Its targets are geodes that split along the cut, glowing inside in the colour of the blade that's due.
- **Three difficulties** from the same map, with targets placed on each song's strongest hits, cuts that flow like real swings, and doubles that mirror.

## Your own songs

`map-song.mjs` maps a song: its tempo and first beat, its loud and quiet parts, its drops, and its targets for each difficulty, stabs included.

```
node map-song.mjs songs/my_song.m4a
```

It needs ffmpeg. Give `--beats-per-min` when it hears the tempo wrong. Then add the song to `songs.js`, with its world and its credit. Only use songs you may share: public domain, or a licence that lets you, with the credit it asks for.

## The songs

From OpenGameArt.org. Their licences are their own, in a credit file beside each:

- "Dead Space" by TheMightyRager, CC BY 4.0
- "Fighting Back" by DJ SASS (SplitDish Media), CC BY 3.0
- "The 9th Circle" by Joth, CC0

The typeface is Unbounded, under the SIL Open Font License (`fonts/unbounded-OFL.txt`). The code is MIT.

## Where things are

- `game.js`: the rules: cuts, timing, score, combo and health.
- `songs.js`: the songs, their worlds and credits; `charts/` their maps, `songs/` their files.
- `hands.js`: the phones, the mouse and a finger as blades.
- `stage.js`: the view, the targets, the blades and their trails, the cuts.
- `worlds/`: each world: its place, its lighting, its targets and how it follows the music.
- `sound.js`: the song's clock and the cuts' sounds.
- `main.js`: the screens and the song played through.
