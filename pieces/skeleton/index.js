// The Zaisma skeleton: one small standard a character and its animations share, so a game's own characters
// play every standard animation. It names 19 bones and six animations, and says how each bone sits at rest.
// No engine, no dependencies: skeleton.json, animations.json and skeleton.glb hold the same standard as files
// any engine loads. MIT licensed.

import { STANDARD_GAIT_VALUES } from "./gait-standard.js";

/** The standard's name, as pieces built on it give it in piece.json. */
export const SKELETON_STANDARD = "@zaisma/skeleton";

/**
 * Every bone, parents first: its parent (null for hips) and where its joint sits at rest, in metres, on the
 * default body: a short-legged, big-headed figure about 1.5 m tall with its hair. At rest the body stands on
 * the ground in a T-pose facing +Z, +Y up, its left arm along +X, its legs straight down and its feet pointing
 * forward, and every bone's own axes line up with the world's: a bone's rest rotation is none, in any engine.
 */
export const BONES = [
  { name: "hips", parentName: null, restPositionM: [0, 0.506, 0.015] },
  { name: "spine", parentName: "hips", restPositionM: [0, 0.596, 0.015] },
  { name: "chest", parentName: "spine", restPositionM: [0, 0.706, 0.015] },
  { name: "neck", parentName: "chest", restPositionM: [0, 0.931, 0] },
  { name: "head", parentName: "neck", restPositionM: [0, 0.971, 0] },
  { name: "left_shoulder", parentName: "chest", restPositionM: [0.05, 0.874, 0.005] },
  { name: "left_upper_arm", parentName: "left_shoulder", restPositionM: [0.16, 0.874, 0.005] },
  { name: "left_lower_arm", parentName: "left_upper_arm", restPositionM: [0.315, 0.874, 0.005] },
  { name: "left_hand", parentName: "left_lower_arm", restPositionM: [0.455, 0.874, 0.005] },
  { name: "right_shoulder", parentName: "chest", restPositionM: [-0.05, 0.874, 0.005] },
  { name: "right_upper_arm", parentName: "right_shoulder", restPositionM: [-0.16, 0.874, 0.005] },
  { name: "right_lower_arm", parentName: "right_upper_arm", restPositionM: [-0.315, 0.874, 0.005] },
  { name: "right_hand", parentName: "right_lower_arm", restPositionM: [-0.455, 0.874, 0.005] },
  { name: "left_upper_leg", parentName: "hips", restPositionM: [0.085, 0.476, 0.012] },
  { name: "left_lower_leg", parentName: "left_upper_leg", restPositionM: [0.085, 0.2879, 0.012] },
  { name: "left_foot", parentName: "left_lower_leg", restPositionM: [0.085, 0.0951, 0.012] },
  { name: "right_upper_leg", parentName: "hips", restPositionM: [-0.085, 0.476, 0.012] },
  { name: "right_lower_leg", parentName: "right_upper_leg", restPositionM: [-0.085, 0.2879, 0.012] },
  { name: "right_foot", parentName: "right_lower_leg", restPositionM: [-0.085, 0.0951, 0.012] },
];

/**
 * How the standard animations stand, when a body stands still: its hips this high, each foot's joint this far
 * out from the middle and this far forward of it, its toes turned this far out. Walking and running bring the
 * feet in under the hips and point them forward.
 */
export const STANCE_HIPS_HEIGHT_M = 0.5;
export const STANCE_FOOT_ACROSS_M = 0.1;
export const STANCE_FOOT_FORWARD_M = -0.003;
export const STANCE_TOE_OUT_DEG = 15;

/** How far the arms hang out from straight down in idle, in degrees: where a body's arms are made to lie. */
export const IDLE_ARM_OUT_DEG = 17;

/** The bones' names, in the standard's order. */
export const BONE_NAMES = BONES.map((bone) => bone.name);

/** How long a cycle of two steps takes, to the millisecond: twice a step's length over the speed. */
const cycleSec = (stepLengthM, speedMPerSec) => Math.round(((2 * stepLengthM) / speedMPerSec) * 1000) / 1000;

/**
 * The standard animations. Each plays in place: a game moves the character itself, at speedMPerSec for the
 * feet not to slide. A looping one ends where it starts; the others hold their last pose. The walk's and the
 * run's speeds and lengths are the standard gait's (gait.js), which makes all six; a game that moves at any
 * other speed plays the gait itself (createMover there, or the body piece's playMovement).
 */
