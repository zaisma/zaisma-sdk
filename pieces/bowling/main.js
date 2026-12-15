// Bowling on Zaisma: each phone that joins is a bowler, up to four on one screen, taking turns through ten frames; or
// up to four friends, each on their own screen, take turns on one lane from a link. Without a phone the mouse or a
// finger bowls. The lane and the throw are play.js's; a friends' lane is online-game.js's, judged by online.js; the
// rules are rules.js's; who holds which phone is throw.js's; the look is look/.
import { startAlley } from "./play.js";
import { FRAME_COUNT, PIN_COUNT, callOf, nextThrow, scoreFrames } from "./rules.js";
import { createHouseHand, createPhoneHand, createPointerHand, listenToPhones } from "./throw.js";
import { BOWLERS, HOUSE_SEAT_NUMBERS, REGULARS, lookOf } from "./look/bowlers.js";
import { createSound } from "./sound.js";
import { openOnlineLane } from "./online-game.js";
import { CARTOON_DURATION_SEC, drawLaneMap, drawMonitor, drawStrip } from "./look/screens.js";
import { drawDots, textWidthPx } from "./look/pixel-font.js";

const MAXIMUM_BOWLER_COUNT = 4;
const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
let screenShown = null;
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
  if (screenName !== screenShown && screenName !== "loading") sound.ui("in");
  screenShown = screenName;
  if (screenName === "title" || screenName === "result") sound.music("title");
};
const hint = document.getElementById("hint");
const strip = document.getElementById("strip");
const others = document.getElementById("others");
const card = document.getElementById("card");
const laneMap = document.getElementById("lane-map");
const callCanvas = document.getElementById("call");
const turnShow = document.getElementById("turn");
const lineup = document.getElementById("lineup");
const friendPanel = document.getElementById("friend");
const rooms = window.Zaisma?.rooms ?? null;
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_BOWLER_COUNT });

/**
 * One bowler: Zaisma's own window joins the phone and has the camera track it, so a throw is the arm's and not only the
 * wrist's (throw.js), from the player's press. Either way the lineup follows, where more phones may join.
 */
let isTrackedSetUp = false;
async function setUpTrackedBall() {
  if (motion?.setUp && !isTrackedSetUp) await motion.setUp({ controls: ["tracked_tool", "camera"], maximum_person_count: 1 });
  isTrackedSetUp = true;
  openLineup();
}
const phones = listenToPhones();
const sound = createSound();
// Every key sounds as it's pressed, and ticks as the pointer finds it.
addEventListener("pointerdown", (event) => event.target.closest?.(".key") && sound.ui(event.target.closest(".key").id.endsWith("back") ? "back" : "press"));
addEventListener("pointerover", (event) => {
  const key = event.target.closest?.(".key");
  if (key && !key.contains(event.relatedTarget)) sound.ui("hover");
});

/**
 * The game's own menus answer a phone wherever it points: its Next (the trigger) lights the next key and its Select (the
 * big button) presses the lit one. Where Zaisma's pointer finds a key that key lights instead, and a press Zaisma's
 * pointer already made isn't made twice. Keys light only while a phone is joined, so the mouse sees the keys as ever.
 */
const MENU_KEYS = ".screen:not([hidden]) .key, #lineup:not([hidden]) .key, #friend:not([hidden]) .key";
/** How long Select waits to see whether Zaisma's pointer pressed a key with it, before pressing the lit one. */
const PHONE_SELECT_WAIT_MS = 140;
let litKey = null;
let phonePointerPressAtMs = -Infinity;
const openMenuKeys = () => [...document.querySelectorAll(MENU_KEYS)].filter((key) => !key.hidden && !key.disabled && key.getClientRects().length > 0);
function lightKey(key) {
  if (key === litKey) return;
  litKey?.classList.remove("is-lit");
  litKey = key;
  key?.classList.add("is-lit");
}
addEventListener("pointerover", (event) => {
  const key = event.zaismaPhoneSeatIndex === undefined ? null : event.target.closest?.(".key");
  if (key && openMenuKeys().includes(key)) lightKey(key);
});
addEventListener("pointerdown", (event) => {
  if (event.zaismaPhoneSeatIndex !== undefined) phonePointerPressAtMs = performance.now();
}, true);
phones.onPress((seatIndex, buttonName) => {
  const keys = openMenuKeys();
  if (!keys.length) return;
  if (buttonName === "face_right") {
    sound.ui("hover");
    lightKey(keys[(keys.indexOf(litKey) + 1) % keys.length]);
  } else if (buttonName === "face_bottom") {
    const key = keys.includes(litKey) ? litKey : keys[0];
    const pressedAtMs = performance.now();
    setTimeout(() => {
      if (phonePointerPressAtMs > pressedAtMs - 250 || !openMenuKeys().includes(key)) return;
      sound.ui(key.id.endsWith("back") ? "back" : "press");
      key.click();
    }, PHONE_SELECT_WAIT_MS);
  }
});
/** Whether a menu is open, as last told to the phones: they say Select and Next there, Hold ball while bowling. */
let isMenuOpen = null;
setInterval(() => {
  const keys = openMenuKeys();
  if (keys.length > 0 !== isMenuOpen) {
    isMenuOpen = keys.length > 0;
    phones.setMode(isMenuOpen ? "menu" : "play");
    if (isMenuOpen) window.zaismaPhoneLink?.showPointer?.();
    else window.zaismaPhoneLink?.hidePointer?.();
  }
  phones.tellControls();
  lightKey(isMenuOpen && phones.seats().length ? (keys.includes(litKey) ? litKey : keys[0]) : null);
}, 100);

