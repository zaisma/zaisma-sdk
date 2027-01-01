// A bot match: the game opened on the local bench as several players with nobody at the keys (play-locally
// --bot-player-count). Each player is a page in a headless Chrome of its own on this computer, opened through the
// bench's API like Add a player, so each is a real player to the room. Before a page's first script runs, the
// match is left on it as zaismaBotMatch; a game that plays its own player as a bot there (@zaisma/bots'
// createBotPlayer) writes what it saw back on the same object, and this reads it when the match is over.
// One player is drawn unless --shown-player-count says otherwise; the rest play blind (the bench's is_blind): the same game, stepping,
// sending and answering as a drawn one does, with nothing drawn, since the drawing is most of what each more player costs.
// `zaisma try-online` (try-online.mjs) plays the same match on worse connections and asks how it felt.
import { cpus } from "node:os";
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

const sleep = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

/** How long a game server gets to start before a match says it didn't. */
const GAME_SERVER_START_WAIT_MS = 20_000;
/**
 * Waits until the bench runs the game's server, which takes a moment after the bench listens. Answers null once it does (or the game has none),
 * else what stopped it, in the game server's own words: a match with no game server would only find that nobody joined a room.
 */
export async function gameServerStartError(benchUrl) {
  const ask = async (path) => (await fetch(`${benchUrl}${path}`)).json();
  for (let waitedMs = 0; ; waitedMs += 250) {
    // null while it isn't running; a bench from before it said so leaves it out.
    if ((await ask("/bench/api")).has_rooms !== null) return null;
    const { log_lines: logLines } = await ask("/bench/api/log");
    const saidAtIndex = logLines.findLastIndex((line) => line.includes("game server didn't start"));
    if (saidAtIndex < 0 && waitedMs < GAME_SERVER_START_WAIT_MS) await sleep(250);
    else {
      const said = logLines.findLast((line) => line.includes("the game server didn't start: "));
      return said ? said.slice(said.indexOf("didn't start: ") + "didn't start: ".length).trim().slice(0, 500) : "It said nothing about why.";
    }
  }
}

/** With everyone in, how long a match on worse connections runs before it counts. */
const SETTLE_DURATION_MS = 3000;
const REPORT_NUMBER_NAMES = ["step_count", "travelled_m", "other_player_count", "correction_count", "snap_count", "late_input_tick_count", "mismatch_count", "frame_count", "average_frame_duration_ms", "worst_frame_duration_ms"];

/** What Zaisma.js tells the page around the game of how its room goes (packages/sdk/zaisma.js, RoomQuality): kept as it comes, for the match to read. */
const ROOM_WORD_KINDS = ["zaisma:room-quality", "zaisma:room-dropped", "zaisma:room-drop-over"];
const MAXIMUM_ROOM_WORD_COUNT = 2000;
const KEEP_ROOM_WORDS_SOURCE = `(() => {
  const roomWords = (globalThis.zaismaRoomWords = []);
  addEventListener("message", (event) => {
    // From the game's own frame in this page, or from this page where the game is the whole of it.
    if (event.source?.parent !== window) return;
    if (${JSON.stringify(ROOM_WORD_KINDS)}.includes(event.data?.type) && roomWords.length < ${MAXIMUM_ROOM_WORD_COUNT}) roomWords.push({ ...event.data, heardAtMs: Date.now() });
  });
})();`;

/** Keeps how late a page's frame gets to what's due: a game that's late to its timers hears its room, and answers it, as late. */
const LATENESS_INTERVAL_MS = 50;
const KEEP_LATENESS_SOURCE = `(() => {
  const lateDurationsMs = (globalThis.zaismaLateDurationsMs = []);
  const lookAgain = () => {
    const dueAtMs = performance.now() + ${LATENESS_INTERVAL_MS};
    setTimeout(() => {
      lateDurationsMs.push(Math.max(0, performance.now() - dueAtMs));
      lookAgain();
    }, ${LATENESS_INTERVAL_MS});
  };
  lookAgain();
})();`;

const middleOf = (numbers) => [...numbers].sort((first, second) => first - second)[Math.floor(numbers.length / 2)] ?? null;

