// Tennis on Zaisma: a phone held like the racket's grip plays a rival across the net, two phones play each other on
// one screen, or a friend plays from their own screen, joined from a link. Without a phone the mouse or a finger plays.
// The match is drawn by play.js and played by rally.js; a friend's match is online-game.js's, judged by online.js; the
// score is rules.js's; who holds which phone, and how, is hands.js's; the look is look/.
import { startStadium } from "./play.js";
import { RIVAL_LEVELS, createRally } from "./rally.js";
import { GAMES_TO_WIN_COUNT, advantageSide, scoreMatch } from "./rules.js";
import { COURT } from "./court.js";
import { POINTER_ACTIONS, createPhoneHand, createPointerHand, listenToPhones } from "./hands.js";
import { PLAYERS, RIVAL_LOOKS } from "./look/players.js";
import { avatarLook } from "./look/avatar.js";
import { createSound } from "./sound.js";
import { createMusic } from "./music.js";
import { createCoach } from "./coach.js";
import { openOnlineGame } from "./online-game.js";
import { createInput } from "./pieces/@zaisma/input/index.js";
import { createGameMenu } from "./pieces/@zaisma/game-menu/index.js";

const MAXIMUM_PHONE_COUNT = 2;
/** A swing this well timed is clean: it's said so. */
const CLEAN_SHARE_NUMBER = 0.85;
const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
};
const hint = document.getElementById("hint");
const coach = createCoach(document);
const callLine = document.getElementById("call");
const timingLine = document.getElementById("timing");
const board = document.getElementById("board");
const lineup = document.getElementById("lineup");
const friendPanel = document.getElementById("friend");
const radar = document.getElementById("radar");
const rallyChip = document.getElementById("rally");
const matchup = document.getElementById("matchup");
/** A serve faster than this, km/h, shows hot on the gun. */
const HOT_SERVE_KM_PER_HOUR = 150;
/** The rally's count shows from this shot on; from this many the crowd starts to stir. */
const RALLY_SHOWN_FROM_COUNT = 4;
const LONG_RALLY_COUNT = 9;
/** A ball this near a line, metres, out or in, makes the crowd go "ooh". */
const CLOSE_CALL_M = 0.3;
/** How long the camera's flight into the stadium takes before a match, seconds. */
/** One loop of the loading animation (index.html), milliseconds. */
const LOADER_LOOP_MS = 1700;
const FLY_IN_DURATION_SEC = 3.6;
const rooms = window.Zaisma?.rooms ?? null;
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_PHONE_COUNT, camera_enabled: false });

/**
 * One player: Zaisma's own window joins the phone and has the camera track it, so the racket is where the phone is held
 * and its swing is the arm's, not only the wrist's (hands.js), from the player's press. Ready, the match starts; closed (no camera, or the player chose
 * otherwise), the lineup plays the phones alone, one or two.
 */
async function setUpTrackedRacket() {
  if (!motion?.setUp) return openLineup();
  const { setup_status: setupStatus } = await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  if (setupStatus === "ready" && phones.seats().length) playWithPhones();
  else openLineup();
}
const phones = listenToPhones();
const sound = createSound();
const music = createMusic(sound);
/**
 * The mouse, a finger, the keyboard and a gamepad, through the input piece: the mouse stays the system's (the racket
 * follows where it is), and a phone's screen draws no stick, only the Serve button while there's a serve to make.
 */
const input = createInput({
  actions: POINTER_ACTIONS,
  element: mount,
  settings: { mouseLookMode: "off", touchStickZonePct: 10, cursorMode: "system" },
});
/**
 * The game menu: the small button in its corner, and the gear on the title, open it. Its Settings hold the player's
 * Music and Effects volumes (the sound piece follows them) and the controls; the rest isn't tennis's.
 */
const gameMenu = createGameMenu({
  input,
  title: "Zaisma Open",
  settings: {
    menuButtonEnabled: false,
    menuButtonPlace: "bottom_left",
    playersEnabled: false,
    voiceSettingsEnabled: false,
    cameraSettingsEnabled: false,
    shiftLockSettingEnabled: false,
    graphicsSettingsEnabled: false,
    screenSettingsEnabled: false,
    accentColor: "#d9f23a",
    accentTextColor: "#111118",
    panelColor: "#0d1530",
  },
  hooks: {
    opened: () => input.settings.set({ inputEnabled: false }),
    closed: () => input.settings.set({ inputEnabled: true }),
  },
});
sound.piece.bind.menu(gameMenu);
const isTouch = matchMedia("(pointer: coarse)").matches;

let levelName = RIVAL_LEVELS[query.get("rival")] ? query.get("rival") : RIVAL_LEVELS[localStorage.getItem("tennis_rival")] ? localStorage.getItem("tennis_rival") : "club";
/** The match on: each side's { title, color, phoneSeatIndex, hand } (hand null for the rival), and its points. */
let match = null;
let stadium = null;

/** Whether a colour is light enough to want dark writing on it. */
function isLight(color) {
  const hex = color.replace("#", "");
  const [redNumber, greenNumber, blueNumber] = [0, 2, 4].map((hexIndex) => parseInt(hex.slice(hexIndex, hexIndex + 2), 16) / 255);
  return 0.299 * redNumber + 0.587 * greenNumber + 0.114 * blueNumber > 0.62;
}

