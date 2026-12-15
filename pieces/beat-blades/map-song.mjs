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
const givenBeatsPerMin = optionOf("beats-per-min") ? Number(optionOf("beats-per-min")) : null;
let seedNumber = Number(optionOf("seed") ?? 7);
const random = () => {
  seedNumber = (seedNumber * 1664525 + 1013904223) >>> 0;
  return seedNumber / 4294967296;
};

// ---- The song as loudness over time ----
const SAMPLE_RATE_HZ = 11025;
const HOP_SAMPLE_COUNT = 55; // 5 ms a frame
const raw = execFileSync("ffmpeg", ["-v", "error", "-i", audioPath, "-ac", "1", "-ar", String(SAMPLE_RATE_HZ), "-f", "f32le", "-"], { maxBuffer: 1 << 30 });
const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
const framesPerSec = SAMPLE_RATE_HZ / HOP_SAMPLE_COUNT;
const frameCount = Math.floor(samples.length / HOP_SAMPLE_COUNT) - 2;
const durationSec = samples.length / SAMPLE_RATE_HZ;
const low = new Float32Array(frameCount);
const full = new Float32Array(frameCount);
const high = new Float32Array(frameCount);
{
  const lowSmoothingNumber = Math.exp((-2 * Math.PI * 150) / SAMPLE_RATE_HZ);
  const highSmoothingNumber = Math.exp((-2 * Math.PI * 2500) / SAMPLE_RATE_HZ);
  let lowFirstPassNumber = 0, lowSecondPassNumber = 0, smoothedSampleNumber = 0;
  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    let lowSumNumber = 0, fullSumNumber = 0, highSumNumber = 0;
    for (let i = frameIndex * HOP_SAMPLE_COUNT; i < (frameIndex + 1) * HOP_SAMPLE_COUNT; i += 1) {
      const sampleNumber = samples[i];
      lowFirstPassNumber = lowSmoothingNumber * lowFirstPassNumber + (1 - lowSmoothingNumber) * sampleNumber;
      lowSecondPassNumber = lowSmoothingNumber * lowSecondPassNumber + (1 - lowSmoothingNumber) * lowFirstPassNumber;
      smoothedSampleNumber = highSmoothingNumber * smoothedSampleNumber + (1 - highSmoothingNumber) * sampleNumber;
      const highPartNumber = sampleNumber - smoothedSampleNumber;
      lowSumNumber += lowSecondPassNumber * lowSecondPassNumber;
      fullSumNumber += sampleNumber * sampleNumber;
      highSumNumber += highPartNumber * highPartNumber;
    }
    low[frameIndex] = lowSumNumber / HOP_SAMPLE_COUNT;
    full[frameIndex] = fullSumNumber / HOP_SAMPLE_COUNT;
    high[frameIndex] = highSumNumber / HOP_SAMPLE_COUNT;
  }
}
const logOf = (power) => Math.log10(power + 1e-9);
// How much each frame jumps: the whole, the kick and the snare's crack, each counted.
const onset = new Float32Array(frameCount);
for (let frameIndex = 2; frameIndex < frameCount; frameIndex += 1) {
  onset[frameIndex] =
    Math.max(0, logOf(full[frameIndex]) - logOf(full[frameIndex - 2])) +
    0.8 * Math.max(0, logOf(low[frameIndex]) - logOf(low[frameIndex - 2])) +
    0.6 * Math.max(0, logOf(high[frameIndex]) - logOf(high[frameIndex - 2]));
}
const valueAt = (array, frameNumber) => {
  const index = Math.floor(frameNumber);
  const betweenShareNumber = frameNumber - index;
  return (array[index] ?? 0) * (1 - betweenShareNumber) + (array[index + 1] ?? 0) * betweenShareNumber;
};

