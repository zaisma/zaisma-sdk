// How a play goes as it goes on: whether the game got slower, and what it kept piling up. Judged and worded here for a player's play and one in
// testing on Zaisma (packages/core/src/play-course.ts) and for `zaisma play-long` (play-long.mjs), so all three say the same of the same game.
// Judged to be silent when unsure: a game that loads, moves to a heavier place or draws only when something changes isn't one that got worse.

/** What a game makes and has to let go of, counted in its frame whatever its engine. The two memories are measured in bytes. */
export const KEPT_KINDS = ["textures", "mesh_buffers", "canvases", "pictures", "sounds", "sound_nodes", "page_elements", "timers", "script_memory", "webassembly_memory"];
export const isKeptInBytes = (keptKind) => keptKind === "script_memory" || keptKind === "webassembly_memory";

const MEBIBYTE_SIZE_BYTES = 1024 ** 2;
/** Growing by less than this in a play says nothing: games keep a few more of everything as they go. */
const LEAST_GROWTH = {
  textures: 60, mesh_buffers: 300, canvases: 30, pictures: 30, sounds: 40, sound_nodes: 300, page_elements: 500, timers: 20,
  script_memory: 80 * MEBIBYTE_SIZE_BYTES, webassembly_memory: 80 * MEBIBYTE_SIZE_BYTES,
};

export const PLAY_JUDGING_LIMITS = {
  /** Loading and the first moments aren't how a game runs. */
  settlingDurationSec: 60,
  /** Judged for getting slower from this many readings and this long. */
  minimumJudgedReadingCount: 6,
  minimumJudgedDurationSec: 150,
};

