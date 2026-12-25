// Sword fight on Zaisma: Play asks Zaisma's setup window for the phone held as the sword and the camera
// (window.zaismaMotion.setUp), then the warm-up yard's guide (ready.js) has the player try both on a practice partner; then the courtyard, where the
// player walks into a ring to pick a fight: the ladder, five rivals one after another; a duel with whoever else steps
// in; or a private fight with a friend. Without a phone the mouse, or a finger, holds the sword. Everything the
// fighters do is in play.js; the courtyard in lobby.js; the rivals in rivals.js; the look in look/.
//
// On a couch, a second controller or a phone held as one splits the screen at once: a duel between the two players,
// each over their own fighter's shoulder, the guest's half holding their card until they press to fight.
import { CAMERA_PLACE, startFight } from "./play.js";
import { startLobby } from "./lobby.js";
import { createSound } from "./sound.js";
import { COURTYARD_LABELS } from "./online.js";
import { createPointerSword } from "./pointer.js";
import { createControls, createGuestControls } from "./controls.js";
import { createSplitScreen, splitPlaces } from "./pieces/@zaisma/input/index.js";
import { PRACTICE_PARTNER, RIVALS } from "./rivals.js";
import { isCameraOn, isPhoneConnected, startGuide } from "./ready.js";
import { createLadderAchievements } from "./achievements.js";
import { hideSides, showBanner, showCall, showHint, showSides } from "./hud.js";

const mount = document.getElementById("game");
const screens = Object.fromEntries(["loading", "title", "card", "result"].map((name) => [name, document.getElementById(name)]));
const query = new URLSearchParams(location.search);
/** Which screen shows: one at a time, or none while fighting. */
function show(screenName) {
  for (const [name, element] of Object.entries(screens)) element.hidden = name !== screenName;
}
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
const players = () => (motion ? motion.players({ lead_ms: 16 }) : []);
// The phone and the camera come with Zaisma's setup window (openWarmUp); until then, no camera is asked for.
if (motion) motion.open({ maximum_person_count: 1, camera_enabled: false });
const pointer = createPointerSword(mount);
const controls = createControls();
const sound = createSound();
document.addEventListener("click", (event) => {
  if (event.target.closest?.("button")) sound.click();
});
/** The couch's split screen: the first player's view, and a guest's beside it with their card until they press. */
const splitScreen = createSplitScreen({ couch: controls.couch, element: mount, joinActionName: "join", hasLeadPlayer: true, leadInput: controls.input, hooks: { seatPlaying: (seat) => guestPressed(seat) } });
/** The guest's seat while a duel at the screen is on. */
let versusSeat = null;
const isTouch = matchMedia("(pointer: coarse)").matches;
const holdLine = motion
  ? "Hold your phone like a sword's grip and stand where the camera sees you."
  : isTouch
    ? "Drag to swing your sword. Hold it across a cut to parry."
    : "Your mouse is the sword: sweep it to cut, hold it across a cut to parry.";
/** The other controls, shown under the first fight. */
const moveLine = motion
  ? "Step in, out and aside for real. Hold the phone's trigger for a heavy cut."
  : isTouch
    ? "The stick steps in, out and aside. Heavy is on the right."
    : "W and S step in and out, A and D step aside. Hold the right button for a heavy cut.";

let rivalIndex = Number(query.get("rival") ?? 0) % RIVALS.length;
let names = ["You", RIVALS[rivalIndex].title];
let fighting = null;
/** The courtyard while the player walks it, and the room it's in; the room of an online fight. */
let lobby = null;
let courtyardRoom = null;
let fightRoom = null;
const rooms = window.Zaisma?.rooms ?? null;
const leaveButton = document.getElementById("leave");
const gear = document.getElementById("gear");
/**
 * How this player plays: "motion" (a phone and the camera, set up in the warm-up yard) or "keys" (mouse, keys, touch).
 * Outside Zaisma there's no phone or camera to ask for; ?guide=1 shows the guide there anyway, for its look.
 */
let playKind = motion || query.has("guide") ? "motion" : "keys";
/** The warm-up yard's guide while it's open. */
let guide = null;
/** The motion controls this game plays with, as Zaisma's setup window sets them up. */
const MOTION_CONTROLS = ["tracked_tool"];
/** Whether the player may fight now: with motion, only once Zaisma's setup window says the phone and the camera work. */
const isReady = () => playKind === "keys" || !motion || motion.setupStatus() === "ready";

