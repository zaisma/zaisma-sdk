// Bowling on Zaisma: each phone that joins is a bowler, up to four on one screen, taking turns through ten frames; or
// up to four friends, each on their own screen, take turns on one lane from a link. Without a phone the mouse or a
// finger bowls. The lane and the throw are play.js's; a friends' lane is online-game.js's, judged by online.js; the
// rules are rules.js's; who holds which phone is throw.js's; the look is look/.
import { startAlley } from "./play.js";
import { FRAME_COUNT, PIN_COUNT, callOf, nextThrow, scoreFrames } from "./rules.js";
import { createPhoneHand, createPointerHand, listenToPhones } from "./throw.js";
import { BOWLERS } from "./look/bowlers.js";
import { createSound } from "./sound.js";
import { openOnlineLane } from "./online-game.js";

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
const friendPanel = document.getElementById("friend");
const rooms = window.Zaisma?.rooms ?? null;
const query = new URLSearchParams(location.search);
const wait = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

const motion = window.zaismaMotion ?? null;
if (motion) motion.open({ maximum_person_count: MAXIMUM_BOWLER_COUNT, camera_enabled: false });

/**
 * One bowler: Zaisma's own window joins the phone and has the camera track it, so a throw is the arm's and not only the
 * wrist's (throw.js), from the player's press. Either way the lineup follows, where more phones may join.
 */
async function setUpTrackedBall() {
  if (motion?.setUp) await motion.setUp({ controls: ["tracked_tool"], maximum_person_count: 1 });
  openLineup();
}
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

/** A throw's banner, chime and buzz: strike, spare, a gutter or the count. Answers the call ("strike", "spare" or null). */
function callThrow(bowler, knockedCount, standingBeforeCount, isInGutter) {
  const call = callOf({ knockedCount, standingBeforeCount });
  if (call === "strike") {
    showBanner("Strike!", "#ffd66b", 1900);
    sound.chime("strike");
    if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 420, 100);
  } else if (call === "spare") {
    showBanner("Spare", "#8ff0d8", 1600);
    sound.chime("spare");
    if (bowler.phoneSeatIndex !== null) phones.buzz(bowler.phoneSeatIndex, 220, 70);
  } else if (knockedCount === 0) showBanner(isInGutter ? "Gutter" : "Missed", "#c9c2b4", 1200);
  else showBanner(String(knockedCount), "#fff", 1000);
  return call;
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
        const call = callThrow(bowler, knockedCount, standingBeforeCount, alley.lane.ball()?.isInGutter ?? false);
        const after = nextThrow(bowler.throws);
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
  clearInterval(lineupTimer);
  lineup.hidden = true;
  show(null);
  if (phoneSeatIndex !== null) window.zaismaPhoneLink?.hidePointer?.();
  const online = openOnlineLane({ room, onTold: (told) => onFriendTold(told) });
  friend = { room, online, phoneSeatIndex, hand, throwingNumber: null, isThrowing: false, watchingId: null, shownThrowCount: 0, isResultShown: false, bowlAfterMs: 0 };
  bowlers = [];
  board.hidden = true;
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
  list.replaceChildren(...ids.map((playerId, seatNumber) => {
    const chip = document.createElement("li");
    chip.style.setProperty("--bowler", BOWLERS[seatNumber].color);
    chip.textContent = nameOf(playerId);
    return chip;
  }));
  const isMaker = ids[0] === friend.online.myId;
  const startButton = document.getElementById("friend-start");
  startButton.hidden = !isMaker;
  startButton.textContent = ids.length === 1 ? "Start on your own" : `Start, ${ids.length} of you`;
  document.getElementById("friend-invite").hidden = ids.length >= MAXIMUM_BOWLER_COUNT;
  document.getElementById("friend-line").textContent = isMaker ? (ids.length === 1 ? "Send your friends the link: up to three join you, each on their own screen." : "Start when everyone's in.") : `Waiting for ${nameOf(ids[0])} to start.`;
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
    board.hidden = true;
    alley.stopWatching();
    friend.watchingId = null;
    return;
  }
  board.hidden = false;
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
      showBanner(`${upBowler.title}'s turn`, BOWLERS[upBowler.seatNumber].color, 1300);
      hint.textContent = "";
      await alley.watchOne(upBowler.seatNumber, () => friend?.online.watchedLook() ?? null);
    }
    return;
  }
  if (friend.throwingNumber === told.throwNumber) return;
  // This player's turn: the pins for it, then the throw, shown to everyone as it goes.
  alley.stopWatching();
  if (friend.watchingId !== upBowler.playerId && bowlers.length > 1) showBanner("Your turn", BOWLERS[upBowler.seatNumber].color, 1300);
  friend.watchingId = upBowler.playerId;
  friend.throwingNumber = told.throwNumber;
  friend.isThrowing = true;
  const upNext = nextThrow(upBowler.throws);
  alley.setPins({ isFreshRack: upNext.standingPinCount === PIN_COUNT });
  hint.textContent = aimLine(upBowler);
  const online = friend.online;
  const { knockedCount } = await alley.throwOne({ seatNumber: upBowler.seatNumber, read: readerFor(upBowler), phoneSeatIndex: upBowler.phoneSeatIndex }, (stageName) => {
    if (stageName === "approach") hint.textContent = upBowler.hand.kind === "phone" ? "Swing back and through, and let go of the button." : "";
    if (stageName === "fumble") hint.textContent = "Swing your arm as you let go. " + aimLine(upBowler);
    if (stageName === "rolling") hint.textContent = "";
  });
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
    else hint.textContent = `Waiting for ${nameOf(friend.room.players[0]?.id)} to start again`;
    if (told) drawFriendPanel();
    return;
  }
  show(null);
  for (const bowler of bowlers) bowler.throws = [];
  if (bowlers.some((bowler) => bowler.phoneSeatIndex !== null)) window.zaismaPhoneLink?.hidePointer?.();
  playGame();
}

