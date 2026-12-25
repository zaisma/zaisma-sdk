// The Zaisma Grand Prix: three laps of a seaside circuit against five rivals, steered with a phone held sideways like a
// wheel. Without a phone the keys, a gamepad, the mouse or a finger drive. The race is race.js's (its karts kart.js's,
// its rivals rivals.js's, the circuit track.js's); who drives and how is hands.js's; it's drawn by play.js with the
// look in look/, and heard through sound.js.
import { startCircuit } from "./play.js";
import { RACE, createSoloRace } from "./race.js";
import { openOnlineRace } from "./online.js";
import { createCircuitWorld, createKartDrivers } from "./world.js";
import { RIVAL_LEVELS } from "./rivals.js";
import { LINE, LINE_BOUNDS, TRACK } from "./track.js";
import { KART, chargeOf } from "./kart.js";
import { POINTER_ACTIONS, createPhoneHand, createPointerHand, listenToPhones } from "./hands.js";
import { DRIVERS, RIVAL_DRIVERS } from "./look/karts.js";
import { createSound } from "./sound.js";
import { createInput } from "./pieces/@zaisma/input/index.js";
import { createGameMenu } from "./pieces/@zaisma/game-menu/index.js";
import { createPhysics, defineCharacterKind, definePhysicsWorld, loadPhysics } from "./pieces/@zaisma/physics/index.js";

const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
};
const hud = Object.fromEntries(["place", "laps", "speed", "map"].map((name) => [name, document.getElementById(name)]));
const lightsPanel = document.getElementById("lights");
const callLine = document.getElementById("call");
const hint = document.getElementById("hint");
const query = new URLSearchParams(location.search);
const isTouch = matchMedia("(pointer: coarse)").matches;
/** One loop of the loading animation, milliseconds: a quick load still shows it whole. */
const LOADER_LOOP_MS = 900;
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));
/** The bump that buzzes the phone hardest, metres a second into the barrier or another kart. */
const HARDEST_HIT_M_PER_SEC = 12;

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: 1, camera_enabled: false });
const phones = listenToPhones();
const sound = createSound();
/** The keys, a gamepad, the mouse and a finger, through the input piece: a finger gets a stick to steer and Brake and Drift buttons. */
const input = createInput({
  actions: POINTER_ACTIONS,
  element: mount,
  settings: { mouseLookMode: "off", cursorMode: "system", touchStickZonePct: 45 },
});
const gameMenu = createGameMenu({
  input,
  title: "Zaisma Grand Prix",
  settings: {
    menuButtonEnabled: false,
    menuButtonPlace: "bottom_left",
    playersEnabled: false,
    voiceSettingsEnabled: false,
    cameraSettingsEnabled: false,
    shiftLockSettingEnabled: false,
    graphicsSettingsEnabled: false,
    screenSettingsEnabled: false,
    accentColor: "#ffcf3a",
    accentTextColor: "#16120a",
    panelColor: "#0b1a3a",
  },
  hooks: {
    opened: () => {
      isPaused = true;
      input.settings.set({ inputEnabled: false });
    },
    closed: () => {
      isPaused = false;
      input.settings.set({ inputEnabled: true });
    },
  },
});
sound.piece.bind.menu(gameMenu);

let levelName = RIVAL_LEVELS[query.get("rival")] ? query.get("rival") : RIVAL_LEVELS[localStorage.getItem("kart_level")] ? localStorage.getItem("kart_level") : "club";
let circuit = null;
let circuitWorld = null;
let kartDrivers = null;
/** The race on: { race, hand, phoneSeatIndex, drivers, youIndex, online, room, cleanup }. */
let current = null;
let isPaused = false;
let raceNumber = 0;

const kartsOf = (race) => (typeof race.karts === "function" ? race.karts() : race.karts);
const youIndexOf = () => (current ? (typeof current.race.youIndex === "function" ? current.race.youIndex() : current.youIndex) : 0);

