// `zaisma play-long`: a game played for minutes on this computer, to show what piles up before players meet it. One player (more with
// --bot-player-count) plays in a headless Chrome on the bench (bot-match.mjs), by the game's own bot or by the usual keys. Every reading
// clears up first, so what's left is what the game really holds on to. It's counted by the script players' browsers count with
// (measuring-script.js) and judged and worded as Zaisma does for their plays (play-course.mjs); Chrome's own allocation profile adds which
// code made the script memory still held. It's advice: nothing on Zaisma asks for it, and no answer of it holds an upload or a publish back.
import { readFileSync } from "node:fs";
import { runBotMatch } from "./bot-match.mjs";
import { KEPT_KINDS, KEPT_KIND_WORDS, PLAY_JUDGING_LIMITS, growingThingWords, growingThingsOf, growthOf, isKeptInBytes, keptPlaceWords, playChangeOf } from "./play-course.mjs";

export const PLAY_LONG_LIMITS = {
  minimumPlayDurationMin: 4,
  maximumPlayDurationMin: 60,
  defaultPlayDurationMin: 10,
  minimumBotPlayerCount: 1,
  maximumBotPlayerCount: 8,
  defaultBotPlayerCount: 1,
};

/** How often the game's frame says what it holds. */
const REPORT_INTERVAL_SEC = 5;
/** At most this many readings of a play, so clearing up takes little of it however long it is. */
const MAXIMUM_READING_COUNT = 40;
const MINIMUM_READING_INTERVAL_SEC = 12;
/** Clearing up a big game's memory can take seconds. */
const CLEAR_UP_TIMEOUT_MS = 30_000;
/** One allocation in about this many bytes is noted with the code that made it. */
const SAMPLING_INTERVAL_SIZE_BYTES = 32_768;
/** Listeners growing by less than this say nothing. */
const LEAST_LISTENER_GROWTH = 200;
const MAXIMUM_PLACE_COUNT = 5;

/** In every frame before the game's own scripts: the page around the game keeps what the game's frame says, and the game's frame says it. */
function newDocumentSourceOf(gameSiteUrl) {
  const setup = {
    site: "*", isTracingPlaces: true, isMemoryCleaned: true, frameRateBuckets: [15, 25, 30, 45, 60, 90, 120], graphicsFamilyPatterns: [],
    limits: { reportIntervalSec: REPORT_INTERVAL_SEC, aliveIntervalSec: REPORT_INTERVAL_SEC, longFrameDurationMs: 50, loadingGivenUpAfterSec: 120, maximumGameReportSizeBytes: 32_768 },
  };
  return `;(() => {
  if (location.origin !== ${JSON.stringify(gameSiteUrl)}) {
    const words = (globalThis.zaismaLongPlayWords = []);
    addEventListener("message", (event) => {
      if (event.origin !== ${JSON.stringify(gameSiteUrl)} || event.source?.parent !== window || !["zaisma:play-health", "zaisma:performance"].includes(event.data?.type) || words.length >= 200) return;
      words.push({ ...event.data, heardAtMs: Date.now() });
    });
    return;
  }
  globalThis.__ZAISMA_PERFORMANCE__ = ${JSON.stringify(setup)};
  ${readFileSync(new URL("./measuring-script.js", import.meta.url), "utf8")}
})();`;
}

const sleep = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));
const isRecord = (given) => given !== null && typeof given === "object" && !Array.isArray(given);
const numberOf = (given) => (typeof given === "number" && Number.isFinite(given) && given >= 0 ? given : null);

