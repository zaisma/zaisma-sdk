// How online play felt to one player, judged: whether it was smooth, what kept it from being so, and the words that say what's likely
// behind it and what to do. Zaisma judges a live visit by this (packages/core/src/play-quality.ts, get_stats, the dashboard) and
// `zaisma try-online` a bot's, so a game is told the same thing before it's published as after.

/** Upper edges of how far behind the room everyone else is drawn, in ms. */
export const OTHERS_BEHIND_BUCKETS_MS = [50, 80, 100, 130, 160, 200, 250, 300, 400, 600, 1000];

/** Why a player's own character was put back from where they had it, as the online core saw it (pieces/net/feel.js). play_feel_days keeps the counts in this order: a new one goes at the end. */
export const PULL_BACK_CAUSES = ["game_busy", "room_paused", "late_input", "bumped", "steps_differ"];

/** What kept a visit's online play from feeling smooth. A visit has the first that fits. */
export const PLAY_FAULT_KINDS = ["dropped", "room_paused", "network_froze", "game_froze", "pulled_back", "things_jumped", "shown_late"];

/** What counts as smooth. */
export const SMOOTH_PLAY_LIMITS = {
  /** A shorter time in rooms says too little to judge. */
  minimumJudgedDurationSec: 30,
  /** A drop the player is back from this soon goes by unnoticed, as in the room's own numbers (room-reliability.ts, FELT_DROP_DURATION_MS). */
  maximumUnfeltDropDurationMs: 1000,
  /** Standing still for up to this share of the time, or this long, passes unnoticed enough. */
  maximumFrozenPct: 0.5,
  minimumFrozenDurationMs: 1000,
  maximumPullBacksPerMin: 1,
  minimumPullBackCount: 2,
  maximumThingFaultsPerMin: 2,
  minimumThingFaultCount: 3,
  maximumOthersBehindDurationMs: 300,
};

const sumOf = (rows, pick) => rows.reduce((totalCount, row) => totalCount + pick(row), 0);

/** The middle of how late everyone else was shown, by its counts; null with none. */
function medianOthersBehindMs(counts) {
  const halfCount = sumOf(counts, (bucketCount) => bucketCount) / 2;
  let passedCount = 0;
  for (const [i, bucketCount] of counts.entries()) {
    if (bucketCount && passedCount + bucketCount >= halfCount) {
      const lowerEdgeMs = i === 0 ? 0 : OTHERS_BEHIND_BUCKETS_MS[i - 1];
      return lowerEdgeMs + ((OTHERS_BEHIND_BUCKETS_MS[i] ?? lowerEdgeMs) - lowerEdgeMs) * ((halfCount - passedCount) / bucketCount);
    }
    passedCount += bucketCount;
  }
  return null;
}

/** What kept a visit from feeling smooth, "none" for one that did, or null for one too short to say. */
export function playFaultOf(quality) {
  const { minimumJudgedDurationSec, maximumFrozenPct, minimumFrozenDurationMs, maximumPullBacksPerMin, minimumPullBackCount, maximumThingFaultsPerMin, minimumThingFaultCount, maximumOthersBehindDurationMs, maximumUnfeltDropDurationMs } = SMOOTH_PLAY_LIMITS;
  // Leaving the tab is the player's own doing; the room keeps their place, and it's no fault of how play felt.
  if (quality.drops.some((drop) => drop.drop_cause !== "device_slept" && (!drop.is_back || drop.drop_duration_ms > maximumUnfeltDropDurationMs))) return "dropped";
  if (quality.room_play_duration_sec < minimumJudgedDurationSec) return null;
  const { feel } = quality;
  const isTooLongMs = (durationMs) => durationMs > Math.max(minimumFrozenDurationMs, quality.room_play_duration_sec * 10 * maximumFrozenPct);
  const roomPauseDurationMs = feel?.room_pause_duration_ms ?? 0;
  if (isTooLongMs(roomPauseDurationMs)) return "room_paused";
  if (isTooLongMs(quality.freeze_duration_ms - quality.game_busy_freeze_duration_ms - roomPauseDurationMs)) return "network_froze";
  if (isTooLongMs(quality.game_busy_freeze_duration_ms)) return "game_froze";
  if (!feel || feel.measured_duration_sec < minimumJudgedDurationSec) return "none";
  const isTooOften = (faultCount, maximumPerMin, minimumCount) => faultCount >= minimumCount && faultCount > (maximumPerMin * feel.measured_duration_sec) / 60;
  if (isTooOften(sumOf(PULL_BACK_CAUSES, (cause) => feel.pull_back_counts[cause]), maximumPullBacksPerMin, minimumPullBackCount)) return "pulled_back";
  if (isTooOften(sumOf(feel.things, (sharedThing) => sharedThing.jump_count + sharedThing.standstill_count), maximumThingFaultsPerMin, minimumThingFaultCount)) return "things_jumped";
  if ((medianOthersBehindMs(feel.others_behind_counts) ?? 0) > maximumOthersBehindDurationMs) return "shown_late";
  return "none";
}

