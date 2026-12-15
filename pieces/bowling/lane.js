// The lane as physics: a regulation lane, its gutters, the pin deck, the kickbacks the pins bounce off, the pit and
// the cushion, ten pins and the ball, on @zaisma/physics. The ball is thrown with a speed, a line and a spin; its
// hook is the lane's own, worked out here from where it is on the lane (slick with oil for the first two thirds,
// dry after), and everything it hits is the physics engine's. What's drawn is look/; who throws is throw.js.
//
// The lane runs along -z: the foul line at z 0, the head pin 18.29 m away. x is across it, y up, metres throughout.
import { createPhysics, definePhysicsWorld, loadPhysics } from "./pieces/@zaisma/physics/index.js";

/** A regulation lane: from the foul line to the head pin, its width, its gutters and the deck behind the pins. */
export const LANE = {
  lengthM: 18.29,
  halfWidthM: 0.527,
  gutterWidthM: 0.235,
  gutterDepthM: 0.095,
  deckLengthM: 0.87,
  pitDepthM: 0.45,
  approachLengthM: 4.6,
};
/**
 * Where the oil gives out: the ball skids before this, hooks after. Each game's lane is dressed a little differently
 * (up to this much either way), and every throw carries oil away, so the ball reads the dry earlier as the game goes,
 * down to the least, metres.
 */
const OIL_END_M = 12;
const OIL_DRESSING_SPREAD_M = 0.4;
const OIL_WORN_PER_THROW_M = 0.04;
const LEAST_OIL_END_M = 11;
/**
 * The pocket: a ball that comes in at less than this angle, degrees, meets the pins flat and is knocked off its line,
 * keeping this share of its speed at the flattest, so a strike needs an angle into the pins.
 */
const STRONG_ENTRY_DEG = 3.2;
const FLAT_ENTRY_SPEED_SHARE_NUMBER = 0.9;
/** The ball: radius, mass, and its fastest and slowest throws, metres a second. */
export const BALL = { radiusM: 0.109, massKg: 6.4, slowestSpeedMPerSec: 3.2, fastestSpeedMPerSec: 10.5 };
/** A pin: its height and weight, and how its profile runs from the base up (radius, height), metres. */
export const PIN = {
  heightM: 0.381,
  massKg: 1.53,
  profileM: [[0.026, 0], [0.042, 0.02], [0.056, 0.07], [0.0605, 0.114], [0.055, 0.16], [0.036, 0.225], [0.025, 0.25], [0.029, 0.29], [0.032, 0.32], [0.028, 0.352], [0.016, 0.375], [0.004, 0.381]],
};
/** The ten pins' spots, in their usual numbering: the head pin first, the back row last. */
export const PIN_SPOTS = (() => {
  const spacingM = 0.3048;
  const rowM = spacingM * Math.sin(Math.PI / 3);
  const spots = [];
  for (let rowIndex = 0; rowIndex < 4; rowIndex += 1) {
    for (let pinIndex = 0; pinIndex <= rowIndex; pinIndex += 1) spots.push({ xM: (pinIndex - rowIndex / 2) * spacingM, zM: -(LANE.lengthM + rowIndex * rowM) });
  }
  return spots;
})();
/** How a throw curves: the most it pulls sideways once it's on the dry back end, metres a second a second, at full spin. */
const HOOK_PULL_M_PER_SEC_PER_SEC = 1.0;
/** A pin counts as down once it leans this far from standing, or once it leaves the deck. */
const DOWN_LEAN_DEG = 35;
/** A throw is over this long after the ball reaches the pins, or once everything has stopped, seconds. */
const SETTLE_DURATION_SEC = 3.2;
const STILL_SPEED_M_PER_SEC = 0.03;
/** A pin still falling when the throw ends counts as down: leaning past this and still moving faster than that. */
const FALLING_LEAN_DEG = 12;
const FALLING_SPEED_M_PER_SEC = 0.15;

const gutterXPositionM = LANE.halfWidthM + LANE.gutterWidthM / 2;
const wallXPositionM = LANE.halfWidthM + LANE.gutterWidthM + 0.04;
const deckEndZPositionM = -(LANE.lengthM + LANE.deckLengthM);

