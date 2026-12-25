// Zaisma Beat Blades: real songs, each in a world made for its kind of music, and targets that come on its beat to be
// cut with two blades: a phone in each hand, each the blade in that hand. One phone is one blade that cuts every
// target; without phones the mouse or a finger is the blade. The rules are game.js's, the songs songs.js's (mapped by
// map-song.mjs), the blades' hands hands.js's; it's drawn by stage.js with each world in worlds/, and heard through
// sound.js.
import { startStage, WORLD_NAMES } from "./stage.js";
import { RULES, createRun, swordOf, distanceToSegment, impactShareOf, musicAt, rankOf } from "./game.js";
import { SONGS, WORLDS, chartUrlOf, songUrlOf } from "./songs.js";
import { HAND_REACH_SHARE, createMotionBlade, createPhoneBlade, createPointerBlade, listenToPhones } from "./hands.js";
import { createSound } from "./sound.js";
import { createInput } from "./pieces/@zaisma/input/index.js";
import { createGameMenu } from "./pieces/@zaisma/game-menu/index.js";

const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "songs", "result"].map((name) => [name, document.getElementById(name)]));
let shownScreen = "loading";
const show = (screenName) => {
  shownScreen = screenName;
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
  if (screenName !== "songs") sound.stopPreview();
  stage?.showChoices(screenName === "title" ? choiceList() : []);
  if (screenName !== "title") {
    stage?.pointAtChoice(null);
    // Off the title and out of a song, the blades rest.
    if (!current) stage?.showRun(null);
  }
  document.body.classList.toggle("is-title", screenName === "title");
};
const hud = document.getElementById("hud");
const popLayer = document.getElementById("pops");
const hint = document.getElementById("hint");
/** Two phones at most: one in each hand, or one each for two players. */
const MAXIMUM_PHONE_COUNT = 2;
/** How far ahead to read the phones: what the picture takes to reach the eye. */
const PHONE_LEAD_MS = 24;
/**
 * How late the camera's hands reach the game, in seconds: as Zaisma estimates it from how fast this computer reads the
 * camera; the rules' usual lag until the camera's first
 * bodies. A camera's swings are judged at the moment they were made, so a player cuts on the beat, not ahead of it.
 */
const cameraLagSec = () => {
  const lagMs = motion?.cameraLagMs?.();
  return typeof lagMs === "number" && lagMs > 0 ? lagMs / 1000 : RULES.cameraLateSec;
};
/** How long before the song starts that the run does: the first targets come out of the dark. */
const LEAD_IN_SEC = 1.4;
/** One loop of the loading animation, milliseconds: a quick load still shows it whole. */
const LOADER_LOOP_MS = 1200;
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: 1, camera_enabled: false });
const phones = listenToPhones();
const sound = createSound();
const input = createInput({ actions: { pause: { keys: ["KeyP"], gamepadButtons: ["start"], touchReachKind: "own_control", hintLabel: "Pause" } }, element: mount, settings: { mouseLookMode: "off", cursorMode: "system" } });
const gameMenu = createGameMenu({
  input,
  title: "Zaisma Beat Blades",
  settings: {
    menuButtonEnabled: false,
    menuButtonPlace: "bottom_left",
    playersEnabled: false,
    voiceSettingsEnabled: false,
    cameraSettingsEnabled: false,
    shiftLockSettingEnabled: false,
    graphicsSettingsEnabled: false,
    screenSettingsEnabled: false,
    accentColor: "#3ff5d8",
    accentTextColor: "#08151a",
    panelColor: "#150f22",
  },
  hooks: {
    opened: () => pause(),
    closed: () => resume(),
  },
});
sound.piece.bind.menu(gameMenu);

let stage = null;
/** The song on: { song, chart, run, blades: [blade], lastTips, lastSectionIndex, isPaused, autopilot }. */
let current = null;
let difficulty = "normal";
let chosenSong = null;

// ---- The title: geodes to cut, one for each way to play ----
/** "solo": one player, a phone in each hand (or one, or the mouse); "together": two players, a phone each. */
let mode = "solo";
const CHOICES = [
  { name: "solo", hand: "right" },
  { name: "together", hand: "left" },
];
/** Where the title's geodes float: side by side, or one over the other on a tall screen. */
function choiceList() {
  const isTall = mount.clientWidth < mount.clientHeight;
  return CHOICES.map((choice, index) => ({
    ...choice,
    sizeShare: isTall ? 1.05 : 1.6,
    place: isTall ? { x: 0, y: RULES.middleHeightM + 0.3 - index * 0.62 } : { x: (index - 0.5) * 0.8, y: RULES.middleHeightM + 0.08 },
  }));
}
/** The words under each geode follow it on the picture. */
function placeChoiceLabels() {
  for (const choice of choiceList()) {
    const label = document.querySelector(`[data-choice="${choice.name}"]`);
    const point = stage.screenPointOf({ x: choice.place.x, y: choice.place.y - RULES.targetRadiusM * choice.sizeShare * 0.78 });
    label.style.left = `${point.xShare * 100}%`;
    label.style.top = `${point.yShare * 100}%`;
  }
}
let titleTips = {};
let choosing = false;
/**
 * A choice on the title takes a deliberate slash, so moving the mouse or raising a phone never picks one: each blade
 * must have been steady on the screen a moment first (TITLE_ARM_MS); the mouse must hold its button (a finger is
 * always pressed); and the stroke must go right through a geode, in one side and out the other, near its middle and
 * fast (over its last TITLE_STROKE_MS).
 */