let callTimerNumber = 0;
/** A big word in the middle: on a band of colour, with smallText under it. */
function showCall(text, smallText = "", color = null, durationMs = 1400) {
  const band = document.createElement("div");
  band.className = "band";
  band.textContent = text;
  band.style.setProperty("--band", color ?? "transparent");
  band.style.setProperty("--band-ink", color === "#ffcf3a" || color === "#3dff6a" ? "#16120a" : "#fff");
  band.style.setProperty("--band-shadow", color ? "none" : "0 4px 30px rgba(0, 0, 0, 0.7)");
  callLine.replaceChildren(band);
  if (smallText) {
    const small = document.createElement("small");
    small.textContent = smallText;
    callLine.append(small);
  }
  clearTimeout(callTimerNumber);
  callTimerNumber = setTimeout(() => callLine.replaceChildren(), durationMs);
}

const ordinalOf = (place) => (place === 1 ? "st" : place === 2 ? "nd" : place === 3 ? "rd" : "th");
const timeText = (seconds) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;

/** The map: the circuit's outline, drawn once, and a dot for each kart. */
const mapDots = [];
function drawMap(drivers) {
  const { minimumX, maximumX, minimumZ, maximumZ } = LINE_BOUNDS;
  const sizeM = Math.max(maximumX - minimumX, maximumZ - minimumZ) + 30;
  const middleX = (minimumX + maximumX) / 2;
  const middleZ = (minimumZ + maximumZ) / 2;
  // The map turned so the start straight runs up the screen, as the karts set off.
  const toMap = (x, z) => [50 + ((x - middleX) / sizeM) * 100, 50 + ((z - middleZ) / sizeM) * 100];
  const path = LINE.points.filter((_, index) => index % 6 === 0).map((point, index) => `${index ? "L" : "M"}${toMap(point.x, point.z).map((coordinateNumber) => coordinateNumber.toFixed(1)).join(" ")}`).join("") + "Z";
  const [startX, startY] = toMap(LINE.points[0].x, LINE.points[0].z);
  hud.map.innerHTML = `<svg viewBox="0 0 100 100"><path d="${path}" fill="none" stroke="rgba(9,18,40,0.6)" stroke-width="7" stroke-linejoin="round"/><path d="${path}" fill="none" stroke="#fbf8f1" stroke-width="3.2" stroke-linejoin="round"/><rect x="${startX - 3.5}" y="${startY - 0.8}" width="7" height="1.6" fill="#111"/></svg>`;
  const svg = hud.map.querySelector("svg");
  mapDots.length = 0;
  drivers.forEach((driver, index) => {
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("r", index === current?.youIndex ? "4.2" : "3");
    dot.setAttribute("fill", driver.color);
    dot.setAttribute("stroke", index === current?.youIndex ? "#fff" : "#0b1a3a");
    dot.setAttribute("stroke-width", index === current?.youIndex ? "1.6" : "1");
    mapDots.push({ dot, toMap });
    svg.append(dot);
  });
  // The player's own dot on top.
  if (current) svg.append(mapDots[current.youIndex].dot);
}