let callTimerNumber = 0;
/** The umpire's call, big: on a band of color (white is the score, on no band), with smallText under it. */
function showCall(text, smallText = "", color = "#fff", durationMs = 1500) {
  const band = document.createElement("div");
  band.className = "band";
  const word = document.createElement("span");
  word.textContent = text;
  band.append(word);
  const isPlain = color === "#fff";
  band.style.setProperty("--band", isPlain ? "transparent" : color);
  band.style.setProperty("--band-ink", isPlain || !isLight(color) ? "#fff" : "#10131f");
  band.style.setProperty("--band-shadow", isPlain ? "0 4px 30px rgba(0, 0, 0, 0.7)" : "none");
  band.style.setProperty("--band-glow", isPlain ? "none" : `0 10px 40px rgba(0, 0, 0, 0.45), 0 0 34px ${color}88`);
  callLine.replaceChildren(band);
  if (smallText) {
    const small = document.createElement("small");
    small.textContent = smallText;
    callLine.append(small);
  }
  // The big screens show the big calls too: a winner, an ace, a game.
  if (!isPlain && text.length <= 14) {
    screenBannerText = text;
    showOnScreens();
    clearTimeout(screenTimerNumber);
    screenTimerNumber = setTimeout(() => {
      screenBannerText = null;
      showOnScreens();
    }, durationMs + 600);
  }
  callLine.classList.remove("shown");
  void callLine.offsetWidth;
  callLine.classList.add("shown");
  clearTimeout(callTimerNumber);
  callTimerNumber = setTimeout(() => callLine.classList.remove("shown"), durationMs);
}

let timingTimerNumber = 0;
function showTiming(text, color) {
  timingLine.textContent = text;
  timingLine.style.color = color;
  timingLine.classList.remove("shown");
  void timingLine.offsetWidth;
  timingLine.classList.add("shown");
  clearTimeout(timingTimerNumber);
  timingTimerNumber = setTimeout(() => timingLine.classList.remove("shown"), 900);
}

/** The point's score for each side as the board shows it: 0, 15, 30, 40, AD, or the tiebreak's count. */
function pointLabels(scored) {
  if (scored.isTiebreak) return scored.points.map(String);
  const advantageSideIndex = advantageSide(scored);
  const [near, far] = scored.points;
  if (near >= 3 && far >= 3) return [0, 1].map((sideIndex) => (advantageSideIndex === null ? "40" : advantageSideIndex === sideIndex ? "AD" : ""));
  return scored.points.map((pointCount) => ["0", "15", "30", "40"][Math.min(3, pointCount)]);
}

let shownLabels = [];
function drawBoard() {
  const scored = scoreMatch(match.points);
  const labels = pointLabels(scored);
  const changed = labels.map((label, sideIndex) => shownLabels.length > 0 && label !== shownLabels[sideIndex]);
  shownLabels = labels;
  board.replaceChildren(...match.sides.flatMap((side, sideIndex) => {
    const who = document.createElement("div");
    // A friend's match serves as its judge says: the room's maker first, whichever side that is here.
    who.className = "who" + ((match.serverSide ?? scored.serverSide) === sideIndex && scored.winnerSide === null ? " is-serving" : "");
    who.style.setProperty("--player", side.color);
    who.textContent = side.title;
    const games = document.createElement("div");
    games.className = "games";
    games.textContent = scored.games[sideIndex];
    const points = document.createElement("div");
    points.className = "points" + (changed[sideIndex] ? " is-new" : "");
    points.textContent = scored.winnerSide === null ? labels[sideIndex] : "";
    return [who, games, points];
  }));
  showOnScreens();
}

let screenBannerText = null;
let screenTimerNumber = 0;
/** The stadium's big screens: the score, with the last big call across it for a moment. */
function showOnScreens(bannerText = screenBannerText) {
  if (!match) return stadium.showScreen({});
  const scored = scoreMatch(match.points);
  const labels = pointLabels(scored);
  stadium.showScreen({
    rows: match.sides.map((side, sideIndex) => ({ title: side.title, color: side.color, games: scored.games[sideIndex], points: scored.winnerSide === null ? labels[sideIndex] : "", isServing: (match.serverSide ?? scored.serverSide) === sideIndex && scored.winnerSide === null })),
    bannerText,
  });
}

/** How a side plays, for the coach: "phone", "finger" or "mouse". */
function wayOf(side) {
  if (side.hand?.kind === "phone") return "phone";
  return isTouch ? "finger" : "mouse";
}

/** For this many points the coach shows the rally shot too. */
const COACHED_POINT_COUNT = 3;

/** The coach for the point about to start: the serve to whoever serves here, the rally shot for the first few points. */
function coachFor(server, pointIndex, isMyServe = Boolean(server.hand)) {
  const mine = match.sides.find((side) => side.hand);
  if (isMyServe && server.hand) coach.show(wayOf(server), "serve");
  else if (mine && pointIndex < COACHED_POINT_COUNT) coach.show(wayOf(mine), "rally");
  else coach.hide();
}

/** Each side's match so far, for the result: { aceCount, winnerCount, doubleFaultCount, fastestServeKmPerHour, cleanHitCount, hitCount }, and the longest rally. */
let stats = null;
function freshStats() {
  return { sides: [0, 1].map(() => ({ aceCount: 0, winnerCount: 0, doubleFaultCount: 0, fastestServeKmPerHour: 0, cleanHitCount: 0, hitCount: 0 })), longestRallyCount: 0 };
}