const TITLE_ARM_MS = 900;
const TITLE_STROKE_MS = 160;
const TITLE_SLASH_MPER_SEC = 4;
const TITLE_MIDDLE_SHARE_NUMBER = 0.6;
const titleStrokes = { left: { armedAtMs: 0, samples: [] }, right: { armedAtMs: 0, samples: [] } };
function armTitle() {
  const nowMs = performance.now();
  for (const stroke of Object.values(titleStrokes)) {
    stroke.armedAtMs = nowMs + TITLE_ARM_MS;
    stroke.samples.length = 0;
  }
}
/** On the title the blades are out: slash one through a geode to choose it. */
function stepTitle(deltaSec) {
  placeChoiceLabels();
  if (choosing) return;
  const nowMs = performance.now();
  const blades = titleBlades();
  const players = motion?.players({ lead_ms: PHONE_LEAD_MS }) ?? [];
  const reads = readBlades(blades, null, 0);
  const places = stage.choicePlaces();
  let pointed = null;
  for (const [index, read] of reads.entries()) {
    const blade = blades[index];
    const stroke = titleStrokes[read.hand];
    // A phone pointing away, or the mouse's button up, isn't slashing: it rests the blade's stroke and arms it again.
    const isOnScreen = blade.kind === "phone" ? blade.isOnScreenOf(players.find((each) => each.seat_index === blade.seatIndex)) : read.isOut;
    // A hand or a phone held still is the player waiting; a slash on the title is what moves.
    stage.setBlade(read.hand, read.tip, isOnScreen, read.handM, read.sword);
    titleTips[read.hand] = { ...read, isOut: isOnScreen };
    if (!isOnScreen) {
      stroke.armedAtMs = nowMs + TITLE_ARM_MS;
      stroke.samples.length = 0;
      continue;
    }
    // The geodes sit on the plane; a sword cuts one where its whole length shows over it, as in a song, a point where it shows.
    const points = read.edge ?? [read.tip];
    const placeOf = (each) => each.place;
    const distanceOf = (point, each) => Math.hypot(point.x - each.place.x, point.y - each.place.y);
    for (const each of places) if (points.some((point) => distanceOf(point, each) < each.radiusM)) pointed = each.name;
    const isSlashing = blade.kind === "pointer" ? blade.isPressed : true;
    const last = stroke.samples.at(-1);
    // A jump (the mouse coming into the window, a phone waking, a hand turning into a sword) starts the stroke again.
    if (!isSlashing || (last && (last.points.length !== points.length || Math.hypot(points[0].x - last.points[0].x, points[0].y - last.points[0].y) > 0.6))) stroke.samples.length = 0;
    if (!isSlashing) continue;
    stroke.samples.push({ points, atMs: nowMs });
    while (stroke.samples.length > 2 && nowMs - stroke.samples[1].atMs > TITLE_STROKE_MS) stroke.samples.shift();
    if (nowMs < stroke.armedAtMs || stroke.samples.length < 2) continue;
    const from = stroke.samples[0];
    const strokeSec = Math.max(0.001, (nowMs - from.atMs) / 1000);
    // Any place along the blade that went right through a geode, in one side and out the other, near its middle and fast.
    let slash = null;
    // A sword swung fast enough at its fastest place slashes with its whole length.
    const fastestMPerSec = Math.max(...points.map((to, pointIndex) => Math.hypot(to.x - from.points[pointIndex].x, to.y - from.points[pointIndex].y))) / strokeSec;
    if (fastestMPerSec < TITLE_SLASH_MPER_SEC) continue;
    for (const [pointIndex, to] of points.entries()) {
      const start = from.points[pointIndex];
      const speedMPerSec = fastestMPerSec;
      const each = places.find((one) => distanceOf(start, one) > one.radiusM && distanceOf(to, one) > one.radiusM && distanceToSegment(placeOf(one), start, to) < one.radiusM * TITLE_MIDDLE_SHARE_NUMBER);
      if (each) slash = { each, start, to, speedMPerSec };
    }
    if (!slash) continue;
    stroke.samples.length = 0;
    const gapX = slash.to.x - slash.start.x;
    const gapY = slash.to.y - slash.start.y;
    const lengthM = Math.max(1e-6, Math.hypot(gapX, gapY));
    chooseByCut(slash.each.name, { x: gapX / lengthM, y: gapY / lengthM }, impactShareOf(slash.speedMPerSec), blade.seatIndex ?? null);
    return;
  }
  for (const hand of ["left", "right"]) if (!reads.some((read) => read.hand === hand)) stage.setBlade(hand, { x: 0, y: 0 }, false);
  stage.pointAtChoice(pointed);
}
/** A geode cut (or its name pressed): it splits, and its way to play opens a moment later. */
function chooseByCut(name, swingDirection = { x: 0.2, y: -1 }, impactShareNumber = 0.6, seatIndex = null) {
  if (choosing) return;
  choosing = true;
  const cut = { impactShare: impactShareNumber, centerShare: 0.85, sideSign: 1, isPerfect: impactShareNumber > 0.5 };
  stage.cutChoice(name, swingDirection, cut);
  sound.cut(cut, 0);
  if (seatIndex !== null) phones.buzz(seatIndex, 40 + impactShareNumber * 40, 60 + impactShareNumber * 40);
  setTimeout(() => {
    choosing = false;
    mode = name;
    openSongs();
  }, 640);
}
/** The blades on the title: the phones already at the screen, or the mouse or a finger. */
function titleBlades() {
  return bladesForMotion() ?? bladesForPointer();
}

