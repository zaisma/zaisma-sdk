// A bot match: the game opened on the local bench as several players with nobody at the keys (play-locally
// --bot-player-count). Each player is a page of its own in a headless Chrome on this computer, opened through the
// bench's API like Add a player, so each is a real player to the room. Before a page's first script runs, the
// match is left on it as zaismaBotMatch; a game that plays its own player as a bot there (@zaisma/bots'
// createBotPlayer) writes what it saw back on the same object, and this reads it when the match is over.
// One player is drawn unless --shown-player-count says otherwise; the rest play blind (the bench's is_blind): the same game, stepping,
// sending and answering as a drawn one does, with nothing drawn, since the drawing is most of what each more player costs.
import { openChrome } from "./chrome.mjs";

export const BOT_MATCH_LIMITS = {
  maximumBotPlayerCount: 16,
  minimumMatchDurationSec: 5,
  maximumMatchDurationSec: 600,
  defaultMatchDurationSec: 60,
  defaultShownPlayerCount: 1,
  /** How long the first player gets to join a room, which the others then join; for a game with no rooms, to load its game. */
  roomWaitSec: 30,
};

/**
 * The bench player each bot plays as, by its place in the match: the same name, so the same player, every run (its saves,
 * items and friends carry over, as a returning player's do). Made on the bench the first time.
 */
export const botPlayerName = (botPlayerIndex) => `Bot ${botPlayerIndex + 1}`;

const REPORT_NUMBER_NAMES = ["step_count", "travelled_m", "other_player_count", "correction_count", "snap_count", "late_input_tick_count", "mismatch_count", "frame_count", "average_frame_duration_ms", "worst_frame_duration_ms"];
const sleep = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

/** What the page left as its report, held to its shape: a page is the game's own code, so nothing in it is taken as it comes. */
function reportOf(left) {
  if (left === null || typeof left !== "object" || Array.isArray(left)) return null;
  const report = {};
  for (const name of REPORT_NUMBER_NAMES) report[name] = Number.isFinite(left[name]) && left[name] >= 0 ? left[name] : 0;
  report.mismatch_fix = typeof left.mismatch_fix === "string" ? left.mismatch_fix.slice(0, 500) : null;
  return report;
}

/**
 * Runs one match. given: { benchUrl (the bench's address, as play-locally answers it), botPlayerCount,
 * matchDurationSec, chromePath, shownPlayerCount (how many are drawn, the first to join; 1 unless given), say (a line for people) }.
 *
 * Answers { is_ok, bot_player_count, match_duration_sec, has_rooms (false for a game whose game server runs no rooms,
 * only requests, schedules or webhooks), room_code (the room they played in, or null), bot_players (one for each, in the
 * order they joined: { player_number, player_id (the same bench player every run: Bot 1, Bot 2…), is_blind (played with nothing drawn), room_code, has_bot_player, step_count, travelled_m,
 * other_player_count, correction_count, snap_count, late_input_tick_count, mismatch_count, mismatch_fix, error_count,
 * first_error_message, console_error_count, frame_count, average_frame_duration_ms, worst_frame_duration_ms }),
 * problems ({ code, message, field, fix } each) }.
 */
