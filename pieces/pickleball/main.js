// Pickleball on Zaisma, singles or doubles: a phone that is the paddle plays the club's computer players, two phones
// play each other on one screen, or players online play from their own screens, strangers found by quick join or
// friends from a room's link. Without a phone the mouse or a finger holds the paddle. The game is drawn by play.js and
// played by rally.js; a game online is online-game.js's, judged by online.js; the score is rules.js's; who holds which
// phone is hands.js's; the look is look/. The game menu and, online, the social kit (name tags, chat, the player list)
// wear the club's colours.
import { startStadium } from "./play.js";
import { RIVAL_LEVELS, createRally } from "./rally.js";
import { scoreDoublesGame, scoreGame } from "./rules.js";
import { createPhoneHand, listenToPhones } from "./hands.js";
import { createPointerHand } from "./pointer-hand.js";
import { PARTNER_LOOK, PLAYERS, RIVAL_LOOKS, RIVAL_PARTNER_LOOKS } from "./look/players.js";
import { avatarLook } from "./look/avatar.js";
import { createSound } from "./sound.js";
import { openOnlineGame } from "./online-game.js";
import { DOUBLES_SEAT_COUNT, SINGLES_SEAT_COUNT } from "./online.js";
import { createGameMenu } from "./pieces/@zaisma/game-menu/index.js";
import { createSocialKit } from "./pieces/@zaisma/social-kit/index.js";
import { threeTagView } from "./pieces/@zaisma/social-kit/three.js";

const MAXIMUM_PHONE_COUNT = 2;
/** A swing this well timed is clean: it's said so. */
const CLEAN_SHARE_NUMBER = 0.85;
const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
};
const hint = document.getElementById("hint");
const callLine = document.getElementById("call");
const timingLine = document.getElementById("timing");
const board = document.getElementById("board");
const lineup = document.getElementById("lineup");
const roomBoard = document.getElementById("room");
const queueBoard = document.getElementById("queue");
const menu = document.getElementById("menu");
const rooms = window.Zaisma?.rooms ?? null;
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_PHONE_COUNT, camera_enabled: false });

/**
 * One player: Zaisma's own window joins the phone and has the camera track it as the paddle, from the player's press.
 * Ready, the game starts; closed (no camera, or the player chose otherwise), the lineup plays the phones alone, one or two.
 */
async function setUpTrackedPaddle() {
  if (!motion?.setUp) return openLineup();
  const { setup_status: setupStatus } = await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  if (setupStatus === "ready" && phones.seats().length) playWithPhones();
  else openLineup();
}
const phones = listenToPhones();
// A phone's Pause opens the game menu during a game, and closes it again.
phones.onPause(() => {
  if (!gameMenu || !isRallyOn()) return;
  if (gameMenu.isOpen) gameMenu.close();
  else gameMenu.open();
});
const sound = createSound();
const isTouch = matchMedia("(pointer: coarse)").matches;

let levelName = RIVAL_LEVELS[query.get("rival")] ? query.get("rival") : "club";
/** Singles, or doubles with a computer partner against two rivals. */
let modeName = query.get("mode") === "doubles" ? "doubles" : "singles";
/** The game on: each side's { title, color, phoneSeatIndex, hand } (hand null for the rival), its rallies' winners, and who served first. */
let match = null;
/** Whether a game is being played now: one is set up, and no title, lineup or result is over it. */
const isRallyOn = () => Boolean(match) && screens.title.hidden && screens.result.hidden && lineup.hidden;
let stadium = null;
/** Counts games started: a game that's been replaced stops playing on. */
let matchNumber = 0;

/** The club's colours and lettering, for the game menu and the social kit. */
const CLUB_FONT = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
const MENU_LOOK = { fontFamily: CLUB_FONT, textColor: "#f3ead6", secondaryTextColor: "#cdbf9f", panelColor: "#143523", panelOpacityPct: 94, accentColor: "#c9a45c", accentTextColor: "#143523", mutedColor: "#e58a6f", cornerRadiusPx: 12 };
const SOCIAL_LOOK = { fontFamily: CLUB_FONT, textColor: "#f3ead6", secondaryTextColor: "#cdbf9f", textOutlineColor: "#143523", panelColor: "#143523", panelOpacityPct: 70, accentColor: "#c9a45c", mutedColor: "#e58a6f", cornerRadiusPx: 10 };
/** What a player who can't type says online: a club's manners. */
const PHRASES = ["Nice shot!", "Good game", "Unlucky", "Ready?", "Yours!", "Mine!", "Great rally", "One more?"];
const EMOTES = ["👋", "👏", "🔥", "😅", "🎉", "🏓"];