// ---- Songs: a tracklist, each song's shape at a glance, the chosen one big ----
const charts = new Map();
async function chartOf(song) {
  if (!charts.has(song.name)) {
    const reading = fetch(chartUrlOf(song)).then((response) => response.json());
    charts.set(song.name, reading);
    // One that didn't come is asked for again next time.
    reading.catch(() => charts.delete(song.name));
  }
  return charts.get(song.name);
}
const BEST_KEY = "zaisma_beat_blades_best";
const bestOf = (song) => (JSON.parse(localStorage.getItem(BEST_KEY) || "{}")[`${song.name}/${difficulty}`] ?? null);
function keepBest(song, run, rank) {
  const all = JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  const key = `${song.name}/${difficulty}`;
  if (!all[key] || all[key].score < run.score) all[key] = { score: run.score, rank };
  localStorage.setItem(BEST_KEY, JSON.stringify(all));
}
const timeText = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
/** A song's shape: how loud each part is across it, its drops marked. An SVG path in a 200 by 40 box. */
function shapeOf(chart, heightPx = 40) {
  const widthPx = 200;
  const yOf = (level) => heightPx - 4 - (level / 3) * (heightPx - 10);
  let line = `M0 ${heightPx}`;
  for (const [index, section] of chart.sections.entries()) {
    const fromX = (section.start_sec / chart.duration_sec) * widthPx;
    const toX = ((chart.sections[index + 1]?.start_sec ?? chart.duration_sec) / chart.duration_sec) * widthPx;
    line += ` L${fromX.toFixed(1)} ${yOf(section.energy_level).toFixed(1)} L${toX.toFixed(1)} ${yOf(section.energy_level).toFixed(1)}`;
  }
  line += ` L${widthPx} ${heightPx} Z`;
  const drops = chart.sections.filter((section) => section.is_drop).map((section) => `<line x1="${((section.start_sec / chart.duration_sec) * widthPx).toFixed(1)}" x2="${((section.start_sec / chart.duration_sec) * widthPx).toFixed(1)}" y1="0" y2="${heightPx}"/>`).join("");
  return `<svg viewBox="0 0 ${widthPx} ${heightPx}" preserveAspectRatio="none" aria-hidden="true"><path d="${line}"/><g class="drops">${drops}</g></svg>`;
}
async function openSongs() {
  setHint("");
  phones.showPointer();
  document.getElementById("songs-mode").textContent = mode === "together" ? "Together" : "Solo";
  const list = document.getElementById("tracks");
  list.replaceChildren();
  for (const [worldName, world] of Object.entries(WORLDS)) {
    if (!WORLD_NAMES.includes(worldName)) continue;
    const group = document.createElement("section");
    group.className = "world";
    group.innerHTML = `<h3>${world.title}<small>${world.style}</small></h3>`;
    for (const [index, song] of SONGS.filter((each) => each.world_name === worldName).entries()) {
      const row = document.createElement("button");
      row.className = "track";
      row.dataset.songName = song.name;
      row.innerHTML = `<span class="number">${String(index + 1).padStart(2, "0")}</span><span class="names"><b>${song.title}</b><small>${song.artist}</small></span><span class="shape"></span><span class="facts"></span><span class="best"></span>`;
      row.onclick = () => chooseSong(song, true);
      row.onpointerenter = () => sound.hover();
      group.append(row);
      chartOf(song).then((chart) => {
        row.querySelector(".shape").innerHTML = shapeOf(chart, 24);
        row.querySelector(".facts").textContent = `${Math.round(chart.beats_per_min)} bpm · ${timeText(chart.duration_sec)}`;
      });
    }
    list.append(group);
  }
  show("songs");
  await chooseSong(chosenSong ?? SONGS.find((song) => WORLD_NAMES.includes(song.world_name)), true);
}
async function chooseSong(song, isPreviewed) {
  chosenSong = song;
  for (const row of document.querySelectorAll(".track")) row.classList.toggle("is-chosen", row.dataset.songName === song.name);
  drawBests();
  document.getElementById("chosen-title").textContent = song.title;
  document.getElementById("chosen-artist").textContent = song.artist;
  document.getElementById("chosen-credit").textContent = `${song.license}`;
  const chart = await chartOf(song);
  if (chosenSong !== song) return;
  document.getElementById("chosen-facts").textContent = `${Math.round(chart.beats_per_min)} bpm · ${timeText(chart.duration_sec)} · ${chart.sections.filter((section) => section.is_drop).length || "no"} ${chart.sections.filter((section) => section.is_drop).length === 1 ? "drop" : "drops"}`;
  document.getElementById("chosen-shape").innerHTML = shapeOf(chart, 40);
  if (isPreviewed && shownScreen === "songs") {
    const drop = chart.sections.find((section) => section.is_drop);
    sound.preview(songUrlOf(song), drop ? Math.max(0, drop.start_sec - (60 / chart.beats_per_min) * 8) : chart.duration_sec * 0.3);
  }
}
function drawBests() {
  for (const row of document.querySelectorAll(".track")) {
    const best = bestOf(SONGS.find((song) => song.name === row.dataset.songName));
    row.querySelector(".best").textContent = best?.rank ?? "";
    row.querySelector(".best").dataset.rank = best?.rank ?? "";
  }
  const best = chosenSong ? bestOf(chosenSong) : null;
  document.getElementById("chosen-best").textContent = best ? `Best ${best.rank} · ${best.score.toLocaleString("en-US")}` : "";
}
function chooseDifficulty(name) {
  difficulty = name;
  for (const button of document.querySelectorAll("#difficulty button")) button.classList.toggle("is-chosen", button.dataset.difficulty === name);
  drawBests();
}

