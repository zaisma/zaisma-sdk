// The default body on the Zaisma skeleton, for three.js: the shared low-poly fighter, with its face laid on,
// its hair as a part, its body shapes, and every standard animation. A game that wants its own look puts its
// own character on the skeleton with bindCharacter and keeps the animations. Everything a game would change is
// a setting or a hook: never edit the piece's files. MIT licensed.
import * as THREE from "three";
import { openPiece } from "../piece/index.js";
import { ANIMATIONS, BONES, BONE_MAPS, BONE_NAMES, SKELETON_FILE_URL, matchBones, readAnimations, readGlb, retargetHipsPosition, retargetRotation } from "../skeleton/index.js";
import { createMover, gaitForFigure, gaitMeasures } from "../skeleton/gait.js";
import statement from "./piece.json.js";
import { LANDMARK_NAMES, REGION_NAMES, SHAPE_NAMES, STANDARD, bindPointsToBody, figureMover, landmark, nearestOnBody, readPart, shapeFrame, skinWeightsFor } from "./standard.js";

export * from "./standard.js";
export { ANIMATIONS };

/** How tall the default body stands, in metres: bare-headed, and with its own hair. */
export const BODY_HEIGHT_M = STANDARD.body_height_m;
export const BODY_HEIGHT_WITH_HAIR_M = STANDARD.height_with_hair_m;

/** Where this piece's files are, beside this file. */
export const BODY_FILE_URL = new URL("./body.glb", import.meta.url).href;
export const SKIN_MASK_FILE_URL = new URL("./skin-mask.png", import.meta.url).href;
/** The default hair's statement: the first part on the standard. */
export const DEFAULT_HAIR_PART_URL = new URL("./parts/fighter-hair/part.json", import.meta.url).href;

/** The default outfit's statements: the fighter's vest, trousers and shoes, worn over the body's own underwear. */
export const DEFAULT_OUTFIT_PART_URLS = ["fighter-vest", "fighter-trousers", "fighter-shoes"].map((folder) => new URL(`./parts/${folder}/part.json`, import.meta.url).href);

/** The blue every iris is drawn in, which the eyeColor setting turns into another, and how many made faces are kept. */
const DEFAULT_EYE_COLOR = "#2f86d6";
const DRAWN_IRIS_COLOR = [47, 134, 214];
const KEPT_FACE_COUNT = 24;
/** How far up the face picture the mouth sits on the girl's body, whose face is shorter below the eyes, as a share of the picture's height; how many steps it takes there as the body changes. */
const GIRL_MOUTH_RAISE_SHARE = 0.04;
const GIRL_MOUTH_STEP_COUNT = 4;
/** The settings that change the face worn. */
const FACE_SETTING_NAMES = ["faceName", "eyesKind", "eyesName", "boyEyesName", "girlEyesName", "eyeColor", "mouthName"];
const BODY_ARGUMENTS = ["settings", "hooks", "hairPartUrl", "outfitPartUrls", "bodyFile", "skeletonFile"];
const CHARACTER_ARGUMENTS = ["boneMap", "skeletonFile"];
const PLAY_SETTINGS = ["crossFadeDurationSec", "speedPct", "isRestarting"];
const MOVEMENT_FIELDS = ["speedMPerSec", "isOnGround", "riseSpeedMPerSec"];
const boneIndexOf = Object.fromEntries(BONE_NAMES.map((boneName, boneIndex) => [boneName, boneIndex]));
// The pose the body was made in: where each joint is there, and the turn that takes each bone back from it.
const bindJoints = BONES.map((bone) => STANDARD.bind_pose.joints_m[bone.name]);
const bindTurnsBack = BONES.map((bone) => new THREE.Quaternion(...(STANDARD.bind_pose.rotations[bone.name] ?? [0, 0, 0, 1])).invert());
const turnMatrix = new THREE.Matrix4();
const stepMatrix = new THREE.Matrix4();
/** The matrix that takes a point of the body as made into a bone's own space, stretched there by the body's shape. */
const intoBone = (target, boneIndex, stretch) => target.makeScale(...stretch).multiply(turnMatrix.makeRotationFromQuaternion(bindTurnsBack[boneIndex])).multiply(stepMatrix.makeTranslation(-bindJoints[boneIndex][0], -bindJoints[boneIndex][1], -bindJoints[boneIndex][2]));

/** An error in the shape every piece's errors have, for the calls that have no opened piece to refuse through. */
function refuseHere(code, message, field, fix) {
  const error = new Error(message);
  Object.assign(error, { name: "PieceError", pieceName: statement.name, code, field, fix });
  throw error;
}

async function fileBytes(file, defaultUrl) {
  if (file instanceof ArrayBuffer) return file;
  const url = file ?? defaultUrl;
  let response;
  try {
    response = await fetch(url);
  } catch {
    response = null;
  }
  if (!response?.ok) refuseHere("file_unreachable", `${url} couldn't be loaded.`, null, "Keep the piece's files together as they were added, or give the file's own address or bytes.");
  return response.arrayBuffer();
}

const loadedAnimations = new Map();
/** The standard animations, read once for each file. */
function standardAnimations(skeletonFile) {
  const key = skeletonFile ?? SKELETON_FILE_URL;
  if (!loadedAnimations.has(key)) loadedAnimations.set(key, fileBytes(skeletonFile, SKELETON_FILE_URL).then(readAnimations));
  return loadedAnimations.get(key);
}

// ---- Animations: what a body and a bound character share ----

class Animator {
  /**
   * writePose(pose, blendPct) turns the bones toward a pose of the gait: 100 sets it whole, less blends it
   * over what the mixer left there, which is how the movement and a game's own animations fade into each other.
   */
  constructor(root, { crossFadeDurationSec, onStarted, onFinished, writePose }) {
    this.mover = createMover();
    this.writePose = writePose;
    this.movement = { speedMPerSec: 0, isOnGround: true, riseSpeedMPerSec: 0 };
    this.isMoving = false;
    this.movementPct = 0;
    this.movementFadeSec = 0;
    this.fadingAction = null;
    this.mixer = new THREE.AnimationMixer(root);
    this.root = root;
    this.earlierYawRad = null;
    this.clips = {};
    this.actions = {};
    this.currentAnimationName = null;
    this.crossFadeDurationSec = crossFadeDurationSec;
    this.onStarted = onStarted;
    this.beforeUpdate = new Set();
    this.afterUpdate = new Set();
    this.mixer.addEventListener("finished", (event) => onFinished(event.action.getClip().name));
  }