/** The race's numbers on screen, each frame. */
function drawHud(race, controls) {
  const karts = kartsOf(race);
  const youIndex = youIndexOf();
  const you = karts[youIndex];
  const place = race.placeOf(youIndex);
  hud.place.querySelector("b").textContent = String(place);
  hud.place.querySelector("sup").textContent = ordinalOf(place);
  hud.place.querySelector("small").textContent = `/ ${RACE.kartCount}`;
  hud.laps.querySelector("b").textContent = `Lap ${Math.max(1, you.lap)}/${TRACK.lapCount}`;
  const raceSec = Math.max(0, (you.finishedAtSec ?? race.clockSec()));
  hud.laps.querySelector("small").textContent = timeText(raceSec);
  hud.speed.querySelector("b").textContent = String(Math.round(Math.hypot(you.forwardMPerSec, you.sidewaysMPerSec) * 3.6));
  const chargeLevel = chargeOf(you);
  const bar = hud.speed.querySelector(".charge i");
  const heldShareNumber = you.drift ? Math.min(1, you.drift.heldSec / KART.secondChargeSec) : 0;
  bar.style.width = `${heldShareNumber * 100}%`;
  bar.style.background = chargeLevel === 2 ? "#ff9a2a" : chargeLevel === 1 ? "#4fb8ff" : "rgba(251, 248, 241, 0.55)";
  karts.forEach((kart, index) => {
    const [x, y] = mapDots[index].toMap(kart.x, kart.z);
    mapDots[index].dot.setAttribute("cx", x.toFixed(1));
    mapDots[index].dot.setAttribute("cy", y.toFixed(1));
  });
  // The lights on screen too, over the gantry's.
  const lit = race.stage() === "lights" ? race.lightsOn() : race.clockSec() < 1 ? 4 : 0;
  lightsPanel.hidden = lit === 0;
  [...lightsPanel.children].forEach((lamp, index) => {
    lamp.className = lit >= 4 ? "is-green" : index < lit ? "is-red" : "";
  });
  void controls;
}

/** What one person holds this frame, as controls. */
function readControls(deltaSec) {
  if (!current) return null;
  const karts = kartsOf(current.race);
  if (current.autopilot) return current.autopilot.drive(karts[youIndexOf()], { stepSec: deltaSec, isRacing: current.race.stage() !== "lights" });
  if (current.hand.kind === "phone") {
    const player = motion?.players({ lead_ms: 16 })?.find((each) => each.seat_index === current.phoneSeatIndex) ?? null;
    return current.hand.read(player, phones.heldButtons(current.phoneSeatIndex), deltaSec);
  }
  return current.hand.read(null, [], deltaSec);
}

/**
 * Online, the game server says which kart is this player's, and anyone in the room can start another race: the camera,
 * the map and the numbers go with it.
 */
function followOnlineRace() {
  const { race, drivers } = current;
  const youIndex = youIndexOf();
  const isDone = race.stage() === "done";
  const isStartedAgain = current.isRaceDone === true && !isDone;
  current.isRaceDone = isDone;
  if (youIndex === current.youIndex && !isStartedAgain) return;
  if (isStartedAgain) return showRacing();
  current.youIndex = youIndex;
  circuit.showRace(race, drivers, youIndex);
  drawMap(drivers);
}
/** The camera back on this player's kart, the numbers and the map back and the standings gone: a race is on. */
function showRacing() {
  const { race, drivers } = current;
  current.youIndex = youIndexOf();
  circuit.showRace(race, drivers, current.youIndex);
  drawMap(drivers);
  show(null);
  for (const element of Object.values(hud)) element.hidden = false;
}

let lastLitCount = 0;
let hasCoachedDrift = false;
/** Each frame, before the circuit draws: the race moved on, its moments heard and shown, the numbers updated. */
function stepRace(deltaSec) {
  if (!current) return;
  const { race } = current;
  let controls = readControls(deltaSec) ?? { steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false };
  // Gas that's down by itself waits for the lights to go out: it neither stalls nor gets a flying start.
  if (controls.isGasOnItsOwn && race.stage() === "lights") controls = { ...controls, gasShare: 0 };
  current.lastControls = controls;
  if ((!isPaused || current.online) && race.stage() !== "done") race.step(deltaSec, [controls]);
  if (current.online) followOnlineRace();
  circuit.setControls([controls]);
  const karts = kartsOf(race);
  const you = karts[youIndexOf()];
  sound.drive(karts, race.stage() === "done" ? null : you, controls);
  // The lights: a tick as each comes on, go as they go out.
  const lit = race.stage() === "lights" ? race.lightsOn() : 4;
  if (lit !== lastLitCount) {
    if (lit > 0 && lit < 4) sound.tick();
    lastLitCount = lit;
  }
  for (const event of race.takeEvents()) onRaceEvent(event, you);
  if (race.stage() !== "done") drawHud(race, controls);
  // The crowd stirs as the race goes on, and roars on the last lap.
  circuit.setCrowd(race.stage() === "lights" ? 20 : you.lap >= TRACK.lapCount ? 90 : 45);
  // The first time round the first tight corner: how drifting works.
  if (!hasCoachedDrift && race.stage() === "racing" && you.place.distanceM > 140 && you.lap === 1) {
    hasCoachedDrift = true;
    hint.textContent = current.hand.kind === "phone" ? "Hold Drift into a corner, turn into it, let go for a boost" : isTouch ? "Hold Drift into a corner, let go for a boost" : "Hold Space into a corner, let go for a boost";
    setTimeout(() => (hint.textContent = ""), 6000);
  }
}

