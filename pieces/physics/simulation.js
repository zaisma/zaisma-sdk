// The simulation: one physics world, stepped a fixed step at a time. It holds the world's bodies, the characters
// that walk, jump and push in it, and the hands that carry: a character holds a body by a spring from its hands to
// the point it grabbed, pulling as hard as the character is strong and no harder, so several characters on one
// heavy thing lift what one can't. Everything a step depends on is in what readBody and readCharacter answer, so any side can be put where
// another says it is and carry on from there: a player's game from the game server's word, a game server from its
// room's saved state. The same code steps in a player's game, on a game server and in a game played alone.

/** Numbers readBody writes for one body: its place, its rotation, how fast it moves and how fast it turns. */
export const BODY_NUMBER_COUNT = 13;
/**
 * Numbers readCharacter writes for one character: its place and speed (6), where it faces, whether it stands, the
 * steps since it last stood, the body it holds (-1 for none) and where on it (3), whether its hands just threw
 * and must be let down before they hold again, and the body it was refused (-1 for none) while its hands stay out.
 */
export const CHARACTER_NUMBER_COUNT = 15;
/** What a character does with no input. */
export const IDLE_INPUT = Object.freeze({ moveX: 0, moveY: 0, viewYawRad: 0, liftPct: 50, isGrabbing: false, jump: false, throw: false });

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
/** A hit slower than this isn't told. */
const MINIMUM_TOLD_HIT_SPEED_M_PER_SEC = 1.2;

const clampNumber = (given, minimumNumber, maximumNumber) => Math.min(Math.max(given, minimumNumber), maximumNumber);
/** An angle in radians, wrapped into -PI up to PI. */
export function wrapAngleRad(angleRad) {
  const turnRad = Math.PI * 2;
  return ((((angleRad + Math.PI) % turnRad) + turnRad) % turnRad) - Math.PI;
}

