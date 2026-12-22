// Layers for a pose of the Zaisma skeleton: a swing on one arm, an aim on the chest and head, a flinch, a carried
// crate's arms, each laid over whatever the body is doing, on the bones it names and no others. A layer overrides
// bones or adds a turn to them, by a weight; and a change of pose is carried over instead of cross-faded: the
// difference between the old pose and the new one dies away bone by bone, so nothing pops and nothing slides
// through a halfway pose. No engine, no dependencies. MIT licensed.
//
//   import { createLayers } from "./pieces/@zaisma/skeleton/layers.js";
//
//   const layers = createLayers();
//   layers.set("aim", { blendKind: "additive", turnSpaceKind: "body", rotations: { chest: chestTurn, head: headTurn } });
//   // each frame, over the pose the gait or an animation gave:
//   const pose = layers.apply(basePose, deltaSec);
//
// The body piece (@zaisma/body) does this for you: body.setLayer(...), body.clearLayer(...).

import { BONES, BONE_NAMES, SkeletonError, invertRotation, multiplyRotations } from "./index.js";

const NO_ROTATION = Object.freeze([0, 0, 0, 1]);
const boneIndexOf = Object.fromEntries(BONE_NAMES.map((boneName, boneIndex) => [boneName, boneIndex]));
const parentIndexOf = BONES.map((bone) => (bone.parentName ? boneIndexOf[bone.parentName] : -1));
const sided = (...names) => ["left", "right"].flatMap((side) => names.map((name) => `${side}_${name}`));

/**
 * The named sets of bones a layer is laid on. Give one's name as a layer's mask, or a list of bone names of your
 * own, or bone names with how much of the layer each takes ({ chest: 60, head: 100 }, each 0 to 100).
 */
export const BONE_MASKS = Object.freeze({
  whole_body: Object.freeze([...BONE_NAMES]),
  upper_body: Object.freeze(["spine", "chest", "neck", "head", ...sided("shoulder", "upper_arm", "lower_arm", "hand")]),
  lower_body: Object.freeze(["hips", ...sided("upper_leg", "lower_leg", "foot")]),
  torso: Object.freeze(["spine", "chest"]),
  head: Object.freeze(["neck", "head"]),
  arms: Object.freeze(sided("shoulder", "upper_arm", "lower_arm", "hand")),
  left_arm: Object.freeze(["left_shoulder", "left_upper_arm", "left_lower_arm", "left_hand"]),
  right_arm: Object.freeze(["right_shoulder", "right_upper_arm", "right_lower_arm", "right_hand"]),
  legs: Object.freeze(sided("upper_leg", "lower_leg", "foot")),
  left_leg: Object.freeze(["left_upper_leg", "left_lower_leg", "left_foot"]),
  right_leg: Object.freeze(["right_upper_leg", "right_lower_leg", "right_foot"]),
});

/** The masks' names. */
export const BONE_MASK_NAMES = Object.freeze(Object.keys(BONE_MASKS));

/** How a layer meets the pose under it: "override" turns its bones to its own rotations, "additive" adds its turns to theirs. */
export const LAYER_BLEND_KINDS = Object.freeze(["override", "additive"]);
/** What an additive layer's turns are about: the bone's own axes ("bone"), or the body's (x to its left, y up, z the way it faces: "body"), whatever the bones above it are doing. */
export const LAYER_TURN_SPACE_KINDS = Object.freeze(["bone", "body"]);

const LAYER_FIELDS = ["blendKind", "turnSpaceKind", "mask", "weightPct", "rotations", "hipsPositionM", "hipsOffsetM", "orderNumber", "transitionDurationSec", "feetOffsetM"];
/** How long a layer that comes or goes is carried over, seconds, unless it says. */
const LAYER_TRANSITION_DURATION_SEC = 0.2;

function refuse(code, message, field, fix) {
  throw new SkeletonError(code, message, field, fix);
}

const isRotation = (given) => Array.isArray(given) && given.length === 4 && given.every(Number.isFinite);
const isPoint = (given) => Array.isArray(given) && given.length === 3 && given.every(Number.isFinite);