function onRaceEvent(event, you) {
  const { race } = current;
  const karts = kartsOf(race);
  const youIndex = youIndexOf();
  const kart = karts[event.kartIndex];
  const isYou = event.kartIndex === youIndex;
  const buzz = (durationMs, strongPct) => current.phoneSeatIndex !== null && phones.buzz(current.phoneSeatIndex, durationMs, strongPct);
  switch (event.kind) {
    case "go":
      sound.go();
      showCall("Go!", "", "#3dff6a", 900);
      buzz(220, 90);
      hint.textContent = "";
      break;
    case "flying_start":
      if (isYou) showCall("Flying start!", "", "#ffcf3a", 1300);
      break;
    case "stall":
      if (isYou) showCall("Too early", "The engine bogged down", null, 1300);
      break;
    case "boost":
      circuit.onEvent("boost", kart);
      if (isYou) {
        sound.boost(kart);
        buzz(120, 55);
      }
      break;
    case "drift_start":
      if (isYou) buzz(60, 25);
      break;
    case "barrier":
    case "bump":
      circuit.onEvent(event.kind, kart);
      if (isYou) {
        const hardShareNumber = Math.min(1, (kart.lastHitMPerSec ?? 4) / HARDEST_HIT_M_PER_SEC);
        sound.hit(kart, event.kind === "barrier" && hardShareNumber > 0.4);
        buzz(80 + hardShareNumber * 120, 40 + hardShareNumber * 60);
      }
      break;
    case "lap":
      if (isYou) {
        sound.lap();
        showCall(`Lap ${event.lap}`, timeText(you.lapTimesSec.at(-1) ?? 0));
      }
      break;
    case "last_lap":
      if (isYou) {
        sound.lastLap();
        showCall("Final lap", timeText(you.lapTimesSec.at(-1) ?? 0), "#ffcf3a", 1800);
        buzz(160, 60);
      }
      break;
    case "place_gained":
      if (isYou && race.clockSec() > 3) showCall(`${event.place}${ordinalOf(event.place)}`, "", null, 700);
      break;
    case "finish":
      if (isYou) {
        const isWin = event.place === 1;
        sound.finish(isWin);
        showCall(isWin ? "You win!" : `${event.place}${ordinalOf(event.place)}`, timeText(you.finishedAtSec), isWin ? "#ffcf3a" : null, 2600);
        buzz(isWin ? 600 : 300, isWin ? 100 : 60);
        circuit.celebrate(isWin ? youIndex : race.order()[0]);
      }
      break;
    case "done":
      finishRace();
      break;
  }
}

function stopCurrentRace() {
  if (!current) return;
  current.cleanup?.();
  current = null;
}