/** The film grain over the picture: a tile of noise, drawn once. */
{
  const tile = document.createElement("canvas");
  tile.width = tile.height = 180;
  const drawingContext = tile.getContext("2d");
  const pixels = drawingContext.createImageData(180, 180);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const shadeNumber = Math.random() * 255;
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = shadeNumber;
    pixels.data[index + 3] = 255;
  }
  drawingContext.putImageData(pixels, 0, 0);
  document.getElementById("grain").style.backgroundImage = `url(${tile.toDataURL()})`;
}

/** The lane's number on the masking unit and the monitors. */
const LANE_NUMBER = 12;
/** When the house lights go down for the cosmic session: as this frame starts, over this long. */
const LIGHTS_DOWN_FRAME_INDEX = 5;
const LIGHTS_DOWN_DURATION_SEC = 4;
const pagePx = () => Math.min(3, devicePixelRatio || 1);

/** Draws text in the scoring machine's dots into canvas, sized to fit: dotPx in page pixels, with padPx round it. */
function dotLabel(canvas, text, { dotPx = 3, color = "#ffb44a", padPx = 0, shadowColor = null } = {}) {
  const pixelRatioNumber = pagePx();
  const widthPx = textWidthPx(text, dotPx) + padPx * 2 + (shadowColor ? dotPx : 0);
  const heightPx = dotPx * 7 + padPx * 2 + (shadowColor ? dotPx : 0);
  canvas.width = Math.ceil(widthPx * pixelRatioNumber);
  canvas.height = Math.ceil(heightPx * pixelRatioNumber);
  canvas.style.width = `${widthPx}px`;
  canvas.style.height = `${heightPx}px`;
  const drawingContext = canvas.getContext("2d");
  drawingContext.clearRect(0, 0, canvas.width, canvas.height);
  if (shadowColor) drawDots(drawingContext, text, (padPx + dotPx) * pixelRatioNumber, (padPx + dotPx) * pixelRatioNumber, dotPx * pixelRatioNumber, shadowColor);
  drawDots(drawingContext, text, padPx * pixelRatioNumber, padPx * pixelRatioNumber, dotPx * pixelRatioNumber, color);
  return canvas;
}

/** A big call over the lane in the machine's dots: lit in row by row, held, then gone. */
let callTimerNumber = 0;
function showCall(text, color = "#ffd23a", durationMs = 1500, sizeShareNumber = 1) {
  const dotPx = Math.max(4, Math.min(14, Math.floor((innerWidth * 0.8 * sizeShareNumber) / Math.max(4, text.length * 6))));
  dotLabel(callCanvas, text, { dotPx, color, shadowColor: "#1a0c05" });
  callCanvas.style.setProperty("--glow", color);
  callCanvas.classList.remove("shown", "going");
  void callCanvas.offsetWidth;
  callCanvas.classList.add("shown");
  // The machine's dots ticking on as each of the call's seven rows lights.
  for (let rowIndex = 0; rowIndex < 7; rowIndex += 1) setTimeout(() => sound.ui("tick"), rowIndex * 60);
  clearTimeout(callTimerNumber);
  callTimerNumber = setTimeout(() => {
    callCanvas.classList.remove("shown");
    callCanvas.classList.add("going");
  }, durationMs);
}

