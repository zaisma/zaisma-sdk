// How a fighter nobody's phone holds stands: a rival, or the mouse's stand-in. A stance says where the sword hand is
// and which way the blade points; this makes the player zaismaMotion.players() would give for someone standing so,
// so a rival goes through the same fit and the same rules as a real player.
//
// Stances are written in the room's frame as a player stands in it: x to the player's right, y up, z toward the
// player from the screen, so the other fighter is toward -z. handM is the sword hand's wrist from the chest; bladeWay
// is the way the blade points; leanM tips the chest over the hips (x sideways, z back and forth).

/** The joints of a fitted body, in the order its positions_m keeps them (zaismaCamera, zaismaMotion). */
const JOINT_NAMES = ["hips", "chest", "head", "nose", "left_shoulder", "left_elbow", "left_wrist", "left_hand", "right_shoulder", "right_elbow", "right_wrist", "right_hand", "left_hip", "left_knee", "left_ankle", "left_heel", "left_toes", "right_hip", "right_knee", "right_ankle", "right_heel", "right_toes"];
/** The standard body's lengths, metres. */
const UPPER_ARM_M = 0.28;
const FOREARM_M = 0.25;
const HAND_M = 0.085;
const TRUNK_M = 0.494;
const NECK_M = 0.201;
const SHOULDER_HALF_M = 0.18;
/** How far down the grip the off hand holds a two-handed sword, metres. */
const SECOND_HAND_M = 0.1;