/** Starts a solo race on @zaisma/physics with this hand driving the player's kart. */
async function startRace(hand, phoneSeatIndex = null, { autopilot = null } = {}) {
  stopCurrentRace();
  raceNumber += 1;
  const physics = createPhysics(circuitWorld, { characters: kartDrivers });
  const race = createSoloRace({ physics, level: levelName, seed: raceNumber });
  let rivalIndex = 0;
  const drivers = race.karts.map((kart) => (kart.isPerson ? DRIVERS[0] : RIVAL_DRIVERS[rivalIndex++ % RIVAL_DRIVERS.length]));
  const youIndex = race.youIndex;
  current = { race, hand, phoneSeatIndex, drivers, youIndex, autopilot, online: false, lastControls: null, cleanup: () => physics.dispose() };
  lastLitCount = 0;
  await circuit.showRace(race, drivers, youIndex);
  drawMap(drivers);
  show(null);
  for (const element of Object.values(hud)) element.hidden = false;
  gameMenu.settings.set({ menuButtonEnabled: true });
  hint.textContent = hand.kind === "phone" ? "Phone on its side like a wheel, screen to you, its top on the left · Gas under your left thumb, Drift under your right" : isTouch ? "Steer with your left thumb · Drift and Brake on the right" : "Arrows or WASD to drive · Space to drift · hold Gas as the lights go out";
  if (phoneSeatIndex !== null) phones.tellControls();
}

/** Joins an online room (up to 8 players + bots filling empty seats) on @zaisma/net + @zaisma/physics. */
async function startOnlineRace(joinRoom) {
  stopCurrentRace();
  show("loading");
  let room = null;
  try {
    room = await joinRoom();
  } catch (error) {
    show("title");
    document.getElementById("title-line").textContent = error.message;
    return;
  }
  const seat = phones.seats()[0] ?? null;
  const hand = seat ? createPhoneHand() : (pointerHand ??= createPointerHand(mount, input));
  const phoneSeatIndex = seat ? seat.seat_index : null;
  raceNumber += 1;
  const race = openOnlineRace({ room, authorityKind: "server", level: levelName, seed: raceNumber });
  const allLooks = [DRIVERS[0], ...RIVAL_DRIVERS];
  const drivers = Array.from({ length: RACE.kartCount }, (_, idx) => allLooks[idx % allLooks.length]);
  const youIndex = race.youIndex();
  current = {
    race,
    hand,
    phoneSeatIndex,
    drivers,
    youIndex,
    autopilot: null,
    online: true,
    room,
    lastControls: null,
    cleanup: () => {
      race.stop();
      room.leave?.();
    },
  };
  lastLitCount = 0;
  await circuit.showRace(race, drivers, youIndex);
  drawMap(drivers);
  show(null);
  for (const element of Object.values(hud)) element.hidden = false;
  gameMenu.settings.set({ menuButtonEnabled: true });
  hint.textContent = "Online race · Arrows or WASD to drive · Space to drift";
  if (phoneSeatIndex !== null) phones.tellControls();
}

/** The race over: the standings, after a moment watching the winner. */
async function finishRace() {
  const { race, drivers } = current;
  // Heard late, in a page that was out of sight: the room is in its next race already.
  if (current.online && race.stage() !== "done") return showRacing();
  const karts = kartsOf(race);
  const youIndex = youIndexOf();
  for (const element of Object.values(hud)) element.hidden = true;
  lightsPanel.hidden = true;
  sound.quiet();
  await wait(1800);
  // Left meanwhile, or another race started in the room: these standings are over.
  if (current?.race !== race || race.stage() !== "done") return;
  const place = race.placeOf(youIndex);
  document.getElementById("result-title").textContent = place === 1 ? "Winner!" : `${place}${ordinalOf(place)} place`;
  const table = document.getElementById("standings");
  const winnerSec = karts[race.order()[0]].finishedAtSec;
  table.replaceChildren(...race.order().map((kartIndex, index) => {
    const kart = karts[kartIndex];
    const row = document.createElement("tr");
    row.className = kartIndex === youIndex ? "is-you" : "";
    const timeCell = kart.finishedAtSec === null ? `Lap ${kart.lap}` : index === 0 ? timeText(kart.finishedAtSec) : `+${(kart.finishedAtSec - winnerSec).toFixed(2)}`;
    row.innerHTML = `<td>${index + 1}</td><td><span class="swatch" style="--swatch:${drivers[kartIndex].color}"></span></td><td>${timeCell}</td>`;
    row.children[1].append(drivers[kartIndex].title);
    return row;
  }));
  show("result");
}

let pointerHand = null;
function raceWithPointer() {
  pointerHand ??= createPointerHand(mount, input);
  startRace(pointerHand, null);
}