/**
 * How much of a layer each bone takes, 0 to 1, in the skeleton's order: from a mask's name (BONE_MASKS), a list of
 * bone names, or bone names with a share each, 0 to 100. Throws SkeletonError "bad_mask" for anything else.
 */
export function boneMask(mask) {
  const weights = new Float32Array(BONE_NAMES.length);
  const names = typeof mask === "string" ? BONE_MASKS[mask] : Array.isArray(mask) ? mask : null;
  if (typeof mask === "string" && !names) refuse("bad_mask", `There's no mask "${mask}".`, "mask", `Use one of: ${BONE_MASK_NAMES.join(", ")}; or give a list of bone names.`);
  if (names) {
    for (const boneName of names) {
      if (!(boneName in boneIndexOf)) refuse("bad_mask", `The mask names "${boneName}", which isn't a bone.`, "mask", `Use the skeleton's bone names: ${BONE_NAMES.join(", ")}.`);
      weights[boneIndexOf[boneName]] = 1;
    }
    return weights;
  }
  if (!mask || typeof mask !== "object") refuse("bad_mask", "A mask is a name, a list of bone names, or bone names with a share each.", "mask", `Give one of ${BONE_MASK_NAMES.join(", ")}, a list like ["chest", "head"], or shares like { chest: 60, head: 100 }.`);
  for (const [boneName, weightPct] of Object.entries(mask)) {
    if (!(boneName in boneIndexOf)) refuse("bad_mask", `The mask names "${boneName}", which isn't a bone.`, "mask", `Use the skeleton's bone names: ${BONE_NAMES.join(", ")}.`);
    if (!Number.isFinite(weightPct) || weightPct < 0 || weightPct > 100) refuse("bad_mask", `The mask gives ${boneName} ${weightPct}.`, "mask", "Give each bone how much of the layer it takes, 0 to 100.");
    weights[boneIndexOf[boneName]] = weightPct / 100;
  }
  return weights;
}

// ---- Small maths ----

/** A rotation part of the way from one to another, the short way round. */
export function mixRotations(first, second, blendNumber) {
  if (blendNumber <= 0) return first;
  if (blendNumber >= 1) return second;
  let cosineNumber = first[0] * second[0] + first[1] * second[1] + first[2] * second[2] + first[3] * second[3];
  const flipNumber = cosineNumber < 0 ? -1 : 1;
  cosineNumber *= flipNumber;
  let fromNumber = 1 - blendNumber;
  let toNumber = blendNumber;
  if (cosineNumber < 0.9995) {
    const angleRad = Math.acos(cosineNumber);
    const sineNumber = Math.sin(angleRad);
    fromNumber = Math.sin(fromNumber * angleRad) / sineNumber;
    toNumber = Math.sin(toNumber * angleRad) / sineNumber;
  }
  toNumber *= flipNumber;
  const mixed = [fromNumber * first[0] + toNumber * second[0], fromNumber * first[1] + toNumber * second[1], fromNumber * first[2] + toNumber * second[2], fromNumber * first[3] + toNumber * second[3]];
  const lengthNumber = Math.hypot(mixed[0], mixed[1], mixed[2], mixed[3]);
  return [mixed[0] / lengthNumber, mixed[1] / lengthNumber, mixed[2] / lengthNumber, mixed[3] / lengthNumber];
}

/** A rotation as the turn it is: [x, y, z] along its axis, as long as its angle in radians, the short way round. */
function turnOf(rotation) {
  const signNumber = rotation[3] < 0 ? -1 : 1;
  const sineNumber = Math.hypot(rotation[0], rotation[1], rotation[2]);
  if (sineNumber < 1e-9) return [0, 0, 0];
  const scaleNumber = (2 * Math.atan2(sineNumber, signNumber * rotation[3]) * signNumber) / sineNumber;
  return [rotation[0] * scaleNumber, rotation[1] * scaleNumber, rotation[2] * scaleNumber];
}