let pointerHand = null;
function bowlWithPointer() {
  pointerHand ??= createPointerHand(mount);
  startGame([{ seatNumber: 0, title: "You", phoneSeatIndex: null, hand: pointerHand, throws: [] }]);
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
  document.getElementById("start").onclick = () => (hasPhones ? setUpTrackedBall() : bowlWithPointer());
  document.getElementById("lineup-go").onclick = bowlWithPhones;
  document.getElementById("lineup-pointer").onclick = bowlWithPointer;
  document.getElementById("result-go").onclick = again;
  document.getElementById("result-lineup").onclick = () => {
    if (friend) {
      leaveFriend();
      board.hidden = true;
      show("title");
    } else if (hasPhones) openLineup();
    else again();
  };
  // A friends' lane: from a room of this player's own, or straight into the one a friend's link names.
  const friendButton = document.getElementById("start-friend");
  friendButton.hidden = !window.Zaisma?.joinRoom;
  friendButton.onclick = () => playFriend();
  document.getElementById("friend-start").onclick = () => friend?.online.start();
  document.getElementById("friend-invite").onclick = () => friend && window.Zaisma.invite?.(friend.room);
  document.getElementById("friend-back").onclick = () => {
    leaveFriend();
    board.hidden = true;
    hint.textContent = "";
    show("title");
  };
  if (rooms?.linkedRoomCode) {
    document.getElementById("title-line").textContent = "Your friends are waiting at the lane.";
    friendButton.hidden = true;
    document.getElementById("start").textContent = "Join your friends";
    document.getElementById("start").onclick = () => joinLinkedLane();
  }
  window.__bowling = { alley: () => alley, bowlers: () => bowlers, bowlWithPointer, friend: () => friend, playFriend, joinLinkedLane };
} catch (error) {
  show("loading");
  screens.loading.textContent = error.message;
  throw error;
}
