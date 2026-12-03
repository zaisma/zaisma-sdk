// @zaisma/character, in a player's game: the character's movement and abilities on the online core (or alone), drawn
// on the default body or a game's own, with a camera that turns freely, locks over the shoulder and zooms into first
// person, and controls for every device through the input piece. Everything a game would change is a setting or a
// hook: never edit the piece's files. MIT licensed.
import * as THREE from "three";
import { camelName, openPiece } from "../piece/index.js";
import { charactersKind, defineShape } from "../net/index.js";
import { DEFAULT_HAIR_PART_URL, createBody, EYES_NAMES, MOUTH_NAMES, eyesSettings } from "../body/index.js";
import { ABILITY_SLOT_COUNT, castOf, colorOf, defineCharacter, defineLevel, hitChanges, hitTouches, lookFields, statementPart } from "./define.js";
import { refuse, refuseUnknown } from "./level.js";

export { ABILITY_SLOT_COUNT, castOf, colorOf, defineCharacter, defineLevel, hitTouches, lookFields };
export { PieceError } from "../piece/index.js";

const VIEW_SETTING_NAMES = new Set(["first_person_enabled", "shoulder_lock_mode"]);
const VIEW_HOOK_NAMES = new Set(["hit_taken", "hit_landed", "model_made"]);
const VIEW_ARGUMENTS = ["definition", "characters", "net", "scene", "camera", "input", "settings", "hooks", "makeModel"];
const STRIKE_ANIMATION_NAME = "zaisma_strike";

function checkDefinition(definition) {
  if (!definition?.isCharacterDefinition) refuse("bad_argument", "That isn't a character's definition.", "definition", "Give what defineCharacter answered.");
}

// ---- The online core's characters ----

const kinds = new WeakMap();
/**
 * The definition as the online core's characters, for net.use: every player's own character moves at once from its
 * input, everyone else's are drawn smoothly, and whoever is in charge has the last word. The same definition makes the
 * same kind on the game server (server.js). Answers the same kind for the same definition.
 */
export function characterKind(definition) {
  checkDefinition(definition);
  if (!kinds.has(definition)) {
    kinds.set(definition, charactersKind({
      name: definition.name,
      stateFields: definition.stateFields,
      inputFields: definition.inputFields,
      step: definition.step,
      startState: definition.startState,
    }));
  }
  return kinds.get(definition);
}

// ---- Alone: the same calls with no room ----

/**
 * Characters with no room: a game played alone, a practice yard, a menu's backdrop. The same calls as
 * net.use(characterKind(definition)) answers, all of them this game's to change, and update() in place of net.update().
 */
