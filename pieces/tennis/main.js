// Tennis on Zaisma: a phone held like the racket's grip plays a rival across the net, two phones play each other on
// one screen, or a friend plays from their own screen, joined from a link. Without a phone the mouse or a finger plays.
// The match is drawn by play.js and played by rally.js; a friend's match is online-game.js's, judged by online.js; the
// score is rules.js's; who holds which phone is swing.js's; the look is look/.
import { startStadium } from "./play.js";
import { RIVAL_LEVELS, createRally } from "./rally.js";
import { advantageSide, scoreMatch } from "./rules.js";
import { createPhoneHand, createPointerHand, createRivalArm, listenToPhones } from "./swing.js";
import { PLAYERS, RIVAL_LOOKS } from "./look/players.js";
import { createSound } from "./sound.js";
import { openOnlineGame } from "./online-game.js";

const MAXIMUM_PHONE_COUNT = 2;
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
const friendPanel = document.getElementById("friend");
const rooms = window.Zaisma?.rooms ?? null;
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_PHONE_COUNT, camera_enabled: false });

/**
 * One player: Zaisma's own window joins the phone and has the camera track it, so a swing is the arm's and not only the
 * wrist's (swing.js), from the player's press. Ready, the match starts; closed (no camera, or the player chose
 * otherwise), the lineup plays the phones alone, one or two.
 */
async function setUpTrackedRacket() {
  if (!motion?.setUp) return openLineup();
  const { setup_status } = await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  if (setup_status === "ready" && phones.seats().length) playWithPhones();
  else openLineup();
}
const phones = listenToPhones();
const sound = createSound();
const isTouch = matchMedia("(pointer: coarse)").matches;

let levelName = RIVAL_LEVELS[query.get("rival")] ? query.get("rival") : "club";
/** The match on: each side's { title, color, phoneSeatIndex, hand } (hand null for the rival), and its points. */
let match = null;
let stadium = null;

let callTimer = 0;
function showCall(text, smallText = "", color = "#fff", durationMs = 1500) {
  callLine.replaceChildren(text);
  if (smallText) {
    const small = document.createElement("small");
    small.textContent = smallText;
    callLine.append(small);
  }
  callLine.style.color = color;
  callLine.classList.add("shown");
  clearTimeout(callTimer);
  callTimer = setTimeout(() => callLine.classList.remove("shown"), durationMs);
}

let timingTimer = 0;
function showTiming(text, color) {
  timingLine.textContent = text;
  timingLine.style.color = color;
  timingLine.classList.add("shown");
  clearTimeout(timingTimer);
  timingTimer = setTimeout(() => timingLine.classList.remove("shown"), 900);
}

/** The point's score for each side as the board shows it: 0, 15, 30, 40, AD, or the tiebreak's count. */
function pointLabels(scored) {
  if (scored.isTiebreak) return scored.points.map(String);
  const advantage = advantageSide(scored);
  const [near, far] = scored.points;
  if (near >= 3 && far >= 3) return [0, 1].map((side) => (advantage === null ? "40" : advantage === side ? "AD" : ""));
  return scored.points.map((count) => ["0", "15", "30", "40"][Math.min(3, count)]);
}

function drawBoard() {
  const scored = scoreMatch(match.points);
  const labels = pointLabels(scored);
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
    points.className = "points";
    points.textContent = scored.winnerSide === null ? labels[sideIndex] : "";
    return [who, games, points];
  }));
}

function serveHint(side) {
  if (!side.hand) return "";
  if (side.hand.kind === "phone") return "Hold your thumb on the big button to toss. Swing up and over as it comes down.";
  return isTouch ? "Tap to toss, then swipe across as it comes down." : "Click or press Space to toss, then swipe across (or Space) as it comes down.";
}

function rallyHint(side) {
  if (side.hand?.kind === "phone") return "Swing as the ball comes to you. Early pulls it across, late pushes it wide.";
  if (side.hand) return isTouch ? "Swipe across as the ball comes: right to left for a forehand." : "Swipe across as the ball comes, right to left for a forehand, or press Space.";
  return "";
}