export async function runBotMatch({ benchUrl, botPlayerCount, matchDurationSec, chromePath, shownPlayerCount = BOT_MATCH_LIMITS.defaultShownPlayerCount, say }) {
  const benchApi = async (method, path, body) => {
    const response = await fetch(`${benchUrl}${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const answer = await response.json().catch(() => null);
    if (!response.ok || answer === null) throw new Error(`The bench answered ${response.status} to ${method} ${path}${answer?.error?.message ? `: ${answer.error.message}` : "."}`);
    return answer;
  };
  const chrome = await openChrome(chromePath, "zaisma-bot-match-");
  const players = [];
  try {
    /** Everything a player's page says, from the page itself and every frame inside it (the game's own included). */
    async function follow(player, sessionId) {
      const send = (method, parameters) => chrome.send(method, parameters, sessionId);
      chrome.listen(sessionId, (method, parameters) => {
        if (method === "Runtime.executionContextCreated") player.executionContexts.push({ sessionId, contextId: parameters.context.id });
        else if (method === "Runtime.executionContextDestroyed") player.executionContexts = player.executionContexts.filter((executionContext) => executionContext.sessionId !== sessionId || executionContext.contextId !== parameters.executionContextId);
        else if (method === "Runtime.executionContextsCleared") player.executionContexts = player.executionContexts.filter((executionContext) => executionContext.sessionId !== sessionId);
        else if (method === "Runtime.exceptionThrown") {
          player.errorCount += 1;
          const details = parameters.exceptionDetails;
          player.firstErrorMessage ??= String(details?.exception?.description?.split("\n")[0] ?? details?.text ?? "An error.").slice(0, 300);
        } else if (method === "Runtime.consoleAPICalled" && parameters.type === "error") player.consoleErrorCount += 1;
        else if (method === "Target.attachedToTarget") {
          // A frame Chrome runs apart (the game's, sandboxed): followed the same way, then let run.
          const frameSessionId = parameters.sessionId;
          follow(player, frameSessionId)
            .catch(() => {})
            .then(() => chrome.send("Runtime.runIfWaitingForDebugger", {}, frameSessionId).catch(() => {}));
        }
      });
      await send("Page.enable").catch(() => {});
      await send("Runtime.enable");
      await send("Page.addScriptToEvaluateOnNewDocument", { source: `globalThis.zaismaBotMatch = ${JSON.stringify({ bot_player_index: player.botPlayerIndex, bot_player_count: botPlayerCount, match_duration_sec: matchDurationSec, report: null })};` }).catch(() => {});
      await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }).catch(() => {});
    }

    async function open(botPlayerIndex, roomCode) {
      const playerId = botPlayerIds[botPlayerIndex];
      // A bench from before blind players leaves is_blind out of its answer, and draws them all.
      const opened = await benchApi("POST", "/bench/api/open-players", { player_id: playerId, is_blind: botPlayerIndex >= shownPlayerCount, ...(roomCode ? { room_code: roomCode } : {}) });
      const player = { botPlayerIndex, playerId, isBlind: opened.is_blind === true, playerNumber: opened.player_number, executionContexts: [], errorCount: 0, firstErrorMessage: null, consoleErrorCount: 0 };
      players.push(player);
      // A window of its own: a tab behind another is slowed down, and every player must keep its frame rate.
      const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank", newWindow: true });
      const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
      await follow(player, sessionId);
      await chrome.send("Page.navigate", { url: opened.url }, sessionId);
      return player;
    }

    const roomCodeOf = async (playerNumber) => (await benchApi("GET", "/bench/api/open-players")).open_players.find((openPlayer) => openPlayer.player_number === playerNumber)?.room_code ?? null;

    // The same bench players every run, made the first time; and whether the game runs rooms at all.
    const bench = await benchApi("GET", "/bench/api");
    const hasRooms = bench.has_rooms !== false;
    const botPlayerIds = [];
    for (let botPlayerIndex = 0; botPlayerIndex < botPlayerCount; botPlayerIndex += 1) {
      const name = botPlayerName(botPlayerIndex);
      const kept = bench.players.find((benchPlayer) => benchPlayer.name === name);
      botPlayerIds.push(kept ? kept.player_id : (await benchApi("POST", "/bench/api/players", { name })).player.player_id);
    }
    say(`Bot match: ${botPlayerCount} player${botPlayerCount === 1 ? "" : "s"}, ${matchDurationSec} s, ${shownPlayerCount >= botPlayerCount ? "each drawn" : `${shownPlayerCount} drawn and the rest blind`}. Opening the first…`);
    const first = await open(0, null);
    let roomCode = null;
    if (hasRooms) {
      for (let waitedMs = 0; waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000 && !roomCode; waitedMs += 500) {
        await sleep(500);
        roomCode = await roomCodeOf(first.playerNumber);
      }
      if (roomCode) say(`It's in room ${roomCode}. Opening the rest…`);
      else say(`It joined no room within ${BOT_MATCH_LIMITS.roomWaitSec} s. Opening the rest all the same…`);
    } else {
      // No room to wait for, so the first player's game loading is: a second window opened while the first's game frame
      // is still starting stalls both games' pages in Chrome.
      const isGameLoaded = async (player) => {
        for (const executionContext of player.executionContexts) {
          const evaluated = await chrome.send("Runtime.evaluate", { expression: "location.origin + ' ' + document.readyState", contextId: executionContext.contextId, returnByValue: true }, executionContext.sessionId).catch(() => null);
          if (evaluated?.result?.value === `${bench.game_site_url} complete`) return true;
        }
        return false;
      };
      for (let waitedMs = 0; waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000 && !(await isGameLoaded(first)); waitedMs += 250) await sleep(250);
      say("The game runs no rooms (its game server answers requests alone). Opening the rest…");
    }
    for (let botPlayerIndex = 1; botPlayerIndex < botPlayerCount; botPlayerIndex += 1) {
      await open(botPlayerIndex, roomCode);
      await sleep(300);
    }
    say(`Playing for ${matchDurationSec} s…`);
    await sleep(matchDurationSec * 1000);

    const openPlayers = (await benchApi("GET", "/bench/api/open-players")).open_players;
    const botPlayers = [];
    for (const player of players) {
      let report = null;
      for (const executionContext of player.executionContexts) {
        const evaluated = await chrome.send("Runtime.evaluate", { expression: "globalThis.zaismaBotMatch?.report ?? null", contextId: executionContext.contextId, returnByValue: true }, executionContext.sessionId).catch(() => null);
        const found = reportOf(evaluated?.result?.value ?? null);
        if (found && (!report || found.step_count > report.step_count)) report = found;
      }
      botPlayers.push({
        player_number: player.playerNumber,
        player_id: player.playerId,
        is_blind: player.isBlind,
        room_code: openPlayers.find((openPlayer) => openPlayer.player_number === player.playerNumber)?.room_code ?? null,
        has_bot_player: report !== null,
        ...(report ?? reportOf({})),
        error_count: player.errorCount,
        first_error_message: player.firstErrorMessage,
        console_error_count: player.consoleErrorCount,
      });
    }
    const problems = problemsOf(botPlayers, { hasRooms });
    return { is_ok: problems.length === 0, bot_player_count: botPlayerCount, match_duration_sec: matchDurationSec, has_rooms: hasRooms, room_code: botPlayers[0]?.room_code ?? null, bot_players: botPlayers, problems };
  } finally {
    await chrome.close().catch(() => {});
  }
}