/**
 * Zaisma's own cursor for the phone, over the game: shown on every screen with something to press (the title, the guide,
 * the courtyard, the results), so a phone steers them as it steers Zaisma's page; put away while the phone is the sword
 * in a fight. With mouse and keys it stays, for a phone that only steers.
 */
function setPhoneCursor(isShown) {
  const link = window.zaismaPhoneLink;
  setPhoneWalking(false);
  if (isShown || playKind !== "motion") link?.showPointer?.();
  else link?.hidePointer?.();
}

/**
 * The courtyard is walked, not pointed at: the phone held as the sword turns into a controller there, its stick walking the
 * player, and back into the sword (setPhoneCursor) on every other screen.
 */
function setPhoneWalking(isWalking) {
  const link = window.zaismaPhoneLink;
  controls.setPhoneWalking(isWalking && playKind === "motion");
  if (playKind !== "motion" || !link?.showFace) return;
  for (const seat of link.seats?.() ?? []) if (seat.is_connected && seat.phone_role === "remote") link.showFace(seat.seat_index, isWalking ? "controller" : "game");
  if (isWalking) link.hidePointer?.();
}

const achievements = createLadderAchievements();

/** Every event of the fights so far, newest last: for a test to read. */
const heardEvents = [];
function heard(event) {
  heardEvents.push(event);
  guide?.heard(event);
  const state = fighting.state();
  const myIndex = state.myFighterIndex === 1 ? 1 : 0;
  if (!guide && !versusSeat && !state.isOnline) achievements.heard(event, myIndex);
  if (event.eventKind === "clash" && event.isDisarm) showCall("Disarmed", event.parriedFighterIndex === myIndex ? "#ff8a6e" : "#e0b866");
  else if (event.eventKind === "clash" && event.isGuardBroken) showCall("Guard broken", event.parriedFighterIndex === myIndex ? "#ff8a6e" : "#e0b866");
  else if (event.eventKind === "clash" && event.isPerfect && event.parriedFighterIndex === 1 - myIndex) showCall("Perfect parry", "#e0b866");
  else if (event.eventKind === "clash" && event.isPerfect && event.parriedFighterIndex === myIndex) showCall("Parried", "#ff8a6e");
  if (event.eventKind === "whiffed") showCall("Dodged", "#9fd0ff");
  if (event.eventKind === "hit" && event.isHeavy) showCall("Heavy", event.fighterIndex === myIndex ? "#ff8a6e" : "#e0b866");
  if (event.eventKind === "hit" && event.strikeKind === "flat") showCall("Flat", "#c9c2b4");
  if (event.eventKind === "hit" && event.strikeKind === "cut") mount.style.setProperty("--flash-color", event.fighterIndex === myIndex ? "#ff3b2f" : "#fff1d0");
  if (event.eventKind === "round_started") {
    showBanner(`Round ${state.roundNumber}`);
    if (state.isOnline) showHint("");
  }
  if (event.eventKind === "round_over" && state.phaseName !== "match_over") showBanner(event.winnerFighterIndex === null ? "Both fall" : versusSeat ? `Round to ${names[event.winnerFighterIndex]}` : event.winnerFighterIndex === myIndex ? "Round to you" : `Round to ${names[1 - myIndex]}`, 2400);
  if (event.eventKind === "match_over" && versusSeat) {
    afterMatch(() => finishVersus(event.winnerFighterIndex));
    return;
  }
  if (event.eventKind === "match_over") afterMatch(() => finishMatch(event.winnerFighterIndex === myIndex));
}

/** Shows a match's result once its last blow has been seen, unless its fight has been left by then. */
function afterMatch(showResult) {
  const ended = fighting;
  setTimeout(() => fighting === ended && isInFight && showResult(), 2200);
}

let wasFighting = false;
/** Whether a fight is on screen: the sides show only then. */
let isInFight = false;
function changed(state) {
  if (isInFight) showSides(state, names);
  const isFighting = state.phaseName === "fighting";
  if (isFighting && !wasFighting && state.roundNumber === 1 && !guide) showBanner("Fight", 900);
  wasFighting = isFighting;
}

/** The card before a rival: who, what they teach, where on the ladder. */
async function showRivalCard() {
  const rival = RIVALS[rivalIndex];
  document.getElementById("card-kicker").textContent = `Rival ${rivalIndex + 1} of ${RIVALS.length}`;
  document.getElementById("card-title").textContent = rival.title;
  document.getElementById("card-line").textContent = rival.lesson;
  document.getElementById("ladder").replaceChildren(...RIVALS.map((each, eachIndex) => {
    const step = document.createElement("span");
    step.className = eachIndex < rivalIndex ? "beaten" : eachIndex === rivalIndex ? "now" : "";
    return step;
  }));
  show("card");
  sound.drum(55);
  hideSides();
  await wait(2800);
  show(null);
}

