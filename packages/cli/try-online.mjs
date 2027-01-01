// `zaisma try-online`: how a game's online play holds up on real connections, before anyone plays it. A bot match (bot-match.mjs) on this
// computer, each bot on a connection players have, judged by the numbers and in the words the game's own stats use once it's live
// (play-feel.mjs). It's advice: nothing on Zaisma asks for it, and no answer of it holds an upload or a publish back.
import { problemsOf, runBotMatch } from "./bot-match.mjs";
import { addCounted, faultWords, feltOf, playFaultOf, PLAY_FAULT_KINDS, SMOOTH_PLAY_LIMITS } from "./play-feel.mjs";

/** What each connection adds to this computer's own: its round trip, how uneven it is, and packets lost (sent again, holding up what comes after). */
export const CONNECTION_KINDS = {
  good: { added_ping_duration_ms: 24, jitter_duration_ms: 4, packet_loss_pct: 0 },
  ordinary: { added_ping_duration_ms: 70, jitter_duration_ms: 12, packet_loss_pct: 0.1 },
  weak_phone: { added_ping_duration_ms: 150, jitter_duration_ms: 45, packet_loss_pct: 2 },
  far_away: { added_ping_duration_ms: 240, jitter_duration_ms: 20, packet_loss_pct: 0.3 },
};
/** A room as players make one up, by their place in it. */
const MIXED_CONNECTION_KINDS = ["ordinary", "weak_phone", "good", "ordinary", "far_away", "ordinary", "weak_phone", "ordinary"];
export const connectionKindOf = (connectionKind, botPlayerIndex) => (connectionKind === "mixed" ? MIXED_CONNECTION_KINDS[botPlayerIndex % MIXED_CONNECTION_KINDS.length] : connectionKind);

export const TRY_ONLINE_LIMITS = {
  minimumBotPlayerCount: 2,
  maximumBotPlayerCount: 16,
  defaultBotPlayerCount: 8,
  /** Long enough to judge by: what a room says of its first and last moments is left out. */
  minimumMatchDurationSec: 45,
  maximumMatchDurationSec: 600,
  defaultMatchDurationSec: 60,
};

const DROP_CAUSES = ["device_slept", "network_lost", "network_changed", "game_busy", "room_restarted", "room_busy", "weak_network", "connection_cut"];
const THING_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const isRecord = (given) => given !== null && typeof given === "object" && !Array.isArray(given);
const numberOf = (given) => (typeof given === "number" && Number.isFinite(given) && given > 0 ? given : 0);
const listOf = (given) => (Array.isArray(given) ? given.slice(0, 200) : []);

/** What the online core counted, held to its shape: it comes through the game's page, whose words are the game's own code's. */
function readCounted(feel) {
  if (!isRecord(feel)) return null;
  return {
    measuredDurationMs: numberOf(feel.measuredDurationMs), roomPauseCount: numberOf(feel.roomPauseCount), roomPauseDurationMs: numberOf(feel.roomPauseDurationMs),
    pullBackCounts: Object.fromEntries(Object.entries(isRecord(feel.pullBackCounts) ? feel.pullBackCounts : {}).map(([cause, pullBackCount]) => [cause, numberOf(pullBackCount)])),
    othersBehindDurationsMs: listOf(feel.othersBehindDurationsMs).map(numberOf),
    things: listOf(feel.things).filter((sharedThing) => isRecord(sharedThing) && THING_NAME_PATTERN.test(String(sharedThing.thingName)))
      .map((sharedThing) => ({ thingName: sharedThing.thingName, shownDurationMs: numberOf(sharedThing.shownDurationMs), jumpCount: numberOf(sharedThing.jumpCount), standstillCount: numberOf(sharedThing.standstillCount), connectionJumpCount: numberOf(sharedThing.connectionJumpCount), connectionStandstillCount: numberOf(sharedThing.connectionStandstillCount) })),
  };
}

/** A bot's match as its room told it, added up the way the game page adds up a visit. */
export function playOfRoomWords(roomWords) {
  const play = { room_play_duration_sec: 0, freeze_duration_ms: 0, game_busy_freeze_duration_ms: 0, drops: [], feel: null };
  const pingDurationsMs = [];
  let droppedAtMs = null, dropCause = null;
  for (const words of roomWords) {
    if (words.type === "zaisma:room-quality") {
      play.room_play_duration_sec += numberOf(words.openDurationMs) / 1000;
      play.freeze_duration_ms += numberOf(words.freezeDurationMs);
      play.game_busy_freeze_duration_ms += numberOf(words.gameBusyFreezeDurationMs);
      play.feel = addCounted(play.feel, readCounted(words.feel));
      pingDurationsMs.push(...listOf(words.pingDurationsMs).map(numberOf));
    } else if (words.type === "zaisma:room-dropped") {
      droppedAtMs = numberOf(words.heardAtMs);
      dropCause = DROP_CAUSES.includes(words.dropCause) ? words.dropCause : "connection_cut";
    } else if (words.type === "zaisma:room-drop-over") {
      // No cause: the connection had only gone quiet, which its freeze says already.
      if (DROP_CAUSES.includes(words.dropCause)) play.drops.push({ drop_cause: words.dropCause, drop_duration_ms: numberOf(words.dropDurationMs), is_back: words.isBack === true });
      droppedAtMs = null;
    }
  }
  if (droppedAtMs !== null) play.drops.push({ drop_cause: dropCause, drop_duration_ms: 0, is_back: false });
  pingDurationsMs.sort((first, second) => first - second);
  return { play, medianPingDurationMs: pingDurationsMs.length ? Math.round(pingDurationsMs[Math.floor(pingDurationsMs.length / 2)]) : null };
}