function pinHullPointsM() {
  const pointsM = [];
  const sideCount = 10;
  for (const [radiusM, heightM] of PIN.profileM) {
    for (let sideIndex = 0; sideIndex < sideCount; sideIndex += 1) {
      const angleRad = (sideIndex / sideCount) * Math.PI * 2;
      pointsM.push(Math.cos(angleRad) * radiusM, heightM, Math.sin(angleRad) * radiusM);
    }
  }
  return pointsM;
}

/** The lane's world: fixed pieces, the ten pins and the ball, waiting behind the foul line. */
function laneWorld() {
  const box = (id, xM, yM, zM, sizeX, sizeY, sizeZ, extra = {}) => ({ id, motionKind: "fixed", positionM: { x: xM, y: yM, z: zM }, shapes: [{ shapeKind: "box", sizeM: { x: sizeX, y: sizeY, z: sizeZ }, surfaceName: extra.surfaceName ?? "wood" }], gripPct: extra.gripPct ?? 30, bouncePct: extra.bouncePct ?? 10 });
  const laneLengthM = LANE.lengthM + LANE.deckLengthM + LANE.approachLengthM;
  const laneMiddleZPositionM = (LANE.approachLengthM - LANE.lengthM - LANE.deckLengthM) / 2;
  const gutterLengthM = LANE.lengthM + LANE.deckLengthM;
  const pitZPositionM = deckEndZPositionM - 0.6;
  return definePhysicsWorld({
    surfaceNames: ["wood", "gutter", "pin", "ball", "cushion"],
    playerCharacterMode: "by_game",
    substepCount: 4,
    fallOutHeightM: -3,
    bodies: [
      box("lane", 0, -0.05, laneMiddleZPositionM, LANE.halfWidthM * 2, 0.1, laneLengthM, { gripPct: 12 }),
      box("gutter_left", -gutterXPositionM, -LANE.gutterDepthM - 0.05, -gutterLengthM / 2, LANE.gutterWidthM, 0.1, gutterLengthM, { surfaceName: "gutter" }),
      box("gutter_right", gutterXPositionM, -LANE.gutterDepthM - 0.05, -gutterLengthM / 2, LANE.gutterWidthM, 0.1, gutterLengthM, { surfaceName: "gutter" }),
      box("wall_left", -wallXPositionM, 0.3, -gutterLengthM / 2 - 0.5, 0.08, 0.9, gutterLengthM + 1.6, { bouncePct: 35 }),
      box("wall_right", wallXPositionM, 0.3, -gutterLengthM / 2 - 0.5, 0.08, 0.9, gutterLengthM + 1.6, { bouncePct: 35 }),
      box("pit", 0, -LANE.pitDepthM - 0.05, pitZPositionM, wallXPositionM * 2 + 3, 0.1, 1.3, { surfaceName: "cushion", gripPct: 80, bouncePct: 0 }),
      box("cushion", 0, 0.2, pitZPositionM - 0.6, wallXPositionM * 2, 1.4, 0.1, { surfaceName: "cushion", gripPct: 80, bouncePct: 5 }),
      ...PIN_SPOTS.map((spot, pinIndex) => ({ id: `pin:${pinIndex}`, positionM: { x: spot.xM, y: 0, z: spot.zM }, massKg: PIN.massKg, gripPct: 45, bouncePct: 45, angularDampingNumber: 0.4, shapes: [{ shapeKind: "hull", pointsM: pinHullPointsM(), surfaceName: "pin" }] })),
      { id: "ball", positionM: { x: 0, y: BALL.radiusM + 0.002, z: 1.5 }, massKg: BALL.massKg, gripPct: 4, bouncePct: 5, linearDampingNumber: 0.01, angularDampingNumber: 0.02, shapes: [{ shapeKind: "ball", radiusM: BALL.radiusM, surfaceName: "ball" }] },
    ],
  });
}

/**
 * Opens the lane. hooks.hit(hit) hears each knock (pin on pin, ball on pin, pin on wall: for the sound). Answers the
 * lane's calls: throwBall, update, read where things are, and set the pins for the next throw.
 */
