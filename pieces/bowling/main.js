// Bowling on Zaisma: each phone that joins is a bowler, up to four on one screen, taking turns through ten frames.
// Without a phone the mouse or a finger bowls. The lane and the throw are play.js's; the rules are rules.js's; who
// holds which phone is throw.js's; the look is look/.
import { startAlley } from "./play.js";
import { FRAME_COUNT, PIN_COUNT, callOf, nextThrow, scoreFrames } from "./rules.js";
import { createPhoneHand, createPointerHand, listenToPhones } from "./throw.js";
import { BOWLERS } from "./look/bowlers.js";
import { createSound } from "./sound.js";

const MAXIMUM_BOWLER_COUNT = 4;
const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
};
const hint = document.getElementById("hint");
const banner = document.getElementById("banner");
const board = document.getElementById("board");
const lineup = document.getElementById("lineup");
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_BOWLER_COUNT, camera_enabled: false });
const phones = listenToPhones();
const sound = createSound();
const isTouch = matchMedia("(pointer: coarse)").matches;

let bannerTimer = 0;
function showBanner(text, color = "#fff", durationMs = 1600) {
  banner.textContent = text;
  banner.style.color = color;
  banner.classList.add("shown");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.remove("shown"), durationMs);
}

/** The bowlers of this game: { seatNumber, title, phoneSeatIndex, hand, throws }. */
let bowlers = [];

/** A bowler's reading of their hand this frame (throw.js), from their phone's motion and buttons, or the mouse. */
function readerFor(bowler) {
  return (deltaSec, isAiming) => {
    const player = bowler.phoneSeatIndex === null ? null : (motion?.players({ lead_ms: 16 }) ?? []).find((each) => each.seat_index === bowler.phoneSeatIndex) ?? null;
    const heldButtons = bowler.phoneSeatIndex === null ? [] : phones.heldButtons(bowler.phoneSeatIndex);
    return bowler.hand.read(player, heldButtons, deltaSec, isAiming);
  };
}

function drawBoard(nowBowler = null) {
  board.replaceChildren(...bowlers.map((bowler) => {
    const scored = scoreFrames(bowler.throws);
    const row = document.createElement("div");
    row.className = "row" + (bowler === nowBowler ? " is-now" : "");
    row.style.setProperty("--bowler", BOWLERS[bowler.seatNumber].color);
    const name = document.createElement("div");
    name.className = "who";
    name.textContent = bowler.title;
    row.append(name);
    const upNext = nextThrow(bowler.throws);
    scored.frames.forEach((frame, frameIndex) => {
      const cell = document.createElement("div");
      cell.className = "frame" + (bowler === nowBowler && upNext?.frameIndex === frameIndex ? " is-up" : "") + (frameIndex === FRAME_COUNT - 1 ? " last" : "");
      const marks = document.createElement("div");
      marks.className = "marks";
      const boxCount = frameIndex === FRAME_COUNT - 1 ? 3 : 2;
      for (let boxIndex = 0; boxIndex < boxCount; boxIndex += 1) {
        const box = document.createElement("span");
        // A strike sits in the frame's second box, as on a paper sheet.
        const mark = frameIndex < FRAME_COUNT - 1 && frame.marks[0] === "X" ? (boxIndex === 1 ? "X" : "") : frame.marks[boxIndex] ?? "";
        box.textContent = mark;
        if (mark === "X" || mark === "/") box.className = "mark-big";
        marks.append(box);
      }
      const total = document.createElement("b");
      total.textContent = frame.total ?? "";
      cell.append(marks, total);
      row.append(cell);
    });
    const sum = document.createElement("div");
    sum.className = "sum";
    sum.textContent = scored.total;
    row.append(sum);
    return row;
  }));
}

/** The lineup before a game: each phone that's joined, the code to scan for another, and the way to start. */
function drawLineup() {
  const seats = phones.seats();
  const list = lineup.querySelector(".bowlers");
  list.replaceChildren(...seats.slice(0, MAXIMUM_BOWLER_COUNT).map((seat, seatNumber) => {
    const chip = document.createElement("li");
    chip.style.setProperty("--bowler", BOWLERS[seatNumber].color);
    chip.textContent = BOWLERS[seatNumber].title;
    return chip;
  }));
  const code = window.zaismaPhoneLink?.code() ?? null;
  const qr = lineup.querySelector(".qr");
  const codeLine = lineup.querySelector(".code-line");
  if (code?.qr_code_svg && qr.dataset.code !== code.phone_link_code) {
    qr.innerHTML = code.qr_code_svg;
    qr.dataset.code = code.phone_link_code;
  }
  qr.hidden = !code || seats.length >= MAXIMUM_BOWLER_COUNT;
  codeLine.textContent = seats.length >= MAXIMUM_BOWLER_COUNT ? "Four bowlers: the lane is full." : code ? `Scan with each phone that bowls, or open ${code.join_url.replace(/^https?:\/\//, "")}.` : "Add a phone from Zaisma's menu.";
  const go = document.getElementById("lineup-go");
  go.disabled = seats.length === 0;
  go.textContent = seats.length === 0 ? "Waiting for a phone" : seats.length === 1 ? "Bowl" : `Bowl, ${seats.length} of you`;
  phones.tellControls();
}

let alley = null;
let lineupTimer = 0;

function openLineup() {
  show(null);
  lineup.hidden = false;
  board.hidden = true;
  hint.textContent = "";
  window.zaismaPhoneLink?.showPointer?.();
  clearInterval(lineupTimer);
  drawLineup();
  lineupTimer = setInterval(drawLineup, 400);
}