let radarTimerNumber = 0;
/** The serve's speed off the gun, for a few seconds. */
function showRadar(kmPerHour) {
  radar.querySelector("b").textContent = Math.round(kmPerHour);
  radar.classList.toggle("is-hot", kmPerHour >= HOT_SERVE_KM_PER_HOUR);
  radar.classList.add("shown");
  clearTimeout(radarTimerNumber);
  radarTimerNumber = setTimeout(() => radar.classList.remove("shown"), 2600);
}

/** The rally's count, from its fourth shot; gone when the point's called. */
function showRallyCount(shotCount) {
  if (shotCount < RALLY_SHOWN_FROM_COUNT) return;
  rallyChip.querySelector("b").textContent = shotCount;
  rallyChip.classList.add("shown");
  rallyChip.classList.remove("bump");
  void rallyChip.offsetWidth;
  rallyChip.classList.add("bump");
}

/** How near a bounce was to the court's lines, metres: to the singles sideline or the baseline, whichever's nearer. */
const lineMissM = (positionM) => Math.min(Math.abs(Math.abs(positionM.x) - COURT.halfWidthM), Math.abs(Math.abs(positionM.z) - COURT.halfLengthM));

/** What the rally heard: the sounds, the phone's buzz, the board's calls, the gun, the count and how a swing was timed. */
function onRallyEvent(kind, details) {
  // Your hit: the coach has done its job, but for the first few points, where your serve leads on to the rally shot.
  if (kind === "hit" && match?.sides[details.side]?.hand) {
    if (details.isServe && match.points.length < COACHED_POINT_COUNT) coach.show(wayOf(match.sides[details.side]), "rally");
    else coach.hide();
  }
  stadium.onRallyEvent(kind, details);
  const side = details.side !== undefined ? match.sides[details.side] : null;
  if (kind === "hit") {
    const sweetShare = details.sweetShare ?? 1;
    sound.strike(details.paceMPerSec, sweetShare, details.positionM);
    if (side?.phoneSeatIndex !== null && side?.phoneSeatIndex !== undefined) phones.buzz(side.phoneSeatIndex, 50 + sweetShare * 40, Math.min(100, (30 + details.paceMPerSec * 2) * (0.6 + sweetShare * 0.4)));
    sound.hush(false);
    const sideStats = stats?.sides[details.side];
    if (sideStats) {
      sideStats.hitCount += 1;
      if (sweetShare > 0.85) sideStats.cleanHitCount += 1;
    }
    if (details.isServe) {
      const kmPerHour = details.paceMPerSec * 3.6;
      showRadar(kmPerHour);
      if (sideStats) sideStats.fastestServeKmPerHour = Math.max(sideStats.fastestServeKmPerHour, kmPerHour);
    }
    const shotCount = details.shotCount ?? 0;
    showRallyCount(shotCount);
    if (stats) stats.longestRallyCount = Math.max(stats.longestRallyCount, shotCount);
    sound.rallyBuild(shotCount);
    if (shotCount === LONG_RALLY_COUNT) {
      sound.ooh(50);
      stadium.wave();
    }
  }
  if (kind === "bounce") {
    sound.bounce(10, details.positionM);
    // A ball that just catches the line, or just misses it, gets the crowd going.
    if (details.isIn !== undefined && match.rally.stage() !== "called" && lineMissM(details.positionM) < CLOSE_CALL_M && Math.abs(details.positionM.z) > COURT.serviceLineM) sound.ooh(details.isIn ? 45 : 70);
  }
  if (kind === "net") {
    sound.net(details.isClip, details.positionM);
    if (details.isClip) sound.ooh(55);
  }
  if (kind === "toss") sound.hush(true);
  if (kind === "swing" && side?.hand && details.isHit && match.rally.stage() === "rally" && match.sides.filter((each) => each.hand).length === 1) {
    if (details.cleanShareNumber >= CLEAN_SHARE_NUMBER) showTiming("Perfect", "#d9f23a");
    else if (details.timingKind !== "clean") showTiming(details.timingKind === "early" ? "A bit early" : "A bit late", "#ffffff");
  }
  if (kind === "swing" && side?.hand && !details.isHit && match.sides.filter((each) => each.hand).length === 1) {
    const said = { early: "Too early", late: "Too late", no_swing: "Swing" }[details.reason];
    if (said) showTiming(said, "#ff9d8a");
  }
  if (kind === "call") {
    rallyChip.classList.remove("shown");
    sound.rallyBuild(0);
    const callStats = details.winnerSide !== null && details.winnerSide !== undefined ? stats?.sides[details.winnerSide] : null;
    if (callStats && details.call === "Ace") callStats.aceCount += 1;
    if (callStats && details.call === "Winner") callStats.winnerCount += 1;
    if (details.call === "Double fault" && stats && details.winnerSide !== null && details.winnerSide !== undefined) stats.sides[1 - details.winnerSide].doubleFaultCount += 1;
    const isBig = details.call === "Winner" || details.call === "Ace";
    const color = details.isFault || details.call === "Out" || details.call === "Net" || details.call === "Double fault" ? "#ff8a7a" : isBig ? "#d9f23a" : "#fff";
    showCall(details.call, "", color, 1300);
    if (details.winnerSide !== null && details.winnerSide !== undefined) sound.cheer(isBig ? 100 : 50);
  }
}

