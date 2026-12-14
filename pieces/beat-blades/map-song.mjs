// Maps a song for Beat Blades: finds its tempo and beat, its quiet and loud parts and its drops, and places the targets on
// its strongest hits, for three difficulties.
//
//   node map-song.mjs <audio file> [--out charts/<name>.json] [--beats-per-min <n>] [--seed <n>]
//
// It needs ffmpeg. The chart says, for each target, when it's cut (time_sec), by which blade (hand: left or right), which
// way (cut_direction: up, down, left, right, up_left, up_right, down_left, down_right) and where (x and y, each -1 to 1); and the
// song's sections (energy_level 0 to 3, is_drop) for the world to follow. A cut flows like a real swing: a blade that cut
// down comes back up next. The last line is PASS or FAIL.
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
const DIFFICULTIES = {
  easy: { slotsPerBeat: 1, perBarByLevel: [0, 1, 2, 3], minimumGapSec: 0.55, doubleShare: 0 },
  normal: { slotsPerBeat: 2, perBarByLevel: [1, 2, 4, 5], minimumGapSec: 0.34, doubleShare: 0.12 },
  hard: { slotsPerBeat: 2, perBarByLevel: [1, 3, 6, 8], minimumGapSec: 0.22, doubleShare: 0.22 },
};
const LEAD_IN_SEC = 2.5;
// Which way a blade cuts next, after its last: a swing flows back the way it came.
const FLOW = {
  down: ["up", "up", "up_left", "up_right"],
  up: ["down", "down", "down_left", "down_right"],
  left: ["right", "right", "up_right", "down_right"],
  right: ["left", "left", "up_left", "down_left"],
  up_left: ["down_right", "down", "right"],
  up_right: ["down_left", "down", "left"],
  down_left: ["up_right", "up", "right"],
  down_right: ["up_left", "up", "left"],
};
// Where a target sits for its cut: a down cut is met high, an up cut low.
const heightOf = { down: 0.45, up: -0.35, left: 0.05, right: 0.05, up_left: -0.3, up_right: -0.3, down_left: 0.4, down_right: 0.4 };
const pick = (list) => list[Math.floor(random() * list.length)];

function strengthAt(timeSec) {
  const frame = timeSec * framesPerSec;
  let strongest = 0;
  for (let offset = -6; offset <= 6; offset += 1) strongest = Math.max(strongest, valueAt(onset, frame + offset));
  return strongest;
}

function mapDifficulty(settings) {
  const notes = [];
  const lastOf = { left: { timeSec: -9, cut: "up" }, right: { timeSec: -9, cut: "up" } };
  let nextHand = "right";
  for (const bar of bars) {
    if (bar.startSec < LEAD_IN_SEC) continue;
    const wanted = settings.perBarByLevel[bar.energyLevel];
    if (!wanted) continue;
    const slots = [];
    for (let slot = 0; slot < BEATS_PER_BAR * settings.slotsPerBeat; slot += 1) {
      const timeSec = bar.startSec + (slot * beatSec) / settings.slotsPerBeat;
      if (timeSec > durationSec - 1.5) continue;
      const isOnBeat = slot % settings.slotsPerBeat === 0;
      slots.push({ timeSec, score: strengthAt(timeSec) * (isOnBeat ? 1.25 : 1) * (slot === 0 ? 1.2 : 1) });
    }
    const chosen = slots.sort((first, second) => second.score - first.score).slice(0, wanted).sort((first, second) => first.timeSec - second.timeSec);
    for (const slot of chosen) {
      const isDouble = bar.energyLevel >= 2 && random() < settings.doubleShare * (bar.isDrop ? 2 : 1);
      const hands = isDouble ? ["left", "right"] : [nextHand];
      if (!isDouble && slot.timeSec - lastOf[nextHand].timeSec < settings.minimumGapSec * 2) {
        const other = nextHand === "left" ? "right" : "left";
        if (slot.timeSec - lastOf[other].timeSec < settings.minimumGapSec * 2) continue;
        hands[0] = other;
      }
      if (isDouble && hands.some((hand) => slot.timeSec - lastOf[hand].timeSec < settings.minimumGapSec * 1.5)) continue;
      // Two at once mirror each other, so both arms swing the same way outward or inward.
      const firstCut = pick(FLOW[lastOf[hands[0]].cut]);
      for (const hand of hands) {
        const cut = hand === hands[0] ? firstCut : mirror(firstCut);
        const side = hand === "left" ? -1 : 1;
        const x = side * (0.25 + random() * 0.55);
        const y = heightOf[cut] + (random() - 0.5) * 0.25;
        notes.push({ time_sec: +slot.timeSec.toFixed(3), hand, cut_direction: cut, x: +x.toFixed(2), y: +y.toFixed(2) });
        lastOf[hand] = { timeSec: slot.timeSec, cut };
      }
      nextHand = hands.at(-1) === "left" ? "right" : "left";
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
  notes_by_difficulty: Object.fromEntries(Object.entries(DIFFICULTIES).map(([name, settings]) => [name, mapDifficulty(settings)])),
};
writeFileSync(outPath, JSON.stringify(chart));
const counts = Object.entries(chart.notes_by_difficulty).map(([name, notes]) => `${name} ${notes.length}`).join(", ");
console.log(`${basename(audioPath)}: ${chart.beats_per_min} beats a minute, first beat ${chart.first_beat_sec} s, ${sections.length} sections (${sections.filter((section) => section.is_drop).length} drops), ${counts} targets -> ${outPath}`);
console.log("PASS");
