// Zaisma Marsh Hunt: five waves of ducks, teal and geese over a misty marsh at dawn, shot from a blind by up to four
// hunters, each pointing their phone at the screen to aim. Without phones the mouse aims, a finger taps where to shoot,
// or a gamepad's stick moves the crosshair. The hunt is hunt.js's; who aims and how is hands.js's; it's drawn by
// play.js with the look in look/, and heard through sound.js.
import { startMarsh } from "./play.js";
import { BIRD_KINDS, HUNT, createHunt } from "./hunt.js";
import { POINTER_ACTIONS, createPhoneHand, createPointerHand, listenToPhones } from "./hands.js";
import { HUNTERS } from "./look/birds.js";
import { createSound } from "./sound.js";
import { createInput } from "./pieces/@zaisma/input/index.js";
import { createGameMenu } from "./pieces/@zaisma/game-menu/index.js";

const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "result"].map((name) => [name, document.getElementById(name)]));
const show = (screenName) => {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
};
const hud = Object.fromEntries(["scores", "wave"].map((name) => [name, document.getElementById(name)]));
const crosshairLayer = document.getElementById("crosshairs");
const popLayer = document.getElementById("pops");
const callLine = document.getElementById("call");
const hint = document.getElementById("hint");
const isTouch = matchMedia("(pointer: coarse)").matches;
/** The most hunters at once: one phone each. */
const MAXIMUM_HUNTER_COUNT = 4;
/** One loop of the loading animation, milliseconds: a quick load still shows it whole. */
const LOADER_LOOP_MS = 900;
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));
/**
 * A reload, seconds into it, timed to the recordings: each missing shell's sound starts at its moment and seats
 * RELOAD_SEAT_DELAY_SEC later (when the card and gun show it); the pump starts last, and its forward clack lands as
 * the hunt's own reload ends.
 */