export function createSoloCharacters(definition, soloOptions = {}) {
  checkDefinition(definition);
  refuseUnknown(soloOptions, ["playerId", "ticksPerSec"], "soloOptions");
  const playerId = soloOptions.playerId ?? "player";
  const ticksPerSec = soloOptions.ticksPerSec ?? 30;
  if (!Number.isInteger(ticksPerSec) || ticksPerSec < 1 || ticksPerSec > 60) refuse("bad_argument", `ticksPerSec is ${ticksPerSec}.`, "ticksPerSec", "Give a whole number of steps a second from 1 to 60.");
  const tickDurationSec = 1 / ticksPerSec;
  const stateShape = defineShape(definition.stateFields, { what: "stateFields", isPressAllowed: false });
  const inputShape = defineShape(definition.inputFields, { what: "inputFields", isPressAllowed: true });
  const pressNames = definition.inputFields.filter((field) => field.valueKind === "press").map((field) => field.name);
  const entities = new Map();
  const listeners = { added: new Set(), removed: new Set() };
  let tickIndex = -1;
  let carriedSec = 0;
  let lastNowMs = null;

  function add(characterId, addOptions = {}) {
    refuseUnknown(addOptions, ["state"], "addOptions");
    if (typeof characterId !== "string" || characterId.length === 0 || entities.has(characterId)) return false;
    const state = stateShape.onSteps({ ...stateShape.defaults(), ...definition.startState(characterId), ...(addOptions.state ?? {}) });
    entities.set(characterId, { state, previousState: state, input: inputShape.defaults(), pressed: new Set() });
    for (const listener of listeners.added) listener(characterId);
    return true;
  }

  const entityOrRefuse = (characterId) => entities.get(characterId) ?? refuse("unknown_id", `There's no character ${characterId}.`, "characterId", "Use an id from ids().");

  function runTick() {
    tickIndex += 1;
    for (const [characterId, entity] of entities) {
      const input = { ...entity.input };
      for (const pressName of pressNames) input[pressName] = entity.pressed.has(pressName);
      entity.pressed.clear();
      const stepped = definition.step(entity.state, input, { characterId, tickDurationSec, tickIndex, isReplay: false }) ?? entity.state;
      entity.previousState = entity.state;
      entity.state = stateShape.onSteps(stepped);
    }
  }

  const solo = {
    ownCharacterId: playerId,
    myPlayerId: playerId,
    ticksPerSec,
    tickDurationSec,
    get tickIndex() {
      return tickIndex < 0 ? null : tickIndex;
    },
    ids: () => [...entities.keys()],
    has: (characterId) => entities.has(characterId),
    entityKindName: (characterId) => (entities.has(characterId) ? "character" : null),
    controllerPlayerId: (characterId) => (characterId === playerId && entities.has(characterId) ? playerId : null),
    state: (characterId) => entities.get(characterId)?.state ?? null,
    drawn(characterId) {
      const entity = entities.get(characterId);
      if (!entity) return null;
      return stateShape.blend(entity.previousState, entity.state, Math.min(1, carriedSec / tickDurationSec));
    },
    drawnTickNumber: (characterId) => (entities.has(characterId) ? tickIndex - 1 + Math.min(1, carriedSec / tickDurationSec) : null),
    isSimulated: (characterId) => entities.has(characterId),
    isInCharge: (characterId) => entities.has(characterId),
    add,
    remove(characterId) {
      if (!entities.delete(characterId)) return false;
      for (const listener of listeners.removed) listener(characterId);
      return true;
    },
    set(characterId, changes, setOptions = {}) {
      refuseUnknown(setOptions, ["isTeleport"], "setOptions");
      const entity = entityOrRefuse(characterId);
      entity.state = stateShape.onSteps({ ...entity.state, ...changes });
      if (setOptions.isTeleport ?? true) entity.previousState = entity.state;
      return true;
    },
    setInput(input, setOptions = {}) {
      refuseUnknown(setOptions, ["characterId"], "setOptions");
      const entity = entities.get(setOptions.characterId ?? playerId);
      if (!entity) return false;
      for (const [fieldName, fieldValue] of Object.entries(input ?? {})) {
        if (!definition.inputFields.some((field) => field.name === fieldName)) refuse("bad_value", `The input has no field ${fieldName}.`, fieldName, `Use: ${definition.inputFields.map((field) => field.name).join(", ")}.`);
        if (pressNames.includes(fieldName)) {
          if (fieldValue) entity.pressed.add(fieldName);
        } else entity.input[fieldName] = fieldValue;
      }
      entity.input = inputShape.settle(entity.input);
      return true;
    },
    on(eventName, listener) {
      if (!listeners[eventName]) refuse("bad_argument", `There's no event ${eventName}.`, "eventName", "Use \"added\" or \"removed\".");
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
    /** Call every frame in place of net.update(): runs the fixed steps that are due. nowMs defaults to performance.now(). */
    update(nowMs = performance.now()) {
      if (lastNowMs === null) lastNowMs = nowMs;
      carriedSec += Math.min(0.25, Math.max(0, (nowMs - lastNowMs) / 1000));
      lastNowMs = nowMs;
      while (carriedSec >= tickDurationSec) {
        carriedSec -= tickDurationSec;
        runTick();
      }
    },
    /** Runs exactly one fixed step now, whatever the clock: for tests and replays. */
    step: runTick,
  };
  add(playerId);
  return solo;
}

// ---- Controls: the actions a character's player presses ----

/**
 * The input piece's actions a character uses, bound for every device, to spread into createInput's actions: jump,
 * shoulderLock, zoomIn, zoomOut, and one for each ability slot the definition uses, its touch button named after
 * the ability. Change any of them the way the input piece changes any binding.
 */
export function characterActions(definition) {
  checkDefinition(definition);
  const slotBindings = [
    { mouseButtons: ["left"], gamepadButtons: ["right_trigger"], keys: [] },
    { keys: ["KeyE", "Digit1"], gamepadButtons: ["face_left"] },
    { keys: ["KeyR", "Digit2"], gamepadButtons: ["face_top"] },
    { keys: ["KeyF", "Digit3"], gamepadButtons: ["right_shoulder"] },
    { keys: ["KeyQ", "Digit4"], gamepadButtons: ["face_right"] },
    { keys: ["KeyG", "Digit5"], gamepadButtons: ["left_trigger"] },
  ];
  const actions = {
    jump: { keys: ["Space"], gamepadButtons: ["face_bottom"], touchLabel: "Jump" },
  };
  for (let slotNumber = 1; slotNumber <= ABILITY_SLOT_COUNT; slotNumber += 1) {
    const ability = definition.internals.abilityBySlot.get(slotNumber);
    if (ability) actions[`ability${slotNumber}`] = { ...slotBindings[slotNumber - 1], touchLabel: ability.touchLabel };
  }
  actions.shoulderLock = { keys: ["ShiftLeft"], gamepadButtons: ["right_stick_press"], touchLabel: null };
  actions.zoomIn = { mouseButtons: ["wheel_up"], keys: ["KeyI"], gamepadButtons: ["dpad_up"], touchLabel: null };
  actions.zoomOut = { mouseButtons: ["wheel_down"], keys: ["KeyO"], gamepadButtons: ["dpad_down"], touchLabel: null };
  return actions;
}

// ---- The camera ----

const CAMERA_HOOK_NAMES = new Set();
const CAMERA_ARGUMENTS = ["camera", "level", "settings"];

// Where the player looks, kept over a version update's reload (the game reloads under them, mid-match), and only over that.
const KEPT_VIEW_KEY = "zaisma-character:view";
let keptViewState = null;
globalThis.addEventListener?.("pagehide", () => {
  try {
    if (keptViewState) sessionStorage.setItem(KEPT_VIEW_KEY, JSON.stringify({ yawRad: keptViewState.yawRad, pitchRad: keptViewState.pitchRad, distanceM: keptViewState.wantedDistanceM }));
  } catch {
    // No storage: the view starts over.
  }
});
function takeKeptView() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT_VIEW_KEY) ?? "null");
    sessionStorage.removeItem(KEPT_VIEW_KEY);
    return globalThis.Zaisma?.page?.reloadReason === "version_update" && [kept?.yawRad, kept?.pitchRad, kept?.distanceM].every(Number.isFinite) ? kept : null;
  } catch {
    return null;
  }
}