  addAnimation(clip, { isLooping = true } = {}) {
    if (this.actions[clip.name]) this.mixer.uncacheClip(this.clips[clip.name]);
    this.clips[clip.name] = clip;
    const action = this.mixer.clipAction(clip);
    action.setLoop(isLooping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !isLooping;
    this.actions[clip.name] = action;
    return action;
  }

  playAnimation(animationName, settings = {}) {
    for (const key of Object.keys(settings)) if (!PLAY_SETTINGS.includes(key)) refuseHere("unknown_argument", `playAnimation has no setting "${key}".`, key, `Use: ${PLAY_SETTINGS.join(", ")}.`);
    const { crossFadeDurationSec = this.crossFadeDurationSec(), speedPct = 100, isRestarting = false } = settings;
    const action = this.actions[animationName];
    if (!action) refuseHere("unknown_animation", `There's no animation "${animationName}".`, "animationName", `Play one of: ${Object.keys(this.actions).join(", ")}; or add your own with addAnimation.`);
    action.timeScale = speedPct / 100;
    if (this.currentAnimationName === animationName && !isRestarting) return action;
    let earlier = this.currentAnimationName ? this.actions[this.currentAnimationName] : null;
    if (this.isMoving) {
      // From the movement: the animation starts whole underneath, and the movement fades away over it.
      this.isMoving = false;
      this.movementFadeSec = crossFadeDurationSec;
      if (this.fadingAction && this.fadingAction !== action) this.fadingAction.stop();
      this.fadingAction = null;
      earlier = null;
      if (crossFadeDurationSec <= 0) this.movementPct = 0;
    }
    action.reset();
    action.timeScale = speedPct / 100;
    if (earlier && earlier !== action && crossFadeDurationSec > 0) {
      earlier.fadeOut(crossFadeDurationSec);
      action.fadeIn(crossFadeDurationSec);
    } else if (earlier && earlier !== action) earlier.stop();
    action.play();
    this.currentAnimationName = animationName;
    this.onStarted(animationName);
    return action;
  }

  playMovement(movement = {}, settings = {}) {
    for (const key of Object.keys(movement)) if (!MOVEMENT_FIELDS.includes(key)) refuseHere("unknown_argument", `playMovement takes no "${key}".`, key, `Give: ${MOVEMENT_FIELDS.join(", ")}.`);
    for (const key of Object.keys(settings)) if (key !== "crossFadeDurationSec") refuseHere("unknown_argument", `playMovement has no setting "${key}".`, key, "Use: crossFadeDurationSec.");
    const { speedMPerSec = 0, isOnGround = true, riseSpeedMPerSec = 0 } = movement;
    if (!Number.isFinite(speedMPerSec) || speedMPerSec < 0) refuseHere("bad_movement", `speedMPerSec is ${speedMPerSec}.`, "speedMPerSec", "Give how fast the character moves along the ground, in metres a second: 0 or more.");
    if (!Number.isFinite(riseSpeedMPerSec)) refuseHere("bad_movement", `riseSpeedMPerSec is ${riseSpeedMPerSec}.`, "riseSpeedMPerSec", "Give how fast the character is going up, in metres a second: below zero while it falls.");
    if (typeof isOnGround !== "boolean") refuseHere("bad_movement", `isOnGround is ${isOnGround}.`, "isOnGround", "Give true while the character stands on something, false while it's in the air.");
    this.movement = { speedMPerSec, isOnGround, riseSpeedMPerSec };
    if (this.isMoving) return;
    // From an animation: it keeps playing whole underneath while the movement fades in over it, then stops.
    this.isMoving = true;
    this.fadingAction = this.currentAnimationName ? this.actions[this.currentAnimationName] : null;
    this.movementFadeSec = settings.crossFadeDurationSec ?? this.crossFadeDurationSec();
    if (!this.fadingAction || this.movementFadeSec <= 0) this.movementPct = 100;
    this.currentAnimationName = null;
  }

  update(deltaSec) {
    for (const listener of this.beforeUpdate) listener(deltaSec);
    this.mixer.update(deltaSec);
    // How much of the pose is the movement's, 0 to 100: it fades in over an animation and out under one.
    const wantedPct = this.isMoving ? 100 : 0;
    if (this.movementPct !== wantedPct) {
      const stepPct = this.movementFadeSec > 0 ? (100 * deltaSec) / this.movementFadeSec : 100;
      this.movementPct = wantedPct ? Math.min(100, this.movementPct + stepPct) : Math.max(0, this.movementPct - stepPct);
    }
    if (this.movementPct === 100 && this.fadingAction) {
      this.fadingAction.stop();
      this.fadingAction = null;
    }
    // How fast the character turns, from how its game turned it since the last update: the movement leans into it.
    const yawRad = this.root.rotation.y;
    const turnRad = this.earlierYawRad === null ? 0 : Math.atan2(Math.sin(yawRad - this.earlierYawRad), Math.cos(yawRad - this.earlierYawRad));
    this.earlierYawRad = yawRad;
    const turnSpeedDegPerSec = deltaSec > 0 ? (turnRad * 180) / Math.PI / deltaSec : 0;
    if (this.movementPct > 0) this.writePose(this.mover.update(deltaSec, { ...this.movement, turnSpeedDegPerSec }), (this.movementPct * this.movementPct * (300 - 2 * this.movementPct)) / 10000);
    for (const listener of this.afterUpdate) listener(deltaSec);
  }

  listen(listeners, listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
}

function animatorInterface(animator) {
  return {
    mixer: animator.mixer,
    clips: animator.clips,
    playAnimation: (animationName, settings) => animator.playAnimation(animationName, settings),
    playMovement: (movement, settings) => animator.playMovement(movement, settings),
    update: (deltaSec) => animator.update(deltaSec),
    onBeforeUpdate: (listener) => animator.listen(animator.beforeUpdate, listener),
    onAfterUpdate: (listener) => animator.listen(animator.afterUpdate, listener),
  };
}

// ---- The body ----

function buildBones() {
  const bones = {};
  for (const entry of BONES) {
    const bone = new THREE.Bone();
    bone.name = entry.name;
    const parent = entry.parentName ? BONES.find((other) => other.name === entry.parentName) : null;
    bone.position.set(...entry.restPositionM.map((restM, axisIndex) => restM - (parent ? parent.restPositionM[axisIndex] : 0)));
    if (parent) bones[parent.name].add(bone);
    bones[entry.name] = bone;
  }
  return bones;
}

function glbGeometry(glb, primitive) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name, itemSize) => new THREE.BufferAttribute(glb.accessorValues(primitive.attributes[name]), itemSize);
  geometry.setAttribute("position", attribute("POSITION", 3));
  geometry.setAttribute("normal", attribute("NORMAL", 3));
  if (primitive.attributes.TEXCOORD_0 !== undefined) geometry.setAttribute("uv", attribute("TEXCOORD_0", 2));
  if (primitive.attributes.COLOR_0 !== undefined) {
    // Whole numbers stand for shares of their own most.
    const colors = glb.accessorValues(primitive.attributes.COLOR_0);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, glb.gltf.accessors[primitive.attributes.COLOR_0].type === "VEC3" ? 3 : 4, !(colors instanceof Float32Array)));
  }
  if (primitive.attributes.JOINTS_0 !== undefined) {
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(Uint16Array.from(glb.accessorValues(primitive.attributes.JOINTS_0)), 4));
    geometry.setAttribute("skinWeight", attribute("WEIGHTS_0", 4));
  }
  if (primitive.indices !== undefined) geometry.setIndex(new THREE.BufferAttribute(glb.accessorValues(primitive.indices), 1));
  return geometry;
}

/** Gives a geometry its bones from the standard: one bone moving it whole, or the skin's own bones at each of its points. */
function attachGeometry(geometry, part) {
  // A part that bends with the body may carry its own bones, in the skeleton's order: made clothes do, so a sleeve never follows the chest.
  if (part.attach_kind === "skin" && geometry.hasAttribute("skinIndex") && geometry.hasAttribute("skinWeight")) return;
  const positions = geometry.getAttribute("position");
  const skinIndex = new Uint16Array(positions.count * 4);
  const skinWeight = new Float32Array(positions.count * 4);
  if (part.attach_kind === "bone") {
    for (let index = 0; index < positions.count; index += 1) {
      skinIndex[index * 4] = boneIndexOf[part.attach_bone_name];
      skinWeight[index * 4] = 1;
    }
  } else {
    const pointsM = Array.from({ length: positions.count }, (unused, index) => [positions.getX(index), positions.getY(index), positions.getZ(index)]);
    skinWeightsFor(bindPointsToBody(pointsM)).forEach((weights, index) => {
      weights.boneNames.forEach((boneName, slotIndex) => {
        skinIndex[index * 4 + slotIndex] = boneIndexOf[boneName];
        skinWeight[index * 4 + slotIndex] = weights.weights[slotIndex];
      });
    });
  }
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
}

/** The faces' blended directions at each of a geometry's spots, corners at one spot sharing theirs: what a point's shading turns with when the skin under it takes another figure. */
function spotDirections(pointsM, spotIds, indexes) {
  const sums = Array.from({ length: Math.max(...spotIds) + 1 }, () => new THREE.Vector3());
  const [first, second, third, along] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let index = 0; index < indexes.length; index += 3) {
    const corners = [indexes[index], indexes[index + 1], indexes[index + 2]];
    first.fromArray(pointsM, corners[0] * 3);
    second.fromArray(pointsM, corners[1] * 3).sub(first);
    third.fromArray(pointsM, corners[2] * 3).sub(first);
    along.crossVectors(second, third);
    for (const corner of corners) sums[spotIds[corner]].add(along);
  }
  return sums.map((sum) => sum.normalize());
}

/** The painted T-shirt's colour. */
const SHIRT_COLOR_BYTES = [206, 203, 198];
const ARMOR_SWELL = 1.25;
const ARMOR_EVEN_REACH_M = 0.13;
/** Cloth takes its shape from the figure under it without every fold of the skin. */
const [BOTTOM_EVEN_REACH_M, TOP_EVEN_REACH_M] = [0.035, 0.04];

/** A part's steps blended with those nearby, so plates over plates keep their order and stay stiff. */
function evened(pointsM, steps, reachM) {
  return steps.map((unused, index) => {
    const total = [0, 0, 0];
    let shareTotal = 0;
    steps.forEach((step, otherIndex) => {
      const apartM = Math.hypot(pointsM[index * 3] - pointsM[otherIndex * 3], pointsM[index * 3 + 1] - pointsM[otherIndex * 3 + 1], pointsM[index * 3 + 2] - pointsM[otherIndex * 3 + 2]);
      if (apartM > reachM) return;
      const share = 1 - apartM / reachM + 0.02;
      shareTotal += share;
      for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) total[axisIndex] += share * step[axisIndex];
    });
    return total.map((value) => value / shareTotal);
  });
}

const pointsAt = (pointsM, index) => [pointsM[index * 3], pointsM[index * 3 + 1], pointsM[index * 3 + 2]];
/** A loose top's hem rides this much higher on a figure with hips, between these heights. */
const HEM_RISE_M = 0.034;
const [HEM_RISE_TOP_M, HEM_RISE_BOTTOM_M, HEM_RISE_END_M] = [0.68, 0.52, 0.43];
/** Cloth this far off the skin hangs on its own: it's drawn in more at a waist, where it has room to be, and swells a little less over hips. */
const [CLOSE_M, LOOSE_M] = [0.008, 0.035];
const hemRiseM = (y) => HEM_RISE_M * THREE.MathUtils.smoothstep(HEM_RISE_TOP_M - y, 0, HEM_RISE_TOP_M - HEM_RISE_BOTTOM_M) * THREE.MathUtils.smoothstep(y, HEM_RISE_END_M, HEM_RISE_END_M + 0.04);
/** A top whose cloth under the first height lies nearer the skin than the second is close. */
const [HEM_M, CLOSE_HEM_M] = [0.62, 0.014];
/** Where a loose top's point lies once its hem has risen: it's shaped by the figure there. */
const risenPoint = ([x, y, z], hemRiseShare) => (Math.abs(x) > 0.2 || y > 0.76 ? [x, y, z] : [x, y + hemRiseM(y) * hemRiseShare, z]);
function fallLoose(step, [x, y, z], offSkinM, hemRiseShare) {
  if (Math.abs(x) > 0.2 || y > 0.76) return;
  const looseShare = THREE.MathUtils.smoothstep(offSkinM, CLOSE_M, LOOSE_M) * (1 - THREE.MathUtils.smoothstep(y, 0.68, 0.76));
  const isDrawnIn = step[0] * x + step[2] * z < 0;
  const keptShare = 1 - looseShare * (isDrawnIn ? -0.25 : 0.2);
  step[0] *= keptShare;
  step[2] *= keptShare;
  step[1] += hemRiseM(y) * hemRiseShare;
}