// ---- Tempo and the first beat ----
let beatsPerMin = givenBeatsPerMin;
if (!beatsPerMin) {
  let best = { bpm: 0, score: -1 };
  for (let candidateBeatsPerMin = 70; candidateBeatsPerMin <= 190; candidateBeatsPerMin += 0.1) {
    const lagFrameCount = (framesPerSec * 60) / candidateBeatsPerMin;
    let scoreNumber = 0;
    for (let frameIndex = 0; frameIndex + lagFrameCount * 4 < frameCount; frameIndex += 3) scoreNumber += onset[frameIndex] * (valueAt(onset, frameIndex + lagFrameCount) + 0.6 * valueAt(onset, frameIndex + 2 * lagFrameCount) + 0.4 * valueAt(onset, frameIndex + 4 * lagFrameCount));
    if (scoreNumber > best.score) best = { bpm: candidateBeatsPerMin, score: scoreNumber };
  }
  beatsPerMin = best.bpm;
  while (beatsPerMin < 88) beatsPerMin *= 2;
  while (beatsPerMin > 180) beatsPerMin /= 2;
}
const beatFrameCount = (framesPerSec * 60) / beatsPerMin;
let phase = { frame: 0, score: -1 };
for (let startFrameNumber = 0; startFrameNumber < beatFrameCount; startFrameNumber += 0.25) {
  let scoreNumber = 0;
  for (let frameNumber = startFrameNumber; frameNumber < frameCount; frameNumber += beatFrameCount) scoreNumber += Math.max(valueAt(onset, frameNumber - 1), valueAt(onset, frameNumber), valueAt(onset, frameNumber + 1));
  if (scoreNumber > phase.score) phase = { frame: startFrameNumber, score: scoreNumber };
}
const beatSec = 60 / beatsPerMin;
const firstBeatSec = phase.frame / framesPerSec;
const beatCount = Math.floor((durationSec - firstBeatSec) / beatSec);