/**
 * What went wrong in a match, each with what to do about it. Corrections, late inputs and frame times are numbers to read, never a failure.
 * A game with no rooms (hasRooms false) is never asked to join one, and its players never see each other.
 */
export function problemsOf(botPlayers, { hasRooms = true } = {}) {
  const problems = [];
  const add = (code, message, fix) => problems.push({ code, message, field: null, fix });
  const named = (wanted) => {
    const numbers = botPlayers.filter(wanted).map((botPlayer) => botPlayer.player_number);
    return numbers.length ? `Player${numbers.length === 1 ? "" : "s"} ${numbers.join(", ")}` : null;
  };
  const notPlayed = named((botPlayer) => !botPlayer.has_bot_player);
  if (notPlayed) add("bot_player_not_played", `${notPlayed} had nobody playing: the game never gave its player to a bot.`, "Where the game reads the player's keys, play with createBotPlayer when botMatch() answers a match (@zaisma/bots' README, Bot matches).");
  const notStepped = named((botPlayer) => botPlayer.has_bot_player && botPlayer.step_count === 0);
  if (notStepped) add("bot_player_not_stepped", `${notStepped} made a bot player and never stepped it.`, "Call botPlayer.step(deltaSec) each fixed step, in place of reading the keys.");
  const notInRoom = hasRooms && named((botPlayer) => botPlayer.room_code === null);
  if (notInRoom) add("bot_player_not_in_room", `${notInRoom} joined no room.`, "Join a room as the game opens (Zaisma.joinRoom), without waiting for a press: a bot match has nobody to press Play.");
  const roomCodes = new Set(botPlayers.map((botPlayer) => botPlayer.room_code).filter(Boolean));
  if (roomCodes.size > 1) add("bot_players_apart", `The players ended in ${roomCodes.size} rooms: ${[...roomCodes].join(", ")}.`, "Join the room the game was opened to (Zaisma.joinRoom takes it from the link by itself) before making a new one.");
  const alone = hasRooms && named((botPlayer) => botPlayer.has_bot_player && botPlayer.step_count > 0 && botPlayers.length > 1 && botPlayer.other_player_count === 0);
  if (alone) add("bot_player_alone", `${alone} saw no other player.`, "Tell the bots where the other players are: a bind's driver does (driveWorldCharacters, driveCharacters); without one, bots.setThing(playerId, { positionM, isPlayer: true }) each step.");
  for (const botPlayer of botPlayers) {
    if (botPlayer.mismatch_count > 0) add("bot_player_mismatch", `Player ${botPlayer.player_number}'s game and whoever runs the room share different things.`, botPlayer.mismatch_fix ?? "Give the game and its game server the same kinds, fields and ticksPerSec.");
    if (botPlayer.error_count > 0) add("bot_player_error", `Player ${botPlayer.player_number}'s page had ${botPlayer.error_count} error${botPlayer.error_count === 1 ? "" : "s"} nothing caught. The first: ${botPlayer.first_error_message}`, "Fix the error, then run the match again.");
  }
  return problems;
}

