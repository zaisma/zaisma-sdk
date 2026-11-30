// Party characters: the physics piece's characters as party games play them. A character walks with momentum and
// pushes what's in its way as hard as it's strong; its hands take hold of the nearest thing in reach and carry it, by
// a spring from the hands to the point they took it at, pulling as hard as the character is strong and no harder,
// so several characters on one heavy thing lift what one can't; and it throws. How it all behaves is the feel:
// realistic, cartoony, or floppy. It's a character kind (@zaisma/physics' defineCharacterKind) with the hooks a
// piece built on physics has: the world, its bodies and its queries are the physics piece's.
import { FEEL_NAMES, SYNCED_SETTING_NAMES, tuningOf } from "./feel.js";

const MAXIMUM_BODY_COUNT = 1000;
/** How far below its feet a character feels for ground. */
const GROUND_PROBE_M = 0.12;
/** The steepest ground a character stands on: its normal's rise. */
const MINIMUM_GROUND_NORMAL_Y = 0.55;
/** Steps after walking off an edge in which a jump still counts. */
const COYOTE_TICK_COUNT = 4;
/** How far the hands' spring stretches under a character's full strength: past it the arms give instead of pulling harder. */
const FULL_STRETCH_M = 0.3;
/** The stiffest a hand's spring and its damping may be for what it holds and stay steady at one push a step. */
const STEADY_SPRING_NUMBER = 0.3;
const STEADY_DAMPING_NUMBER = 0.7;
/** How far past its reach a held thing may get before the hands let go. */
const LET_GO_BEYOND_REACH_M = 0.9;
/** How big a hand is: what's this near a wall isn't behind it. */
const HAND_RADIUS_M = 0.18;
/** A character's hands pull this many times the weight it carries with ease: what it carries alone, it lifts briskly. */
const HOLD_FORCE_PER_CARRY_STRENGTH_NUMBER = 1.6;
/** A character pushes what's in its way this many times harder than the weight it carries with ease. */
const PUSH_FORCE_PER_CARRY_STRENGTH_NUMBER = 2;
/** Speed lost in one step to something in the way, past which a character is pushing and no longer just running. */
const RESISTED_ABOVE_M_PER_SEC = 0.05;
const NO_TURN = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

const clampNumber = (given, minimumNumber, maximumNumber) => Math.min(Math.max(given, minimumNumber), maximumNumber);
const wrapAngleRad = (angleRad) => Math.atan2(Math.sin(angleRad), Math.cos(angleRad));
function turned(point, rotation) {
  const { x, y, z } = point;
  const crossX = rotation.y * z - rotation.z * y;
  const crossY = rotation.z * x - rotation.x * z;
  const crossZ = rotation.x * y - rotation.y * x;
  return {
    x: x + 2 * (rotation.w * crossX + rotation.y * crossZ - rotation.z * crossY),
    y: y + 2 * (rotation.w * crossY + rotation.z * crossX - rotation.x * crossZ),
    z: z + 2 * (rotation.w * crossZ + rotation.x * crossY - rotation.y * crossX),
  };
}
const turnedBack = (point, rotation) => turned(point, { x: -rotation.x, y: -rotation.y, z: -rotation.z, w: rotation.w });