/** From this busy, a processor has no room left for what comes due: it waits its turn. */
const FULL_PROCESSOR_PCT = 90;
/** Watches how busy the whole computer's processor is, a second at a time: readings holds each second's share, and stop ends it. */
function watchProcessor() {
  const timesNow = () => {
    let idleDurationMs = 0, totalDurationMs = 0;
    for (const { times } of cpus()) {
      idleDurationMs += times.idle;
      totalDurationMs += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    return { idleDurationMs, totalDurationMs };
  };
  const readings = [];
  let last = timesNow();
  const timer = setInterval(() => {
    const now = timesNow(), totalDurationMs = now.totalDurationMs - last.totalDurationMs;
    if (totalDurationMs > 0) readings.push(100 * (1 - (now.idleDurationMs - last.idleDurationMs) / totalDurationMs));
    last = now;
  }, 1000);
  return { readings, stop: () => clearInterval(timer) };
}
/** How long the players loading gets to be over, seen by the processor having had room for a few seconds, before the match starts all the same. */
const CALM_WAIT_MS = 30_000;
const CALM_READING_COUNT = 3;
/** On worse connections each player gets this long to be in the room before the next one opens: heavy games loading all at once starve each other. */
const JOIN_WAIT_MS = 15_000;

/** Presses the button that starts a game, if it shows one: most say play, start, join or the like. Answers whether there was one. */
const PRESS_START_SOURCE = `(() => {
  const isStart = (button) => button.offsetWidth > 0 && /^\\W*(play|start|join|enter|begin|go|continue|ready|ok|skip|got it|close)\\b/i.test(button.innerText || button.value || button.getAttribute("aria-label") || "");
  const button = [...document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]')].find(isStart);
  button?.click();
  return Boolean(button);
})()`;
const START_PRESS_COUNT = 4;

/** The keys most games walk by, letters and arrows together, and the one they jump by. */
const WALK_KEYS = [
  [{ key: "w", code: "KeyW", windowsVirtualKeyCode: 87 }, { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 }],
  [{ key: "a", code: "KeyA", windowsVirtualKeyCode: 65 }, { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 }],
  [{ key: "d", code: "KeyD", windowsVirtualKeyCode: 68 }, { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 }],
  [{ key: "s", code: "KeyS", windowsVirtualKeyCode: 83 }, { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 }],
];
const JUMP_KEY = { key: " ", code: "Space", windowsVirtualKeyCode: 32 };

/** The same numbers from 0 to 1 every run for the same player (mulberry32), so a match goes much the same way twice. */
function drawsOf(botPlayerIndex) {
  let seedNumber = (botPlayerIndex + 1) * 0x9e3779b1;
  return () => {
    seedNumber = (seedNumber + 0x6d2b79f5) | 0;
    let mixedNumber = Math.imul(seedNumber ^ (seedNumber >>> 15), 1 | seedNumber);
    mixedNumber = (mixedNumber + Math.imul(mixedNumber ^ (mixedNumber >>> 7), 61 | mixedNumber)) ^ mixedNumber;
    return ((mixedNumber ^ (mixedNumber >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** How long one DevTools call to a page or frame gets before it's skipped, so a frozen frame never hangs the whole match. */
const FRAME_ASK_TIMEOUT_MS = 5000;

/**
 * Plays a page whose game has no bot for its player: presses its start button if it shows one, then walks, turns, jumps and clicks about
 * until isOver() says so. send is the page's own.
 */
async function playByKeys(send, { botPlayerIndex, pressStart, isPressedAgain = false, isOver }) {
  const draw = drawsOf(botPlayerIndex);
  const layout = await send("Page.getLayoutMetrics");
  if (!layout?.cssVisualViewport) return;
  const { cssVisualViewport } = layout;
  // Clear of the top bar and of the centred Show button on a blind player's page.
  const target = { x: Math.round(cssVisualViewport.clientWidth * 0.25), y: Math.round(cssVisualViewport.clientHeight * 0.75) };
  const press = (key, isDown) => send("Input.dispatchKeyEvent", { type: isDown ? "keyDown" : "keyUp", ...key, ...(isDown && key.key.length === 1 ? { text: key.key } : {}) });
  const click = async () => {
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...target, button: "left", clickCount: 1 });
  };
  for (let pressCount = 0; pressCount < START_PRESS_COUNT && !isOver(); pressCount += 1) {
    // A click gives the game the keys, and starts one that waits for it.
    if (!(await pressStart())) await click();
    await sleep(700);
  }
  let startPressedAtMs = Date.now();
  while (!isOver()) {
    // A long play goes on past a round's end: Play again, Continue, the shop's Close.
    if (isPressedAgain && Date.now() - startPressedAtMs > 15_000) {
      startPressedAtMs = Date.now();
      await pressStart();
    }
    // Ahead half the time, so they go somewhere.
    const keys = WALK_KEYS[draw() < 0.5 ? 0 : Math.floor(draw() * WALK_KEYS.length)];
    for (const key of keys) await press(key, true);
    await sleep(300 + draw() * 600);
    if (draw() < 0.4) {
      await press(JUMP_KEY, true);
      await sleep(80);
      await press(JUMP_KEY, false);
    }
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(cssVisualViewport.clientWidth * (0.25 + draw() * 0.5)), y: target.y });
    if (draw() < 0.15) await click();
    await sleep(200 + draw() * 700);
    for (const key of keys) await press(key, false);
  }
}

/** What the page left as its report, held to its shape: a page is the game's own code, so nothing in it is taken as it comes. */
function reportOf(left) {
  if (left === null || typeof left !== "object" || Array.isArray(left)) return null;
  const report = {};
  for (const name of REPORT_NUMBER_NAMES) report[name] = Number.isFinite(left[name]) && left[name] >= 0 ? left[name] : 0;
  report.mismatch_fix = typeof left.mismatch_fix === "string" ? left.mismatch_fix.slice(0, 500) : null;
  return report;
}

/** The game server's call in a room that took the most of its processor, or null when nothing was measured. */
const slowestCallOf = (room) => (room?.slowest_call_handler_name ? { handler_name: room.slowest_call_handler_name, cpu_duration_ms: room.slowest_call_cpu_duration_ms } : null);

/**
 * Runs one match. given: { benchUrl (the bench's address, as play-locally answers it), botPlayerCount,
 * matchDurationSec, chromePath, shownPlayerCount (how many are drawn, the first to join; 1 unless given), say (a line for people),
 * conditionsOf (for try-online: the connection each bot has by its place in the match, as the bench's API takes them. A game with no bot
 * of its own is then played by its keys, everyone is waited for before the match starts, and each bot player has room_words: what its
 * room told the page around the game from then on, and page_late_duration_ms, how late its page got to what was due, in the middle, or null; and the match
 * has slowest_call, { handler_name, cpu_duration_ms } or null, processor_busy_pct, how busy the computer's processor was, and processor_full_pct, the share of
 * the match it had no room left),
 * longPlay (for play-long: { newDocumentSourceOf, watch }. The players without a bot are played by their keys, a start button is pressed again
 * whenever one shows, newDocumentSourceOf(the game site's address) runs in every frame before the game, and watch({ askPage, sendToGame, endsAtMs }) reads the first
 * player's game frame while the match runs) }.
 *
 * Answers { is_ok, bot_player_count, match_duration_sec, has_rooms (false for a game whose game server runs no rooms,
 * only requests, schedules or webhooks), room_code (the room they played in, or null), bot_players (one for each, in the
 * order they joined: { player_number, player_id (the same bench player every run: Bot 1, Bot 2…), is_blind (played with nothing drawn), room_code, has_bot_player, step_count, travelled_m,
 * other_player_count, correction_count, snap_count, late_input_tick_count, mismatch_count, mismatch_fix, error_count,
 * first_error_message, console_error_count, frame_count, average_frame_duration_ms, worst_frame_duration_ms }),
 * problems ({ code, message, field, fix } each) }.
 */
export async function runBotMatch({ benchUrl, botPlayerCount, matchDurationSec, chromePath, shownPlayerCount = BOT_MATCH_LIMITS.defaultShownPlayerCount, conditionsOf = null, longPlay = null, say }) {
  const isPlayedByKeys = Boolean(conditionsOf || longPlay);
  const benchApi = async (method, path, body) => {
    const response = await fetch(`${benchUrl}${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const answer = await response.json().catch(() => null);
    if (!response.ok || answer === null) throw new Error(`The bench answered ${response.status} to ${method} ${path}${answer?.error?.message ? `: ${answer.error.message}` : "."}`);
    return answer;
  };
  const processor = conditionsOf ? watchProcessor() : null;
  const players = [];
  const chromes = [];
  const sendWithin = (chrome, method, parameters, sessionId, timeoutMs = FRAME_ASK_TIMEOUT_MS) => {
    let timer;
    return Promise.race([
      chrome.send(method, parameters, sessionId).catch(() => null),
      new Promise((resolve) => (timer = setTimeout(() => resolve(null), timeoutMs))),
    ]).finally(() => clearTimeout(timer));
  };
  try {
    /** Everything a player's page says, from the page itself and every frame inside it (the game's own included). */
    function follow(player, sessionId, isWaitingForDebugger = false) {
      const { chrome } = player;
      const send = (method, parameters) => chrome.send(method, parameters, sessionId);
      chrome.listen(sessionId, (method, parameters) => {
        if (method === "Runtime.executionContextCreated") player.executionContexts.push({ sessionId, contextId: parameters.context.id });
        else if (method === "Runtime.executionContextDestroyed") player.executionContexts = player.executionContexts.filter((executionContext) => executionContext.sessionId !== sessionId || executionContext.contextId !== parameters.executionContextId);
        else if (method === "Runtime.executionContextsCleared") player.executionContexts = player.executionContexts.filter((executionContext) => executionContext.sessionId !== sessionId);
        else if (method === "Target.detachedFromTarget") player.executionContexts = player.executionContexts.filter((executionContext) => executionContext.sessionId !== parameters.sessionId);
        else if (method === "Runtime.exceptionThrown") {
          player.errorCount += 1;
          const details = parameters.exceptionDetails;
          player.firstErrorMessage ??= String(details?.exception?.description?.split("\n")[0] ?? details?.text ?? "An error.").slice(0, 300);
        } else if (method === "Runtime.consoleAPICalled" && parameters.type === "error") player.consoleErrorCount += 1;
        else if (method === "Target.attachedToTarget") {
          // Only pages and frames run the game; workers wait too under waitForDebuggerOnStart and only need letting go.
          const frameSessionId = parameters.sessionId;
          if (!["page", "iframe"].includes(parameters.targetInfo?.type)) return void chrome.send("Runtime.runIfWaitingForDebugger", {}, frameSessionId).catch(() => {});
          follow(player, frameSessionId, parameters.waitingForDebugger === true).catch(() => {});
        }
      });
      // Sent in order without waiting in between: a paused frame may wait to run before answering an earlier call.
      return Promise.all([
        send("Page.enable").catch(() => {}),
        send("Runtime.enable").catch(() => {}),
        send("Page.addScriptToEvaluateOnNewDocument", { source: `globalThis.zaismaBotMatch = ${JSON.stringify({ bot_player_index: player.botPlayerIndex, bot_player_count: botPlayerCount, match_duration_sec: matchDurationSec, report: null })};${conditionsOf ? KEEP_ROOM_WORDS_SOURCE + KEEP_LATENESS_SOURCE : ""}${longPlay ? longPlay.newDocumentSourceOf(bench.game_site_url) : ""}` }).catch(() => {}),
        send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}),
        send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }).catch(() => {}),
        ...(isWaitingForDebugger ? [send("Runtime.runIfWaitingForDebugger").catch(() => {})] : []),
      ]);
    }

    async function open(botPlayerIndex, roomCode) {
      const playerId = botPlayerIds[botPlayerIndex];
      // A Chrome of its own: in a shared one, every game at the bench's one address takes turns on one main thread, and a window opening holds up the others' pages for seconds.
      const chrome = await openChrome(chromePath, "zaisma-bot-match-");
      chromes.push(chrome);
      // A bench from before blind players leaves is_blind out of its answer, and draws them all.
      const opened = await benchApi("POST", "/bench/api/open-players", { player_id: playerId, is_blind: botPlayerIndex >= shownPlayerCount, ...(roomCode ? { room_code: roomCode } : {}) });
      const player = { chrome, botPlayerIndex, playerId, isBlind: opened.is_blind === true, playerNumber: opened.player_number, executionContexts: [], errorCount: 0, firstErrorMessage: null, consoleErrorCount: 0, send: null };
      players.push(player);
      if (conditionsOf) await benchApi("PUT", `/bench/api/open-players/${player.playerNumber}/conditions`, conditionsOf(botPlayerIndex));
      // A window of its own: a tab behind another is slowed down, and every player must keep its frame rate.
      const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank", newWindow: true });
      const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
      player.send = (method, parameters) => sendWithin(chrome, method, parameters, sessionId);
      await follow(player, sessionId);
      await chrome.send("Page.navigate", { url: opened.url }, sessionId);
      return player;
    }

    /** What an expression answers in each of a player's frames, the game's and the bench's own around it; one that can't be asked is left out. */
    async function askFrames(player, expression) {
      const evaluated = await Promise.all([...player.executionContexts].map((executionContext) => sendWithin(player.chrome, "Runtime.evaluate", { expression, contextId: executionContext.contextId, returnByValue: true }, executionContext.sessionId)));
      return evaluated.filter((answer) => answer && !answer.exceptionDetails).map((answer) => answer.result?.value ?? null);
    }
    async function reportNow(player) {
      const reports = (await askFrames(player, "globalThis.zaismaBotMatch?.report ?? null")).map(reportOf).filter(Boolean);
      return reports.sort((first, second) => second.step_count - first.step_count)[0] ?? null;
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
    /** Try-online alone: a game that joins only once Play is pressed gets it pressed, unless it plays its own player. */
    const pressStart = async (player) => (await askFrames(player, `location.origin === ${JSON.stringify(bench.game_site_url)} && ${PRESS_START_SOURCE}`)).includes(true);
    const pressStartOutside = async (player, waitedMs) => {
      if (isPlayedByKeys && waitedMs % 3000 === 2500 && (await reportNow(player)) === null) await pressStart(player);
    };
    say(`Bot match: ${botPlayerCount} player${botPlayerCount === 1 ? "" : "s"}, ${matchDurationSec} s, ${shownPlayerCount >= botPlayerCount ? "each drawn" : `${shownPlayerCount} drawn and the rest blind`}. Opening the first…`);
    /** Whether a player's game itself is open, past the page that brings their saves back. */
    const isGameLoaded = async (player) => (await askFrames(player, `location.origin === ${JSON.stringify(bench.game_site_url)} && !location.pathname.includes("/_zaisma/") && document.readyState === "complete"`)).includes(true);
    const first = await open(0, null);
    let roomCode = null;
    if (hasRooms) {
      for (let waitedMs = 0; waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000 && !roomCode; waitedMs += 500) {
        await sleep(500);
        await pressStartOutside(first, waitedMs);
        roomCode = await roomCodeOf(first.playerNumber);
      }
      if (roomCode) say(`It's in room ${roomCode}. Opening the rest…`);
      else say(`It joined no room within ${BOT_MATCH_LIMITS.roomWaitSec} s. Opening the rest all the same…`);
    } else {
      // No room to wait for, so the first player's game loading is.
      for (let waitedMs = 0; waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000 && !(await isGameLoaded(first)); waitedMs += 250) await sleep(250);
      say("The game runs no rooms (its game server answers requests alone). Opening the rest…");
    }
    for (let botPlayerIndex = 1; botPlayerIndex < botPlayerCount; botPlayerIndex += 1) {
      const player = await open(botPlayerIndex, roomCode);
      await sleep(300);
      if (!conditionsOf || !roomCode) continue;
      for (let waitedMs = 0; waitedMs < JOIN_WAIT_MS && (await roomCodeOf(player.playerNumber)) === null; waitedMs += 500) {
        await pressStartOutside(player, waitedMs);
        await sleep(500);
      }
    }
    // Each Chrome starts cold, so a short match would be over before a player's game had opened.
    for (let waitedMs = 0; waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000 && !(await Promise.all(players.map(isGameLoaded))).every(Boolean); waitedMs += 250) await sleep(250);
    let isOver = false;
    const playing = [];
    if (isPlayedByKeys) {
      for (let waitedMs = 0; hasRooms && (roomCode || !longPlay) && waitedMs < BOT_MATCH_LIMITS.roomWaitSec * 1000; waitedMs += 500) {
        const inRooms = new Set((await benchApi("GET", "/bench/api/open-players")).open_players.filter((openPlayer) => openPlayer.room_code).map((openPlayer) => openPlayer.player_number));
        const outside = players.filter((player) => !inRooms.has(player.playerNumber));
        if (!outside.length) break;
        for (const player of outside) await pressStartOutside(player, waitedMs);
        await sleep(500);
      }
      for (const player of players) {
        if ((await reportNow(player)) !== null) continue;
        playing.push(playByKeys(player.send, { botPlayerIndex: player.botPlayerIndex, pressStart: () => pressStart(player), isPressedAgain: Boolean(longPlay), isOver: () => isOver }).catch(() => {}));
      }
      if (processor) {
        processor.readings.length = 0;
        const isCalm = () => processor.readings.length >= CALM_READING_COUNT && processor.readings.slice(-CALM_READING_COUNT).every((busyPct) => busyPct < FULL_PROCESSOR_PCT);
        for (let waitedMs = 0; waitedMs < CALM_WAIT_MS && !isCalm(); waitedMs += 250) await sleep(250);
      }
      await sleep(SETTLE_DURATION_MS);
      // From here on they're the match's own.
      if (processor) {
        processor.readings.length = 0;
        await Promise.all(players.map((player) => askFrames(player, "void (globalThis.zaismaLateDurationsMs ?? []).splice(0)")));
      }
    }
    const startedAtMs = Date.now();
    say(`Playing for ${matchDurationSec} s…`);
    if (longPlay) {
      const gameFrameOf = async () => {
        for (const executionContext of [...first.executionContexts]) {
          const answer = await sendWithin(first.chrome, "Runtime.evaluate", { expression: `location.origin === ${JSON.stringify(bench.game_site_url)}`, contextId: executionContext.contextId, returnByValue: true }, executionContext.sessionId);
          if (answer?.result?.value === true) return executionContext;
        }
        return null;
      };
      await longPlay.watch({
        askPage: (expression) => askFrames(first, expression),
        sendToGame: async (method, parameters, timeoutMs) => {
          const gameFrame = await gameFrameOf();
          return gameFrame && sendWithin(first.chrome, method, parameters, gameFrame.sessionId, timeoutMs);
        },
        endsAtMs: startedAtMs + matchDurationSec * 1000,
      });
    } else await sleep(matchDurationSec * 1000);
    isOver = true;
    processor?.stop();
    const busyPcts = processor?.readings.slice() ?? [];
    // The frame that's latest is the game's own, or as late as it.
    const pageLateDurationsMs = conditionsOf
      ? await Promise.all(players.map(async (player) => {
          const middles = (await askFrames(player, "globalThis.zaismaLateDurationsMs ?? []")).map((lateDurationsMs) => middleOf((Array.isArray(lateDurationsMs) ? lateDurationsMs : []).filter(Number.isFinite))).filter((lateMs) => lateMs !== null);
          return middles.length ? Math.round(Math.max(...middles)) : null;
        }))
      : [];
    await Promise.all(playing);

    const openPlayers = (await benchApi("GET", "/bench/api/open-players")).open_players;
    const botPlayers = [];
    for (const player of players) {
      const report = await reportNow(player);
      // Only what was said of the match itself: the words of its first moments also cover everyone still coming in.
      const roomWords = conditionsOf ? (await askFrames(player, "globalThis.zaismaRoomWords ?? []")).flat().filter((words) => ROOM_WORD_KINDS.includes(words?.type) && words.heardAtMs - (words.openDurationMs || 0) >= startedAtMs - SETTLE_DURATION_MS) : null;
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
        ...(roomWords ? { room_words: roomWords, page_late_duration_ms: pageLateDurationsMs[players.indexOf(player)] } : {}),
      });
    }
    const problems = problemsOf(botPlayers, { hasRooms });
    const roomCodeAtEnd = botPlayers[0]?.room_code ?? null;
    const shareOf = (amount) => (busyPcts.length ? Math.round(amount / busyPcts.length) : null);
    const measured = conditionsOf ? { processor_busy_pct: shareOf(busyPcts.reduce((totalPct, busyPct) => totalPct + busyPct, 0)), processor_full_pct: shareOf(100 * busyPcts.filter((busyPct) => busyPct >= FULL_PROCESSOR_PCT).length), slowest_call: slowestCallOf((await benchApi("GET", "/bench/api")).rooms.find((room) => room.room_code === roomCodeAtEnd)) } : {};
    return { is_ok: problems.length === 0, bot_player_count: botPlayerCount, match_duration_sec: matchDurationSec, has_rooms: hasRooms, room_code: roomCodeAtEnd, bot_players: botPlayers, ...measured, problems };
  } finally {
    processor?.stop();
    await Promise.all(chromes.map((chrome) => chrome.close().catch(() => {})));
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
