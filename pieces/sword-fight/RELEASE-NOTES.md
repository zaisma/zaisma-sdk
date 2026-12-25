# The sword fight can be heard

The starter had no sound at all. Now the courtyard is a wet night, and every cut, clash and step in it is heard.

## What changed

- **The yard:** rain on the stones and the temple's roof, drips, and a storm far off.
- **Blades:** a swing tears the air by how fast the tip goes, two swords clash by how hard they meet and grate as one slides along the other, and a cut lands by how full it was. A sword knocked out of a hand rings on the ground.
- **Steps:** wet footsteps, in the fight and for everyone walking the courtyard.
- **The temple's drum** opens each round, and its bell ends the fight.
- All of it is in `sound.js`, through [`@zaisma/sound`](https://www.npmjs.com/package/@zaisma/sound). Each player's own game works it out, so nothing more is sent online.

## Taking it

- Run `npx @zaisma/cli pieces update @zaisma/sword-fight`, and `npx @zaisma/cli pieces update @zaisma/sound` for the newest blades. With an older sound piece the fight plays without those.
- If you've added sounds of your own, leave out `sound` where `main.js` starts a fight, and the starter plays none.

## What breaks

Nothing.