const NOTHING_TO_CHANGE = "Nothing in your game: their place in the room is held, and they carry on where they were.";
const DROP_WORDS = {
  device_slept: { message: "Players lost their connection, most often because they left the tab or their device slept.", fix: NOTHING_TO_CHANGE },
  network_lost: { message: "Players lost their connection, most often because their device lost its signal.", fix: NOTHING_TO_CHANGE },
  network_changed: { message: "Players lost their connection, most often because their device changed networks, from Wi-Fi to a phone's line or back.", fix: NOTHING_TO_CHANGE },
  weak_network: { message: "Players lost their connection, most often after their line went weak or quiet.", fix: `${NOTHING_TO_CHANGE} Sending less helps a weak line: the game's room traffic shows what weighs the most.` },
  connection_cut: { message: "Players lost their connection, and nothing around it says why.", fix: `${NOTHING_TO_CHANGE} If it stays high, tell Zaisma on the forum.` },
  game_busy: { message: "Players lost their connection because the game held the browser up for over a second and a half.", fix: "Split what takes long, such as building a level, over many frames." },
  room_restarted: { message: "Players lost their connection because the room started again.", fix: "Read the game's logs for what stopped it: an error in the game server, or too much memory." },
  room_busy: { message: "Players lost their connection because the room had more to do than it has time for.", fix: "Do less in each tick, or let fewer players into a room." },
};

const PULL_BACK_WORDS = {
  steps_differ: {
    message: "Players were pulled back: their browser and your game server worked out the same move differently.",
    fix: "Push, slow and move a player in the shared step, never on the game server alone, and keep chance, the clock and anything only one side knows out of that step.",
  },
  late_input: { message: "Players were pulled back: on an uneven line, what they pressed reached the game server too late.", fix: "Send less, which helps a weak line the most: the game's room traffic shows what weighs the most." },
  bumped: { message: "Players were pulled back as they ran into something that was elsewhere on the game server.", fix: "Move lifts, trains and other things players touch by a rule both sides work out, and let players slip past each other." },
  room_paused: { message: "Players were pulled back after the room stood still for a moment.", fix: "Keep each tick short, and have the game server wait on the database in a task beside the match: the whole room waits for a handler." },
  game_busy: { message: "Players were pulled back after the game froze their browser for a moment.", fix: "Split what takes long, such as building a level, over many frames." },
};

/** "crate", "crate and door", "crate, door and boat". */
const namesOf = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

function thingWords({ shared_things: things }) {
  const faultCount = (sharedThing) => sharedThing.jump_count + sharedThing.standstill_count;
  // The few that are most of it: a kind with a quarter as many as the worst is worth its name, one with a handful isn't.
  const atFault = things.filter((sharedThing) => faultCount(sharedThing) > 0 && faultCount(sharedThing) * 4 >= faultCount(things[0])).slice(0, 3);
  const connectionFaultCount = (sharedThing) => sharedThing.connection_jump_count + sharedThing.connection_standstill_count;
  const names = namesOf(atFault.map((sharedThing) => ({ player: "other players", bot: "bots" })[sharedThing.thing_name] ?? sharedThing.thing_name.replace(/_/g, " ")));
  const jumpCount = sumOf(atFault, (sharedThing) => sharedThing.jump_count), standstillCount = sumOf(atFault, (sharedThing) => sharedThing.standstill_count);
  if (sumOf(atFault, connectionFaultCount) * 2 > jumpCount + standstillCount) return { message: `Things jumped or stood still, most of all: ${names}. Most of it came right after the player's line lost or held up what the room sent.`, fix: "Send less, which helps a weak line the most: the game's room traffic shows what weighs the most." };
  return standstillCount > jumpCount
    ? { message: `Things stood still and then caught up, most of all: ${names}. The room has more to say than fits, so some of it waits its turn.`, fix: "Share fewer moving things, say far ones less often, or let each snapshot hold more." }
    : { message: `Things jumped from place to place, most of all: ${names}. Your game server likely sets where they are instead of moving them there.`, fix: "Move them in the shared step. Where you mean to put one somewhere else, say it's a teleport, so nobody sees it fly there." };
}

/** What a fault says to the game's developer, by what's most behind it. */
export function faultWords(faultKind, felt) {
  switch (faultKind) {
    case "dropped":
      return DROP_WORDS[felt.drops.find((drop) => drop.drop_cause !== "device_slept" && drop.drop_count > 0)?.drop_cause ?? "connection_cut"];
    case "room_paused":
      return { message: `Everything stood still for everyone${felt.average_room_pause_duration_ms === null ? "" : `, ${felt.average_room_pause_duration_ms} ms at a time`}: the room itself paused.`, fix: "Keep each tick short, have the game server wait on the database in a task beside the match, and do heavy first work, such as building the world, before players are in." };
    case "network_froze":
      return { message: "Everything stood still for a player while the room played on: their line lost or held up what it sent.", fix: "Send less, which helps a weak line the most: the game's room traffic shows what weighs the most." };
    case "game_froze":
      return { message: "The game froze: it held the browser up, so nothing was drawn or heard.", fix: "Split what takes long over many frames: the game's frame costs show what takes the most." };
    case "pulled_back":
      return PULL_BACK_WORDS[felt.pull_backs[0]?.pull_back_cause ?? "steps_differ"];
    case "things_jumped":
      return thingWords(felt);
    case "shown_late":
      return { message: `Everyone else is shown ${felt.median_others_behind_duration_ms ?? "over 300"} ms late, because what the room sends comes unevenly.`, fix: "Send less, and keep each tick short, so what the room sends comes evenly." };
  }
}