/**
 * The character's camera: it orbits the character as the player turns it, zooms with the wheel, comes in front of
 * walls, locks over the shoulder for fighting and aiming, and at its nearest becomes the character's own eyes. Its
 * yawRad is where the player looks: what a character's input takes as viewYawRad.
 */
export function createCharacterCamera(given = {}) {
  refuseUnknown(given, CAMERA_ARGUMENTS, "createCharacterCamera");
  const { settings } = openPiece(statementPart((name) => name.startsWith("camera_"), (name) => CAMERA_HOOK_NAMES.has(name)), { settings: given.settings });
  const camera = given.camera ?? null;
  if (camera !== null && !(camera instanceof THREE.PerspectiveCamera)) refuse("bad_argument", "camera isn't a three.js PerspectiveCamera.", "camera", "Give the PerspectiveCamera the game draws with, or leave it out to read where the camera should be.");
  const level = given.level ?? null;
  const toRad = Math.PI / 180;
  const keptView = takeKeptView();
  const state = {
    yawRad: keptView?.yawRad ?? 0,
    pitchRad: keptView?.pitchRad ?? -0.25,
    wantedDistanceM: keptView?.distanceM ?? settings.get("cameraDistanceM"),
    distanceM: settings.get("cameraDistanceM"),
    shoulderShare: 0,
    isShoulderLocked: false,
  };
  const position = new THREE.Vector3();
  const lookingAt = new THREE.Vector3();
  const clampDistance = (distanceM) => Math.min(settings.get("cameraMaximumDistanceM"), Math.max(settings.get("cameraMinimumDistanceM"), distanceM));
  state.wantedDistanceM = clampDistance(state.wantedDistanceM);
  state.distanceM = state.wantedDistanceM;
  // Read as the page goes: the camera a game replaced earlier no longer writes over the newest one's.
  keptViewState = state;

  const characterCamera = {
    settings,
    /** Where the player looks about Y, radians: a character's viewYawRad. */
    get yawRad() {
      return state.yawRad;
    },
    set yawRad(yawRad) {
      state.yawRad = yawRad;
    },
    /** How far up the camera looks, radians: below 0 looks down. */
    get pitchRad() {
      return state.pitchRad;
    },
    set pitchRad(pitchRad) {
      state.pitchRad = Math.max(settings.get("cameraMinimumPitchDeg") * toRad, Math.min(settings.get("cameraMaximumPitchDeg") * toRad, pitchRad));
    },
    /** How far the player has zoomed out, metres. */
    get distanceM() {
      return state.wantedDistanceM;
    },
    set distanceM(distanceM) {
      state.wantedDistanceM = clampDistance(distanceM);
    },
    /** Whether the camera is at its nearest: the character's own eyes. */
    get isAtNearest() {
      return state.wantedDistanceM <= settings.get("cameraMinimumDistanceM") + 1e-6;
    },
    get isShoulderLocked() {
      return state.isShoulderLocked;
    },
    set isShoulderLocked(isLocked) {
      state.isShoulderLocked = Boolean(isLocked);
    },
    /** Where the camera is and what it looks at, after the last update. */
    position,
    lookingAt,
    /** Turns the view: x to the right and y up, radians, as the input piece's lookRad gives them. */
    turn(lookRad) {
      state.yawRad -= lookRad.x;
      characterCamera.pitchRad = state.pitchRad + lookRad.y;
    },
    zoom(stepCount) {
      characterCamera.distanceM = state.wantedDistanceM + stepCount * settings.get("cameraZoomStepM");
    },
    /**
     * Places the camera for a frame: focusM is the character's feet as drawn; isEyes puts it at the character's
     * own eyes. Answers nothing; position and lookingAt say where it went, and the three.js camera given moves there.
     */
    update(deltaSec, focusM, isEyes = false) {
      const followShareNumber = 1 - Math.exp(-deltaSec * 14);
      state.distanceM += (state.wantedDistanceM - state.distanceM) * followShareNumber;
      state.shoulderShare += ((state.isShoulderLocked && !isEyes ? 1 : 0) - state.shoulderShare) * (1 - Math.exp(-deltaSec * 12));
      const forwardX = Math.sin(state.yawRad) * Math.cos(state.pitchRad);
      const forwardY = Math.sin(state.pitchRad);
      const forwardZ = Math.cos(state.yawRad) * Math.cos(state.pitchRad);
      const rightX = -Math.cos(state.yawRad), rightZ = Math.sin(state.yawRad);
      const shoulderM = settings.get("cameraShoulderOffsetM") * state.shoulderShare;
      const pivot = { x: focusM.x + rightX * shoulderM, y: focusM.y + settings.get("cameraHeightM"), z: focusM.z + rightZ * shoulderM };
      let distanceM = isEyes ? 0 : state.distanceM;
      if (distanceM > 0 && level && settings.get("cameraCollisionEnabled")) {
        const hit = level.raycast(pivot, { x: -forwardX, y: -forwardY, z: -forwardZ }, distanceM + 0.25);
        if (hit) distanceM = Math.max(0.1, Math.min(distanceM, hit.distanceM - 0.25));
      }
      position.set(pivot.x - forwardX * distanceM, pivot.y - forwardY * distanceM, pivot.z - forwardZ * distanceM);
      lookingAt.set(position.x + forwardX, position.y + forwardY, position.z + forwardZ);
      if (camera) {
        camera.position.copy(position);
        camera.lookAt(lookingAt);
        const fieldOfViewDeg = settings.get("cameraFieldOfViewDeg");
        if (camera.fov !== fieldOfViewDeg) {
          camera.fov = fieldOfViewDeg;
          camera.updateProjectionMatrix();
        }
      }
    },
  };
  settings.onChange(() => {
    state.wantedDistanceM = clampDistance(state.wantedDistanceM);
  });
  return characterCamera;
}