/** A bowler's name sliding across the lane as their turn starts. */
function showTurn(text, color) {
  dotLabel(turnShow.querySelector("canvas"), text, { dotPx: Math.max(5, Math.min(10, Math.floor(innerWidth / 80))), color, shadowColor: "#1a0c05" });
  turnShow.classList.remove("shown");
  void turnShow.offsetWidth;
  turnShow.classList.add("shown");
  sound.ui("turn");
}

/** The monitors' call: which cartoon, and when it started. */
let monitorCall = null;
let monitorCallAtMs = 0;
let sheetNow = { laneNumber: LANE_NUMBER, frameNumber: null, upFrameIndex: null, rows: [] };
function playCartoon(call) {
  monitorCall = call;
  monitorCallAtMs = performance.now();
}
/** The game's sheet for the monitors and the strip, with nowBowler up. */
function sheetOf(nowBowler) {
  const upNext = nowBowler ? nextThrow(nowBowler.throws) : null;
  return {
    laneNumber: LANE_NUMBER,
    frameNumber: upNext ? upNext.frameIndex + 1 : null,
    upFrameIndex: upNext?.frameIndex ?? null,
    rows: bowlers.map((bowler) => {
      const scored = scoreFrames(bowler.throws);
      return { title: bowler.title, color: lookOf(bowler.seatNumber).color, frames: scored.frames, total: scored.total, isNow: bowler === nowBowler };
    }),
  };
}
function drawStripNow() {
  const pixelRatioNumber = pagePx();
  const rect = strip.getBoundingClientRect();
  strip.width = Math.round(rect.width * pixelRatioNumber);
  strip.height = Math.round(rect.height * pixelRatioNumber);
  drawStrip(strip.getContext("2d"), sheetNow);
}
addEventListener("resize", () => sheetNow.rows.length && drawStripNow());
/** The other bowlers' plaques: colour, name and total, the one up nudged out. */
function drawOthers(nowBowler) {
  if (bowlers.length < 2) {
    others.replaceChildren();
    return;
  }
  others.replaceChildren(...bowlers.map((bowler) => {
    const plaque = dotLabel(document.createElement("canvas"), `${bowler.title.slice(0, 8)} ${scoreFrames(bowler.throws).total}`, { dotPx: 2, color: lookOf(bowler.seatNumber).color, padPx: 6 });
    plaque.className = "dots" + (bowler === nowBowler ? " is-up" : "");
    plaque.style.background = "rgba(14, 8, 4, 0.9)";
    plaque.style.borderRadius = "6px";
    plaque.style.boxShadow = `inset 0 0 0 2px ${lookOf(bowler.seatNumber).color}`;
    return plaque;
  }));
}
/** The card bottom left: the bowler's name while they aim, the ball's speed once it's gone. */
function showCard(bowler, speedMPerSec = null, timingShare = null) {
  dotLabel(card.querySelector(".who"), bowler.title.slice(0, 12), { dotPx: 3, color: lookOf(bowler.seatNumber).color });
  if (speedMPerSec !== null) dotLabel(card.querySelector(".speed"), `${(speedMPerSec * 2.237).toFixed(1)} mph`, { dotPx: 3, color: "#ffb44a" });
  drawTiming(card.querySelector(".timing"), timingShare);
  card.classList.toggle("is-speed", speedMPerSec !== null);
  card.hidden = false;
}
/** The release's timing on the card: eleven lamps, the middle three on time, and the one where the hand let go lit. */
function drawTiming(canvas, timingShare) {
  const drawingContext = canvas.getContext("2d");
  drawingContext.clearRect(0, 0, canvas.width, canvas.height);
  if (timingShare === null || timingShare === undefined) return;
  const lampCount = 11;
  const lampWidthPx = canvas.width / lampCount;
  const litIndex = Math.round(5 + Math.max(-1, Math.min(1, timingShare / 1.5)) * 5);
  for (let lampIndex = 0; lampIndex < lampCount; lampIndex += 1) {
    const isOnTime = Math.abs(lampIndex - 5) <= 1;
    drawingContext.fillStyle = lampIndex === litIndex ? (isOnTime ? "#5dff8a" : "#ffb44a") : isOnTime ? "#1f5a32" : "#4a3214";
    const heightPx = lampIndex === 5 ? canvas.height : canvas.height * 0.62;
    drawingContext.fillRect(Math.round(lampIndex * lampWidthPx + 2), Math.round((canvas.height - heightPx) / 2), Math.round(lampWidthPx - 4), Math.round(heightPx));
  }
}
/** How to bowl, as a moving hand: a phone swinging, or a finger pulling back and flicking. */
function showHint(bowler) {
  hint.querySelector(".phone-hint").style.display = bowler.hand?.kind === "phone" ? "" : "none";
  hint.querySelector(".pointer-hint").style.display = bowler.hand?.kind === "phone" ? "none" : "";
  hint.hidden = (bowler.goodThrowCount ?? 0) >= 2;
}