export const ANIMATIONS = [
  { name: "idle", isLooping: true, durationSec: 3, speedMPerSec: 0, about: "Standing, breathing, arms at the sides." },
  { name: "walk", isLooping: true, durationSec: cycleSec(STANDARD_GAIT_VALUES.walkStepLengthM, STANDARD_GAIT_VALUES.walkSpeedMPerSec), speedMPerSec: STANDARD_GAIT_VALUES.walkSpeedMPerSec, about: "A walk cycle of two steps, starting as the left foot lands: brisk, with a long stride for its legs." },
  { name: "run", isLooping: true, durationSec: cycleSec(STANDARD_GAIT_VALUES.runStepLengthM, STANDARD_GAIT_VALUES.runSpeedMPerSec), speedMPerSec: STANDARD_GAIT_VALUES.runSpeedMPerSec, about: "A run cycle of two steps, starting as the left foot lands: a level run, twice the walk's speed." },
  { name: "jump", isLooping: false, durationSec: 0.3, speedMPerSec: 0, about: "Pushing off the ground: play it as the jump starts, then fall." },
  { name: "fall", isLooping: true, durationSec: 0.8, speedMPerSec: 0, about: "In the air, rising or falling." },
  { name: "land", isLooping: false, durationSec: 0.3, speedMPerSec: 0, about: "Taking the landing, back to standing: play it as the feet touch down." },
];

/** The animations' names, in the standard's order. */
export const ANIMATION_NAMES = ANIMATIONS.map((animation) => animation.name);

/**
 * Other rigs' names for the standard's bones. Give one as boneMap to matchBones, or your own object of the
 * same shape: a standard bone's name to your rig's name for it.
 */
export const BONE_MAPS = {
  mixamo: {
    hips: "Hips", spine: "Spine", chest: "Spine2", neck: "Neck", head: "Head",
    left_shoulder: "LeftShoulder", left_upper_arm: "LeftArm", left_lower_arm: "LeftForeArm", left_hand: "LeftHand",
    right_shoulder: "RightShoulder", right_upper_arm: "RightArm", right_lower_arm: "RightForeArm", right_hand: "RightHand",
    left_upper_leg: "LeftUpLeg", left_lower_leg: "LeftLeg", left_foot: "LeftFoot",
    right_upper_leg: "RightUpLeg", right_lower_leg: "RightLeg", right_foot: "RightFoot",
  },
  vrm: {
    hips: "hips", spine: "spine", chest: "upperChest", neck: "neck", head: "head",
    left_shoulder: "leftShoulder", left_upper_arm: "leftUpperArm", left_lower_arm: "leftLowerArm", left_hand: "leftHand",
    right_shoulder: "rightShoulder", right_upper_arm: "rightUpperArm", right_lower_arm: "rightLowerArm", right_hand: "rightHand",
    left_upper_leg: "leftUpperLeg", left_lower_leg: "leftLowerLeg", left_foot: "leftFoot",
    right_upper_leg: "rightUpperLeg", right_lower_leg: "rightLowerLeg", right_foot: "rightFoot",
  },
};

/**
 * An error of this piece, in the shape every piece's errors have: error.pieceName, a stable error.code,
 * error.field (the argument at fault, or null) and error.fix, which says what to do.
 */
export class SkeletonError extends Error {
  constructor(code, message, field, fix) {
    super(message);
    this.name = "SkeletonError";
    this.pieceName = "@zaisma/skeleton";
    this.code = code;
    this.field = field;
    this.fix = fix;
  }
}

/**
 * Finds a rig's bone for each standard bone. rigBoneNames is every bone name in the rig. The rig's names may
 * all carry one prefix the map doesn't, like "mixamorig:" or "Armature_". Answers a standard bone's name to
 * the rig's own. Throws SkeletonError "bone_not_found" naming every bone it couldn't find.
 */
export function matchBones(rigBoneNames, boneMap = BONE_MAPS.mixamo) {
  const names = new Set(rigBoneNames);
  const prefixes = rigBoneNames.filter((name) => boneMap.hips !== undefined && name.endsWith(boneMap.hips)).map((name) => name.slice(0, name.length - boneMap.hips.length));
  let fewestMissing = BONE_NAMES;
  for (const prefix of prefixes.length ? prefixes : [""]) {
    const missing = BONE_NAMES.filter((boneName) => boneMap[boneName] === undefined || !names.has(prefix + boneMap[boneName]));
    if (!missing.length) return Object.fromEntries(BONE_NAMES.map((boneName) => [boneName, prefix + boneMap[boneName]]));
    if (missing.length < fewestMissing.length) fewestMissing = missing;
  }
  throw new SkeletonError("bone_not_found", `The rig has no bone for ${fewestMissing.join(", ")}.`, "boneMap", "Give a boneMap naming your rig's bone for each of the 19 standard bones (BONE_NAMES).");
}

// ---- Rotations, as [x, y, z, w] ----

