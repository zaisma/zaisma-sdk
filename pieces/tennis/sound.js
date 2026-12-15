// The stadium's sound, through the sound piece: the tennis library (sounds/) has the pock of the strings, the frame's
// clack, the bounce, the net, the racket's swish, and the crowd's murmur, "ooh" and applause, each placed on the court
// and heard from the camera. The starter library gives the menus' clicks. The music (music.js) is the same piece's.
// The player's music and effects volumes come from the game menu. Muted under ?mute=1 or a scripted browser unless
// ?sound=1.

import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);
/** The crowd's murmur: how worked up it is waiting, hushed for a serve, and at most through a long rally (0 to 100). */
const MURMUR_WAITING_PCT = 30;
const MURMUR_HUSHED_PCT = 0;
const MURMUR_MOST_PCT = 100;
/** The fastest racket heard, metres a second: its swish is at full at this speed. */
const FULL_SWISH_M_PER_SEC = 18;
/** The fastest ball heard, metres a second: a big serve's pock is at full at this pace. */
const FULL_PACE_M_PER_SEC = 32;

/** Answers the game's sounds by what happened; every call plays nothing before the libraries are read. */
export function createSound() {
  const piece = createSoundPiece({
    settings: { soundEnabled: !isMuted },
    libraries: ["starter", new URL("./sounds/library.js", import.meta.url).href],
  });
  let isReady = false;
  let murmurPlayNumber = 0;
  let swishPlayNumber = 0;
  let murmurPct = MURMUR_WAITING_PCT;
  let camera = null;
  piece.ready.then(() => {
    isReady = true;
    piece.setEchoArea("open");
    murmurPlayNumber = piece.play("crowd_murmur", { inputs: { excitement_pct: murmurPct } });
    swishPlayNumber = piece.play("tennis_swish", { inputs: { speed_pct: 0 } });
  });
  const setMurmur = (pct) => {
    murmurPct = pct;
    if (murmurPlayNumber) piece.set(murmurPlayNumber, { inputs: { excitement_pct: pct } });
  };
  const play = (name, options) => (isReady ? piece.play(name, options) : 0);
  const pctOf = (amountNumber, fullNumber) => Math.max(0, Math.min(100, (amountNumber / fullNumber) * 100));
  // Heard from the camera, every frame.
  let lastMs = performance.now();
  const listen = (nowMs) => {
    requestAnimationFrame(listen);
    if (camera) {
      camera.updateMatrixWorld();
      piece.setListenerMatrix(camera.matrixWorld.elements);
    }
    piece.update(Math.min(0.1, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
  };
  requestAnimationFrame(listen);

  return {
    piece,
    /** The camera the sounds are heard from. */
    listenFrom(givenCamera) {
      camera = givenCamera;
    },
    /** The strings meeting the ball at positionM, at paceMPerSec; sweetShareNumber 1 in the sweet spot, down to 0 off the frame. */
    strike(paceMPerSec, sweetShareNumber = 1, positionM = null) {
      const pacePct = pctOf(paceMPerSec, FULL_PACE_M_PER_SEC);
      if (sweetShareNumber < 0.6) play("tennis_strike_frame", { positionM, volumePct: 70 + pacePct * 0.3 });
      if (sweetShareNumber >= 0.35) play("tennis_strike", { positionM, inputs: { pace_pct: pacePct } });
    },
    /** The swish of the near player's racket, moving at speedMPerSec: call it every frame. */
    swing(speedMPerSec) {
      if (swishPlayNumber) piece.set(swishPlayNumber, { inputs: { speed_pct: pctOf(speedMPerSec, FULL_SWISH_M_PER_SEC) } });
    },
    /** The crowd at a close one: a ball just out, off the tape, or a great get. */
    ooh(sizePct = 60) {
      play("crowd_ooh", { inputs: { size_pct: sizePct } });
    },
    /** The crowd's murmur building through a long rally: shotCount shots in so far. */
    rallyBuild(shotCount) {
      setMurmur(Math.min(MURMUR_MOST_PCT, MURMUR_WAITING_PCT + Math.max(0, shotCount - 4) * 9));
    },
    /** A whoosh across the screen, for a card sweeping in. */
    whoosh() {
      play("tennis_whoosh");
    },
    /** A deep boom under a card landing. */
    boom() {
      play("tennis_boom");
    },
    /** The ball on the court at positionM, landing at speedMPerSec. */
    bounce(speedMPerSec = 10, positionM = null) {
      play("tennis_bounce", { positionM, inputs: { pace_pct: pctOf(speedMPerSec, 25) } });
    },
    /** The net taking the ball: a dull thud, or a tick off the tape. */
    net(isClip, positionM = null) {
      play(isClip ? "tennis_net_tape" : "tennis_net", { positionM });
    },
    /** The crowd at the end of a point: sizePct from a polite few to a roar. */
    cheer(sizePct) {
      play("crowd_applause", { inputs: { size_pct: sizePct } });
      setMurmur(MURMUR_WAITING_PCT);
    },
    /** A hush as a serve is about to go. */
    hush(isHushed) {
      setMurmur(isHushed ? MURMUR_HUSHED_PCT : MURMUR_WAITING_PCT);
    },
    /** A menu's button pressed. */
    click() {
      play("ui_click");
    },
  };
}
