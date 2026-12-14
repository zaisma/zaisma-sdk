// Maps a song for Beat Blades: finds its tempo and beat, its quiet and loud parts and its drops, and lays its targets
// out in phrases on its beat, for three difficulties: a steady pulse, the drums' strongest off-beats, and patterns that
// come back when the music does.
//
//   node map-song.mjs <audio file> [--out charts/<name>.json] [--beats-per-min <n>] [--seed <n>]
//
// It needs ffmpeg. The chart says, for each target, when it's cut (time_sec), by which blade (hand: left or right), which
// way (cut_direction: up, down, left, right, up_left, up_right, down_left, down_right, or stab: driven straight at the
// screen) and where (x and y, each -1 to 1); and the song's sections (energy_level 0 to 3, is_drop) for the world to
// follow. A cut flows like a real swing: a blade that cut down comes back up next, and the hands take turns. Every drop lands with both blades
// stabbing; on normal and hard, a target alone after a rest is now and then a stab. The last line is PASS or FAIL.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, extname } from "node:path";

const words = process.argv.slice(2);
const optionOf = (name) => {
  const index = words.indexOf(`--${name}`);
  return index === -1 ? null : words[index + 1];
};
const audioPath = words.find((word, index) => !word.startsWith("--") && !words[index - 1]?.startsWith("--"));
if (!audioPath) {
  console.log("Give the song's audio file: node map-song.mjs <audio file> [--out <chart.json>] [--beats-per-min <n>] [--seed <n>]\nFAIL");
  process.exit(1);
}
const outPath = optionOf("out") ?? `charts/${basename(audioPath, extname(audioPath))}.json`;
const givenBpm = optionOf("beats-per-min") ? Number(optionOf("beats-per-min")) : null;
let seed = Number(optionOf("seed") ?? 7);
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// ---- The song as loudness over time ----
const SAMPLE_RATE_HZ = 11025;
const HOP = 55; // 5 ms a frame
const raw = execFileSync("ffmpeg", ["-v", "error", "-i", audioPath, "-ac", "1", "-ar", String(SAMPLE_RATE_HZ), "-f", "f32le", "-"], { maxBuffer: 1 << 30 });
const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
const framesPerSec = SAMPLE_RATE_HZ / HOP;
const frameCount = Math.floor(samples.length / HOP) - 2;
const durationSec = samples.length / SAMPLE_RATE_HZ;
const low = new Float32Array(frameCount);
const full = new Float32Array(frameCount);
const high = new Float32Array(frameCount);
{
  const lowShare = Math.exp((-2 * Math.PI * 150) / SAMPLE_RATE_HZ);
  const highShare = Math.exp((-2 * Math.PI * 2500) / SAMPLE_RATE_HZ);
  let lowOne = 0, lowTwo = 0, smooth = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    let lowSum = 0, fullSum = 0, highSum = 0;
    for (let i = frame * HOP; i < (frame + 1) * HOP; i += 1) {
      const sample = samples[i];
      lowOne = lowShare * lowOne + (1 - lowShare) * sample;
      lowTwo = lowShare * lowTwo + (1 - lowShare) * lowOne;
      smooth = highShare * smooth + (1 - highShare) * sample;
      const highPart = sample - smooth;
      lowSum += lowTwo * lowTwo;
      fullSum += sample * sample;
      highSum += highPart * highPart;
    }
    low[frame] = lowSum / HOP;
    full[frame] = fullSum / HOP;
    high[frame] = highSum / HOP;
  }
}
const logOf = (value) => Math.log10(value + 1e-9);
// How much each frame jumps: the whole, the kick and the snare's crack, each counted.
const onset = new Float32Array(frameCount);
for (let frame = 2; frame < frameCount; frame += 1) {
  onset[frame] =
    Math.max(0, logOf(full[frame]) - logOf(full[frame - 2])) +
    0.8 * Math.max(0, logOf(low[frame]) - logOf(low[frame - 2])) +
    0.6 * Math.max(0, logOf(high[frame]) - logOf(high[frame - 2]));
}
const valueAt = (array, at) => {
  const index = Math.floor(at);
  const share = at - index;
  return (array[index] ?? 0) * (1 - share) + (array[index + 1] ?? 0) * share;
};