const sumOf = (rows, pick) => rows.reduce((totalCount, row) => totalCount + pick(row), 0);
/** What only says that a game has no bot of its own: its keys were pressed instead. */
const NO_BOT_PROBLEM_CODES = ["bot_player_not_played"];

/**
 * A match on these connections, judged: { is_smooth, bot_player_count, match_duration_sec, connection_kind, has_rooms, room_code,
 * judged_player_count, smooth_player_count, players, faults ({ fault_kind, player_count, message, fix }, the most players first),
 * slowest_call, notes ({ code, message, fix }: what to know of the match itself), problems (as a bot match's) }.
 */
export function judgeOnlineTry(match, connectionKind) {
  const tried = match.bot_players.map((botPlayer, i) => ({ botPlayer, kind: connectionKindOf(connectionKind, i), ...playOfRoomWords(botPlayer.room_words ?? []) })).map((each) => ({ ...each, faultKind: playFaultOf(each.play) }));
  const players = tried.map(({ botPlayer, kind, play, medianPingDurationMs, faultKind }) => {
    const felt = feltOf([play]);
    return {
      player_number: botPlayer.player_number, player_id: botPlayer.player_id, room_code: botPlayer.room_code, connection_kind: kind, has_bot_player: botPlayer.has_bot_player, fault_kind: faultKind,
      median_ping_duration_ms: medianPingDurationMs, others_behind_duration_ms: felt.median_others_behind_duration_ms, freeze_duration_ms: Math.round(play.freeze_duration_ms), pull_back_count: sumOf(felt.pull_backs, (pullBack) => pullBack.pull_back_count),
      jump_count: sumOf(felt.shared_things, (sharedThing) => sharedThing.jump_count), standstill_count: sumOf(felt.shared_things, (sharedThing) => sharedThing.standstill_count),
      connection_jump_count: sumOf(felt.shared_things, (sharedThing) => sharedThing.connection_jump_count), connection_standstill_count: sumOf(felt.shared_things, (sharedThing) => sharedThing.connection_standstill_count), drop_count: play.drops.length,
      error_count: botPlayer.error_count, first_error_message: botPlayer.first_error_message,
    };
  });
  const judged = tried.filter(({ faultKind }) => faultKind !== null);
  const faults = PLAY_FAULT_KINDS.map((faultKind) => ({ faultKind, atFault: judged.filter((each) => each.faultKind === faultKind) }))
    .filter(({ atFault }) => atFault.length)
    .sort((first, second) => second.atFault.length - first.atFault.length)
    .map(({ faultKind, atFault }) => ({ fault_kind: faultKind, player_count: atFault.length, ...faultWords(faultKind, feltOf(atFault.map(({ play }) => play))) }));
  const problems = match.problems.filter((problem) => !NO_BOT_PROBLEM_CODES.includes(problem.code));
  if (match.has_rooms === false) problems.push({ code: "no_rooms", message: "The game server runs no rooms, so there's no online play to try.", field: null, fix: "Export setup from the game server, and have the game join a room with Zaisma.joinRoom." });
  const notes = [];
  const note = (code, message, fix) => notes.push({ code, message, fix });
  const judgedText = `${SMOOTH_PLAY_LIMITS.minimumJudgedDurationSec} seconds`;
  if (match.has_rooms !== false && judged.length < players.length) note("not_judged", `${players.length - judged.length} of ${players.length} players weren't in the room for ${judgedText}, too little to say how it felt.`, "If they joined late or not at all, the game may wait for a press: have it join as it opens. Otherwise give a longer --match-duration-sec.");
  if (judged.length && judged.every(({ play }) => !play.feel)) note("only_connection_measured", "The game shares nothing through @zaisma/net 3.6 or newer, so this says only how the connection held: not whether anyone was pulled back or anything jumped.", "Share its players and things through @zaisma/net, or update it with npx @zaisma/cli pieces update @zaisma/net, to have that measured here and in the game's stats, with nothing more to add.");
  if (tried.some(({ play, faultKind }) => faultKind === "game_froze" || play.game_busy_freeze_duration_ms > SMOOTH_PLAY_LIMITS.minimumFrozenDurationMs)) note("computer_shared", `All ${players.length} players' games ran on this computer at once, which may be what froze them: each player has a computer to themselves.`, "Try again with fewer, like --bot-player-count 3. If it still freezes, it's the game.");
  if (match.has_rooms !== false && tried.some(({ botPlayer }) => !botPlayer.has_bot_player)) note("played_by_keys", "The game has no bot for its own player, so they walked, jumped and clicked about by the usual keys: W, A, S, D, the arrows, Space and the mouse.", "For bots that play the game as it's meant to be, add @zaisma/bots (its README, Bot matches).");
  const smoothCount = judged.filter(({ faultKind }) => faultKind === "none").length;
  return {
    is_smooth: judged.length > 0 && smoothCount === players.length && !problems.length, bot_player_count: match.bot_player_count, match_duration_sec: match.match_duration_sec, connection_kind: connectionKind, has_rooms: match.has_rooms, room_code: match.room_code,
    judged_player_count: judged.length, smooth_player_count: smoothCount, players, faults, slowest_call: match.slowest_call ?? null, notes, problems,
  };
}

