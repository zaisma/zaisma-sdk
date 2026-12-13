// Pickleball on Zaisma: a phone that is the paddle plays a rival across the net, two phones play each other on one
// screen, or a friend plays from their own screen, joined from a link. Without a phone the mouse or a finger holds the
// paddle. The game is drawn by play.js and played by rally.js; a friend's game is online-game.js's, judged by
// online.js; the score is rules.js's; who holds which phone is hands.js's; the look is look/.
import { startStadium } from "./play.js";
import { RIVAL_LEVELS, createRally } from "./rally.js";
import { scoreGame } from "./rules.js";
import { createPhoneHand, createPointerHand, listenToPhones } from "./hands.js";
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
 * One player: Zaisma's own window joins the phone and has the camera track it as the paddle, from the player's press.
 * Ready, the game starts; closed (no camera, or the player chose otherwise), the lineup plays the phones alone, one or two.
 */
async function setUpTrackedPaddle() {
  if (!motion?.setUp) return openLineup();
  const { setup_status } = await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  if (setup_status === "ready" && phones.seats().length) playWithPhones();
  else openLineup();
}
const phones = listenToPhones();
const sound = createSound();
const isTouch = matchMedia("(pointer: coarse)").matches;

let levelName = RIVAL_LEVELS[query.get("rival")] ? query.get("rival") : "club";
/** The game on: each side's { title, color, phoneSeatIndex, hand } (hand null for the rival), its rallies' winners, and who served first. */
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
  timingTimer = setTimeout(() => timingLine.classList.remove("shown"), 1000);
}