const medianOf = (numbers) => {
  const sorted = [...numbers].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
/** Early, middle and late: the readings in three even parts, the odd ones in the middle. */
const thirdsOf = (readings) => {
  const partCount = Math.floor(readings.length / 3);
  return [readings.slice(0, partCount), readings.slice(partCount, readings.length - partCount), readings.slice(readings.length - partCount)];
};
const rounded = (givenNumber) => Math.round(givenNumber * 10) / 10;

/**
 * Whether the game ran worse late in a play than early on. A play that only moved somewhere heavier stands level afterwards, so slower counts
 * only while it's still getting slower: late has to be worse than the middle too. Null when there's too little to say.
 */
export function playChangeOf(course) {
  const readings = course.at_secs
    .map((atSec, i) => ({ atSec, framesPerSec: course.frames_per_sec[i] ?? null, longFramesPerMin: course.long_frames_per_min[i] ?? null }))
    .filter((reading) => reading.atSec >= PLAY_JUDGING_LIMITS.settlingDurationSec && reading.framesPerSec !== null);
  if (readings.length < PLAY_JUDGING_LIMITS.minimumJudgedReadingCount || readings.at(-1).atSec - readings[0].atSec < PLAY_JUDGING_LIMITS.minimumJudgedDurationSec) return null;
  const parts = thirdsOf(readings);
  const [early, middle, late] = parts.map((part) => medianOf(part.map((reading) => reading.framesPerSec)));
  const [earlyLong, middleLong, lateLong] = parts.map((part) => medianOf(part.map((reading) => reading.longFramesPerMin ?? 0)));
  const isFrameRateFalling = late <= early * 0.75 && early - late >= 8 && late <= middle * 0.92;
  const isStutterRising = lateLong >= 30 && lateLong >= Math.max(earlyLong, 5) * 4 && lateLong >= middleLong * 1.3;
  return { early_frames_per_sec: rounded(early), late_frames_per_sec: rounded(late), early_long_frames_per_min: rounded(earlyLong), late_long_frames_per_min: rounded(lateLong), is_slowed: isFrameRateFalling || isStutterRising };
}

/**
 * What an amount grew from and to, or null when it didn't keep growing: the least it held in each third is more than the most it held in the
 * one before, and it hasn't levelled off. So a browser that clears up now and then, a world still loading and a full pool are none of it.
 */
export function growthOf(kept, leastGrowth) {
  if (kept.length < PLAY_JUDGING_LIMITS.minimumJudgedReadingCount) return null;
  const [early, middle, late] = thirdsOf(kept);
  const firstAmount = early[0], lastAmount = late.at(-1);
  const isRising = Math.min(...middle) >= Math.max(...early) && Math.min(...late) >= Math.max(...middle);
  const earlyGrowth = Math.max(...middle) - firstAmount, lateGrowth = lastAmount - Math.max(...middle);
  // Even growth puts a third of it in the last third: far less than that is levelling off.
  if (!isRising || lastAmount - firstAmount < leastGrowth || lastAmount < firstAmount * 1.5 || lateGrowth < earlyGrowth * 0.2) return null;
  return { firstAmount, lastAmount };
}

/** What the game kept piling up in a play, the most grown first. */
export function growingThingsOf(course, { isMemoryCleaned = false } = {}) {
  // With what the game dropped cleared before each reading (play-long), what's left is really kept, so a quarter of the growth already says so.
  const leastGrowthOf = (keptKind) => LEAST_GROWTH[keptKind] / (isMemoryCleaned ? 4 : 1);
  const settledSec = (course.at_secs.at(-1) ?? 0) >= 4 * PLAY_JUDGING_LIMITS.settlingDurationSec ? PLAY_JUDGING_LIMITS.settlingDurationSec : 0;
  const found = [];
  for (const keptKind of KEPT_KINDS) {
    const kept = (course.kept_amounts[keptKind] ?? []).filter((amount, i) => amount !== null && course.at_secs[i] >= settledSec);
    const growth = growthOf(kept, leastGrowthOf(keptKind));
    if (!growth) continue;
    const { firstAmount, lastAmount } = growth;
    const isBytes = isKeptInBytes(keptKind);
    found.push({
      thing: { kept_kind: keptKind, first_count: isBytes ? null : Math.round(firstAmount), last_count: isBytes ? null : Math.round(lastAmount), first_size_bytes: isBytes ? Math.round(firstAmount) : null, last_size_bytes: isBytes ? Math.round(lastAmount) : null },
      timesNumber: (lastAmount - firstAmount) / leastGrowthOf(keptKind),
    });
  }
  return found.sort((first, second) => second.timesNumber - first.timesNumber).map(({ thing }) => thing);
}

/** Each kind of thing a game keeps: what it's called, and how a game lets go of it. */
export const KEPT_KIND_WORDS = {
  textures: { words: "textures", letGoWords: "Free each texture when what wore it goes (in three.js, texture.dispose(): a material's dispose leaves its textures), and share one between things that look the same instead of making one for each." },
  mesh_buffers: { words: "shapes on the graphics card", letGoWords: "Free each shape when its thing goes (in three.js, geometry.dispose(): taking a thing out of the scene keeps it), and share one shape between copies." },
  canvases: { words: "canvases", letGoWords: "Draw every label or picture on one canvas you keep, instead of a new one each time, and set a finished canvas's width and height to 0." },
  pictures: { words: "decoded pictures", letGoWords: "Call close() on each ImageBitmap once it's on the graphics card." },
  sounds: { words: "decoded sounds", letGoWords: "Decode each sound file once and play that copy every time." },
  sound_nodes: { words: "sound nodes", letGoWords: "Disconnect each sound's gain and panner when it ends (its ended event), or reuse a fixed set of them." },
  page_elements: { words: "page elements", letGoWords: "Remove each element when it's done (damage numbers, messages, names over heads), or reuse a fixed set of them." },
  timers: { words: "repeating timers", letGoWords: "Clear each setInterval when what started it ends: a match, a menu, a character." },
  script_memory: { words: "script memory", letGoWords: "Look for a list or map that's added to and never taken from, and for listeners left on after their thing is gone." },
  webassembly_memory: { words: "the engine's own memory", letGoWords: "Free what the game loads or spawns when it goes: in Unity, Resources.UnloadUnusedAssets between matches and Destroy on made meshes, textures and materials; in Godot, queue_free. This memory never shrinks, so its highest moment is what counts." },
};

const numberWords = (givenNumber) => Math.round(givenNumber).toLocaleString("en-US");
const sizeWords = (sizeBytes) => (sizeBytes >= 1024 ** 3 ? `${(sizeBytes / 1024 ** 3).toFixed(1)} GB` : `${numberWords(sizeBytes / 1024 ** 2)} MB`);
const capitalized = (words) => `${words[0].toUpperCase()}${words.slice(1)}`;
/** Textures went from 120 to 940. */
export const growingThingWords = (thing) =>
  `${capitalized(KEPT_KIND_WORDS[thing.kept_kind].words)} went from ${thing.first_size_bytes !== null ? sizeWords(thing.first_size_bytes) : numberWords(thing.first_count ?? 0)} to ${thing.last_size_bytes !== null ? sizeWords(thing.last_size_bytes) : numberWords(thing.last_count ?? 0)}`;

/** Where a thing was made, the way a developer reads a stack: innermost first. */
export const keptPlaceWords = (place) => `${capitalized(KEPT_KIND_WORDS[place.kept_kind].words)} still kept were made most in ${place.place_texts[0]}${place.place_texts.length > 1 ? `, called from ${place.place_texts.slice(1).join(", then ")}` : ""}.`;