// ---- Points off a cut target ----
function popPoints(note, text, color, isBig) {
  const place = stage.screenPointOf(note.place);
  const pop = document.createElement("div");
  pop.className = isBig ? "pop is-big" : "pop";
  pop.textContent = text;
  pop.style.left = `${place.xShare * 100}%`;
  pop.style.top = `${place.yShare * 100}%`;
  pop.style.color = color;
  popLayer.append(pop);
  setTimeout(() => pop.remove(), 900);
}

let hintTimerNumber = 0;
function setHint(text, durationMs = 0) {
  clearTimeout(hintTimerNumber);
  hint.classList.toggle("is-leaving", !text);
  if (text) hint.textContent = text;
  if (durationMs) hintTimerNumber = setTimeout(() => setHint(""), durationMs);
}

// ---- Playing a song ----
async function playSong(song, blades, options = {}) {
  setHint("");
  show("loading");
  const [chart] = await Promise.all([fetch(chartUrlOf(song)).then((response) => response.json()), sound.load(songUrlOf(song)), wait(500)]);
  const run = createRun({ chart, difficulty, isOneBlade: blades.length === 1 });
  run.judgeLateSec = judgeLateSecOf(blades, options.autopilot);
  current = { song, chart, run, blades, mode, seatsKey: phones.seats().map((seat) => seat.seat_index).join(","), lastTips: {}, lastSectionIndex: -1, isPaused: false, autopilot: options.autopilot ?? null, startedMs: performance.now(), hasStabHint: false };
  stage.showRun(run);
  document.getElementById("song-title").textContent = song.title;
  document.getElementById("song-artist").textContent = song.artist;
  show(null);
  hud.hidden = false;
  document.body.classList.add("is-playing");
  document.body.classList.toggle("is-pointer", blades[0].kind === "pointer");
  gameMenu.settings.set({ menuButtonEnabled: true });
  if (blades[0].kind !== "pointer") {
    phones.tellControls();
    phones.hidePointer();
    if (!options.autopilot && blades.length === 2) setHint(mode === "together" ? "Amber cuts amber, teal cuts teal" : "Right hand cuts amber, left hand cuts teal", 4000);
  } else setHint(matchMedia("(pointer: coarse)").matches ? "Swipe through the targets the way their arrows point" : "Swing the mouse through the targets the way their arrows point", 5000);
  drawHud(true);
  sound.startSong(songUrlOf(song), -LEAD_IN_SEC);
  // Out of sight before it was ready: it waits for the player, as one already playing does.
  if (document.hidden) gameMenu.open("menu");
}

function pause() {
  if (!current || current.isPaused) return;
  current.isPaused = true;
  sound.pauseSong();
}
function resume() {
  if (!current || !current.isPaused) return;
  current.isPaused = false;
  sound.resumeSong(songUrlOf(current.song));
}

/** Where each blade is this frame, from its phone, the camera, the mouse or the autopilot. */
function readBlades(blades, autopilot, songSec) {
  const players = motion?.players({ lead_ms: PHONE_LEAD_MS }) ?? [];
  return blades.map((blade) => {
    if (autopilot) return { hand: blade.hand, ...autopilot(blade.hand, songSec), isOut: true };
    if (blade.kind === "motion") return { hand: blade.hand, ...blade.read(players), lateSec: cameraLagSec() };
    if (blade.kind === "phone") {
      const player = players.find((each) => each.seat_index === blade.seatIndex) ?? null;
      return { hand: blade.hand, tip: blade.tipOf(player), isOut: true, handM: null, thrust: null };
    }
    return { hand: blade.hand, tip: blade.tipOf(), isOut: blade.isOut, handM: null, thrust: null };
  });
}

