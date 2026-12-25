// The race's sound, through the sound piece's starter library: the player's engine, singing up through its speed and
// working with the gas; the rivals' engines placed on their karts, heard as they pass; the tyres skidding through a
// drift; a pop for a boost, a crunch off the barrier or another kart; the shore's waves and gulls round the circuit; and
// the lights' ticks and go. Heard from the camera. Muted under ?mute=1 or a scripted browser unless ?sound=1.
import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);
/** The engine heard: the kart's speed is sung this many times faster, so a small engine screams like one. */
const ENGINE_SPEED_SCALE_NUMBER = 1.7;
/** A drift sliding this fast sideways, metres a second, skids at full. */
const FULL_SLIP_M_PER_SEC = 5;

/** Answers the race's sounds by what happened; every call plays nothing before the library is read. */
export function createSound() {
  const piece = createSoundPiece({ settings: { soundEnabled: !isMuted }, libraries: ["starter"] });
  let isReady = false;
  let camera = null;
  /** The player's own: engine, tyres and wind, all following their kart. */
  let ownIds = null;
  /** Each rival's engine, by kart. */
  const rivalEngineIds = new Map();
  piece.ready.then(() => {
    isReady = true;
    piece.setEchoArea("open");
    piece.ambience.use("shore", { fadeSec: 2 });
    piece.ambience.setInputs({ day_pct: 100, wind_pct: 40 });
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
  const placeOf = (kart) => ({ x: kart.x, y: (kart.y ?? 0.5) + 0.1, z: kart.z });

  return {
    piece,
    listenFrom(givenCamera) {
      camera = givenCamera;
    },
    click: () => play("ui_click"),
    tick: () => play("ui_countdown_tick"),
    go: () => play("ui_countdown_go"),
    lap: () => play("ui_notify"),
    lastLap: () => play("ui_level_up"),
    finish: (isWin) => play(isWin ? "ui_reward" : "ui_success"),
    boost: (kart) => play("exhaust_pop", { positionM: placeOf(kart) }),
    hit: (kart, isHard) => play(isHard ? "crash_small" : "impact_rubber", { positionM: placeOf(kart), volumePct: isHard ? 80 : 60 }),
    /** Every frame: each kart's engine and the player's tyres. own is the player's kart (or null), controls its controls. */
    drive(karts, own, controls) {
      if (!isReady) return;
      if (own) {
        if (!ownIds) {
          ownIds = {
            engine: piece.play("engine_motorbike", { positionM: placeOf(own), inputs: { speed_m_per_sec: 0, load_pct: 30 } }),
            skid: piece.play("tyre_skid", { positionM: placeOf(own), inputs: { slip_pct: 0 }, volumePct: 0 }),
            roll: piece.play("tyre_roll", { positionM: placeOf(own), inputs: { speed_m_per_sec: 0, rough_pct: 10 } }),
            wind: piece.play("wind_rush", { inputs: { speed_m_per_sec: 0 } }),
          };
        }
        const speedMPerSec = Math.hypot(own.forwardMPerSec, own.sidewaysMPerSec);
        const loadPct = own.boostLeftSec > 0 ? 100 : 30 + 70 * Math.max(0, Math.min(1, controls?.gasShare ?? 0));
        for (const id of [ownIds.engine, ownIds.skid, ownIds.roll]) piece.move(id, placeOf(own));
        piece.set(ownIds.engine, { inputs: { speed_m_per_sec: Math.min(60, speedMPerSec * ENGINE_SPEED_SCALE_NUMBER), load_pct: loadPct } });
        const slipShareNumber = Math.min(1, Math.abs(own.sidewaysMPerSec) / FULL_SLIP_M_PER_SEC);
        const isSkidding = !own.isAirborne && (own.drift || slipShareNumber > 0.35);
        piece.set(ownIds.skid, { volumePct: isSkidding && !own.isOnGrass ? 30 + 60 * slipShareNumber : 0, inputs: { slip_pct: 40 + 60 * slipShareNumber } });
        piece.set(ownIds.roll, { inputs: { speed_m_per_sec: own.isAirborne ? 0 : speedMPerSec, rough_pct: own.isOnGrass ? 80 : 10 } });
        piece.set(ownIds.wind, { inputs: { speed_m_per_sec: speedMPerSec * 1.4 } });
      }
      for (const kart of karts) {
        let id = rivalEngineIds.get(kart);
        if (kart === own || kart.isPerson) {
          // A player took this rival's kart: its engine isn't left running where it was.
          if (id) piece.stop(id, { fadeSec: 0.6 });
          rivalEngineIds.delete(kart);
          continue;
        }
        if (!id) {
          id = piece.play("engine_motorbike", { positionM: placeOf(kart), inputs: { speed_m_per_sec: 0, load_pct: 40 }, volumePct: 45, pitchPct: 104 + (kart.rivalIndex ?? 0) * 4 });
          rivalEngineIds.set(kart, id);
        }
        piece.move(id, placeOf(kart));
        piece.set(id, { inputs: { speed_m_per_sec: Math.min(60, Math.hypot(kart.forwardMPerSec, kart.sidewaysMPerSec) * ENGINE_SPEED_SCALE_NUMBER), load_pct: 75 } });
      }
    },
    /** Every engine and tyre off: the race is over or left. */
    quiet() {
      if (ownIds) for (const id of Object.values(ownIds)) piece.stop(id, { fadeSec: 0.6 });
      ownIds = null;
      for (const id of rivalEngineIds.values()) piece.stop(id, { fadeSec: 0.6 });
      rivalEngineIds.clear();
    },
  };
}