/** The house lights, from 0 (league night) to 1 (the cosmic session), eased toward where the game wants them. */
let nightShareNumber = 0;
let nightGoalNumber = 0;
function setLightsGoal(goal) {
  if (goal === nightGoalNumber) return;
  if (goal > nightGoalNumber) sound.lightsDown();
  else sound.lightsUp();
  nightGoalNumber = goal;
}

/** How often the lane's monitor is redrawn while the ball rolls, and otherwise, milliseconds. */
const LANE_MAP_ROLLING_INTERVAL_MS = 50;
const LANE_MAP_INTERVAL_MS = 120;
let laneMapDrawnAtMs = 0;
let isLaneMapRolling = false;
/** Each frame: the lights' ease, and the monitors redrawn while a cartoon plays. */
let lastLoopMs = performance.now();
let monitorDrawnFor = null;
function loop(nowMs) {
  requestAnimationFrame(loop);
  const deltaSec = Math.min(0.1, (nowMs - lastLoopMs) / 1000);
  lastLoopMs = nowMs;
  if (!alley) return;
  if (nightShareNumber !== nightGoalNumber) {
    const stepShareNumber = deltaSec / LIGHTS_DOWN_DURATION_SEC;
    nightShareNumber = nightGoalNumber > nightShareNumber ? Math.min(nightGoalNumber, nightShareNumber + stepShareNumber) : Math.max(nightGoalNumber, nightShareNumber - stepShareNumber * 3);
    // The lights go down in two steps, as a bank of tubes switches off and then the blacklight warms up.
    const easedShareNumber = nightShareNumber < 0.5 ? Math.min(1, nightShareNumber * 2.4) * 0.55 : 0.55 + (nightShareNumber - 0.5) * 0.9;
    alley.setNight(Math.min(1, easedShareNumber));
  }
  laneMap.hidden = strip.hidden;
  if (!laneMap.hidden) {
    const pixelRatioNumber = Math.min(2, devicePixelRatio || 1);
    const widthPx = Math.round(laneMap.clientWidth * pixelRatioNumber);
    const heightPx = Math.round(laneMap.clientHeight * pixelRatioNumber);
    if (laneMap.width !== widthPx || laneMap.height !== heightPx) {
      laneMap.width = widthPx;
      laneMap.height = heightPx;
    }
    // Redrawn as often as it changes: often while the ball rolls, a few times a second while aiming.
    if (nowMs - laneMapDrawnAtMs > (isLaneMapRolling ? LANE_MAP_ROLLING_INTERVAL_MS : LANE_MAP_INTERVAL_MS)) {
      laneMapDrawnAtMs = nowMs;
      const map = alley.laneMap();
      isLaneMapRolling = Boolean(map.ballM);
      drawLaneMap(laneMap.getContext("2d"), map);
    }
  }
  const callElapsedSec = (nowMs - monitorCallAtMs) / 1000;
  const isCartoon = monitorCall && callElapsedSec < CARTOON_DURATION_SEC + 0.1;
  if (isCartoon || monitorDrawnFor !== sheetNow) {
    drawMonitor(alley.monitor.context, sheetNow, isCartoon ? monitorCall : null, callElapsedSec);
    alley.monitor.show();
    monitorDrawnFor = isCartoon ? null : sheetNow;
  }
}
requestAnimationFrame(loop);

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

/** The sheet everywhere it shows: the monitors, the strip and the other bowlers' plaques. */
function drawBoard(nowBowler = null) {
  sheetNow = sheetOf(nowBowler);
  if (!strip.hidden) drawStripNow();
  drawOthers(nowBowler);
}