// ---- Bars: how loud, how much bass; sections and drops ----
const BEAT_COUNT_PER_BAR = 4;
const bars = [];
for (let barIndex = 0; barIndex * BEAT_COUNT_PER_BAR < beatCount; barIndex += 1) {
  const startSec = firstBeatSec + barIndex * BEAT_COUNT_PER_BAR * beatSec;
  const fromFrameIndex = Math.floor(startSec * framesPerSec);
  const toFrameIndex = Math.min(frameCount, Math.floor((startSec + BEAT_COUNT_PER_BAR * beatSec) * framesPerSec));
  let fullSumNumber = 0, lowSumNumber = 0, onsetSumNumber = 0;
  for (let frameIndex = fromFrameIndex; frameIndex < toFrameIndex; frameIndex += 1) {
    fullSumNumber += full[frameIndex];
    lowSumNumber += low[frameIndex];
    onsetSumNumber += onset[frameIndex];
  }
  const spanFrameCount = Math.max(1, toFrameIndex - fromFrameIndex);
  bars.push({ startSec, loudnessDb: 10 * logOf(fullSumNumber / spanFrameCount), bassShare: lowSumNumber / (fullSumNumber + 1e-12), busyness: onsetSumNumber / spanFrameCount });
}
const sorted = (values) => [...values].sort((first, second) => first - second);
const quantile = (values, share) => sorted(values)[Math.min(values.length - 1, Math.floor(share * values.length))];
const loudnessValues = bars.map((bar) => bar.loudnessDb);
const busyValues = bars.map((bar) => bar.busyness);
const energyCuts = [0.2, 0.5, 0.8].map((quantileShareNumber) => quantile(loudnessValues.map((loudnessDb, index) => loudnessDb / 6 + busyValues[index] / (quantile(busyValues, 0.9) + 1e-9)), quantileShareNumber));
const loudMedianDb = quantile(loudnessValues, 0.5);
for (const [index, bar] of bars.entries()) {
  const energyNumber = bar.loudnessDb / 6 + bar.busyness / (quantile(busyValues, 0.9) + 1e-9);
  bar.energyLevel = energyCuts.filter((cut) => energyNumber >= cut).length;
  // A drop: a bar that comes in loud, at least 3.5 dB over the two before it (a break or a build), among the song's
  // loudest; never two within eight bars.
  const before = bars.slice(Math.max(0, index - 2), index);
  const beforeDb = before.length ? before.reduce((totalDb, each) => totalDb + each.loudnessDb, 0) / before.length : bar.loudnessDb;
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
const STEP_COUNT_PER_BEAT = 4;
const lowOnset = new Float32Array(frameCount);
const highOnset = new Float32Array(frameCount);
for (let frameIndex = 2; frameIndex < frameCount; frameIndex += 1) {
  lowOnset[frameIndex] = Math.max(0, logOf(low[frameIndex]) - logOf(low[frameIndex - 2]));
  highOnset[frameIndex] = Math.max(0, logOf(high[frameIndex]) - logOf(high[frameIndex - 2]));
}
const peakAt = (array, timeSec) => {
  const frameNumber = timeSec * framesPerSec;
  let strongestOnsetNumber = 0;
  for (let frameOffsetNumber = -4; frameOffsetNumber <= 4; frameOffsetNumber += 1) strongestOnsetNumber = Math.max(strongestOnsetNumber, valueAt(array, frameNumber + frameOffsetNumber));
  return strongestOnsetNumber;
};
// Each bar's rhythm: its kick and snare at every sixteenth, to tell when the music repeats.
for (const bar of bars) {
  const stepCount = BEAT_COUNT_PER_BAR * STEP_COUNT_PER_BEAT;
  bar.rhythm = [];
  for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) bar.rhythm.push(peakAt(lowOnset, bar.startSec + (stepIndex * beatSec) / STEP_COUNT_PER_BEAT));
  for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) bar.rhythm.push(peakAt(highOnset, bar.startSec + (stepIndex * beatSec) / STEP_COUNT_PER_BEAT));
}
const similarityOf = (first, second) => {
  let dotNumber = 0, firstSquaredNumber = 0, secondSquaredNumber = 0;
  for (let i = 0; i < first.length; i += 1) {
    dotNumber += first[i] * second[i];
    firstSquaredNumber += first[i] * first[i];
    secondSquaredNumber += second[i] * second[i];
  }
  return dotNumber / Math.sqrt(firstSquaredNumber * secondSquaredNumber + 1e-12);
};
/** How alike two phrases must sound for the second to repeat the first's targets. */
const REPEAT_SIMILARITY_NUMBER = 0.88;
/** How far apart two phrases' energy may be, on average over their bars, for one to repeat the other. */
const REPEAT_ENERGY_LEVEL = 0.5;
const BAR_COUNT_PER_PHRASE = 4;
// The phrases: four bars at a time from each part of the song's start, a drop always starting one.
const phrases = [];
{
  const sectionStartIndexes = new Set(sections.map((section) => bars.findIndex((bar) => Math.abs(bar.startSec - section.start_sec) < 0.01)));
  let current = null;
  for (const [index, bar] of bars.entries()) {
    if (!current || sectionStartIndexes.has(index) || current.bars.length === BAR_COUNT_PER_PHRASE) {
      current = { bars: [] };
      phrases.push(current);
    }
    current.bars.push(bar);
  }
  for (const [index, phrase] of phrases.entries()) {
    phrase.rhythm = phrase.bars.flatMap((bar) => bar.rhythm);
    phrase.energy = phrase.bars.reduce((totalLevel, bar) => totalLevel + bar.energyLevel, 0) / phrase.bars.length;
    // The likest earlier phrase as long, if it's alike enough; a phrase that repeats another passes on the one it repeats.
    let likest = null;
    for (const earlier of phrases.slice(0, index)) {
      if (earlier.bars.length !== phrase.bars.length || Math.abs(earlier.energy - phrase.energy) > REPEAT_ENERGY_LEVEL) continue;
      const similarityNumber = similarityOf(earlier.rhythm, phrase.rhythm);
      if (similarityNumber >= REPEAT_SIMILARITY_NUMBER && (!likest || similarityNumber > likest.similarity)) likest = { earlier, similarity: similarityNumber };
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
  const frameIndex = Math.floor(timeSec * framesPerSec);
  let highSumNumber = 0, fullSumNumber = 0;
  for (let frameOffsetNumber = 0; frameOffsetNumber < 20; frameOffsetNumber += 1) {
    highSumNumber += high[frameIndex + frameOffsetNumber] ?? 0;
    fullSumNumber += full[frameIndex + frameOffsetNumber] ?? 0;
  }
  return highSumNumber / (fullSumNumber + 1e-12);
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
      const firstPair = random() < 0.55 ? CUT_PAIRS[0] : pick(CUT_PAIRS);
      const secondPair = pick(CUT_PAIRS.filter((pair) => pair !== firstPair));
      const pairs = random() < 0.5 ? [firstPair, firstPair, secondPair, firstPair] : [firstPair, secondPair, firstPair, secondPair];
      const firstLaneIndex = random() < 0.5 ? 0 : 1;
      let hand = "right";
      for (const [barIndex, bar] of phrase.bars.entries()) {
        const level = bar.energyLevel;
        if (bar.startSec < LEAD_IN_SEC) continue;
        let beats = settings.pulseByLevel[level];
        if (settings === DIFFICULTIES.easy && level === 0 && barIndex % 2 === 1) beats = [];
        // A pulse too quick for this difficulty halves.
        while (beats.length > 1 && (beatSec * BEAT_COUNT_PER_BAR) / beats.length < settings.minimumGapSec) beats = beats.filter((beat, index) => index % 2 === 0);
        const placed = beats.map((beat) => barIndex * BEAT_COUNT_PER_BAR + beat);
        // The off-beats the drums hit hardest, where there's room.
        const offBeats = [];
        for (let beatIndex = 0; beatIndex < BEAT_COUNT_PER_BAR; beatIndex += 1) offBeats.push({ beat: beatIndex + 0.5, strength: strengthAt(bar.startSec + (beatIndex + 0.5) * beatSec) });
        for (const offBeat of offBeats.sort((first, second) => second.strength - first.strength).slice(0, settings.offBeatsByLevel[level])) {
          if (beatSec / 2 < settings.minimumGapSec) break;
          placed.push(barIndex * BEAT_COUNT_PER_BAR + offBeat.beat);
        }
        placed.sort((first, second) => first - second);
        for (const beat of placed) {
          const isDownbeat = beat === barIndex * BEAT_COUNT_PER_BAR;
          const isDouble = isDownbeat && (bar.isDrop || random() < settings.doubleByLevel[level]) && (barIndex % 2 === 0 || bar.isDrop);
          const hands = isDouble ? ["right", "left"] : [hand];
          pattern.push({ beat, hands, pair: pairs[barIndex], lane: barIndex % 2 === 0 ? firstLaneIndex : 1 - firstLaneIndex });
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
      const liftNumber = brightnessAt(timeSec);
      for (const hand of hands) {
        const [first, second] = hand === "right" ? step.pair : step.pair.map(mirror);
        const flowing = FLOW[lastOf[hand].cut];
        const cut = flowing.includes(first) ? first : flowing.includes(second) ? second : flowing[0];
        const sideNumber = hand === "left" ? -1 : 1;
        const note = { time_sec: +timeSec.toFixed(3), hand, cut_direction: cut, x: +(sideNumber * LANE_X[step.lane]).toFixed(2), y: heightOf[cut] };
        brightnesses.push({ note, lift: liftNumber });
        notes.push(note);
        lastOf[hand] = { timeSec, cut };
      }
    }
  }
  // Targets on the song's highest notes sit a little higher, on its lowest a little lower: three rows.
  const lifts = brightnesses.map((each) => each.lift).sort((firstNumber, secondNumber) => firstNumber - secondNumber);
  const lowCutNumber = lifts[Math.floor(lifts.length / 3)];
  const highCutNumber = lifts[Math.floor((lifts.length * 2) / 3)];
  for (const { note, lift: liftNumber } of brightnesses) note.y = +(note.y + (liftNumber >= highCutNumber ? 0.15 : liftNumber < lowCutNumber ? -0.15 : 0)).toFixed(2);
  return notes.sort((first, second) => first.time_sec - second.time_sec);
}
function strengthAt(timeSec) {
  return peakAt(onset, timeSec);
}
// Stabs: where a target is met by driving the blade straight at the screen, in front of its hand.
const STAB_PLACE = { x: 0.35, y: 0 };
/** How long a hand rests before a lone stab and after it, in beats; and the fewest beats between two lone stabs. */
const STAB_REST_BEAT_COUNT = 2;
const STAB_AFTER_BEAT_COUNT = 1;
const STAB_SPACING_BEAT_COUNT = 16;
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
      const noteIndex = notes.findIndex((note) => note.hand === hand && Math.abs(note.time_sec - timeSec) < 0.01);
      if (noteIndex !== -1) notes[noteIndex] = stabOf(hand, timeSec);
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
    const isAlone = gapOf(note.hand, index, -1) >= STAB_REST_BEAT_COUNT * beatSec && gapOf(note.hand, index, 1) >= STAB_AFTER_BEAT_COUNT * beatSec && gapOf(other, index, -1) >= beatSec && gapOf(other, index, 1) >= beatSec;
    if (isAlone && note.time_sec - lastStabSec >= STAB_SPACING_BEAT_COUNT * beatSec) {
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
  beats_per_min: +beatsPerMin.toFixed(2),
  first_beat_sec: +firstBeatSec.toFixed(3),
  sections,
  notes_by_difficulty: Object.fromEntries(Object.entries(DIFFICULTIES).map(([name, settings]) => [name, placeStabs(mapDifficulty(settings), name)])),
};
writeFileSync(outPath, JSON.stringify(chart));
const counts = Object.entries(chart.notes_by_difficulty).map(([name, notes]) => `${name} ${notes.length}`).join(", ");
console.log(`${basename(audioPath)}: ${chart.beats_per_min} beats a minute, first beat ${chart.first_beat_sec} s, ${sections.length} sections (${sections.filter((section) => section.is_drop).length} drops), ${phrases.filter((phrase) => phrase.repeats).length} of ${phrases.length} phrases repeating an earlier one, ${counts} targets -> ${outPath}`);
console.log("PASS");