async function startRival() {
  names = ["You", RIVALS[rivalIndex].title];
  if (!fighting || fighting.state().isOnline) await openFight({ rival: RIVALS[rivalIndex], isPaused: true });
  fighting.setPaused(true);
  const dressed = fighting.setRival(RIVALS[rivalIndex]);
  await showRivalCard();
  await dressed;
  // A guest sat down meanwhile: their duel has the screen now.
  if (versusSeat) return;
  showHint(rivalIndex === 0 ? `${holdLine} ${moveLine}` : moveLine);
  isInFight = true;
  achievements.started(rivalIndex);
  showSides(fighting.state(), names);
  leaveButton.hidden = false;
  setPhoneCursor(false);
  fighting.setPaused(false);
  sound.drum(100);
  showBanner("Round 1", 1200);
}

function finishMatch(isWon) {
  if (versusSeat) return;
  isInFight = false;
  setPhoneCursor(true);
  hideSides();
  showHint("");
  leaveButton.hidden = true;
  const go = document.getElementById("result-go");
  if (fighting.state().isOnline) {
    document.getElementById("result-title").textContent = isWon ? "You win the duel" : `${names[1]} wins`;
    document.getElementById("result-line").textContent = "Best of three, sword against sword.";
    go.hidden = true;
    show("result");
    return;
  }
  go.hidden = false;
  achievements.ended({ isWon, rivalIndex, rivalCount: RIVALS.length });
  const isLadderDone = isWon && rivalIndex === RIVALS.length - 1;
  document.getElementById("result-title").textContent = isLadderDone ? "The ladder is yours" : isWon ? `${RIVALS[rivalIndex].title} falls` : `${RIVALS[rivalIndex].title} wins`;
  document.getElementById("result-line").textContent = isLadderDone ? "Five rivals, five lessons." : isWon ? `Next: ${RIVALS[rivalIndex + 1].title}` : RIVALS[rivalIndex].lesson;
  go.textContent = isLadderDone ? "From the start" : isWon ? "Next rival" : "Again";
  go.onclick = () => {
    if (isWon) rivalIndex = isLadderDone ? 0 : rivalIndex + 1;
    startRival();
  };
  show("result");
}

/** Whether a guest's duel may take the screen now: the game is under way, and no fight against another room is on. */
const canSplit = () => !versusSeat && !guide && !fightRoom && (lobby !== null || isInFight) && screens.loading.hidden;

/** A duel between the two players at the screen: the guest in seat, each over their own fighter's shoulder. */
async function openVersus(seat) {
  versusSeat = seat;
  names = [splitScreen.nameOf(null), splitScreen.nameOf(seat.seatIndex)];
  // A guest joining never stops the screen for a loading bar: the duel readies behind what's playing, the first player
  // plays on meanwhile, and it takes the screen in one frame once it runs smoothly.
  // Until it takes the screen, what it says is kept from the fight on screen, whose sides and calls show.
  let next = null;
  next = await startFight({
    mount,
    sound,
    players,
    pointer,
    controls,
    onChange: (state) => next !== null && fighting === next && changed(state),
    onEvent: (event) => next !== null && fighting === next && heard(event),
    isBehind: true,
    versus: { controls: createGuestControls(seat.input), seat, isWaiting: () => splitScreen.isWaiting(seat.seatIndex), isLeadWaiting: () => splitScreen.isWaiting(null) },
    isPaused: true,
    views: (widthPx, heightPx) => {
      splitScreen.setLeadAway(controls.isLeadPadAway());
      splitScreen.update();
      // Readying behind, it lays the views out without the cards: the guest's card comes with the split, never before.
      const placed = next !== null && fighting === next ? splitScreen.places(widthPx, heightPx) : splitPlaces(2, widthPx, heightPx).map((place, viewIndex) => ({ seat: viewIndex === 0 ? null : seat, ...place }));
      return placed.flatMap((view) => (view.seat === null || view.seat === versusSeat ? [{ fighterIndex: view.seat === null ? 0 : 1, leftPx: view.leftPx, topPx: view.topPx, widthPx: view.widthPx, heightPx: view.heightPx }] : []));
    },
  });
  await next.whenSmooth();
  if (versusSeat !== seat) {
    next.stop();
    return;
  }
  closeLobby();
  fighting?.stop();
  fighting = next;
  next.bringForward();
  show(null);
  isInFight = true;
  showSides(fighting.state(), names);
  leaveButton.hidden = false;
  showHint("");
  if (splitScreen.isPlaying(seat.seatIndex)) startVersus();
}