// ---- Tempo and the first beat ----
let bpm = givenBpm;
if (!bpm) {
  let best = { bpm: 0, score: -1 };
  for (let candidate = 70; candidate <= 190; candidate += 0.1) {
    const lag = (framesPerSec * 60) / candidate;
    let score = 0;
    for (let frame = 0; frame + lag * 4 < frameCount; frame += 3) score += onset[frame] * (valueAt(onset, frame + lag) + 0.6 * valueAt(onset, frame + 2 * lag) + 0.4 * valueAt(onset, frame + 4 * lag));
    if (score > best.score) best = { bpm: candidate, score };
  }
  bpm = best.bpm;
  while (bpm < 88) bpm *= 2;
  while (bpm > 180) bpm /= 2;
}
const beatFrames = (framesPerSec * 60) / bpm;
let phase = { frame: 0, score: -1 };
for (let at = 0; at < beatFrames; at += 0.25) {
  let score = 0;
  for (let frame = at; frame < frameCount; frame += beatFrames) score += Math.max(valueAt(onset, frame - 1), valueAt(onset, frame), valueAt(onset, frame + 1));
  if (score > phase.score) phase = { frame: at, score };
}
const beatSec = 60 / bpm;
const firstBeatSec = phase.frame / framesPerSec;
const beatCount = Math.floor((durationSec - firstBeatSec) / beatSec);

// ---- Bars: how loud, how much bass; sections and drops ----
const BEATS_PER_BAR = 4;
const bars = [];
for (let barIndex = 0; barIndex * BEATS_PER_BAR < beatCount; barIndex += 1) {
  const startSec = firstBeatSec + barIndex * BEATS_PER_BAR * beatSec;
  const from = Math.floor(startSec * framesPerSec);
  const to = Math.min(frameCount, Math.floor((startSec + BEATS_PER_BAR * beatSec) * framesPerSec));
  let fullSum = 0, lowSum = 0, onsetSum = 0;
  for (let frame = from; frame < to; frame += 1) {
    fullSum += full[frame];
    lowSum += low[frame];
    onsetSum += onset[frame];
  }
  const frameSpan = Math.max(1, to - from);
  bars.push({ startSec, loudnessDb: 10 * logOf(fullSum / frameSpan), bassShare: lowSum / (fullSum + 1e-12), busyness: onsetSum / frameSpan });
}
const sorted = (values) => [...values].sort((first, second) => first - second);
const quantile = (values, share) => sorted(values)[Math.min(values.length - 1, Math.floor(share * values.length))];
const loudnessValues = bars.map((bar) => bar.loudnessDb);
const busyValues = bars.map((bar) => bar.busyness);
const energyCuts = [0.2, 0.5, 0.8].map((share) => quantile(loudnessValues.map((db, index) => db / 6 + busyValues[index] / (quantile(busyValues, 0.9) + 1e-9)), share));
const loudMedianDb = quantile(loudnessValues, 0.5);
for (const [index, bar] of bars.entries()) {
  const energy = bar.loudnessDb / 6 + bar.busyness / (quantile(busyValues, 0.9) + 1e-9);
  bar.energyLevel = energyCuts.filter((cut) => energy >= cut).length;
  // A drop: a bar that comes in loud, at least 3.5 dB over the two before it (a break or a build), among the song's
  // loudest; never two within eight bars.
  const before = bars.slice(Math.max(0, index - 2), index);
  const beforeDb = before.length ? before.reduce((sum, each) => sum + each.loudnessDb, 0) / before.length : bar.loudnessDb;
  const lastDropIndex = bars.slice(0, index).findLastIndex((each) => each.isDrop);
  bar.riseDb = bar.loudnessDb - beforeDb;
  bar.isDrop = index >= 3 && bar.loudnessDb - beforeDb >= 3.5 && bar.loudnessDb >= loudMedianDb - 1.5 && (lastDropIndex === -1 || index - lastDropIndex >= 8);
  if (bar.isDrop) bar.energyLevel = Math.max(2, bar.energyLevel);
}
// A song with no clear drop still gets one, where it rises most into its loud part: the world turns over once.
if (!bars.some((bar) => bar.isDrop)) {
  const best = bars.filter((bar, index) => index >= 3 && bar.loudnessDb >= loudMedianDb - 1.5).sort((first, second) => second.riseDb - first.riseDb)[0];
  if (best) {
    best.isDrop = true;
    best.energyLevel = Math.max(2, best.energyLevel);
  }
}
// Smooth: a level holds at least two bars; a drop starts a section.
const sections = [];
for (const [index, bar] of bars.entries()) {
  const previous = sections.at(-1);
  if (!previous || bar.isDrop || (bar.energyLevel !== previous.energy_level && (bars[index + 1]?.energyLevel ?? bar.energyLevel) === bar.energyLevel)) {
    sections.push({ start_sec: +bar.startSec.toFixed(3), energy_level: bar.energyLevel, is_drop: bar.isDrop });
  }
}