const STATE_FIELDS = [
  // The body in its hands, and the one it was refused: a body's number and one more, 0 for none.
  { name: "heldBodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT + 1 },
  ...["anchorX", "anchorY", "anchorZ"].map((name) => ({ name, valueKind: "number", minimumNumber: -32, maximumNumber: 32, stepSizeNumber: 0.0005, toleranceNumber: 0.02 })),
  { name: "hasThrown", valueKind: "boolean" },
  { name: "refusedBodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT + 1 },
];
const INPUT_FIELDS = [
  { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "viewYawRad", valueKind: "angle", idleMode: "hold" },
  { name: "liftPct", valueKind: "number", minimumNumber: 0, maximumNumber: 100, stepSizeNumber: 0.5, defaultValue: 50 },
  { name: "isGrabbing", valueKind: "boolean" },
  { name: "jump", valueKind: "press" },
  { name: "throw", valueKind: "press" },
];

/**
 * The party character kind, for physicsKind(world, { characters }) and createPhysics. settings and hooks are this
 * piece's own (feel, gravityPct, carryStrengthKg, reachM, throwSpeedMPerSec; beforeGrab, grabbed, released), opened
 * by openPiece from this piece's statement; the world's walking speed and jump height are the physics piece's.
 */
export function partyKind({ settings, hooks, ask, tell, statement, defineCharacterKind }) {
  /** A character's party state, beside the fields it shares. */
  const partOf = (character) => (character.party ??= { grab: null, handPositionM: null, loadPct: 0, lastSetVelocity: null, isFallScaled: false });

  /** Sets what a character holds (or null), keeping count of each body's holders: a held body turns less freely. */
  function setGrab(character, grab, tools) {
    const part = partOf(character);
    const earlier = part.grab ? tools.bodies[part.grab.bodyIndex] : null;
    const next = grab && tools.bodies[grab.bodyIndex]?.motionIndex === 0 ? tools.bodies[grab.bodyIndex] : null;
    part.grab = next ? grab : null;
    if (earlier === next) return;
    if (earlier) {
      earlier.holderCount = (earlier.holderCount ?? 1) - 1;
      if (earlier.holderCount === 0) earlier.rigidBody.setAngularDamping(tools.tuning.angularDampingNumber);
    }
    if (next) {
      next.holderCount = (next.holderCount ?? 0) + 1;
      next.rigidBody.setAngularDamping(tools.tuning.heldAngularDampingNumber);
    }
    if (!next) {
      part.handPositionM = null;
      part.loadPct = 0;
    }
  }

  function letGo(character, isThrown, tools) {
    const part = partOf(character);
    if (!part.grab) return;
    const bodyIndex = part.grab.bodyIndex;
    setGrab(character, null, tools);
    tools.kindState.grabChanges.push({ characterId: character.id, bodyIndex, isGrabbed: false, isThrown });
  }

  /** Where a character's hands aim, as a direction: level at liftPct 50, down toward its feet at 0, up at 100. */
  function aimOf(viewYawRad, liftPct) {
    const pitchRad = ((liftPct - 50) / 50) * 0.95;
    const levelNumber = Math.cos(pitchRad);
    return { x: Math.sin(viewYawRad) * levelNumber, y: Math.sin(pitchRad), z: Math.cos(viewYawRad) * levelNumber };
  }

  /** Where a character means its hands to be: out in front, from by its shins to over its head as liftPct goes from 0 to 100. */
  function handsOf(centerM, viewYawRad, liftPct, world) {
    const forwardM = world.character.radiusM + 0.4;
    const heightM = world.character.heightM;
    return { x: centerM.x + Math.sin(viewYawRad) * forwardM, y: centerM.y + (-0.3 + (liftPct / 100) * 0.95) * heightM, z: centerM.z + Math.cos(viewYawRad) * forwardM };
  }

  /** Takes hold of the nearest thing to where a character's hands reach: in front of it, within its reach, and not behind a wall. */
  function tryGrab(character, centerM, input, tools) {
    const { engine, rapierWorld, world, bodies, tuning } = tools;
    const meantM = handsOf(centerM, input.viewYawRad, input.liftPct, world);
    const nearest = rapierWorld.projectPoint(meantM, false, engine.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, character.rigidBody, (collider) => {
      const owner = tools.ownerOf(collider);
      // What it was refused is passed over while its hands stay out: they take the next nearest thing.
      return Boolean(owner) && !owner.isCharacter && !owner.isGround && owner.index !== character.own.refusedBodyIndex && bodies[owner.index]?.motionIndex === 0 && bodies[owner.index].declaration.canBeGrabbed;
    });
    if (!nearest) return;
    const touchM = nearest.point;
    const chestM = { x: centerM.x, y: centerM.y + world.character.heightM * 0.12, z: centerM.z };
    const toTouch = { x: touchM.x - chestM.x, y: touchM.y - chestM.y, z: touchM.z - chestM.z };
    const touchDistanceM = Math.hypot(toTouch.x, toTouch.y, toTouch.z);
    const aheadM = toTouch.x * Math.sin(input.viewYawRad) + toTouch.z * Math.cos(input.viewYawRad);
    if (touchDistanceM > tuning.reachM + world.character.radiusM || aheadM < 0) return;
    // The fixed world between the chest and the thing is a wall in the way.
    if (touchDistanceM > 1e-3) {
      const blocked = rapierWorld.castRay(new engine.Ray(chestM, { x: toTouch.x / touchDistanceM, y: toTouch.y / touchDistanceM, z: toTouch.z / touchDistanceM }), touchDistanceM - HAND_RADIUS_M, true, engine.QueryFilterFlags.EXCLUDE_DYNAMIC | engine.QueryFilterFlags.EXCLUDE_SENSORS);
      if (blocked) return;
    }
    const owner = tools.ownerOf(nearest.collider);
    const body = bodies[owner.index];
    // Asked where the world is run only: said as part of the character, so every game that runs it ahead leaves the thing alone too.
    if (tools.isInCharge && ask("beforeGrab", true, { characterId: character.id, bodyId: body.declaration.id, roomState: tools.roomState?.() ?? null }) === false) {
      character.own.refusedBodyIndex = owner.index;
      return;
    }
    // The point it touched, as the body holds it.
    const bodyPositionM = body.rigidBody.translation();
    const anchorM = turnedBack({ x: touchM.x - bodyPositionM.x, y: touchM.y - bodyPositionM.y, z: touchM.z - bodyPositionM.z }, body.rigidBody.rotation());
    setGrab(character, { bodyIndex: owner.index, anchorM }, tools);
    tools.kindState.grabChanges.push({ characterId: character.id, bodyIndex: owner.index, isGrabbed: true, isThrown: false });
  }

  /**
   * Pulls a held thing toward where the character means its hands, and the character toward the thing, as a spring
   * that gives way past the hands' full pull: so what one character can't lift, several can, their pulls adding up.
   */
  function holdOn(character, centerM, input, tools) {
    const { tuning, tickDurationSec, world } = tools;
    const part = partOf(character);
    const body = tools.bodies[part.grab.bodyIndex];
    if (!body) return void letGo(character, false, tools);
    const bodyPositionM = body.rigidBody.translation();
    const offsetM = turned(part.grab.anchorM, body.rigidBody.rotation());
    const grabbedM = { x: bodyPositionM.x + offsetM.x, y: bodyPositionM.y + offsetM.y, z: bodyPositionM.z + offsetM.z };
    const meantM = handsOf(centerM, input.viewYawRad, input.liftPct, world);
    const stretch = { x: meantM.x - grabbedM.x, y: meantM.y - grabbedM.y, z: meantM.z - grabbedM.z };
    const stretchM = Math.hypot(stretch.x, stretch.y, stretch.z);
    if (stretchM > tuning.reachM + LET_GO_BEYOND_REACH_M) return void letGo(character, false, tools);
    const pulledNumber = Math.min(stretchM / FULL_STRETCH_M, 1);
    part.loadPct = pulledNumber * 100;
    // The hands are drawn as far toward where they're meant as the arms give.
    const drawnNumber = stretchM > FULL_STRETCH_M ? FULL_STRETCH_M / stretchM : 1;
    part.handPositionM = { x: grabbedM.x + stretch.x * drawnNumber, y: grabbedM.y + stretch.y * drawnNumber, z: grabbedM.z + stretch.z * drawnNumber };

    const fullPullNumber = tuning.carryStrengthKg * HOLD_FORCE_PER_CARRY_STRENGTH_NUMBER * tuning.strengthGravityMPerSecPerSec;
    const bodyMassKg = body.declaration.massKg;
    // A light thing gets a softer spring than the hands' own, or a step would throw it past where it's pulled to.
    const stiffnessNumber = Math.min(fullPullNumber / FULL_STRETCH_M, (STEADY_SPRING_NUMBER * bodyMassKg) / 4 / (tickDurationSec * tickDurationSec));
    const pullNumber = Math.min(stiffnessNumber * stretchM, fullPullNumber);
    const sharedMassKg = (tuning.characterMassKg * bodyMassKg) / (tuning.characterMassKg + bodyMassKg);
    const dampingNumber = Math.min((2 * Math.sqrt(stiffnessNumber * sharedMassKg) * tuning.holdDampingPct) / 100, (STEADY_DAMPING_NUMBER * Math.min(bodyMassKg / 4, sharedMassKg)) / tickDurationSec);
    const pointVelocity = body.rigidBody.velocityAtPoint(grabbedM);
    const handVelocity = character.rigidBody.linvel();
    const directionNumber = stretchM > 1e-6 ? pullNumber / stretchM : 0;
    // The push over this step: the spring's pull, less what damps the thing's movement against the hands.
    const push = {
      x: (stretch.x * directionNumber - (pointVelocity.x - handVelocity.x) * dampingNumber) * tickDurationSec,
      y: (stretch.y * directionNumber - (pointVelocity.y - handVelocity.y) * dampingNumber) * tickDurationSec,
      z: (stretch.z * directionNumber - (pointVelocity.z - handVelocity.z) * dampingNumber) * tickDurationSec,
    };
    body.rigidBody.applyImpulseAtPoint(push, grabbedM, true);
    character.rigidBody.applyImpulse({ x: -push.x, y: -push.y, z: -push.z }, true);
  }

  /** One step of a character from its input: where it stands, how it moves, its jump, where it faces and what it holds. */
  function control(character, input, tools) {
    const { engine, rapierWorld, world, bodies, characters, tuning, tickDurationSec } = tools;
    const part = partOf(character);
    const { rigidBody } = character;
    const isAsked = input.moveX !== 0 || input.moveY !== 0 || input.jump || input.isGrabbing || input.throw || part.grab !== null;
    // A character at rest that's asked nothing stays at rest, and costs nothing.
    if (!isAsked && rigidBody.isSleeping()) return;
    const centerM = rigidBody.translation();
    const velocity = rigidBody.linvel();

    const footM = { x: centerM.x, y: centerM.y - tools.characterHalfSegmentM, z: centerM.z };
    const footBall = (tools.kindState.footBall ??= new engine.Ball(world.character.radiusM * 0.92));
    const ground = rapierWorld.castShape(footM, NO_TURN, { x: 0, y: -1, z: 0 }, footBall, 0, GROUND_PROBE_M + world.character.radiusM * 0.08, true, engine.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, rigidBody);
    let groundVelocity = { x: 0, y: 0, z: 0 };
    let isGrounded = false;
    if (ground && ground.normal1.y >= MINIMUM_GROUND_NORMAL_Y && velocity.y <= tuning.jumpSpeedMPerSec * 0.5 + 0.5) {
      isGrounded = true;
      const owner = tools.ownerOf(ground.collider);
      const groundBody = owner && !owner.isCharacter ? bodies[owner.index] : owner ? characters[owner.index] : null;
      // What it stands on carries it along, unless that's the very thing in its hands.
      if (groundBody && groundBody.rigidBody.isDynamic() && !(owner && !owner.isCharacter && part.grab?.bodyIndex === owner.index)) groundVelocity = groundBody.rigidBody.velocityAtPoint({ x: footM.x, y: footM.y - world.character.radiusM, z: footM.z });
    }
    character.isGrounded = isGrounded;
    character.airTickCount = isGrounded ? 0 : Math.min(character.airTickCount + 1, 250);

    // Where the player pushes, in the world: moveY forward along the view, moveX to the view's right.
    const forward = { x: Math.sin(input.viewYawRad), z: Math.cos(input.viewYawRad) };
    let wishX = -forward.z * input.moveX + forward.x * input.moveY;
    let wishZ = forward.x * input.moveX + forward.z * input.moveY;
    const wishNumber = Math.hypot(wishX, wishZ);
    if (wishNumber > 1) {
      wishX /= wishNumber;
      wishZ /= wishNumber;
    }
    const speedMPerSec = tuning.walkSpeedMPerSec * (1 - (tuning.carrySlowdownPct / 100) * (part.loadPct / 100));
    const targetX = wishX * speedMPerSec + groundVelocity.x;
    const targetZ = wishZ * speedMPerSec + groundVelocity.z;
    let nextX = velocity.x;
    let nextZ = velocity.z;
    // In the air with nothing asked, a character keeps the speed it left the ground with.
    if (isGrounded || wishNumber > 0.01) {
      const missingX = targetX - velocity.x;
      const missingZ = targetZ - velocity.z;
      const missingMPerSec = Math.hypot(missingX, missingZ);
      let accelerationMPerSecPerSec = isGrounded ? tuning.groundAccelerationMPerSecPerSec : tuning.airAccelerationMPerSecPerSec;
      // Speed it was given last step and no longer has went into something in its way: it's pushing, and then it
      // pushes as hard as it's strong, however quick it is on its feet.
      const lastSet = part.lastSetVelocity;
      if (lastSet && Math.hypot(lastSet.x - velocity.x, lastSet.z - velocity.z) > RESISTED_ABOVE_M_PER_SEC) {
        accelerationMPerSecPerSec = Math.min(accelerationMPerSecPerSec, (tuning.carryStrengthKg * PUSH_FORCE_PER_CARRY_STRENGTH_NUMBER * tuning.strengthGravityMPerSecPerSec) / tuning.characterMassKg);
      }
      const reachedNumber = missingMPerSec > 0 ? Math.min(1, (accelerationMPerSecPerSec * tickDurationSec) / missingMPerSec) : 0;
      nextX = velocity.x + missingX * reachedNumber;
      nextZ = velocity.z + missingZ * reachedNumber;
    }
    let nextY = velocity.y;
    if (input.jump && character.airTickCount <= COYOTE_TICK_COUNT && velocity.y <= tuning.jumpSpeedMPerSec * 0.5) {
      nextY = tuning.jumpSpeedMPerSec + Math.max(groundVelocity.y, 0);
      character.airTickCount = COYOTE_TICK_COUNT + 1;
      character.isGrounded = false;
    }
    // A change too small to see is left alone, so a character standing still comes to rest and costs nothing.
    if (Math.abs(nextX - velocity.x) > 1e-3 || Math.abs(nextY - velocity.y) > 1e-3 || Math.abs(nextZ - velocity.z) > 1e-3) rigidBody.setLinvel({ x: nextX, y: nextY, z: nextZ }, true);
    part.lastSetVelocity = { x: nextX, z: nextZ };
    // A character falls faster than it rises, by as much as the feel says.
    const isFalling = !character.isGrounded && nextY < -0.1;
    if (isFalling !== part.isFallScaled) {
      part.isFallScaled = isFalling;
      rigidBody.setGravityScale(isFalling ? tuning.fallGravityPct / 100 : 1, false);
    }

    // It faces where it looks while its hands are out, and where it's going otherwise.
    const wantedYawRad = input.isGrabbing || part.grab ? input.viewYawRad : wishNumber > 0.1 ? Math.atan2(wishX, wishZ) : character.facingYawRad;
    const turnRad = wrapAngleRad(wantedYawRad - character.facingYawRad);
    const mostTurnRad = tuning.turnSpeedRadPerSec * tickDurationSec;
    character.facingYawRad = wrapAngleRad(character.facingYawRad + clampNumber(turnRad, -mostTurnRad, mostTurnRad));

    if (part.grab && (!input.isGrabbing || input.throw)) {
      const body = bodies[part.grab.bodyIndex];
      const isThrown = input.throw && Boolean(body);
      if (isThrown) {
        const aim = aimOf(input.viewYawRad, Math.max(input.liftPct, 62));
        // A thing heavier than the character is strong leaves the hands slower.
        const leavingMPerSec = tuning.throwSpeedMPerSec * Math.min(1, (tuning.carryStrengthKg * 1.5) / body.declaration.massKg);
        const pushNumber = body.declaration.massKg * leavingMPerSec;
        body.rigidBody.applyImpulse({ x: aim.x * pushNumber, y: aim.y * pushNumber, z: aim.z * pushNumber }, true);
      }
      letGo(character, isThrown, tools);
      // Hands that just threw hold nothing again until they're let down.
      character.own.hasThrown = isThrown && input.isGrabbing;
    } else if (!input.isGrabbing) {
      character.own.hasThrown = false;
      character.own.refusedBodyIndex = -1;
    } else if (!part.grab && !character.own.hasThrown && !input.throw) tryGrab(character, centerM, input, tools);
    if (part.grab) holdOn(character, centerM, input, tools);
  }

  return defineCharacterKind({
    name: "party",
    bodyKind: "dynamic",
    // A party character pushes with forces this step, so it's stepped before the world's first engine step.
    isSteppedBeforeWorld: true,
    stateFields: STATE_FIELDS,
    inputFields: INPUT_FIELDS,
    settings,
    settingsStatement: statement,
    syncedSettingNames: SYNCED_SETTING_NAMES,
    tuning: (baseTuning, rules) => tuningOf(rules, baseTuning),
    step: control,
    startKindState: () => ({ grabChanges: [], footBall: null }),
    startOwn: () => ({ hasThrown: false, refusedBodyIndex: -1 }),
    readOwn(character) {
      const part = partOf(character);
      return {
        heldBodyNumber: part.grab ? part.grab.bodyIndex + 1 : 0,
        anchorX: part.grab ? part.grab.anchorM.x : 0,
        anchorY: part.grab ? part.grab.anchorM.y : 0,
        anchorZ: part.grab ? part.grab.anchorM.z : 0,
        hasThrown: Boolean(character.own.hasThrown),
        refusedBodyNumber: (character.own.refusedBodyIndex ?? -1) + 1,
      };
    },
    writeOwn(character, fields, tools) {
      character.own.hasThrown = Boolean(fields.hasThrown);
      character.own.refusedBodyIndex = (fields.refusedBodyNumber ?? 0) - 1;
      partOf(character).lastSetVelocity = null;
      const heldBodyIndex = (fields.heldBodyNumber ?? 0) - 1;
      setGrab(character, heldBodyIndex >= 0 ? { bodyIndex: heldBodyIndex, anchorM: { x: fields.anchorX, y: fields.anchorY, z: fields.anchorZ } } : null, tools);
    },
    canRest: (character) => !partOf(character).grab,
    onBodyRemoved(bodyIndex, tools) {
      for (const character of tools.characters) if (character && partOf(character).grab?.bodyIndex === bodyIndex) letGo(character, false, tools);
    },
    onCharacterRemoved(character, tools) {
      letGo(character, false, tools);
    },
    onTuning(tuning, tools) {
      for (const character of tools.characters) {
        if (!character) continue;
        character.collider.setMass(tuning.characterMassKg);
        partOf(character).isFallScaled = false;
        character.rigidBody.setGravityScale(1, true);
      }
      for (const body of tools.bodies) if (body?.holderCount > 0) body.rigidBody.setAngularDamping(tuning.heldAngularDampingNumber);
    },
    afterWorldStep(stepContext) {
      const changes = stepContext.kindState.grabChanges.splice(0);
      // A step run again already happened: no sound, no hook, twice.
      if (stepContext.isReplay) return;
      for (const change of changes) tell(change.isGrabbed ? "grabbed" : "released", { characterId: change.characterId, bodyId: stepContext.bodies[change.bodyIndex]?.declaration.id ?? null, isThrown: change.isThrown });
    },
    /** A body another player holds is drawn in their hands; one this player holds too stays with this player. */
    drawnWith(bodyIndex, ownCharacterId, tools) {
      let holderId;
      for (const character of tools.characters) {
        if (!character || partOf(character).grab?.bodyIndex !== bodyIndex) continue;
        if (character.id === ownCharacterId) return null;
        holderId ??= character.id;
      }
      return holderId;
    },
    /** What a party character's drawing adds: what's in its hands, where its hands are on it, and how hard it pulls. */
    drawnCharacter(view, drawn, { things, simulation }) {
      const heldIndex = (drawn.heldBodyNumber ?? 0) - 1;
      const heldBodyId = heldIndex >= 0 ? (simulation?.bodies[heldIndex]?.declaration.id ?? null) : null;
      // Its hands are on the thing where it took hold, as the thing is drawn: everything on screen is from what's drawn.
      const heldDrawn = heldBodyId === null ? null : things.drawn(heldBodyId);
      const reachM = heldDrawn ? turned({ x: drawn.anchorX, y: drawn.anchorY, z: drawn.anchorZ }, heldDrawn.rotation) : null;
      const character = simulation?.characters[simulation.characterIndexById.get(view.characterId)] ?? null;
      return { ...view, heldBodyId, handPositionM: reachM ? { x: heldDrawn.x + reachM.x, y: heldDrawn.y + reachM.y, z: heldDrawn.z + reachM.z } : null, loadPct: character?.party?.loadPct ?? 0 };
    },
    /** A body's state adds who holds it. */
    calls(calls, { simulationNow }) {
      // Changed in place: the calls carry getters (isReady, isInCharge) a copy would freeze.
      const bodyStateOf = calls.bodyState;
      calls.bodyState = (bodyId) => withHolders(bodyStateOf(bodyId), bodyId, simulationNow());
      return calls;
    },
    /** A party character's state on a game server adds what it holds, and a body's who holds it. */
    serverCalls(calls, { simulation }) {
      const bodyStateOf = calls.bodyState;
      const characterStateOf = calls.characterState;
      calls.bodyState = (bodyId) => withHolders(bodyStateOf(bodyId), bodyId, simulation);
      calls.characterState = (characterId) => {
        const state = characterStateOf(characterId);
        if (!state) return null;
        const heldIndex = (state.own.heldBodyNumber ?? 0) - 1;
        return { ...state, heldBodyId: heldIndex >= 0 ? (simulation.bodies[heldIndex]?.declaration.id ?? null) : null };
      };
      return calls;
    },
  });
}

/** A body's state with the characters holding it. */
function withHolders(state, bodyId, simulation) {
  if (!state || !simulation) return state;
  const bodyIndex = simulation.bodyIndexById.get(bodyId);
  return { ...state, holderCharacterIds: simulation.characters.filter((character) => character?.party?.grab?.bodyIndex === bodyIndex).map((character) => character.id) };
}

export { FEEL_NAMES };