/** The point about to be played, if it's a big one: { label, side } for a match point or a break point, else null. */
function pressureOf(points) {
  const scored = scoreMatch(points);
  for (const sideIndex of [0, 1]) {
    const after = scoreMatch([...points, sideIndex]);
    if (after.winnerSide === sideIndex) return { label: "Match point", side: sideIndex };
  }
  for (const sideIndex of [0, 1]) {
    const after = scoreMatch([...points, sideIndex]);
    if (sideIndex !== scored.serverSide && !scored.isTiebreak && after.games[sideIndex] > scored.games[sideIndex]) return { label: "Break point", side: sideIndex };
  }
  return null;
}

/** Plays the match point by point until someone wins it. */
/** Counts matches started: a match whose number is no longer this one was stopped (a warm-up a player came for). */
let matchNumber = 0;

async function playMatch() {
  const thisMatchNumber = matchNumber;
  const isStopped = () => matchNumber !== thisMatchNumber;
  drawBoard();
  board.hidden = false;
  let pointCount = 0;
  while (true) {
    const scored = scoreMatch(match.points);
    if (scored.winnerSide !== null) break;
    const server = match.sides[scored.serverSide];
    let isSecondServe = false;
    let outcome = null;
    const pressure = pressureOf(match.points);
    if (pressure) {
      const owner = match.sides[pressure.side];
      showCall(pressure.label, owner.title, owner.color, 1500);
      sound.ooh(30);
      await wait(1100);
      if (isStopped()) return;
    }
    while (!outcome) {
      coachFor(server, pointCount);
      const answer = await match.rally.playPoint({ serverSide: scored.serverSide, courtSide: scored.courtSide, isSecondServe });
      if (isStopped()) return;
      if (answer.isLet) continue;
      if (answer.isFault) {
        isSecondServe = true;
        showCall("Fault", "Second serve", "#ff8a7a", 1200);
        continue;
      }
      outcome = answer;
    }
    match.points.push(outcome.winnerSide);
    pointCount += 1;
    hint.textContent = "";
  coach.hide();
    drawBoard();
    const after = scoreMatch(match.points);
    if (after.winnerSide === null) {
      const isGameWon = after.games[0] + after.games[1] !== scored.games[0] + scored.games[1];
      if (isGameWon) {
        const winner = match.sides[outcome.winnerSide];
        showCall(`Game, ${winner.title}`, `${after.games[0]}–${after.games[1]}${after.isTiebreak ? " · Tiebreak" : ""}`, winner.color, 1700);
        if (winner.phoneSeatIndex !== null) phones.buzz(winner.phoneSeatIndex, 260, 80);
        music.cue("game");
        await wait(1500);
        if (isStopped()) return;
      } else {
        const advantageSideIndex = advantageSide(after);
        const call = advantageSideIndex !== null ? `Advantage ${match.sides[advantageSideIndex].title}` : after.call;
        showCall(call, "", "#fff", 1100);
        await wait(900);
        if (isStopped()) return;
      }
    }
  }
  // A warm-up while waiting for a player never ends on a result: it starts again.
  if (queue) return startWarmUp();
  finishMatch();
}

/**
 * The phones: held by the game (each one a racket) while points are played, let go between matches, when Zaisma's
 * pointer comes back on each phone and its button presses the menu's buttons.
 */
function holdPhones(isHeld) {
  const link = window.zaismaPhoneLink;
  if (!link) return;
  if (isHeld) link.hidePointer?.();
  else link.showPointer?.();
}

function finishMatch() {
  holdPhones(false);
  hint.textContent = "";
  coach.hide();
  const scored = scoreMatch(match.points);
  const winner = match.sides[scored.winnerSide];
  const humans = match.sides.filter((side) => side.hand);
  const isYouAlone = humans.length === 1;
  const isWon = !isYouAlone || Boolean(winner.hand);
  document.getElementById("result-title").textContent = isYouAlone ? (winner.hand ? "You win" : `${winner.title} wins`) : `${winner.title} wins`;
  drawResult(scored);
  sound.cheer(100);
  if (winner.phoneSeatIndex !== null) phones.buzz(winner.phoneSeatIndex, 500, 100);
  window.zaismaPhoneLink?.showPointer?.();
  board.hidden = true;
  radar.classList.remove("shown");
  rallyChip.classList.remove("shown");
  stadium.celebrate(scored.winnerSide);
  music.cue(isWon ? "won" : "lost");
  setTimeout(() => {
    if (!screens.result.hidden) music.play("soft");
  }, 2600);
  show("result");
}