/** On Zaisma with a phone link: Zaisma's own window joins the phone, then the race starts with it as the wheel. */
async function raceWithPhone() {
  if (!motion?.setUp) return raceWithPointer();
  const { setup_status: setupStatus } = await motion.setUp({ controls: ["phone_remote"], maximum_person_count: 1 });
  const seat = phones.seats()[0] ?? null;
  if (setupStatus === "ready" && seat) {
    phones.tellControls();
    startRace(createPhoneHand(), seat.seat_index);
  } else raceWithPointer();
}

function drawLevels() {
  const container = document.getElementById("levels");
  container.replaceChildren(...Object.entries(RIVAL_LEVELS).map(([name, level]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = level.title;
    button.className = name === levelName ? "is-chosen" : "";
    button.onclick = () => {
      levelName = name;
      localStorage.setItem("kart_level", name);
      drawLevels();
    };
    return button;
  }));
}

let hasPhones = false;
function openTitle() {
  stopCurrentRace();
  sound.quiet();
  circuit.tour();
  for (const element of Object.values(hud)) element.hidden = true;
  lightsPanel.hidden = true;
  hint.textContent = "";
  callLine.replaceChildren();
  gameMenu.settings.set({ menuButtonEnabled: false });
  show("title");
}

try {
  await loadPhysics();
  circuitWorld = createCircuitWorld(definePhysicsWorld);
  kartDrivers = createKartDrivers(defineCharacterKind);
  circuit = await startCircuit({ mount });
  sound.listenFrom(circuit.camera);
  circuit.onFrame(stepRace);
  document.addEventListener("click", (event) => {
    if (event.target.closest?.("button")) sound.click();
  });
  // Every driver dressed before the title, so a race starts at once.
  for (const driver of [DRIVERS[0], ...RIVAL_DRIVERS]) await circuit.prepare(driver);
  await circuit.whenSmooth();
  await wait(Math.max(0, LOADER_LOOP_MS - performance.now()));
  hasPhones = Boolean(window.zaismaPhoneLink);
  document.getElementById("title-line").textContent = hasPhones ? "Hold your phone on its side like a steering wheel, screen toward you, and turn it to steer." : isTouch ? "Steer with your thumb, drift through the corners." : "Steer with the arrows, drift through the corners with Space.";
  drawLevels();
  const onlineButton = document.getElementById("online");
  if (window.Zaisma?.joinRoom && onlineButton) {
    onlineButton.hidden = false;
    onlineButton.onclick = () => startOnlineRace(() => window.Zaisma.joinRoom({ isListed: true, labels: { Level: RIVAL_LEVELS[levelName].title } }));
  }
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? raceWithPhone() : raceWithPointer());
  document.getElementById("settings-open").onclick = () => gameMenu.open("settings");
  document.getElementById("result-again").onclick = () => {
    if (current?.online) current.race.startAgain();
    else if (current?.phoneSeatIndex !== null && current?.phoneSeatIndex !== undefined) startRace(createPhoneHand(), current.phoneSeatIndex);
    else raceWithPointer();
  };
  document.getElementById("result-title-button").onclick = openTitle;
  if (window.Zaisma?.rooms?.linkedRoomCode && window.Zaisma?.joinRoom) {
    startOnlineRace(() => window.Zaisma.joinRoom({ roomCode: window.Zaisma.rooms.linkedRoomCode }));
  }
  window.__kart = {
    current: () => current,
    circuit: () => circuit,
    raceWithPointer,
    /** A race where the player's kart drives itself as a rival of this level would: for checks and pictures. */
    raceOnAutopilot: async (level = "pro") => {
      const { createRivalDriver } = await import("./rivals.js");
      pointerHand ??= createPointerHand(mount, input);
      return startRace(pointerHand, null, { autopilot: createRivalDriver({ level, lane: 0, seed: 99 }) });
    },
    openTitle,
    soundReport: () => sound.piece.report(),
  };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