/** What the online core counted since it was last asked (pieces/net/feel.js), added to a visit's feel; null starts one, and null adds nothing. */
export function addCounted(feel, counted) {
  if (!counted) return feel;
  const added = feel ?? { measured_duration_sec: 0, room_pause_count: 0, room_pause_duration_ms: 0, pull_back_counts: Object.fromEntries(PULL_BACK_CAUSES.map((cause) => [cause, 0])), others_behind_counts: new Array(OTHERS_BEHIND_BUCKETS_MS.length + 1).fill(0), things: [] };
  added.measured_duration_sec += counted.measuredDurationMs / 1000;
  added.room_pause_count += counted.roomPauseCount;
  added.room_pause_duration_ms += counted.roomPauseDurationMs;
  for (const cause of PULL_BACK_CAUSES) added.pull_back_counts[cause] += counted.pullBackCounts[cause] ?? 0;
  for (const behindDurationMs of counted.othersBehindDurationsMs) {
    const i = OTHERS_BEHIND_BUCKETS_MS.findIndex((edgeMs) => behindDurationMs < edgeMs);
    added.others_behind_counts[i === -1 ? OTHERS_BEHIND_BUCKETS_MS.length : i] += 1;
  }
  for (const countedThing of counted.things) {
    let sharedThing = added.things.find((each) => each.thing_name === countedThing.thingName);
    if (!sharedThing) added.things.push((sharedThing = { thing_name: countedThing.thingName, shown_duration_sec: 0, jump_count: 0, standstill_count: 0, connection_jump_count: 0, connection_standstill_count: 0 }));
    sharedThing.shown_duration_sec += countedThing.shownDurationMs / 1000;
    sharedThing.jump_count += countedThing.jumpCount;
    sharedThing.standstill_count += countedThing.standstillCount;
    // An online core from before 3.9 doesn't say them.
    sharedThing.connection_jump_count += countedThing.connectionJumpCount ?? 0;
    sharedThing.connection_standstill_count += countedThing.connectionStandstillCount ?? 0;
  }
  return added;
}

/** Visits added up into what a fault's words are made from. */
export function feltOf(plays) {
  const feels = plays.flatMap(({ feel }) => (feel ? [feel] : []));
  const things = new Map();
  for (const sharedThing of feels.flatMap((feel) => feel.things)) {
    const added = things.get(sharedThing.thing_name) ?? { thing_name: sharedThing.thing_name, jump_count: 0, standstill_count: 0, connection_jump_count: 0, connection_standstill_count: 0 };
    things.set(sharedThing.thing_name, {
      ...added, jump_count: added.jump_count + sharedThing.jump_count, standstill_count: added.standstill_count + sharedThing.standstill_count,
      connection_jump_count: added.connection_jump_count + sharedThing.connection_jump_count, connection_standstill_count: added.connection_standstill_count + sharedThing.connection_standstill_count,
    });
  }
  const dropCauses = [...new Set(plays.flatMap(({ drops }) => drops.map((drop) => drop.drop_cause)))];
  const roomPauseCount = sumOf(feels, (feel) => feel.room_pause_count);
  const othersBehindMs = medianOthersBehindMs(OTHERS_BEHIND_BUCKETS_MS.concat(Infinity).map((_, i) => sumOf(feels, (feel) => feel.others_behind_counts[i])));
  return {
    pull_backs: PULL_BACK_CAUSES.map((cause) => ({ pull_back_cause: cause, pull_back_count: sumOf(feels, (feel) => feel.pull_back_counts[cause]) })).sort((first, second) => second.pull_back_count - first.pull_back_count),
    shared_things: [...things.values()].sort((first, second) => second.jump_count + second.standstill_count - first.jump_count - first.standstill_count),
    median_others_behind_duration_ms: othersBehindMs === null ? null : Math.round(othersBehindMs),
    average_room_pause_duration_ms: roomPauseCount ? Math.round(sumOf(feels, (feel) => feel.room_pause_duration_ms) / roomPauseCount) : null,
    drops: dropCauses.map((dropCause) => ({ drop_cause: dropCause, drop_count: sumOf(plays, ({ drops }) => drops.filter((drop) => drop.drop_cause === dropCause).length) })).sort((first, second) => second.drop_count - first.drop_count),
  };
}