/** The lineup before a game: each phone that's joined, the code to scan for another, and the way to start. */
function drawLineup() {
  const seats = phones.seats();
  const list = lineup.querySelector(".bowlers");
  if (seats.length > Number(list.dataset.joinedCount ?? 0)) sound.ui("join");
  list.dataset.joinedCount = String(seats.length);
  // Who'll bowl: each phone joined (or you, with none), then the house's bowlers chosen.
  const names = [...(seats.length ? seats.slice(0, MAXIMUM_BOWLER_COUNT - houseChosen.size).map((_, seatNumber) => BOWLERS[seatNumber]) : [{ title: "You", color: BOWLERS[0].color }]), ...[...houseChosen].sort().map((regularIndex) => REGULARS[regularIndex])];
  const namesKey = names.map((look) => look.title).join(",");
  if (list.dataset.names !== namesKey) {
    list.dataset.names = namesKey;
    list.replaceChildren(...names.map((look) => dotLabel(document.createElement("canvas"), look.title, { dotPx: 3, color: look.color, padPx: 4 })));
  }
  const code = window.zaismaPhoneLink?.code() ?? null;
  const qr = lineup.querySelector(".qr");
  if (code?.qr_code_svg && qr.dataset.code !== code.phone_link_code) {
    qr.innerHTML = code.qr_code_svg;
    qr.dataset.code = code.phone_link_code;
  }
  const isFull = seats.length >= MAXIMUM_BOWLER_COUNT;
  qr.hidden = !code || isFull;
  lineup.querySelector(".scan").style.display = isFull || !window.zaismaPhoneLink ? "none" : "";
  dotLabel(lineup.querySelector(".scan-count"), `${Math.min(seats.length, MAXIMUM_BOWLER_COUNT)}/${MAXIMUM_BOWLER_COUNT}`, { dotPx: 3, color: "#5dff8a" });
  lineup.querySelector(".code-line").textContent = !isFull && code ? code.join_url.replace(/^https?:\/\//, "") : "";
  REGULARS.forEach((regular, regularIndex) => {
    const key = document.getElementById(`house-${regularIndex}`);
    const isIn = houseChosen.has(regularIndex);
    key.setAttribute("aria-pressed", String(isIn));
    key.style.setProperty("--house-color", regular.color);
    key.disabled = !isIn && Math.min(seats.length, MAXIMUM_BOWLER_COUNT) + houseChosen.size >= MAXIMUM_BOWLER_COUNT;
  });
  phones.tellControls();
}

/** The house's own bowlers chosen to bowl against, by their place in REGULARS. */
const houseChosen = new Set();
/** The chosen house bowlers, ready to bowl: each with a hand that reads the lane (throw.js). */
function houseBowlers() {
  return [...houseChosen].sort().map((regularIndex) => ({ seatNumber: HOUSE_SEAT_NUMBERS[regularIndex], title: REGULARS[regularIndex].title, phoneSeatIndex: null, hand: createHouseHand(REGULARS[regularIndex].style), throws: [], isHouse: true }));
}

let alley = null;
let lineupTimerNumber = 0;

function openLineup() {
  show(null);
  lineup.hidden = false;
  strip.hidden = true;
  card.hidden = true;
  hint.hidden = true;
  clearInterval(lineupTimerNumber);
  drawLineup();
  lineupTimerNumber = setInterval(drawLineup, 400);
}

function startGame(givenBowlers) {
  show(null);
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  bowlers = [...givenBowlers, ...houseBowlers()];
  alley.setGameSeats(bowlers.map((bowler) => bowler.seatNumber));
  strip.hidden = false;
  playGame();
}

/** A throw's call: strike, spare, a gutter or the count, on the screen and the monitors, with its chime and buzz. Answers the call. */
function callThrow(bowler, knockedCount, standingBeforeCount, isInGutter) {
  const call = callOf({ knockedCount, standingBeforeCount });
  bowler.strikeRun = call === "strike" ? (bowler.strikeRun ?? 0) + 1 : 0;
  if (call === "strike") {
    const word = bowler.strikeRun >= 3 ? "Turkey!" : bowler.strikeRun === 2 ? "Double!" : "Strike!";
    showCall(word, "#ffd23a", 1900);
    playCartoon(bowler.strikeRun >= 3 ? "turkey" : bowler.strikeRun === 2 ? "double" : "strike");
    alley.cheer(2600);
    sound.sting(bowler.strikeRun >= 3 ? "turkey" : bowler.strikeRun === 2 ? "double" : "strike");
    if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 420, 100);
  } else if (call === "spare") {
    showCall("Spare!", "#3be3ff", 1600);
    playCartoon("spare");
    sound.sting("spare");
    if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 220, 70);
  } else if (knockedCount === 0) {
    showCall(isInGutter ? "Gutter" : "0", "#c9c2b4", 1200, 0.6);
    if (isInGutter) {
      playCartoon("gutter");
      sound.sting("gutter");
    }
  } else {
    showCall(String(knockedCount), "#f2e3c2", 1000, 0.25);
    sound.chime("count");
  }
  return call;
}

