// The race: six karts on the grid, the lights, three laps, and who's where. It steps every kart at kart.js's fixed rate,
// the people's from their controls and the rivals' from their drivers (rivals.js), keeps each kart's laps and times,
// and says what happened (a lap, the last lap, a place gained, the finish) for the look and the sound to show.
import { KART, STEP_SEC, boost, bumpKarts, createKart, speedOf, stepKart } from "./kart.js";
import { createRivalDriver } from "./rivals.js";
import { LINE, TRACK, pointAt } from "./track.js";

export const RACE = {
  kartCount: 6,
  /** The lights: this long on each of the three, seconds, then go. */
  lightSec: 1,
  /** Gas first pressed this long before go, seconds, gives a flying start; before startStallFromSec, a stall. */
  startBoostFromSec: 0.85,
  startStallFromSec: 1.7,
  stallSec: 0.9,
  /** The grid: rows this far apart, metres, the first this far behind the line, two abreast this far either side. */
  gridRowM: 7,
  gridFirstM: 5,
  gridSideM: 3.2,
  /** The people start here on the grid: fifth and sixth, with the pack to chase. */
  firstPersonSlotIndex: 4,
  /** After the first person finishes, the race waits this long for the rest, seconds. */
  finishWaitSec: 8,
};

/** Where a slot on the grid is: { x, z, headingRad }. */
export function gridSlot(slotIndex) {
  const rowIndex = Math.floor(slotIndex / 2);
  const sideNumber = slotIndex % 2 === 0 ? -1 : 1;
  const point = pointAt(-RACE.gridFirstM - rowIndex * RACE.gridRowM - (sideNumber > 0 ? RACE.gridRowM / 2 : 0));
  return {
    x: point.x - point.tangentZ * sideNumber * RACE.gridSideM,
    z: point.z + point.tangentX * sideNumber * RACE.gridSideM,
    headingRad: Math.atan2(point.tangentX, point.tangentZ),
  };
}

/**
 * A race. people: how many karts people drive (1 or 2); level: the rivals' (rivals.js RIVAL_LEVELS). Answers
 * { karts, stage(), step(deltaSec, controlsByPerson), placeOf(kartIndex), events(), ... }. Each kart in karts carries
 * { isPerson, personIndex, lap, lapTimesSec, finishedAtSec, ... } beside its driving.
 */