/** The result's final score, a row a side, and how the match went for each, side by side. */
function drawResult(scored) {
  const score = document.getElementById("result-score");
  score.replaceChildren(...match.sides.flatMap((side, sideIndex) => {
    const who = document.createElement("div");
    who.className = "who";
    who.style.setProperty("--player", side.color);
    who.textContent = side.title;
    const games = document.createElement("div");
    games.className = "games" + (scored.winnerSide === sideIndex ? " is-winner" : "");
    games.textContent = scored.games[sideIndex];
    return [who, games];
  }));
  const table = document.getElementById("result-stats");
  if (!stats) {
    table.replaceChildren();
    return;
  }
  const cleanPct = (sideStats) => (sideStats.hitCount ? `${Math.round((sideStats.cleanHitCount / sideStats.hitCount) * 100)}%` : "–");
  const kmPerHour = (sideStats) => (sideStats.fastestServeKmPerHour ? `${Math.round(sideStats.fastestServeKmPerHour)}` : "–");
  const [near, far] = stats.sides;
  const lines = [
    ["Aces", near.aceCount, far.aceCount],
    ["Winners", near.winnerCount, far.winnerCount],
    ["Double faults", near.doubleFaultCount, far.doubleFaultCount],
    ["Fastest serve, km/h", kmPerHour(near), kmPerHour(far)],
    ["Sweet-spot hits", cleanPct(near), cleanPct(far)],
  ];
  table.replaceChildren(
    ...lines.map(([title, nearValue, farValue]) => {
      const line = document.createElement("tr");
      const nearCell = document.createElement("td");
      nearCell.textContent = nearValue;
      nearCell.style.color = match.sides[0].color;
      const titleCell = document.createElement("th");
      titleCell.textContent = title;
      const farCell = document.createElement("td");
      farCell.textContent = farValue;
      farCell.style.color = match.sides[1].color;
      line.append(nearCell, titleCell, farCell);
      return line;
    }),
    (() => {
      const line = document.createElement("tr");
      const cell = document.createElement("th");
      cell.colSpan = 3;
      cell.textContent = `Longest rally: ${stats.longestRallyCount} shots`;
      line.append(cell);
      return line;
    })(),
  );
}

/** A player's side as the rally takes it: their hand's reading each frame, from their phone or the mouse. */
function controllerOf(side) {
  return {
    kind: "hand",
    read: (deltaSec, serveStage) => {
      const player = side.phoneSeatIndex === null ? null : (motion?.players({ lead_ms: 40 }) ?? []).find((each) => each.seat_index === side.phoneSeatIndex) ?? null;
      const heldButtons = side.phoneSeatIndex === null ? [] : phones.heldButtons(side.phoneSeatIndex);
      return side.hand.read(player, heldButtons, deltaSec, serveStage);
    },
  };
}

/**
 * The looks of a game's players here, in order: whoever's signed in here, the first who holds something, as their own
 * Zaisma avatar; a second phone on this screen has no account, and wears its seat's look, as computer players do theirs.
 */
function looksOf(players) {
  const mine = players.find((player) => player.hand);
  return Promise.all(players.map((player) => (player === mine ? avatarLook(player.look) : player.look)));
}

/**
 * Starts a match: sides is two { title, color, phoneSeatIndex, hand, look } where hand is null for the rival. A warm-up
 * (isWarmUp) skips the intro and keeps the queue's room.
 */