const plus = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const minus = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const times = (vector, number) => [vector[0] * number, vector[1] * number, vector[2] * number];
const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const cross = (first, second) => [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
const unit = (vector) => times(vector, 1 / (Math.hypot(...vector) || 1));

/** A stance part of the way to another: share 0 is first, 1 is second. Blades turn the short way. */
export function mixStances(first, second, shareNumber) {
  const mix = (from, to) => from.map((coordinateNumber, axis) => coordinateNumber + (to[axis] - coordinateNumber) * shareNumber);
  return { handM: mix(first.handM, second.handM), bladeWay: unit(mix(first.bladeWay, second.bladeWay)), leanM: mix(first.leanM ?? [0, 0, 0], second.leanM ?? [0, 0, 0]), isTwoHanded: shareNumber < 0.5 ? first.isTwoHanded : second.isTwoHanded };
}

/** Eases a share in and out: slow at both ends. */
export const smooth = (shareNumber) => {
  const heldNumber = Math.min(1, Math.max(0, shareNumber));
  return heldNumber * heldNumber * (3 - 2 * heldNumber);
};

/** The elbow of an arm from shoulder to wrist, bent toward hintWay. */
function elbowOf(shoulderM, wristM, hintWay) {
  const toWrist = minus(wristM, shoulderM);
  const reachM = Math.min(UPPER_ARM_M + FOREARM_M - 0.002, Math.max(0.05, Math.hypot(...toWrist)));
  const along = unit(toWrist);
  const cosineNumber = (UPPER_ARM_M ** 2 + reachM ** 2 - FOREARM_M ** 2) / (2 * UPPER_ARM_M * reachM);
  const sineNumber = Math.sqrt(Math.max(0, 1 - cosineNumber * cosineNumber));
  const bend = unit(minus(hintWay, times(along, dot(hintWay, along))));
  return plus(shoulderM, plus(times(along, UPPER_ARM_M * cosineNumber), times(bend, UPPER_ARM_M * sineNumber)));
}

/** A wrist no further from its shoulder than the arm reaches. */
function reachable(shoulderM, wristM) {
  const toWrist = minus(wristM, shoulderM);
  const lengthM = Math.hypot(...toWrist);
  const mostM = UPPER_ARM_M + FOREARM_M - 0.003;
  return lengthM <= mostM ? wristM : plus(shoulderM, times(toWrist, mostM / lengthM));
}

/**
 * The rotation { x, y, z, w } of a phone that points along bladeWay, its screen's side up as far as that allows, or
 * toward flatWay when given: the screen's side is the blade's flat, so a flatWay across the cut turns the edge into it.
 */
function phoneRotation(bladeWay, flatWay = null) {
  // A phone points along its own -z, its screen's side up along its +y.
  const back = unit(times(bladeWay, -1));
  const upward = flatWay && Math.abs(dot(unit(flatWay), back)) < 0.95 ? flatWay : Math.abs(back[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
  const right = unit(cross(upward, back));
  const up = cross(back, right);
  const traceNumber = right[0] + up[1] + back[2];
  if (traceNumber > 0) {
    const scaleNumber = Math.sqrt(traceNumber + 1) * 2;
    return { x: (up[2] - back[1]) / scaleNumber, y: (back[0] - right[2]) / scaleNumber, z: (right[1] - up[0]) / scaleNumber, w: scaleNumber / 4 };
  }
  if (right[0] > up[1] && right[0] > back[2]) {
    const scaleNumber = Math.sqrt(1 + right[0] - up[1] - back[2]) * 2;
    return { x: scaleNumber / 4, y: (up[0] + right[1]) / scaleNumber, z: (back[0] + right[2]) / scaleNumber, w: (up[2] - back[1]) / scaleNumber };
  }
  if (up[1] > back[2]) {
    const scaleNumber = Math.sqrt(1 + up[1] - right[0] - back[2]) * 2;
    return { x: (up[0] + right[1]) / scaleNumber, y: scaleNumber / 4, z: (back[1] + up[2]) / scaleNumber, w: (back[0] - right[2]) / scaleNumber };
  }
  const scaleNumber = Math.sqrt(1 + back[2] - right[0] - up[1]) * 2;
  return { x: (back[0] + right[2]) / scaleNumber, y: (back[1] + up[2]) / scaleNumber, z: scaleNumber / 4, w: (right[1] - up[0]) / scaleNumber };
}

/** How fast a stance's blade turns its edge into a cut, and how fast its tip must go for the turn to follow it. */
const EDGE_TURN_RATE_PER_SEC = 30;
const EDGE_LEADING_SPEED_M_PER_SEC = 0.8;
const EDGE_TIP_M = 0.7;

/**
 * Turns a stance's blade so its edge leads each cut, as a hand on a real grip does without thinking: for the mouse,
 * touch and keys, and the rivals, whose stances say where the blade points but not which way its edge faces. A
 * phone's own turn says that, so a phone player turns the edge themselves. Answers lead(stance, deltaSec): the stance
 * with its flatWay.
 */
export function createEdgeLeader() {
  let lastTipM = null;
  let flatWay = null;
  return (stance, deltaSec) => {
    const bladeWay = unit(stance.bladeWay);
    const tipM = plus(stance.handM, times(bladeWay, EDGE_TIP_M));
    if (lastTipM && deltaSec > 0) {
      const moved = minus(tipM, lastTipM);
      const across = cross(bladeWay, moved);
      const acrossM = Math.hypot(...across);
      if (acrossM / deltaSec > EDGE_LEADING_SPEED_M_PER_SEC) {
        // Either edge cuts: turn the nearer way.
        let wanted = times(across, 1 / acrossM);
        if (flatWay && dot(wanted, flatWay) < 0) wanted = times(wanted, -1);
        const shareNumber = Math.min(1, EDGE_TURN_RATE_PER_SEC * deltaSec);
        flatWay = flatWay ? unit(plus(times(flatWay, 1 - shareNumber), times(wanted, shareNumber))) : wanted;
      }
    }
    lastTipM = tipM;
    return flatWay ? { ...stance, flatWay } : stance;
  };
}

/**
 * The player standing in a stance, the sword in the right hand: what zaismaMotion.players() gives for someone the
 * camera sees whole with a phone. seatIndex is the phone's seat at this screen, or null for none (a rival). The feet
 * stand apart, the left ahead, as a fencer's do.
 */
export function stancePlayer(stance, { seatIndex = null } = {}) {
  const leanM = stance.leanM ?? [0, 0, 0];
  const hipsM = [0, 0.91, 0];
  const trunkWay = unit([leanM[0], TRUNK_M, leanM[2]]);
  const chestM = plus(hipsM, times(trunkWay, TRUNK_M));
  const headM = plus(chestM, times(trunkWay, NECK_M));
  const joints = { hips: hipsM, chest: chestM, head: headM, nose: plus(headM, [0, 0, -0.1]) };
  const rightShoulderM = plus(chestM, [SHOULDER_HALF_M, 0, 0]);
  const leftShoulderM = plus(chestM, [-SHOULDER_HALF_M, 0, 0]);
  const rightWristM = reachable(rightShoulderM, plus(chestM, stance.handM));
  const bladeWay = unit(stance.bladeWay);
  // The off hand: on the grip below the sword hand, or out for balance.
  const leftWristM = reachable(leftShoulderM, stance.isTwoHanded ? minus(rightWristM, times(bladeWay, SECOND_HAND_M)) : plus(chestM, [-0.26, -0.32, -0.08]));
  for (const [side, shoulderM, wristM, across] of [["right", rightShoulderM, rightWristM, 1], ["left", leftShoulderM, leftWristM, -1]]) {
    const elbowM = elbowOf(shoulderM, wristM, [across * 0.6, -1, 0.35]);
    joints[`${side}_shoulder`] = shoulderM;
    joints[`${side}_elbow`] = elbowM;
    joints[`${side}_wrist`] = wristM;
    joints[`${side}_hand`] = plus(wristM, times(unit(minus(wristM, elbowM)), HAND_M));
  }
  for (const [side, across, forwardM] of [["left", -1, -0.12], ["right", 1, 0.1]]) {
    const hipM = plus(hipsM, [across * 0.1, 0, 0]);
    const ankleM = [across * 0.17, 0.08, forwardM];
    const kneeM = plus(times(plus(hipM, ankleM), 0.5), [0, 0, -0.04]);
    Object.assign(joints, { [`${side}_hip`]: hipM, [`${side}_knee`]: kneeM, [`${side}_ankle`]: ankleM, [`${side}_heel`]: plus(ankleM, [0, -0.07, 0.03]), [`${side}_toes`]: plus(ankleM, [0, -0.07, -0.14]) });
  }
  const floorM = Math.min(joints.left_heel[1], joints.left_toes[1], joints.right_heel[1], joints.right_toes[1]);
  const body = {
    person_index: seatIndex,
    stance: "standing",
    confidence_pct: 90,
    is_left_foot_planted: true,
    is_right_foot_planted: true,
    positions_m: JOINT_NAMES.flatMap((jointName) => [joints[jointName][0], joints[jointName][1] - floorM, joints[jointName][2]]),
    velocities_m_per_sec: JOINT_NAMES.flatMap(() => [0, 0, 0]),
    confidences_pct: JOINT_NAMES.map(() => 90),
  };
  const hand = { position_m: { x: rightWristM[0], y: rightWristM[1] - floorM, z: rightWristM[2] }, velocity_m_per_sec: { x: 0, y: 0, z: 0 }, rotation: phoneRotation(bladeWay, stance.flatWay ?? null), turn_rate_rad_per_sec: { x: 0, y: 0, z: 0 }, position_confidence_pct: 90, rotation_confidence_pct: 90, source_kind: "both" };
  return { seat_index: seatIndex, person_index: seatIndex, source_kind: "both", calibration_status: "calibrated", body, left_hand: null, right_hand: hand, remote_hand_side: "right", pointer: null, remote: null };
}