const numberText = (number) => Math.round(number).toLocaleString("en-US");

/** The match as lines for people; the last is PASS or FAIL. */
export function botMatchLines(match) {
  const lines = [`Bot match: ${match.bot_player_count} player${match.bot_player_count === 1 ? "" : "s"}, ${match.match_duration_sec} s${match.room_code ? `, room ${match.room_code}` : ""}.`];
  for (const botPlayer of match.bot_players) {
    if (!botPlayer.has_bot_player) {
      lines.push(`  Player ${botPlayer.player_number}${botPlayer.is_blind ? " (blind)" : ""}: nobody played${botPlayer.room_code || match.has_rooms === false ? "" : ", in no room"}${botPlayer.error_count ? `; ${botPlayer.error_count} error${botPlayer.error_count === 1 ? "" : "s"}` : ""}.`);
      continue;
    }
    lines.push(
      `  Player ${botPlayer.player_number}${botPlayer.is_blind ? " (blind)" : ""}: ${botPlayer.room_code ? "in the room" : match.has_rooms === false ? "no rooms in this game" : "in no room"}, saw ${botPlayer.other_player_count} other${botPlayer.other_player_count === 1 ? "" : "s"}, went ${numberText(botPlayer.travelled_m)} m in ${numberText(botPlayer.step_count)} steps; ` +
        `corrected ${numberText(botPlayer.correction_count)} time${botPlayer.correction_count === 1 ? "" : "s"} (${numberText(botPlayer.snap_count)} snapped), ${numberText(botPlayer.late_input_tick_count)} late input steps` +
        `${botPlayer.frame_count ? `; frames ${botPlayer.average_frame_duration_ms.toFixed(1)} ms, worst ${botPlayer.worst_frame_duration_ms.toFixed(0)}` : ""}` +
        `${botPlayer.error_count ? `; ${botPlayer.error_count} error${botPlayer.error_count === 1 ? "" : "s"}` : ""}.`,
    );
  }
  for (const problem of match.problems) lines.push(`✗ ${problem.message} ${problem.fix} (${problem.code})`);
  lines.push(match.is_ok ? "PASS" : "FAIL");
  return lines;
}