async function startMatch(sides, { isWarmUp = false } = {}) {
  matchNumber += 1;
  const thisMatchNumber = matchNumber;
  if (!isWarmUp) leaveQueue();
  leaveFriend();
  closePanels();
  gameMenu.close();
  show(null);
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  if (sides.some((side) => side.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  const controllers = sides.map((side) => (side.hand ? controllerOf(side) : { kind: "rival", level: levelName }));
  const rally = createRally({ sides: controllers, onEvent: (kind, details) => onRallyEvent(kind, details) });
  match = { sides, rally, points: [] };
  stats = freshStats();
  shownLabels = [];
  await stadium.showMatch(rally, await looksOf(sides), sides.every((side) => side.hand) ? "tv" : "near", { isTimeBent: !isWarmUp });
  if (!isWarmUp) await playIntro(sides);
  if (matchNumber !== thisMatchNumber) return;
  if (sides.some((side) => side.hand?.kind === "phone")) holdPhones(true);
  playMatch();
}

/** Before a match: the camera flies in over the stadium as the two players' cards sweep in and meet. */
async function playIntro(sides) {
  const tagOf = (side) => (side.hand ? (side.phoneSeatIndex !== null ? "Phone" : isTouch ? "Finger" : "Mouse") : `${RIVAL_LEVELS[levelName].title} level`);
  for (const [element, side] of [[document.getElementById("matchup-near"), sides[0]], [document.getElementById("matchup-far"), sides[1]]]) {
    element.style.setProperty("--player", side.color);
    element.querySelector("small").textContent = tagOf(side);
    element.querySelector("b").textContent = side.title;
  }
  document.getElementById("matchup-format").textContent = `First to ${GAMES_TO_WIN_COUNT} games · ${sides[0].title === "You" ? "You serve" : `${sides[0].title} serves`}`;
  hint.textContent = "";
  coach.hide();
  music.play("build");
  matchup.hidden = false;
  matchup.classList.remove("is-on");
  void matchup.offsetWidth;
  matchup.classList.add("is-on");
  setTimeout(() => sound.whoosh(), 150);
  setTimeout(() => sound.whoosh(), 350);
  setTimeout(() => sound.boom(), 780);
  await stadium.flyIn(FLY_IN_DURATION_SEC);
  matchup.hidden = true;
  music.cue("start");
  music.play("silent");
  drawBoard();
  board.hidden = false;
}

/** A friend's match: the room, this player's side of it, and what this game has shown of the judge's word. */
let friend = null;
/** Whether phones play here: on Zaisma, a phone link is there. */
let hasPhones = false;

/**
 * This player's hand for a friend's match: with a phone, Zaisma's window joins it and has the camera follow it, from the
 * player's press; without one, or if the window is closed with no phone joined, the mouse or a finger.
 */
async function handForFriend() {
  if (hasPhones && motion?.setUp) await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  const seat = phones.seats()[0] ?? null;
  if (seat) return { phoneSeatIndex: seat.seat_index, hand: createPhoneHand() };
  pointerHand ??= createPointerHand(mount, input);
  return { phoneSeatIndex: null, hand: pointerHand };
}

/**
 * Makes a room of this player's own and plays whoever comes from its link. A test may give the controller that plays
 * this side in place of the player's hand (a rival's, to play itself).
 */
async function playFriend({ controller = null } = {}) {
  await openFriendMatch(() => window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Friend" } }), controller);
}

/**
 * Online, one on one, with whoever's waiting: Zaisma's quick join puts this player in a listed match room with a seat
 * free, or opens one. Until someone comes, a warm-up against the solo rival plays, with a chip saying it's looking;
 * when they come, the warm-up stops and the match starts. Cancel leaves the room.
 */
let queue = null;
async function findMatch() {
  if (!rooms?.quickJoin) return;
  const { phoneSeatIndex, hand } = await handForFriend();
  closePanels();
  show("loading");
  let room = null;
  try {
    room = await rooms.quickJoin({ labels: { Room: "Match" }, isListed: true });
  } catch (error) {
    openMenu(error.message);
    return;
  }
  const isOtherHere = () => room.players.some((player) => player.id !== room.me.id);
  if (isOtherHere()) return openFriendMatch(async () => room, null, { phoneSeatIndex, hand, isFound: true });
  queue = { room, phoneSeatIndex, hand };
  document.getElementById("queue").hidden = false;
  document.getElementById("queue-line").textContent = `Warm up with ${RIVAL_LOOKS[levelName].title} while you wait`;
  room.on("players", () => {
    if (!queue || queue.room !== room || !isOtherHere()) return;
    queue = null;
    document.getElementById("queue").hidden = true;
    matchNumber += 1;
    stadium.leaveMatch();
    showCall("Player found", "", "#d9f23a", 1400);
    sound.boom();
    openFriendMatch(async () => room, null, { phoneSeatIndex, hand, isFound: true });
  });
  startWarmUp();
}

function startWarmUp() {
  if (!queue) return;
  startMatch([{ title: "You", color: PLAYERS[0].color, phoneSeatIndex: queue.phoneSeatIndex, hand: queue.hand, look: PLAYERS[0] }, rivalSide()], { isWarmUp: true });
}

/** Out of the queue: its room left, its chip gone. */
function leaveQueue() {
  if (!queue) return;
  queue.room.leave();
  queue = null;
  document.getElementById("queue").hidden = true;
}

/** Joins the friend's match this page's link names. */
async function joinLinkedMatch({ controller = null } = {}) {
  await openFriendMatch(() => window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode }), controller);
}

async function openFriendMatch(joinRoom, controller, found = null) {
  const { phoneSeatIndex, hand } = found ?? (await handForFriend());
  closePanels();
  if (!found) show("loading");
  let room = null;
  try {
    room = await joinRoom();
  } catch (error) {
    openMenu(error.message);
    return;
  }
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  const me = { title: "You", color: PLAYERS[0].color, phoneSeatIndex, hand, look: PLAYERS[0] };
  const them = { title: found?.isFound ? "Opponent" : "Your friend", color: PLAYERS[1].color, phoneSeatIndex: null, hand: null, look: PLAYERS[1] };
  const online = openOnlineGame({ room, hand: controller ?? controllerOf(me), onRallyEvent: (kind, details) => onRallyEvent(kind, details), onTold: (told, mySeatIndex) => onFriendTold(told, mySeatIndex) });
  friend = { room, online, wornId: null, shownPointNumber: 0, shownPointCount: 0, isResultShown: false };
  match = { sides: [me, them], rally: online.rally, points: [] };
  stats = freshStats();
  shownLabels = [];
  music.play("silent");
  await stadium.showMatch(online.rally, [await avatarLook(me.look), them.look], "near");
  await wearFriendsAvatar();
  if (me.hand?.kind === "phone") holdPhones(true);
  show(null);
  drawBoard();
  board.hidden = false;
  drawFriendPanel();
  room.on("players", () => {
    drawFriendPanel();
    wearFriendsAvatar();
  });
  online.ready();
}

/** The other player's room ID, as soon as they're in the room, or null. */
const otherIdOf = ({ online, room }) => online.otherId() ?? room.players.find((player) => player.id !== room.me.id)?.id ?? null;

/** The other player online as their own Zaisma avatar; until they come, their seat's look waits. */
async function wearFriendsAvatar() {
  if (!friend) return;
  const playerId = otherIdOf(friend);
  if (playerId === null || friend.wornId === playerId) return;
  friend.wornId = playerId;
  await stadium.wear(1, await avatarLook(PLAYERS[1], playerId));
}

/** Who's in the friend's match, and the link while a seat is empty. */
function drawFriendPanel() {
  if (!friend) return;
  const otherId = otherIdOf(friend);
  const otherName = friend.room.players.find((player) => player.id === otherId)?.name ?? null;
  match.sides[1].title = otherName ?? match.sides[1].title;
  const list = friendPanel.querySelector(".players");
  list.replaceChildren(...[{ title: "You", color: PLAYERS[0].color }, otherName ? { title: otherName, color: PLAYERS[1].color } : null].map((each) => {
    const chip = document.createElement("li");
    if (each) {
      chip.style.setProperty("--player", each.color);
      chip.textContent = each.title;
    } else {
      chip.className = "is-empty";
      chip.textContent = "Waiting";
    }
    return chip;
  }));
  document.getElementById("friend-line").textContent = otherName ? "" : "Send the link. Your friend plays from their own screen.";
  document.getElementById("friend-invite").hidden = Boolean(otherName);
  friendPanel.hidden = Boolean(otherName) || !screens.result.hidden;
  if (otherName) drawBoard();
}

/** The judge's word on the friend's match, as this player sees it: the score, a new serve, a game won, the end. */
function onFriendTold(told, mySeatIndex) {
  if (!friend) return;
  const localSide = (seatIndex) => (mySeatIndex === 1 ? 1 - seatIndex : seatIndex);
  const before = scoreMatch(match.points);
  match.points = told.pointWinnerSeats.map(localSide);
  match.serverSide = localSide(told.serverSeatIndex);
  drawFriendPanel();
  drawBoard();
  const after = scoreMatch(match.points);
  // Another match in the same room counts its points from none again.
  friend.shownPointCount = Math.min(friend.shownPointCount, match.points.length);
  if (match.points.length > friend.shownPointCount) {
    friend.shownPointCount = match.points.length;
    if (after.winnerSide === null && after.games[0] + after.games[1] !== before.games[0] + before.games[1]) {
      const winner = match.sides[match.points[match.points.length - 1]];
      showCall(`Game, ${winner.title}`, `${after.games[0]}–${after.games[1]}${after.isTiebreak ? " · Tiebreak" : ""}`, winner.color, 1700);
    }
  }
  if (told.isPointOn && told.pointNumber !== friend.shownPointNumber) {
    friend.shownPointNumber = told.pointNumber;
    friend.isResultShown = false;
    show(null);
    const isMine = localSide(told.serverSeatIndex) === 0;
    if (told.isSecondServe) showCall("Second serve", "", "#fff", 1000);
    coachFor(match.sides[0], match.points.length, isMine);
  }
  if (told.isMatchOver && !friend.isResultShown) {
    friend.isResultShown = true;
    finishMatch();
  }
}

function leaveFriend() {
  if (!friend) return;
  friend.online.stop();
  friend.room.leave();
  friend = null;
  friendPanel.hidden = true;
}

function rivalSide() {
  const look = RIVAL_LOOKS[levelName];
  return { title: look.title, color: look.color, phoneSeatIndex: null, hand: null, look };
}

let pointerHand = null;
function playWithPointer() {
  pointerHand ??= createPointerHand(mount, input);
  startMatch([{ title: "You", color: PLAYERS[0].color, phoneSeatIndex: null, hand: pointerHand, look: PLAYERS[0] }, rivalSide()]);
}

function playWithPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_PHONE_COUNT);
  const humans = seats.map((seat, seatNumber) => ({ title: PLAYERS[seatNumber].title, color: PLAYERS[seatNumber].color, phoneSeatIndex: seat.seat_index, hand: createPhoneHand(), look: PLAYERS[seatNumber] }));
  startMatch(humans.length === 1 ? [humans[0], rivalSide()] : humans);
}