/**
 * The game menu (its button in a corner during a game, the gear on the title) and, online, the social kit: made again
 * for each room, since the menu's Players and the kit both live in one.
 */
let gameMenu = null;
let social = null;
function makeMenus(room) {
  social?.destroy();
  gameMenu?.destroy();
  social = room ? createSocialKit({ room, phrases: PHRASES, emotes: EMOTES, settings: SOCIAL_LOOK }) : null;
  gameMenu = createGameMenu({
    ...(room ? { room } : {}),
    ...(social ? { socialKit: social } : {}),
    title: "Paddle Up",
    settings: { ...MENU_LOOK, menuButtonEnabled: Boolean(match), menuButtonPlace: "bottom_right", voiceSettingsEnabled: Boolean(room), cameraSettingsEnabled: false, shiftLockSettingEnabled: false, graphicsSettingsEnabled: false, controlsSettingsEnabled: false },
    hooks: {
      opened: ({ isOnline }) => {
        pointerHand?.input.settings.set({ inputEnabled: false });
        // A phone held as the paddle points at the menu while it's open, and is the paddle again once it closes.
        window.zaismaPhoneLink?.showPointer?.();
        if (!isOnline) stadium?.setPaused(true);
      },
      closed: () => {
        pointerHand?.input.settings.set({ inputEnabled: true });
        if (isRallyOn() && match.sides.some((side) => side.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
        stadium?.setPaused(false);
      },
      leaveChosen: () => openTitle(),
    },
  });
  sound.piece.bind.menu(gameMenu);
}

let callTimerNumber = 0;
function showCall(text, smallText = "", color = "#f3ead6", durationMs = 1500) {
  callLine.replaceChildren(text);
  if (smallText) {
    const small = document.createElement("small");
    small.textContent = smallText;
    callLine.append(small);
  }
  callLine.style.color = color;
  callLine.classList.add("shown");
  clearTimeout(callTimerNumber);
  callTimerNumber = setTimeout(() => callLine.classList.remove("shown"), durationMs);
}

let timingTimerNumber = 0;
function showTiming(text, color) {
  timingLine.textContent = text;
  timingLine.style.color = color;
  timingLine.classList.add("shown");
  clearTimeout(timingTimerNumber);
  timingTimerNumber = setTimeout(() => timingLine.classList.remove("shown"), 1000);
}

/** The game so far, as singles or doubles is scored. */
const scoreNow = () => (match.isDoubles ? scoreDoublesGame : scoreGame)(match.rallyWinners, match.firstServerSide);
/** The player who serves next: in doubles one of the serving pair. */
const serverOf = (scored) => (match.isDoubles ? match.players[scored.serverSide + 2 * scored.serverMemberIndex] : match.sides[scored.serverSide]);

function drawBoard() {
  const scored = scoreNow();
  board.replaceChildren(...match.sides.flatMap((side, sideIndex) => {
    const who = document.createElement("div");
    who.className = "who" + (scored.serverSide === sideIndex && scored.winnerSide === null ? " is-serving" : "");
    who.style.setProperty("--player", side.color);
    who.textContent = side.title;
    const points = document.createElement("div");
    points.className = "points";
    points.textContent = scored.scores[sideIndex];
    return [who, points];
  }));
}

/** The first rallies of a game, the words along the bottom say how to hit the ball. */
const HINTED_RALLY_COUNT = 4;

function serveHint(side) {
  if (!side.hand) return "";
  if (side.hand.kind === "phone") return "Hold the big button to drop the ball, then swing.";
  return isTouch ? "Tap to drop the ball, then swipe." : "Click to drop the ball, then sweep the mouse.";
}

function rallyHint(side) {
  if (side.hand?.kind === "phone") return "Swing as the ring closes. Your swing aims the shot.";
  if (side.hand) return isTouch ? "Swipe as the ring closes." : "Sweep the mouse as the ring closes.";
  return "";
}

/** What the rally heard: the sounds, the phone's buzz, the calls, and how a miss was missed. */
function onRallyEvent(kind, details) {
  stadium.onRallyEvent(kind, details);
  const side = details.playerIndex !== undefined ? match.players[details.playerIndex] : details.side !== undefined ? match.sides[details.side] : null;
  if (kind === "hit") {
    sound.strike(details.paceMPerSec, details.positionM);
    // Your serve's off: the words go on to the rally, the first few times; and once you've hit in one, they've done their job.
    if (side?.hand) hint.textContent = details.isServe && match.rallyWinners.length < HINTED_RALLY_COUNT ? rallyHint(side) : "";
    if (side && side.phoneSeatIndex !== null) phones.buzz(side.phoneSeatIndex, 60, Math.min(100, 45 + details.paceMPerSec * 3));
  }
  if (kind === "bounce") sound.bounce(Math.abs(match.rally.ball()?.velocityMPerSec.y ?? 6), details.positionM);
  if (kind === "net") sound.net(details.isClip, match.rally.ball()?.positionM ?? null);
  if (kind === "swing" && side?.hand && details.isHit && match.rally.stage() === "rally" && match.sides.filter((each) => each.hand).length === 1) {
    if (details.cleanShareNumber >= CLEAN_SHARE_NUMBER) showTiming("Perfect", "#f6dc8a");
    else if (details.timingKind !== "clean") showTiming(details.timingKind === "early" ? "A bit early" : "A bit late", "#ffffff");
  }
  if (kind === "swing" && side?.hand && !details.isHit) {
    sound.whoosh(match.rally.players[details.playerIndex ?? details.side]?.positionM ?? null);
    if (match.sides.filter((each) => each.hand).length === 1) {
      const said = { early: "Too early", late: "Too late", no_swing: "Swing" }[details.reason];
      if (said) showTiming(said, "#ffd2b8");
    }
  }
  if (kind === "call") {
    const isBig = details.call === "Winner" || details.call === "Ace";
    const color = isBig ? "#f6dc8a" : "#f3ead6";
    showCall(details.call, "", color, 1300);
  }
}

/** Plays the game rally by rally until someone wins it. */
async function playGame() {
  const playingNumber = matchNumber;
  drawBoard();
  board.hidden = false;
  let rallyCount = 0;
  while (true) {
    const scored = scoreNow();
    if (scored.winnerSide !== null) break;
    const server = serverOf(scored);
    showCall(scored.call, server.hand && match.sides.filter((each) => each.hand).length === 1 ? "Your serve" : `${server.title} to serve`, "#f3ead6", 1100);
    hint.textContent = server.hand ? serveHint(server) : rallyCount < HINTED_RALLY_COUNT ? rallyHint(match.sides.find((side) => side.hand) ?? server) : "";
    const outcome = await match.rally.playPoint({ serverSide: scored.serverSide, courtSide: scored.courtSide, serverMemberIndex: scored.serverMemberIndex ?? 0, courts: scored.courts ?? null });
    if (playingNumber !== matchNumber) return;
    match.rallyWinners.push(outcome.winnerSide);
    rallyCount += 1;
    hint.textContent = "";
    drawBoard();
    const after = scoreNow();
    if (after.winnerSide !== null) break;
    if (after.serverSide !== scored.serverSide) {
      showCall("Side out", `${serverOf(after).title} serves`, "#f3ead6", 1100);
      await wait(1000);
    } else if (match.isDoubles && after.serverNumber !== scored.serverNumber) {
      showCall("Second server", `${serverOf(after).title} serves`, "#f3ead6", 1100);
      await wait(1000);
    } else await wait(500);
    if (playingNumber !== matchNumber) return;
  }
  // A warm-up while looking for players just goes on.
  if (match.isWarmUp) startWarmUp();
  else finishGame();
}

function finishGame() {
  hint.textContent = "";
  const scored = scoreNow();
  const winner = match.sides[scored.winnerSide];
  const humans = match.sides.filter((side) => side.hand);
  document.getElementById("result-title").textContent = humans.length === 1 ? (winner.hand ? "You win" : `${winner.title} wins`) : `${winner.title} wins`;
  document.getElementById("result-line").textContent = `${scored.scores[scored.winnerSide]}–${scored.scores[1 - scored.winnerSide]}`;
  if (winner.phoneSeatIndex !== null) phones.buzz(winner.phoneSeatIndex, 500, 100);
  window.zaismaPhoneLink?.showPointer?.();
  show("result");
}

/** A player's side as the rally takes it: their hand's reading each frame, from their phone or the mouse. */
function controllerOf(side) {
  return {
    kind: "hand",
    read: (deltaSec, isServing) => {
      const player = side.phoneSeatIndex === null ? null : (motion?.players({ lead_ms: 30 }) ?? []).find((each) => each.seat_index === side.phoneSeatIndex) ?? null;
      const heldButtons = side.phoneSeatIndex === null ? [] : phones.heldButtons(side.phoneSeatIndex);
      return side.hand.read(player, heldButtons, deltaSec, isServing);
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
 * Starts a game: sides is two { title, color, phoneSeatIndex, hand, look } where hand is null for a computer player,
 * near then far; partners, for doubles, is each side's partner the same way. isWarmUp plays while looking for players
 * online, on and on.
 */
async function startGame(sides, partners = null, { isWarmUp = false } = {}) {
  leaveOnline();
  if (!isWarmUp) leaveQueue();
  matchNumber += 1;
  closeMenu();
  show(null);
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  // The rally's players, in its order: each side's first, then each side's partner.
  const players = partners ? [...sides, ...partners] : sides;
  if (players.some((player) => player.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  // A computer partner on your side plays as well as a club player; the rivals at the level chosen.
  const controllerFor = (player, index) => (player.hand ? controllerOf(player) : { kind: "rival", level: partners && index % 2 === 0 ? "club" : levelName });
  const rally = createRally({ sides: sides.map(controllerFor), partners: partners ? partners.map((partner, sideIndex) => controllerFor(partner, sideIndex)) : null, onEvent: (kind, details) => onRallyEvent(kind, details) });
  // Each side as the board and the calls name it: a pair in doubles, with the hand of whoever plays it.
  const teams = partners
    ? sides.map((side, sideIndex) => {
        const partner = partners[sideIndex];
        return { title: `${side.title} & ${partner.title}`, color: side.color, phoneSeatIndex: side.phoneSeatIndex ?? partner.phoneSeatIndex, hand: side.hand ?? partner.hand, look: side.look };
      })
    : sides;
  match = { sides: teams, players, entry: { sides, partners }, isDoubles: Boolean(partners), isWarmUp, rally, rallyWinners: [], firstServerSide: 0 };
  const isTv = sides.every((side) => side.hand);
  const thisMatchNumber = matchNumber;
  const looks = await looksOf(players);
  // Another game took its place while its players were being dressed (whoever a warm-up waited for came).
  if (matchNumber !== thisMatchNumber) return;
  await stadium.showMatch(rally, looks, isTv ? "tv" : "near", players.map((player) => () => player.hand?.lastPlayer ?? null));
  if (matchNumber !== thisMatchNumber) return;
  gameMenu.settings.set({ menuButtonEnabled: true });
  playGame();
}

/**
 * A game online: the room, this player's part in it (online-game.js), and what's shown of it. isFound says strangers
 * found each other; otherwise it's friends, from a room's link.
 */
let onlineMatch = null;
/** Looking for strangers: the room quick join found, warming up against the computer until it fills. */
let queue = null;

/**
 * This player's hand online: with a phone, Zaisma's window joins it and has the camera follow it, from the player's
 * press; without one, or if the window is closed with no phone joined, the mouse or a finger.
 */
async function handForOnline() {
  if (hasPhones && motion?.setUp) await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  const seat = phones.seats()[0] ?? null;
  if (seat) return { phoneSeatIndex: seat.seat_index, hand: createPhoneHand() };
  pointerHand ??= createPointerHand(mount);
  return { phoneSeatIndex: null, hand: pointerHand };
}

const seatCountOfMode = () => (modeName === "doubles" ? DOUBLES_SEAT_COUNT : SINGLES_SEAT_COUNT);
const modeLabel = () => (modeName === "doubles" ? "Doubles" : "Singles");

/**
 * Makes a room of this player's own, singles or doubles as chosen, and plays whoever comes from its link. A test may
 * give the controller that plays this side in place of the player's hand (a rival's, to play itself).
 */
async function playFriends({ controller = null } = {}) {
  const held = controller ? { phoneSeatIndex: null, hand: null } : await handForOnline();
  const seatCount = seatCountOfMode();
  await openOnline(() => window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Friends", Mode: modeLabel() }, joinData: { seatCount } }), { ...held, seatCount, controller });
}

/** Joins the friends' game this page's link names, singles or doubles as its room plays. */
async function joinLinkedGame({ controller = null } = {}) {
  const held = controller ? { phoneSeatIndex: null, hand: null } : await handForOnline();
  await openOnline(() => window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode }), { ...held, seatCount: null, controller });
}

/**
 * Online with whoever's waiting: Zaisma's quick join puts this player in a listed room of the mode chosen with a
 * seat free, or opens one. Until it's full, a warm-up against the computer plays, with a board saying who's come; full,
 * the warm-up stops and the game starts. Cancel leaves the room. A test may give the controller, as playFriends takes.
 */
async function findMatch({ controller = null } = {}) {
  if (!rooms?.quickJoin) return;
  const held = controller ? { phoneSeatIndex: null, hand: null } : await handForOnline();
  const seatCount = seatCountOfMode();
  closeMenu();
  show("loading");
  let room = null;
  try {
    room = await rooms.quickJoin({ labels: { Room: "Match", Mode: modeLabel() }, isListed: true, joinData: { seatCount } });
  } catch (error) {
    openMenu(error.message);
    return;
  }
  const isFull = () => room.players.length >= seatCount;
  if (isFull()) return openOnline(async () => room, { ...held, seatCount, controller, isFound: true });
  queue = { room, seatCount, ...held };
  drawQueue();
  room.on("players", () => {
    if (!queue || queue.room !== room) return;
    drawQueue();
    if (!isFull()) return;
    queue = null;
    queueBoard.hidden = true;
    showCall(seatCount === DOUBLES_SEAT_COUNT ? "Players found" : "Player found", "", "#f6dc8a", 1400);
    openOnline(async () => room, { ...held, seatCount, controller, isFound: true });
  });
  startWarmUp();
}

/** Who's come so far, while looking. */
function drawQueue() {
  if (!queue) return;
  queueBoard.hidden = false;
  document.getElementById("queue-line").textContent = `Looking for players · ${queue.room.players.length} of ${queue.seatCount}`;
}

function startWarmUp() {
  if (!queue) return;
  const me = { title: "You", color: PLAYERS[0].color, phoneSeatIndex: queue.phoneSeatIndex, hand: queue.hand, look: PLAYERS[0] };
  startGame([me, rivalSide()], queue.seatCount === DOUBLES_SEAT_COUNT ? partnerSides() : null, { isWarmUp: true });
}

/** Out of the queue: its room left, its board gone. */
function leaveQueue() {
  if (!queue) return;
  queue.room.leave();
  queue = null;
  queueBoard.hidden = true;
}

/** Names a seat's player as the room has them: "You" for this player, a waiting seat by its look. */
function seatTitle(seatIndex) {
  const playerId = onlineMatch?.game.seatIds()[seatIndex] ?? null;
  if (playerId === null) return null;
  if (playerId === onlineMatch.room.me.id) return "You";
  return onlineMatch.room.players.find((player) => player.id === playerId)?.name ?? PLAYERS[seatIndex].title;
}

/** Opens the game in the room joinRoom answers, with this player's hand. */
async function openOnline(joinRoom, { phoneSeatIndex, hand, seatCount, controller = null, isFound = false }) {
  closeMenu();
  show("loading");
  let room = null;
  let game = null;
  try {
    room = await joinRoom();
    game = await openOnlineGame({ room, seatCount, hand: controller ?? controllerOf({ phoneSeatIndex, hand }), onRallyEvent: (kind, details) => onRallyEvent(kind, details), onTold: (told, mySeatIndex) => onOnlineTold(told, mySeatIndex) });
  } catch (error) {
    room?.leave();
    openMenu(error.message);
    return;
  }
  leaveQueue();
  matchNumber += 1;
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  // The rally's players in this game's order, each in their seat's look: this player first.
  const seatIds = game.seatIds();
  const players = [];
  seatIds.forEach((playerId, seatIndex) => {
    const isMine = playerId === room.me.id;
    players[game.localIndexOf(seatIndex)] = { title: PLAYERS[seatIndex].title, color: PLAYERS[seatIndex].color, phoneSeatIndex: isMine ? phoneSeatIndex : null, hand: isMine ? hand : null, look: PLAYERS[seatIndex], seatIndex };
  });
  const teams = game.isDoubles ? [0, 1].map((sideIndex) => ({ title: "", color: players[sideIndex].color, phoneSeatIndex: sideIndex === 0 ? phoneSeatIndex : null, hand: sideIndex === 0 ? hand : null })) : players;
  onlineMatch = { room, game, isFound, wornIds: [], shownPointNumber: 0, isResultShown: false };
  match = { sides: teams, players, isDoubles: game.isDoubles, rally: game.rally, rallyWinners: [], firstServerSide: 0 };
  nameOnlinePlayers();
  await stadium.showMatch(game.rally, players.map((player) => player.look), "near", players.map((player, index) => (index === 0 ? () => hand?.lastPlayer ?? null : () => null)), { canBendTime: false });
  await wearAvatars();
  makeMenus(room);
  show(null);
  drawBoard();
  board.hidden = false;
  drawRoomBoard();
  room.on("players", () => {
    drawRoomBoard();
    wearAvatars();
  });
  game.ready();
}

/** Everyone online as their own Zaisma avatar; an empty seat waits in its seat's look. */
async function wearAvatars() {
  if (!onlineMatch) return;
  const { room, game, wornIds } = onlineMatch;
  await Promise.all(match.players.map(async (player, index) => {
    const playerId = game.seatIds()[player.seatIndex];
    if (playerId === null || wornIds[index] === playerId) return;
    wornIds[index] = playerId;
    await stadium.wear(index, await avatarLook(player.look, playerId === room.me.id ? null : playerId));
  }));
}

/** Each player and team named as the room has them. */
function nameOnlinePlayers() {
  if (!onlineMatch) return;
  for (const player of match.players) player.title = seatTitle(player.seatIndex) ?? "Waiting";
  if (match.isDoubles) for (const sideIndex of [0, 1]) match.sides[sideIndex].title = sideIndex === 0 ? `You & ${match.players[2].title}` : `${match.players[1].title} & ${match.players[3].title}`;
}

/** Who's in the room, and its link while a seat is empty: two rows in doubles, a team each. */
function drawRoomBoard() {
  if (!onlineMatch) return;
  nameOnlinePlayers();
  const seatIds = onlineMatch.game.seatIds();
  const chipOf = (seatIndex) => {
    const chip = document.createElement("li");
    const title = seatTitle(seatIndex);
    if (title) {
      chip.style.setProperty("--player", PLAYERS[seatIndex].color);
      chip.textContent = title;
    } else {
      chip.className = "is-empty";
      chip.textContent = "Waiting";
    }
    return chip;
  };
  const mySeatIndex = onlineMatch.game.seatIndex();
  const myTeamIndex = Math.max(0, mySeatIndex) % 2;
  const teamSeats = (team) => seatIds.map((playerId, seatIndex) => seatIndex).filter((seatIndex) => seatIndex % 2 === team);
  const rows = [teamSeats(myTeamIndex), teamSeats(1 - myTeamIndex)];
  roomBoard.querySelector(".players").replaceChildren(...rows.map((seats, rowIndex) => {
    const row = document.createElement("li");
    row.className = "team";
    const named = document.createElement("span");
    named.textContent = rowIndex === 0 ? "Your side" : "Across the net";
    const chips = document.createElement("ul");
    chips.replaceChildren(...seats.map(chipOf));
    row.append(named, chips);
    return row;
  }));
  const isFull = seatIds.every((playerId) => playerId !== null);
  document.getElementById("room-title").textContent = onlineMatch.game.isDoubles ? "Doubles with friends" : "Play a friend";
  document.getElementById("room-line").textContent = isFull ? "" : "Send the link: friends join you on court, each on their own screen.";
  document.getElementById("room-invite").hidden = isFull || onlineMatch.isFound;
  roomBoard.hidden = isFull || !screens.result.hidden;
  drawBoard();
}

/** The judge's word on the game online, as this player sees it: the score, a new point, the end. */
function onOnlineTold(told, mySeatIndex) {
  if (!onlineMatch) return;
  const myTeamIndex = Math.max(0, mySeatIndex) % 2;
  const localSide = (side) => (side - myTeamIndex + 2) % 2;
  match.rallyWinners = told.rallyWinnerSides.map(localSide);
  match.firstServerSide = localSide(0);
  drawRoomBoard();
  if (told.isPointOn && told.pointNumber !== onlineMatch.shownPointNumber) {
    onlineMatch.shownPointNumber = told.pointNumber;
    onlineMatch.isResultShown = false;
    show(null);
    const scored = scoreNow();
    const server = match.players[onlineMatch.game.localIndexOf(told.serverSeatIndex)];
    const isMine = server === match.players[0];
    showCall(scored.call, isMine ? "Your serve" : `${server.title} to serve`, "#f3ead6", 1100);
    hint.textContent = isMine ? serveHint(match.players[0]) : told.pointNumber <= HINTED_RALLY_COUNT ? rallyHint(match.players[0]) : "";
  }
  if (told.isMatchOver && !onlineMatch.isResultShown) {
    onlineMatch.isResultShown = true;
    finishGame();
  }
}

function leaveOnline() {
  if (!onlineMatch) return;
  onlineMatch.game.stop();
  onlineMatch.room.leave();
  onlineMatch = null;
  roomBoard.hidden = true;
  makeMenus(null);
}

function rivalSide() {
  const look = RIVAL_LOOKS[levelName];
  return { title: look.title, color: look.color, phoneSeatIndex: null, hand: null, look };
}

/** In doubles, your computer partner and the rival's: [near's, far's]. */
function partnerSides() {
  const rivalPartner = RIVAL_PARTNER_LOOKS[levelName];
  return [
    { title: PARTNER_LOOK.title, color: PARTNER_LOOK.color, phoneSeatIndex: null, hand: null, look: PARTNER_LOOK },
    { title: rivalPartner.title, color: rivalPartner.color, phoneSeatIndex: null, hand: null, look: rivalPartner },
  ];
}

let pointerHand = null;
/** Whether a phone can be the paddle here: on Zaisma, where its phone link is. */
let hasPhones = false;
function playWithPointer() {
  pointerHand ??= createPointerHand(mount);
  startGame([{ title: "You", color: PLAYERS[0].color, phoneSeatIndex: null, hand: pointerHand, look: PLAYERS[0] }, rivalSide()], modeName === "doubles" ? partnerSides() : null);
}

function playWithPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_PHONE_COUNT);
  const humans = seats.map((seat, seatNumber) => ({ title: PLAYERS[seatNumber].title, color: PLAYERS[seatNumber].color, phoneSeatIndex: seat.seat_index, hand: createPhoneHand(), look: PLAYERS[seatNumber] }));
  startGame(humans.length === 1 ? [humans[0], rivalSide()] : humans, modeName === "doubles" ? partnerSides() : null);
}

/** Singles or doubles, on the Play board. */
function drawModes(container) {
  container.replaceChildren(...[["singles", "Singles"], ["doubles", "Doubles"]].map(([name, title]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = title;
    button.className = name === modeName ? "is-chosen" : "";
    button.onclick = () => {
      modeName = name;
      if (menu.hidden) drawModes(container);
      else drawMenu();
    };
    return button;
  }));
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
      for (const id of ["menu-levels", "lineup-levels"]) drawLevels(document.getElementById(id));
      if (!lineup.hidden) drawLineup();
    };
    return button;
  }));
}

