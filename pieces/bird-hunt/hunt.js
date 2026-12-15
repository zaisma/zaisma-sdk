// The hunt itself, with nothing drawn: five waves of birds over the marsh, each player's shells, shots, hits and score.
// Birds rise from the reeds or cross from the sides, each kind flying its own way; a shot travels, so a fast bird far
// off needs leading, and a shotgun's spread forgives a near miss. It steps at one fixed rate, so it plays the same on
// any screen. play.js draws it, main.js runs it, and nothing here knows of either.
//
// The world: metres, x to the right, y up, z toward the hunter, who stands at the origin looking down -z.

/** The hunt's numbers. */
export const HUNT = {
  waveCount: 5,
  /** How long birds keep coming in a wave; then the last ones fly off. */
  waveDurationSec: 32,
  /** The wave's title before its first birds, and the tally after its last. */
  introDurationSec: 2.6,
  tallyDurationSec: 3.4,
  shellCount: 3,
  /** A pump's reload: every shell back in this long after Reload. */
  reloadDurationSec: 0.8,
  /** The quickest a gun fires again. */
  fireCooldownSec: 0.26,
  /** How fast the shot travels: a bird 40 metres off has moved for an eighth of a second when it gets there. */
  shotSpeedMPerSec: 320,
  /** The shot's spread across, degrees: anything inside it, or touching it with a wing, is hit. */
  spreadDeg: 1.6,
  /** Shot that far, a bird is out of range. */
  rangeM: 95,
  /** Every few hits in a row raise the multiplier by one, up to its most. */
  streakStepCount: 4,
  maximumMultiplier: 4,
  /** Two birds or more with one shot. */
  doubleBonusPoints: 150,
  gravityMPerSecPerSec: 9.8,
  /** A bird down on the water floats this long. */
  floatDurationSec: 5,
  stepSec: 1 / 60,
  /** Birds are drawn and hit this many times their real size, so they read on a screen from the blind. */
  birdSizeShare: 2,
};

/**
 * Every kind of bird: its points, how fast and how it flies, its size, how often its wings beat, and its call. A
 * protected bird costs its points when it's shot.
 */
export const BIRD_KINDS = {
  mallard: { title: "Duck", points: 100, speedMPerSec: 13, wingspanM: 0.95, weaveM: 1.1, weavePerSec: 0.7, jinkPerSec: 0, flapsPerSec: 5.5, isProtected: false },
  teal: { title: "Teal", points: 150, speedMPerSec: 17, wingspanM: 0.62, weaveM: 1.6, weavePerSec: 1.3, jinkPerSec: 0.9, flapsPerSec: 8, isProtected: false },
  goose: { title: "Goose", points: 75, speedMPerSec: 9.5, wingspanM: 1.6, weaveM: 0.4, weavePerSec: 0.4, jinkPerSec: 0, flapsPerSec: 3, isProtected: false },
  golden: { title: "Golden", points: 500, speedMPerSec: 19, wingspanM: 0.85, weaveM: 2.4, weavePerSec: 1.6, jinkPerSec: 1.4, flapsPerSec: 9, isProtected: false },
  heron: { title: "Heron", points: -300, speedMPerSec: 7, wingspanM: 1.8, weaveM: 0.3, weavePerSec: 0.3, jinkPerSec: 0, flapsPerSec: 2, isProtected: true },
};

/** A bird gone past these has got away. */
const ESCAPE = { sideM: 95, farM: 185, highM: 48, flightSec: 16 };