/** The rival choices, in each place they're offered. */
function drawLevels(container) {
  container.replaceChildren(...Object.entries(RIVAL_LEVELS).map(([name, level]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${level.title} · ${RIVAL_LOOKS[name].title}`;
    button.className = name === levelName ? "is-chosen" : "";
    button.onclick = () => {
      levelName = name;
      localStorage.setItem("tennis_rival", name);
      for (const each of document.querySelectorAll(".levels")) drawLevels(each);
      if (!lineup.hidden) drawLineup();
    };
    return button;
  }));
}

/** The lineup before a match: each phone that's joined, the code to scan for another, and the way to start. */
function drawLineup() {
  const seats = phones.seats();
  const list = lineup.querySelector(".players");
  list.replaceChildren(...seats.slice(0, MAXIMUM_PHONE_COUNT).map((seat, seatNumber) => {
    const chip = document.createElement("li");
    chip.style.setProperty("--player", PLAYERS[seatNumber].color);
    chip.textContent = PLAYERS[seatNumber].title;
    return chip;
  }));
  const code = window.zaismaPhoneLink?.code() ?? null;
  const qr = lineup.querySelector(".qr");
  const codeLine = lineup.querySelector(".code-line");
  if (code?.qr_code_svg && qr.dataset.code !== code.phone_link_code) {
    qr.innerHTML = code.qr_code_svg;
    qr.dataset.code = code.phone_link_code;
  }
  qr.hidden = !code || seats.length >= MAXIMUM_PHONE_COUNT;
  codeLine.textContent = seats.length >= MAXIMUM_PHONE_COUNT ? "Two players: one each side of the net." : code ? `Scan with your phone to play, or open ${code.join_url.replace(/^https?:\/\//, "")}. A second phone plays you.` : "Add a phone from Zaisma's menu.";
  document.getElementById("lineup-levels").hidden = seats.length >= MAXIMUM_PHONE_COUNT;
  const go = document.getElementById("lineup-go");
  go.disabled = seats.length === 0;
  go.textContent = seats.length === 0 ? "Waiting for a phone" : seats.length === 1 ? `Play ${RIVAL_LOOKS[levelName].title}` : "Play each other";
  phones.tellControls();
}

let lineupTimerNumber = 0;
function openLineup() {
  show(null);
  lineup.hidden = false;
  board.hidden = true;
  hint.textContent = "";
  coach.hide();
  window.zaismaPhoneLink?.showPointer?.();
  clearInterval(lineupTimerNumber);
  drawLevels(document.getElementById("lineup-levels"));
  drawLineup();
  lineupTimerNumber = setInterval(drawLineup, 400);
}

const menu = document.getElementById("menu");

/** The panels over the title: the play menu and the settings. */
function closePanels() {
  menu.hidden = true;
  screens.title.classList.remove("is-under");
}

/** Back to the title: no match, the stadium circling. */
function openTitle() {
  leaveQueue();
  leaveFriend();
  matchNumber += 1;
  stadium.leaveMatch();
  holdPhones(false);
  stadium.showScreen({});
  closePanels();
  lineup.hidden = true;
  clearInterval(lineupTimerNumber);
  board.hidden = true;
  hint.textContent = "";
  coach.hide();
  music.play("theme");
  show("title");
}

/** How to play: Solo against a rival, or Online, with whoever's waiting or a friend. message says why it's back here. */
function openMenu(message = "") {
  show("title");
  screens.title.classList.add("is-under");
  menu.hidden = false;
  drawLevels(document.getElementById("menu-levels"));
  const isOnline = Boolean(window.Zaisma?.joinRoom);
  document.getElementById("menu-find").hidden = !rooms?.quickJoin;
  document.getElementById("menu-friend").hidden = !isOnline;
  menu.querySelector(".mode:nth-of-type(2)").hidden = !isOnline;
  document.getElementById("title-line").textContent = message || document.getElementById("title-line").textContent;
  window.zaismaPhoneLink?.showPointer?.();
}

function again() {
  if (friend) {
    show(null);
    stats = freshStats();
    music.play("silent");
    friend.online.ready();
    hint.textContent = `Waiting for ${match.sides[1].title}`;
    return;
  }
  startMatch(match.sides.map((side) => (side.hand ? { ...side, hand: side.hand.kind === "phone" ? createPhoneHand() : side.hand } : rivalSide())));
}

try {
  stadium = await startStadium({ mount });
  sound.listenFrom(stadium.camera);
  // Every button of the game's own clicks.
  document.addEventListener("click", (event) => {
    if (event.target.closest?.("button")) sound.click();
  });
  for (const look of [await avatarLook(PLAYERS[0]), RIVAL_LOOKS[levelName]]) await stadium.dress(look);
  await stadium.whenSmooth();
  // The loading animation plays one whole swing at least, so a quick load never just flashes it.
  await wait(Math.max(0, LOADER_LOOP_MS - performance.now()));
  // On Zaisma a phone link is there; anywhere else the mouse plays (?lineup=1 shows the lineup there, for its look).
  hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Hold your phone like a racket's grip." : isTouch ? "Your finger is the racket." : "Your mouse is the racket.";
  show("title");
  gameMenu.settings.set({ menuButtonEnabled: true });
  document.getElementById("start").onclick = () => openMenu();
  document.getElementById("settings-open").onclick = () => gameMenu.open("settings");
  document.getElementById("menu-back").onclick = () => {
    menu.hidden = true;
    screens.title.classList.remove("is-under");
  };
  document.getElementById("menu-solo").onclick = () => (hasPhones ? setUpTrackedRacket() : playWithPointer());
  document.getElementById("menu-find").onclick = () => findMatch().catch((error) => openMenu(error.message));
  document.getElementById("menu-friend").onclick = () => playFriend();
  document.getElementById("queue-cancel").onclick = () => {
    openTitle();
    openMenu();
  };
  document.getElementById("lineup-go").onclick = playWithPhones;
  document.getElementById("lineup-pointer").onclick = playWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => {
    openTitle();
    openMenu();
  };
  music.play("theme");
  // The swish of the racket in your hand, as fast as it moves.
  const swish = () => {
    requestAnimationFrame(swish);
    const fastestMPerSec = match ? Math.max(0, ...match.sides.map((side, sideIndex) => (side.hand ? (match.rally.players[sideIndex]?.racket?.speedMPerSec() ?? 0) : 0))) : 0;
    sound.swing(fastestMPerSec);
  };
  requestAnimationFrame(swish);
  // A friend's match: from a room of this player's own, or straight into the one a friend's link names.
  document.getElementById("friend-invite").onclick = () => friend && window.Zaisma.invite?.(friend.room);
  document.getElementById("friend-back").onclick = () => {
    openTitle();
    openMenu();
  };
  if (rooms?.linkedRoomCode) {
    document.getElementById("title-line").textContent = "Your friend is on court.";
    document.getElementById("start").textContent = "Join your friend";
    document.getElementById("start").onclick = () => joinLinkedMatch();
  }
  window.__tennis = { match: () => match, stadium: () => stadium, playWithPointer, friend: () => friend, playFriend, joinLinkedMatch, findMatch, queue: () => queue, soundReport: () => sound.piece.report(), input: () => input, watchRivals: () => startMatch([{ title: "You", color: PLAYERS[0].color, phoneSeatIndex: null, hand: null, look: PLAYERS[0] }, rivalSide()]) };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