/** A fast swing whooshes, once per swing: each blade's speed, and when it last whooshed. */
const whooshByHand = { left: { speedMPerSec: 0, atMs: 0 }, right: { speedMPerSec: 0, atMs: 0 } };
const WHOOSH_MPER_SEC = 5;
function listenForWhooshes(reads, lastTips, deltaSec) {
  const nowMs = performance.now();
  for (const read of reads) {
    const last = lastTips[read.hand];
    const each = whooshByHand[read.hand];
    // The fastest place along the blade, as it shows: a sword whips fastest at its tip, a point is its tip.
    const fromEdge = last?.edge ?? [last?.tip];
    const toEdge = read.edge ?? [read.tip];
    const speedMPerSec = last && last.isOut && read.isOut && fromEdge.length === toEdge.length ? Math.max(...toEdge.map((point, index) => Math.hypot(point.x - fromEdge[index].x, point.y - fromEdge[index].y))) / Math.max(0.001, deltaSec) : 0;
    if (speedMPerSec > WHOOSH_MPER_SEC && each.speedMPerSec <= WHOOSH_MPER_SEC && nowMs - each.atMs > 180) {
      each.atMs = nowMs;
      sound.whoosh(Math.min(1, (speedMPerSec - WHOOSH_MPER_SEC) / 8), read.tip.x / RULES.halfWidthM);
    }
    each.speedMPerSec = speedMPerSec;
  }
}

function stepFrame(deltaSec) {
  input.update(performance.now());
  if (current) return stepSong(deltaSec);
  if (shownScreen === "title") {
    const before = { ...titleTips };
    stepTitle(deltaSec);
    listenForWhooshes(Object.values(titleTips), before, deltaSec);
  }
}

function stepSong(deltaSec) {
  if (input.wasPressed("pause") && !current.isPaused) gameMenu.open("menu");
  const { run, chart } = current;
  const songSec = sound.songSec();
  const music = musicAt(chart, Math.max(0, songSec));
  stage.setMusic(songSec, songSec >= 0 ? music : null);
  if (!current.autopilot) followPlayers();
  const reads = readBlades(current.blades, current.autopilot, songSec);
  if (!current.autopilot) listenForWhooshes(reads, current.lastTips, deltaSec);
  const swings = [];
  for (const read of reads) {
    stage.setBlade(read.hand, read.tip, read.isOut, read.handM, read.sword);
    const last = current.lastTips[read.hand];
    // Each place along the blade from where it was to where it is: a sword's whole length, or a pointer's one tip.
    const fromEdge = last?.edge ?? [last?.tip];
    const toEdge = read.edge ?? [read.tip];
    // A sword in both frames is judged as a sword: its whole length, as it's drawn.
    const isSword = Boolean(last?.sword && read.sword);
    if (last && read.isOut && last.isOut && !current.isPaused && fromEdge.length === toEdge.length) swings.push({ hand: read.hand, fromEdge, toEdge, isSword, durationSec: deltaSec, thrust: read.thrust, lateSec: read.lateSec ?? 0 });
    current.lastTips[read.hand] = read;
  }
  // A blade not in play hides.
  for (const hand of ["left", "right"]) if (!reads.some((read) => read.hand === hand)) stage.setBlade(hand, { x: 0, y: 0 }, false);
  if (current.isPaused) return;
  // The first stab target coming, for hands in front of the camera: once a song.
  if (!current.hasStabHint && !current.autopilot && current.blades.some((blade) => blade.kind === "motion")) {
    const nextStab = run.notes.find((note) => note.cut_direction === "stab" && note.status === "coming");
    if (nextStab && nextStab.time_sec - songSec < 1.6) {
      current.hasStabHint = true;
      setHint("Stab straight into the rings", 2400);
    }
  }
  run.step(songSec, swings);
  // A drop lands: the world turns over.
  const sectionIndex = chart.sections.findLastIndex((section) => section.start_sec <= songSec);
  if (sectionIndex !== current.lastSectionIndex) {
    current.lastSectionIndex = sectionIndex;
    if (chart.sections[sectionIndex]?.is_drop) stage.drop();
  }
  for (const event of run.takeEvents()) if (current) onRunEvent(event);
  if (current) drawHud(false);
}

function onRunEvent(event) {
  const { run, blades } = current;
  stage.onEvent(event);
  const note = event.noteIndex === undefined ? null : run.notes[event.noteIndex];
  const bladeOf = (hand) => blades.find((blade) => blade.hand === hand) ?? blades[0];
  switch (event.kind) {
    case "cut": {
      sound.cut(event, note.place.x);
      popPoints(note, String(event.points), stage.world.bladeColors[run.isOneBlade ? "right" : note.hand], event.isPerfect);
      const blade = bladeOf(event.hand);
      if (blade.seatIndex !== null) phones.buzz(blade.seatIndex, 22 + event.impactShare * 40 + (event.isPerfect ? 15 : 0), 40 + event.impactShare * 55);
      break;
    }
    case "wrong_way": {
      sound.wrongWay(event.impactShare);
      popPoints(note, "Wrong way", "#ff6b6b", false);
      const blade = bladeOf(event.hand);
      if (blade.seatIndex !== null) phones.buzz(blade.seatIndex, 140, 100);
      break;
    }
    case "miss":
      sound.miss();
      hud.classList.remove("is-hurt");
      void hud.offsetWidth;
      hud.classList.add("is-hurt");
      break;
    case "multiplier_up":
      sound.multiplierUp();
      break;
    case "lost":
    case "done":
      finishSong(event.kind === "done");
      break;
  }
}

