// The fight's sound, through the sound piece: a yard in the rain at night, wet steps on its stones, blades that tear the
// air, meet, slide along each other and cut, by how fast they go. Those come from the piece's own library; the temple's
// drum and bell are this game's (sounds/). Everything is heard from the camera, and nothing is sent: each game hears the
// fight it draws. Muted under ?mute=1 or a scripted browser unless ?sound=1.
import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);
/** What the courtyard sounds like with nobody in it: the rain on the stones and off the temple's roof, and a storm far off. */
const YARD_AMBIENCE = {
  beds: [
    { sound_name: "rain", volume_pct: 100 },
    { sound_name: "rain_on_roof", volume_pct: 45 },
    { sound_name: "wind", volume_pct: 60 },
  ],
  spots: [
    { sound_names: ["water_drip"], gap_sec: [1.2, 5], distance_m: [4, 11], height_m: [-1, 2], volume_pct: 70 },
    { sound_names: ["thunder_far"], gap_sec: [28, 70], distance_m: [0, 0], volume_pct: 60 },
  ],
};
/** How hard it rains and blows, as look/arena.js draws it. */
const YARD_WEATHER = { day_pct: 0, rain_pct: 55, wind_pct: 16 };
/** The echo of stone walls round an open yard. */
const YARD_ECHO = { echoSec: 1.1, sizeM: 14, brightPct: 60, wetPct: 20 };
/** How heavy a sword is, kilograms. */
const SWORD_MASS_KG = 1.2;
/** A tip going this fast is a swing that's heard, one under the second speed is over, and one at the third is as loud as they come, metres a second. */
const SWING_FROM_M_PER_SEC = 7;
const SWING_OVER_M_PER_SEC = 4;
const SWING_FULL_M_PER_SEC = 22;
/** How long a swing goes on growing with the blade's speed after it's first heard, how long after one the next is heard, and how long after a clash (the sword springs back to its hand), seconds. */
const SWING_GROWS_SEC = 0.16;
const SWING_GAP_SEC = 0.28;
const SWING_AFTER_CLASH_SEC = 0.3;
/** How fast the speed a blade came at is forgotten once it's stopped on another, metres a second each second. */
const CAME_AT_FADES_M_PER_SEC_SQUARED = 45;
/** How long two blades have been pressed before they're heard sliding, how fast one slides to be heard, and how long before the next slide, seconds and metres a second. */
const SLIDE_AFTER_SEC = 0.12;
const SLIDE_FROM_M_PER_SEC = 0.9;
const SLIDE_GAP_SEC = 0.55;
/** How far a fighter goes in a step while fighting, metres: the first foot is down after a third of it. */
const FIGHT_STEP_M = 0.52;
/** How long a fighter stands before its next step is a first one, seconds. */
const STILL_SEC = 0.3;
/** What a round's end and a parry sound over: everything the fight needs, made as soon as the libraries are here. */
const AHEAD_NAMES = ["blade_clash", "blade_cut", "blade_slide", "swing", "footstep_stone", "footstep_puddle", "impact_flesh", "temple_drum", "impact_metal", "impact_wood", "temple_bell"];
const between = (value, minimumNumber, maximumNumber) => Math.min(maximumNumber, Math.max(minimumNumber, value));