/** The rotation about an axis (a unit vector) by an angle. */
function rotationAbout(axis, angleRad) {
  const sineNumber = Math.sin(angleRad / 2);
  return [axis[0] * sineNumber, axis[1] * sineNumber, axis[2] * sineNumber, Math.cos(angleRad / 2)];
}

/** How far apart two rotations are, as an angle in degrees. */
export function rotationAngleDeg(first, second) {
  const cosineNumber = Math.min(1, Math.abs(first[0] * second[0] + first[1] * second[1] + first[2] * second[2] + first[3] * second[3]));
  return (2 * Math.acos(cosineNumber) * 180) / Math.PI;
}

// ---- Carrying a change over ----

/** The most a carried difference may be already closing at, as a share of what closes it evenly over its duration: faster, it would overshoot. */
const CARRY_MOST_CLOSING_NUMBER = 5;

/**
 * What's left of a difference that was from, changing at ratePerSec, elapsedSec into a carry of durationSec: a
 * fifth-degree curve that starts at the difference and its speed, and ends at nothing with no speed and no pull, so
 * it never pops at either end.
 */
function carried(from, ratePerSec, elapsedSec, durationSec) {
  if (elapsedSec >= durationSec) return 0;
  const signNumber = from < 0 ? -1 : 1;
  const [startNumber, speedNumber, endSec, atSec] = [from * signNumber, ratePerSec * signNumber, durationSec, elapsedSec];
  const pullNumber = (-8 * speedNumber * endSec - 20 * startNumber) / endSec ** 2;
  const fifthNumber = -(pullNumber * endSec ** 2 + 6 * speedNumber * endSec + 12 * startNumber) / (2 * endSec ** 5);
  const fourthNumber = (3 * pullNumber * endSec ** 2 + 16 * speedNumber * endSec + 30 * startNumber) / (2 * endSec ** 4);
  const thirdNumber = -(3 * pullNumber * endSec ** 2 + 12 * speedNumber * endSec + 20 * startNumber) / (2 * endSec ** 3);
  return signNumber * (fifthNumber * atSec ** 5 + fourthNumber * atSec ** 4 + thirdNumber * atSec ** 3 + (pullNumber / 2) * atSec ** 2 + speedNumber * atSec + startNumber);
}

/**
 * Carries a change of pose over. Give apply each frame's pose, and it answers the same pose; call begin before a
 * frame whose pose jumps (another way of moving, a layer that comes or goes) and the jump doesn't show: each bone
 * keeps going from where it was, as fast as it was turning, and the difference dies away over the duration. Two
 * poses are never mixed, so nothing passes through a halfway pose, and a second change while one is carried
 * starts from wherever the bones are.
 */
