// The club's sound, through @zaisma/sound with the game's own library (sounds/): the paddle's hollow pock from a soft
// dink to a cracking smash, the plastic ball on the court and into the net, and a whoosh for a miss. Each sound is
// placed where it happened and heard from the camera, so the far side's shots come from across the net. The park's
// birds and insects sit under it all. The club's members make no sound: a made crowd doesn't sound like people, and the
// club waits for recorded ones. Muted under ?mute=1 or a scripted browser unless ?sound=1.
import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);
const LIBRARY_URL = new URL("./sounds/library.js", import.meta.url).href;

/** Where a sound happens, with a height: a player's place on the court has none, so it's heard at waist height. */
const placed = (positionM) => (positionM ? { x: positionM.x, y: positionM.y ?? 1, z: positionM.z } : null);

/** Starts the club's sound. Answers its calls; all quiet when muted. update(deltaSec, camera) each frame. */
export function createSound() {
  const piece = createSoundPiece({ libraries: ["starter", LIBRARY_URL], settings: { soundEnabled: !isMuted } });
  piece.prepare(["paddle_hit", "ball_bounce", "ball_net", "swing_whoosh"]);
  piece.ambience.use("meadow");

  return {
    /** The paddle meeting the ball at positionM, at paceMPerSec: the pock pickleball is known by. */
    strike(paceMPerSec, positionM = null) {
      piece.play("paddle_hit", { positionM: placed(positionM), inputs: { pace_m_per_sec: Math.max(1, Math.min(30, paceMPerSec)) } });
    },
    /** The ball on the court at positionM; quieter the slower it lands. */
    bounce(speedMPerSec = 6, positionM = null) {
      piece.play("ball_bounce", { positionM: placed(positionM), inputs: { speed_m_per_sec: Math.max(0, Math.min(25, speedMPerSec)) } });
    },
    /** The net taking the ball, or the tape ticking it over. */
    net(isClip, positionM = null) {
      piece.play(isClip ? "ball_bounce" : "ball_net", { positionM: placed(positionM), inputs: isClip ? { speed_m_per_sec: 3 } : undefined });
    },
    /** A paddle swung through nothing, at positionM. */
    whoosh(positionM = null) {
      piece.play("swing_whoosh", { positionM: placed(positionM) });
    },
    /** The sound piece itself, for the game menu's volumes to bind to. */
    piece,
    /** What was asked for, played and dropped, and why: the sound piece's report, for a test or an AI with no ears. */
    report: () => piece.report(),
    /** Each frame: where the player hears from (the camera), and the sound's own work. */
    update(deltaSec, camera) {
      if (camera) piece.setListenerMatrix(camera.matrixWorld.elements);
      piece.update(deltaSec);
    },
  };
}
