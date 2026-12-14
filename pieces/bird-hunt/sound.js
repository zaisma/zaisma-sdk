// The hunt's sound, through the sound piece: the marsh at dawn round the blind (the swamp's frogs and insects, a far
// crow), the shotgun's blast rolling off over the water, its pump and an empty click; the birds placed where they are,
// wings bursting up out of the reeds, quacks, a V of geese honking, a heron's croak, the golden duck's chime; a thump
// and a splash when one comes down; and the waves' calls. The game's own sounds are in sounds/ (sounds/library.js),
// the rest from the starter library. Heard from the camera. Muted under ?mute=1 or a scripted browser unless ?sound=1.
import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);

/** Answers the hunt's sounds by what happened; every call plays nothing before the libraries are read. */
export function createSound() {
  const piece = createSoundPiece({ settings: { soundEnabled: !isMuted }, libraries: ["starter", new URL("./sounds/library.js", import.meta.url).href] });
  let isReady = false;
  let camera = null;
  piece.ready.then(() => {
    isReady = true;
    piece.setEchoArea("open");
    piece.ambience.use("swamp", { fadeSec: 2.5 });
    piece.ambience.setInputs({ day_pct: 25, wind_pct: 20 });
  });
  const play = (name, options) => (isReady ? piece.play(name, options) : 0);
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
  const placeOf = (bird) => ({ x: bird.x, y: bird.y, z: bird.z });
  /** What each kind says as it comes. */
  const CALLS = { mallard: "duck_quack", teal: "duck_quack", goose: "goose_honk", heron: "heron_croak", golden: "golden_chime" };

  return {
    piece,
    listenFrom(givenCamera) {
      camera = givenCamera;
    },
    /** The light coming up: the morning's birds wake as the waves go on. */
    setMorning(waveIndex) {
      if (isReady) piece.ambience.setInputs({ day_pct: 25 + waveIndex * 15, wind_pct: 20 + waveIndex * 4 });
    },
    click: () => play("ui_click"),
    waveStart: () => play("ui_notify"),
    waveGo: () => play("ui_countdown_go"),
    waveEnd: (isGood) => play(isGood ? "ui_success" : "ui_message"),
    done: (isWin) => play(isWin ? "ui_reward" : "ui_success"),
    /** A shot: louder and closer for the first hunter's own gun, a little off to the side for the others'. */
    shot: (sideShare) => play("shotgun_blast", { positionM: { x: sideShare * 1.2, y: 1.6, z: 0.4 } }),
    pump: () => play("shotgun_pump", { positionM: { x: 0.3, y: 1.4, z: 0.2 } }),
    /** A shell thumbed into the tube; pitchPct a little different for each so three don't sound copied. */
    shellIn: (shellIndex) => play("shell_load", { positionM: { x: 0.3, y: 1.35, z: 0.2 }, pitchPct: 100 + shellIndex * 4 }),
    empty: () => play("gun_empty", { positionM: { x: 0.3, y: 1.4, z: 0.2 } }),
    /** A bird or group arrives: wings out of the reeds for a flush, its call either way. */
    arrive(bird, isFlush) {
      if (isFlush) play("wings_rise", { positionM: placeOf(bird) });
      const call = CALLS[bird.kindName];
      if (call) setTimeout(() => play(call, { positionM: placeOf(bird), pitchPct: bird.kindName === "teal" ? 135 : 100 }), isFlush ? 180 : 0);
    },
    hit(bird, isProtected) {
      play("impact_cloth", { positionM: placeOf(bird), volumePct: 70 });
      if (isProtected) play("ui_error");
      else play("pickup_item", { volumePct: 55 });
    },
    double: () => play("ui_level_up"),
    splash: (bird) => play("impact_water", { positionM: placeOf(bird), volumePct: 80 }),
    streak: () => play("ui_reward", { volumePct: 60 }),
  };
}
