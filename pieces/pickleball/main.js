// Pickleball on Zaisma: a phone that is the paddle plays a rival across the net, or two phones play each
// other on one screen. Without a phone the mouse or a finger holds the paddle. The game is drawn by play.js and played
// by rally.js; the score is rules.js's; who holds which phone is hands.js's; the look is look/.
import { startStadium } from "./play.js";
import { RIVAL_LEVELS, createRally } from "./rally.js";
import { scoreGame } from "./rules.js";
import { createPhoneHand, createPointerHand, listenToPhones } from "./hands.js";
import { PLAYERS, RIVAL_LOOKS } from "./look/players.js";
import { createSound } from "./sound.js";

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
  if (side.hand.kind === "phone") return "Press the big button to drop the ball in front of your paddle, then swing forward through it.";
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

/** Starts a game: sides is two { title, color, phoneSeatIndex, hand, look } where hand is null for the rival. */
async function startGame(sides) {
  show(null);
  clearInterval(lineupTimer);
  lineup.hidden = true;
  if (sides.some((side) => side.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  const controllers = sides.map((side) => {
    if (!side.hand) return { kind: "rival", level: levelName };
    return {
      kind: "hand",
      read: (deltaSec, isServing) => {
        const player = side.phoneSeatIndex === null ? null : (motion?.players({ lead_ms: 30 }) ?? []).find((each) => each.seat_index === side.phoneSeatIndex) ?? null;
        const heldButtons = side.phoneSeatIndex === null ? [] : phones.heldButtons(side.phoneSeatIndex);
        return side.hand.read(player, heldButtons, deltaSec, isServing);
      },
    };
  });
  const rally = createRally({ sides: controllers, onEvent: (kind, details) => onRallyEvent(kind, details) });
  match = { sides, rally, rallyWinners: [], firstServerSide: 0 };
  await stadium.showMatch(rally, sides.map((side) => side.look), sides.every((side) => side.hand) ? "tv" : "near");
  playGame();
}

function rivalSide() {
  const look = RIVAL_LOOKS[levelName];
  return { title: look.title, color: look.color, phoneSeatIndex: null, hand: null, look };
}

let pointerHand = null;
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
  startGame(match.sides.map((side) => (side.hand ? { ...side, hand: side.hand.kind === "phone" ? createPhoneHand() : side.hand } : rivalSide())));
}

try {
  stadium = await startStadium({ mount });
  for (const look of [PLAYERS[0], RIVAL_LOOKS[levelName]]) await stadium.dress(look);
  await stadium.whenSmooth();
  // On Zaisma a phone link is there; anywhere else the mouse plays (?lineup=1 shows the lineup there, for its look).
  const hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Your phone is the paddle: hold it by the bottom, the screen as its face, and swing it through the ball." : isTouch ? "Your finger is the paddle: sweep it through the ball." : "The mouse is your paddle: sweep it through the ball.";
  const titleLevels = document.getElementById("title-levels");
  titleLevels.hidden = hasPhones;
  drawLevels(titleLevels);
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? setUpTrackedPaddle() : playWithPointer());
  document.getElementById("lineup-go").onclick = playWithPhones;
  document.getElementById("lineup-pointer").onclick = playWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => (hasPhones ? openLineup() : (show("title"), (board.hidden = true)));
  window.__pickleball = { match: () => match, stadium: () => stadium, playWithPointer };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