export function createCarryOver() {
  let pendingSec = 0;
  let against = null;
  let last = null;
  let before = null;
  let lastDeltaSec = 0;
  let carry = null;

  /** The difference between a pose as shown and the pose it would now be, for each bone that has any. */
  function start(target, durationSec) {
    const shownLast = last;
    const targetLast = against?.last ?? target;
    const targetBefore = against?.before ?? targetLast;
    const decayPerSec = CARRY_MOST_CLOSING_NUMBER / durationSec;
    const bones = [];
    for (const boneName of BONE_NAMES) {
      const shown = shownLast.rotations[boneName] ?? NO_ROTATION;
      const turn = turnOf(multiplyRotations(shown, invertRotation(targetLast.rotations[boneName] ?? NO_ROTATION)));
      const angleRad = Math.hypot(turn[0], turn[1], turn[2]);
      if (angleRad < 1e-5) continue;
      const axis = [turn[0] / angleRad, turn[1] / angleRad, turn[2] / angleRad];
      let ratePerSec = 0;
      if (before && lastDeltaSec > 0) {
        const turnBefore = turnOf(multiplyRotations(before.rotations[boneName] ?? NO_ROTATION, invertRotation(targetBefore.rotations[boneName] ?? NO_ROTATION)));
        // Only as fast as takes the difference toward nothing, and never so fast it swings out the other side.
        ratePerSec = Math.min(0, Math.max(-decayPerSec * angleRad, (angleRad - (turnBefore[0] * axis[0] + turnBefore[1] * axis[1] + turnBefore[2] * axis[2])) / lastDeltaSec));
      }
      bones.push({ boneName, axis, angleRad, ratePerSec });
    }
    const hips = [0, 1, 2].map((axisIndex) => {
      const fromM = shownLast.hipsPositionM[axisIndex] - targetLast.hipsPositionM[axisIndex];
      let ratePerSec = 0;
      if (before && lastDeltaSec > 0 && fromM !== 0) {
        const changeMPerSec = (fromM - (before.hipsPositionM[axisIndex] - targetBefore.hipsPositionM[axisIndex])) / lastDeltaSec;
        ratePerSec = fromM > 0 ? Math.min(0, Math.max(-decayPerSec * fromM, changeMPerSec)) : Math.max(0, Math.min(-decayPerSec * fromM, changeMPerSec));
      }
      return { fromM, ratePerSec };
    });
    carry = bones.length || hips.some(({ fromM }) => Math.abs(fromM) > 1e-6) ? { bones, hips, elapsedSec: 0, durationSec } : null;
  }

  return {
    /**
     * The next pose given to apply is a change to carry over, for durationSec. A layer stack that knows what the
     * new pose would have been over the last two frames gives them (againstLast, againstBefore), so only what
     * really changed is carried; without them the pose given next stands for both.
     */
    begin(durationSec = LAYER_TRANSITION_DURATION_SEC, againstLast = null, againstBefore = null) {
      if (!(durationSec > 0)) return;
      pendingSec = Math.max(pendingSec, durationSec);
      against = againstLast ? { last: againstLast, before: againstBefore } : null;
    },
    /** Whether a change is being carried now. */
    get isCarrying() {
      return carry !== null || pendingSec > 0;
    },
    /** Forgets everything: the next pose is shown as it's given (a respawn). */
    reset() {
      [pendingSec, against, last, before, lastDeltaSec, carry] = [0, null, null, null, 0, null];
    },
    apply(pose, deltaSec) {
      const stepSec = Math.max(0, deltaSec);
      if (pendingSec > 0 && last) start(pose, pendingSec);
      pendingSec = 0;
      against = null;
      let shown = pose;
      if (carry) {
        carry.elapsedSec += stepSec;
        if (carry.elapsedSec >= carry.durationSec) carry = null;
        else {
          const rotations = { ...pose.rotations };
          for (const { boneName, axis, angleRad, ratePerSec } of carry.bones) {
            rotations[boneName] = multiplyRotations(rotationAbout(axis, carried(angleRad, ratePerSec, carry.elapsedSec, carry.durationSec)), pose.rotations[boneName] ?? NO_ROTATION);
          }
          const hipsPositionM = pose.hipsPositionM.map((placeM, axisIndex) => placeM + carried(carry.hips[axisIndex].fromM, carry.hips[axisIndex].ratePerSec, carry.elapsedSec, carry.durationSec));
          shown = { ...pose, hipsPositionM, rotations };
        }
      }
      before = last;
      last = shown;
      lastDeltaSec = stepSec;
      return shown;
    },
  };
}

// ---- Layers ----