/** A game's file as its folder names it, from its address on the bench. */
function fileOf(address) {
  try {
    const path = decodeURIComponent(new URL(address).pathname).replace(/^\/_zaisma\/versions\/[a-z0-9_]+\//, "/").slice(1);
    return path === "" || path.endsWith("/") ? `${path}index.html` : path;
  } catch {
    return null;
  }
}

/** The script memory still held by the code that made it: from the profile's tree of calls to { place texts: bytes }. */
export function heldByPlace(profile) {
  const held = new Map();
  const visit = (node, places) => {
    const { functionName, url, lineNumber, columnNumber } = node.callFrame;
    const file = /^https?:/.test(url) && !/\/_zaisma\/[a-z-]+\.js/.test(url) ? fileOf(url) : null;
    const place = file && `${file}:${lineNumber + 1}:${columnNumber + 1}`;
    const inside = place ? [functionName ? `${functionName} (${place})` : place, ...places] : places;
    if (node.selfSize > 0 && inside.length) {
      const key = inside.slice(0, 4).join("\n");
      held.set(key, (held.get(key) ?? 0) + node.selfSize);
    }
    for (const child of node.children ?? []) visit(child, inside);
  };
  if (isRecord(profile?.head)) visit(profile.head, []);
  return held;
}

/** Reads the first player's game until the play's end; answers what judgeLongPlay reads. */
export function longPlayWatch({ playDurationMin, say }) {
  const readings = [];
  const seen = { keptPlaces: [], scriptMemoryPlaces: [], scriptErrors: new Map(), isStillAnswering: true };
  const readingIntervalMs = Math.max(MINIMUM_READING_INTERVAL_SEC, (playDurationMin * 60) / MAXIMUM_READING_COUNT) * 1000;
  let heardAtMs = 0;
  const watch = async ({ askPage, sendToGame, endsAtMs }) => {
    const startedAtMs = endsAtMs - playDurationMin * 60_000;
    const readProfile = async () => heldByPlace((await sendToGame("HeapProfiler.getSamplingProfile", {}, CLEAR_UP_TIMEOUT_MS))?.profile);
    await sendToGame("HeapProfiler.enable");
    await sendToGame("HeapProfiler.startSampling", { samplingInterval: SAMPLING_INTERVAL_SIZE_BYTES });
    let settledProfile = null, unansweredCount = 0, saidMinute = 0;
    const read = async () => {
      const clearedAtMs = Date.now();
      await sendToGame("HeapProfiler.collectGarbage", {}, CLEAR_UP_TIMEOUT_MS);
      const [counters, heap] = await Promise.all([sendToGame("Memory.getDOMCounters"), sendToGame("Runtime.getHeapUsage")]);
      // What the game's frame says next is of what's left.
      await sleep(REPORT_INTERVAL_SEC * 1000 + 700);
      const said = (await askPage("globalThis.zaismaLongPlayWords?.splice(0) ?? null")).filter(Array.isArray).flat().filter(isRecord);
      const health = said.findLast((words) => words.type === "zaisma:play-health" && words.heardAtMs >= clearedAtMs);
      if (!health) return void (unansweredCount += 1);
      unansweredCount = 0;
      const performances = said.filter((words) => words.type === "zaisma:performance" && words.heardAtMs > heardAtMs);
      heardAtMs = health.heardAtMs;
      const rates = performances.map((words) => numberOf(words.average_frames_per_sec)).filter((framesPerSec) => framesPerSec !== null);
      const measuredSec = performances.reduce((totalSec, words) => totalSec + (numberOf(words.measured_duration_sec) ?? 0), 0);
      const amounts = isRecord(health.kept_amounts) ? health.kept_amounts : {};
      const keptAmounts = Object.fromEntries(KEPT_KINDS.map((keptKind) => [keptKind, numberOf(amounts[keptKind])]).filter(([, amount]) => amount !== null));
      // Chrome's own number, exact once cleared up; the page's is rounded.
      if (numberOf(heap?.usedSize) !== null) keptAmounts.script_memory = heap.usedSize;
      readings.push({
        atSec: Math.round((Date.now() - startedAtMs) / 1000), framesPerSec: rates.length ? Math.round(rates.reduce((sum, framesPerSec) => sum + framesPerSec, 0) / rates.length) : null,
        longFramesPerMin: measuredSec ? Math.round((performances.reduce((longFrameCount, words) => longFrameCount + (numberOf(words.long_frame_count) ?? 0), 0) / measuredSec) * 600) / 10 : null,
        keptAmounts, eventListenerCount: numberOf(counters?.jsEventListeners),
      });
      seen.keptPlaces = Array.isArray(health.kept_places) ? health.kept_places : [];
      for (const words of said.filter((each) => each.type === "zaisma:play-health")) {
        for (const error of Array.isArray(words.script_errors) ? words.script_errors.filter(isRecord) : []) {
          const key = `${error.error_name}\n${error.error_place ?? ""}`;
          seen.scriptErrors.set(key, (seen.scriptErrors.get(key) ?? 0) + (numberOf(error.error_count) ?? 0));
        }
      }
      const minute = Math.floor((Date.now() - startedAtMs) / 60_000);
      if (minute > saidMinute && minute % Math.max(1, Math.round(playDurationMin / 10)) === 0) say(`${(saidMinute = minute)} min: ${readingWords(readings.at(-1))}`);
      if (!settledProfile && readings.at(-1).atSec >= PLAY_JUDGING_LIMITS.settlingDurationSec) settledProfile = await readProfile();
    };
    while (Date.now() < endsAtMs) {
      const nextAtMs = Date.now() + readingIntervalMs;
      await read();
      // A game that has said nothing for this long crashed, or is stuck in its own code.
      if (unansweredCount >= 4) {
        seen.isStillAnswering = false;
        return;
      }
      await sleep(Math.max(0, Math.min(nextAtMs, endsAtMs) - Date.now()));
    }
    const atEnd = await readProfile();
    seen.scriptMemoryPlaces = [...atEnd].map(([key, sizeBytes]) => ({ place_texts: key.split("\n"), size_bytes: sizeBytes - (settledProfile?.get(key) ?? 0) })).filter((place) => place.size_bytes > 0).sort((first, second) => second.size_bytes - first.size_bytes).slice(0, MAXIMUM_PLACE_COUNT);
  };
  return { watch, readings, seen };
}

const formatted = (amountNumber) => Math.round(amountNumber).toLocaleString("en-US");
const megabytes = (sizeBytes) => `${formatted(sizeBytes / 1024 ** 2)} MB`;
/** 120 textures, 84 page elements, 45 MB script memory. */
function readingWords(reading) {
  const kinds = KEPT_KINDS.filter((keptKind) => reading.keptAmounts[keptKind]).map((keptKind) => `${isKeptInBytes(keptKind) ? megabytes(reading.keptAmounts[keptKind]) : formatted(reading.keptAmounts[keptKind])} ${KEPT_KIND_WORDS[keptKind].words}`);
  return [...kinds, ...(reading.framesPerSec === null ? [] : [`${reading.framesPerSec} frames a second`])].join(", ") || "nothing counted";
}

/**
 * A long play, judged: { is_steady, play_duration_min, bot_player_count, readings, growing_things ({ kept_kind, first_count, last_count,
 * first_size_bytes, last_size_bytes, message, fix, place_texts }), play_change, script_memory_places, script_errors, problems, notes }.
 */
export function judgeLongPlay({ readings, seen }, { playDurationMin, botPlayerCount, hasBotPlayer, errorCount, firstErrorMessage }) {
  const course = {
    at_secs: readings.map((reading) => reading.atSec), frames_per_sec: readings.map((reading) => reading.framesPerSec), long_frames_per_min: readings.map((reading) => reading.longFramesPerMin),
    kept_amounts: Object.fromEntries(KEPT_KINDS.map((keptKind) => [keptKind, readings.map((reading) => reading.keptAmounts[keptKind] ?? null)])),
  };
  const problems = [], notes = [];
  const listenerGrowth = growthOf(readings.filter((reading) => reading.atSec >= PLAY_JUDGING_LIMITS.settlingDurationSec && reading.eventListenerCount !== null).map((reading) => reading.eventListenerCount), LEAST_LISTENER_GROWTH);
  const growingThings = growingThingsOf(course, { isMemoryCleaned: true }).map((growing) => {
    const place = seen.keptPlaces.find((each) => isRecord(each) && each.kept_kind === growing.kept_kind && Array.isArray(each.place_texts) && each.place_texts.length);
    const placeTexts = growing.kept_kind === "script_memory" ? (seen.scriptMemoryPlaces[0]?.place_texts ?? []) : (place?.place_texts.map(String).slice(0, 4) ?? []);
    const madeWords = !placeTexts.length ? "" : growing.kept_kind === "script_memory" ? ` Most of what was added and kept was made in ${placeTexts[0]}${placeTexts.length > 1 ? `, called from ${placeTexts.slice(1).join(", then ")}` : ""}.` : ` ${keptPlaceWords({ kept_kind: growing.kept_kind, kept_count: 1, place_texts: placeTexts })}`;
    return { ...growing, message: `${growingThingWords(growing)}, and nothing let go of them.${madeWords}`.replace("let go of them", isKeptInBytes(growing.kept_kind) ? "let go of it" : "let go of them"), fix: KEPT_KIND_WORDS[growing.kept_kind].letGoWords, place_texts: placeTexts };
  });
  const playChange = playChangeOf(course);
  const problem = (code, message, fix) => problems.push({ code, message, field: null, fix });
  if (listenerGrowth) problem("event_listeners_growing", `Event listeners went from ${formatted(listenerGrowth.firstAmount)} to ${formatted(listenerGrowth.lastAmount)}.`, "Take each listener off when what it listens for is gone, or put one on the window once.");
  if (playChange?.is_slowed) problem("play_slowed", `It slowed as it went: ${playChange.early_frames_per_sec} frames a second early on and ${playChange.late_frames_per_sec} late, with ${playChange.early_long_frames_per_min} and ${playChange.late_long_frames_per_min} long frames a minute.`, "Look for a list the game walks every frame that only gets longer.");
  if (!seen.isStillAnswering) problem("game_stopped_answering", `The game stopped answering ${readings.length ? `after ${Math.max(1, Math.round(readings.at(-1).atSec / 60))} minutes` : "before the first reading"}: its page crashed or is stuck in its own code.`, "Open it with zaisma play-locally and play as long, with the browser's console open.");
  else if (readings.length < PLAY_JUDGING_LIMITS.minimumJudgedReadingCount) problem("too_few_readings", `Only ${readings.length} readings came back, too few to judge.`, "Close what else is busy on this computer, or play longer with --play-duration-min.");
  if (errorCount) problem("game_error", `The game had ${errorCount} error${errorCount === 1 ? "" : "s"} it didn't catch. The first: ${firstErrorMessage}`, "Fix the error, then run this again: what it cut short may hide what grows.");
  if (!hasBotPlayer) notes.push({ code: "played_by_keys", message: "The game has no bot for its own player, so it was walked, jumped and clicked about by the usual keys, and any Play or Continue button was pressed. What those never reach wasn't tried.", fix: "Have it play its own player as a bot in a match (createBotPlayer in @zaisma/bots) to try a real match." });
  notes.push({ code: "drawn_in_software", message: "Chrome draws this without the graphics card, so its frame rate here says only whether it changes.", fix: "See players' own in get_stats, or play it on the device." });
  return {
    is_steady: !growingThings.length && !problems.length, play_duration_min: playDurationMin, bot_player_count: botPlayerCount,
    readings: readings.map((reading) => ({
      at_sec: reading.atSec, frames_per_sec: reading.framesPerSec, long_frames_per_min: reading.longFramesPerMin, event_listener_count: reading.eventListenerCount,
      kept_things: KEPT_KINDS.filter((keptKind) => reading.keptAmounts[keptKind] !== undefined).map((keptKind) => ({ kept_kind: keptKind, kept_count: isKeptInBytes(keptKind) ? null : reading.keptAmounts[keptKind], size_bytes: isKeptInBytes(keptKind) ? reading.keptAmounts[keptKind] : null })),
    })),
    growing_things: growingThings, play_change: playChange, script_memory_places: seen.scriptMemoryPlaces.map((place) => ({ ...place, size_bytes: Math.round(place.size_bytes) })),
    script_errors: [...seen.scriptErrors].map(([key, scriptErrorCount]) => ({ error_name: key.split("\n")[0], error_place: key.split("\n")[1] || null, error_count: scriptErrorCount })), problems, notes,
  };
}

/** Runs one: { benchUrl, playDurationMin, botPlayerCount, chromePath, say }. */
export async function playLong({ benchUrl, playDurationMin, botPlayerCount, chromePath, say }) {
  const watched = longPlayWatch({ playDurationMin, say });
  const match = await runBotMatch({ benchUrl, botPlayerCount, matchDurationSec: playDurationMin * 60, chromePath, longPlay: { newDocumentSourceOf, watch: watched.watch }, say });
  const player = match.bot_players[0];
  return judgeLongPlay(watched, { playDurationMin, botPlayerCount, hasBotPlayer: player.has_bot_player, errorCount: player.error_count, firstErrorMessage: player.first_error_message });
}

/** The answer as lines for people; the last is PASS (nothing kept growing) or ADVICE. */
export function longPlayLines(answer) {
  const lines = [`Played for ${answer.play_duration_min} minutes, ${answer.readings.length} readings, each with what the game dropped cleared first:`];
  const shown = [0, Math.floor((answer.readings.length - 1) / 2), answer.readings.length - 1].filter((readingIndex, i, list) => readingIndex >= 0 && list.indexOf(readingIndex) === i);
  for (const readingIndex of shown) {
    const reading = answer.readings[readingIndex];
    lines.push(`  ${(reading.at_sec / 60).toFixed(1)} min: ${readingWords({ framesPerSec: reading.frames_per_sec, keptAmounts: Object.fromEntries(reading.kept_things.map((kept) => [kept.kept_kind, kept.size_bytes ?? kept.kept_count])) })}`);
  }
  for (const growing of answer.growing_things) lines.push(`! ${growing.message} ${growing.fix} (${growing.kept_kind})`);
  for (const problem of answer.problems) lines.push(`! ${problem.message} ${problem.fix} (${problem.code})`);
  for (const each of answer.notes) lines.push(`· ${each.message} ${each.fix} (${each.code})`);
  if (answer.is_steady) lines.push("Nothing kept growing.");
  lines.push(answer.is_steady ? "PASS" : "ADVICE");
  return lines;
}