/** The lineup before a game: each phone that's joined, the code to scan for another, and the way to start. */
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
  closeMenu();
  lineup.hidden = false;
  board.hidden = true;
  hint.textContent = "";
  window.zaismaPhoneLink?.showPointer?.();
  clearInterval(lineupTimerNumber);
  drawLevels(document.getElementById("lineup-levels"));
  drawLineup();
  lineupTimerNumber = setInterval(drawLineup, 400);
}

function again() {
  if (onlineMatch) {
    show(null);
    onlineMatch.game.ready();
    hint.textContent = match.isDoubles ? "Waiting for the others" : `Waiting for ${match.players[1].title}`;
    return;
  }
  const fresh = (entry) => (entry.hand?.kind === "phone" ? { ...entry, hand: createPhoneHand() } : entry);
  const { sides, partners } = match.entry;
  startGame(sides.map(fresh), partners ? partners.map(fresh) : null);
}

/** The Play board over the title: singles or doubles, then the club's computer players or online. message says why it's back. */
function openMenu(message = "") {
  show("title");
  screens.title.classList.add("is-under");
  menu.hidden = false;
  drawMenu();
  document.getElementById("menu-line").textContent = message;
  document.getElementById("menu-line").hidden = !message;
  window.zaismaPhoneLink?.showPointer?.();
}