// ---- The targets ----
// Laid out in phrases, so the song's targets rhyme: a steady pulse for each part of the song (thicker the louder it
// is), the off-beats the drums really hit added on top, hands taking turns, and a pattern of cuts that comes back
// whenever the music does. A phrase is four bars; one that sounds like an earlier phrase (its kick and snare in the
// same places) and is about as loud gets that phrase's targets again.
const STEPS_PER_BEAT = 4;
const lowOnset = new Float32Array(frameCount);
const highOnset = new Float32Array(frameCount);
for (let frame = 2; frame < frameCount; frame += 1) {
  lowOnset[frame] = Math.max(0, logOf(low[frame]) - logOf(low[frame - 2]));
  highOnset[frame] = Math.max(0, logOf(high[frame]) - logOf(high[frame - 2]));
}
const peakAt = (array, timeSec) => {
  const frame = timeSec * framesPerSec;
  let strongest = 0;
  for (let offset = -4; offset <= 4; offset += 1) strongest = Math.max(strongest, valueAt(array, frame + offset));
  return strongest;
};
// Each bar's rhythm: its kick and snare at every sixteenth, to tell when the music repeats.
for (const bar of bars) {
  const steps = BEATS_PER_BAR * STEPS_PER_BEAT;
  bar.rhythm = [];
  for (let step = 0; step < steps; step += 1) bar.rhythm.push(peakAt(lowOnset, bar.startSec + (step * beatSec) / STEPS_PER_BEAT));
  for (let step = 0; step < steps; step += 1) bar.rhythm.push(peakAt(highOnset, bar.startSec + (step * beatSec) / STEPS_PER_BEAT));
}
const similarityOf = (first, second) => {
  let dot = 0, firstSum = 0, secondSum = 0;
  for (let i = 0; i < first.length; i += 1) {
    dot += first[i] * second[i];
    firstSum += first[i] * first[i];
    secondSum += second[i] * second[i];
  }
  return dot / Math.sqrt(firstSum * secondSum + 1e-12);
};
/** How alike two phrases must sound for the second to repeat the first's targets. */
const REPEAT_SIMILARITY = 0.88;
/** How far apart two phrases' energy may be, on average over their bars, for one to repeat the other. */
const REPEAT_ENERGY_LEVELS = 0.5;
const BARS_PER_PHRASE = 4;
// The phrases: four bars at a time from each part of the song's start, a drop always starting one.
const phrases = [];
{
  const sectionStartIndexes = new Set(sections.map((section) => bars.findIndex((bar) => Math.abs(bar.startSec - section.start_sec) < 0.01)));
  let current = null;
  for (const [index, bar] of bars.entries()) {
    if (!current || sectionStartIndexes.has(index) || current.bars.length === BARS_PER_PHRASE) {
      current = { bars: [] };
      phrases.push(current);
    }
    current.bars.push(bar);
  }
  for (const [index, phrase] of phrases.entries()) {
    phrase.rhythm = phrase.bars.flatMap((bar) => bar.rhythm);
    phrase.energy = phrase.bars.reduce((sum, bar) => sum + bar.energyLevel, 0) / phrase.bars.length;
    // The likest earlier phrase as long, if it's alike enough; a phrase that repeats another passes on the one it repeats.
    let likest = null;
    for (const earlier of phrases.slice(0, index)) {
      if (earlier.bars.length !== phrase.bars.length || Math.abs(earlier.energy - phrase.energy) > REPEAT_ENERGY_LEVELS) continue;
      const similarity = similarityOf(earlier.rhythm, phrase.rhythm);
      if (similarity >= REPEAT_SIMILARITY && (!likest || similarity > likest.similarity)) likest = { earlier, similarity };
    }
    phrase.repeats = likest ? (likest.earlier.repeats ?? likest.earlier) : null;
  }
}
/**
 * Each difficulty: the pulse at each energy level, as the beats of a bar it lands on (easy's quietest bars get one target
 * every other bar); how many off-beats the drums hit hardest join it; how often a bar's first beat is both hands at
 * once; and the shortest gap between two targets, seconds (a fast song's pulse thins to fit it).
 */