export function createRace({ personCount = 1, level = "club", seed: seedNumber = 1 }) {
  const personSlots = Array.from({ length: personCount }, (_, index) => RACE.firstPersonSlotIndex + index);
  const karts = [];
  let rivalIndex = 0;
  for (let slotIndex = 0; slotIndex < RACE.kartCount; slotIndex += 1) {
    const kart = createKart(gridSlot(slotIndex));
    const personIndex = personSlots.indexOf(slotIndex);
    kart.slotIndex = slotIndex;
    kart.isPerson = personIndex >= 0;
    kart.personIndex = personIndex >= 0 ? personIndex : null;
    kart.rivalIndex = personIndex >= 0 ? null : rivalIndex;
    if (!kart.isPerson) {
      // Each rival its own side of the road and its own pace, a little either side of its level's.
      const laneShareNumber = ((rivalIndex % 3) - 1) * 0.6 + (slotIndex % 2 ? 0.15 : -0.15);
      kart.driver = createRivalDriver({ level, lane: laneShareNumber, seed: seedNumber * 13 + rivalIndex });
      kart.paceShare = 0.97 + ((rivalIndex * 37 + seedNumber * 11) % 7) * 0.008;
      rivalIndex += 1;
    }
    kart.totalM = kart.place.distanceM - LINE.lengthM;
    kart.lastDistanceM = kart.place.distanceM;
    kart.lap = 0;
    kart.lapTimesSec = [];
    kart.lapStartSec = 0;
    kart.finishedAtSec = null;
    kart.gasFromSec = null;
    kart.stallLeftSec = 0;
    karts.push(kart);
  }
  let stage = "lights";
  let clockSec = -RACE.lightSec * 3;
  let leftoverSec = 0;
  let firstFinishSec = null;
  let events = [];
  let places = karts.map((_, index) => index);

  const lightsOn = () => (clockSec >= 0 ? 4 : Math.min(3, Math.floor((clockSec + RACE.lightSec * 3) / RACE.lightSec) + 1));

  function stepOnce(controlsByPerson) {
    clockSec += STEP_SEC;
    if (stage === "lights" && clockSec >= 0) {
      stage = "racing";
      events.push({ kind: "go" });
      for (const kart of karts) {
        if (kart.isPerson) {
          const controls = controlsByPerson[kart.personIndex] ?? {};
          const earlySec = kart.gasFromSec === null ? null : -kart.gasFromSec;
          if (controls.gasShare > 0.5 && earlySec !== null && earlySec <= RACE.startBoostFromSec) {
            boost(kart, KART.startBoostSec);
            events.push({ kind: "flying_start", kartIndex: karts.indexOf(kart) });
          } else if (earlySec !== null && earlySec > RACE.startStallFromSec && controls.gasShare > 0.5) {
            kart.stallLeftSec = RACE.stallSec;
            events.push({ kind: "stall", kartIndex: karts.indexOf(kart) });
          }
        } else if ((kart.rivalIndex * 5 + 3) % 4 === 0) boost(kart, KART.startBoostSec * 0.6);
      }
    }
    for (const [kartIndex, kart] of karts.entries()) {
      kart.events = [];
      let controls;
      if (kart.isPerson) {
        controls = controlsByPerson[kart.personIndex] ?? { steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false };
        if (stage === "lights") {
          // The gas held on the grid: when it went down decides the start.
          if (controls.gasShare > 0.5 && kart.gasFromSec === null) kart.gasFromSec = clockSec;
          if (controls.gasShare <= 0.5) kart.gasFromSec = null;
        }
        if (kart.finishedAtSec !== null) controls = { steerShare: 0, gasShare: 0, isBraking: speedOf(kart) > 4, isDriftHeld: false };
      } else {
        const ownControls = kart.driver.drive(kart, { stepSec: STEP_SEC, playerDistanceM: leadingPersonM(), ownDistanceM: kart.totalM, isRacing: stage !== "lights" });
        controls = { ...ownControls, gasShare: ownControls.gasShare * (kart.finishedAtSec === null ? 1 : 0.4) };
      }
      if (kart.stallLeftSec > 0) {
        kart.stallLeftSec -= STEP_SEC;
        controls = { ...controls, gasShare: 0 };
      }
      // On the grid, every kart waits parked for the lights; only its wheel turns.
      if (stage === "lights") {
        kart.previousX = kart.x;
        kart.previousZ = kart.z;
        kart.previousHeadingRad = kart.headingRad;
        kart.steerShare = Math.max(-1, Math.min(1, controls.steerShare || 0));
      } else stepKart(kart, kart.isPerson ? controls : { ...controls, topShare: kart.paceShare });
      // Round the loop: the distance gone on, laps counted as the line is crossed.
      let gainM = kart.place.distanceM - kart.lastDistanceM;
      if (gainM < -LINE.lengthM / 2) gainM += LINE.lengthM;
      if (gainM > LINE.lengthM / 2) gainM -= LINE.lengthM;
      kart.totalM += gainM;
      kart.lastDistanceM = kart.place.distanceM;
      const lapNowNumber = Math.floor(kart.totalM / LINE.lengthM) + 1;
      if (lapNowNumber > kart.lap && stage === "racing" && kart.finishedAtSec === null) {
        if (kart.lap >= 1) kart.lapTimesSec.push(clockSec - kart.lapStartSec);
        kart.lapStartSec = clockSec;
        kart.lap = lapNowNumber;
        if (kart.lap > TRACK.lapCount) {
          kart.finishedAtSec = clockSec;
          kart.lap = TRACK.lapCount;
          if (firstFinishSec === null && kart.isPerson) firstFinishSec = clockSec;
          events.push({ kind: "finish", kartIndex, place: placeOf(kartIndex) });
        } else if (kart.lap > 1) events.push({ kind: kart.lap === TRACK.lapCount ? "last_lap" : "lap", kartIndex, lap: kart.lap });
      }
    }
    bumpKarts(karts);
    // What happened to each kart this step: a boost, a drift begun, the barrier, a bump.
    for (const [kartIndex, kart] of karts.entries()) for (const what of kart.events) events.push({ kind: what, kartIndex });
    // Places: the finished in the order they finished, then the rest by how far they've gone.
    const before = places;
    places = karts.map((_, index) => index).sort((firstIndex, secondIndex) => {
      const firstKart = karts[firstIndex];
      const secondKart = karts[secondIndex];
      if (firstKart.finishedAtSec !== null || secondKart.finishedAtSec !== null) return (firstKart.finishedAtSec ?? Infinity) - (secondKart.finishedAtSec ?? Infinity);
      return secondKart.totalM - firstKart.totalM;
    });
    if (stage === "racing") {
      for (const kart of karts) {
        if (!kart.isPerson || kart.finishedAtSec !== null) continue;
        const kartIndex = karts.indexOf(kart);
        const wasIndex = before.indexOf(kartIndex);
        const nowIndex = places.indexOf(kartIndex);
        if (nowIndex < wasIndex) events.push({ kind: "place_gained", kartIndex, place: nowIndex + 1 });
        if (nowIndex > wasIndex) events.push({ kind: "place_lost", kartIndex, place: nowIndex + 1 });
      }
    }
    const peopleDone = karts.filter((kart) => kart.isPerson).every((kart) => kart.finishedAtSec !== null);
    if (stage === "racing" && peopleDone && firstFinishSec !== null && (clockSec - firstFinishSec > RACE.finishWaitSec || karts.every((kart) => kart.finishedAtSec !== null))) {
      stage = "done";
      events.push({ kind: "done" });
    }
  }

  function leadingPersonM() {
    let bestM = null;
    for (const kart of karts) if (kart.isPerson && (bestM === null || kart.totalM > bestM)) bestM = kart.totalM;
    return bestM;
  }

  function placeOf(kartIndex) {
    return places.indexOf(kartIndex) + 1;
  }

  return {
    karts,
    stage: () => stage,
    /** Seconds since go: below 0 while the lights are on. */
    clockSec: () => clockSec,
    /** How many of the lights are lit: 1 to 3, or 4 once they're out (go). */
    lightsOn,
    placeOf,
    /** The karts in their places, first first: their indexes. */
    order: () => [...places],
    /** What happened since the last call. */
    takeEvents() {
      const taken = events;
      events = [];
      return taken;
    },
    /** Moves the race on by deltaSec, in fixed steps. controlsByPerson: each person's controls (hands.js). */
    step(deltaSec, controlsByPerson) {
      if (stage === "done") return;
      leftoverSec += Math.min(deltaSec, 0.1);
      while (leftoverSec >= STEP_SEC) {
        leftoverSec -= STEP_SEC;
        stepOnce(controlsByPerson);
        if (stage === "done") break;
      }
    },
    /** How far between the last step and the next the screen is, 0 to 1, to draw the karts smoothly between them. */
    betweenShare: () => leftoverSec / STEP_SEC,
  };
}