/** What the rally heard: the sounds, the phone's buzz, the board's calls and how a swing was timed. */
function onRallyEvent(kind, details) {
  stadium.onRallyEvent(kind, details);
  const side = details.side !== undefined ? match.sides[details.side] : null;
  if (kind === "hit") {
    sound.strike(details.paceMPerSec);
    if (side?.phoneSeatIndex !== null && side?.phoneSeatIndex !== undefined) phones.buzz(side.phoneSeatIndex, 70, Math.min(100, 40 + details.paceMPerSec * 2));
    sound.hush(false);
  }
  if (kind === "bounce") sound.bounce();
  if (kind === "net") sound.net(details.isClip);
  if (kind === "toss") sound.hush(true);
  if (kind === "swing" && side?.hand && match.sides.filter((each) => each.hand).length === 1) {
    if (details.isHit) {
      const timing = details.timingShare;
      if (Math.abs(timing) < 0.3) showTiming("On time", "#8ff0a0");
      else showTiming(timing < 0 ? "Early" : "Late", "#ffd66b");
    } else if (details.reason === "early") showTiming("Too early", "#ff9d8a");
    else if (details.reason === "late") showTiming("Too late", "#ff9d8a");
    else if (details.reason === "far") showTiming("Out of reach", "#ff9d8a");
  }
  if (kind === "call") {
    const isBig = details.call === "Winner" || details.call === "Ace";
    const color = details.isFault || details.call === "Out" || details.call === "Net" || details.call === "Double fault" ? "#ff8a7a" : isBig ? "#d9f23a" : "#fff";
    showCall(details.call, "", color, 1300);
    if (details.winnerSide !== null && details.winnerSide !== undefined) sound.cheer(isBig ? 100 : 50);
  }
}