/** A point turned by a rotation. */
export function turned(point, rotation) {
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

/** How many steps a touch is remembered for: a pushed body leaves its pusher for a moment at every shove. */
const TOUCH_MEMORY_STEP_COUNT = 15;

/**
 * Makes a simulation of a world (definePhysicsWorld's answer) on the engine, stepped tickDurationSec at a time and
 * behaving as tuning says (tuningOf's answer). Bodies and characters are known by an index from 0, which is what
 * the wire carries; ids are for the game. simulationOptions.canGrab(characterIndex, bodyIndex), when given, is asked
 * before each grab.
 */
export function createSimulation(engine, world, tuning, tickDurationSec, simulationOptions = {}) {
  /** Asked before a character holds a body, by whoever runs the world: (characterIndex, bodyIndex) answering whether it may. */
  const canGrab = simulationOptions.canGrab ?? null;
  /** Whether to keep which characters each body touched lately: a player's game draws by it, a game server has no use for it. */
  const tracksTouches = simulationOptions.tracksTouches === true;
  /** Steps run so far, replays included: only for how lately something happened. */
  let stepCount = 0;
  const rapierWorld = new engine.World({ x: 0, y: -tuning.gravityMPerSecPerSec, z: 0 });
  rapierWorld.timestep = tickDurationSec;
  const eventQueue = new engine.EventQueue(true);
  /** Every body by its index; a removed one leaves null. */
  const bodies = [];
  const bodyIndexById = new Map();
  /** Every character by its index; a removed one leaves null. */
  const characters = [];
  const characterIndexById = new Map();
  /** Who a collider belongs to: { isCharacter, index }. */
  const ownerByColliderHandle = new Map();
  const movingBodyByHandle = new Map();
  /** Hits since they were last taken: { bodyIndex, otherBodyIndex, otherCharacterIndex, speedMPerSec }. */
  let hits = [];
  /** Grabs made and let go since they were last taken: { characterIndex, bodyIndex, isGrabbed, isThrown }. */
  let grabChanges = [];
  let currentTuning = tuning;
  const footBall = new engine.Ball(world.character.radiusM * 0.92);
  const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };
  /** Half the straight part of a character's capsule. */
  const characterHalfSegmentM = world.character.heightM / 2 - world.character.radiusM;

  const gripNumberOf = (declaration) => (declaration.gripPct ?? currentTuning.gripPct) / 100;
  const bounceNumberOf = (declaration) => (declaration.bouncePct ?? currentTuning.bouncePct) / 100;

  function colliderDescriptionOf(shape) {
    let description;
    if (shape.shapeKind === "box") description = engine.ColliderDesc.cuboid(shape.sizeM.x / 2, shape.sizeM.y / 2, shape.sizeM.z / 2);
    else if (shape.shapeKind === "ball") description = engine.ColliderDesc.ball(shape.radiusM);
    else if (shape.shapeKind === "capsule") description = engine.ColliderDesc.capsule(shape.heightM / 2 - shape.radiusM, shape.radiusM);
    else if (shape.shapeKind === "cylinder") description = engine.ColliderDesc.cylinder(shape.heightM / 2, shape.radiusM);
    else if (shape.shapeKind === "hull") description = engine.ColliderDesc.convexHull(new Float32Array(shape.pointsM));
    else description = engine.ColliderDesc.trimesh(new Float32Array(shape.pointsM), new Uint32Array(shape.triangleIndices));
    // A hull of points all in one plane has no inside: a small ball stands in, so the body is still there.
    if (!description) description = engine.ColliderDesc.ball(0.05);
    return description.setTranslation(shape.positionM.x, shape.positionM.y, shape.positionM.z).setRotation(shape.rotation);
  }

  /** Adds a body (checkBody's answer) at an index: the next free one, or the one given. Answers the index. */
  function addBody(declaration, givenIndex = null) {
    let index = givenIndex;
    if (index === null) {
      index = bodies.findIndex((held) => held === null);
      if (index === -1) index = bodies.length;
    }
    while (bodies.length <= index) bodies.push(null);
    const isMoving = declaration.motionKind === "moving";
    const description = (isMoving ? engine.RigidBodyDesc.dynamic() : engine.RigidBodyDesc.fixed())
      .setTranslation(declaration.positionM.x, declaration.positionM.y, declaration.positionM.z)
      .setRotation(declaration.rotation)
      .setLinearDamping(currentTuning.linearDampingNumber)
      .setAngularDamping(currentTuning.angularDampingNumber);
    const rigidBody = rapierWorld.createRigidBody(description);
    const colliders = declaration.shapes.map((shape) => {
      const collider = rapierWorld.createCollider(colliderDescriptionOf(shape).setDensity(1).setFriction(gripNumberOf(declaration)).setRestitution(bounceNumberOf(declaration)).setActiveEvents(isMoving ? engine.ActiveEvents.COLLISION_EVENTS : engine.ActiveEvents.NONE), rigidBody);
      ownerByColliderHandle.set(collider.handle, { isCharacter: false, index });
      return collider;
    });
    if (isMoving) {
      // The shapes share the body's mass by how much room each takes.
      const massAtUnitDensityKg = rigidBody.mass();
      const densityNumber = massAtUnitDensityKg > 0 ? declaration.massKg / massAtUnitDensityKg : 1;
      for (const collider of colliders) collider.setDensity(densityNumber);
      // A small thing thrown hard would pass through a wall between two steps.
      rigidBody.enableCcd(declaration.massKg < 8);
      movingBodyByHandle.set(rigidBody.handle, index);
    }
    bodies[index] = { index, declaration, rigidBody, colliders, isMoving, holderCount: 0, velocityBefore: { x: 0, y: 0, z: 0 } };
    bodyIndexById.set(declaration.id, index);
    return index;
  }

  function removeBody(index) {
    const body = bodies[index];
    if (!body) return false;
    for (const character of characters) if (character?.grab?.bodyIndex === index) letGo(character, false);
    for (const collider of body.colliders) ownerByColliderHandle.delete(collider.handle);
    movingBodyByHandle.delete(body.rigidBody.handle);
    rapierWorld.removeRigidBody(body.rigidBody);
    bodyIndexById.delete(body.declaration.id);
    bodies[index] = null;
    return true;
  }

  /**
   * Adds a character with its feet at a place, at an index: the next free one, or the one given. Answers the index.
   * With isWaiting it's in the world's lists but not in the world, touching nothing, until writeCharacter says where
   * it is: for a game that knows a character has joined before it knows where.
   */
  function addCharacter(characterId, feetPositionM, givenIndex = null, isWaiting = false) {
    let index = givenIndex;
    if (index === null) {
      index = characters.findIndex((held) => held === null);
      if (index === -1) index = characters.length;
    }
    while (characters.length <= index) characters.push(null);
    const rigidBody = rapierWorld.createRigidBody(
      engine.RigidBodyDesc.dynamic()
        .setTranslation(feetPositionM.x, feetPositionM.y + world.character.heightM / 2, feetPositionM.z)
        .lockRotations()
        .setLinearDamping(0)
        .setCcdEnabled(true),
    );
    // No grip of its own, so a character never sticks to a wall it walks along: its feet's hold is in how it's moved.
    const collider = rapierWorld.createCollider(
      engine.ColliderDesc.capsule(characterHalfSegmentM, world.character.radiusM).setMass(currentTuning.characterMassKg).setFriction(0).setFrictionCombineRule(engine.CoefficientCombineRule.Min).setRestitution(0).setActiveEvents(engine.ActiveEvents.COLLISION_EVENTS),
      rigidBody,
    );
    ownerByColliderHandle.set(collider.handle, { isCharacter: true, index });
    if (isWaiting) rigidBody.setEnabled(false);
    characters[index] = { index, id: characterId, isWaiting, rigidBody, collider, facingYawRad: 0, isGrounded: false, airTickCount: 0, lastSetVelocity: null, hasThrown: false, refusedBodyIndex: -1, grab: null, handPositionM: null, loadPct: 0, input: { ...IDLE_INPUT }, isFallScaled: false };
    characterIndexById.set(characterId, index);
    return index;
  }

  function removeCharacter(index) {
    const character = characters[index];
    if (!character) return false;
    letGo(character, false);
    ownerByColliderHandle.delete(character.collider.handle);
    rapierWorld.removeRigidBody(character.rigidBody);
    characterIndexById.delete(character.id);
    characters[index] = null;
    return true;
  }

  /** Sets what a character holds (or null), keeping count of each body's holders: a held body turns less freely. */
  function setGrab(character, grab) {
    const earlier = character.grab ? bodies[character.grab.bodyIndex] : null;
    const next = grab && bodies[grab.bodyIndex]?.isMoving ? bodies[grab.bodyIndex] : null;
    character.grab = next ? grab : null;
    if (earlier === next) return;
    if (earlier) {
      earlier.holderCount -= 1;
      if (earlier.holderCount === 0) earlier.rigidBody.setAngularDamping(currentTuning.angularDampingNumber);
    }
    if (next) {
      next.holderCount += 1;
      next.rigidBody.setAngularDamping(currentTuning.heldAngularDampingNumber);
    }
    if (!next) {
      character.handPositionM = null;
      character.loadPct = 0;
    }
  }

  function letGo(character, isThrown) {
    if (!character.grab) return;
    const bodyIndex = character.grab.bodyIndex;
    setGrab(character, null);
    grabChanges.push({ characterIndex: character.index, bodyIndex, isGrabbed: false, isThrown });
  }

  /** Where a character's hands aim, as a direction: level at liftPct 50, down toward its feet at 0, up at 100. */
  function aimOf(viewYawRad, liftPct) {
    const pitchRad = ((liftPct - 50) / 50) * 0.95;
    const levelNumber = Math.cos(pitchRad);
    return { x: Math.sin(viewYawRad) * levelNumber, y: Math.sin(pitchRad), z: Math.cos(viewYawRad) * levelNumber };
  }

  /** Where a character means its hands to be: out in front, from by its shins to over its head as liftPct goes from 0 to 100. */
  function handsOf(centerM, viewYawRad, liftPct) {
    const forwardM = world.character.radiusM + 0.4;
    const heightM = world.character.heightM;
    return { x: centerM.x + Math.sin(viewYawRad) * forwardM, y: centerM.y + (-0.3 + (liftPct / 100) * 0.95) * heightM, z: centerM.z + Math.cos(viewYawRad) * forwardM };
  }

  /** Takes hold of the nearest thing to where a character's hands reach: in front of it, within its reach, and not behind a wall. */
  function tryGrab(character, centerM, input) {
    const meantM = handsOf(centerM, input.viewYawRad, input.liftPct);
    const nearest = rapierWorld.projectPoint(meantM, false, engine.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, character.rigidBody, (collider) => {
      const owner = ownerByColliderHandle.get(collider.handle);
      // What it was refused is passed over while its hands stay out: they take the next nearest thing.
      return Boolean(owner) && !owner.isCharacter && owner.index !== character.refusedBodyIndex && bodies[owner.index].declaration.canBeGrabbed;
    });
    if (!nearest) return;
    const touchM = nearest.point;
    const chestM = { x: centerM.x, y: centerM.y + world.character.heightM * 0.12, z: centerM.z };
    const toTouch = { x: touchM.x - chestM.x, y: touchM.y - chestM.y, z: touchM.z - chestM.z };
    const touchDistanceM = Math.hypot(toTouch.x, toTouch.y, toTouch.z);
    const aheadM = toTouch.x * Math.sin(input.viewYawRad) + toTouch.z * Math.cos(input.viewYawRad);
    if (touchDistanceM > currentTuning.reachM + world.character.radiusM || aheadM < 0) return;
    // The fixed world between the chest and the thing is a wall in the way.
    if (touchDistanceM > 1e-3) {
      const blocked = rapierWorld.castRay(new engine.Ray(chestM, { x: toTouch.x / touchDistanceM, y: toTouch.y / touchDistanceM, z: toTouch.z / touchDistanceM }), touchDistanceM - HAND_RADIUS_M, true, engine.QueryFilterFlags.EXCLUDE_DYNAMIC | engine.QueryFilterFlags.EXCLUDE_SENSORS);
      if (blocked) return;
    }
    const owner = ownerByColliderHandle.get(nearest.collider.handle);
    const body = bodies[owner.index];
    if (canGrab && !canGrab(character.index, owner.index)) {
      // Refused where the world is run: said as part of the character, so every game that runs it ahead leaves the thing alone too.
      character.refusedBodyIndex = owner.index;
      return;
    }
    // The point it touched, as the body holds it.
    const bodyPositionM = body.rigidBody.translation();
    const anchorM = turnedBack({ x: touchM.x - bodyPositionM.x, y: touchM.y - bodyPositionM.y, z: touchM.z - bodyPositionM.z }, body.rigidBody.rotation());
    setGrab(character, { bodyIndex: owner.index, anchorM });
    grabChanges.push({ characterIndex: character.index, bodyIndex: owner.index, isGrabbed: true, isThrown: false });
  }

  /**
   * Pulls a held thing toward where the character means its hands, and the character toward the thing, as a spring
   * that gives way past the hands' full pull: so what one character can't lift, several can, their pulls adding up.
   */
  function holdOn(character, centerM, input) {
    const body = bodies[character.grab.bodyIndex];
    if (!body) return void letGo(character, false);
    const bodyPositionM = body.rigidBody.translation();
    const offsetM = turned(character.grab.anchorM, body.rigidBody.rotation());
    const grabbedM = { x: bodyPositionM.x + offsetM.x, y: bodyPositionM.y + offsetM.y, z: bodyPositionM.z + offsetM.z };
    const meantM = handsOf(centerM, input.viewYawRad, input.liftPct);
    const stretch = { x: meantM.x - grabbedM.x, y: meantM.y - grabbedM.y, z: meantM.z - grabbedM.z };
    const stretchM = Math.hypot(stretch.x, stretch.y, stretch.z);
    if (stretchM > currentTuning.reachM + LET_GO_BEYOND_REACH_M) return void letGo(character, false);
    const pulledNumber = Math.min(stretchM / FULL_STRETCH_M, 1);
    character.loadPct = pulledNumber * 100;
    // The hands are drawn as far toward where they're meant as the arms give.
    const drawnNumber = stretchM > FULL_STRETCH_M ? FULL_STRETCH_M / stretchM : 1;
    character.handPositionM = { x: grabbedM.x + stretch.x * drawnNumber, y: grabbedM.y + stretch.y * drawnNumber, z: grabbedM.z + stretch.z * drawnNumber };

    const fullPullNumber = currentTuning.carryStrengthKg * HOLD_FORCE_PER_CARRY_STRENGTH_NUMBER * currentTuning.strengthGravityMPerSecPerSec;
    const bodyMassKg = body.declaration.massKg;
    // A light thing gets a softer spring than the hands' own, or a step would throw it past where it's pulled to.
    const stiffnessNumber = Math.min(fullPullNumber / FULL_STRETCH_M, (STEADY_SPRING_NUMBER * bodyMassKg) / 4 / (tickDurationSec * tickDurationSec));
    const pullNumber = Math.min(stiffnessNumber * stretchM, fullPullNumber);
    const sharedMassKg = (currentTuning.characterMassKg * bodyMassKg) / (currentTuning.characterMassKg + bodyMassKg);
    const dampingNumber = Math.min((2 * Math.sqrt(stiffnessNumber * sharedMassKg) * currentTuning.holdDampingPct) / 100, (STEADY_DAMPING_NUMBER * Math.min(bodyMassKg / 4, sharedMassKg)) / tickDurationSec);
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
  function control(character) {
    if (character.isWaiting) return;
    const input = character.input;
    const rigidBody = character.rigidBody;
    const isAsked = input.moveX !== 0 || input.moveY !== 0 || input.jump || input.isGrabbing || input.throw || character.grab !== null;
    // A character at rest that's asked nothing stays at rest, and costs nothing.
    if (!isAsked && rigidBody.isSleeping()) return;
    const centerM = rigidBody.translation();
    const velocity = rigidBody.linvel();

    const footM = { x: centerM.x, y: centerM.y - characterHalfSegmentM, z: centerM.z };
    const ground = rapierWorld.castShape(footM, NO_TURN, { x: 0, y: -1, z: 0 }, footBall, 0, GROUND_PROBE_M + world.character.radiusM * 0.08, true, engine.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, rigidBody);
    let groundVelocity = { x: 0, y: 0, z: 0 };
    let isGrounded = false;
    if (ground && ground.normal1.y >= MINIMUM_GROUND_NORMAL_Y && velocity.y <= currentTuning.jumpSpeedMPerSec * 0.5 + 0.5) {
      isGrounded = true;
      const owner = ownerByColliderHandle.get(ground.collider.handle);
      const groundBody = owner && !owner.isCharacter ? bodies[owner.index] : owner ? characters[owner.index] : null;
      // What it stands on carries it along, unless that's the very thing in its hands.
      if (groundBody && groundBody.rigidBody.isDynamic() && !(owner && !owner.isCharacter && character.grab?.bodyIndex === owner.index)) groundVelocity = groundBody.rigidBody.velocityAtPoint({ x: footM.x, y: footM.y - world.character.radiusM, z: footM.z });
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
    const speedMPerSec = currentTuning.walkSpeedMPerSec * (1 - (currentTuning.carrySlowdownPct / 100) * (character.loadPct / 100));
    const targetX = wishX * speedMPerSec + groundVelocity.x;
    const targetZ = wishZ * speedMPerSec + groundVelocity.z;
    let nextX = velocity.x;
    let nextZ = velocity.z;
    // In the air with nothing asked, a character keeps the speed it left the ground with.
    if (isGrounded || wishNumber > 0.01) {
      const missingX = targetX - velocity.x;
      const missingZ = targetZ - velocity.z;
      const missingMPerSec = Math.hypot(missingX, missingZ);
      let accelerationMPerSecPerSec = isGrounded ? currentTuning.groundAccelerationMPerSecPerSec : currentTuning.airAccelerationMPerSecPerSec;
      // Speed it was given last step and no longer has went into something in its way: it's pushing, and then it
      // pushes as hard as it's strong, however quick it is on its feet.
      const lastSet = character.lastSetVelocity;
      if (lastSet && Math.hypot(lastSet.x - velocity.x, lastSet.z - velocity.z) > RESISTED_ABOVE_M_PER_SEC) {
        accelerationMPerSecPerSec = Math.min(accelerationMPerSecPerSec, (currentTuning.carryStrengthKg * PUSH_FORCE_PER_CARRY_STRENGTH_NUMBER * currentTuning.strengthGravityMPerSecPerSec) / currentTuning.characterMassKg);
      }
      const reachedNumber = missingMPerSec > 0 ? Math.min(1, (accelerationMPerSecPerSec * tickDurationSec) / missingMPerSec) : 0;
      nextX = velocity.x + missingX * reachedNumber;
      nextZ = velocity.z + missingZ * reachedNumber;
    }
    let nextY = velocity.y;
    if (input.jump && character.airTickCount <= COYOTE_TICK_COUNT && velocity.y <= currentTuning.jumpSpeedMPerSec * 0.5) {
      nextY = currentTuning.jumpSpeedMPerSec + Math.max(groundVelocity.y, 0);
      character.airTickCount = COYOTE_TICK_COUNT + 1;
      character.isGrounded = false;
    }
    // A change too small to see is left alone, so a character standing still comes to rest and costs nothing.
    if (Math.abs(nextX - velocity.x) > 1e-3 || Math.abs(nextY - velocity.y) > 1e-3 || Math.abs(nextZ - velocity.z) > 1e-3) rigidBody.setLinvel({ x: nextX, y: nextY, z: nextZ }, true);
    character.lastSetVelocity = { x: nextX, z: nextZ };
    // A character falls faster than it rises, by as much as the feel says.
    const isFalling = !character.isGrounded && nextY < -0.1;
    if (isFalling !== character.isFallScaled) {
      character.isFallScaled = isFalling;
      rigidBody.setGravityScale(isFalling ? currentTuning.fallGravityPct / 100 : 1, false);
    }

    // It faces where it looks while its hands are out, and where it's going otherwise.
    const wantedYawRad = input.isGrabbing || character.grab ? input.viewYawRad : wishNumber > 0.1 ? Math.atan2(wishX, wishZ) : character.facingYawRad;
    const turnRad = wrapAngleRad(wantedYawRad - character.facingYawRad);
    const mostTurnRad = currentTuning.turnSpeedRadPerSec * tickDurationSec;
    character.facingYawRad = wrapAngleRad(character.facingYawRad + clampNumber(turnRad, -mostTurnRad, mostTurnRad));

    if (character.grab && (!input.isGrabbing || input.throw)) {
      const body = bodies[character.grab.bodyIndex];
      const isThrown = input.throw && Boolean(body);
      if (isThrown) {
        const aim = aimOf(input.viewYawRad, Math.max(input.liftPct, 62));
        // A thing heavier than the character is strong leaves the hands slower.
        const leavingMPerSec = currentTuning.throwSpeedMPerSec * Math.min(1, (currentTuning.carryStrengthKg * 1.5) / body.declaration.massKg);
        const pushNumber = body.declaration.massKg * leavingMPerSec;
        body.rigidBody.applyImpulse({ x: aim.x * pushNumber, y: aim.y * pushNumber, z: aim.z * pushNumber }, true);
      }
      letGo(character, isThrown);
      // Hands that just threw hold nothing again until they're let down.
      character.hasThrown = isThrown && input.isGrabbing;
    } else if (!input.isGrabbing) {
      character.hasThrown = false;
      character.refusedBodyIndex = -1;
    }
    else if (!character.grab && !character.hasThrown && !input.throw) tryGrab(character, centerM, input);
    if (character.grab) holdOn(character, centerM, input);
  }

  /** Notes, for every moving body a character is touching now, that it did: what a character pushes is drawn with it. */
  function noteTouches() {
    for (const character of characters) {
      if (!character || character.isWaiting || character.rigidBody.isSleeping()) continue;
      rapierWorld.contactPairsWith(character.collider, (otherCollider) => {
        const owner = ownerByColliderHandle.get(otherCollider.handle);
        if (!owner || owner.isCharacter || !bodies[owner.index]?.isMoving) return;
        let isTouching = false;
        rapierWorld.contactPair(character.collider, otherCollider, (manifold) => {
          if (manifold.numContacts() > 0) isTouching = true;
        });
        if (isTouching) (bodies[owner.index].touchStepCountByCharacterIndex ??= new Map()).set(character.index, stepCount);
      });
    }
  }

  /** One fixed step: every character acts on its input, then the world moves. A press in an input counts for this step only. */
  function step() {
    for (const character of characters) {
      if (!character) continue;
      control(character);
      if (character.input.jump || character.input.throw) character.input = { ...character.input, jump: false, throw: false };
    }
    rapierWorld.forEachActiveRigidBody((rigidBody) => {
      const bodyIndex = movingBodyByHandle.get(rigidBody.handle);
      if (bodyIndex === undefined) return;
      const velocity = rigidBody.linvel();
      const before = bodies[bodyIndex].velocityBefore;
      before.x = velocity.x;
      before.y = velocity.y;
      before.z = velocity.z;
    });
    rapierWorld.step(eventQueue);
    stepCount += 1;
    if (tracksTouches) noteTouches();
    eventQueue.drainCollisionEvents((firstHandle, secondHandle, isStarted) => {
      if (!isStarted) return;
      const first = ownerByColliderHandle.get(firstHandle);
      const second = ownerByColliderHandle.get(secondHandle);
      if (!first || !second) return;
      for (const [own, other] of [[first, second], [second, first]]) {
        if (own.isCharacter || !bodies[own.index]?.isMoving) continue;
        const before = bodies[own.index].velocityBefore;
        const otherBefore = other.isCharacter ? characters[other.index].rigidBody.linvel() : bodies[other.index].isMoving ? bodies[other.index].velocityBefore : { x: 0, y: 0, z: 0 };
        const hitSpeedMPerSec = Math.hypot(before.x - otherBefore.x, before.y - otherBefore.y, before.z - otherBefore.z);
        if (hitSpeedMPerSec >= MINIMUM_TOLD_HIT_SPEED_M_PER_SEC) hits.push({ bodyIndex: own.index, otherBodyIndex: other.isCharacter ? -1 : other.index, otherCharacterIndex: other.isCharacter ? other.index : -1, speedMPerSec: hitSpeedMPerSec });
      }
    });
  }

  /** Writes a body's place, rotation, speed and spin as BODY_NUMBER_COUNT numbers. */
  function readBody(index, numbers, startIndex = 0) {
    const rigidBody = bodies[index].rigidBody;
    const position = rigidBody.translation();
    const rotation = rigidBody.rotation();
    const velocity = rigidBody.linvel();
    const spin = rigidBody.angvel();
    numbers[startIndex] = position.x;
    numbers[startIndex + 1] = position.y;
    numbers[startIndex + 2] = position.z;
    numbers[startIndex + 3] = rotation.x;
    numbers[startIndex + 4] = rotation.y;
    numbers[startIndex + 5] = rotation.z;
    numbers[startIndex + 6] = rotation.w;
    numbers[startIndex + 7] = velocity.x;
    numbers[startIndex + 8] = velocity.y;
    numbers[startIndex + 9] = velocity.z;
    numbers[startIndex + 10] = spin.x;
    numbers[startIndex + 11] = spin.y;
    numbers[startIndex + 12] = spin.z;
    return numbers;
  }

  /** Puts a body where readBody's numbers say, moving so; at rest when isResting. */
  function writeBody(index, numbers, startIndex = 0, isResting = false) {
    const body = bodies[index];
    if (!body || !body.isMoving) return;
    const rigidBody = body.rigidBody;
    rigidBody.setTranslation({ x: numbers[startIndex], y: numbers[startIndex + 1], z: numbers[startIndex + 2] }, false);
    rigidBody.setRotation({ x: numbers[startIndex + 3], y: numbers[startIndex + 4], z: numbers[startIndex + 5], w: numbers[startIndex + 6] }, false);
    if (isResting) {
      rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.sleep();
    } else {
      rigidBody.setLinvel({ x: numbers[startIndex + 7], y: numbers[startIndex + 8], z: numbers[startIndex + 9] }, true);
      rigidBody.setAngvel({ x: numbers[startIndex + 10], y: numbers[startIndex + 11], z: numbers[startIndex + 12] }, true);
    }
  }

  /** Writes a character as CHARACTER_NUMBER_COUNT numbers: everything its next step depends on but its input. */
  function readCharacter(index, numbers, startIndex = 0) {
    const character = characters[index];
    const position = character.rigidBody.translation();
    const velocity = character.rigidBody.linvel();
    numbers[startIndex] = position.x;
    numbers[startIndex + 1] = position.y;
    numbers[startIndex + 2] = position.z;
    numbers[startIndex + 3] = velocity.x;
    numbers[startIndex + 4] = velocity.y;
    numbers[startIndex + 5] = velocity.z;
    numbers[startIndex + 6] = character.facingYawRad;
    numbers[startIndex + 7] = character.isGrounded ? 1 : 0;
    numbers[startIndex + 8] = character.airTickCount;
    numbers[startIndex + 9] = character.grab ? character.grab.bodyIndex : -1;
    numbers[startIndex + 10] = character.grab ? character.grab.anchorM.x : 0;
    numbers[startIndex + 11] = character.grab ? character.grab.anchorM.y : 0;
    numbers[startIndex + 12] = character.grab ? character.grab.anchorM.z : 0;
    numbers[startIndex + 13] = character.hasThrown ? 1 : 0;
    numbers[startIndex + 14] = character.refusedBodyIndex;
    return numbers;
  }

  /** Puts a character where readCharacter's numbers say, holding what they say; at rest when isResting. */
  function writeCharacter(index, numbers, startIndex = 0, isResting = false) {
    const character = characters[index];
    if (!character) return;
    const rigidBody = character.rigidBody;
    if (character.isWaiting) {
      character.isWaiting = false;
      rigidBody.setEnabled(true);
    }
    rigidBody.setTranslation({ x: numbers[startIndex], y: numbers[startIndex + 1], z: numbers[startIndex + 2] }, false);
    character.facingYawRad = numbers[startIndex + 6];
    character.isGrounded = numbers[startIndex + 7] === 1;
    character.airTickCount = numbers[startIndex + 8];
    character.lastSetVelocity = null;
    character.hasThrown = numbers[startIndex + 13] === 1;
    character.refusedBodyIndex = numbers[startIndex + 14] ?? -1;
    const heldBodyIndex = numbers[startIndex + 9];
    setGrab(character, heldBodyIndex >= 0 ? { bodyIndex: heldBodyIndex, anchorM: { x: numbers[startIndex + 10], y: numbers[startIndex + 11], z: numbers[startIndex + 12] } } : null);
    if (isResting && !character.grab) {
      rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.sleep();
    } else rigidBody.setLinvel({ x: numbers[startIndex + 3], y: numbers[startIndex + 4], z: numbers[startIndex + 5] }, true);
  }

  /** Takes another tuning (a setting changed): gravity, how surfaces hold and bounce, how characters weigh, how hands hold. */
  function setTuning(nextTuning) {
    currentTuning = nextTuning;
    rapierWorld.gravity = { x: 0, y: -nextTuning.gravityMPerSecPerSec, z: 0 };
    for (const body of bodies) {
      if (!body) continue;
      for (const collider of body.colliders) {
        collider.setFriction(gripNumberOf(body.declaration));
        collider.setRestitution(bounceNumberOf(body.declaration));
      }
      if (!body.isMoving) continue;
      body.rigidBody.setLinearDamping(nextTuning.linearDampingNumber);
      body.rigidBody.setAngularDamping(body.holderCount > 0 ? nextTuning.heldAngularDampingNumber : nextTuning.angularDampingNumber);
      body.rigidBody.wakeUp();
    }
    for (const character of characters) {
      if (!character) continue;
      character.collider.setMass(nextTuning.characterMassKg);
      character.isFallScaled = false;
      character.rigidBody.setGravityScale(1, true);
    }
  }

  for (const declaration of world.bodies) addBody(declaration);
  // Fixed bodies never move, and moving ones start where they're declared: a step settles what the engine knows of them.
  rapierWorld.step(eventQueue);
  eventQueue.clear();

  return {
    world,
    bodies,
    characters,
    bodyIndexById,
    characterIndexById,
    get tuning() {
      return currentTuning;
    },
    tickDurationSec,
    addBody,
    removeBody,
    addCharacter,
    removeCharacter,
    step,
    readBody,
    writeBody,
    readCharacter,
    writeCharacter,
    setTuning,
    /** Whether a body is at rest: asleep, so nothing about it changes until something touches it. */
    isBodyResting: (index) => bodies[index].rigidBody.isSleeping(),
    isCharacterResting: (index) => characters[index].rigidBody.isSleeping(),
    /** The characters that touched a body in its last quarter second of steps, oldest first; empty where touches aren't kept. */
    touchingCharacterIndexes(index) {
      const touches = bodies[index]?.touchStepCountByCharacterIndex;
      if (!touches) return [];
      const touching = [];
      for (const [characterIndex, touchStepCount] of touches) {
        if (stepCount - touchStepCount > TOUCH_MEMORY_STEP_COUNT || !characters[characterIndex]) touches.delete(characterIndex);
        else touching.push(characterIndex);
      }
      return touching;
    },
    /** Calls a function with the index of every moving body that isn't at rest. */
    forEachAwakeBody(listener) {
      rapierWorld.forEachActiveRigidBody((rigidBody) => {
        const bodyIndex = movingBodyByHandle.get(rigidBody.handle);
        if (bodyIndex !== undefined) listener(bodyIndex);
      });
    },
    /** Pushes a body: a sudden change of speed, as a hit gives. */
    pushBody(index, pushMPerSec) {
      const body = bodies[index];
      if (!body?.isMoving) return false;
      body.rigidBody.applyImpulse({ x: pushMPerSec.x * body.declaration.massKg, y: pushMPerSec.y * body.declaration.massKg, z: pushMPerSec.z * body.declaration.massKg }, true);
      return true;
    },
    /** Makes a character let go of what it holds. */
    letGo: (index) => characters[index] && letGo(characters[index], false),
    /** Hits since the last call. */
    takeHits() {
      const taken = hits;
      hits = [];
      return taken;
    },
    /** Grabs made and let go since the last call. */
    takeGrabChanges() {
      const taken = grabChanges;
      grabChanges = [];
      return taken;
    },
    /** Frees the engine's memory: the simulation is over. */
    dispose() {
      eventQueue.free();
      rapierWorld.free();
    },
  };
}