/** Lets a geometry follow a body shape that has a figure of its own (the girl): made ready the first time one is asked for. Answers setFigure(vertexSteps), null for as made. */
function figureFollower(geometry, boneName, isArmor = false, laidShares = null, looseTopPointsM = null, isBottom = false) {
  let made = null;
  let isAsMade = true;
  const prepare = () => {
    const [position, normal] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
    const pointsM = Array.from({ length: position.count }, (unused, index) => [position.getX(index), position.getY(index), position.getZ(index)]);
    const idOf = new Map();
    const spotIds = pointsM.map((pointM) => {
      const key = pointM.map((value) => Math.round(value * 20000)).join();
      if (!idOf.has(key)) idOf.set(key, idOf.size);
      return idOf.get(key);
    });
    // The whole model's faces, whichever of them are hidden now.
    const indexes = geometry.userData.allIndexes ?? geometry.getIndex()?.array ?? pointsM.map((unused, index) => index);
    const points = Float32Array.from(pointsM.flat());
    const normals = Float32Array.from({ length: position.count * 3 }, (unused, index) => normal.getComponent(Math.floor(index / 3), index % 3));
    const offSkinM = looseTopPointsM ? pointsM.map((unused, index) => nearestOnBody(pointsAt(looseTopPointsM, index)).distanceM) : null;
    // A close top's hem stays where it is: only a loose one rides up.
    const hemOffSkinsM = offSkinM ? offSkinM.filter((unused, index) => looseTopPointsM[index * 3 + 1] < HEM_M && Math.abs(looseTopPointsM[index * 3]) < 0.2).sort((first, second) => first - second) : [];
    const hemRiseShare = hemOffSkinsM.length && hemOffSkinsM[Math.floor(hemOffSkinsM.length / 2)] > CLOSE_HEM_M ? 1 : 0;
    made = { points, normals, spotIds, indexes, move: figureMover(looseTopPointsM ? pointsM.map((pointM) => risenPoint(pointM, hemRiseShare)) : pointsM), offSkinM, hemRiseShare, directions: spotDirections(points, spotIds, indexes) };
  };
  return (vertexSteps) => {
    if (!vertexSteps && isAsMade) return;
    if (!made) prepare();
    const moved = Float32Array.from(made.points);
    if (vertexSteps) {
      const steps = isArmor || isBottom || looseTopPointsM ? evened(made.points, made.move(vertexSteps), isArmor ? ARMOR_EVEN_REACH_M : isBottom ? BOTTOM_EVEN_REACH_M : TOP_EVEN_REACH_M) : made.move(vertexSteps);
      if (boneName !== null) {
        // A stiff part on one bone moves whole; what's laid on the body follows it.
        const stiffTotal = steps.reduce((total, unused, index) => total + 1 - (laidShares?.[index] ?? 0), 0);
        const whole = [0, 1, 2].map((axisIndex) => steps.reduce((total, step, index) => total + step[axisIndex] * (1 - (laidShares?.[index] ?? 0)), 0) / (stiffTotal || 1));
        steps.forEach((step, index) => {
          const share = laidShares?.[index] ?? 0;
          step.forEach((value, axisIndex) => { moved[index * 3 + axisIndex] += whole[axisIndex] * (1 - share) + value * share; });
        });
      } else {
        steps.forEach((step, index) => {
          // Plates have fewer points than what's under them: where the figure swells they swell a little more, so nothing under them pokes through.
          if (made.offSkinM) fallLoose(step, pointsAt(looseTopPointsM, index), made.offSkinM[index], made.hemRiseShare);
          const isSwelling = isArmor && step[0] * moved[index * 3] + step[2] * moved[index * 3 + 2] > 0;
          step.forEach((value, axisIndex) => { moved[index * 3 + axisIndex] += value * (isSwelling ? ARMOR_SWELL : 1); });
        });
      }
    }
    const normals = Float32Array.from(made.normals);
    if (vertexSteps && boneName === null) {
      const directions = spotDirections(moved, made.spotIds, made.indexes);
      const turns = directions.map((direction, spotId) => new THREE.Quaternion().setFromUnitVectors(made.directions[spotId], direction));
      const own = new THREE.Vector3();
      made.spotIds.forEach((spotId, index) => own.fromArray(normals, index * 3).applyQuaternion(turns[spotId]).toArray(normals, index * 3));
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(moved, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    isAsMade = !vertexSteps;
  };
}

const PRESSED_KINDS = ["top", "bottom"];
/** How far under an outer part the cloth it covers lies, the least it lies off the skin, and how fast it comes back out past the outer part's edge. */
const [PRESS_GAP_M, PRESS_LEAST_M, PRESS_SLOPE] = [0.006, 0.002, 0.3];
/** A point counts as covered by a part up to this far over it. */
const COVER_REACH_M = 0.03;
/** The middle of the head: hair is pressed toward it under a hat. */
const HAIR_MIDDLE_M = [0, 1.16, 0];
/** How far from that height down a hat's edge still flattens the hair beside it. */
const HAIR_LIES_FLAT_FROM_M = -0.1;
const [HAIR_FLATTENED_M, HAIR_SLOPE] = [0.14, 0.15];
/** What's carried on the chest is stiff behind the first depth; from the second on it lies on what's worn. */
const [STIFF_TO_M, LAID_FROM_M] = [-0.075, -0.02];
/** How far off the cloth a strap lies, how wide one is, and how far off a strap may start. */
const [STRAP_GAP_M, STRAP_REACH_M, STRAP_START_M] = [0.005, 0.032, 0.12];
/** The most a strap is lifted to clear the cloth, and how much of its step goes across: it keeps to its side. */
const [STRAP_LIFT_M, STRAP_ACROSS_SHARE, STRAP_ROUND_COUNT] = [0.018, 0.25, 3];
/** How near over the trunk a bottom counts as covering it, and how far the trunk is drawn in there. */
const [TUCK_REACH_M, TUCK_M] = [0.07, 0.02];
/** A shirt goes into the trousers when at least this share of where they meet lies inside them: a loose one hangs over them. */
const TUCKED_SHARE = 0.5;

/** How far from a place, along a way, the first of some triangles is met, up to a reach: else Infinity. */
function distanceAlongM(from, way, pointsM, indexes, reachM) {
  let nearestM = Infinity;
  for (let index = 0; index < indexes.length; index += 3) {
    const [firstSlotIndex, secondSlotIndex, thirdSlotIndex] = [indexes[index] * 3, indexes[index + 1] * 3, indexes[index + 2] * 3];
    const [x, y, z] = [pointsM[firstSlotIndex] - from[0], pointsM[firstSlotIndex + 1] - from[1], pointsM[firstSlotIndex + 2] - from[2]];
    if (x * x + y * y + z * z > 0.16) continue;
    const [bx, by, bz] = [pointsM[secondSlotIndex] - pointsM[firstSlotIndex], pointsM[secondSlotIndex + 1] - pointsM[firstSlotIndex + 1], pointsM[secondSlotIndex + 2] - pointsM[firstSlotIndex + 2]];
    const [cx, cy, cz] = [pointsM[thirdSlotIndex] - pointsM[firstSlotIndex], pointsM[thirdSlotIndex + 1] - pointsM[firstSlotIndex + 1], pointsM[thirdSlotIndex + 2] - pointsM[firstSlotIndex + 2]];
    const [nx, ny, nz] = [by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx];
    const facing = nx * way[0] + ny * way[1] + nz * way[2];
    if (Math.abs(facing) < 1e-10) continue;
    const metM = (nx * x + ny * y + nz * z) / facing;
    if (metM < 0.001 || metM > reachM || metM >= nearestM) continue;
    const [px, py, pz] = [way[0] * metM - x, way[1] * metM - y, way[2] * metM - z];
    const inverse = 1 / (nx * nx + ny * ny + nz * nz);
    const shareB = ((py * cz - pz * cy) * nx + (pz * cx - px * cz) * ny + (px * cy - py * cx) * nz) * inverse;
    const shareC = ((by * pz - bz * py) * nx + (bz * px - bx * pz) * ny + (bx * py - by * px) * nz) * inverse;
    if (shareB >= -0.01 && shareC >= -0.01 && shareB + shareC <= 1.01) nearestM = metM;
  }
  return nearestM;
}

/** The places a part's points lie at, points at one place joined, and each point's place. */
function joinedSpots(pointsM) {
  const idOf = new Map();
  const spots = [];
  const spotIds = Array.from({ length: pointsM.length / 3 }, (unused, index) => {
    const pointM = [...pointsM.subarray(index * 3, index * 3 + 3)];
    const key = pointM.map((value) => Math.round(value * 20000)).join();
    if (!idOf.has(key)) {
      idOf.set(key, idOf.size);
      spots.push(pointM);
    }
    return idOf.get(key);
  });
  return { spots, spotIds };
}

/** Cloth's points drawn in under the outer parts worn over it, so it tucks into boots and never shows through plates; and its triangles that still show: those well inside (with isHiddenWhole; with isCoveredTucked, all that's inside), and those isTucked(regionName) says are tucked away, are left out. outers: [{ pointsM, indexes }], flat. */
/** What share of a top, where a bottom covers the same skin, lies inside that bottom. */
function shareInside(top, bottom) {
  const [insideCount, meetingCount] = joinedSpots(top.pointsM).spots.reduce(([inside, meeting], pointM) => {
    const { nearestPointM, distanceM } = nearestOnBody(pointM);
    if (distanceM <= PRESS_LEAST_M) return [inside, meeting];
    const bottomM = distanceAlongM(nearestPointM, pointM.map((value, axisIndex) => (value - nearestPointM[axisIndex]) / distanceM), bottom.pointsM, bottom.indexes, TUCK_REACH_M);
    return bottomM === Infinity ? [inside, meeting] : [inside + (bottomM > distanceM ? 1 : 0), meeting + 1];
  }, [0, 0]);
  return meetingCount ? insideCount / meetingCount : 0;
}

function pressed(pointsM, indexes, outers, isHiddenWhole, isTucked, isCoveredTucked) {
  const { spots, spotIds } = joinedSpots(pointsM);
  const ways = spots.map((pointM) => {
    const { nearestPointM, distanceM, regionName } = nearestOnBody(pointM);
    return { nearestPointM, distanceM, regionName, way: pointM.map((value, axisIndex) => (value - nearestPointM[axisIndex]) / (distanceM || 1)) };
  });
  const limitsM = ways.map(({ nearestPointM, distanceM, way }) => {
    if (distanceM <= PRESS_LEAST_M) return Infinity;
    // The further out a part's shell is, the more room is left for the layers between.
    const roomM = Math.min(Infinity, ...outers.map((outer) => distanceAlongM(nearestPointM, way, outer.pointsM, outer.indexes, distanceM + COVER_REACH_M) - PRESS_GAP_M * outer.shellStepCount));
    return Math.max(PRESS_LEAST_M, roomM);
  });
  const covered = limitsM.map((limitM) => limitM < Infinity);
  const isDeep = [...covered];
  // What's tucked into trousers goes right up to their edge: nothing of it is left to show through as they bend.
  if (!isCoveredTucked) for (let index = 0; index < indexes.length; index += 3) {
    const corners = [0, 1, 2].map((corner) => spotIds[indexes[index + corner]]);
    if (corners.some((spotId) => !covered[spotId])) for (const spotId of corners) isDeep[spotId] = false;
  }
  const shownIndexes = [];
  for (let index = 0; index < indexes.length; index += 3) {
    const corners = [0, 1, 2].map((corner) => spotIds[indexes[index + corner]]);
    if (!(isHiddenWhole && corners.every((spotId) => isDeep[spotId])) && !corners.some((spotId) => isTucked(ways[spotId].regionName))) shownIndexes.push(indexes[index], indexes[index + 1], indexes[index + 2]);
  }
  // Past an edge the cloth comes back out little by little.
  for (let round = 0; round < 4; round += 1) {
    for (let index = 0; index < indexes.length; index += 1) {
      const [here, next] = [spotIds[indexes[index]], spotIds[indexes[index % 3 === 2 ? index - 2 : index + 1]]];
      const stepM = PRESS_SLOPE * Math.hypot(...spots[here].map((value, axisIndex) => value - spots[next][axisIndex]));
      limitsM[here] = Math.min(limitsM[here], limitsM[next] + stepM);
      limitsM[next] = Math.min(limitsM[next], limitsM[here] + stepM);
    }
  }
  const movedM = Float32Array.from(pointsM);
  spotIds.forEach((spotId, index) => {
    const { nearestPointM, distanceM, way } = ways[spotId];
    if (distanceM > limitsM[spotId]) for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) movedM[index * 3 + axisIndex] = nearestPointM[axisIndex] + way[axisIndex] * limitsM[spotId];
  });
  return { pointsM: movedM, shownIndexes };
}

async function loadPicture(picture, field) {
  if (typeof picture !== "string") return picture;
  try {
    const response = await fetch(picture);
    if (!response.ok) throw new Error("not found");
    return await createImageBitmap(await response.blob());
  } catch {
    return refuseHere("picture_unreachable", `The picture ${picture} couldn't be loaded.`, field, "Give the address of a PNG, JPEG or WebP picture the game can load, or a picture already loaded.");
  }
}

const colorBytes = (color) => [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];

/**
 * Makes a default body. Add body.object to the scene (its feet are at the object's own position and it faces
 * +Z) and call body.update(deltaSec) every frame.
 */
export async function createBody(given = {}) {
  const { settings, hooks, tell, refuse } = openPiece(statement, { settings: given.settings, hooks: given.hooks });
  for (const field of Object.keys(given)) {
    if (!BODY_ARGUMENTS.includes(field)) refuse("unknown_argument", { message: `createBody has no argument "${field}".`, field, fix: `Give only: ${BODY_ARGUMENTS.join(", ")}. A setting goes inside settings.` });
  }
  const hairPartUrl = given.hairPartUrl === undefined ? DEFAULT_HAIR_PART_URL : given.hairPartUrl;
  if (hairPartUrl !== null && typeof hairPartUrl !== "string") refuse("bad_hair", { message: "hairPartUrl is a part statement's address, or null for no hair.", field: "hairPartUrl", fix: "Leave it out for the fighter's own hair, give null for a bare head, or give the address of a hair part's part.json." });
  const outfitPartUrls = given.outfitPartUrls === undefined ? DEFAULT_OUTFIT_PART_URLS : given.outfitPartUrls;
  if (!Array.isArray(outfitPartUrls) || outfitPartUrls.some((url) => typeof url !== "string")) refuse("bad_outfit", { message: "outfitPartUrls is a list of part statements' addresses.", field: "outfitPartUrls", fix: "Leave it out for the fighter's own clothes, give an empty list for the body in its underwear, or list the addresses of the parts' part.json files." });

  const [bodyBytes, animations, maskPicture] = await Promise.all([fileBytes(given.bodyFile, BODY_FILE_URL), standardAnimations(given.skeletonFile), loadPicture(SKIN_MASK_FILE_URL, null)]);
  const glb = readGlb(bodyBytes);
  const primitiveNamed = (meshName) => glb.gltf.meshes.find((mesh) => mesh.name === meshName).primitives[0];
  const paintPicture = await createImageBitmap(new Blob([glb.viewBytes(glb.gltf.images[0].bufferView)], { type: "image/png" }));

  const object = new THREE.Group();
  object.name = "zaisma_body";
  const bones = buildBones();
  object.add(bones.hips);
  object.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONE_NAMES.map((boneName) => bones[boneName]), BONES.map((bone, boneIndex) => intoBone(new THREE.Matrix4(), boneIndex, [1, 1, 1])));
  const skinnedMeshes = new Set();
  const addSkinned = (geometry, material, name) => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = settings.get("shadowsEnabled");
    mesh.receiveShadow = true;
    // The bones move it far from where its points were made, and a body shape reshapes it: it's always drawn.
    mesh.frustumCulled = false;
    object.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    skinnedMeshes.add(mesh);
    return mesh;
  };

  // The body's picture is painted on a canvas: its own paint, the skin's colour, then any painted layers.
  const pictureSizePx = paintPicture.width;
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(pictureSizePx, pictureSizePx) : Object.assign(document.createElement("canvas"), { width: pictureSizePx, height: pictureSizePx });
  const paintContext = canvas.getContext("2d", { willReadFrequently: true });
  paintContext.drawImage(maskPicture, 0, 0, pictureSizePx, pictureSizePx);
  const maskBytes = paintContext.getImageData(0, 0, pictureSizePx, pictureSizePx).data;
  const skinMask = maskBytes.filter((byte, index) => index % 4 === 0);
  const underTopSkinMask = maskBytes.filter((byte, index) => index % 4 === 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const longShirtMask = maskBytes.filter((byte, index) => index % 4 === 2);
  const isShirtLong = () => settings.get("shapeGirlPct") >= 50;
  let isPaintedLong = false;
  let paintLayers = [];
  let isTopWorn = false;
  const paint = () => {
    paintContext.globalCompositeOperation = "copy";
    paintContext.drawImage(paintPicture, 0, 0);
    paintContext.globalCompositeOperation = "source-over";
    const skinColor = settings.get("skinColor");
    isPaintedLong = isShirtLong();
    if (skinColor !== STANDARD.skin_color || isTopWorn || isPaintedLong) {
      // Skin keeps its own shading: each skin pixel is turned by as much as the new colour differs from the body's own. Under a top the T-shirt's sleeves and shoulders are skin too.
      const [made, wanted] = [colorBytes(STANDARD.skin_color), colorBytes(skinColor)];
      const image = paintContext.getImageData(0, 0, pictureSizePx, pictureSizePx);
      skinMask.forEach((skinByte, pixelIndex) => {
        const bareByte = isTopWorn ? underTopSkinMask[pixelIndex] : skinByte;
        const shirtByte = isPaintedLong ? longShirtMask[pixelIndex] : 0;
        for (const channelIndex of shirtByte ? [0, 1, 2] : []) image.data[pixelIndex * 4 + channelIndex] += ((SHIRT_COLOR_BYTES[channelIndex] - image.data[pixelIndex * 4 + channelIndex]) * shirtByte) / 255;
        if (!bareByte) return;
        for (const channelIndex of [0, 1, 2]) {
          const paintedByte = image.data[pixelIndex * 4 + channelIndex];
          const turnedByte = paintedByte + ((Math.min(255, (paintedByte * wanted[channelIndex]) / made[channelIndex]) - paintedByte) * skinByte) / 255;
          image.data[pixelIndex * 4 + channelIndex] = bareByte > skinByte ? turnedByte + ((wanted[channelIndex] - turnedByte) * (bareByte - skinByte)) / (255 - skinByte) : turnedByte;
        }
      });
      paintContext.putImageData(image, 0, 0);
    }
    for (const layer of paintLayers) paintContext.drawImage(layer, 0, 0, pictureSizePx, pictureSizePx);
    texture.needsUpdate = true;
  };

  const bodyGeometry = glbGeometry(glb, primitiveNamed("body"));
  const allIndexes = bodyGeometry.getIndex().array;
  bodyGeometry.userData.allIndexes = allIndexes;
  const madeBodyM = Float32Array.from(bodyGeometry.getAttribute("position").array);
  const madeBodyNormals = Float32Array.from(bodyGeometry.getAttribute("normal").array);
  const figureFollowers = new Map([[bodyGeometry, figureFollower(bodyGeometry, null)]]);
  const mesh = addSkinned(bodyGeometry, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0 }), "body");

  // The face: its own thin skin on the front of the head, lit like the skin but for the share that pops.
  const faceMaterial = new THREE.MeshStandardMaterial({ transparent: true, vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.9, metalness: 0 });
  const faceMesh = addSkinned(glbGeometry(glb, primitiveNamed("face")), faceMaterial, "face");
  faceMesh.castShadow = false;
  faceMesh.receiveShadow = false;
  faceMesh.renderOrder = 1;
  const faceTextures = new Map();
  let ownFacePicture = null;
  const setFacePop = () => {
    const popPct = settings.get("facePopPct");
    faceMaterial.color.setScalar(1 - popPct / 100);
    faceMaterial.emissive.setScalar(popPct / 100);
  };
  // A face is an eyes picture with a mouth picture over it, put together once per pair and kept.
  const piecePictures = new Map();
  const piecePicture = (name, field) => {
    if (!piecePictures.has(name)) {
      const piece = [...STANDARD.eyes, ...STANDARD.mouths].find((entry) => entry.name === name);
      piecePictures.set(name, loadPicture(new URL(`./${piece.path}`, import.meta.url).href, field));
    }
    return piecePictures.get(name);
  };
  const girlMouthStep = () => Math.round((settings.get("shapeGirlPct") / 100) * GIRL_MOUTH_STEP_COUNT);
  /** The pair the settings ask for: the eyes set of the eyes kind asked for, the mouth and the irises' colour; null for no face. */
  const wornPair = () => {
    if (settings.get("faceName") === "none") return null;
    const eyesKind = settings.get("eyesKind");
    const eyesName = settings.get(eyesKind === "boy" ? "boyEyesName" : eyesKind === "girl" ? "girlEyesName" : "eyesName");
    return { eyesName, mouthName: settings.get("mouthName"), eyeColor: settings.get("eyeColor").toLowerCase(), girlMouthStep: girlMouthStep() };
  };
  const pairKey = (pair) => `${pair.eyesName}+${pair.mouthName}+${pair.eyeColor}+${pair.girlMouthStep}`;
  /** The irises, drawn in one blue, given another colour; where the blue runs into a line or the white, its share of it. */
  const tintIrises = (canvasContext, width, height, eyeColor) => {
    const tint = [0, 1, 2].map((channel) => Number.parseInt(eyeColor.slice(1 + channel * 2, 3 + channel * 2), 16) - DRAWN_IRIS_COLOR[channel]);
    const picture = canvasContext.getImageData(0, 0, width, height);
    const fullBlue = DRAWN_IRIS_COLOR[2] - DRAWN_IRIS_COLOR[0];
    for (let index = 0; index < picture.data.length; index += 4) {
      const share = Math.min(1, (picture.data[index + 2] - picture.data[index]) / fullBlue);
      if (share > 0.02 && picture.data[index + 3] > 0) for (let channel = 0; channel < 3; channel += 1) picture.data[index + channel] += tint[channel] * share;
    }
    canvasContext.putImageData(picture, 0, 0);
  };
  const showFace = async () => {
    const pair = wornPair();
    if (!ownFacePicture && !pair) {
      faceMesh.visible = false;
      return;
    }
    let faceTexture;
    if (ownFacePicture) faceTexture = ownFacePicture;
    else {
      const key = pairKey(pair);
      if (!faceTextures.has(key)) {
        const [eyes, mouth] = await Promise.all([piecePicture(pair.eyesName, "eyesName"), piecePicture(pair.mouthName, "mouthName")]);
        const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: eyes.width, height: eyes.height }) : new OffscreenCanvas(eyes.width, eyes.height);
        const canvasContext = canvas.getContext("2d");
        canvasContext.drawImage(eyes, 0, 0);
        if (pair.eyeColor !== DEFAULT_EYE_COLOR) tintIrises(canvasContext, eyes.width, eyes.height, pair.eyeColor);
        const mouthDropShare = STANDARD.eyes.find((piece) => piece.name === pair.eyesName).mouth_drop_share;
        const mouthRaiseShare = GIRL_MOUTH_RAISE_SHARE * (pair.girlMouthStep / GIRL_MOUTH_STEP_COUNT);
        canvasContext.drawImage(mouth, 0, (mouthDropShare - mouthRaiseShare) * eyes.height, eyes.width, eyes.height);
        // A colour slid through leaves no pile of pictures behind: only a few are kept.
        if (faceTextures.size >= KEPT_FACE_COUNT) {
          const [oldestKey, oldest] = faceTextures.entries().next().value;
          if (oldest !== faceMaterial.map) {
            oldest.dispose();
            faceTextures.delete(oldestKey);
          }
        }
        const made = new THREE.CanvasTexture(canvas);
        made.flipY = false;
        made.colorSpace = THREE.SRGBColorSpace;
        made.anisotropy = 8;
        faceTextures.set(key, made);
      }
      const now = wornPair();
      if (!now || pairKey(now) !== key) return;
      faceTexture = faceTextures.get(key);
    }
    faceMaterial.map = faceTexture;
    faceMaterial.emissiveMap = faceTexture;
    faceMaterial.needsUpdate = true;
    faceMesh.visible = true;
  };

  // Body shapes: each bone's part is stretched in the bone's own space, and the joints move apart to match, so the
  // body, the face, every part and everything held all follow without a change of their own.
  const hipsTracks = [];
  const landmarkObjects = new Map();
  let frame = shapeFrame({});
  // A landmark's holder sits inside a frame on its bone: the frame carries the bone's stretch, the holder the turn back from the pose the body was made in, so what's added to the holder lies as it does on the body as made.
  const placeLandmark = (holder) => {
    const boneIndex = boneIndexOf[holder.userData.boneName];
    const [made, stretch] = [bindJoints[boneIndex], frame.scales[boneIndex]];
    const figureStep = frame.vertexSteps ? (holder.userData.move ??= figureMover([holder.userData.restPointM]))(frame.vertexSteps)[0] : [0, 0, 0];
    const spot = holder.userData.restPointM.map((value, axisIndex) => value + figureStep[axisIndex]);
    const inBone = new THREE.Vector3(spot[0] - made[0], spot[1] - made[1], spot[2] - made[2]).applyQuaternion(bindTurnsBack[boneIndex]);
    holder.parent.position.set(inBone.x * stretch[0], inBone.y * stretch[1], inBone.z * stretch[2]);
    holder.parent.scale.set(...stretch);
    holder.quaternion.copy(bindTurnsBack[boneIndex]);
  };
  /** Each part's cloth that hangs, by the part's name. */
  const swings = new Map();
  const applyShapes = () => {
    frame = shapeFrame(Object.fromEntries(SHAPE_NAMES.map((shapeName) => [shapeName, settings.get(`shape${shapeName.split("_").map((word) => word[0].toUpperCase() + word.slice(1)).join("")}Pct`) / 100])));
    BONES.forEach((bone, boneIndex) => {
      intoBone(skeleton.boneInverses[boneIndex], boneIndex, frame.scales[boneIndex]);
      bones[bone.name].position.set(...frame.steps[boneIndex]);
    });
    // The hips' own movement in every animation is sized to how high the hips now stand.
    const hipsHeightM = frame.joints[0][1];
    for (const { track, madeValues } of hipsTracks) for (let index = 0; index < madeValues.length; index += 1) track.values[index] = (madeValues[index] * hipsHeightM) / bindJoints[0][1];
    for (const holder of landmarkObjects.values()) placeLandmark(holder);
    for (const swing of swings.values()) placePanels(swing);
    for (const setFigure of figureFollowers.values()) setFigure(frame.vertexSteps);
    // The movement steps to the legs the body has now: their own lengths, and feet as big as they now are.
    animator.mover.measures = gaitMeasures(Object.fromEntries(BONE_NAMES.map((boneName, boneIndex) => [boneName, frame.steps[boneIndex]])), { ankleHeightM: frame.joints[BONE_NAMES.indexOf("left_foot")][1] });
    // The girl moves her own way, as her figure comes in.
    animator.mover.settings = gaitForFigure(settings.get("shapeGirlPct"));
  };

  const poseRotation = new THREE.Quaternion();
  const posePosition = new THREE.Vector3();
  const writePose = (pose, blendPct) => {
    for (const boneName of BONE_NAMES) bones[boneName].quaternion.slerp(poseRotation.fromArray(pose.rotations[boneName]), blendPct / 100);
    bones.hips.position.lerp(posePosition.fromArray(pose.hipsPositionM), blendPct / 100);
  };
  const animator = new Animator(object, { crossFadeDurationSec: () => settings.get("crossFadeDurationSec"), onStarted: (animationName) => tell("animationStarted", animationName), onFinished: (animationName) => tell("animationFinished", animationName), writePose });
  const addAnimation = (clip, clipSettings) => {
    for (const track of clip.tracks) if (track instanceof THREE.VectorKeyframeTrack && (track.name === `${bones.hips.uuid}.position` || track.name === "hips.position")) hipsTracks.push({ track, madeValues: Float32Array.from(track.values) });
    const action = animator.addAnimation(clip, clipSettings);
    applyShapes();
    return action;
  };
  for (const animation of animations) {
    const tracks = animation.tracks.map((track) =>
      track.property === "rotation" ? new THREE.QuaternionKeyframeTrack(`${bones[track.boneName].uuid}.quaternion`, track.timesSec, track.values) : new THREE.VectorKeyframeTrack(`${bones[track.boneName].uuid}.position`, track.timesSec, Float32Array.from(track.values)),
    );
    addAnimation(new THREE.AnimationClip(animation.name, animation.durationSec, tracks), { isLooping: animation.isLooping });
  }

  // Parts: each a skinned mesh on the same bones.
  const parts = new Map();
  const hiddenRegionNames = () => new Set([...parts.values()].flatMap((part) => part.statement.hidden_region_names));
  const showRegions = () => {
    const hidden = hiddenRegionNames();
    const kept = STANDARD.regions.filter((region) => !hidden.has(region.name)).flatMap((region) => Array.from(allIndexes.subarray(region.first_triangle_index * 3, (region.first_triangle_index + region.triangle_count) * 3)));
    bodyGeometry.setIndex(kept.flatMap((unused, index) => {
      if (index % 3) return [];
      const corners = kept.slice(index, index + 3);
      return corners.every((corner) => trunkUnderBottom.has(corner)) ? [] : corners;
    }));
  };
  const hairMaterials = new Set();
  // Each part's points as made, kept to press cloth under what's worn over it.
  const madeGeometries = new Map();
  const shellRank = ({ shell_name: shellName }) => STANDARD.shells.findIndex((shell) => shell.name === shellName);
  /** Whether a top worn with a bottom of its own shell is close enough to the skin to go inside it. */
  const isTuckedInto = (top, bottom) => top.part_kind === "top" && bottom.part_kind === "bottom" && shellRank(top) === shellRank(bottom) && shareInside(madeGeometries.get(top.name), madeGeometries.get(bottom.name)) >= TUCKED_SHARE;
  const pressCloth = () => {
    for (const { statement: inner, mesh: innerMesh } of parts.values()) {
      if (!PRESSED_KINDS.includes(inner.part_kind) || inner.attach_kind !== "skin") continue;
      const made = madeGeometries.get(inner.name);
      const tuckedInto = [...parts.values()].map(({ statement: outer }) => outer).filter((outer) => outer.attach_kind === "skin" && isTuckedInto(inner, outer));
      const outers = [...parts.values()].filter(({ statement: outer }) => outer.attach_kind === "skin" && outer.color_kind !== "hair" && (shellRank(outer) > shellRank(inner) || tuckedInto.includes(outer))).map(({ statement: outer }) => outer);
      const isBottomWorn = [...parts.values()].some(({ statement }) => statement.part_kind === "bottom");
      // A shirt under an armored chest is tucked in.
      const isShirtTucked = inner.part_kind === "top" && isBottomWorn && outers.some((outer) => outer.part_kind === "top" && outer.shell_name === "armor");
      const pressedBy = `${outers.map((outer) => outer.name).join()}${isShirtTucked ? " tucked" : ""}`;
      if (pressedBy === made.pressedBy) continue;
      made.pressedBy = pressedBy;
      const laid = outers.length ? pressed(made.pointsM, made.indexes, outers.map((outer) => ({ ...madeGeometries.get(outer.name), shellStepCount: tuckedInto.includes(outer) ? 2 : shellRank(outer) - shellRank(inner) })), inner.part_kind === "top", (regionName) => isShirtTucked && regionName === "hips", tuckedInto.length > 0) : { pointsM: Float32Array.from(made.pointsM), shownIndexes: made.indexes };
      innerMesh.geometry.userData.allIndexes = made.indexes;
      innerMesh.geometry.setIndex(Array.from(laid.shownIndexes));
      innerMesh.geometry.setAttribute("position", new THREE.BufferAttribute(laid.pointsM, 3));
      innerMesh.geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(made.normals), 3));
      figureFollowers.set(innerMesh.geometry, figureFollower(innerMesh.geometry, null, made.isMetal, null, inner.part_kind === "top" && !made.isMetal ? made.pointsM : null, inner.part_kind === "bottom"));
      figureFollowers.get(innerMesh.geometry)(frame.vertexSteps);
    }
  };
  // Under a bottom the body's own trunk is drawn in, and what's whole under it isn't drawn: no skin shows through, and the shirt goes into the waistband.
  let trunkUnderBottom = new Set();
  let wornBottomName = null;
  const trunkIndexes = new Set(STANDARD.regions.filter((region) => region.name === "hips" || region.name === "waist").flatMap((region) => Array.from(allIndexes.subarray(region.first_triangle_index * 3, (region.first_triangle_index + region.triangle_count) * 3))));
  const tuckTrunk = () => {
    const bottoms = [...parts.values()].filter(({ statement }) => statement.part_kind === "bottom" && statement.attach_kind === "skin");
    const names = bottoms.map(({ statement }) => statement.name).join();
    if (names === (wornBottomName ?? "")) return;
    wornBottomName = names;
    trunkUnderBottom = new Set();
    const pointsM = Float32Array.from(madeBodyM);
    for (const index of bottoms.length ? trunkIndexes : []) {
      const from = [...madeBodyM.subarray(index * 3, index * 3 + 3)];
      const { triangleIndex, shares } = nearestOnBody(from);
      const way = [0, 1, 2].map((axisIndex) => STANDARD.triangles[triangleIndex].reduce((sumM, vertexIndex, corner) => sumM + shares[corner] * STANDARD.vertex_shell_directions[vertexIndex][axisIndex], 0));
      const wayLengthM = Math.hypot(...way);
      way.forEach((value, axisIndex) => { way[axisIndex] = value / wayLengthM; });
      if (!bottoms.some(({ statement }) => { const made = madeGeometries.get(statement.name); return distanceAlongM(from, way, made.pointsM, made.indexes, TUCK_REACH_M) < Infinity; })) continue;
      trunkUnderBottom.add(index);
      for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) pointsM[index * 3 + axisIndex] -= way[axisIndex] * TUCK_M;
    }
    bodyGeometry.setAttribute("position", new THREE.BufferAttribute(pointsM, 3));
    bodyGeometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(madeBodyNormals), 3));
    figureFollowers.set(bodyGeometry, figureFollower(bodyGeometry, null));
    figureFollowers.get(bodyGeometry)(frame.vertexSteps);
  };
  // Straps carried on the chest lie on whatever tops are worn under them.
  const layStraps = () => {
    const tops = [...parts.values()].filter(({ statement }) => statement.part_kind === "top" && statement.attach_kind === "skin").map(({ statement }) => statement.name);
    for (const { statement, mesh: carriedMesh } of parts.values()) {
      if (statement.part_kind !== "accessory" || statement.shell_name !== "armor" || statement.attach_bone_name !== "chest") continue;
      const made = madeGeometries.get(statement.name);
      const laidOn = `on ${tops.join()}`;
      if (made.pressedBy === laidOn) continue;
      made.pressedBy = laidOn;
      const { spots, spotIds } = joinedSpots(made.pointsM);
      const shares = spots.map(([, , forward]) => { const share = Math.min(1, Math.max(0, (forward - STIFF_TO_M) / (LAID_FROM_M - STIFF_TO_M))); return share * share * (3 - 2 * share); });
      let laidSpots = spots;
      // Nearer, it meets the cloth elsewhere: laid again till it lies.
      for (let round = 0; round < STRAP_ROUND_COUNT; round += 1) {
        const ways = laidSpots.map((spot, spotId) => {
          if (shares[spotId] === 0) return null;
          const { nearestPointM, distanceM } = nearestOnBody(spot);
          const way = spot.map((value, axisIndex) => (value - nearestPointM[axisIndex]) / (distanceM || 1));
          const clothM = Math.max(0, ...tops.map((name) => distanceAlongM(nearestPointM, way, madeGeometries.get(name).pointsM, madeGeometries.get(name).indexes, STRAP_START_M)).filter((metM) => metM < Infinity));
          return { way, gapM: distanceM - clothM };
        });
        const near = laidSpots.map((spot, spotId) => (ways[spotId] ? laidSpots.flatMap((other, otherId) => (ways[otherId] && Math.hypot(...spot.map((value, axisIndex) => value - other[axisIndex])) < STRAP_REACH_M ? [otherId] : [])) : []));
        // A strap moves as one through its thickness: by how far its inner side is off.
        const steps = spots.map((unused, spotId) => {
          if (!ways[spotId]) return [0, 0, 0];
          const stepM = Math.min(STRAP_LIFT_M, STRAP_GAP_M - Math.min(...near[spotId].map((otherId) => ways[otherId].gapM)));
          return ways[spotId].way.map((value, axisIndex) => value * stepM * (axisIndex === 0 ? STRAP_ACROSS_SHARE : 1));
        });
        const evenSteps = steps.map((step, spotId) => (ways[spotId] ? step.map((unused, axisIndex) => (near[spotId].reduce((total, otherId) => total + steps[otherId][axisIndex], 0) / near[spotId].length) * shares[spotId]) : step));
        laidSpots = laidSpots.map((spot, spotId) => spot.map((value, axisIndex) => value + evenSteps[spotId][axisIndex]));
      }
      const pointsM = Float32Array.from(made.pointsM, (value, index) => value + laidSpots[spotIds[Math.floor(index / 3)]][index % 3] - spots[spotIds[Math.floor(index / 3)]][index % 3]);
      carriedMesh.geometry.setAttribute("position", new THREE.BufferAttribute(pointsM, 3));
      figureFollowers.set(carriedMesh.geometry, figureFollower(carriedMesh.geometry, "chest", made.isMetal, spotIds.map((spotId) => shares[spotId])));
      figureFollowers.get(carriedMesh.geometry)(frame.vertexSteps);
    }
  };
  // A hat on the armor shell (a helmet) covers the hair; any other presses what's under it in.
  const fitHairUnderHats = () => {
    const hats = [...parts.values()].filter(({ statement }) => statement.part_kind === "hat");
    const isHairCovered = hats.some(({ statement }) => statement.shell_name === "armor");
    for (const { statement, mesh: hairMesh } of parts.values()) {
      if (statement.part_kind !== "hair") continue;
      hairMesh.visible = !isHairCovered;
      const made = madeGeometries.get(statement.name);
      const pressedBy = hats.map((hat) => hat.statement.name).join();
      if (pressedBy === made.pressedBy) continue;
      made.pressedBy = pressedBy;
      const pointsM = Float32Array.from(made.pointsM);
      const { spots, spotIds } = joinedSpots(made.pointsM);
      const steps = spots.map((spot) => spot.map((value, axisIndex) => value - HAIR_MIDDLE_M[axisIndex]));
      const distancesM = steps.map((step) => Math.hypot(...step));
      const roomAlongM = (step) => {
        const lengthM = Math.hypot(...step);
        return Math.min(Infinity, ...hats.map((hat) => distanceAlongM(HAIR_MIDDLE_M, step.map((value) => value / lengthM), madeGeometries.get(hat.statement.name).pointsM, madeGeometries.get(hat.statement.name).indexes, 0.5) - PRESS_GAP_M));
      };
      // Hair a little below a hat's edge lies flat under it; what hangs lower hangs as it did.
      const roomsM = steps.map(([across, up, forward]) => {
        for (let raisedM = 0; hats.length && raisedM <= HAIR_FLATTENED_M; raisedM += 0.02) {
          const roomM = roomAlongM([across, up + raisedM, forward]);
          if (roomM < Infinity) return roomM + raisedM * HAIR_SLOPE;
          if (up < HAIR_LIES_FLAT_FROM_M) break;
        }
        return Infinity;
      });
      spotIds.forEach((spotId, index) => {
        if (distancesM[spotId] > roomsM[spotId]) for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) pointsM[index * 3 + axisIndex] = HAIR_MIDDLE_M[axisIndex] + (steps[spotId][axisIndex] / distancesM[spotId]) * roomsM[spotId];
      });
      hairMesh.geometry.setAttribute("position", new THREE.BufferAttribute(pointsM, 3));
    }
  };
  // ---- Cloth that hangs ----
  // Each panel of a part turns at its pivot: it hangs straight down, and a leg that moves out under it carries it.
  const hangDown = new THREE.Vector3();
  const [swingAxis, legTurn, hipsTurnBack] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion()];
  const placePanels = ({ panels, inverses }) => {
    const hipsInverse = skeleton.boneInverses[boneIndexOf.hips];
    panels.forEach((panel, index) => {
      panel.bone.position.set(...panel.pivotM).applyMatrix4(hipsInverse);
      inverses[index].makeTranslation(-panel.bone.position.x, -panel.bone.position.y, -panel.bone.position.z).multiply(hipsInverse);
    });
  };
  const addSwing = (part, partMesh) => {
    const panels = part.swing_panels.map((given) => {
      const bone = new THREE.Bone();
      bone.name = `${part.name}_panel`;
      bones.hips.add(bone);
      const outward = (given.outward_deg * Math.PI) / 180;
      return { bone, pivotM: given.pivot_m, outward: new THREE.Vector3(Math.sin(outward), 0, Math.cos(outward)), aside: new THREE.Vector3(Math.cos(outward), 0, -Math.sin(outward)), slopeRad: (given.slope_deg * Math.PI) / 180, lengthM: given.length_m, angleRad: null };
    });
    const swing = { panels, inverses: panels.map(() => new THREE.Matrix4()) };
    placePanels(swing);
    partMesh.bind(new THREE.Skeleton([...skeleton.bones, ...panels.map(({ bone }) => bone)], [...skeleton.boneInverses, ...swing.inverses]), new THREE.Matrix4());
    swings.set(part.name, swing);
  };
  const removeSwing = (partName) => {
    const swing = swings.get(partName);
    if (!swing) return;
    for (const { bone } of swing.panels) bone.removeFromParent();
    parts.get(partName).mesh.skeleton.dispose();
    swings.delete(partName);
  };
  /** The places along both legs, seen from the hips, that cloth lies on: each with the leg's radius there. */
  const legSpots = () => ["left", "right"].flatMap((side) => {
    const [upper, lower, foot] = ["upper_leg", "lower_leg", "foot"].map((name) => bones[`${side}_${name}`]);
    legTurn.copy(upper.quaternion);
    const knee = lower.position.clone().applyQuaternion(legTurn).add(upper.position);
    legTurn.multiply(lower.quaternion);
    const ankle = foot.position.clone().applyQuaternion(legTurn).add(knee);
    legTurn.multiply(foot.quaternion);
    const heel = new THREE.Vector3(0, -0.08, -0.08).applyQuaternion(legTurn).add(ankle);
    const toe = new THREE.Vector3(0, -0.08, 0.14).applyQuaternion(legTurn).add(ankle);
    const between = (one, other, share) => one.clone().lerp(other, share);
    return [[between(upper.position, knee, 0.5), 0.085], [between(upper.position, knee, 0.8), 0.08], [knee, 0.075], [between(knee, ankle, 0.35), 0.072], [between(knee, ankle, 0.7), 0.068], [ankle, 0.07], [heel, 0.035], [toe, 0.035]].map(([spotM, radiusM]) => ({ spotM, radiusM }));
  });
  const swingCloth = (deltaSec) => {
    if (!swings.size) return;
    hangDown.set(0, -1, 0).applyQuaternion(hipsTurnBack.copy(bones.hips.quaternion).invert());
    const spots = legSpots();
    for (const { panels } of swings.values()) {
      const wanted = panels.map(({ bone, outward, aside, slopeRad, lengthM }) => {
        // Straight down, as far as the body under it lets it fall.
        let angleRad = Math.max(-0.06, Math.atan2(hangDown.dot(outward), -hangDown.y) * 0.8);
        for (const { spotM, radiusM } of spots) {
          const [x, y, z] = [spotM.x - bone.position.x, spotM.y - bone.position.y, spotM.z - bone.position.z];
          const [out, side] = [x * outward.x + z * outward.z + radiusM, Math.abs(x * aside.x + z * aside.z)];
          if (out < 0) continue;
          const share = (1 - THREE.MathUtils.smoothstep(side, 0.1, 0.2)) * (1 - THREE.MathUtils.smoothstep(Math.hypot(out, y), lengthM + 0.02, lengthM + 0.12));
          if (share <= 0) continue;
          const neededRad = Math.atan2(out, Math.max(0.02, -y)) - slopeRad;
          if (neededRad > angleRad) angleRad += (neededRad - angleRad) * share;
        }
        return Math.min(angleRad, 1.45);
      });
      // Cloth is one sheet: a panel lifted takes those beside it part of the way.
      const evenOut = wanted.map((angleRad, index) => Math.max(angleRad, ...[index - 1, index + 1].filter((other) => other >= 0 && other < wanted.length).map((other) => wanted[other] * 0.45)));
      panels.forEach((panel, index) => {
        const speed = panel.angleRad === null ? Infinity : evenOut[index] > panel.angleRad ? 26 : 5.5;
        panel.angleRad = panel.angleRad === null ? evenOut[index] : panel.angleRad + (evenOut[index] - panel.angleRad) * (1 - Math.exp(-speed * deltaSec));
        swingAxis.set(-panel.outward.z, 0, panel.outward.x);
        panel.bone.quaternion.setFromAxisAngle(swingAxis, panel.angleRad);
      });
    }
  };
  animator.listen(animator.afterUpdate, swingCloth);
  const addPart = async (partUrl) => {
    if (typeof partUrl !== "string") refuse("bad_part", { message: "addPart takes the address of a part's part.json.", field: "partUrl", fix: "Give the address of the part's statement, like DEFAULT_HAIR_PART_URL." });
    let partStatement;
    try {
      partStatement = readPart(JSON.parse(new TextDecoder().decode(await fileBytes(partUrl, partUrl))));
    } catch (error) {
      if (error.name === "PieceError") throw error;
      refuse("bad_part_statement", { message: `${partUrl} isn't a part's statement: it isn't JSON.`, field: "partUrl", fix: "Give the address of a part.json." });
    }
    if (partStatement.standard !== STANDARD.standard) refuse("part_of_another_standard", { message: `The part "${partStatement.name}" is made for ${partStatement.standard}; this body is ${STANDARD.standard}.`, field: "partUrl", fix: "Use a part made for this body's standard." });
    if (parts.has(partStatement.name)) refuse("part_already_added", { message: `The part "${partStatement.name}" is already on the body.`, field: "partUrl", fix: "Remove it first with removePart, or leave it." });
    const partGlb = readGlb(await fileBytes(new URL(partStatement.model_path, new URL(partUrl, import.meta.url)).href, null));
    const geometry = glbGeometry(partGlb, partGlb.gltf.meshes[0].primitives[0]);
    attachGeometry(geometry, partStatement);
    const partMaterial = partGlb.gltf.materials?.[partGlb.gltf.meshes[0].primitives[0].material] ?? null;
    const pictureInfo = partMaterial?.pbrMetallicRoughness?.baseColorTexture ?? null;
    // A part may be a thin flap (a lock of hair, a cape), seen from both sides.
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    if (partStatement.color_kind === "hair") {
      material.color.set(settings.get("hairColor"));
      // Where little light reaches (under a fringe, inside hair that hangs) the model's own colors make it darker.
      material.vertexColors = geometry.hasAttribute("color");
      hairMaterials.add(material);
    } else if (pictureInfo) {
      // A part with a picture of its own wears it.
      const image = partGlb.gltf.images[partGlb.gltf.textures[pictureInfo.index].source];
      const map = new THREE.Texture(await createImageBitmap(new Blob([partGlb.viewBytes(image.bufferView)], { type: image.mimeType })));
      Object.assign(map, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true });
      material.map = map;
    } else {
      if (partMaterial?.pbrMetallicRoughness?.baseColorFactor) material.color.setRGB(...partMaterial.pbrMetallicRoughness.baseColorFactor.slice(0, 3));
      material.vertexColors = geometry.hasAttribute("color");
    }
    // A part is cloth unless its model says it's metal: then it shines as the model says.
    const metalShare = partMaterial?.pbrMetallicRoughness?.metallicFactor ?? 0;
    if (partStatement.color_kind !== "hair" && metalShare > 0) {
      material.metalness = metalShare;
      material.roughness = partMaterial.pbrMetallicRoughness.roughnessFactor ?? material.roughness;
    }
    const pointsM = Float32Array.from(geometry.getAttribute("position").array);
    const normals = Float32Array.from(geometry.getAttribute("normal").array);
    const partMesh = addSkinned(geometry, material, partStatement.name);
    // What's on the head stays as made: every figure keeps the body's own head.
    if (partStatement.attach_bone_name !== "head") {
      figureFollowers.set(geometry, figureFollower(geometry, partStatement.attach_bone_name, metalShare > 0, null, partStatement.part_kind === "top" && metalShare === 0 ? pointsM : null, partStatement.part_kind === "bottom"));
      figureFollowers.get(geometry)(frame.vertexSteps);
    }
    const part = { statement: partStatement, mesh: partMesh };
    if (partStatement.swing_panels?.length) addSwing(partStatement, partMesh);
    parts.set(partStatement.name, part);
    madeGeometries.set(partStatement.name, { pointsM, normals, indexes: geometry.getIndex()?.array ?? Uint32Array.from({ length: pointsM.length / 3 }, (unused, index) => index), pressedBy: "", isMetal: metalShare > 0 });
    pressCloth();
    tuckTrunk();
    fitHairUnderHats();
    layStraps();
    showRegions();
    paintUnderTop();
    return part;
  };
  const paintUnderTop = () => {
    const isWorn = [...parts.values()].some(({ statement }) => statement.part_kind === "top");
    if (isWorn === isTopWorn) return;
    isTopWorn = isWorn;
    paint();
  };
  const removePart = (partName) => {
    const part = parts.get(partName);
    if (!part) refuse("part_not_added", { message: `There's no part "${partName}" on the body.`, field: "partName", fix: `On it now: ${[...parts.keys()].join(", ") || "nothing"}.` });
    removeSwing(partName);
    part.mesh.removeFromParent();
    part.mesh.geometry.dispose();
    figureFollowers.delete(part.mesh.geometry);
    hairMaterials.delete(part.mesh.material);
    part.mesh.material.map?.dispose();
    part.mesh.material.dispose();
    skinnedMeshes.delete(part.mesh);
    parts.delete(partName);
    madeGeometries.delete(partName);
    pressCloth();
    tuckTrunk();
    fitHairUnderHats();
    layStraps();
    showRegions();
    paintUnderTop();
  };
  let hairPartName = null;

  const landmarkObject = (landmarkName) => {
    if (!landmarkObjects.has(landmarkName)) {
      const found = landmark(landmarkName);
      const holder = new THREE.Object3D();
      holder.name = `${landmarkName}_landmark`;
      holder.userData.boneName = found.boneName;
      const holderFrame = new THREE.Object3D();
      holderFrame.add(holder);
      // A ring or a line is held at its middle.
      holder.userData.restPointM = [0, 1, 2].map((axisIndex) => found.pointsM.reduce((totalM, point) => totalM + point[axisIndex], 0) / found.pointsM.length);
      bones[found.boneName].add(holderFrame);
      placeLandmark(holder);
      landmarkObjects.set(landmarkName, holder);
    }
    return landmarkObjects.get(landmarkName);
  };

  const stopListening = settings.onChange(({ name }) => {
    if (name === "skinColor" || (name === "shapeGirlPct" && isShirtLong() !== isPaintedLong)) paint();
    if (name === "hairColor") for (const material of hairMaterials) material.color.set(settings.get("hairColor"));
    else if (FACE_SETTING_NAMES.includes(name)) showFace();
    else if (name === "facePopPct") setFacePop();
    else if (name === "shadowsEnabled") {
      for (const skinned of skinnedMeshes) if (skinned !== faceMesh) skinned.castShadow = settings.get("shadowsEnabled");
    } else if (name.startsWith("shape")) {
      applyShapes();
      if (name === "shapeGirlPct") showFace();
    }
  });

  const body = {
    object,
    mesh,
    skeleton,
    bones,
    settings,
    hooks,
    ...animatorInterface(animator),
    addAnimation,
    get currentAnimationName() {
      return animator.currentAnimationName;
    },
    get movementName() {
      return animator.isMoving ? animator.mover.movementName : null;
    },
    /** Where each joint is with the body standing still under its shape now, by bone name, in metres from the body's own feet: a copy. */
    get standingJointPositionsM() {
      return Object.fromEntries(BONE_NAMES.map((boneName, boneIndex) => [boneName, [...frame.joints[boneIndex]]]));
    },
    /** The parts on the body now, by name: each { statement, mesh }. */
    get parts() {
      return Object.fromEntries(parts);
    },
    addPart,
    removePart,
    /** Puts hair on the head from a hair part's statement, in place of what's there; null for a bare head. Resolves to the part, or null. */
    async setHair(partUrl) {
      if (hairPartName) removePart(hairPartName);
      hairPartName = null;
      if (partUrl === null) return null;
      const part = await addPart(partUrl);
      hairPartName = part.statement.name;
      return part;
    },
    /** Lays a face picture of the game's own on the head, in place of the setting's face: a picture FACE_PICTURE_HEIGHT_PCT as tall as it's wide, see-through but for the eyes, brows and mouth. null goes back to the setting's. */
    async setFacePicture(picture) {
      if (ownFacePicture) ownFacePicture.dispose();
      ownFacePicture = null;
      if (picture !== null) {
        ownFacePicture = new THREE.Texture(await loadPicture(picture, "picture"));
        ownFacePicture.flipY = false;
        ownFacePicture.colorSpace = THREE.SRGBColorSpace;
        ownFacePicture.needsUpdate = true;
      }
      await showFace();
    },
    /** Paints pictures over the body's own, in order: each the size of the whole paint layout, see-through wherever it paints nothing. An empty list takes them off. */
    async setPaintLayers(pictures) {
      if (!Array.isArray(pictures)) refuse("bad_paint_layers", { message: "setPaintLayers takes a list of pictures.", field: "pictures", fix: "Give a list of picture addresses or loaded pictures; an empty list takes the paint off." });
      paintLayers = await Promise.all(pictures.map((picture) => loadPicture(picture, "pictures")));
      paint();
    },
    /** A spot that moves with a landmark's bone and follows the body's shape: add a hat, a shoulder plate or a marker to it. A ring or a line gives its middle. */
    landmarkObject,
    /** A spot at the tip of a hand to hold things at: add a sword or a tool to it. side is "left" or "right". */
    handAttachment(side) {
      if (side !== "left" && side !== "right") refuse("bad_side", { message: 'side is "left" or "right".', field: "side", fix: 'Give "left" or "right".' });
      return landmarkObject(`${side}_hand_tip`);
    },
    /** Frees what the body holds on the graphics card. Remove body.object from the scene yourself. */
    dispose() {
      stopListening();
      for (const partName of [...swings.keys()]) removeSwing(partName);
      animator.mixer.stopAllAction();
      for (const skinned of skinnedMeshes) {
        skinned.geometry.dispose();
        if (skinned !== mesh && skinned !== faceMesh) skinned.material.map?.dispose();
        skinned.material.dispose();
      }
      texture.dispose();
      for (const faceTexture of faceTextures.values()) faceTexture.dispose();
      if (ownFacePicture) ownFacePicture.dispose();
      skeleton.dispose();
    },
  };
  paint();
  setFacePop();
  applyShapes();
  await Promise.all([showFace(), body.setHair(hairPartUrl), ...outfitPartUrls.map((url) => addPart(url))]);
  body.playAnimation("idle", { crossFadeDurationSec: 0 });
  body.update(0);
  return body;
}