let shownScoreNumber = 0;
function drawHud(isFresh) {
  const { run, chart } = current;
  if (isFresh) shownScoreNumber = 0;
  // The score counts up to where it is.
  shownScoreNumber += Math.ceil((run.score - shownScoreNumber) * 0.25);
  document.getElementById("score").textContent = shownScoreNumber.toLocaleString("en-US");
  document.getElementById("combo").textContent = run.combo > 0 ? `${run.combo}` : "";
  const multiplier = document.getElementById("multiplier");
  if (multiplier.dataset.value !== String(run.multiplier)) {
    multiplier.dataset.value = String(run.multiplier);
    multiplier.querySelector("b").textContent = `×${run.multiplier}`;
    multiplier.classList.remove("is-up");
    void multiplier.offsetWidth;
    if (run.multiplier > 1) multiplier.classList.add("is-up");
  }
  // The ring fills toward the next step.
  let left = run.combo;
  let stepMultiplierNumber = 1;
  while (stepMultiplierNumber < 8 && left >= 8 * stepMultiplierNumber) {
    left -= 8 * stepMultiplierNumber;
    stepMultiplierNumber *= 2;
  }
  const fillShareNumber = stepMultiplierNumber >= 8 ? 1 : left / (8 * stepMultiplierNumber);
  multiplier.style.setProperty("--fill", String(fillShareNumber));
  document.getElementById("health").style.setProperty("--health", String(run.health / 100));
  document.getElementById("health").classList.toggle("is-low", run.health < 25);
  document.getElementById("progress").style.setProperty("--progress", String(Math.max(0, Math.min(1, sound.songSec() / chart.duration_sec))));
}

async function finishSong(isFinished) {
  const { run, song } = current;
  const finished = current;
  current = null;
  stage.showRun(null);
  hud.hidden = true;
  document.body.classList.remove("is-playing", "is-pointer");
  gameMenu.settings.set({ menuButtonEnabled: false });
  phones.showPointer();
  sound.done(isFinished);
  if (!isFinished) sound.stopSong();
  // Unless a song has started again by then: that one plays on.
  else setTimeout(() => current === null && sound.stopSong(), 2500);
  await wait(isFinished ? 900 : 300);
  const rank = isFinished ? rankOf(run) : null;
  if (rank && !finished.autopilot) keepBest(song, run, rank);
  document.getElementById("result-rank").textContent = rank ?? "Out";
  document.getElementById("result-rank").dataset.rank = rank ?? "out";
  document.getElementById("result-song").textContent = `${song.title} · ${song.artist}`;
  const cutPct = run.notes.length ? Math.round((run.cutCount / run.notes.length) * 100) : 0;
  const rows = [
    ["Score", run.score.toLocaleString("en-US")],
    ["Cut", `${cutPct}%`],
    ["Best combo", String(run.bestCombo)],
    ["Missed", String(run.missCount + run.wrongWayCount)],
  ];
  // Two players: who cut what, each in their blade's colour.
  if (finished.mode === "together" && finished.blades.length === 2) rows.push(["Amber", String(run.cutCountByHand.right), "right"], ["Teal", String(run.cutCountByHand.left), "left"]);
  document.getElementById("result-numbers").innerHTML = rows.map(([label, shownText, hand], index) => `<div style="--row-index:${index}"${hand ? ` class="is-${hand}"` : ""}><small>${label}</small><b>${shownText}</b></div>`).join("");
  document.getElementById("result-credit").textContent = `${song.title} by ${song.artist}, ${song.license}`;
  lastPlay = { song };
  show("result");
}

// ---- Who plays ----
let pointerBlade = null;
let lastPlay = null;
function bladesForPointer() {
  pointerBlade ??= createPointerBlade(mount, (xShare, yShare) => stage.planePointOf(xShare, yShare));
  return [pointerBlade];
}
/** The phones at the screen: two make a pair of blades, the first joined in the right hand; one is one blade. */
function bladesForPhones() {
  const seats = phones.seats().slice(0, MAXIMUM_PHONE_COUNT);
  if (seats.length >= 2) return [createPhoneBlade("right", seats[0].seat_index), createPhoneBlade("left", seats[1].seat_index)];
  if (seats.length === 1) return [createPhoneBlade("right", seats[0].seat_index)];
  return null;
}
/**
 * The blades from what zaismaMotion sees: a body in the camera's view is two blades, its hands, and a phone held in one
 * hand is that hand's blade instead; together, each of two players is one blade, the hand they swing with or their phone.
 * Without the camera, the phones.
 */