/** Numbers from a seed, the same every time: mulberry32. */
export function randomFrom(seed) {
  let stateNumber = seed >>> 0;
  return () => {
    stateNumber = (stateNumber + 0x6d2b79f5) >>> 0;
    let mixedNumber = stateNumber;
    mixedNumber = Math.imul(mixedNumber ^ (mixedNumber >>> 15), mixedNumber | 1);
    mixedNumber ^= mixedNumber + Math.imul(mixedNumber ^ (mixedNumber >>> 7), mixedNumber | 61);
    return ((mixedNumber ^ (mixedNumber >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One wave's groups of birds, in order: { atSec, kindName, count, entry, sideSign, x, z, height }. entry is how they
 * come: "flush" up out of the reeds, "cross" in from a side, "away" up from close by and off over the marsh, "vee"
 * high across in a V. Each wave brings more, faster, and new kinds.
 */
export function planWave(waveIndex, random) {
  const groups = [];
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = (low, high) => low + random() * (high - low);
  const gapSec = 3.9 - waveIndex * 0.32;
  let atSec = 1.2;
  let hasGolden = false;
  let hasHeron = false;
  while (atSec < HUNT.waveDurationSec - 4) {
    const choices = [["mallard", "flush"], ["mallard", "cross"], ["mallard", "flush"]];
    if (waveIndex >= 1) choices.push(["teal", "flush"], ["teal", "cross"], ["mallard", "away"]);
    if (waveIndex >= 2) choices.push(["goose", "vee"], ["teal", "away"]);
    if (waveIndex >= 3) choices.push(["teal", "flush"], ["mallard", "cross"]);
    let [kindName, entry] = pick(choices);
    // Once a wave from the second: a heron drifting through, not to be shot; from the third a golden duck, rare and quick.
    if (waveIndex >= 1 && !hasHeron && atSec > 8 && random() < 0.3) [kindName, entry, hasHeron] = ["heron", "cross", true];
    else if (waveIndex >= 2 && !hasGolden && atSec > 12 && random() < 0.35) [kindName, entry, hasGolden] = ["golden", "flush", true];
    const birdCount = kindName === "goose" ? 3 + Math.floor(random() * 3) : kindName === "golden" || kindName === "heron" ? 1 : 1 + Math.floor(random() * (waveIndex >= 3 ? 3 : 2));
    groups.push({ atSec, kindName, count: birdCount, entry, sideSign: random() < 0.5 ? -1 : 1, x: between(-28, 28), z: -between(20, 50), height: between(13, 24) });
    atSec += gapSec * between(0.75, 1.3) + (birdCount - 1) * 0.5;
  }
  return groups;
}

/** A bird's start and the places it flies through, for its group's entry. */
function flightPlanOf(group, memberIndex, random) {
  const { entry, sideSign } = group;
  const spread = (metres) => (random() - 0.5) * 2 * metres;
  if (entry === "flush") {
    const x = group.x + spread(3);
    const z = group.z + spread(3);
    const outX = sideSign * (70 + random() * 25);
    return { start: { x, y: 0.4, z }, waypoints: [{ x: x + sideSign * 6, y: 9 + random() * 4, z: z - 6 }, { x: (x + outX) / 2, y: group.height, z: z - 20 }, { x: outX, y: group.height + 8, z: z - 50 }] };
  }
  if (entry === "away") {
    const x = spread(10);
    const z = -14 - random() * 6;
    return { start: { x, y: 0.3, z }, waypoints: [{ x: x + spread(6), y: 8, z: z - 10 }, { x: x + spread(30), y: 18 + random() * 8, z: -150 }, { x: spread(60), y: 30, z: -200 }] };
  }
  // Across from one side to the other, high; a V keeps its shape behind its leader.
  const fromX = -sideSign * 92;
  const behind = entry === "vee" ? Math.ceil(memberIndex / 2) : memberIndex;
  const wingNumber = entry === "vee" ? (memberIndex % 2 === 0 ? 1 : -1) * behind : 0;
  const z = group.z - (entry === "vee" ? 30 : 0) + wingNumber * 2.6 + spread(entry === "vee" ? 0 : 4);
  const y = (entry === "vee" ? group.height + 8 : group.height) - behind * (entry === "vee" ? 0.6 : 0) + spread(entry === "vee" ? 0 : 2);
  const backM = -sideSign * behind * (entry === "vee" ? 3.2 : 4);
  return { start: { x: fromX + backM, y, z }, waypoints: [{ x: 0, y: y + spread(3), z: z + spread(8) }, { x: sideSign * 120, y: y + 4, z: z - 10 }] };
}

/**
 * A hunt for playerCount players: { players, birds, stage(), waveIndex(), waveClockSec(), takeEvents(), step(deltaSec,
 * actionsByPlayer), betweenShare() }. actionsByPlayer[i] is { aimOrigin, aimDirection, isFirePressed, isReloadPressed }:
 * a press is true for one step only.
 */
export function createHunt({ playerCount, seed: seedNumber = 1 }) {
  const random = randomFrom(seedNumber);
  const players = Array.from({ length: playerCount }, (_, index) => ({ index, score: 0, shellsLeft: HUNT.shellCount, reloadLeftSec: 0, cooldownLeftSec: 0, shotCount: 0, hitCount: 0, streak: 0, bestStreak: 0, downedByKind: {}, waveDownedCount: 0, protectedHitCount: 0 }));
  /** Every bird of the hunt so far: { kindName, x, y, z, previous..., velocity, status (flying, hit, falling, floating, gone, escaped), ... }. */
  const birds = [];
  const shots = [];
  const events = [];
  let stage = "intro";
  let stageClockSec = 0;
  let waveIndex = 0;
  let plan = planWave(0, random);
  let nextGroupIndex = 0;
  let waveBirdCount = 0;
  let waveDownedCount = 0;
  let leftoverSec = 0;
  let clockSec = 0;
  const waitingFire = [];
  const waitingReload = [];
  events.push({ kind: "wave_start", waveIndex });

  const multiplierOf = (player) => Math.min(HUNT.maximumMultiplier, 1 + Math.floor(player.streak / HUNT.streakStepCount));

  function release(group) {
    for (let memberIndex = 0; memberIndex < group.count; memberIndex++) {
      const kind = BIRD_KINDS[group.kindName];
      const flight = flightPlanOf(group, memberIndex, random);
      const speedMPerSec = kind.speedMPerSec * (1 + waveIndex * 0.07) * (0.92 + random() * 0.16);
      const bird = {
        index: birds.length,
        kindName: group.kindName,
        entry: group.entry,
        x: flight.start.x,
        y: flight.start.y,
        z: flight.start.z,
        previousX: flight.start.x,
        previousY: flight.start.y,
        previousZ: flight.start.z,
        velocityX: 0,
        velocityY: 0,
        velocityZ: 0,
        speedMPerSec,
        waypoints: flight.waypoints,
        waypointIndex: 0,
        // The flight's own wobble and jinks, so no two birds fly the same line.
        weavePhaseRad: random() * Math.PI * 2,
        jinkLeftSec: 0.5 + random(),
        jinkX: 0,
        jinkY: 0,
        flightSec: -memberIndex * (group.entry === "vee" ? 0 : 0.35),
        hitByPlayerIndex: null,
        spinRadPerSec: 0,
        status: "flying",
        statusSec: 0,
        flapPhaseRad: random() * Math.PI * 2,
      };
      // Velocity to begin along the way to the first place.
      const first = flight.waypoints[0];
      const wayM = Math.hypot(first.x - bird.x, first.y - bird.y, first.z - bird.z) || 1;
      bird.velocityX = ((first.x - bird.x) / wayM) * speedMPerSec * 0.6;
      bird.velocityY = ((first.y - bird.y) / wayM) * speedMPerSec * 0.6;
      bird.velocityZ = ((first.z - bird.z) / wayM) * speedMPerSec * 0.6;
      birds.push(bird);
      waveBirdCount += 1;
      if (memberIndex === 0) events.push({ kind: group.entry === "flush" || group.entry === "away" ? "flush" : "arrive", birdIndex: bird.index, kindName: group.kindName, count: group.count });
    }
  }

  function flyBird(bird, stepSec) {
    const kind = BIRD_KINDS[bird.kindName];
    bird.flightSec += stepSec;
    if (bird.flightSec < 0) return;
    // A bird late in the wave, or out of time, heads off faster.
    const isLeaving = stage !== "flying";
    const target = bird.waypoints[Math.min(bird.waypointIndex, bird.waypoints.length - 1)];
    const toX = target.x - bird.x;
    const toY = target.y - bird.y;
    const toZ = target.z - bird.z;
    const toM = Math.hypot(toX, toY, toZ) || 1;
    if (toM < 6 && bird.waypointIndex < bird.waypoints.length - 1) bird.waypointIndex += 1;
    const speedMPerSec = bird.speedMPerSec * (isLeaving ? 1.5 : 1) * Math.min(1, 0.55 + bird.flightSec * 0.9);
    // Steering: velocity eases toward the way to the place, quicker for a small bird.
    const turnShareNumber = Math.min(1, stepSec * (kind.wingspanM < 1 ? 2.6 : 1.4));
    bird.velocityX += ((toX / toM) * speedMPerSec - bird.velocityX) * turnShareNumber;
    bird.velocityY += ((toY / toM) * speedMPerSec - bird.velocityY) * turnShareNumber;
    bird.velocityZ += ((toZ / toM) * speedMPerSec - bird.velocityZ) * turnShareNumber;
    // A jink now and then: a sudden sideways dart.
    if (kind.jinkPerSec > 0) {
      bird.jinkLeftSec -= stepSec;
      if (bird.jinkLeftSec <= 0) {
        bird.jinkLeftSec = (0.4 + random()) / kind.jinkPerSec;
        bird.jinkX = (random() - 0.5) * 2 * kind.speedMPerSec * 0.6;
        bird.jinkY = (random() - 0.3) * kind.speedMPerSec * 0.35;
      }
      bird.jinkX *= Math.exp(-stepSec * 3);
      bird.jinkY *= Math.exp(-stepSec * 3);
    }
    const weaveMPerSec = Math.cos(bird.flightSec * kind.weavePerSec * Math.PI * 2 + bird.weavePhaseRad) * kind.weaveM * kind.weavePerSec * Math.PI * 2;
    bird.x += (bird.velocityX + bird.jinkX + weaveMPerSec * 0.7) * stepSec;
    bird.y += (bird.velocityY + bird.jinkY + weaveMPerSec * 0.3) * stepSec;
    bird.z += bird.velocityZ * stepSec;
    bird.y = Math.max(0.3, bird.y);
    const isOut = Math.abs(bird.x) > ESCAPE.sideM || bird.z < -ESCAPE.farM || bird.y > ESCAPE.highM || bird.flightSec > ESCAPE.flightSec;
    if (isOut) {
      bird.status = "escaped";
      events.push({ kind: "escape", birdIndex: bird.index, kindName: bird.kindName });
    }
  }

  function fallBird(bird, stepSec) {
    bird.velocityY -= HUNT.gravityMPerSecPerSec * stepSec;
    bird.velocityX *= Math.exp(-stepSec * 0.8);
    bird.velocityZ *= Math.exp(-stepSec * 0.8);
    bird.x += bird.velocityX * stepSec;
    bird.y += bird.velocityY * stepSec;
    bird.z += bird.velocityZ * stepSec;
    if (bird.y <= 0.05) {
      bird.y = 0.05;
      bird.status = "floating";
      bird.statusSec = 0;
      events.push({ kind: "splash", birdIndex: bird.index, kindName: bird.kindName });
    }
  }

  /** A shot leaves the gun: the birds it will meet are worked out now, where they'll be when it gets there. */
  function fire(player, action) {
    if (player.reloadLeftSec > 0 || player.cooldownLeftSec > 0) return;
    if (player.shellsLeft === 0) {
      events.push({ kind: "empty", playerIndex: player.index });
      return;
    }
    player.shellsLeft -= 1;
    player.shotCount += 1;
    player.cooldownLeftSec = HUNT.fireCooldownSec;
    const { aimOrigin: origin, aimDirection: direction } = action;
    const met = [];
    for (const bird of birds) {
      if (bird.status !== "flying" || bird.flightSec < 0 || bird.shotBy !== undefined) continue;
      const distanceM = Math.hypot(bird.x - origin.x, bird.y - origin.y, bird.z - origin.z);
      if (distanceM > HUNT.rangeM) continue;
      const travelSec = distanceM / HUNT.shotSpeedMPerSec;
      const aheadX = bird.x + bird.velocityX * travelSec - origin.x;
      const aheadY = bird.y + bird.velocityY * travelSec - origin.y;
      const aheadZ = bird.z + bird.velocityZ * travelSec - origin.z;
      const aheadM = Math.hypot(aheadX, aheadY, aheadZ) || 1;
      const cosineNumber = (aheadX * direction.x + aheadY * direction.y + aheadZ * direction.z) / aheadM;
      const offRad = Math.acos(Math.max(-1, Math.min(1, cosineNumber)));
      const reachRad = ((HUNT.spreadDeg / 2) * Math.PI) / 180 + Math.atan((BIRD_KINDS[bird.kindName].wingspanM * HUNT.birdSizeShare * 0.5) / aheadM);
      if (offRad <= reachRad) met.push({ bird, travelSec });
    }
    for (const { bird } of met) bird.shotBy = player.index;
    const arriveSec = met.length ? Math.max(...met.map((each) => each.travelSec)) : 0.12;
    shots.push({ playerIndex: player.index, arriveAtSec: clockSec + arriveSec, birds: met.map((each) => each.bird), direction });
    events.push({ kind: "shot", playerIndex: player.index, hitCount: met.length, shellsLeft: player.shellsLeft });
  }

  /** A shot arrives: its birds fall, its points are scored, a miss ends the streak. */
  function land(shot) {
    const player = players[shot.playerIndex];
    const goodBirds = shot.birds.filter((bird) => !BIRD_KINDS[bird.kindName].isProtected);
    const protectedBirds = shot.birds.filter((bird) => BIRD_KINDS[bird.kindName].isProtected);
    for (const bird of shot.birds) {
      bird.status = "falling";
      bird.statusSec = 0;
      bird.hitByPlayerIndex = player.index;
      bird.velocityY = Math.max(bird.velocityY, 0) + 2;
      bird.spinRadPerSec = (random() - 0.5) * 16;
    }
    if (!goodBirds.length) {
      player.streak = 0;
      if (!protectedBirds.length) events.push({ kind: "miss", playerIndex: player.index });
    }
    for (const bird of goodBirds) {
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      const multiplierNumber = multiplierOf(player);
      const pointCount = BIRD_KINDS[bird.kindName].points * multiplierNumber;
      player.score += pointCount;
      player.hitCount += 1;
      player.waveDownedCount += 1;
      player.downedByKind[bird.kindName] = (player.downedByKind[bird.kindName] ?? 0) + 1;
      waveDownedCount += 1;
      events.push({ kind: "hit", playerIndex: player.index, birdIndex: bird.index, kindName: bird.kindName, points: pointCount, multiplier: multiplierNumber, streak: player.streak });
    }
    if (goodBirds.length >= 2) {
      player.score += HUNT.doubleBonusPoints * (goodBirds.length - 1);
      events.push({ kind: "double", playerIndex: player.index, count: goodBirds.length, points: HUNT.doubleBonusPoints * (goodBirds.length - 1) });
    }
    for (const bird of protectedBirds) {
      player.score = Math.max(0, player.score + BIRD_KINDS[bird.kindName].points);
      player.protectedHitCount += 1;
      player.streak = 0;
      events.push({ kind: "protected_hit", playerIndex: player.index, birdIndex: bird.index, kindName: bird.kindName, points: BIRD_KINDS[bird.kindName].points });
    }
  }

  function stepOnce(stepSec, actionsByPlayer) {
    clockSec += stepSec;
    stageClockSec += stepSec;
    for (const bird of birds) {
      bird.previousX = bird.x;
      bird.previousY = bird.y;
      bird.previousZ = bird.z;
    }
    for (const player of players) {
      const action = actionsByPlayer[player.index] ?? null;
      player.cooldownLeftSec = Math.max(0, player.cooldownLeftSec - stepSec);
      if (player.reloadLeftSec > 0) {
        player.reloadLeftSec -= stepSec;
        if (player.reloadLeftSec <= 0) {
          player.reloadLeftSec = 0;
          player.shellsLeft = HUNT.shellCount;
          events.push({ kind: "reloaded", playerIndex: player.index });
        }
      }
      if (!action) continue;
      if (action.isReloadPressed && player.reloadLeftSec === 0 && player.shellsLeft < HUNT.shellCount) {
        player.reloadLeftSec = HUNT.reloadDurationSec;
        events.push({ kind: "reload", playerIndex: player.index });
      }
      if (action.isFirePressed && stage !== "done") fire(player, action);
    }
    for (let index = shots.length - 1; index >= 0; index--) {
      if (shots[index].arriveAtSec <= clockSec) {
        land(shots[index]);
        shots.splice(index, 1);
      }
    }
    for (const bird of birds) {
      bird.statusSec += stepSec;
      bird.flapPhaseRad += stepSec * BIRD_KINDS[bird.kindName].flapsPerSec * Math.PI * 2 * (bird.status === "flying" ? 1 : 0.3);
      if (bird.status === "flying") flyBird(bird, stepSec);
      else if (bird.status === "falling") fallBird(bird, stepSec);
      else if (bird.status === "floating" && bird.statusSec > HUNT.floatDurationSec) bird.status = "gone";
    }
    if (stage === "intro" && stageClockSec >= HUNT.introDurationSec) {
      stage = "flying";
      stageClockSec = 0;
      events.push({ kind: "wave_go", waveIndex });
    } else if (stage === "flying") {
      while (nextGroupIndex < plan.length && plan[nextGroupIndex].atSec <= stageClockSec) release(plan[nextGroupIndex++]);
      const isStillFlying = birds.some((bird) => bird.status === "flying" || bird.status === "falling") || shots.length > 0;
      if (stageClockSec >= HUNT.waveDurationSec && !isStillFlying) {
        stage = "tally";
        stageClockSec = 0;
        events.push({ kind: "wave_end", waveIndex, downedCount: waveDownedCount, birdCount: waveBirdCount });
      }
    } else if (stage === "tally" && stageClockSec >= HUNT.tallyDurationSec) {
      if (waveIndex + 1 >= HUNT.waveCount) {
        stage = "done";
        events.push({ kind: "done" });
      } else {
        waveIndex += 1;
        plan = planWave(waveIndex, random);
        nextGroupIndex = 0;
        waveBirdCount = 0;
        waveDownedCount = 0;
        for (const player of players) {
          player.waveDownedCount = 0;
          // A fresh wave starts with a full gun.
          player.shellsLeft = HUNT.shellCount;
          player.reloadLeftSec = 0;
        }
        stage = "intro";
        stageClockSec = 0;
        events.push({ kind: "wave_start", waveIndex });
      }
    }
  }

  return {
    players,
    birds,
    stage: () => stage,
    waveIndex: () => waveIndex,
    /** Seconds into the stage: the wave's flying time while it's flying. */
    stageClockSec: () => stageClockSec,
    clockSec: () => clockSec,
    multiplierOf,
    /** Shots in the air, for drawing their trails. */
    shots,
    takeEvents() {
      return events.splice(0, events.length);
    },
    /** Steps the hunt on by deltaSec in fixed steps; presses count once, on the first step. */
    step(deltaSec, actionsByPlayer) {
      leftoverSec = Math.min(leftoverSec + deltaSec, 0.25);
      // A press on a frame with no step waits for the next step.
      let actions = actionsByPlayer.map((action, index) => action && { ...action, isFirePressed: action.isFirePressed || waitingFire[index] === true, isReloadPressed: action.isReloadPressed || waitingReload[index] === true });
      waitingFire.length = 0;
      waitingReload.length = 0;
      if (leftoverSec < HUNT.stepSec) {
        actions.forEach((action, index) => {
          waitingFire[index] = Boolean(action?.isFirePressed);
          waitingReload[index] = Boolean(action?.isReloadPressed);
        });
        return;
      }
      while (leftoverSec >= HUNT.stepSec) {
        leftoverSec -= HUNT.stepSec;
        stepOnce(HUNT.stepSec, actions);
        actions = actions.map((action) => action && { ...action, isFirePressed: false, isReloadPressed: false });
      }
    },
    /** How far between the last two steps the drawing is: 0 to 1. */
    betweenShare: () => leftoverSec / HUNT.stepSec,
  };
}