/** Answers the game's sounds by what happens; every call plays nothing before the libraries are read. */
export function createSound() {
  const piece = createSoundPiece({
    settings: { soundEnabled: !isMuted },
    libraries: ["starter", new URL("./sounds/library.js", import.meta.url).href],
  });
  let isReady = false;
  let camera = null;
  piece.ready.then(() => {
    isReady = true;
    piece.setEchoArea(YARD_ECHO);
    piece.ambience.setInputs(YARD_WEATHER);
    piece.ambience.use(YARD_AMBIENCE, { fadeSec: 2.5 });
    piece.prepare(AHEAD_NAMES.filter((name) => piece.has(name)));
  });
  // An older sound piece without the blades plays the fight without them.
  const play = (name, options) => (isReady && piece.has(name) ? piece.play(name, options) : 0);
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

  /** A foot on the wet stones at positionM, forcePct hard: the stone, and the water on it. */
  function step(positionM, forcePct = 45) {
    play("footstep_stone", { positionM, inputs: { force_pct: forcePct } });
    play("footstep_puddle", { positionM, volumePct: 45, inputs: { force_pct: forcePct } });
  }

  return {
    piece,
    /** The camera the sounds are heard from. */
    listenFrom(givenCamera) {
      camera = givenCamera;
    },
    step,
    /** A button pressed: two pieces of hard wood. */
    click() {
      play("impact_wood", { volumePct: 60, pitchPct: 135, inputs: { force_pct: 24, mass_kg: 0.4 } });
    },
    /** The temple's drum, forcePct hard: a round, a rival's name, a ring stepped into. */
    drum(forcePct = 70) {
      play("temple_drum", { inputs: { force_pct: forcePct } });
    },
    /** The temple's bell: the fight is over. */
    bell() {
      play("temple_bell");
    },
    /** One fight, heard: what happens in it, and each fighter's sword and feet frame by frame. */
    createFightSound() {
      const heardFighters = [0, 1].map(() => ({ isSwinging: false, swingPlayNumber: 0, swingForSec: 0, swingInSec: 0, cameAtMPerSec: 0, pressedForSec: 0, slideInSec: 0, lastPlaceM: null, walkedM: 0, stillForSec: STILL_SEC }));
      const swingForcePct = (speedMPerSec) => between(26 + (74 * (speedMPerSec - SWING_FROM_M_PER_SEC)) / (SWING_FULL_M_PER_SEC - SWING_FROM_M_PER_SEC), 26, 100);
      return {
        /** What the rules answered (fight.js), at positionM or null. */
        happened(event, positionM) {
          if (event.eventKind === "hit" && event.strikeKind !== "cut") play("impact_flesh", { positionM, inputs: { force_pct: 34, mass_kg: 4 } });
          else if (event.eventKind === "hit") play("blade_cut", { positionM, inputs: { force_pct: event.isHeavy ? 100 : 36 + 0.6 * (event.fullPct ?? 50), mass_kg: SWORD_MASS_KG } });
          else if (event.eventKind === "clash") {
            // As hard as the faster blade came; a guard broken, a sword knocked away and a perfect parry are the loudest.
            const isBig = event.isGuardBroken || event.isDisarm || event.isPerfect;
            const speedMPerSec = Math.max(...heardFighters.map((heard) => heard.cameAtMPerSec));
            for (const heard of heardFighters) heard.swingInSec = SWING_AFTER_CLASH_SEC;
            play("blade_clash", { positionM, pitchPct: event.isPerfect ? 112 : 100, inputs: { force_pct: isBig ? 100 : between(26 + speedMPerSec * 4.5, 30, 90), mass_kg: SWORD_MASS_KG } });
            if (isBig) play("blade_slide", { positionM, delaySec: 0.05, volumePct: 80, inputs: { force_pct: 85, mass_kg: SWORD_MASS_KG } });
          } else if (event.eventKind === "round_started") this.drum(100);
          else if (event.eventKind === "match_over") play("temple_bell", { delaySec: 0.5 });
          else if (event.eventKind === "round_over") play("temple_drum", { delaySec: 0.35, inputs: { force_pct: 60 } });
        },
        drum(forcePct) {
          play("temple_drum", { inputs: { force_pct: forcePct } });
        },
        /** A sword knocked out of a hand comes down on the stones at positionM. */
        swordFell(positionM) {
          play("impact_metal", { positionM, inputs: { force_pct: 58, mass_kg: 1.5 } });
          play("blade_clash", { positionM, delaySec: 0.16, volumePct: 55, inputs: { force_pct: 34, mass_kg: SWORD_MASS_KG } });
        },
        /** A fighter this frame: its blade's tip and how fast it goes (null without a sword), whether it's pressed on the other's, and where the fighter stands. */
        fighter(fighterIndex, { tipM, tipSpeedMPerSec, isPressed, placeM }, deltaSec) {
          const heard = heardFighters[fighterIndex];
          heard.cameAtMPerSec = Math.max(tipM ? tipSpeedMPerSec : 0, heard.cameAtMPerSec - CAME_AT_FADES_M_PER_SEC_SQUARED * deltaSec);
          heard.swingInSec = Math.max(0, heard.swingInSec - deltaSec);
          if (!tipM || tipSpeedMPerSec < SWING_OVER_M_PER_SEC) heard.isSwinging = false;
          else if (!heard.isSwinging && !isPressed && heard.swingInSec === 0 && tipSpeedMPerSec > SWING_FROM_M_PER_SEC) {
            Object.assign(heard, { isSwinging: true, swingInSec: SWING_GAP_SEC, swingForSec: 0, swingMPerSec: tipSpeedMPerSec });
            heard.swingPlayNumber = play("swing", { positionM: { x: tipM.x, y: tipM.y, z: tipM.z }, inputs: { force_pct: swingForcePct(tipSpeedMPerSec), mass_kg: SWORD_MASS_KG } });
          } else if (heard.isSwinging && heard.swingPlayNumber && heard.swingForSec < SWING_GROWS_SEC) {
            // It started before the blade was at its fastest: it grows with it.
            heard.swingForSec += deltaSec;
            if (tipSpeedMPerSec > heard.swingMPerSec) piece.set(heard.swingPlayNumber, { inputs: { force_pct: swingForcePct((heard.swingMPerSec = tipSpeedMPerSec)) } });
          }
          heard.pressedForSec = tipM && isPressed ? heard.pressedForSec + deltaSec : 0;
          heard.slideInSec = Math.max(0, heard.slideInSec - deltaSec);
          if (heard.pressedForSec > SLIDE_AFTER_SEC && heard.slideInSec === 0 && tipSpeedMPerSec > SLIDE_FROM_M_PER_SEC) {
            for (const each of heardFighters) each.slideInSec = SLIDE_GAP_SEC;
            play("blade_slide", { positionM: { x: tipM.x, y: tipM.y, z: tipM.z }, inputs: { force_pct: between(20 + tipSpeedMPerSec * 14, 25, 80), mass_kg: SWORD_MASS_KG } });
          }
          const walkedM = heard.lastPlaceM ? Math.hypot(placeM.x - heard.lastPlaceM.x, placeM.z - heard.lastPlaceM.z) : 0;
          heard.lastPlaceM = { x: placeM.x, z: placeM.z };
          const speedMPerSec = deltaSec > 0 ? walkedM / deltaSec : 0;
          if (speedMPerSec < 0.15) {
            heard.stillForSec += deltaSec;
            // The two walk in side by side: their feet aren't one pair.
            if (heard.stillForSec > STILL_SEC) heard.walkedM = FIGHT_STEP_M * (fighterIndex === 0 ? 0.67 : 0.3);
            return;
          }
          heard.stillForSec = 0;
          // Put back at the marks for the next round: nobody walked there.
          heard.walkedM = speedMPerSec > 12 ? 0 : heard.walkedM + walkedM;
          if (heard.walkedM < FIGHT_STEP_M) return;
          heard.walkedM = 0;
          step({ x: placeM.x, y: 0, z: placeM.z }, between(24 + speedMPerSec * 16, 30, 90));
        },
      };
    },
    /** Someone walking the courtyard, frame by frame: a step each time a foot lands (the body's stridePct). */
    createWalkSound() {
      let lastStridePct = null;
      return (body, speedMPerSec) => {
        const stridePct = speedMPerSec > 0.3 ? body.stridePct : null;
        if (stridePct !== null && lastStridePct !== null && Math.floor(stridePct / 50) !== Math.floor(lastStridePct / 50)) step(body.object.position, between(20 + speedMPerSec * 9, 25, 60));
        lastStridePct = stridePct;
      };
    },
  };
}