/** A face picture's height beside its width: 120, a fifth taller than wide. */
export const FACE_PICTURE_HEIGHT_PCT = Math.round((100 * STANDARD.face_frame.height_m) / STANDARD.face_frame.width_m);


// ---- A game's own character on the skeleton ----

/**
 * Puts a character of your own on the Zaisma skeleton, so it plays every standard animation: a rigged model
 * already loaded (with three's GLTFLoader, say), standing in a T-pose as Mixamo and VRM rigs do. Its own
 * bones, proportions and extra bones (fingers, a cape) stay as they are. Answers the same animation calls a
 * body has.
 */
export async function bindCharacter(character, given = {}) {
  for (const field of Object.keys(given)) if (!CHARACTER_ARGUMENTS.includes(field)) refuseHere("unknown_argument", `bindCharacter has no argument "${field}".`, field, `Give only: ${CHARACTER_ARGUMENTS.join(", ")}.`);
  const rigBones = [];
  character.traverse((child) => {
    if (child.isBone || child.type === "Bone") rigBones.push(child);
  });
  if (!rigBones.length) character.traverse((child) => rigBones.push(child));
  const matched = matchBones(rigBones.map((rigBone) => rigBone.name), given.boneMap ?? BONE_MAPS.mixamo);
  const rigBoneOf = Object.fromEntries(BONE_NAMES.map((boneName) => [boneName, rigBones.find((rigBone) => rigBone.name === matched[boneName])]));
  const animations = await standardAnimations(given.skeletonFile);

  character.updateMatrixWorld(true);
  const fromWorld = new THREE.Matrix4().copy(character.matrixWorld).invert();
  const rootRotation = character.getWorldQuaternion(new THREE.Quaternion()).invert();
  const restRotation = (node) => {
    const rotation = node.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRotation);
    return [rotation.x, rotation.y, rotation.z, rotation.w];
  };
  const hips = rigBoneOf.hips;
  const hipsRestHeightM = new THREE.Vector3().setFromMatrixPosition(hips.matrixWorld).applyMatrix4(fromWorld).y;
  const intoHipsParent = new THREE.Matrix4().multiplyMatrices(fromWorld, hips.parent.matrixWorld).invert();

  // The movement is solved for the rig's own legs, measured in metres as it stands in the world, and written
  // through each bone's own rest: the same turn the standard's animations get.
  const worldScaleNumber = character.getWorldScale(new THREE.Vector3()).y || 1;
  const jointM = (boneName) => new THREE.Vector3().setFromMatrixPosition(rigBoneOf[boneName].matrixWorld).applyMatrix4(fromWorld).multiplyScalar(worldScaleNumber);
  const jointsM = Object.fromEntries(BONE_NAMES.map((boneName) => [boneName, jointM(boneName)]));
  const offsetsM = Object.fromEntries(BONES.map((bone) => [bone.name, (bone.parentName ? jointsM[bone.name].clone().sub(jointsM[bone.parentName]) : jointsM[bone.name]).toArray()]));
  const rests = Object.fromEntries(BONE_NAMES.map((boneName) => [boneName, { rest: restRotation(rigBoneOf[boneName]), parentRest: restRotation(rigBoneOf[boneName].parent) }]));
  const poseRotation = new THREE.Quaternion();
  const posePosition = new THREE.Vector3();
  const writePose = (pose, blendPct) => {
    for (const boneName of BONE_NAMES) rigBoneOf[boneName].quaternion.slerp(poseRotation.fromArray(retargetRotation(pose.rotations[boneName], rests[boneName].rest, rests[boneName].parentRest)), blendPct / 100);
    hips.position.lerp(posePosition.fromArray(pose.hipsPositionM).divideScalar(worldScaleNumber).applyMatrix4(intoHipsParent), blendPct / 100);
  };
  const animator = new Animator(character, { crossFadeDurationSec: () => 0.15, onStarted: () => {}, onFinished: () => {}, writePose });
  animator.mover.measures = gaitMeasures(offsetsM, { ankleHeightM: Math.max((jointsM.left_foot.y + jointsM.right_foot.y) / 2, 0.01) });
  for (const animation of animations) {
    const tracks = [];
    for (const track of animation.tracks) {
      const rigBone = rigBoneOf[track.boneName];
      if (!rigBone) continue;
      if (track.property === "rotation") {
        const rest = restRotation(rigBone);
        const parentRest = restRotation(rigBone.parent);
        const values = new Float32Array(track.values.length);
        for (let index = 0; index < track.values.length; index += 4) values.set(retargetRotation([track.values[index], track.values[index + 1], track.values[index + 2], track.values[index + 3]], rest, parentRest), index);
        tracks.push(new THREE.QuaternionKeyframeTrack(`${rigBone.uuid}.quaternion`, track.timesSec, values));
      } else if (track.boneName === "hips") {
        const values = new Float32Array(track.values.length);
        const spot = new THREE.Vector3();
        for (let index = 0; index < track.values.length; index += 3) {
          spot.set(...retargetHipsPosition([track.values[index], track.values[index + 1], track.values[index + 2]], hipsRestHeightM)).applyMatrix4(intoHipsParent);
          values.set([spot.x, spot.y, spot.z], index);
        }
        tracks.push(new THREE.VectorKeyframeTrack(`${rigBone.uuid}.position`, track.timesSec, values));
      }
    }
    animator.addAnimation(new THREE.AnimationClip(animation.name, animation.durationSec, tracks), { isLooping: animation.isLooping });
  }
  const bound = {
    object: character,
    bones: rigBoneOf,
    ...animatorInterface(animator),
    addAnimation: (clip, clipSettings) => animator.addAnimation(clip, clipSettings),
    get currentAnimationName() {
      return animator.currentAnimationName;
    },
    get movementName() {
      return animator.isMoving ? animator.mover.movementName : null;
    },
  };
  bound.playAnimation("idle", { crossFadeDurationSec: 0 });
  bound.update(0);
  return bound;
}