/** One layer laid over a pose's rotations (changed in place) and hips. Answers the hips' place. */
function lay(rotations, hipsPositionM, layer) {
  const weightNumber = layer.weightPct / 100;
  if (weightNumber <= 0) return hipsPositionM;
  const { weights } = layer;
  if (layer.blendKind === "override") {
    for (const boneIndex of layer.boneIndexes) {
      const shareNumber = weights[boneIndex] * weightNumber;
      if (shareNumber > 0) rotations[BONE_NAMES[boneIndex]] = mixRotations(rotations[BONE_NAMES[boneIndex]] ?? NO_ROTATION, layer.rotations[BONE_NAMES[boneIndex]], shareNumber);
    }
    const hipsNumber = weights[0] * weightNumber;
    if (layer.hipsPositionM && hipsNumber > 0) return hipsPositionM.map((placeM, axisIndex) => placeM + (layer.hipsPositionM[axisIndex] - placeM) * hipsNumber);
    return hipsPositionM;
  }
  if (layer.turnSpaceKind === "bone") {
    for (const boneIndex of layer.boneIndexes) {
      const shareNumber = weights[boneIndex] * weightNumber;
      if (shareNumber > 0) rotations[BONE_NAMES[boneIndex]] = multiplyRotations(rotations[BONE_NAMES[boneIndex]] ?? NO_ROTATION, mixRotations(NO_ROTATION, layer.rotations[BONE_NAMES[boneIndex]], shareNumber));
    }
  } else {
    // About the body's axes: each bone's turn is worked out with every bone above it already turned, parents first.
    const worlds = new Array(BONE_NAMES.length);
    const lastIndex = layer.boneIndexes[layer.boneIndexes.length - 1];
    for (let boneIndex = 0; boneIndex <= lastIndex; boneIndex += 1) {
      const boneName = BONE_NAMES[boneIndex];
      const parentWorld = parentIndexOf[boneIndex] < 0 ? NO_ROTATION : worlds[parentIndexOf[boneIndex]];
      let world = multiplyRotations(parentWorld, rotations[boneName] ?? NO_ROTATION);
      const shareNumber = layer.rotations[boneName] ? weights[boneIndex] * weightNumber : 0;
      if (shareNumber > 0) {
        world = multiplyRotations(mixRotations(NO_ROTATION, layer.rotations[boneName], shareNumber), world);
        rotations[boneName] = multiplyRotations(invertRotation(parentWorld), world);
      }
      worlds[boneIndex] = world;
    }
  }
  const hipsNumber = weights[0] * weightNumber;
  if (layer.hipsOffsetM && hipsNumber > 0) return hipsPositionM.map((placeM, axisIndex) => placeM + layer.hipsOffsetM[axisIndex] * hipsNumber);
  return hipsPositionM;
}