function startGame(givenBowlers) {
  show(null);
  clearInterval(lineupTimer);
  lineup.hidden = true;
  bowlers = givenBowlers;
  if (bowlers.some((bowler) => bowler.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  board.hidden = false;
  playGame();
}

function aimLine(bowler) {
  if (bowler.hand.kind === "phone") return "Point to pick your spot, tip the phone to curve. Hold the big button to pick up the ball.";
  return isTouch ? "Slide to pick your spot. Then hold, pull back, and flick up to bowl." : "Move to pick your spot, Q and E to curve. Then press, pull back, and flick up to bowl.";
}

async function playGame() {
  for (const bowler of bowlers) await alley.dress(bowler.seatNumber);
  let frameIndex = 0;
  while (frameIndex < FRAME_COUNT) {
    for (const bowler of bowlers) {
      alley.setPins({ isFreshRack: true });
      let upNext = nextThrow(bowler.throws);
      if (bowlers.length > 1 || frameIndex === 0) showBanner(bowlers.length > 1 ? `${bowler.title}'s turn` : `Frame ${frameIndex + 1}`, BOWLERS[bowler.seatNumber].color, 1300);
      else showBanner(`Frame ${frameIndex + 1}`, "#fff", 1100);
      while (upNext && upNext.frameIndex === frameIndex) {
        drawBoard(bowler);
        const standingBeforeCount = upNext.standingPinCount;
        hint.textContent = aimLine(bowler);
        const { knockedCount } = await alley.throwOne({ seatNumber: bowler.seatNumber, read: readerFor(bowler), phoneSeatIndex: bowler.phoneSeatIndex }, (stageName) => {
          if (stageName === "approach") hint.textContent = bowler.hand.kind === "phone" ? "Swing back and through, and let go of the button." : "";
          if (stageName === "fumble") hint.textContent = "Swing your arm as you let go. " + aimLine(bowler);
          if (stageName === "rolling") hint.textContent = "";
        });
        bowler.throws.push(knockedCount);
        const call = callOf({ knockedCount, standingBeforeCount });
        const after = nextThrow(bowler.throws);
        if (call === "strike") {
          showBanner("Strike!", "#ffd66b", 1900);
          sound.chime("strike");
          if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 420, 100);
        } else if (call === "spare") {
          showBanner("Spare", "#8ff0d8", 1600);
          sound.chime("spare");
          if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 220, 70);
        } else if (knockedCount === 0) showBanner(alley.lane.ball()?.isInGutter ? "Gutter" : "Missed", "#c9c2b4", 1200);
        else showBanner(String(knockedCount), "#fff", 1000);
        drawBoard(bowler);
        await wait(call ? 1500 : 900);
        // The pins for the next throw in this frame: the ones left, or ten again in the tenth after a strike or spare.
        if (after && after.frameIndex === frameIndex) alley.setPins({ isFreshRack: after.standingPinCount === PIN_COUNT });
        upNext = after;
      }
    }
    frameIndex += 1;
  }
  finishGame();
}

function finishGame() {
  drawBoard(null);
  hint.textContent = "";
  const ranked = [...bowlers].sort((a, b) => scoreFrames(b.throws).total - scoreFrames(a.throws).total);
  const best = ranked[0];
  const bestTotal = scoreFrames(best.throws).total;
  const isTie = ranked.length > 1 && scoreFrames(ranked[1].throws).total === bestTotal;
  document.getElementById("result-title").textContent = bowlers.length === 1 ? `${bestTotal}` : isTie ? "A tie" : `${best.title} wins`;
  document.getElementById("result-line").textContent = bowlers.length === 1 ? (bestTotal >= 200 ? "A game to remember." : bestTotal >= 120 ? "A solid game." : "Ten frames down.") : ranked.map((bowler) => `${bowler.title} ${scoreFrames(bowler.throws).total}`).join("  ·  ");
  window.zaismaPhoneLink?.showPointer?.();
  show("result");
}

function again() {
  show(null);
  for (const bowler of bowlers) bowler.throws = [];
  if (bowlers.some((bowler) => bowler.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  playGame();
}

function bowlWithPointer() {
  startGame([{ seatNumber: 0, title: "You", phoneSeatIndex: null, hand: createPointerHand(mount), throws: [] }]);
}

function bowlWithPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_BOWLER_COUNT);
  startGame(seats.map((seat, seatNumber) => ({ seatNumber, title: BOWLERS[seatNumber].title, phoneSeatIndex: seat.seat_index, hand: createPhoneHand(), throws: [] })));
}

try {
  alley = await startAlley({
    mount,
    sound,
    onBuzz: (bowler, durationMs, strongPct) => {
      if (bowler.phoneSeatIndex !== null && bowler.phoneSeatIndex !== undefined) phones.buzz(bowler.phoneSeatIndex, durationMs, strongPct);
    },
  });
  await alley.whenSmooth();
  // On Zaisma a phone link is there; anywhere else the mouse bowls (?lineup=1 shows the lineup there, for its look).
  const hasPhones = Boolean(window.zaismaPhoneLink) || query.has("lineup");
  document.getElementById("title-line").textContent = hasPhones ? "Hold your phone like the ball. Swing it, and let go." : isTouch ? "Flick the ball down the lane." : "Bowl with the mouse: pull back and flick.";
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? openLineup() : bowlWithPointer());
  document.getElementById("lineup-go").onclick = bowlWithPhones;
  document.getElementById("lineup-pointer").onclick = bowlWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => (hasPhones ? openLineup() : again());
  window.__bowling = { alley: () => alley, bowlers: () => bowlers, bowlWithPointer };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