function closeMenu() {
  menu.hidden = true;
  screens.title.classList.remove("is-under");
}

/** What the Play board offers for the mode chosen. */
function drawMenu() {
  drawModes(document.getElementById("menu-modes"));
  drawLevels(document.getElementById("menu-levels"));
  const isOnline = Boolean(window.Zaisma?.joinRoom);
  document.getElementById("menu-online").hidden = !isOnline;
  document.getElementById("menu-find").hidden = !rooms?.quickJoin;
  document.getElementById("menu-friend").textContent = modeName === "doubles" ? "Play friends" : "Play a friend";
}

/** Back to the title: no game, nobody online. */
function openTitle() {
  leaveQueue();
  leaveOnline();
  matchNumber += 1;
  gameMenu.settings.set({ menuButtonEnabled: false });
  closeMenu();
  lineup.hidden = true;
  clearInterval(lineupTimerNumber);
  board.hidden = true;
  hint.textContent = "";
  show("title");
}

try {
  stadium = await startStadium({
    mount,
    onFrame: (deltaSec, camera) => {
      sound.update(deltaSec, camera);
      // Online, each other player's name over their head.
      if (social && onlineMatch) {
        social.tags.update(threeTagView(camera, (playerId) => {
          const seatIndex = onlineMatch.game.seatIds().indexOf(playerId);
          return seatIndex === -1 || playerId === onlineMatch.room.me.id ? null : stadium.headOf(onlineMatch.game.localIndexOf(seatIndex));
        }, { headHeightM: 0.32 }));
      }
    },
  });
  makeMenus(null);
  for (const look of [await avatarLook(PLAYERS[0]), RIVAL_LOOKS[levelName]]) await stadium.dress(look);
  await stadium.whenSmooth();
  // On Zaisma a phone link is there; anywhere else the mouse plays (?lineup=1 shows the lineup there, for its look).
  hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Your phone is the paddle: hold it by the bottom, the screen as its face." : isTouch ? "Your finger is the paddle." : "Your mouse is the paddle.";
  show("title");
  document.getElementById("start").onclick = () => openMenu();
  document.getElementById("settings-open").onclick = () => gameMenu.open("settings");
  document.getElementById("menu-back").onclick = closeMenu;
  document.getElementById("menu-solo").onclick = () => (hasPhones ? setUpTrackedPaddle() : playWithPointer());
  document.getElementById("menu-find").onclick = () => findMatch().catch((error) => openMenu(error.message));
  document.getElementById("menu-friend").onclick = () => playFriends().catch((error) => openMenu(error.message));
  document.getElementById("queue-cancel").onclick = openTitle;
  document.getElementById("lineup-go").onclick = playWithPhones;
  document.getElementById("lineup-pointer").onclick = playWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => {
    if (hasPhones && !onlineMatch) {
      leaveOnline();
      openLineup();
    } else {
      openTitle();
      openMenu();
    }
  };
  document.getElementById("room-invite").onclick = () => onlineMatch && window.Zaisma.invite?.(onlineMatch.room);
  document.getElementById("room-back").onclick = openTitle;
  // A friend's link: straight into their room, singles or doubles as it plays.
  if (rooms?.linkedRoomCode) {
    document.getElementById("title-line").textContent = "Your friends are waiting for you on court.";
    document.getElementById("start").textContent = "Join them";
    document.getElementById("start").onclick = () => joinLinkedGame().catch((error) => openMenu(error.message));
  }
  window.__pickleball = { match: () => match, stadium: () => stadium, sound: () => sound, playWithPointer, onlineMatch: () => onlineMatch, playFriends, findMatch, joinLinkedGame, openMenu, setMode: (name) => (modeName = name) };
} catch (error) {
  show("loading");
  const said = document.createElement("p");
  said.className = "error";
  said.textContent = error.message;
  screens.loading.replaceChildren(said);
  throw error;
}