/** Runs one: { benchUrl, botPlayerCount, matchDurationSec, connectionKind ("mixed" or one of CONNECTION_KINDS), chromePath, say }. */
export async function tryOnline({ benchUrl, botPlayerCount, matchDurationSec, connectionKind, chromePath, say }) {
  const match = await runBotMatch({ benchUrl, botPlayerCount, matchDurationSec, chromePath, shownPlayerCount: 0, conditionsOf: (botPlayerIndex) => CONNECTION_KINDS[connectionKindOf(connectionKind, botPlayerIndex)], say });
  return judgeOnlineTry(match, connectionKind);
}

const CONNECTION_WORDS = { good: "a good connection", ordinary: "an ordinary connection", weak_phone: "a weak phone connection", far_away: "far away" };
const FAULT_WORDS = { dropped: "lost the connection", room_paused: "the room paused", network_froze: "stood still", game_froze: "the game froze", pulled_back: "pulled back", things_jumped: "things jumped", shown_late: "others shown late" };
const connectionFaultCount = (player) => player.connection_jump_count + player.connection_standstill_count;
const timesText = (timesCount) => (timesCount === 1 ? "once" : `${timesCount} times`);

/** The answer as lines for people; the last is PASS (it felt smooth to everyone) or ADVICE. */
export function onlineTryLines(answer) {
  const lines = [`${answer.bot_player_count} players online for ${answer.match_duration_sec} s${answer.room_code ? `, in room ${answer.room_code}` : ""}:`];
  for (const player of answer.players) {
    const details = [
      player.others_behind_duration_ms !== null ? `others shown ${player.others_behind_duration_ms} ms late` : null,
      player.pull_back_count ? `pulled back ${timesText(player.pull_back_count)}` : null,
      player.jump_count + player.standstill_count ? `things jumped or stuck ${timesText(player.jump_count + player.standstill_count)}${connectionFaultCount(player) ? `, ${connectionFaultCount(player)} of them by the connection` : ""}` : null,
      player.freeze_duration_ms ? `stood still ${(player.freeze_duration_ms / 1000).toFixed(1)} s in all` : null,
      player.drop_count ? `lost the connection ${timesText(player.drop_count)}` : null,
      player.error_count ? `${player.error_count} error${player.error_count === 1 ? "" : "s"}` : null,
    ].filter(Boolean);
    lines.push(`  Player ${player.player_number}, ${CONNECTION_WORDS[player.connection_kind]}: ${player.fault_kind === null ? "not judged" : player.fault_kind === "none" ? "smooth" : FAULT_WORDS[player.fault_kind]}${details.length ? ` (${details.join(", ")})` : ""}`);
  }
  if (answer.judged_player_count) lines.push(`It felt smooth to ${answer.smooth_player_count} of ${answer.judged_player_count}.`);
  for (const fault of answer.faults) {
    const slowestCall = fault.fault_kind === "room_paused" && answer.slowest_call ? ` The game server's slowest call was ${answer.slowest_call.handler_name}, ${Math.round(answer.slowest_call.cpu_duration_ms)} ms.` : "";
    lines.push(`! ${fault.player_count} of ${answer.judged_player_count}: ${fault.message}${slowestCall} ${fault.fix} (${fault.fault_kind})`);
  }
  for (const problem of answer.problems) lines.push(`! ${problem.message} ${problem.fix} (${problem.code})`);
  for (const each of answer.notes) lines.push(`· ${each.message} ${each.fix} (${each.code})`);
  lines.push(answer.is_smooth ? "PASS" : "ADVICE");
  return lines;
}