/** The rotation that does second, then first. */
export function multiplyRotations(first, second) {
  const ax = first[0], ay = first[1], az = first[2], aw = first[3];
  const bx = second[0], by = second[1], bz = second[2], bw = second[3];
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

/** The rotation that undoes this one. */
export function invertRotation([x, y, z, real]) {
  return [-x, -y, -z, real];
}

/** A point turned by a rotation. */
export function rotatePoint(rotation, point) {
  const px = point[0], py = point[1], pz = point[2];
  const x = rotation[0], y = rotation[1], z = rotation[2], real = rotation[3];
  const crossX = 2 * (y * pz - z * py);
  const crossY = 2 * (z * px - x * pz);
  const crossZ = 2 * (x * py - y * px);
  return [px + real * crossX + (y * crossZ - z * crossY), py + real * crossY + (z * crossX - x * crossZ), pz + real * crossZ + (x * crossY - y * crossX)];
}

/**
 * A standard animation's rotation for one bone, as that bone's own rotation on a rig whose bones rest in
 * other orientations (a Mixamo rig, say). standardRotation is the bone's rotation in the standard animation.
 * restWorldRotation is the rig bone's world rotation with the rig standing in the standard's T-pose, and
 * parentRestWorldRotation its real parent's, whether or not that parent is a standard bone: bones the
 * standard doesn't name stay at rest and carry their children along.
 */
export function retargetRotation(standardRotation, restWorldRotation, parentRestWorldRotation) {
  return multiplyRotations(multiplyRotations(invertRotation(parentRestWorldRotation), standardRotation), restWorldRotation);
}

/**
 * The standard's hips height in an animation, as a rig's: scaled by how tall the rig's hips stand at rest.
 * positionM is the hips' position in the standard animation, in metres.
 */
export function retargetHipsPosition(positionM, rigHipsRestHeightM) {
  const standardHipsRestHeightM = BONES[0].restPositionM[1];
  return [(positionM[0] * rigHipsRestHeightM) / standardHipsRestHeightM, (positionM[1] * rigHipsRestHeightM) / standardHipsRestHeightM, (positionM[2] * rigHipsRestHeightM) / standardHipsRestHeightM];
}

// ---- The standard's files ----

/**
 * Reads a .glb file's bytes: its glTF description, and each accessor's numbers as a typed array (a copy,
 * so the file's bytes can be let go). Enough for the pieces' own files and any plain .glb; it doesn't read
 * compressed or sparse data. Throws SkeletonError "bad_glb" for anything that isn't a .glb.
 */
export function readGlb(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new SkeletonError("bad_glb", "The file isn't a .glb.", "arrayBuffer", "Give the bytes of a binary glTF file, like skeleton.glb.");
  const jsonSizeBytes = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 20, jsonSizeBytes)));
  const binaryStartBytes = 20 + jsonSizeBytes + 8;
  const componentArrays = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const componentCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const viewBytes = (bufferViewIndex) => {
    const bufferView = gltf.bufferViews[bufferViewIndex];
    return arrayBuffer.slice(binaryStartBytes + (bufferView.byteOffset ?? 0), binaryStartBytes + (bufferView.byteOffset ?? 0) + bufferView.byteLength);
  };
  return {
    gltf,
    accessorValues(accessorIndex) {
      const accessor = gltf.accessors[accessorIndex];
      const ArrayKind = componentArrays[accessor.componentType];
      const valueCount = accessor.count * componentCounts[accessor.type];
      const bufferView = gltf.bufferViews[accessor.bufferView];
      const start = binaryStartBytes + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      return new ArrayKind(arrayBuffer.slice(start, start + valueCount * ArrayKind.BYTES_PER_ELEMENT));
    },
    viewBytes,
  };
}

/**
 * The animations in a .glb that follows the standard, such as this piece's skeleton.glb: each one's name,
 * what ANIMATIONS says about it, and its tracks, one per bone and property. A rotation track holds four
 * numbers a frame ([x, y, z, w]), a position track three (metres). An animation the standard doesn't name
 * (a game's own) is read too, as looping false and speedMPerSec 0.
 */
export function readAnimations(arrayBuffer) {
  const { gltf, accessorValues } = readGlb(arrayBuffer);
  return (gltf.animations ?? []).map((animation) => {
    const standard = ANIMATIONS.find((entry) => entry.name === animation.name);
    const tracks = animation.channels
      .filter((channel) => channel.target.path === "rotation" || channel.target.path === "translation")
      .map((channel) => {
        const sampler = animation.samplers[channel.sampler];
        return { boneName: gltf.nodes[channel.target.node].name, property: channel.target.path === "rotation" ? "rotation" : "position", timesSec: accessorValues(sampler.input), values: accessorValues(sampler.output) };
      });
    const durationSec = standard?.durationSec ?? Math.max(0, ...tracks.map((track) => track.timesSec[track.timesSec.length - 1] ?? 0));
    return { name: animation.name, isLooping: standard?.isLooping ?? false, durationSec, speedMPerSec: standard?.speedMPerSec ?? 0, tracks };
  });
}

/** Where this piece's skeleton.glb is, beside this file. */
export const SKELETON_FILE_URL = new URL("./skeleton.glb", import.meta.url).href;