function readLayer(layerName, given, earlier) {
  if (!given || typeof given !== "object" || Array.isArray(given)) refuse("bad_layer", `The layer "${layerName}" isn't an object.`, "layer", `Give { ${LAYER_FIELDS.join(", ")} }.`);
  for (const field of Object.keys(given)) if (!LAYER_FIELDS.includes(field)) refuse("bad_layer", `A layer has no "${field}".`, field, `Use: ${LAYER_FIELDS.join(", ")}.`);
  const blendKind = given.blendKind ?? "override";
  if (!LAYER_BLEND_KINDS.includes(blendKind)) refuse("bad_layer", `blendKind is ${JSON.stringify(given.blendKind)}.`, "blendKind", `Use one of: ${LAYER_BLEND_KINDS.join(", ")}.`);
  const turnSpaceKind = given.turnSpaceKind ?? "bone";
  if (!LAYER_TURN_SPACE_KINDS.includes(turnSpaceKind)) refuse("bad_layer", `turnSpaceKind is ${JSON.stringify(given.turnSpaceKind)}.`, "turnSpaceKind", `Use one of: ${LAYER_TURN_SPACE_KINDS.join(", ")}.`);
  if (given.turnSpaceKind !== undefined && blendKind !== "additive") refuse("bad_layer", "Only an additive layer has a turnSpaceKind.", "turnSpaceKind", 'Leave it out, or give blendKind: "additive".');
  const weightPct = given.weightPct ?? 100;
  if (!Number.isFinite(weightPct) || weightPct < 0 || weightPct > 100) refuse("bad_layer", `weightPct is ${given.weightPct}.`, "weightPct", "Give how much of the layer shows, 0 to 100.");
  const rotations = given.rotations ?? {};
  if (!rotations || typeof rotations !== "object") refuse("bad_layer", "rotations isn't an object.", "rotations", "Give each bone's rotation by its name: { chest: [x, y, z, w] }; a whole pose's rotations do.");
  for (const [boneName, rotation] of Object.entries(rotations)) {
    if (!(boneName in boneIndexOf)) refuse("bad_layer", `rotations names "${boneName}", which isn't a bone.`, "rotations", `Use the skeleton's bone names: ${BONE_NAMES.join(", ")}.`);
    if (!isRotation(rotation)) refuse("bad_layer", `rotations.${boneName} isn't a rotation.`, "rotations", "Give [x, y, z, w].");
  }
  for (const field of ["hipsPositionM", "hipsOffsetM"]) {
    if (given[field] !== undefined && given[field] !== null && !isPoint(given[field])) refuse("bad_layer", `${field} isn't a place.`, field, "Give [x, y, z] in metres, or leave it out.");
  }
  if (given.hipsPositionM && blendKind !== "override") refuse("bad_layer", "Only an override layer places the hips.", "hipsPositionM", "An additive layer moves them by hipsOffsetM.");
  if (given.hipsOffsetM && blendKind !== "additive") refuse("bad_layer", "Only an additive layer moves the hips by an offset.", "hipsOffsetM", "An override layer places them with hipsPositionM.");
  const { feetOffsetM } = given;
  if (feetOffsetM !== undefined && !(isPoint(feetOffsetM?.left) && isPoint(feetOffsetM?.right))) refuse("bad_layer", "feetOffsetM isn't two places.", "feetOffsetM", "Give { left: [x, y, z], right: [x, y, z] } in metres, zeros to keep the feet where the pose has them, or leave it out.");
  const orderNumber = given.orderNumber ?? earlier?.orderNumber ?? 0;
  if (!Number.isFinite(orderNumber)) refuse("bad_layer", `orderNumber is ${given.orderNumber}.`, "orderNumber", "Give a number: layers are laid lowest first.");
  // A mask given is every bone it names; with none, the bones the layer has rotations for.
  const maskKey = given.mask === undefined ? null : typeof given.mask === "string" ? given.mask : given.mask;
  const weights = given.mask === undefined ? null : earlier && earlier.maskKey === maskKey && typeof maskKey === "string" ? earlier.maskWeights : boneMask(given.mask);
  const boneIndexes = [];
  const used = new Float32Array(BONE_NAMES.length);
  for (let boneIndex = 0; boneIndex < BONE_NAMES.length; boneIndex += 1) {
    if (!rotations[BONE_NAMES[boneIndex]]) continue;
    used[boneIndex] = weights ? weights[boneIndex] : 1;
    if (used[boneIndex] > 0) boneIndexes.push(boneIndex);
  }
  // The hips' place follows the hips' share of the mask, whether or not the layer turns them.
  if ((given.hipsPositionM || given.hipsOffsetM) && !rotations.hips) used[0] = weights ? weights[0] : 1;
  return { layerName, blendKind, turnSpaceKind, weightPct, rotations, hipsPositionM: given.hipsPositionM ?? null, hipsOffsetM: given.hipsOffsetM ?? null, orderNumber, feetOffsetM: feetOffsetM ?? null, maskKey, maskWeights: weights, weights: used, boneIndexes };
}

/**
 * A stack of layers over a pose. set(layerName, layer) lays or changes one; clear(layerName) takes it away; apply
 * (pose, deltaSec) answers the pose with every layer laid over it, lowest orderNumber first, layers of one order in
 * the order they were first set. A layer that comes or goes is carried over (createCarryOver) for its
 * transitionDurationSec, 0.2 unless it says, 0 for at once; one that's set again every frame with new rotations
 * (an aim that follows the camera) simply shows them.
 *
 * A layer: { blendKind ("override", or "additive"), rotations (bone name to [x, y, z, w]: an override's are the
 * bones' own rotations, as a pose has them; an additive's are turns added), mask (BONE_MASKS' names, bone names, or
 * shares; the bones it has rotations for when left out), weightPct (0 to 100), turnSpaceKind (an additive's turns
 * are about the bone's own axes, "bone", or the body's, "body"), hipsPositionM (an override's place for the hips)
 * or hipsOffsetM (an additive's move of them), feetOffsetM ({ left, right }: the feet stay where the pose has them, moved by
 * these, while the layer moves the hips: what applies the layers solves the legs again), orderNumber, transitionDurationSec }.
 */