function drawBoard() {
  const scored = scoreGame(match.rallyWinners, match.firstServerSide);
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

function serveHint(side) {
  if (!side.hand) return "";
  if (side.hand.kind === "phone") return "Hold your thumb on the big button to drop the ball in front of your paddle, then swing forward through it.";
  return isTouch ? "Tap to drop the ball, then sweep up from the bottom through it." : "Click to drop the ball, then sweep the mouse up from the bottom through it.";
}

function rallyHint(side) {
  if (side.hand?.kind === "phone") return "Swing your paddle through the ball. Its face aims the shot.";
  if (side.hand) return isTouch ? "Your finger is your paddle: sweep it across through the ball." : "The mouse is your paddle: sweep it across through the ball.";
  return "";
}

/** What the rally heard: the sounds, the phone's buzz, the calls, and how a miss was missed. */
function onRallyEvent(kind, details) {
  stadium.onRallyEvent(kind, details);
  const side = details.side !== undefined ? match.sides[details.side] : null;
  if (kind === "hit") {
    sound.strike(details.paceMPerSec);
    if (side && side.phoneSeatIndex !== null) phones.buzz(side.phoneSeatIndex, 60, Math.min(100, 45 + details.paceMPerSec * 3));
    sound.hush(false);
  }
  if (kind === "bounce") sound.bounce();
  if (kind === "net") sound.net(details.isClip);
  if (kind === "drop") sound.hush(true);
  if (kind === "swing" && side?.hand && !details.isHit) {
    sound.whoosh();
    if (match.sides.filter((each) => each.hand).length === 1) {
      const said = { early: "Too early", late: "Too late", off_face: "Off the paddle", no_swing: "Swing through it" }[details.reason];
      if (said) showTiming(said, "#ff9d8a");
    }
  }
  if (kind === "call") {
    const isBig = details.call === "Winner" || details.call === "Ace";
    const color = isBig ? "#e8f04a" : "#ff8a7a";
    showCall(details.call, "", color, 1300);
    sound.cheer(isBig ? 100 : 45);
  }
}

/** Plays the game rally by rally until someone wins it. */
async function playGame() {
  drawBoard();
  board.hidden = false;
  let rallyCount = 0;
  while (true) {
    const scored = scoreGame(match.rallyWinners, match.firstServerSide);
    if (scored.winnerSide !== null) break;
    const server = match.sides[scored.serverSide];
    showCall(scored.call, server.hand && match.sides.filter((each) => each.hand).length === 1 ? "Your serve" : `${server.title} to serve`, "#fff", 1100);
    hint.textContent = server.hand ? serveHint(server) : rallyCount < 4 ? rallyHint(match.sides.find((side) => side.hand) ?? server) : "";
    const outcome = await match.rally.playPoint({ serverSide: scored.serverSide, courtSide: scored.courtSide });
    match.rallyWinners.push(outcome.winnerSide);
    rallyCount += 1;
    hint.textContent = "";
    drawBoard();
    const after = scoreGame(match.rallyWinners, match.firstServerSide);
    if (after.winnerSide !== null) break;
    if (after.serverSide !== scored.serverSide) {
      showCall("Side out", `${match.sides[after.serverSide].title} serves`, "#fff", 1100);
      await wait(1000);
    } else await wait(500);
  }
  finishGame();
}

function finishGame() {
  hint.textContent = "";
  const scored = scoreGame(match.rallyWinners, match.firstServerSide);
  const winner = match.sides[scored.winnerSide];
  const humans = match.sides.filter((side) => side.hand);
  document.getElementById("result-title").textContent = humans.length === 1 ? (winner.hand ? "You win" : `${winner.title} wins`) : `${winner.title} wins`;
  document.getElementById("result-line").textContent = `${scored.scores[scored.winnerSide]}–${scored.scores[1 - scored.winnerSide]}`;
  sound.cheer(100);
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

/** Starts a game: sides is two { title, color, phoneSeatIndex, hand, look } where hand is null for the rival. */
async function startGame(sides) {
  leaveFriend();
  show(null);
  clearInterval(lineupTimer);
  lineup.hidden = true;
  if (sides.some((side) => side.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  const controllers = sides.map((side) => (side.hand ? controllerOf(side) : { kind: "rival", level: levelName }));
  const rally = createRally({ sides: controllers, onEvent: (kind, details) => onRallyEvent(kind, details) });
  match = { sides, rally, rallyWinners: [], firstServerSide: 0 };
  await stadium.showMatch(rally, sides.map((side) => side.look), sides.every((side) => side.hand) ? "tv" : "near");
  playGame();
}

/** A friend's game: the room, this player's side of it, and the friend's name as the room has it. */
let friend = null;

/**
 * This player's hand for a friend's game: with a phone, Zaisma's window joins it and has the camera follow it, from the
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
  const { phoneSeatIndex, hand } = await handForFriend();
  show("loading");
  try {
    const room = await window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Friend" } });
    await openFriendGame(room, { phoneSeatIndex, hand, controller });
  } catch (error) {
    show("title");
    document.getElementById("title-line").textContent = error.message;
  }
}

/** Joins the friend's game this page's link names. */
async function joinLinkedGame({ controller = null } = {}) {
  const { phoneSeatIndex, hand } = await handForFriend();
  show("loading");
  try {
    const room = await window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode });
    await openFriendGame(room, { phoneSeatIndex, hand, controller });
  } catch (error) {
    show("title");
    document.getElementById("title-line").textContent = error.message;
  }
}

async function openFriendGame(room, { phoneSeatIndex, hand, controller = null }) {
  clearInterval(lineupTimer);
  lineup.hidden = true;
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  const me = { title: "You", color: PLAYERS[0].color, phoneSeatIndex, hand, look: PLAYERS[0] };
  const them = { title: "Your friend", color: PLAYERS[1].color, phoneSeatIndex: null, hand: null, look: PLAYERS[1] };
  const online = openOnlineGame({ room, hand: controller ?? controllerOf(me), onRallyEvent: (kind, details) => onRallyEvent(kind, details), onTold: (told, mySeatIndex) => onFriendTold(told, mySeatIndex) });
  friend = { room, online, shownPointNumber: 0, isResultShown: false };
  match = { sides: [me, them], rally: online.rally, rallyWinners: [], firstServerSide: 0 };
  await stadium.showMatch(online.rally, [me.look, them.look], "near");
  show(null);
  drawBoard();
  board.hidden = false;
  drawFriendPanel();
  room.on("players", drawFriendPanel);
  online.ready();
}

/** Who's in the friend's game, and the link while a seat is empty. */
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

/** The judge's word on the friend's game, as this player sees it: the score, a new point, the end. */
function onFriendTold(told, mySeatIndex) {
  if (!friend) return;
  const localSide = (seatIndex) => (mySeatIndex === 1 ? 1 - seatIndex : seatIndex);
  match.rallyWinners = told.rallyWinnerSeats.map(localSide);
  match.firstServerSide = localSide(0);
  drawFriendPanel();
  drawBoard();
  if (told.isPointOn && told.pointNumber !== friend.shownPointNumber) {
    friend.shownPointNumber = told.pointNumber;
    friend.isResultShown = false;
    show(null);
    const scored = scoreGame(match.rallyWinners, match.firstServerSide);
    const isMine = localSide(told.serverSeatIndex) === 0;
    showCall(scored.call, isMine ? "Your serve" : `${match.sides[1].title} to serve`, "#fff", 1100);
    hint.textContent = isMine ? serveHint(match.sides[0]) : told.pointNumber < 5 ? rallyHint(match.sides[0]) : "";
  }
  if (told.isMatchOver && !friend.isResultShown) {
    friend.isResultShown = true;
    finishGame();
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
/** Whether a phone can be the paddle here: on Zaisma, where its phone link is. */
let hasPhones = false;
function playWithPointer() {
  pointerHand ??= createPointerHand(mount);
  startGame([{ title: "You", color: PLAYERS[0].color, phoneSeatIndex: null, hand: pointerHand, look: PLAYERS[0] }, rivalSide()]);
}

function playWithPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_PHONE_COUNT);
  const humans = seats.map((seat, seatNumber) => ({ title: PLAYERS[seatNumber].title, color: PLAYERS[seatNumber].color, phoneSeatIndex: seat.seat_index, hand: createPhoneHand(), look: PLAYERS[seatNumber] }));
  startGame(humans.length === 1 ? [humans[0], rivalSide()] : humans);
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
  startGame(match.sides.map((side) => (side.hand ? { ...side, hand: side.hand.kind === "phone" ? createPhoneHand() : side.hand } : rivalSide())));
}

try {
  stadium = await startStadium({ mount });
  for (const look of [PLAYERS[0], RIVAL_LOOKS[levelName]]) await stadium.dress(look);
  await stadium.whenSmooth();
  // On Zaisma a phone link is there; anywhere else the mouse plays (?lineup=1 shows the lineup there, for its look).
  hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Your phone is the paddle: hold it by the bottom, the screen as its face, and swing it through the ball." : isTouch ? "Your finger is the paddle: sweep it through the ball." : "The mouse is your paddle: sweep it through the ball.";
  const titleLevels = document.getElementById("title-levels");
  titleLevels.hidden = hasPhones;
  drawLevels(titleLevels);
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? setUpTrackedPaddle() : playWithPointer());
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
  // A friend's game: from a room of this player's own, or straight into the one a friend's link names.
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
    document.getElementById("start").onclick = () => joinLinkedGame();
  }
  window.__pickleball = { match: () => match, stadium: () => stadium, playWithPointer, friend: () => friend, playFriend, joinLinkedGame };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