// ---- The fallback strike, for an ability with no animation of the game's own ----

/** A quick punch on the standard skeleton, from the model's own idle pose: the right arm out, the chest turned behind it. */
function strikeClip(model) {
  const idle = model.clips.idle;
  const bonePose = new Map();
  if (idle) {
    for (const track of idle.tracks) {
      const [boneName, propertyName] = track.name.split(".");
      if (propertyName !== "quaternion") continue;
      bonePose.set(boneName, new THREE.Quaternion(track.values[0], track.values[1], track.values[2], track.values[3]));
    }
  }
  const boneNames = Object.keys(model.bones);
  const nameOf = (standardName) => model.bones[standardName]?.name ?? standardName;
  const turn = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const times = [0, 0.35, 0.55, 1];
  const tracks = [];
  for (const standardName of boneNames) {
    const boneName = nameOf(standardName);
    const base = bonePose.get(boneName) ?? model.bones[standardName].quaternion.clone();
    let poses = [base, base, base, base];
    if (standardName === "right_upper_arm") {
      const drawn = turn(0, 0.4, -1.1).multiply(base.clone());
      const out = turn(0, Math.PI / 2, 0.05);
      poses = [base, drawn, out, base];
    } else if (standardName === "right_lower_arm") {
      const bent = turn(0, 1.6, 0).multiply(base.clone());
      poses = [base, bent, new THREE.Quaternion(), base];
    } else if (standardName === "chest") {
      poses = [base, turn(0, 0.45, 0).multiply(base.clone()), turn(0, -0.35, 0).multiply(base.clone()), base];
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, poses.flatMap((pose) => [pose.x, pose.y, pose.z, pose.w])));
  }
  return new THREE.AnimationClip(STRIKE_ANIMATION_NAME, 1, tracks);
}