export function createLayers() {
  const layers = new Map();
  const carryOver = createCarryOver();
  let ordered = null;
  let lastBase = null;
  let beforeBase = null;

  const inOrder = () => (ordered ??= [...layers.values()].sort((first, second) => first.orderNumber - second.orderNumber));
  const laid = (pose) => {
    if (layers.size === 0) return pose;
    const rotations = { ...pose.rotations };
    let hipsPositionM = pose.hipsPositionM;
    for (const layer of inOrder()) hipsPositionM = lay(rotations, hipsPositionM, layer);
    return { ...pose, hipsPositionM, rotations };
  };
  /** A layer came or went: what's shown is carried from the stack as it was to the stack as it is now. */
  const carry = (durationSec) => {
    if (durationSec > 0 && lastBase) carryOver.begin(durationSec, laid(lastBase), beforeBase ? laid(beforeBase) : null);
  };

  return {
    /** Lays a layer, or changes the one of that name. */
    set(layerName, layer) {
      if (typeof layerName !== "string" || layerName === "") refuse("bad_layer", "A layer has a name.", "layerName", 'Give a name of your own, like "aim" or "swing".');
      const earlier = layers.get(layerName);
      const read = readLayer(layerName, layer, earlier);
      const durationSec = layer.transitionDurationSec ?? LAYER_TRANSITION_DURATION_SEC;
      if (!Number.isFinite(durationSec) || durationSec < 0) refuse("bad_layer", `transitionDurationSec is ${layer.transitionDurationSec}.`, "transitionDurationSec", "Give seconds, 0 or more.");
      layers.set(layerName, read);
      ordered = null;
      if (!earlier) carry(durationSec);
    },
    /** Takes a layer away, carried over for transitionDurationSec (0.2 unless given). Answers whether there was one. */
    clear(layerName, { transitionDurationSec = LAYER_TRANSITION_DURATION_SEC } = {}) {
      if (!layers.delete(layerName)) return false;
      ordered = null;
      carry(transitionDurationSec);
      return true;
    },
    /** Whether a layer of that name is laid. */
    has: (layerName) => layers.has(layerName),
    /** The names of the layers laid, in the order they're laid in. */
    get layerNames() {
      return inOrder().map((layer) => layer.layerName);
    },
    /** How far the layers laid now move the feet, { left, right }, or null where none says: with it, the legs are to be solved again (gait.js: poseFeet, solveLegs). */
    get feetOffsetM() {
      let offsetM = null;
      for (const { feetOffsetM, weightPct } of layers.values()) {
        if (!feetOffsetM || weightPct <= 0) continue;
        offsetM ??= { left: [0, 0, 0], right: [0, 0, 0] };
        for (const side of ["left", "right"]) offsetM[side] = offsetM[side].map((placeM, axisIndex) => placeM + (feetOffsetM[side][axisIndex] * weightPct) / 100);
      }
      return offsetM;
    },
    /** Whether apply would change a pose now: a layer is laid, or a change is still being carried. */
    get isActive() {
      return layers.size > 0 || carryOver.isCarrying;
    },
    /** The next pose given to apply is a jump to carry over (a pose under the layers that changes at once). */
    carryOver(durationSec = LAYER_TRANSITION_DURATION_SEC) {
      carryOver.begin(durationSec);
    },
    /** Takes every layer away and forgets what was shown: the next pose is shown as it's given. */
    reset() {
      layers.clear();
      ordered = null;
      carryOver.reset();
      [lastBase, beforeBase] = [null, null];
    },
    apply(pose, deltaSec) {
      const shown = carryOver.apply(laid(pose), deltaSec);
      beforeBase = lastBase;
      lastBase = pose;
      return shown;
    },
  };
}