function bladesForMotion() {
  const players = (motion?.players({ lead_ms: PHONE_LEAD_MS }) ?? []).filter((player) => player.person_index !== null || player.seat_index !== null);
  const whoOf = (player) => ({ person_index: player.person_index ?? null, seat_index: player.seat_index ?? null });
  const seats = phones.seats();
  const seen = players.filter((player) => player.body);
  if (mode === "together" && players.length >= 2) {
    const bladeOf = (player, hand) => (player.body ? createMotionBlade(hand, whoOf(player), "swinging") : createPhoneBlade(hand, player.seat_index));
    return [bladeOf(players[0], "right"), bladeOf(players[1], "left")];
  }
  if (!seen.length) return bladesForPhones();
  const blades = [createMotionBlade("right", whoOf(seen[0]), "right"), createMotionBlade("left", whoOf(seen[0]), "left")];
  // A phone takes the hand it's held in (the right when it can't tell); a second takes the other.
  for (const seat of seats.slice(0, 2)) {
    const side = players.find((player) => player.seat_index === seat.seat_index)?.remote_hand_side;
    const takenHands = blades.filter((blade) => blade.kind === "phone").map((blade) => blade.hand);
    const hand = side && !takenHands.includes(side) ? side : ["right", "left"].find((each) => !takenHands.includes(each));
    if (!hand) break;
    blades[hand === "right" ? 0 : 1] = createPhoneBlade(hand, seat.seat_index);
  }
  return blades;
}
/** How late the blades' swings arrive at the latest: the camera's lateness while it holds one (the robot is never late). */
const judgeLateSecOf = (blades, autopilot) => (!autopilot && blades.some((blade) => blade.kind === "motion") ? cameraLagSec() : 0);
/** What holds each blade, as one line: changes when a phone joins or leaves. */
const holdersOf = (blades) => blades.map((blade) => `${blade.kind}:${blade.hand}:${blade.seatIndex ?? ""}`).join(",");
/**
 * Mid-song, the blades follow the players: a phone that joins takes its hand's blade from the camera or the mouse, one that
 * leaves hands it back, and a body the camera finds takes the blades from the mouse (a camera still starting, or turned on
 * mid-song). Never the other way: a moment the camera loses the player never hands the blades to the mouse.
 */
function followPlayers() {
  const seatsKey = phones.seats().map((seat) => seat.seat_index).join(",");
  const isBodyFound = current.blades[0].kind === "pointer" && (motion?.players({ lead_ms: PHONE_LEAD_MS }) ?? []).some((player) => player.body);
  if (seatsKey === current.seatsKey && !isBodyFound) return;
  current.seatsKey = seatsKey;
  const blades = bladesForMotion() ?? bladesForPointer();
  if (holdersOf(blades) === holdersOf(current.blades)) return;
  current.blades = blades;
  current.run.isOneBlade = blades.length === 1;
  current.run.judgeLateSec = judgeLateSecOf(blades, null);
  current.lastTips = {};
  document.body.classList.toggle("is-pointer", blades[0].kind === "pointer");
  if (blades[0].kind !== "pointer") {
    phones.tellControls();
    phones.hidePointer();
    setHint("");
  }
}
async function start() {
  sound.click();
  if (!motion?.setUp) return playSong(chosenSong, bladesForPointer());
  // The camera is all it asks for; a phone joins whenever someone has one. Turned down, a phone or the mouse plays.
  const { setup_status: setupStatus } = await motion.setUp({ controls: ["camera"], maximum_person_count: mode === "together" ? 2 : 1 });
  // The first reading of the players can take a moment after the window closes.
  let blades = bladesForMotion();
  for (let tryIndex = 0; setupStatus === "ready" && !blades && tryIndex < 20; tryIndex += 1) {
    blades = bladesForMotion();
    if (!blades) await wait(100);
  }
  playSong(chosenSong, blades ?? bladesForPointer());
}
function playAgain() {
  if (!lastPlay) return openSongs();
  playSong(lastPlay.song, bladesForMotion() ?? bladesForPointer());
}
function openTitle() {
  current = null;
  stage.showRun(null);
  sound.stopSong();
  hud.hidden = true;
  setHint("");
  titleTips = {};
  armTitle();
  setHint(bladesForMotion() || matchMedia("(pointer: coarse)").matches ? "Slash through one to choose" : "Hold the button and slash through one to choose");
  document.body.classList.remove("is-playing", "is-pointer");
  gameMenu.settings.set({ menuButtonEnabled: false });
  show("title");
  // Phones at the screen swing on the title too; their pointers come back on the song list.
  if (bladesForMotion()) phones.hidePointer();
}

/**
 * A robot player for pictures and checks: each blade waits beside its next target and swings through it the right
 * way on its moment, or drives into a stab target; skillShare from 0 to 1 is how often it's on time. It answers
 * { tip, handM, thrust } as a hand in front of the camera would.
 */