/** The guest pressed to fight on their card: the duel starts. */
function guestPressed(seat) {
  if (seat !== null && seat === versusSeat && fighting) startVersus();
}

function startVersus() {
  names = [splitScreen.nameOf(null), splitScreen.nameOf(versusSeat.seatIndex)];
  showSides(fighting.state(), names);
  fighting.setPaused(false);
  sound.drum(100);
  showBanner("Round 1", 1200);
}

function finishVersus(winnerFighterIndex) {
  isInFight = false;
  hideSides();
  leaveButton.hidden = true;
  const go = document.getElementById("result-go");
  document.getElementById("result-title").textContent = winnerFighterIndex === null ? "Both fall" : `${names[winnerFighterIndex]} wins`;
  document.getElementById("result-line").textContent = "Best of three, on one screen.";
  go.hidden = false;
  go.textContent = "Again";
  go.onclick = () => versusSeat && openVersus(versusSeat);
  show("result");
}

// The couch, watched every frame: a guest who sits down splits the screen; one who leaves gives it back.
function watchCouch() {
  requestAnimationFrame(watchCouch);
  const guest = controls.couch.seats[0] ?? null;
  if (guest && canSplit()) openVersus(guest);
  else if (versusSeat && !controls.couch.seats.includes(versusSeat)) {
    versusSeat = null;
    openCourtyard();
  }
}
requestAnimationFrame(watchCouch);

/** Puts a fight on screen in place of whatever was there: the courtyard or the last fight. */
async function openFight(given) {
  closeLobby();
  fighting?.stop();
  fighting = await startFight({ mount, players, pointer, controls, sound, onChange: changed, onEvent: heard, ...given });
  await fighting.whenSmooth();
}

function closeLobby() {
  lobby?.stop();
  lobby = null;
  gear.hidden = true;
  courtyardRoom?.leave();
  courtyardRoom = null;
}

function leaveFightRoom() {
  fightRoom?.leave();
  fightRoom = null;
}

function closeGuide() {
  guide?.stop();
  guide = null;
}

/** The phone's and the camera's lights in the corner of the courtyard, for a player who plays with them. */
setInterval(() => {
  if (gear.hidden) return;
  gear.querySelector('[data-gear="phone"]').classList.toggle("is-on", isPhoneConnected());
  gear.querySelector('[data-gear="camera"]').classList.toggle("is-on", isCameraOn());
}, 500);

/**
 * The warm-up yard: Zaisma's setup window gets the phone and the camera working first (asked at once, so it opens on the
 * player's own press), then the player's fighter faces the practice partner and the guide takes them through a few swings
 * and a sidestep. then() goes on from there: the courtyard, or a friend's fight. Closing Zaisma's window plays with keys.
 */
async function openWarmUp(then = () => openCourtyard()) {
  const setup = motion && playKind === "motion" ? motion.setUp({ controls: MOTION_CONTROLS, maximum_person_count: 1 }) : null;
  show("loading");
  closeGuide();
  isInFight = false;
  hideSides();
  showHint("");
  leaveButton.hidden = true;
  leaveFightRoom();
  names = ["You", PRACTICE_PARTNER.title];
  await openFight({ rival: PRACTICE_PARTNER });
  show(null);
  if (setup && (await setup).setup_status !== "ready") {
    playKind = "keys";
    then();
    return;
  }
  // The steps are swings and a sidestep: the phone is the sword until they're done, then points at the way on.
  setPhoneCursor(false);
  guide = startGuide({
    state: () => fighting.state(),
    onStepsDone: (isDone) => setPhoneCursor(isDone),
    onDone: () => {
      closeGuide();
      then();
    },
    onKeys: () => {
      playKind = "keys";
      closeGuide();
      then();
    },
  });
}