/** Plays the match point by point until someone wins it. */
async function playMatch() {
  drawBoard();
  board.hidden = false;
  let pointCount = 0;
  while (true) {
    const scored = scoreMatch(match.points);
    if (scored.winnerSide !== null) break;
    const server = match.sides[scored.serverSide];
    let isSecondServe = false;
    let outcome = null;
    while (!outcome) {
      hint.textContent = server.hand ? serveHint(server) : pointCount < 3 ? rallyHint(match.sides.find((side) => side.hand) ?? server) : "";
      const answer = await match.rally.playPoint({ serverSide: scored.serverSide, courtSide: scored.courtSide, isSecondServe });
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
    drawBoard();
    const after = scoreMatch(match.points);
    if (after.winnerSide === null) {
      const isGameWon = after.games[0] + after.games[1] !== scored.games[0] + scored.games[1];
      if (isGameWon) {
        const winner = match.sides[outcome.winnerSide];
        showCall(`Game, ${winner.title}`, `${after.games[0]}–${after.games[1]}${after.isTiebreak ? " · Tiebreak" : ""}`, winner.color, 1700);
        if (winner.phoneSeatIndex !== null) phones.buzz(winner.phoneSeatIndex, 260, 80);
        await wait(1500);
      } else {
        const advantage = advantageSide(after);
        const call = advantage !== null ? `Advantage ${match.sides[advantage].title}` : after.call;
        showCall(call, "", "#fff", 1100);
        await wait(900);
      }
    }
  }
  finishMatch();
}

function finishMatch() {
  hint.textContent = "";
  const scored = scoreMatch(match.points);
  const winner = match.sides[scored.winnerSide];
  const humans = match.sides.filter((side) => side.hand);
  const isYouAlone = humans.length === 1;
  document.getElementById("result-title").textContent = isYouAlone ? (winner.hand ? "You win" : `${winner.title} wins`) : `${winner.title} wins`;
  document.getElementById("result-line").textContent = `${scored.games[0]}–${scored.games[1]}${scored.isTiebreak ? " in a tiebreak" : ""}`;
  sound.cheer(100);
  if (winner.phoneSeatIndex !== null) phones.buzz(winner.phoneSeatIndex, 500, 100);
  window.zaismaPhoneLink?.showPointer?.();
  show("result");
}

/** A player's side as the rally takes it: their hand's reading each frame, from their phone or the mouse. */
function controllerOf(side) {
  return {
    kind: "hand",
    read: (deltaSec) => {
      const player = side.phoneSeatIndex === null ? null : (motion?.players({ lead_ms: 40 }) ?? []).find((each) => each.seat_index === side.phoneSeatIndex) ?? null;
      const heldButtons = side.phoneSeatIndex === null ? [] : phones.heldButtons(side.phoneSeatIndex);
      return side.hand.read(player, heldButtons, deltaSec);
    },
  };
}

/** Starts a match: sides is two { title, color, phoneSeatIndex, hand, look } where hand is null for the rival. */
async function startMatch(sides) {
  leaveFriend();
  show(null);
  clearInterval(lineupTimer);
  lineup.hidden = true;
  if (sides.some((side) => side.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  const controllers = sides.map((side) => (side.hand ? controllerOf(side) : { kind: "rival", level: levelName, arm: createRivalArm() }));
  const rally = createRally({ sides: controllers, onEvent: (kind, details) => onRallyEvent(kind, details) });
  match = { sides, rally, points: [] };
  await stadium.showMatch(rally, sides.map((side) => side.look), sides.every((side) => side.hand) ? "tv" : "near");
  playMatch();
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
  pointerHand ??= createPointerHand(mount);
  return { phoneSeatIndex: null, hand: pointerHand };
}

/**
 * Makes a room of this player's own and plays whoever comes from its link. A test may give the controller that plays
 * this side in place of the player's hand (a rival's, to play itself).
 */
async function playFriend({ controller = null } = {}) {
  await openFriendMatch(() => window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Friend" } }), controller);
}

/** Joins the friend's match this page's link names. */
async function joinLinkedMatch({ controller = null } = {}) {
  await openFriendMatch(() => window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode }), controller);
}

async function openFriendMatch(joinRoom, controller) {
  const { phoneSeatIndex, hand } = await handForFriend();
  show("loading");
  let room = null;
  try {
    room = await joinRoom();
  } catch (error) {
    show("title");
    document.getElementById("title-line").textContent = error.message;
    return;
  }
  clearInterval(lineupTimer);
  lineup.hidden = true;
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  const me = { title: "You", color: PLAYERS[0].color, phoneSeatIndex, hand, look: PLAYERS[0] };
  const them = { title: "Your friend", color: PLAYERS[1].color, phoneSeatIndex: null, hand: null, look: PLAYERS[1] };
  const online = openOnlineGame({ room, hand: controller ?? controllerOf(me), onRallyEvent: (kind, details) => onRallyEvent(kind, details), onTold: (told, mySeatIndex) => onFriendTold(told, mySeatIndex) });
  friend = { room, online, shownPointNumber: 0, shownPointCount: 0, isResultShown: false };
  match = { sides: [me, them], rally: online.rally, points: [] };
  await stadium.showMatch(online.rally, [me.look, them.look], "near");
  show(null);
  drawBoard();
  board.hidden = false;
  drawFriendPanel();
  room.on("players", drawFriendPanel);
  online.ready();
}

/** Who's in the friend's match, and the link while a seat is empty. */
function drawFriendPanel() {
  if (!friend) return;
  const otherId = friend.online.otherId() ?? friend.room.players.find((player) => player.id !== friend.room.me.id)?.id ?? null;
  const otherName = friend.room.players.find((player) => player.id === otherId)?.name ?? null;
  match.sides[1].title = otherName ?? "Your friend";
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
  document.getElementById("friend-line").textContent = otherName ? "" : "Send your friend the link: they join you across the net, on their own screen.";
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
    hint.textContent = isMine ? serveHint(match.sides[0]) : match.points.length < 3 ? rallyHint(match.sides[0]) : "";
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
  pointerHand ??= createPointerHand(mount);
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

let lineupTimer = 0;
function openLineup() {
  show(null);
  lineup.hidden = false;
  board.hidden = true;
  hint.textContent = "";
  window.zaismaPhoneLink?.showPointer?.();
  clearInterval(lineupTimer);
  drawLevels(document.getElementById("lineup-levels"));
  drawLineup();
  lineupTimer = setInterval(drawLineup, 400);
}

function again() {
  if (friend) {
    show(null);
    friend.online.ready();
    hint.textContent = `Waiting for ${match.sides[1].title}`;
    return;
  }
  startMatch(match.sides.map((side) => (side.hand ? { ...side, hand: side.hand.kind === "phone" ? createPhoneHand() : side.hand } : rivalSide())));
}

try {
  stadium = await startStadium({ mount });
  for (const look of [PLAYERS[0], RIVAL_LOOKS[levelName]]) await stadium.dress(look);
  await stadium.whenSmooth();
  // On Zaisma a phone link is there; anywhere else the mouse plays (?lineup=1 shows the lineup there, for its look).
  hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Hold your phone like a racket's grip, and swing." : isTouch ? "Swipe across to swing." : "Swipe the mouse across to swing.";
  const titleLevels = document.getElementById("title-levels");
  titleLevels.hidden = hasPhones;
  drawLevels(titleLevels);
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? setUpTrackedRacket() : playWithPointer());
  document.getElementById("lineup-go").onclick = playWithPhones;
  document.getElementById("lineup-pointer").onclick = playWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => {
    leaveFriend();
    if (hasPhones) openLineup();
    else {
      show("title");
      board.hidden = true;
    }
  };
  // A friend's match: from a room of this player's own, or straight into the one a friend's link names.
  const friendButton = document.getElementById("start-friend");
  friendButton.hidden = !window.Zaisma?.joinRoom;
  friendButton.onclick = () => playFriend();
  document.getElementById("friend-invite").onclick = () => friend && window.Zaisma.invite?.(friend.room);
  document.getElementById("friend-back").onclick = () => {
    leaveFriend();
    board.hidden = true;
    hint.textContent = "";
    show("title");
  };
  if (rooms?.linkedRoomCode) {
    document.getElementById("title-line").textContent = "Your friend is waiting for you on court.";
    titleLevels.hidden = true;
    friendButton.hidden = true;
    document.getElementById("start").textContent = "Join your friend";
    document.getElementById("start").onclick = () => joinLinkedMatch();
  }
  window.__tennis = { match: () => match, stadium: () => stadium, playWithPointer, friend: () => friend, playFriend, joinLinkedMatch };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