const DIFFICULTIES = {
  easy: { pulseByLevel: [[0], [0, 2], [0, 2], [0, 1, 2, 3]], offBeatsByLevel: [0, 0, 0, 0], doubleByLevel: [0, 0, 0, 0.5], minimumGapSec: 0.5 },
  normal: { pulseByLevel: [[0, 2], [0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3]], offBeatsByLevel: [0, 0, 1, 2], doubleByLevel: [0, 0, 0.25, 0.5], minimumGapSec: 0.27 },
  hard: { pulseByLevel: [[0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3]], offBeatsByLevel: [0, 1, 2, 4], doubleByLevel: [0, 0.25, 0.5, 0.5], minimumGapSec: 0.17 },
};
const LEAD_IN_SEC = 2.5;
// The ways a phrase's bars cut, each a pair a blade swings back and forth through (the right hand's; the left mirrors).
const CUT_PAIRS = [["down", "up"], ["down_left", "up_right"], ["down_right", "up_left"], ["left", "right"]];
// Which way a blade may cut next, after its last: a swing flows back the way it came.
const FLOW = {
  down: ["up", "up_left", "up_right"],
  up: ["down", "down_left", "down_right"],
  left: ["right", "up_right", "down_right"],
  right: ["left", "up_left", "down_left"],
  up_left: ["down_right", "down", "right"],
  up_right: ["down_left", "down", "left"],
  down_left: ["up_right", "up", "right"],
  down_right: ["up_left", "up", "left"],
};
const OPPOSITE = { down: "up", up: "down", left: "right", right: "left", up_left: "down_right", down_right: "up_left", up_right: "down_left", down_left: "up_right" };
// Where a target sits for its cut: a down cut is met high, an up cut low.
const heightOf = { down: 0.45, up: -0.35, left: 0.05, right: 0.05, up_left: -0.3, up_right: -0.3, down_left: 0.4, down_right: 0.4 };
// Two places across for each blade's targets, near the middle and out wide (as a share of the plane's half-width).
const LANE_X = [0.3, 0.68];
const pick = (list) => list[Math.floor(random() * list.length)];
// How high the music sits at a moment: the bright share of its sound, for a little lift to targets on high notes.
function brightnessAt(timeSec) {
  const frame = Math.floor(timeSec * framesPerSec);
  let highSum = 0, fullSum = 0;
  for (let offset = 0; offset < 20; offset += 1) {
    highSum += high[frame + offset] ?? 0;
    fullSum += full[frame + offset] ?? 0;
  }
  return highSum / (fullSum + 1e-12);
}
function mapDifficulty(settings) {
  // A phrase's pattern: its targets as beats from the phrase's start, each { beat, hands, cutOf: { hand: cut }, lane }.
  const patternOf = new Map();
  const notes = [];
  const lastOf = { left: { timeSec: -9, cut: "up" }, right: { timeSec: -9, cut: "up" } };
  const brightnesses = [];
  for (const phrase of phrases) {
    const startSec = phrase.bars[0].startSec;
    let pattern = phrase.repeats ? patternOf.get(phrase.repeats) : null;
    if (!pattern) {
      pattern = [];
      // Each bar's way of cutting: the phrase's first two bars set it, the last two answer (AABA or ABAB).
      const pairA = random() < 0.55 ? CUT_PAIRS[0] : pick(CUT_PAIRS);
      const pairB = pick(CUT_PAIRS.filter((pair) => pair !== pairA));
      const pairs = random() < 0.5 ? [pairA, pairA, pairB, pairA] : [pairA, pairB, pairA, pairB];
      const laneA = random() < 0.5 ? 0 : 1;
      let hand = "right";
      for (const [barIndex, bar] of phrase.bars.entries()) {
        const level = bar.energyLevel;
        if (bar.startSec < LEAD_IN_SEC) continue;
        let beats = settings.pulseByLevel[level];
        if (settings === DIFFICULTIES.easy && level === 0 && barIndex % 2 === 1) beats = [];
        // A pulse too quick for this difficulty halves.
        while (beats.length > 1 && (beatSec * BEATS_PER_BAR) / beats.length < settings.minimumGapSec) beats = beats.filter((beat, index) => index % 2 === 0);
        const placed = beats.map((beat) => barIndex * BEATS_PER_BAR + beat);
        // The off-beats the drums hit hardest, where there's room.
        const offBeats = [];
        for (let half = 0; half < BEATS_PER_BAR; half += 1) offBeats.push({ beat: half + 0.5, strength: strengthAt(bar.startSec + (half + 0.5) * beatSec) });
        for (const offBeat of offBeats.sort((first, second) => second.strength - first.strength).slice(0, settings.offBeatsByLevel[level])) {
          if (beatSec / 2 < settings.minimumGapSec) break;
          placed.push(barIndex * BEATS_PER_BAR + offBeat.beat);
        }
        placed.sort((first, second) => first - second);
        for (const beat of placed) {
          const isDownbeat = beat === barIndex * BEATS_PER_BAR;
          const isDouble = isDownbeat && (bar.isDrop || random() < settings.doubleByLevel[level]) && (barIndex % 2 === 0 || bar.isDrop);
          const hands = isDouble ? ["right", "left"] : [hand];
          pattern.push({ beat, hands, pair: pairs[barIndex], lane: barIndex % 2 === 0 ? laneA : 1 - laneA });
          hand = isDouble ? "right" : hand === "right" ? "left" : "right";
        }
      }
      patternOf.set(phrase, pattern);
    }
    // Lay the pattern down: each hand's cut swings back from its last one, so a repeated pattern may start the other
    // way round.
    for (const step of pattern) {
      const timeSec = startSec + step.beat * beatSec;
      if (timeSec < LEAD_IN_SEC || timeSec > durationSec - 1.5) continue;
      const hands = step.hands.filter((hand) => timeSec - lastOf[hand].timeSec >= settings.minimumGapSec * 1.5);
      if (!hands.length) continue;
      const lift = brightnessAt(timeSec);
      for (const hand of hands) {
        const [first, second] = hand === "right" ? step.pair : step.pair.map(mirror);
        const flowing = FLOW[lastOf[hand].cut];
        const cut = flowing.includes(first) ? first : flowing.includes(second) ? second : flowing[0];
        const side = hand === "left" ? -1 : 1;
        const note = { time_sec: +timeSec.toFixed(3), hand, cut_direction: cut, x: +(side * LANE_X[step.lane]).toFixed(2), y: heightOf[cut] };
        brightnesses.push({ note, lift });
        notes.push(note);
        lastOf[hand] = { timeSec, cut };
      }
    }
  }
  // Targets on the song's highest notes sit a little higher, on its lowest a little lower: three rows.
  const lifts = brightnesses.map((each) => each.lift).sort((first, second) => first - second);
  const lowCut = lifts[Math.floor(lifts.length / 3)];
  const highCut = lifts[Math.floor((lifts.length * 2) / 3)];
  for (const { note, lift } of brightnesses) note.y = +(note.y + (lift >= highCut ? 0.15 : lift < lowCut ? -0.15 : 0)).toFixed(2);
  return notes.sort((first, second) => first.time_sec - second.time_sec);
}
function strengthAt(timeSec) {
  return peakAt(onset, timeSec);
}
// Stabs: where a target is met by driving the blade straight at the screen, in front of its hand.
const STAB_PLACE = { x: 0.35, y: 0 };
/** How long a hand rests before a lone stab and after it, in beats; and the fewest beats between two lone stabs. */
const STAB_REST_BEATS = 2;
const STAB_AFTER_BEATS = 1;
const STAB_SPACING_BEATS = 16;
/** Turns some targets into stabs, after they're placed, so the rest of the chart stays as it was. */
function placeStabs(notes, difficultyName) {
  const stabOf = (hand, timeSec) => ({ time_sec: timeSec, hand, cut_direction: "stab", x: hand === "left" ? -STAB_PLACE.x : STAB_PLACE.x, y: STAB_PLACE.y });
  const gapOf = (hand, index, step) => {
    for (let other = index + step; other >= 0 && other < notes.length; other += step) if (notes[other].hand === hand) return Math.abs(notes[other].time_sec - notes[index].time_sec);
    return Infinity;
  };
  // A drop lands with both blades: its first target, and the other hand's beside it where that hand is free.
  for (const section of sections.filter((each) => each.is_drop)) {
    const first = notes.find((note) => note.time_sec >= section.start_sec - 0.01);
    const timeSec = first && first.time_sec <= section.start_sec + beatSec ? first.time_sec : +section.start_sec.toFixed(3);
    for (const hand of ["left", "right"]) {
      const at = notes.findIndex((note) => note.hand === hand && Math.abs(note.time_sec - timeSec) < 0.01);
      if (at !== -1) notes[at] = stabOf(hand, timeSec);
      else if (notes.every((note) => note.hand !== hand || Math.abs(note.time_sec - timeSec) > beatSec)) notes.push(stabOf(hand, timeSec));
    }
    notes.sort((first, second) => first.time_sec - second.time_sec);
  }
  if (difficultyName === "easy") return notes;
  // Now and then a lone target after a rest: nothing near it for either hand.
  let lastStabSec = -Infinity;
  for (const [index, note] of notes.entries()) {
    if (note.cut_direction === "stab") {
      lastStabSec = note.time_sec;
      continue;
    }
    const other = note.hand === "left" ? "right" : "left";
    const isAlone = gapOf(note.hand, index, -1) >= STAB_REST_BEATS * beatSec && gapOf(note.hand, index, 1) >= STAB_AFTER_BEATS * beatSec && gapOf(other, index, -1) >= beatSec && gapOf(other, index, 1) >= beatSec;
    if (isAlone && note.time_sec - lastStabSec >= STAB_SPACING_BEATS * beatSec) {
      notes[index] = stabOf(note.hand, note.time_sec);
      lastStabSec = note.time_sec;
    }
  }
  return notes;
}
function mirror(cut) {
  return { left: "right", right: "left", up_left: "up_right", up_right: "up_left", down_left: "down_right", down_right: "down_left" }[cut] ?? cut;
}

const chart = {
  format_version_number: 1,
  source_name: basename(audioPath),
  duration_sec: +durationSec.toFixed(2),
  beats_per_min: +bpm.toFixed(2),
  first_beat_sec: +firstBeatSec.toFixed(3),
  sections,
  notes_by_difficulty: Object.fromEntries(Object.entries(DIFFICULTIES).map(([name, settings]) => [name, placeStabs(mapDifficulty(settings), name)])),
};
writeFileSync(outPath, JSON.stringify(chart));
const counts = Object.entries(chart.notes_by_difficulty).map(([name, notes]) => `${name} ${notes.length}`).join(", ");
console.log(`${basename(audioPath)}: ${chart.beats_per_min} beats a minute, first beat ${chart.first_beat_sec} s, ${sections.length} sections (${sections.filter((section) => section.is_drop).length} drops), ${phrases.filter((phrase) => phrase.repeats).length} of ${phrases.length} phrases repeating an earlier one, ${counts} targets -> ${outPath}`);
console.log("PASS");