function createAutopilot({ skillShare: skillShareNumber = 0.95 } = {}) {
  const misses = new Set();
  const decided = new Set();
  return (hand, songSec) => {
    const { run } = current;
    const next = run.notes.find((note) => note.status === "coming" && (run.notes.length && (current.blades.length === 1 || note.hand === hand)) && note.time_sec > songSec - 0.15);
    const rest = { x: hand === "left" ? -0.5 : 0.5, y: 1.1 };
    const restReachM = 0.3;
    // Where a hand would be for this tip: the inverse of hands.js's reach onto the plane, at this reach.
    const handFor = (tip, reachM) => ({ x: tip.x / HAND_REACH_SHARE.x, y: (tip.y - RULES.middleHeightM) / HAND_REACH_SHARE.y, z: -reachM });
    // Its sword shows where the hand does and points ahead, a little up: its hilt swings through the target.
    const answer = (tip, reachM, thrust) => {
      // Its hilt shows on the place it aims at, the blade pointing from the eyes through it, so it meets a target there.
      const eye = RULES.eyeM;
      const away = { x: tip.x - eye.x, y: tip.y - eye.y, z: -RULES.cutPlaneDistanceM - eye.z };
      const awayM = Math.hypot(away.x, away.y, away.z);
      const sword = swordOf(tip, { x: away.x / awayM, y: away.y / awayM, z: away.z / awayM }, Math.max(0, reachM - 0.3));
      return { tip: sword.edge.at(-1), edge: sword.edge, sword, handM: handFor(tip, reachM), thrust };
    };
    if (!next) return answer(rest, restReachM, null);
    if (!decided.has(next.index)) {
      decided.add(next.index);
      if (Math.random() > skillShareNumber) misses.add(next.index);
    }
    const leftSec = next.time_sec - songSec;
    if (next.cut_direction === "stab") {
      // Drawn back in front of it, then driven in over the last fifth of a second.
      const driveShareNumber = Math.max(0, Math.min(1, 1 - leftSec / 0.2));
      const thrust = misses.has(next.index) ? null : { forwardM: driveShareNumber * 0.4, sideM: 0 };
      return answer({ x: next.place.x, y: next.place.y }, restReachM + driveShareNumber * 0.3, thrust);
    }
    const way = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0], up_left: [-0.71, 0.71], up_right: [0.71, 0.71], down_left: [-0.71, -0.71], down_right: [0.71, -0.71] }[next.cut_direction];
    const swingSec = 0.14;
    if (misses.has(next.index)) return answer({ x: next.place.x + way[1] * 0.6, y: next.place.y - way[0] * 0.6 }, restReachM, null);
    // Wound up behind the target, then through it, centred on its moment.
    const swingShareNumber = Math.max(-1, Math.min(1, -leftSec / swingSec));
    const reachM = 0.55;
    return answer({ x: next.place.x + way[0] * reachM * swingShareNumber, y: next.place.y + way[1] * reachM * swingShareNumber }, restReachM + 0.15 * (1 - Math.abs(swingShareNumber)), null);
  };
}

let hasPhones = false;
try {
  stage = await startStage({ mount, worldName: "cavern" });
  stage.onFrame(stepFrame);
  document.addEventListener("click", (event) => {
    if (event.target.closest?.("button") && !event.target.closest("#start")) sound.click();
  });
  await stage.whenSmooth();
  await document.fonts.load('40px "Unbounded"').catch(() => null);
  await wait(Math.max(0, LOADER_LOOP_MS - performance.now()));
  hasPhones = Boolean(window.zaismaPhoneLink);
  chooseDifficulty(difficulty);
  for (const button of document.querySelectorAll("#difficulty button")) button.onclick = () => chooseDifficulty(button.dataset.difficulty);
  for (const label of document.querySelectorAll("[data-choice]")) {
    label.onclick = () => chooseByCut(label.dataset.choice);
    label.onpointerenter = () => stage.pointAtChoice(label.dataset.choice);
    label.onpointerleave = () => stage.pointAtChoice(null);
  }
  openTitle();
  // Out of sight, no picture is drawn but the song would go on: it waits, with the menu open to go back in.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && current && !current.isPaused) gameMenu.open("menu");
  });
  document.getElementById("start").onclick = start;
  for (const button of document.querySelectorAll(".settings-open")) button.onclick = () => gameMenu.open("settings");
  document.getElementById("songs-back").onclick = () => {
    phones.showPointer();
    openTitle();
  };
  document.getElementById("result-again").onclick = playAgain;
  document.getElementById("result-songs").onclick = () => {
    phones.showPointer();
    openSongs();
  };
  addEventListener("resize", () => {
    if (shownScreen === "title" && !choosing) stage.showChoices(choiceList());
  });
  window.__blades = {
    current: () => current,
    stage: () => stage,
    /** A song played by the robot, for checks and pictures: by its name, with one blade or two. */
    playOnAutopilot(songName = "dead_space", { bladeCount = 2, skillShare: skillShareNumber = 0.95, atSec = null, difficultyName = null } = {}) {
      if (difficultyName) difficulty = difficultyName;
      const song = SONGS.find((each) => each.name === songName);
      const blades = bladeCount === 2 ? [createPhoneBlade("right", null), createPhoneBlade("left", null)] : [createPhoneBlade("right", null)];
      return playSong(song, blades, { autopilot: createAutopilot({ skillShare: skillShareNumber }) }).then(() => {
        if (atSec === null) return;
        for (const note of current.run.notes) if (note.time_sec < atSec) note.status = "cut";
        sound.startSong(songUrlOf(song), atSec);
      });
    },
    openTitle,
    openSongs,
    slowMotion: (share) => stage.setTimeShare(share),
    /** Cuts a title geode as a swing would: its name, and how hard, 0 to 1. */
    cutChoice: (name, impactShareNumber = 0.8) => chooseByCut(name, { x: 0.6, y: -0.8 }, impactShareNumber),
    soundReport: () => sound.piece.report(),
    songSec: () => sound.songSec(),
  };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