/** A fight against another player in room: each in their own game, the game server the judge. */
async function fightIn(room, waitingLine) {
  show("loading");
  fightRoom = room;
  names = ["You", "Your rival"];
  await openFight({ online: { room, authorityKind: "server" } });
  isInFight = true;
  leaveButton.hidden = false;
  setPhoneCursor(false);
  show(null);
  showHint(waitingLine);
  const nameRival = () => {
    const other = room.players.find((player) => player.id !== room.me.id);
    names = ["You", other?.name ?? "Your rival"];
    if (room !== fightRoom || !isInFight) return;
    // The fight's first word can come before it's shown: the bars are put up here, not left for the first hit.
    showSides(fighting.state(), names);
    if (other) showHint("");
  };
  nameRival();
  room.on("players", nameRival);
}

/** The courtyard: everyone walks it together online, or the player alone without rooms. givenRoom is one joined already. */
async function openCourtyard(givenRoom = null) {
  show("loading");
  // Back from a duel at the screen, the guest's seat is given up: a new press sits them down again.
  if (versusSeat && controls.couch.seats.includes(versusSeat)) controls.couch.removeSeat(versusSeat.seatIndex);
  versusSeat = null;
  splitScreen.setLeadAway(false);
  isInFight = false;
  hideSides();
  leaveButton.hidden = true;
  leaveFightRoom();
  fighting?.stop();
  fighting = null;
  closeLobby();
  closeGuide();
  courtyardRoom = givenRoom;
  setPhoneCursor(true);
  setPhoneWalking(true);
  if (rooms && !courtyardRoom) {
    try {
      courtyardRoom = await rooms.quickJoin({ labels: COURTYARD_LABELS });
    } catch (error) {
      showHint(`Playing alone: ${error.message}`);
    }
  }
  const room = courtyardRoom;
  lobby = await startLobby({ mount, room, controls, sound, onRing: pickRing, isReady });
  gear.hidden = playKind !== "motion";
  // The duel ring paired this player with another: the game server made them a fight room.
  room?.on("move", async (move) => {
    if (room !== courtyardRoom) return;
    closeLobby();
    show("loading");
    try {
      await fightIn(await move.join(), "Your rival is on the way.");
    } catch (error) {
      openCourtyard();
      showHint(error.message);
    }
  });
  await lobby.whenSmooth();
  show(null);
  showHint(room ? `Walk into a ring to fight. ${isTouch ? "The stick walks." : "W A S D walk."}` : "Walk into the Ladder's ring to fight.");
}

async function pickRing(ringName) {
  // A phone or the camera went away since the warm-up: Zaisma's window is back over the game, so wait for it.
  if (!isReady()) {
    if ((await motion.setUp({ controls: MOTION_CONTROLS, maximum_person_count: 1 })).setup_status !== "ready") playKind = "keys";
  }
  if (ringName === "ladder") {
    show("loading");
    rivalIndex = 0;
    await openFight({ rival: RIVALS[rivalIndex], isPaused: true });
    startRival();
  }
  if (ringName === "friend") {
    lobby?.setWaiting("Making your room");
    try {
      const room = await window.Zaisma.joinRoom({ isListed: false, labels: { Room: "Duel" } });
      await fightIn(room, "Share the link with a friend: they join this fight.");
      window.Zaisma.invite?.(room);
    } catch (error) {
      lobby?.setWaiting("");
      showHint(error.message);
    }
  }
}

try {
  // The title stands over the temple with the first rival waiting.
  fighting = await startFight({ mount, players, pointer, controls, sound, rival: RIVALS[rivalIndex], isPaused: true, onChange: changed, onEvent: heard });
  await fighting.whenSmooth();
  hideSides();
  document.getElementById("title-line").textContent = holdLine;
  show("title");
  setPhoneCursor(true);
  document.getElementById("start").onclick = () => (playKind === "motion" ? openWarmUp() : openCourtyard());
  document.getElementById("result-back").onclick = () => openCourtyard();
  leaveButton.onclick = () => openCourtyard();
  // A room link goes straight there: a friend's fight, or the courtyard a friend walks.
  // With motion, the warm-up comes first.
  if (rooms?.linkedRoomCode) {
    const goLinked = async () => {
      const linked = await window.Zaisma.joinRoom({ roomCode: rooms.linkedRoomCode });
      if (linked.labels?.Room === COURTYARD_LABELS.Room) openCourtyard(linked);
      else fightIn(linked, "The fight starts when you both stand ready.");
    };
    if (isReady()) goLinked();
    else openWarmUp(goLinked);
  } else if (query.has("rival")) startRival();
  window.__fight = { fighting: () => fighting, lobby: () => lobby, sound, pointer, controls, splitScreen, RIVALS, CAMERA_PLACE, heardEvents, openCourtyard, openWarmUp, pickRing, guide: () => guide };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