// ---- The view: every character drawn, the player's own moved by their controls ----

/**
 * Draws every character and moves the player's own: their controls become its input, its camera follows it, each
 * character stands on a model (the default body in its look, or the game's own from makeModel) that walks, jumps and
 * swings as its state says, and with no game server, hits on this game's own characters are judged here.
 */
export function createCharacterView(given = {}) {
  refuseUnknown(given, VIEW_ARGUMENTS, "createCharacterView");
  const { definition, characters, net = null, scene, input = null, makeModel = null } = given;
  checkDefinition(definition);
  if (!characters || typeof characters.drawn !== "function") refuse("bad_argument", "characters isn't the online core's characters.", "characters", "Give net.use(characterKind(definition)), or createSoloCharacters(definition).");
  if (!(scene instanceof THREE.Object3D)) refuse("bad_argument", "scene isn't a three.js scene.", "scene", "Give the scene the characters are drawn in.");
  if (makeModel !== null && typeof makeModel !== "function") refuse("bad_argument", "makeModel isn't a function.", "makeModel", "Give makeModel(characterId, look): a promise of createBody's answer or bindCharacter's, or leave it out for the default body.");
  const viewStatement = statementPart((name) => VIEW_SETTING_NAMES.has(name), (name) => VIEW_HOOK_NAMES.has(name));
  const viewSettingNames = new Set(viewStatement.settings.map((setting) => camelName(setting.name)));
  const cameraSettingNames = new Set(statementPart((name) => name.startsWith("camera_"), () => false).settings.map((setting) => camelName(setting.name)));
  refuseUnknown(given.settings, [...viewSettingNames, ...cameraSettingNames], "settings");
  const { settings, hooks, tell } = openPiece(viewStatement, { settings: Object.fromEntries(Object.entries(given.settings ?? {}).filter(([settingName]) => viewSettingNames.has(settingName))), hooks: given.hooks });
  const cameraSettings = Object.fromEntries(Object.entries(given.settings ?? {}).filter(([settingName]) => cameraSettingNames.has(settingName)));
  const characterCamera = createCharacterCamera({ camera: given.camera ?? null, level: definition.level, settings: cameraSettings });
  const tickDurationSec = net?.tickDurationSec ?? characters.tickDurationSec ?? 1 / 30;
  const ownCharacterId = characters.ownCharacterId;
  const models = new Map();
  const tracked = new Map();
  const judged = new Map();
  let isShoulderHeld = false;
  let isShoulderToggled = false;
  let isDisposed = false;
  let lastMouseLookMode = null;

  const hasAction = (actionName) => input?.actionNames.includes(actionName);

  function lookOf(state) {
    return {
      skinColor: colorOf(state.skinColorNumber),
      hairColor: colorOf(state.hairColorNumber),
      eyeColor: colorOf(state.eyeColorNumber),
      eyesNumber: state.eyesNumber,
      mouthNumber: state.mouthNumber,
      hairNumber: state.hairNumber,
      outfitNumber: state.outfitNumber,
      bodyBaseNumber: state.bodyBaseNumber,
    };
  }

  /** A look as the default body's settings: the eyes set and mouth by their places in the body's lists, from 1; no eyes for a bare face. */
  function bodySettingsOf(look) {
    const eyesName = EYES_NAMES[Math.min(look.eyesNumber, EYES_NAMES.length) - 1];
    return {
      skinColor: look.skinColor,
      hairColor: look.hairColor,
      eyeColor: look.eyeColor,
      faceName: eyesName ? "eyes_and_mouth" : "none",
      ...(eyesName ? eyesSettings(eyesName) : {}),
      mouthName: MOUTH_NAMES[Math.max(1, Math.min(look.mouthNumber, MOUTH_NAMES.length)) - 1],
    };
  }

  async function defaultModel(characterId, look) {
    return createBody({
      settings: bodySettingsOf(look),
      hairPartUrl: look.hairNumber > 0 ? DEFAULT_HAIR_PART_URL : null,
    });
  }

  function ensureModel(characterId, state) {
    if (models.has(characterId)) return models.get(characterId);
    const entry = { model: null, lookKey: null, castKey: null, isCastPlaying: false, flashSec: 0 };
    models.set(characterId, entry);
    const look = lookOf(state);
    Promise.resolve((makeModel ?? defaultModel)(characterId, look)).then((model) => {
      if (isDisposed || models.get(characterId) !== entry) {
        model?.dispose?.();
        return;
      }
      if (!model?.object || typeof model.playMovement !== "function") refuse("bad_model", "makeModel answered something that isn't a model.", "makeModel", "Answer createBody's answer or bindCharacter's.");
      entry.model = model;
      entry.lookKey = JSON.stringify(look);
      if (!model.clips[STRIKE_ANIMATION_NAME]) model.addAnimation(strikeClip(model), { isLooping: false });
      scene.add(model.object);
      tell("modelMade", { characterId, model });
    });
    return entry;
  }

  function dressDefault(entry, state) {
    const look = lookOf(state);
    const lookKey = JSON.stringify(look);
    if (entry.lookKey === lookKey || makeModel) return;
    entry.lookKey = lookKey;
    const model = entry.model;
    if (!model.settings) return;
    model.settings.set(bodySettingsOf(look));
    model.setHair?.(look.hairNumber > 0 ? DEFAULT_HAIR_PART_URL : null);
  }

  function removeModel(characterId) {
    const entry = models.get(characterId);
    models.delete(characterId);
    tracked.delete(characterId);
    judged.delete(characterId);
    if (entry?.model) {
      scene.remove(entry.model.object);
      entry.model.dispose?.();
    }
  }

  /** A new cast shows as its ability's number coming on, or its count starting again. */
  function castSerialOf(characterId, state) {
    const record = tracked.get(characterId) ?? { castAbilityNumber: 0, castTickCount: 0, castSerial: 0, hitTakenCount: null };
    if (state.castAbilityNumber > 0 && (record.castAbilityNumber !== state.castAbilityNumber || state.castTickCount < record.castTickCount)) record.castSerial += 1;
    record.castAbilityNumber = state.castAbilityNumber;
    record.castTickCount = state.castTickCount;
    tracked.set(characterId, record);
    return record;
  }

  function readControls(deltaSec) {
    if (!input) return;
    const mode = settings.get("shoulderLockMode");
    if (hasAction("shoulderLock")) {
      if (mode === "toggle" && input.wasPressed("shoulderLock")) isShoulderToggled = !isShoulderToggled;
      isShoulderHeld = input.isHeld("shoulderLock");
    }
    const isEyes = settings.get("firstPersonEnabled") && characterCamera.isAtNearest;
    characterCamera.isShoulderLocked = mode === "always" || (mode === "toggle" && isShoulderToggled) || (mode === "hold" && isShoulderHeld);
    // A free camera turns while the right button is held; locked over the shoulder or through the eyes, the mouse turns it.
    const mouseLookMode = characterCamera.isShoulderLocked || isEyes ? "pointer_lock" : "hold_button";
    if (mouseLookMode !== lastMouseLookMode) {
      input.settings.set(mouseLookMode === "hold_button" ? { mouseLookMode, mouseLookButton: "right" } : { mouseLookMode });
      if (mouseLookMode === "hold_button" && typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock?.();
      lastMouseLookMode = mouseLookMode;
    }
    characterCamera.turn(input.lookRad);
    if (hasAction("zoomIn") && input.wasPressed("zoomIn")) characterCamera.zoom(-1);
    if (hasAction("zoomOut") && input.wasPressed("zoomOut")) characterCamera.zoom(1);
    const characterInput = {
      moveX: input.move.x,
      moveY: input.move.y,
      viewYawRad: characterCamera.yawRad,
      isFacingView: characterCamera.isShoulderLocked || isEyes,
      isSprinting: hasAction("sprint") ? input.isHeld("sprint") : false,
      jump: hasAction("jump") ? input.wasPressed("jump") : false,
    };
    for (let slotNumber = 1; slotNumber <= ABILITY_SLOT_COUNT; slotNumber += 1) {
      if (hasAction(`ability${slotNumber}`)) characterInput[`isAbilitySlot${slotNumber}Pressed`] = input.wasPressed(`ability${slotNumber}`);
    }
    characters.setInput(characterInput);
  }

  /** With no game server, a hit on a character this game is the word on is judged here, by what this game sees. */
  function judgeHits(drawnById) {
    for (const [attackerId, attackerState] of drawnById) {
      const cast = castOf(definition, attackerState, tickDurationSec);
      if (!cast?.isHitWindowOpen) continue;
      const castSerial = tracked.get(attackerId)?.castSerial ?? 0;
      const record = judged.get(attackerId);
      if (!record || record.castSerial !== castSerial) judged.set(attackerId, { castSerial, hitIds: new Set(), landedIds: new Set() });
      const { hitIds, landedIds } = judged.get(attackerId);
      for (const [targetId, targetDrawn] of drawnById) {
        if (targetId === attackerId) continue;
        const isTargetHere = characters.isInCharge(targetId);
        const targetState = isTargetHere ? characters.state(targetId) : targetDrawn;
        if (!targetState || targetState.healthPointCount <= 0) continue;
        if (!hitTouches(definition, cast.ability, attackerState, targetState)) continue;
        if (attackerId === ownCharacterId && !landedIds.has(targetId)) {
          landedIds.add(targetId);
          tell("hitLanded", { attackerId, targetId, abilityName: cast.ability.name });
        }
        if (!isTargetHere || hitIds.has(targetId) || hitIds.size >= cast.ability.hit.maximumTargetCount) continue;
        hitIds.add(targetId);
        const changes = hitChanges(definition, cast.ability, attackerId, targetId, attackerState, targetState, tickDurationSec, null);
        if (changes) characters.set(targetId, changes, { isTeleport: false });
      }
    }
  }

  function draw(deltaSec, drawnById) {
    for (const [characterId, state] of drawnById) {
      const entry = ensureModel(characterId, state);
      const record = castSerialOf(characterId, state);
      if (record.hitTakenCount !== null && record.hitTakenCount !== state.hitTakenCount) {
        entry.flashSec = 0.12;
        tell("hitTaken", { characterId, healthPointCount: state.healthPointCount });
      }
      record.hitTakenCount = state.hitTakenCount;
      const model = entry.model;
      if (!model) continue;
      dressDefault(entry, state);
      model.object.position.set(state.x, state.y, state.z);
      model.object.rotation.y = state.facingYawRad;
      const cast = castOf(definition, state, tickDurationSec);
      if (cast) {
        const castKey = `${state.castAbilityNumber}:${record.castSerial}`;
        if (entry.castKey !== castKey) {
          entry.castKey = castKey;
          const ability = cast.ability;
          const totalSec = Math.max(0.05, ability.windupDurationSec + ability.activeDurationSec + ability.recoveryDurationSec);
          const animationName = ability.animationName && model.clips[ability.animationName] ? ability.animationName : STRIKE_ANIMATION_NAME;
          const clipSec = model.clips[animationName].duration || 1;
          model.playAnimation(animationName, { isRestarting: true, crossFadeDurationSec: 0.06, speedPct: animationName === STRIKE_ANIMATION_NAME ? (clipSec / totalSec) * 100 : 100 });
          entry.isCastPlaying = true;
        }
      } else {
        entry.castKey = null;
        model.playMovement(
          { speedMPerSec: Math.hypot(state.velocityXMPerSec, state.velocityZMPerSec), isOnGround: state.isOnGround, riseSpeedMPerSec: state.velocityYMPerSec },
          entry.isCastPlaying ? { crossFadeDurationSec: 0.12 } : undefined,
        );
        entry.isCastPlaying = false;
      }
      model.update(deltaSec);
      if (entry.flashSec > 0 || entry.wasFlashing) {
        entry.flashSec = Math.max(0, entry.flashSec - deltaSec);
        const flashShareNumber = entry.flashSec > 0 ? 0.6 : 0;
        model.object.traverse((part) => {
          for (const material of [part.material].flat()) if (material?.emissive) material.emissive.setScalar(flashShareNumber);
        });
        entry.wasFlashing = entry.flashSec > 0;
      }
    }
    for (const characterId of [...models.keys()]) if (!drawnById.has(characterId)) removeModel(characterId);
  }

  const view = {
    settings,
    hooks,
    /** The camera: its yawRad, pitchRad and distanceM, its own settings (camera_…), and where it is. */
    camera: characterCamera,
    ownCharacterId,
    /** A character's model once it's made (the body, or the game's own), or null. */
    modelOf: (characterId) => models.get(characterId)?.model ?? null,
    /**
     * Call every frame: reads the player's controls into their character's input, runs the fixed steps that are due
     * (net.update(), or the solo characters' own), judges hits here when nobody else does, then draws every character
     * and places the camera.
     */
    update(deltaSec, nowMs) {
      if (isDisposed) return;
      readControls(deltaSec);
      (net ?? characters).update?.(nowMs);
      const drawnById = new Map();
      for (const characterId of characters.ids()) {
        const state = characters.drawn(characterId);
        if (state) drawnById.set(characterId, state);
      }
      judgeHits(drawnById);
      draw(deltaSec, drawnById);
      const own = drawnById.get(ownCharacterId);
      if (own) {
        const isEyes = settings.get("firstPersonEnabled") && characterCamera.isAtNearest;
        characterCamera.update(deltaSec, own, isEyes);
        const ownModel = models.get(ownCharacterId)?.model;
        if (ownModel) ownModel.object.visible = !isEyes;
      }
    },
    /** Takes every model out of the scene and frees them. The characters and the room stay. */
    dispose() {
      isDisposed = true;
      for (const characterId of [...models.keys()]) removeModel(characterId);
    },
  };
  return view;
}

/** Dresses a character this game is the word on (its own on the relay, any alone): a look's colours and numbers into its state. */
export function dressCharacter(characters, characterId, look) {
  return characters.set(characterId, lookFields(look), { isTeleport: false });
}
