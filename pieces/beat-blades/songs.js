// The songs, each with the world it plays in and its credit. Every one is public domain (CC0) or free to use with the
// artist credited (CC BY), from OpenGameArt.org; the credits show on the song list and the results. A song is its file
// in songs/ and its map in charts/ (node map-song.mjs songs/<name>.m4a). To add one: a song you may share, its map, and
// a line here.

/** The worlds, each its own place for its style of music. */
export const WORLDS = {
  cavern: { title: "Crystal Cavern", style: "Dubstep and heavy bass" },
};

export const SONGS = [
  { name: "dead_space", title: "Dead Space", artist: "TheMightyRager", world_name: "cavern", license: "CC BY 4.0", source_url: "https://opengameart.org/content/rager-dead-space-dubstep" },
  { name: "fighting_back", title: "Fighting Back", artist: "DJ SASS (SplitDish Media)", world_name: "cavern", license: "CC BY 3.0", source_url: "https://opengameart.org/content/fighting-back-%E2%96%BA-dj-sass" },
  { name: "ninth_circle", title: "The 9th Circle", artist: "Joth", world_name: "cavern", license: "CC0", source_url: "https://opengameart.org/content/the-9th-circle" },
];

export const songUrlOf = (song) => new URL(`./songs/${song.name}.m4a`, import.meta.url).href;
export const chartUrlOf = (song) => new URL(`./charts/${song.name}.json`, import.meta.url).href;