/** The lights for the frame starting: down for the cosmic session from LIGHTS_DOWN_FRAME_INDEX on. */
function lightsFor(frameIndex) {
  const isCosmic = frameIndex >= LIGHTS_DOWN_FRAME_INDEX;
  setLightsGoal(isCosmic ? 1 : 0);
  sound.music(isCosmic ? "cosmic" : "league");
}

/** One bowler's throw, with the card, hint and stages shown. Answers what throwOne answers. */
async function bowlTurn(bowler) {
  showCard(bowler);
  if (bowler.isHouse) {
    hint.hidden = true;
    bowler.hand.aim(alley.laneMap());
  } else showHint(bowler);
  const answer = await alley.throwOne({ seatNumber: bowler.seatNumber, read: readerFor(bowler), phoneSeatIndex: bowler.phoneSeatIndex }, (stageName, thrown) => {
    if (stageName === "rolling") {
      hint.hidden = true;
      bowler.goodThrowCount = (bowler.goodThrowCount ?? 0) + 1;
      showCard(bowler, thrown?.speedMPerSec ?? null, thrown?.timingShare ?? null);
    }
  });
  if (bowler.isHouse) bowler.hand.learn(alley.laneMap());
  return answer;
}

async function playGame() {
  for (const bowler of bowlers) await alley.dress(bowler.seatNumber);
  alley.newGame();
  setLightsGoal(0);
  sound.sting("start");
  let frameIndex = 0;
  while (frameIndex < FRAME_COUNT) {
    lightsFor(frameIndex);
    for (const bowler of bowlers) {
      alley.setPins({ isFreshRack: true });
      let upNext = nextThrow(bowler.throws);
      if (bowlers.length > 1) showTurn(bowler.title, lookOf(bowler.seatNumber).color);
      while (upNext && upNext.frameIndex === frameIndex) {
        drawBoard(bowler);
        const standingBeforeCount = upNext.standingPinCount;
        const { knockedCount } = await bowlTurn(bowler);
        bowler.throws.push(knockedCount);
        const call = callThrow(bowler, knockedCount, standingBeforeCount, alley.lane.ball()?.isInGutter ?? false);
        const after = nextThrow(bowler.throws);
        drawBoard(bowler);
        await wait(call === "strike" ? 2700 : call ? 1500 : 900);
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
  sound.sting("over");
  hint.hidden = true;
  card.hidden = true;
  const ranked = [...bowlers].sort((first, second) => scoreFrames(second.throws).total - scoreFrames(first.throws).total);
  const best = ranked[0];
  const bestTotalNumber = scoreFrames(best.throws).total;
  const isTie = ranked.length > 1 && scoreFrames(ranked[1].throws).total === bestTotalNumber;
  const title = bowlers.length === 1 ? String(bestTotalNumber) : isTie ? "Tie game" : best.title === "You" ? "You win" : `${best.title} wins`;
  dotLabel(document.getElementById("result-title"), title, { dotPx: Math.max(5, Math.min(12, Math.floor(innerWidth / (title.length * 9)))), color: bowlers.length === 1 ? "#ffd23a" : lookOf(best.seatNumber).color, shadowColor: "#1a0c05" });
  const sheetCanvas = document.getElementById("result-sheet");
  drawMonitor(sheetCanvas.getContext("2d"), { ...sheetOf(null), frameNumber: null });
  strip.hidden = true;
  others.replaceChildren();
  document.getElementById("result-lineup").hidden = Boolean(friend);
  show("result");
}

/**
 * A friends' lane: the room, this player's side of it, and what this game has done with the judge's word: the throw it
 * last bowled or watched, and when it may bowl again.
 */
let friend = null;

/** This player's hand on a friends' lane: their phone if one has joined, otherwise the mouse or a finger. */
function handForFriend() {
  const seat = phones.seats()[0] ?? null;
  if (seat) return { phoneSeatIndex: seat.seat_index, hand: createPhoneHand() };
  pointerHand ??= createPointerHand(mount);
  return { phoneSeatIndex: null, hand: pointerHand };
}

/** Makes a lane of this player's own and bowls with whoever comes from its link. */
async function playFriend() {
  await openFriendLane(() => window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Friends" } }));
}

/** Joins the friends' lane this page's link names. */
async function joinLinkedLane() {
  await openFriendLane(() => window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode }));
}

async function openFriendLane(joinRoom) {
  const { phoneSeatIndex, hand } = handForFriend();
  show("loading");
  let room = null;
  try {
    room = await joinRoom();
  } catch (error) {
    show("title");
    document.getElementById("title-line").textContent = error.message;
    return;
  }
  clearInterval(lineupTimerNumber);
  lineup.hidden = true;
  show(null);
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  const online = openOnlineLane({ room, onTold: (told) => onFriendTold(told) });
  friend = { room, online, phoneSeatIndex, hand, throwingNumber: null, isThrowing: false, watchingId: null, shownThrowCount: 0, isResultShown: false, bowlAfterMs: 0 };
  bowlers = [];
  strip.hidden = true;
  drawFriendPanel();
  room.on("players", drawFriendPanel);
  const run = () => {
    if (!friend || friend.online !== online) return;
    online.update();
    const look = friend.isThrowing ? alley.lookNow() : null;
    if (look) online.sendLook(look);
    if (!friend.isThrowing && friend.pendingTold && performance.now() >= friend.bowlAfterMs) takeTurn(friend.pendingTold);
    requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
}

/** A player's name as the room has it. */
function nameOf(playerId) {
  if (playerId === friend.online.myId) return "You";
  return friend.room.players.find((player) => player.id === playerId)?.name ?? "A friend";
}

/** Who's on the lane, the link to send, and the start for the room's maker. */
function drawFriendPanel() {
  if (!friend) return;
  const told = friend.online.told();
  const isOn = Boolean(told?.isGameOn && !told.isGameOver);
  const ids = friend.room.players.map((player) => player.id).slice(0, MAXIMUM_BOWLER_COUNT);
  const list = friendPanel.querySelector(".bowlers");
  const key = ids.map((playerId) => nameOf(playerId)).join("|");
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...ids.map((playerId, seatNumber) => dotLabel(document.createElement("canvas"), nameOf(playerId).slice(0, 10), { dotPx: 3, color: BOWLERS[seatNumber].color, padPx: 4 })));
  }
  const isMaker = ids[0] === friend.online.myId;
  document.getElementById("friend-start").hidden = !isMaker;
  document.getElementById("friend-invite").hidden = ids.length >= MAXIMUM_BOWLER_COUNT;
  const line = friendPanel.querySelector(".friend-line");
  line.style.display = isMaker ? "none" : "";
  if (!isMaker) dotLabel(line, `Waiting for ${nameOf(ids[0]).slice(0, 10)}`, { dotPx: 2, color: "#5dff8a" });
  friendPanel.hidden = isOn || !screens.result.hidden;
}

/** The judge's word on the friends' lane: the score, whose turn it is, and the end. */
function onFriendTold(told) {
  if (!friend) return;
  const myId = friend.online.myId;
  const before = bowlers;
  bowlers = told.bowlerIds.map((playerId, seatNumber) => ({ seatNumber, playerId, title: nameOf(playerId), phoneSeatIndex: playerId === myId ? friend.phoneSeatIndex : null, hand: playerId === myId ? friend.hand : null, throws: told.throws[seatNumber] }));
  drawFriendPanel();
  if (!told.isGameOn) {
    strip.hidden = true;
    alley.stopWatching();
    friend.watchingId = null;
    return;
  }
  strip.hidden = false;
  // A throw the judge has taken: its banner, for everyone.
  const throwCount = told.throws.reduce((sum, throws) => sum + throws.length, 0);
  if (throwCount < friend.shownThrowCount) friend.shownThrowCount = 0;
  if (throwCount === friend.shownThrowCount + 1) {
    const bowler = bowlers.find((each) => {
      const earlier = before.find((other) => other.playerId === each.playerId);
      return earlier && each.throws.length === earlier.throws.length + 1;
    });
    if (bowler) {
      const knockedCount = bowler.throws[bowler.throws.length - 1];
      const standingBeforeCount = nextThrow(bowler.throws.slice(0, -1))?.standingPinCount ?? PIN_COUNT;
      callThrow(bowler, knockedCount, standingBeforeCount, false);
    }
  }
  friend.shownThrowCount = throwCount;
  const upBowler = told.upIndex === null ? null : bowlers[told.upIndex];
  drawBoard(upBowler);
  const upFrame = upBowler ? nextThrow(upBowler.throws) : null;
  if (upFrame) lightsFor(upFrame.frameIndex);
  if (told.isGameOver) {
    alley.stopWatching();
    friend.watchingId = null;
    if (!friend.isResultShown) {
      friend.isResultShown = true;
      setTimeout(() => friend && finishGame(), 1600);
    }
    return;
  }
  if (friend.isResultShown) show(null);
  friend.isResultShown = false;
  friend.pendingTold = told;
}

/** Whoever's turn it is: this player bowls, or watches the bowler up. */
async function takeTurn(told) {
  friend.pendingTold = null;
  const upBowler = told.upIndex === null ? null : bowlers[told.upIndex];
  if (!upBowler) return;
  if (upBowler.playerId !== friend.online.myId) {
    if (friend.watchingId !== upBowler.playerId) {
      friend.watchingId = upBowler.playerId;
      showTurn(upBowler.title, lookOf(upBowler.seatNumber).color);
      hint.hidden = true;
      card.hidden = true;
      await alley.watchOne(upBowler.seatNumber, () => friend?.online.watchedLook() ?? null);
    }
    return;
  }
  if (friend.throwingNumber === told.throwNumber) return;
  // This player's turn: the pins for it, then the throw, shown to everyone as it goes.
  alley.stopWatching();
  if (friend.watchingId !== upBowler.playerId && bowlers.length > 1) showTurn("Your turn", lookOf(upBowler.seatNumber).color);
  friend.watchingId = upBowler.playerId;
  friend.throwingNumber = told.throwNumber;
  friend.isThrowing = true;
  const upNext = nextThrow(upBowler.throws);
  if (upBowler.throws.length === 0) alley.newGame();
  alley.setPins({ isFreshRack: upNext.standingPinCount === PIN_COUNT });
  const online = friend.online;
  const { knockedCount } = await bowlTurn(upBowler);
  if (!friend || friend.online !== online) return;
  friend.isThrowing = false;
  friend.bowlAfterMs = performance.now() + 1500;
  online.thrown(told.throwNumber, knockedCount);
}

function leaveFriend() {
  if (!friend) return;
  friend.online.stop();
  friend.room.leave();
  friend = null;
  friendPanel.hidden = true;
  alley.stopWatching();
}

function again() {
  if (friend) {
    show(null);
    const told = friend.online.told();
    if (friend.room.players[0]?.id === friend.online.myId) friend.online.start();
    else showTurn(`Waiting for ${nameOf(friend.room.players[0]?.id).slice(0, 10)}`, "#5dff8a");
    if (told) drawFriendPanel();
    return;
  }
  show(null);
  for (const bowler of bowlers) {
    bowler.throws = [];
    bowler.strikeRun = 0;
  }
  playGame();
}

let pointerHand = null;
function bowlWithPointer() {
  pointerHand ??= createPointerHand(mount);
  startGame([{ seatNumber: 0, title: "You", phoneSeatIndex: null, hand: pointerHand, throws: [] }]);
}

function bowlWithPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_BOWLER_COUNT - houseChosen.size);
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
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? setUpTrackedBall() : openLineup());
  document.getElementById("lineup-go").onclick = () => (phones.seats().length ? bowlWithPhones() : bowlWithPointer());
  REGULARS.forEach((_, regularIndex) => {
    document.getElementById(`house-${regularIndex}`).onclick = () => {
      if (houseChosen.has(regularIndex)) houseChosen.delete(regularIndex);
      else houseChosen.add(regularIndex);
      drawLineup();
    };
  });
  document.getElementById("lineup-pointer").onclick = bowlWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = openLineup;
  document.getElementById("result-menu").onclick = () => {
    if (friend) leaveFriend();
    strip.hidden = true;
    hint.hidden = true;
    show("title");
  };
  // A friends' lane: from a room of this player's own, or straight into the one a friend's link names.
  const friendButton = document.getElementById("start-friend");
  friendButton.hidden = !window.Zaisma?.joinRoom;
  friendButton.onclick = () => playFriend();
  document.getElementById("friend-start").onclick = () => friend?.online.start();
  document.getElementById("friend-invite").onclick = () => friend && window.Zaisma.invite?.(friend.room);
  document.getElementById("friend-back").onclick = () => {
    leaveFriend();
    strip.hidden = true;
    hint.hidden = true;
    show("title");
  };
  if (rooms?.linkedRoomCode) {
    friendButton.hidden = true;
    document.getElementById("start").querySelector("span").textContent = "Join";
    document.getElementById("start").onclick = () => joinLinkedLane();
  }
  window.__bowling = { alley: () => alley, bowlers: () => bowlers, bowlWithPointer, friend: () => friend, playFriend, joinLinkedLane };
} catch (error) {
  show("loading");
  document.getElementById("title-line").textContent = error.message;
  show("title");
  throw error;
}