/** The back end's sideways pull on a ball travelledM down the lane at forwardMPerSec, with spinPct. */
function hookPullOf(travelledM, forwardMPerSec, spinPct, oilEndM = OIL_END_M) {
  const dryShareNumber = Math.max(0, Math.min(1, (travelledM - oilEndM * 0.55) / (oilEndM * 0.45)));
  const speedShareNumber = Math.max(0.55, Math.min(1.2, 7.5 / Math.max(3, forwardMPerSec)));
  return HOOK_PULL_M_PER_SEC_PER_SEC * (spinPct / 100) * dryShareNumber * speedShareNumber;
}

/**
 * The line a ball would roll from startXM at the foul line with spinPct, at an everyday speed: points { xM, zM } to the
 * head pin, for the aiming line. The lane's own hook, without the pins or the ball's skid.
 */
export function curvePath(startXM, spinPct, pointCount = 40) {
  const speedMPerSec = 7.5;
  const stepSec = LANE.lengthM / speedMPerSec / (pointCount - 1);
  const points = [];
  let xM = startXM;
  let sidewaysMPerSec = 0;
  for (let index = 0; index < pointCount; index += 1) {
    const travelledM = index * stepSec * speedMPerSec;
    points.push({ xM, zM: -travelledM });
    sidewaysMPerSec += hookPullOf(travelledM, speedMPerSec, spinPct) * stepSec;
    xM = Math.max(-LANE.halfWidthM, Math.min(LANE.halfWidthM, xM + sidewaysMPerSec * stepSec));
  }
  return points;
}