const RELOAD_SHELL_AT_SEC = [0.02, 0.14, 0.26];
const RELOAD_SEAT_DELAY_SEC = 0.08;
const RELOAD_PUMP_AT_SEC = 0.38;

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_HUNTER_COUNT, camera_enabled: false });
const phones = listenToPhones();
const sound = createSound();
/** The mouse, keys, a gamepad and a finger, through the input piece: a finger gets a Reload button. */
const input = createInput({
  actions: POINTER_ACTIONS,
  element: mount,
  settings: { mouseLookMode: "off", cursorMode: "system", touchStickZonePct: 10 },
});
const gameMenu = createGameMenu({
  input,
  title: "Zaisma Marsh Hunt",
  settings: {
    menuButtonEnabled: false,
    menuButtonPlace: "bottom_left",
    playersEnabled: false,
    voiceSettingsEnabled: false,
    cameraSettingsEnabled: false,
    shiftLockSettingEnabled: false,
    graphicsSettingsEnabled: false,
    screenSettingsEnabled: false,
    accentColor: "#ffb21f",
    accentTextColor: "#1a1206",
    panelColor: "#1b2620",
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

let marsh = null;
/** The hunt on: { hunt, hunters: [{ hand, seatIndex, aim, crosshair }], autopilot }. */
let current = null;
let isPaused = false;
let huntNumber = 0;

let callTimerNumber = 0;
/** A big word in the middle, with smallText under it, on a band of colour or none. */
function showCall(text, smallText = "", color = null, durationMs = 1400) {
  const band = document.createElement("div");
  band.className = "band";
  band.textContent = text;
  band.style.setProperty("--band", color ?? "transparent");
  band.style.setProperty("--band-shadow", color ? "none" : "0 4px 30px rgba(0, 0, 0, 0.7)");
  callLine.classList.remove("is-leaving");
  callLine.replaceChildren(band);
  if (smallText) {
    const small = document.createElement("small");
    small.textContent = smallText;
    callLine.append(small);
  }
  clearTimeout(callTimerNumber);
  callTimerNumber = setTimeout(() => clearCall(), durationMs);
}
/** The call lifts away, then goes. */
function clearCall() {
  clearTimeout(callTimerNumber);
  if (!callLine.children.length) return;
  callLine.classList.add("is-leaving");
  callTimerNumber = setTimeout(() => {
    callLine.classList.remove("is-leaving");
    callLine.replaceChildren();
  }, 300);
}

let hintTimerNumber = 0;
/** The hint at the bottom: rises in, fades away before it's cleared. */
function setHint(text) {
  clearTimeout(hintTimerNumber);
  if (text) {
    hint.classList.remove("is-leaving");
    hint.textContent = text;
    return;
  }
  if (!hint.textContent) return;
  hint.classList.add("is-leaving");
  hintTimerNumber = setTimeout(() => {
    hint.textContent = "";
    hint.classList.remove("is-leaving");
  }, 600);
}

/** Points rising off a hit bird, where it was on the picture, in the hunter's colour. */
function popPoints(bird, text, color) {
  const place = marsh.screenPointOf(bird);
  if (!place) return;
  const pop = document.createElement("div");
  pop.className = "pop";
  pop.textContent = text;
  pop.style.left = `${place.xShare * 100}%`;
  pop.style.top = `${place.yShare * 100}%`;
  pop.style.color = color;
  popLayer.append(pop);
  setTimeout(() => pop.remove(), 1100);
}

/** A crosshair on the picture: a ring with a gap at each quarter and a dot, in the hunter's colour. */
function createCrosshair(color, label) {
  const element = document.createElement("div");
  element.className = "crosshair";
  element.style.setProperty("--hunter", color);
  element.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="17" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="6"/><circle cx="32" cy="32" r="17" fill="none" stroke="var(--hunter)" stroke-width="3" stroke-dasharray="20.7 6" stroke-dashoffset="13.4"/><path d="M32 4V18M32 46V60M4 32H18M46 32H60" stroke="rgba(0,0,0,0.55)" stroke-width="5" stroke-linecap="round"/><path d="M32 4V18M32 46V60M4 32H18M46 32H60" stroke="var(--hunter)" stroke-width="2.6" stroke-linecap="round"/><circle cx="32" cy="32" r="2.6" fill="var(--hunter)" stroke="rgba(0,0,0,0.6)" stroke-width="1"/></svg>`;
  if (label) {
    const tag = document.createElement("b");
    tag.textContent = label;
    element.append(tag);
  }
  crosshairLayer.append(element);
  return element;
}

/** The scores along the top, one card each, and the shells for each hunter. */
function drawScores() {
  const { hunt, hunters } = current;
  hud.scores.replaceChildren(...hunt.players.map((player, index) => {
    const card = document.createElement("div");
    card.className = "score";
    card.style.setProperty("--hunter", HUNTERS[index].color);
    card.innerHTML = `<span class="name"></span><b>0</b><i class="multiplier is-off"></i><span class="shells"></span>`;
    card.querySelector(".name").textContent = hunters.length > 1 ? HUNTERS[index].title : "Score";
    card.querySelector(".shells").append(...Array.from({ length: HUNT.shellCount }, () => document.createElement("i")));
    card.dataset.shellCount = String(HUNT.shellCount);
    card.dataset.score = "0";
    return card;
  }));
}

/** The shells a hunter has in, as their card shows them: during a reload, those already thumbed in. */
function shellsShownOf(player, hunter) {
  return hunter.reload ? hunter.reload.shellsAtStart + hunter.reload.loadedCount : player.shellsLeft;
}

/** A reload played out: shells in one by one with a click each, then the pump, on the gun and the card. */
function advanceReloads() {
  const { hunt, hunters } = current;
  hunt.players.forEach((player, index) => {
    const hunter = hunters[index];
    const reload = hunter.reload;
    if (!reload) return;
    const intoSec = player.reloadLeftSec > 0 ? HUNT.reloadDurationSec - player.reloadLeftSec : Infinity;
    while (reload.heardCount < reload.missingCount && intoSec >= RELOAD_SHELL_AT_SEC[reload.heardCount]) {
      sound.shellIn(reload.heardCount);
      reload.heardCount += 1;
    }
    while (reload.loadedCount < reload.heardCount && intoSec >= RELOAD_SHELL_AT_SEC[reload.loadedCount] + RELOAD_SEAT_DELAY_SEC) {
      if (index === 0) marsh.loadShell();
      reload.loadedCount += 1;
    }
    if (!reload.isPumped && intoSec >= RELOAD_PUMP_AT_SEC) {
      sound.pump();
      if (index === 0) marsh.pump();
      if (hunter.seatIndex !== null) phones.buzz(hunter.seatIndex, 50, 40);
      reload.isPumped = true;
    }
    // The card keeps the shells shown until the hunt has them back in too.
    if (reload.isPumped && player.reloadLeftSec === 0) hunter.reload = null;
  });
}

function drawHud() {
  const { hunt, hunters } = current;
  hunt.players.forEach((player, index) => {
    const card = hud.scores.children[index];
    const scoreText = player.score.toLocaleString("en-US");
    const scoreTag = card.querySelector("b");
    if (scoreTag.textContent !== scoreText) {
      scoreTag.textContent = scoreText;
      if (player.score > Number(card.dataset.score)) {
        scoreTag.classList.remove("is-bumped");
        void scoreTag.offsetWidth;
        scoreTag.classList.add("is-bumped");
      }
      card.dataset.score = String(player.score);
    }
    const multiplier = hunt.multiplierOf(player);
    const multiplierTag = card.querySelector(".multiplier");
    if (multiplier > 1) multiplierTag.textContent = `×${multiplier}`;
    multiplierTag.classList.toggle("is-off", multiplier <= 1);
    // Shells: a spent one flips out, a loaded one drops in.
    const shownCount = shellsShownOf(player, hunters[index]);
    const wasCount = Number(card.dataset.shellCount);
    if (shownCount !== wasCount) {
      [...card.querySelector(".shells").children].forEach((shell, shellIndex) => {
        const isIn = shellIndex < shownCount;
        const wasIn = shellIndex < wasCount;
        shell.className = isIn ? (wasIn ? "" : "is-loaded") : wasIn ? "is-spent is-ejected" : "is-spent";
      });
      card.dataset.shellCount = String(shownCount);
    }
  });
  const stage = hunt.stage();
  const leftSec = stage === "flying" ? Math.max(0, Math.ceil(HUNT.waveDurationSec - hunt.stageClockSec())) : null;
  hud.wave.querySelector("b").textContent = `Wave ${hunt.waveIndex() + 1}/${HUNT.waveCount}`;
  hud.wave.querySelector("small").textContent = leftSec === null ? "" : `0:${String(leftSec).padStart(2, "0")}`;
}

/** Where each hunter aims this frame, and what they pressed. */
function readHunters(deltaSec) {
  const players = motion?.players({ lead_ms: 16 }) ?? [];
  return current.hunters.map((hunter, index) => {
    if (current.autopilot) return current.autopilot(index, deltaSec);
    if (hunter.hand.kind === "phone") {
      const player = players.find((each) => each.seat_index === hunter.seatIndex) ?? null;
      return hunter.hand.read(player, phones.heldButtons(hunter.seatIndex), deltaSec);
    }
    return hunter.hand.read(null, [], deltaSec);
  });
}

/** Each frame, before the marsh draws: the hunt moved on, its moments heard and shown, the crosshairs and numbers updated. */
function stepHunt(deltaSec) {
  if (!current) return;
  const { hunt, hunters } = current;
  const reads = readHunters(deltaSec);
  const actions = reads.map((read, index) => {
    hunters[index].aim = read;
    const crosshair = hunters[index].crosshair;
    crosshair.style.transform = `translate(${read.xShare * mount.clientWidth}px, ${read.yShare * mount.clientHeight}px)`;
    crosshair.classList.toggle("is-off", !read.isOnScreen);
    // An empty gun reloads by itself on the next trigger pull.
    const player = hunt.players[index];
    const isEmptyPull = read.isFirePressed && player.shellsLeft === 0 && player.reloadLeftSec <= 0;
    return { ...marsh.aimRayAt(read.xShare, read.yShare), isFirePressed: read.isFirePressed && !isEmptyPull, isReloadPressed: read.isReloadPressed || isEmptyPull, isEmptyPull };
  });
  if (!isPaused && hunt.stage() !== "done") {
    for (const [index, action] of actions.entries()) if (action.isEmptyPull) sound.empty(index);
    hunt.step(deltaSec, actions);
  }
  // Alone, the gun follows the crosshair.
  if (hunters.length === 1 && hunt.stage() !== "done") marsh.setGun(true, hunters[0].aim?.xShare ?? 0.5, hunters[0].aim?.yShare ?? 0.5);
  for (const event of hunt.takeEvents()) onHuntEvent(event);
  if (!current) return;
  advanceReloads();
  if (hunt.stage() !== "done") drawHud();
}

function onHuntEvent(event) {
  const { hunt, hunters } = current;
  const hunter = event.playerIndex === undefined ? null : hunters[event.playerIndex];
  const bird = event.birdIndex === undefined ? null : hunt.birds[event.birdIndex];
  const buzz = (durationMs, strongPct) => hunter && hunter.seatIndex !== null && phones.buzz(hunter.seatIndex, durationMs, strongPct);
  marsh.onEvent(event);
  switch (event.kind) {
    case "wave_start":
      // A fresh wave fills every gun: a reload still going ends quietly, the gun back up to aim.
      for (const [index, each] of hunters.entries()) if (each.reload) {
        each.reload = null;
        if (index === 0) marsh.pump();
      }
      marsh.setWave(event.waveIndex);
      sound.setMorning(event.waveIndex);
      sound.waveStart();
      showCall(`Wave ${event.waveIndex + 1}`, event.waveIndex === 1 ? "Spare the herons" : event.waveIndex === HUNT.waveCount - 1 ? "Last wave" : "", null, 1800);
      break;
    case "wave_go":
      sound.waveGo();
      break;
    case "flush":
    case "arrive":
      sound.arrive(bird, event.kind === "flush");
      if (bird.kindName === "golden") showCall("Golden duck!", "", "#ffcf3a", 1200);
      break;
    case "shot": {
      const sideShareNumber = hunters.length > 1 ? (event.playerIndex / (hunters.length - 1)) * 2 - 1 : 0.2;
      sound.shot(sideShareNumber);
      marsh.kick(hunters.length === 1);
      buzz(90, 85);
      hunter.crosshair.classList.remove("is-firing");
      void hunter.crosshair.offsetWidth;
      hunter.crosshair.classList.add("is-firing");
      break;
    }
    case "reload":
      hunter.reload = { shellsAtStart: hunt.players[event.playerIndex].shellsLeft, missingCount: HUNT.shellCount - hunt.players[event.playerIndex].shellsLeft, heardCount: 0, loadedCount: 0, isPumped: false };
      if (event.playerIndex === 0) marsh.startReload();
      buzz(30, 25);
      break;
    case "hit":
      sound.hit(bird, false);
      popPoints(bird, `+${event.points}`, HUNTERS[event.playerIndex].color);
      if (event.streak > 0 && event.streak % HUNT.streakStepCount === 0 && event.multiplier < HUNT.maximumMultiplier + 1) {
        const nextMultiplier = hunt.multiplierOf(hunt.players[event.playerIndex]);
        if (nextMultiplier > 1) {
          sound.streak();
          showCall(`×${nextMultiplier}`, "", HUNTERS[event.playerIndex].color, 900);
        }
      }
      buzz(70, 50);
      break;
    case "double":
      sound.double();
      showCall(event.count > 2 ? "Triple!" : "Double!", `+${event.points}`, HUNTERS[event.playerIndex].color, 1100);
      break;
    case "protected_hit":
      sound.hit(bird, true);
      popPoints(bird, String(event.points), "#ff5a4a");
      showCall("Heron!", String(event.points), "#d8382c", 1500);
      buzz(320, 100);
      break;
    case "splash":
      sound.splash(bird);
      break;
    case "wave_end": {
      const shareNumber = event.birdCount ? event.downedCount / event.birdCount : 0;
      sound.waveEnd(shareNumber >= 0.5);
      showCall(shareNumber >= 0.9 ? "Clean sweep!" : `${event.downedCount}/${event.birdCount}`, "", shareNumber >= 0.9 ? "#ffcf3a" : null, 2000);
      break;
    }
    case "done":
      finishHunt();
      break;
  }
}

/** Starts a hunt for these hunters: each { hand, seatIndex } (a seat for a phone, null otherwise). */
function startHunt(hunterHands, { autopilot = null } = {}) {
  huntNumber += 1;
  if (!autopilot) lastHunterHands = hunterHands;
  crosshairLayer.replaceChildren();
  popLayer.replaceChildren();
  const hunt = createHunt({ playerCount: hunterHands.length, seed: huntNumber * 7 + 1 });
  const hunters = hunterHands.map((hunter, index) => ({ ...hunter, aim: null, reload: null, crosshair: createCrosshair(HUNTERS[index].color, hunterHands.length > 1 ? String(index + 1) : "") }));
  current = { hunt, hunters, autopilot };
  marsh.showHunt(hunt);
  marsh.setGun(hunters.length === 1);
  drawScores();
  show(null);
  for (const element of Object.values(hud)) element.hidden = false;
  // The solo hunter's shells show on their score card; a phone's on theirs.
  document.body.classList.add("is-hunting");
  document.body.classList.toggle("is-pointer", hunters.some((hunter) => hunter.hand.kind === "pointer") && !isTouch);
  gameMenu.settings.set({ menuButtonEnabled: true });
  const isPhone = hunters[0].hand.kind === "phone";
  setHint(isPhone ? "" : isTouch ? "Tap to shoot" : "Click to shoot · R to reload");
  hintTimerNumber = setTimeout(() => setHint(""), 5000);
  if (isPhone) {
    phones.tellControls();
    phones.hidePointer();
  }
}

/** The hunt over: the scores, birds by kind, aim and best streak for each hunter. */
async function finishHunt() {
  const { hunt, hunters } = current;
  for (const element of Object.values(hud)) element.hidden = true;
  document.body.classList.remove("is-hunting", "is-pointer");
  setHint("");
  marsh.setGun(false);
  phones.showPointer();
  const order = [...hunt.players].sort((first, second) => second.score - first.score);
  const winner = order[0];
  sound.done(hunters.length === 1 || winner.score > 0);
  marsh.celebrate(HUNTERS[winner.index].color);
  await wait(1600);
  document.getElementById("result-title").textContent = hunters.length === 1 ? winner.score.toLocaleString("en-US") : order[1].score === winner.score ? "Tie" : `${HUNTERS[winner.index].title} wins`;
  const table = document.getElementById("tally");
  const kindNames = Object.keys(BIRD_KINDS).filter((kindName) => !BIRD_KINDS[kindName].isProtected);
  const head = document.createElement("tr");
  head.innerHTML = `<th></th><th>Score</th>${kindNames.map((kindName) => `<th>${BIRD_KINDS[kindName].title}</th>`).join("")}<th>Aim</th><th>Streak</th>`;
  table.replaceChildren(head, ...order.map((player, rowIndex) => {
    const row = document.createElement("tr");
    row.style.setProperty("--row-index", String(rowIndex + 1));
    row.style.setProperty("--hunter", HUNTERS[player.index].color);
    const aimPct = player.shotCount ? Math.round((player.hitCount / player.shotCount) * 100) : 0;
    row.innerHTML = `<td><span class="swatch"></span>${HUNTERS[player.index].title}</td><td><b>${player.score.toLocaleString("en-US")}</b></td>${kindNames.map((kindName) => `<td>${player.downedByKind[kindName] ?? 0}</td>`).join("")}<td>${aimPct}%</td><td>${player.bestStreak}</td>`;
    if (player.protectedHitCount > 0) row.title = `${player.protectedHitCount} heron${player.protectedHitCount > 1 ? "s" : ""} shot`;
    return row;
  }));
  current = null;
  show("result");
}

let pointerHand = null;
/** Who hunted last, for Hunt again: the same phones if they're still here. */
let lastHunterHands = null;
function huntWithPointer() {
  pointerHand ??= createPointerHand(mount, input);
  startHunt([{ hand: pointerHand, seatIndex: null }]);
}

/** On Zaisma with a phone link: Zaisma's own window joins the phones, then the hunt starts with a hunter for each. */
async function huntWithPhones() {
  if (!motion?.setUp) return huntWithPointer();
  const { setup_status: setupStatus } = await motion.setUp({ controls: ["phone_remote"], maximum_person_count: MAXIMUM_HUNTER_COUNT });
  const seats = phones.seats().slice(0, MAXIMUM_HUNTER_COUNT);
  if (setupStatus === "ready" && seats.length) startHunt(seats.map((seat) => ({ hand: createPhoneHand(), seatIndex: seat.seat_index })));
  else huntWithPointer();
}
function huntAgain() {
  if (lastHunterHands?.[0]?.seatIndex !== null && lastHunterHands?.length) {
    const seats = new Set(phones.seats().map((seat) => seat.seat_index));
    const still = lastHunterHands.filter((hunter) => seats.has(hunter.seatIndex));
    if (still.length) return startHunt(still.map((hunter) => ({ hand: createPhoneHand(), seatIndex: hunter.seatIndex })));
  }
  huntWithPointer();
}

let hasPhones = false;
function openTitle() {
  current = null;
  crosshairLayer.replaceChildren();
  popLayer.replaceChildren();
  marsh.showHunt(null);
  marsh.setGun(false);
  marsh.setWave(0);
  for (const element of Object.values(hud)) element.hidden = true;
  setHint("");
  clearCall();
  document.body.classList.remove("is-hunting", "is-pointer");
  gameMenu.settings.set({ menuButtonEnabled: false });
  show("title");
}

/**
 * A robot hunter for pictures and checks: aims at the nearest flying bird it can see, leading it, and fires when it's
 * on; skillDeg is how far off its aim wanders.
 */
function createAutopilot({ skillDeg = 1.2 } = {}) {
  const aims = [];
  let wanderSec = 0;
  return (hunterIndex, deltaSec) => {
    const { hunt } = current;
    const player = hunt.players[hunterIndex];
    aims[hunterIndex] ??= { xShare: 0.5, yShare: 0.45, holdSec: 0 };
    const aim = aims[hunterIndex];
    wanderSec += deltaSec;
    const targets = hunt.birds.filter((bird) => bird.status === "flying" && bird.flightSec > 0.3 && !BIRD_KINDS[bird.kindName].isProtected);
    let best = null;
    for (const bird of targets) {
      const distanceM = Math.hypot(bird.x, bird.y - 1.7, bird.z);
      const leadSec = distanceM / HUNT.shotSpeedMPerSec;
      const place = marsh.screenPointOf({ x: bird.x + (bird.velocityX + bird.jinkX) * leadSec, y: bird.y + (bird.velocityY + bird.jinkY) * leadSec, z: bird.z + bird.velocityZ * leadSec });
      if (!place || place.xShare < 0.02 || place.xShare > 0.98 || place.yShare < 0.02 || place.yShare > 0.92) continue;
      const gapShareNumber = Math.hypot(place.xShare - aim.xShare, place.yShare - aim.yShare) + hunterIndex * 0.1 * (bird.index % 2);
      if (!best || gapShareNumber < best.gap) best = { place, gap: gapShareNumber };
    }
    if (best) {
      const wobbleShareNumber = (skillDeg / 56) * 0.5;
      const shareNumber = 1 - Math.exp(-deltaSec * 9);
      aim.xShare += (best.place.xShare + Math.sin(wanderSec * 3.1 + hunterIndex) * wobbleShareNumber - aim.xShare) * shareNumber;
      aim.yShare += (best.place.yShare + Math.cos(wanderSec * 2.7 + hunterIndex) * wobbleShareNumber - aim.yShare) * shareNumber;
    }
    aim.holdSec += deltaSec;
    const isOn = best && best.gap < 0.03 && aim.holdSec > 0.32;
    if (isOn) aim.holdSec = 0;
    return { xShare: aim.xShare, yShare: aim.yShare, isOnScreen: true, isFirePressed: Boolean(isOn) && player.shellsLeft > 0, isReloadPressed: player.shellsLeft === 0 && player.reloadLeftSec <= 0 };
  };
}

try {
  marsh = await startMarsh({ mount });
  sound.listenFrom(marsh.camera);
  marsh.onFrame(stepHunt);
  document.addEventListener("click", (event) => {
    if (event.target.closest?.("button")) sound.click();
  });
  // Every kind of bird and the gun shown once before the title, so the first wave starts smooth.
  const warmUp = createHunt({ playerCount: 1, seed: 5 });
  marsh.showHunt(warmUp);
  await marsh.whenSmooth();
  marsh.showHunt(null);
  // The two fonts in before anything's written in them.
  await Promise.all([document.fonts.load('40px "Rye"'), document.fonts.load('17px "IM Fell English"')]).catch(() => null);
  await wait(Math.max(0, LOADER_LOOP_MS - performance.now()));
  hasPhones = Boolean(window.zaismaPhoneLink);
  show("title");
  document.getElementById("start").onclick = () => (hasPhones ? huntWithPhones() : huntWithPointer());
  document.getElementById("settings-open").onclick = () => gameMenu.open("settings");
  document.getElementById("result-again").onclick = huntAgain;
  document.getElementById("result-title-button").onclick = openTitle;
  window.__hunt = {
    current: () => current,
    marsh: () => marsh,
    huntWithPointer,
    /** A hunt played by robot hunters, for checks and pictures: hunterCount of them, aiming as well as skillDeg. */
    huntOnAutopilot(hunterCount = 1, skillDeg = 1.2) {
      pointerHand ??= createPointerHand(mount, input);
      startHunt(Array.from({ length: hunterCount }, () => ({ hand: pointerHand, seatIndex: null })), { autopilot: createAutopilot({ skillDeg }) });
    },
    openTitle,
    soundReport: () => sound.piece.report(),
    isSoundOn: () => sound.piece.settings.get("soundEnabled"),
  };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