export async function createLane({ hooks = {} } = {}) {
  await loadPhysics();
  const physics = createPhysics(laneWorld(), { ticksPerSec: 60, hooks: { bodyHit: (hit) => hooks.hit?.(hit) } });
  /** Pins standing for this throw (by index), the others swept away; and the throw under way, if any. */
  let standingPinIndexes = PIN_SPOTS.map((_, pinIndex) => pinIndex);
  let rolling = null;
  /** Where this game's oil gives out now, metres. */
  let oilEndM = OIL_END_M;

  const park = (bodyId, xM, zM) => physics.setBody(bodyId, { motionKind: "fixed", positionM: { x: xM, y: -5, z: zM }, velocityMPerSec: { x: 0, y: 0, z: 0 }, spinRadPerSec: { x: 0, y: 0, z: 0 } });

  /** How far a pin leans from upright, degrees, from its rotation. */
  function leanDeg(rotation) {
    // The pin's own up, turned: its y after the rotation is 1 - 2(x² + z²).
    const upY = 1 - 2 * (rotation.x * rotation.x + rotation.z * rotation.z);
    return (Math.acos(Math.max(-1, Math.min(1, upY))) * 180) / Math.PI;
  }

  /** The pins the count left standing, so the pinsetter stands exactly those (null before a count). */
  let countedStandingIndexes = null;
  /** Down at the count: down, or on its way down (a pin mid-fall when the wait runs out isn't stood back up). */
  function isPinDownAtCount(pinIndex) {
    if (isPinDown(pinIndex)) return true;
    const state = physics.bodyState(`pin:${pinIndex}`);
    const speedMPerSec = state.velocityMPerSec ? Math.hypot(state.velocityMPerSec.x, state.velocityMPerSec.y, state.velocityMPerSec.z) : 0;
    return leanDeg(state.rotation) > FALLING_LEAN_DEG && speedMPerSec > FALLING_SPEED_M_PER_SEC;
  }
  function isPinDown(pinIndex) {
    const state = physics.bodyState(`pin:${pinIndex}`);
    if (!state) return true;
    return leanDeg(state.rotation) > DOWN_LEAN_DEG || state.positionM.y < -0.05 || state.positionM.z < deckEndZPositionM - 0.05 || Math.abs(state.positionM.x) > LANE.halfWidthM + 0.02;
  }

  return {
    physics,
    /** Puts the ball in the hand: held out of the physics until it's thrown. */
    holdBall(placeM) {
      physics.setBody("ball", { motionKind: "kinematic", positionM: placeM, velocityMPerSec: { x: 0, y: 0, z: 0 }, spinRadPerSec: { x: 0, y: 0, z: 0 } });
    },
    /**
     * Lets the ball go from placeM: speedMPerSec down the lane, angleDeg off straight (+ to the right), spinPct from
     * -100 (hooks left) to 100 (hooks right).
     */
    throwBall({ placeM, speedMPerSec, angleDeg, spinPct }) {
      const clampedSpeedMPerSec = Math.max(BALL.slowestSpeedMPerSec, Math.min(BALL.fastestSpeedMPerSec, speedMPerSec));
      const angleRad = (Math.max(-6, Math.min(6, angleDeg)) * Math.PI) / 180;
      const startM = { x: placeM.x, y: Math.max(BALL.radiusM + 0.002, placeM.y), z: Math.min(placeM.z, -0.05) };
      physics.setBody("ball", { motionKind: "moving", positionM: startM, velocityMPerSec: { x: Math.sin(angleRad) * clampedSpeedMPerSec, y: Math.min(0, -0.2), z: -Math.cos(angleRad) * clampedSpeedMPerSec }, spinRadPerSec: { x: -clampedSpeedMPerSec / BALL.radiusM, y: 0, z: 0 } });
      rolling = { spinPct: Math.max(-100, Math.min(100, spinPct)), elapsedSec: 0, atPinsSec: null, isInGutter: false, laneSpeedMPerSec: clampedSpeedMPerSec, rollRad: 0, spinAxis: { x: -1, y: 0, z: 0 }, entryDeg: null, pathM: [{ xM: startM.x, zM: startM.z }] };
      oilEndM = Math.max(LEAST_OIL_END_M, oilEndM - OIL_WORN_PER_THROW_M);
    },
    /** Runs the physics, and the hook while the ball is on the lane. Answers how the throw stands. */
    update(nowMs, deltaSec) {
      if (rolling) {
        const ball = physics.bodyState("ball");
        const isOnLane = ball && Math.abs(ball.positionM.x) < LANE.halfWidthM && ball.positionM.z > -LANE.lengthM + 0.3 && ball.positionM.y < BALL.radiusM + 0.05;
        if (ball && Math.abs(ball.positionM.x) > LANE.halfWidthM + 0.02 && ball.positionM.z > -LANE.lengthM) rolling.isInGutter = true;
        if (ball && isOnLane && !rolling.isInGutter) {
          // The back end grips: a spinning ball's skid turns into a curve, harder the drier the lane gets.
          const pullMPerSecPerSec = hookPullOf(-ball.positionM.z, -ball.velocityMPerSec.z, rolling.spinPct, oilEndM);
          const velocity = ball.velocityMPerSec;
          physics.setBody("ball", { velocityMPerSec: { x: velocity.x + pullMPerSecPerSec * deltaSec, y: velocity.y, z: velocity.z } });
        }
        // Where it's been, for the lane's monitor: a point every 30 cm.
        const lastPoint = rolling.pathM[rolling.pathM.length - 1];
        if (ball && ball.positionM.z > -LANE.lengthM - 0.6 && lastPoint.zM - ball.positionM.z > 0.3) rolling.pathM.push({ xM: ball.positionM.x, zM: ball.positionM.z });
        // Into the pocket: the angle it comes in at, and a flat one knocked off its line by the pins.
        if (ball && rolling.entryDeg === null && !rolling.isInGutter && ball.positionM.z < -LANE.lengthM + 0.2) {
          const velocity = ball.velocityMPerSec;
          rolling.entryDeg = (Math.atan2(Math.abs(velocity.x), Math.max(0.1, -velocity.z)) * 180) / Math.PI;
          if (Math.abs(ball.positionM.x) < 0.2 && rolling.entryDeg < STRONG_ENTRY_DEG) {
            const keptShareNumber = FLAT_ENTRY_SPEED_SHARE_NUMBER + (1 - FLAT_ENTRY_SPEED_SHARE_NUMBER) * (rolling.entryDeg / STRONG_ENTRY_DEG);
            physics.setBody("ball", { velocityMPerSec: { x: velocity.x * keptShareNumber, y: velocity.y, z: velocity.z * keptShareNumber } });
          }
        }
        if (ball && rolling.atPinsSec === null && ball.positionM.z < -LANE.lengthM + 0.4) rolling.atPinsSec = rolling.elapsedSec;
        if (ball && rolling.atPinsSec === null && rolling.elapsedSec > 9) rolling.atPinsSec = rolling.elapsedSec;
        rolling.elapsedSec += deltaSec;
      }
      physics.update(nowMs);
    },
    /** Where the ball is and how fast it goes, or null while it's in the hand. */
    ball() {
      const state = physics.bodyState("ball");
      return state ? { positionM: state.positionM, velocityMPerSec: state.velocityMPerSec ?? { x: 0, y: 0, z: 0 }, isInGutter: rolling?.isInGutter ?? false, spinPct: rolling?.spinPct ?? 0 } : null;
    },
    /** Whether the throw is over: the ball went through and everything has stopped, or the wait ran out. */
    isSettled() {
      if (!rolling || rolling.atPinsSec === null) return false;
      const waitedSec = rolling.elapsedSec - rolling.atPinsSec;
      if (waitedSec > SETTLE_DURATION_SEC) return true;
      if (waitedSec < 1.4) return false;
      return standingPinIndexes.every((pinIndex) => {
        const state = physics.bodyState(`pin:${pinIndex}`);
        const speedMPerSec = state?.velocityMPerSec ? Math.hypot(state.velocityMPerSec.x, state.velocityMPerSec.y, state.velocityMPerSec.z) : 0;
        return speedMPerSec < STILL_SPEED_M_PER_SEC;
      });
    },
    /** A new game on a freshly dressed lane: its oil a little longer or shorter than the last one's. */
    newGame(random = Math.random) {
      oilEndM = OIL_END_M + (random() * 2 - 1) * OIL_DRESSING_SPREAD_M;
    },
    /** This throw's path so far, { xM, zM } points, and the angle it came into the pins at, degrees (null before). */
    path: () => (rolling ? { pointsM: rolling.pathM, entryDeg: rolling.entryDeg } : null),
    /** Whether the ball has reached the pins (the camera stops following it there). */
    isAtPins: () => rolling !== null && rolling.atPinsSec !== null,
    /** The pins that stood for this throw and are down now. */
    knockedPinIndexes() {
      const knocked = standingPinIndexes.filter((pinIndex) => isPinDownAtCount(pinIndex));
      countedStandingIndexes = standingPinIndexes.filter((pinIndex) => !knocked.includes(pinIndex));
      return knocked;
    },
    /** The pins still standing, by index. */
    standingPinIndexes: () => standingPinIndexes.filter((pinIndex) => !isPinDown(pinIndex)),
    /**
     * Ends the throw: the sweep takes what's down, and the pins still up are stood where they are, as a pinsetter
     * does. isFreshRack sets all ten on their spots instead (a new frame, or the tenth's bonus throws).
     */
    setPins({ isFreshRack }) {
      rolling = null;
      const counted = countedStandingIndexes;
      countedStandingIndexes = null;
      if (isFreshRack) {
        standingPinIndexes = PIN_SPOTS.map((_, pinIndex) => pinIndex);
        for (const [pinIndex, spot] of PIN_SPOTS.entries()) physics.setBody(`pin:${pinIndex}`, { motionKind: "moving", positionM: { x: spot.xM, y: 0, z: spot.zM }, rotationDeg: { x: 0, y: 0, z: 0 }, velocityMPerSec: { x: 0, y: 0, z: 0 }, spinRadPerSec: { x: 0, y: 0, z: 0 } });
        return;
      }
      // The pins the count left standing (a pin that toppled after the count stays down, but counted as standing it's
      // stood up again, so what the score says is what the deck shows).
      const stillUp = counted ?? standingPinIndexes.filter((pinIndex) => !isPinDown(pinIndex));
      for (const pinIndex of standingPinIndexes) {
        const spot = PIN_SPOTS[pinIndex];
        if (!stillUp.includes(pinIndex)) {
          park(`pin:${pinIndex}`, spot.xM, spot.zM);
          continue;
        }
        const state = physics.bodyState(`pin:${pinIndex}`);
        physics.setBody(`pin:${pinIndex}`, { motionKind: "moving", positionM: { x: state.positionM.x, y: 0, z: state.positionM.z }, rotationDeg: { x: 0, y: 0, z: 0 }, velocityMPerSec: { x: 0, y: 0, z: 0 }, spinRadPerSec: { x: 0, y: 0, z: 0 } });
      }
      standingPinIndexes = stillUp;
    },
  };
}
