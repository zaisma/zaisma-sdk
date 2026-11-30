// The simulation: one physics world, stepped a fixed step at a time, the same code in a player's game, on a game
// server and in a game played alone. It holds the world's bodies (moving, kinematic or fixed), its ground (laid in
// tiles only near what moves, so a valley kilometres across costs what its busy corners cost), the joints that hold
// bodies together, the wheels of what drives, the seats characters ride in, and the characters themselves.
//
// A character is a capsule whose movement is someone else's: a character kind (characters.js has the piece's own
// walk; @zaisma/physics-party has hands that grab and carry; a game gives its own) steps it each fixed step with the
// world's queries in reach. Everything a step depends on is in what readBody, readCharacter and readJoint answer, so
// any side can be put where another says it is and carry on from there: a player's game from the game server's word,
// a game server from its room's saved state.
//
// The engine's index of where things are (what rays, sweeps and a character's move search) is only made again inside
// a world step. So a character kind steps just after the first of each fixed step's engine steps (or, if it asks,
// just before the first), when the index is where everything stood: the same in every game and on the game server,
// whatever was written in since.
import { MOTION_KINDS, RIDING_LAYER_NAME } from "./declare.js";
import { dataOf } from "./data.js";

/** A hit slower than this isn't told. */
const MINIMUM_TOLD_HIT_SPEED_M_PER_SEC = 1.2;
/** How many steps a touch is remembered for: a pushed body leaves its pusher for a moment at every shove. */
const TOUCH_MEMORY_STEP_COUNT = 15;
/** Cells a side in one tile of laid ground. */
const GROUND_TILE_CELL_COUNT = 32;
/** How long laid ground nothing came near is kept before it's taken up, in steps. */
const GROUND_KEPT_STEP_COUNT = 90;
/** The gap a character's controller keeps from what it touches. */
const CHARACTER_SKIN_M = 0.02;
const NO_TURN = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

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
export const turnedBack = (point, rotation) => turned(point, { x: -rotation.x, y: -rotation.y, z: -rotation.z, w: rotation.w });
/** Which way a rotation faces about +Y, in radians: 0 along +Z. */
export const yawOf = (rotation) => {
  const forward = turned({ x: 0, y: 0, z: 1 }, rotation);
  return Math.atan2(forward.x, forward.z);
};
const rotationAboutYOf = (yawRad) => ({ x: 0, y: Math.sin(yawRad / 2), z: 0, w: Math.cos(yawRad / 2) });

/**
 * Makes a simulation of a world (definePhysicsWorld's answer) on the engine, stepped tickDurationSec at a time.
 * characterKind is how characters move (characters.js); tuning is the world's numbers (gravity, how surfaces grip and
 * bounce, how motion dies away); readDataFile reads a data file where the world opens on a game server. Bodies and
 * characters are known by an index from 0, which is what the wire carries; ids are for the game.
 */
export function createSimulation(engine, world, { tickDurationSec, characterKind, tuning, readDataFile = null, tracksTouches = false }) {
  let currentTuning = tuning;
  let stepCount = 0;
  const substepDurationSec = tickDurationSec / world.substepCount;
  const rapierWorld = new engine.World({ x: 0, y: -currentTuning.gravityMPerSecPerSec, z: 0 });
  rapierWorld.timestep = substepDurationSec;
  const eventQueue = new engine.EventQueue(true);
  const bodies = [];
  const bodyIndexById = new Map();
  const characters = [];
  const characterIndexById = new Map();
  /** Who a collider belongs to: { isCharacter, index }, or { isGround } for laid ground. */
  const ownerByColliderHandle = new Map();
  const movingBodyByHandle = new Map();
  const joints = new Map();
  let hits = [];
  /** Whether bodies were put somewhere since their colliders last followed. */
  let isPropagationOwed = false;
  const propagateIfOwed = () => {
    if (!isPropagationOwed) return;
    isPropagationOwed = false;
    rapierWorld.propagateModifiedBodyPositionsToColliders();
  };

  // ---- Collision layers: each a bit; a collider is in its layer's and touches the layers it touches ----
  const layerIndexByName = new Map(world.collisionLayers.map((layer, layerIndex) => [layer.name, layerIndex]));
  const groupsOfLayer = world.collisionLayers.map((layer) => {
    let touchedLayerNumber = 0;
    for (const touchedName of layer.touchedNames) touchedLayerNumber |= 1 << layerIndexByName.get(touchedName);
    return ((1 << layerIndexByName.get(layer.name)) << 16) | touchedLayerNumber;
  });
  const ridingLayerIndex = layerIndexByName.get(RIDING_LAYER_NAME);
  const characterLayerIndex = layerIndexByName.get("character");
  const groupsOf = (layerIndex) => groupsOfLayer[layerIndex] >>> 0;

  const gripNumberOf = (declaration) => (declaration.gripPct ?? currentTuning.gripPct) / 100;
  const bounceNumberOf = (declaration) => (declaration.bouncePct ?? currentTuning.bouncePct) / 100;

  function colliderDescriptionOf(shape) {
    let description;
    if (shape.shapeKind === "box") description = engine.ColliderDesc.cuboid(shape.sizeM.x / 2, shape.sizeM.y / 2, shape.sizeM.z / 2);
    else if (shape.shapeKind === "ball") description = engine.ColliderDesc.ball(shape.radiusM);
    else if (shape.shapeKind === "capsule") description = engine.ColliderDesc.capsule(shape.heightM / 2 - shape.radiusM, shape.radiusM);
    else if (shape.shapeKind === "cylinder") description = engine.ColliderDesc.cylinder(shape.heightM / 2, shape.radiusM);
    else if (shape.shapeKind === "hull") description = engine.ColliderDesc.convexHull(new Float32Array(shape.pointsM));
    else {
      const mesh = dataOf(shape, readDataFile);
      description = engine.ColliderDesc.trimesh(mesh.pointsM, mesh.triangleIndices);
    }
    // A hull of points all in one plane has no inside: a small ball stands in, so the body is still there.
    if (!description) description = engine.ColliderDesc.ball(0.05);
    return description.setTranslation(shape.positionM.x, shape.positionM.y, shape.positionM.z).setRotation(shape.rotation);
  }

  // ---- Ground: a heightfield laid in tiles near whatever moves, taken up when nothing comes near ----
  const grounds = [];
  /** Places the game wants ground under though nothing moves there (a camera looking past), this step. */
  let keptPoints = [];

  function addGround(body, shape) {
    const { heightsM } = dataOf(shape, readDataFile);
    // The heightfield's first height is at the shape's place; rows run along +z, columns along +x, as the body turns them.
    grounds.push({ body, shape, heightsM, tiles: new Map(), rowTileCount: Math.ceil((shape.rowCount - 1) / GROUND_TILE_CELL_COUNT), columnTileCount: Math.ceil((shape.columnCount - 1) / GROUND_TILE_CELL_COUNT) });
  }

  function layTile(ground, rowTileIndex, columnTileIndex) {
    const { shape, heightsM, body } = ground;
    const firstRowIndex = rowTileIndex * GROUND_TILE_CELL_COUNT;
    const firstColumnIndex = columnTileIndex * GROUND_TILE_CELL_COUNT;
    const rowCellCount = Math.min(GROUND_TILE_CELL_COUNT, shape.rowCount - 1 - firstRowIndex);
    const columnCellCount = Math.min(GROUND_TILE_CELL_COUNT, shape.columnCount - 1 - firstColumnIndex);
    // The engine's heights: (rows + 1) by (columns + 1), rows along its z, stored column after column.
    const tileHeights = new Float32Array((rowCellCount + 1) * (columnCellCount + 1));
    for (let columnStepIndex = 0; columnStepIndex <= columnCellCount; columnStepIndex += 1) {
      for (let rowStepIndex = 0; rowStepIndex <= rowCellCount; rowStepIndex += 1) tileHeights[columnStepIndex * (rowCellCount + 1) + rowStepIndex] = heightsM[(firstRowIndex + rowStepIndex) * shape.columnCount + firstColumnIndex + columnStepIndex];
    }
    const widthM = columnCellCount * shape.cellSizeM;
    const depthM = rowCellCount * shape.cellSizeM;
    const centerM = turned({ x: shape.positionM.x + (firstColumnIndex * shape.cellSizeM + widthM / 2), y: shape.positionM.y, z: shape.positionM.z + (firstRowIndex * shape.cellSizeM + depthM / 2) }, NO_TURN);
    const description = engine.ColliderDesc.heightfield(rowCellCount, columnCellCount, tileHeights, { x: widthM, y: 1, z: depthM })
      .setTranslation(centerM.x, centerM.y, centerM.z)
      .setRotation(shape.rotation)
      .setFriction(gripNumberOf(body.declaration))
      .setRestitution(bounceNumberOf(body.declaration))
      .setCollisionGroups(groupsOf(body.layerIndex));
    const collider = rapierWorld.createCollider(description, body.rigidBody);
    ownerByColliderHandle.set(collider.handle, { isCharacter: false, index: body.index, isGround: true });
    return { collider, keptUntilStepCount: 0 };
  }

  /** Lays the ground near a point (in the world), keeping it a while: every tile within reach of it. */
  function keepGroundAround(point, reachM, untilStepCount) {
    for (const ground of grounds) {
      const bodyM = ground.body.rigidBody.translation();
      const local = turnedBack({ x: point.x - bodyM.x, y: point.y - bodyM.y, z: point.z - bodyM.z }, ground.body.rigidBody.rotation());
      const tileSizeM = GROUND_TILE_CELL_COUNT * ground.shape.cellSizeM;
      const firstColumnTileIndex = Math.max(Math.floor((local.x - ground.shape.positionM.x - reachM) / tileSizeM), 0);
      const lastColumnTileIndex = Math.min(Math.floor((local.x - ground.shape.positionM.x + reachM) / tileSizeM), ground.columnTileCount - 1);
      const firstRowTileIndex = Math.max(Math.floor((local.z - ground.shape.positionM.z - reachM) / tileSizeM), 0);
      const lastRowTileIndex = Math.min(Math.floor((local.z - ground.shape.positionM.z + reachM) / tileSizeM), ground.rowTileCount - 1);
      for (let rowTileIndex = firstRowTileIndex; rowTileIndex <= lastRowTileIndex; rowTileIndex += 1) {
        for (let columnTileIndex = firstColumnTileIndex; columnTileIndex <= lastColumnTileIndex; columnTileIndex += 1) {
          const tileNumber = rowTileIndex * 65536 + columnTileIndex;
          let tile = ground.tiles.get(tileNumber);
          if (!tile) ground.tiles.set(tileNumber, (tile = layTile(ground, rowTileIndex, columnTileIndex)));
          tile.keptUntilStepCount = Math.max(tile.keptUntilStepCount, untilStepCount);
        }
      }
    }
  }

  /** Before each step: ground under everything that moves (asleep too, so it never wakes over a hole), and where the game asked. */
  function layGround() {
    if (!grounds.length) return;
    const untilStepCount = stepCount + GROUND_KEPT_STEP_COUNT;
    for (const body of bodies) if (body && body.motionIndex !== 2) keepGroundAround(body.rigidBody.translation(), world.groundReachM, untilStepCount);
    for (const character of characters) if (character && !character.isWaiting) keepGroundAround(character.rigidBody.translation(), world.groundReachM, untilStepCount);
    for (const point of keptPoints) keepGroundAround(point, world.groundReachM, untilStepCount);
    keptPoints = [];
    if (stepCount % 30 !== 0) return;
    for (const ground of grounds) {
      for (const [tileNumber, tile] of ground.tiles) {
        if (tile.keptUntilStepCount >= stepCount) continue;
        ownerByColliderHandle.delete(tile.collider.handle);
        rapierWorld.removeCollider(tile.collider, false);
        ground.tiles.delete(tileNumber);
      }
    }
  }

  // ---- Bodies ----

  const bodyTypeOf = (motionIndex) => (motionIndex === 0 ? engine.RigidBodyType.Dynamic : motionIndex === 1 ? engine.RigidBodyType.KinematicVelocityBased : engine.RigidBodyType.Fixed);

  /** Adds a body (checkBody's answer) at an index: the next free one, or the one given. Answers the index. */
  function addBody(declaration, givenIndex = null) {
    let index = givenIndex;
    if (index === null) {
      index = bodies.findIndex((held) => held === null);
      if (index === -1) index = bodies.length;
    }
    while (bodies.length <= index) bodies.push(null);
    const motionIndex = MOTION_KINDS.indexOf(declaration.motionKind);
    const description = (motionIndex === 0 ? engine.RigidBodyDesc.dynamic() : motionIndex === 1 ? engine.RigidBodyDesc.kinematicVelocityBased() : engine.RigidBodyDesc.fixed())
      .setTranslation(declaration.positionM.x, declaration.positionM.y, declaration.positionM.z)
      .setRotation(declaration.rotation)
      .setLinearDamping(currentTuning.linearDampingNumber)
      .setAngularDamping(currentTuning.angularDampingNumber);
    const rigidBody = rapierWorld.createRigidBody(description);
    const layerIndex = layerIndexByName.get(declaration.collisionLayerName);
    const body = { index, declaration, rigidBody, colliders: [], motionIndex, declaredMotionIndex: motionIndex, layerIndex, velocityBefore: { x: 0, y: 0, z: 0 }, vehicle: null };
    bodies[index] = body;
    for (const shape of declaration.shapes) {
      if (shape.shapeKind === "heightfield") {
        addGround(body, shape);
        continue;
      }
      const collider = rapierWorld.createCollider(colliderDescriptionOf(shape).setDensity(1).setFriction(gripNumberOf(declaration)).setRestitution(bounceNumberOf(declaration)).setCollisionGroups(groupsOf(layerIndex)).setActiveEvents(motionIndex === 0 ? engine.ActiveEvents.COLLISION_EVENTS : engine.ActiveEvents.NONE), rigidBody);
      ownerByColliderHandle.set(collider.handle, { isCharacter: false, index });
      body.colliders.push(collider);
    }
    if (motionIndex === 0) {
      // The shapes share the body's mass by how much room each takes.
      const massAtUnitDensityKg = rigidBody.mass();
      const densityNumber = massAtUnitDensityKg > 0 ? declaration.massKg / massAtUnitDensityKg : 1;
      for (const collider of body.colliders) collider.setDensity(densityNumber);
      // A small thing thrown hard would pass through a wall between two steps.
      rigidBody.enableCcd(declaration.massKg < 8);
      movingBodyByHandle.set(rigidBody.handle, index);
    }
    if (declaration.wheels.length) body.vehicle = addVehicle(body);
    bodyIndexById.set(declaration.id, index);
    return index;
  }

  function removeBody(index) {
    const body = bodies[index];
    if (!body) return false;
    characterKind.onBodyRemoved?.(index, stepTools);
    for (const [jointId, joint] of joints) if (joint.bodyIndexes.includes(index)) removeJoint(jointId);
    for (const character of characters) if (character?.rideBodyIndex === index) unseat(character);
    if (body.vehicle) rapierWorld.removeVehicleController(body.vehicle.controller);
    for (const collider of body.colliders) ownerByColliderHandle.delete(collider.handle);
    for (const ground of grounds.filter((each) => each.body === body)) for (const tile of ground.tiles.values()) ownerByColliderHandle.delete(tile.collider.handle);
    for (let groundIndex = grounds.length - 1; groundIndex >= 0; groundIndex -= 1) if (grounds[groundIndex].body === body) grounds.splice(groundIndex, 1);
    movingBodyByHandle.delete(body.rigidBody.handle);
    rapierWorld.removeRigidBody(body.rigidBody);
    bodyIndexById.delete(body.declaration.id);
    bodies[index] = null;
    return true;
  }

  /** Changes how a body moves while playing: a parked cart made fixed, a lift made kinematic, and back. */
  function setBodyMotion(body, motionIndex) {
    if (body.motionIndex === motionIndex || body.declaredMotionIndex === 2) return;
    body.motionIndex = motionIndex;
    body.rigidBody.setBodyType(bodyTypeOf(motionIndex), true);
    if (motionIndex === 0) movingBodyByHandle.set(body.rigidBody.handle, body.index);
    else movingBodyByHandle.delete(body.rigidBody.handle);
  }

  function setBodyLayer(body, layerIndex) {
    if (body.layerIndex === layerIndex) return;
    body.layerIndex = layerIndex;
    for (const collider of body.colliders) collider.setCollisionGroups(groupsOf(layerIndex));
  }

  // ---- Vehicles: a body on wheels, driven by whoever sits in its first seat ----

  function addVehicle(body) {
    const controller = rapierWorld.createVehicleController(body.rigidBody);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;
    const { vehicle } = body.declaration;
    body.declaration.wheels.forEach((wheel, wheelIndex) => {
      controller.addWheel(wheel.positionM, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, wheel.suspensionRestM, wheel.radiusM);
      controller.setWheelSuspensionStiffness(wheelIndex, vehicle.suspensionStiffnessNumber);
      controller.setWheelSuspensionCompression(wheelIndex, vehicle.suspensionDampingNumber);
      controller.setWheelSuspensionRelaxation(wheelIndex, vehicle.suspensionDampingNumber * 1.2);
      controller.setWheelMaxSuspensionTravel(wheelIndex, wheel.suspensionTravelM);
      controller.setWheelFrictionSlip(wheelIndex, vehicle.frictionSlipNumber);
      controller.setWheelSideFrictionStiffness(wheelIndex, vehicle.sideFrictionNumber);
    });
    return { controller, engineNumber: 0, steerNumber: 0, brakeNumber: 0 };
  }

  /** Sets each vehicle's controls from its driver's input, or lets it roll with none. */
  function driveVehicles(inputOf) {
    for (const body of bodies) {
      if (!body?.vehicle) continue;
      const driver = characters.find((character) => character && character.rideBodyIndex === body.index && character.seatIndex === 0);
      const controls = driver ? characterKind.vehicleControls(inputOf(driver.id) ?? characterKind.idleInput, body) : { engineNumber: 0, steerNumber: 0, brakeNumber: 0 };
      const { vehicle } = body.declaration;
      const { controller } = body.vehicle;
      const engineNumber = Math.min(Math.max(controls.engineNumber, -1), 1);
      const steerRad = (Math.min(Math.max(controls.steerNumber, -1), 1) * vehicle.maximumSteerDeg * Math.PI) / 180;
      const brakeNumber = Math.min(Math.max(controls.brakeNumber, 0), 1);
      const drivenCount = body.declaration.wheels.filter((wheel) => wheel.isDriven).length || 1;
      body.declaration.wheels.forEach((wheel, wheelIndex) => {
        controller.setWheelEngineForce(wheelIndex, wheel.isDriven ? (engineNumber * vehicle.maximumEngineForceNewtons) / drivenCount : 0);
        controller.setWheelSteering(wheelIndex, wheel.isSteered ? steerRad : 0);
        // A vehicle nobody drives holds a little brake, so it doesn't roll away on a slope.
        controller.setWheelBrake(wheelIndex, (driver ? brakeNumber : 0.05) * vehicle.maximumBrakeForceNewtons);
      });
      if (engineNumber !== 0 || brakeNumber !== 0) body.rigidBody.wakeUp();
      body.vehicle.steerNumber = controls.steerNumber;
    }
  }

  function updateVehicles() {
    for (const body of bodies) {
      if (!body?.vehicle || body.motionIndex !== 0 || body.rigidBody.isSleeping()) continue;
      body.vehicle.controller.updateVehicle(substepDurationSec, engine.QueryFilterFlags.EXCLUDE_SENSORS, groupsOf(body.layerIndex), (collider) => ownerByColliderHandle.get(collider.handle)?.index !== body.index || ownerByColliderHandle.get(collider.handle)?.isCharacter);
    }
  }

  // ---- Joints ----

  /** The engine body a joint end names: a body's, or a character's, by id. */
  const endOf = (id) => {
    if (bodyIndexById.has(id)) return { rigidBody: bodies[bodyIndexById.get(id)].rigidBody, bodyIndex: bodyIndexById.get(id), characterIndex: -1 };
    if (characterIndexById.has(id)) return { rigidBody: characters[characterIndexById.get(id)].rigidBody, bodyIndex: -1, characterIndex: characterIndexById.get(id) };
    return null;
  };
  let worldAnchor = null;

  /** Adds a joint (checkJoint's answer). Answers false when an end isn't here (yet). */
  function addJoint(declaration, isEnabled = true) {
    if (joints.has(declaration.id)) return true;
    const first = endOf(declaration.bodyId);
    const second = declaration.otherBodyId === null ? null : endOf(declaration.otherBodyId);
    if (!first || (declaration.otherBodyId !== null && !second)) return false;
    worldAnchor ??= rapierWorld.createRigidBody(engine.RigidBodyDesc.fixed());
    const joint = { declaration, rapierJoint: null, isEnabled: false, bodyIndexes: [first.bodyIndex, second?.bodyIndex ?? -1], characterIndexes: [first.characterIndex, second?.characterIndex ?? -1], first, second };
    joints.set(declaration.id, joint);
    setJointEnabled(joint, isEnabled);
    return true;
  }

  function setJointEnabled(joint, isEnabled) {
    if (joint.isEnabled === isEnabled) return;
    joint.isEnabled = isEnabled;
    if (!isEnabled) {
      if (joint.rapierJoint) rapierWorld.removeImpulseJoint(joint.rapierJoint, true);
      joint.rapierJoint = null;
      return;
    }
    const { declaration } = joint;
    const { anchorM, otherAnchorM, axis } = declaration;
    const otherRigidBody = joint.second?.rigidBody ?? worldAnchor;
    let jointData;
    if (declaration.jointKind === "fixed") jointData = engine.JointData.fixed(anchorM, NO_TURN, otherAnchorM, NO_TURN);
    else if (declaration.jointKind === "ball") jointData = engine.JointData.spherical(anchorM, otherAnchorM);
    else if (declaration.jointKind === "hinge") jointData = engine.JointData.revolute(anchorM, otherAnchorM, axis);
    else if (declaration.jointKind === "slider") jointData = engine.JointData.prismatic(anchorM, otherAnchorM, axis);
    else if (declaration.jointKind === "spring") jointData = engine.JointData.spring(declaration.restLengthM, declaration.stiffnessNumber, declaration.dampingNumber, anchorM, otherAnchorM);
    else jointData = engine.JointData.rope(declaration.restLengthM, anchorM, otherAnchorM);
    joint.rapierJoint = rapierWorld.createImpulseJoint(jointData, joint.first.rigidBody, otherRigidBody, true);
    if ((declaration.jointKind === "hinge" || declaration.jointKind === "slider") && declaration.minimumNumber !== null && declaration.maximumNumber !== null) joint.rapierJoint.setLimits(declaration.minimumNumber, declaration.maximumNumber);
  }

  function removeJoint(jointId) {
    const joint = joints.get(jointId);
    if (!joint) return false;
    setJointEnabled(joint, false);
    joints.delete(jointId);
    return true;
  }

  // ---- Characters ----

  const characterHalfSegmentM = world.character.heightM / 2 - world.character.radiusM;
  const isKinematicKind = characterKind.bodyKind === "kinematic";
  const controller = isKinematicKind ? rapierWorld.createCharacterController(CHARACTER_SKIN_M) : null;
  if (controller) {
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setSlideEnabled(true);
    if (world.character.stepHeightM > 0) controller.enableAutostep(world.character.stepHeightM, world.character.radiusM * 0.5, false);
    controller.setMaxSlopeClimbAngle((world.character.maximumSlopeDeg * Math.PI) / 180);
    controller.setMinSlopeSlideAngle?.(((world.character.maximumSlopeDeg + 5) * Math.PI) / 180);
    controller.enableSnapToGround(world.character.stepHeightM > 0 ? world.character.stepHeightM : 0.1);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(currentTuning.characterMassKg ?? 70);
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
    const description = (isKinematicKind ? engine.RigidBodyDesc.kinematicPositionBased() : engine.RigidBodyDesc.dynamic().lockRotations().setLinearDamping(0).setCcdEnabled(true)).setTranslation(feetPositionM.x, feetPositionM.y + world.character.heightM / 2, feetPositionM.z);
    const rigidBody = rapierWorld.createRigidBody(description);
    // No grip of its own, so a character never sticks to a wall it walks along: its feet's hold is in how it's moved.
    // A kinematic character's capsule sits its controller's gap above the body's place: the controller keeps that gap
    // from the ground, so the body stands exactly on it (and one placed exactly on the ground isn't already too close).
    const colliderDescription = engine.ColliderDesc.capsule(characterHalfSegmentM, world.character.radiusM).setTranslation(0, isKinematicKind ? CHARACTER_SKIN_M : 0, 0).setFriction(0).setFrictionCombineRule(engine.CoefficientCombineRule.Min).setRestitution(0).setCollisionGroups(groupsOf(characterLayerIndex)).setActiveEvents(engine.ActiveEvents.COLLISION_EVENTS);
    if (!isKinematicKind) colliderDescription.setMass(currentTuning.characterMassKg ?? 70);
    const collider = rapierWorld.createCollider(colliderDescription, rigidBody);
    ownerByColliderHandle.set(collider.handle, { isCharacter: true, index });
    if (isWaiting) rigidBody.setEnabled(false);
    const character = {
      index,
      id: characterId,
      isWaiting,
      rigidBody,
      collider,
      /** A kinematic character's speed: the engine doesn't keep one for it. */
      velocity: { x: 0, y: 0, z: 0 },
      facingYawRad: 0,
      isGrounded: false,
      airTickCount: 0,
      rideBodyIndex: -1,
      seatIndex: 0,
      layerIndex: characterLayerIndex,
      ownLayerIndex: characterLayerIndex,
      /** The character kind's own fields, by name. */
      own: characterKind.startOwn(stepTools),
    };
    characters[index] = character;
    characterIndexById.set(characterId, index);
    characterKind.onCharacterAdded?.(character, stepTools);
    return index;
  }

  function removeCharacter(index) {
    const character = characters[index];
    if (!character) return false;
    characterKind.onCharacterRemoved?.(character, stepTools);
    for (const [jointId, joint] of joints) if (joint.characterIndexes.includes(index)) removeJoint(jointId);
    ownerByColliderHandle.delete(character.collider.handle);
    rapierWorld.removeRigidBody(character.rigidBody);
    characterIndexById.delete(character.id);
    characters[index] = null;
    return true;
  }

  function setCharacterLayer(character, layerIndex) {
    if (character.layerIndex === layerIndex) return;
    character.layerIndex = layerIndex;
    character.collider.setCollisionGroups(groupsOf(layerIndex));
  }

  /** Puts a character in a body's seat: it rides there, touching nothing, until it's let out. */
  function seat(character, bodyIndex, seatIndex) {
    const body = bodies[bodyIndex];
    if (!body || !body.declaration.seats[seatIndex]) return false;
    character.rideBodyIndex = bodyIndex;
    character.seatIndex = seatIndex;
    setCharacterLayer(character, ridingLayerIndex);
    if (!isKinematicKind) character.rigidBody.setGravityScale(0, false);
    placeRider(character);
    return true;
  }

  function unseat(character) {
    if (character.rideBodyIndex < 0) return;
    character.rideBodyIndex = -1;
    character.seatIndex = 0;
    setCharacterLayer(character, character.ownLayerIndex);
    if (!isKinematicKind) character.rigidBody.setGravityScale(1, true);
  }

  /** A rider goes where its seat went, facing where it faces, moving as it moves. */
  function placeRider(character) {
    const body = bodies[character.rideBodyIndex];
    const seatDeclaration = body?.declaration.seats[character.seatIndex];
    if (!seatDeclaration) return void unseat(character);
    const bodyM = body.rigidBody.translation();
    const rotation = body.rigidBody.rotation();
    const offset = turned(seatDeclaration.positionM, rotation);
    const centerM = { x: bodyM.x + offset.x, y: bodyM.y + offset.y + world.character.heightM / 2, z: bodyM.z + offset.z };
    character.rigidBody.setTranslation(centerM, true);
    const velocity = body.rigidBody.velocityAtPoint(centerM);
    if (isKinematicKind) character.velocity = { x: velocity.x, y: velocity.y, z: velocity.z };
    else character.rigidBody.setLinvel(velocity, true);
    character.facingYawRad = wrapAngleRad(yawOf(rotation) + seatDeclaration.facingYawRad);
    character.isGrounded = true;
    character.airTickCount = 0;
  }

  // ---- Queries, as a character kind and a game ask them ----

  /** Who a collider is: { bodyId, characterId }, or null for something not the world's own. */
  const whoOf = (collider) => {
    const owner = ownerByColliderHandle.get(collider.handle);
    if (!owner) return null;
    return owner.isCharacter ? { bodyId: null, characterId: characters[owner.index]?.id ?? null } : { bodyId: bodies[owner.index]?.declaration.id ?? null, characterId: null };
  };
  /** The groups a query searches with: the layers named (all, when none), as a layer that touches them. */
  const queryGroupsOf = (layerNames) => {
    if (!layerNames) return 0xffffffff;
    let layerMaskNumber = 0;
    for (const name of layerNames) if (layerIndexByName.has(name)) layerMaskNumber |= 1 << layerIndexByName.get(name);
    return ((0xffff << 16) | layerMaskNumber) >>> 0;
  };
  const excludedOf = (exclude) => {
    if (!exclude) return null;
    if (characterIndexById.has(exclude)) return characters[characterIndexById.get(exclude)].rigidBody;
    if (bodyIndexById.has(exclude)) return bodies[bodyIndexById.get(exclude)].rigidBody;
    return null;
  };

  const queries = {
    /** The first thing a ray meets: { bodyId, characterId, pointM, normal, distanceM }, or null. */
    castRay({ fromM, directionM, maximumDistanceM, collisionLayerNames = null, excludedId = null }) {
      const lengthNumber = Math.hypot(directionM.x, directionM.y, directionM.z) || 1;
      const direction = { x: directionM.x / lengthNumber, y: directionM.y / lengthNumber, z: directionM.z / lengthNumber };
      const hit = rapierWorld.castRayAndGetNormal(new engine.Ray(fromM, direction), maximumDistanceM, true, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined);
      if (!hit) return null;
      const distanceM = hit.timeOfImpact;
      return { ...whoOf(hit.collider), pointM: { x: fromM.x + direction.x * distanceM, y: fromM.y + direction.y * distanceM, z: fromM.z + direction.z * distanceM }, normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }, distanceM };
    },
    /** The first thing a ball meets moving along a direction: { bodyId, characterId, pointM, normal, distanceM }, or null. */
    castBall({ fromM, radiusM, directionM, maximumDistanceM, collisionLayerNames = null, excludedId = null }) {
      const lengthNumber = Math.hypot(directionM.x, directionM.y, directionM.z) || 1;
      const direction = { x: directionM.x / lengthNumber, y: directionM.y / lengthNumber, z: directionM.z / lengthNumber };
      const hit = rapierWorld.castShape(fromM, NO_TURN, direction, new engine.Ball(radiusM), 0, maximumDistanceM, true, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined);
      if (!hit) return null;
      // The ball turns nothing, so its own space is the world's turned no way: its witness is from its centre where it stopped.
      const distanceM = hit.time_of_impact;
      const centerM = { x: fromM.x + direction.x * distanceM, y: fromM.y + direction.y * distanceM, z: fromM.z + direction.z * distanceM };
      return { ...whoOf(hit.collider), pointM: { x: centerM.x + hit.witness1.x, y: centerM.y + hit.witness1.y, z: centerM.z + hit.witness1.z }, normal: { x: -hit.normal1.x, y: -hit.normal1.y, z: -hit.normal1.z }, distanceM };
    },
    /** Everything a ball overlaps: [{ bodyId, characterId }]. */
    overlapBall({ centerM, radiusM, collisionLayerNames = null, excludedId = null }) {
      const found = [];
      rapierWorld.intersectionsWithShape(centerM, NO_TURN, new engine.Ball(radiusM), (collider) => {
        const who = whoOf(collider);
        if (who && !found.some((each) => each.bodyId === who.bodyId && each.characterId === who.characterId)) found.push(who);
        return true;
      }, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined);
      return found;
    },
  };

  /**
   * Moves a kinematic character by as much of desiredM as the world lets it: sliding along walls, up steps and
   * slopes it can climb, snapped down to the ground under it. Answers { movedM, isGrounded }.
   */
  function moveAndSlide(character, desiredM) {
    if (!controller) return { movedM: { x: 0, y: 0, z: 0 }, isGrounded: false };
    controller.computeColliderMovement(character.collider, desiredM, engine.QueryFilterFlags.EXCLUDE_SENSORS, groupsOf(character.layerIndex), (collider) => collider.handle !== character.collider.handle);
    const moved = controller.computedMovement();
    const atM = character.rigidBody.translation();
    character.rigidBody.setTranslation({ x: atM.x + moved.x, y: atM.y + moved.y, z: atM.z + moved.z }, true);
    // Its collider goes with it at once: the next character's move (and its own next) sees where it is.
    rapierWorld.propagateModifiedBodyPositionsToColliders();
    return { movedM: { x: moved.x, y: moved.y, z: moved.z }, isGrounded: controller.computedGrounded() };
  }

  /** What a character kind's step reaches: the world's queries, the move, the bodies and characters by id. */
  const stepTools = {
    engine,
    rapierWorld,
    world,
    tickDurationSec,
    get tuning() {
      return currentTuning;
    },
    ...queries,
    moveAndSlide,
    bodies,
    characters,
    bodyIndexById,
    characterIndexById,
    ownerOf: (collider) => ownerByColliderHandle.get(collider.handle) ?? null,
    characterHalfSegmentM,
    get stepCount() {
      return stepCount;
    },
    /** The character kind's own memory for this world (what's held, what changed): its startKindState's answer. */
    kindState: null,
  };
  stepTools.kindState = characterKind.startKindState?.(stepTools) ?? {};

  function stepCharacters(stepContext) {
    for (const character of characters) {
      if (!character || character.isWaiting || character.rideBodyIndex >= 0) continue;
      characterKind.step(character, stepContext.inputOf(character.id) ?? characterKind.idleInput, stepContext);
    }
  }

  /** Notes, for every moving body a character is touching now, that it did: what a character pushes is drawn with it. */
  function noteTouches() {
    for (const character of characters) {
      if (!character || character.isWaiting) continue;
      rapierWorld.contactPairsWith(character.collider, (otherCollider) => {
        const owner = ownerByColliderHandle.get(otherCollider.handle);
        if (!owner || owner.isCharacter || bodies[owner.index]?.motionIndex !== 0) return;
        let isTouching = false;
        rapierWorld.contactPair(character.collider, otherCollider, (manifold) => {
          if (manifold.numContacts() > 0) isTouching = true;
        });
        if (isTouching) (bodies[owner.index].touchStepCountByCharacterIndex ??= new Map()).set(character.index, stepCount);
      });
    }
  }

  function noteHits() {
    eventQueue.drainCollisionEvents((firstHandle, secondHandle, isStarted) => {
      if (!isStarted) return;
      const first = ownerByColliderHandle.get(firstHandle);
      const second = ownerByColliderHandle.get(secondHandle);
      if (!first || !second) return;
      for (const [own, other] of [[first, second], [second, first]]) {
        if (own.isCharacter || bodies[own.index]?.motionIndex !== 0) continue;
        const before = bodies[own.index].velocityBefore;
        const otherBefore = other.isCharacter ? (characters[other.index]?.rigidBody.linvel() ?? { x: 0, y: 0, z: 0 }) : bodies[other.index]?.motionIndex === 0 ? bodies[other.index].velocityBefore : { x: 0, y: 0, z: 0 };
        const hitSpeedMPerSec = Math.hypot(before.x - otherBefore.x, before.y - otherBefore.y, before.z - otherBefore.z);
        if (hitSpeedMPerSec >= MINIMUM_TOLD_HIT_SPEED_M_PER_SEC) hits.push({ bodyIndex: own.index, otherBodyIndex: other.isCharacter ? -1 : other.index, otherCharacterIndex: other.isCharacter ? other.index : -1, speedMPerSec: hitSpeedMPerSec });
      }
    });
  }

  /**
   * One fixed step: ground laid under what moves; vehicles take their drivers' controls; the engine steps the
   * world's substeps, the character kind stepping its characters after the first (or before it, if it asks); riders
   * go where their seats went. stepContext: { tickIndex, isReplay, isInCharge, inputOf(id), emit }.
   */
  function step(stepContext) {
    const worldStepContext = { ...stepTools, ...stepContext };
    // What was written since the last step (the word, a teleport) moves its colliders before anything searches them.
    propagateIfOwed();
    layGround();
    characterKind.beforeWorldStep?.(worldStepContext);
    if (characterKind.isSteppedBeforeWorld) stepCharacters(worldStepContext);
    driveVehicles(stepContext.inputOf);
    for (let substepIndex = 0; substepIndex < world.substepCount; substepIndex += 1) {
      rapierWorld.forEachActiveRigidBody((rigidBody) => {
        const bodyIndex = movingBodyByHandle.get(rigidBody.handle);
        if (bodyIndex === undefined) return;
        const velocity = rigidBody.linvel();
        const before = bodies[bodyIndex].velocityBefore;
        before.x = velocity.x;
        before.y = velocity.y;
        before.z = velocity.z;
      });
      updateVehicles();
      rapierWorld.step(eventQueue);
      noteHits();
      if (substepIndex === 0 && !characterKind.isSteppedBeforeWorld) stepCharacters(worldStepContext);
    }
    stepCount += 1;
    for (const character of characters) if (character && !character.isWaiting && character.rideBodyIndex >= 0) placeRider(character);
    if (tracksTouches) noteTouches();
    characterKind.afterWorldStep?.(worldStepContext);
  }

  // ---- What's shared: each thing's fields, read after a step and written when the word differs ----

  /** A body's fields: its place, rotation, speed and spin, its layer and how it moves now. */
  function readBody(index) {
    const body = bodies[index];
    const { rigidBody } = body;
    const position = rigidBody.translation();
    const rotation = rigidBody.rotation();
    const velocity = rigidBody.linvel();
    const spin = rigidBody.angvel();
    return {
      x: position.x,
      y: position.y,
      z: position.z,
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
      velocityX: velocity.x,
      velocityY: velocity.y,
      velocityZ: velocity.z,
      spinX: spin.x,
      spinY: spin.y,
      spinZ: spin.z,
      layerNumber: body.layerIndex,
      motionNumber: body.motionIndex,
      steerNumber: body.vehicle ? body.vehicle.steerNumber : 0,
    };
  }

  /** Puts a body where readBody's fields say, moving so; at rest when isResting. Its colliders go with it at once. */
  function writeBody(index, fields, isResting = false) {
    const body = bodies[index];
    if (!body || body.declaredMotionIndex === 2) return;
    if (fields.layerNumber !== undefined && fields.layerNumber < world.collisionLayers.length) setBodyLayer(body, fields.layerNumber);
    if (fields.motionNumber !== undefined && fields.motionNumber >= 0 && fields.motionNumber <= 2) setBodyMotion(body, fields.motionNumber);
    const { rigidBody } = body;
    rigidBody.setTranslation({ x: fields.x, y: fields.y, z: fields.z }, false);
    rigidBody.setRotation(fields.rotation, false);
    if (body.vehicle && fields.steerNumber !== undefined) body.vehicle.steerNumber = fields.steerNumber;
    isPropagationOwed = true;
    if (body.motionIndex === 2) return;
    if (isResting && body.motionIndex === 0) {
      rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.sleep();
    } else {
      // Written every step (the wire's numbers), so it mustn't wake what's settling down: only what's asleep and moving now.
      const isMovingNow = fields.velocityX !== 0 || fields.velocityY !== 0 || fields.velocityZ !== 0 || fields.spinX !== 0 || fields.spinY !== 0 || fields.spinZ !== 0;
      const isWoken = rigidBody.isSleeping() && isMovingNow;
      rigidBody.setLinvel({ x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ }, isWoken);
      rigidBody.setAngvel({ x: fields.spinX, y: fields.spinY, z: fields.spinZ }, isWoken);
    }
  }

  /** A character's fields: the piece's own (its place, speed, facing, footing, seat and layer) and its kind's. */
  function readCharacter(index) {
    const character = characters[index];
    const position = character.rigidBody.translation();
    const velocity = isKinematicKind ? character.velocity : character.rigidBody.linvel();
    return {
      x: position.x,
      y: position.y,
      z: position.z,
      velocityX: velocity.x,
      velocityY: velocity.y,
      velocityZ: velocity.z,
      facingYawRad: character.facingYawRad,
      isGrounded: character.isGrounded,
      airTickCount: character.airTickCount,
      rideBodyNumber: character.rideBodyIndex + 1,
      seatIndex: character.seatIndex,
      layerNumber: character.ownLayerIndex,
      ...characterKind.readOwn(character, stepTools),
    };
  }

  /** Puts a character where readCharacter's fields say; at rest when isResting. */
  function writeCharacter(index, fields, isResting = false) {
    const character = characters[index];
    if (!character) return;
    const { rigidBody } = character;
    if (character.isWaiting) {
      character.isWaiting = false;
      rigidBody.setEnabled(true);
    }
    if (fields.layerNumber !== undefined && fields.layerNumber < world.collisionLayers.length && fields.layerNumber !== ridingLayerIndex) character.ownLayerIndex = fields.layerNumber;
    rigidBody.setTranslation({ x: fields.x, y: fields.y, z: fields.z }, false);
    isPropagationOwed = true;
    character.facingYawRad = fields.facingYawRad;
    character.isGrounded = fields.isGrounded;
    character.airTickCount = fields.airTickCount;
    const rideBodyIndex = (fields.rideBodyNumber ?? 0) - 1;
    if (rideBodyIndex >= 0 && bodies[rideBodyIndex]) {
      character.rideBodyIndex = rideBodyIndex;
      character.seatIndex = fields.seatIndex ?? 0;
      setCharacterLayer(character, ridingLayerIndex);
      if (!isKinematicKind) rigidBody.setGravityScale(0, false);
    } else {
      unseat(character);
      setCharacterLayer(character, character.ownLayerIndex);
    }
    characterKind.writeOwn(character, fields, stepTools);
    if (isKinematicKind) character.velocity = isResting ? { x: 0, y: 0, z: 0 } : { x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ };
    else if (isResting && characterKind.canRest?.(character, stepTools) !== false) {
      rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, false);
      rigidBody.sleep();
    } else {
      const isMovingNow = fields.velocityX !== 0 || fields.velocityY !== 0 || fields.velocityZ !== 0;
      rigidBody.setLinvel({ x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ }, rigidBody.isSleeping() && isMovingNow);
    }
  }

  /** Takes other numbers for the world (a setting changed): gravity, how surfaces hold and bounce, how motion dies away. */
  function setTuning(nextTuning) {
    currentTuning = nextTuning;
    rapierWorld.gravity = { x: 0, y: -nextTuning.gravityMPerSecPerSec, z: 0 };
    for (const body of bodies) {
      if (!body) continue;
      for (const collider of body.colliders) {
        collider.setFriction(gripNumberOf(body.declaration));
        collider.setRestitution(bounceNumberOf(body.declaration));
      }
      if (body.motionIndex !== 0) continue;
      body.rigidBody.setLinearDamping(nextTuning.linearDampingNumber);
      body.rigidBody.setAngularDamping(nextTuning.angularDampingNumber);
      body.rigidBody.wakeUp();
    }
    controller?.setCharacterMass(nextTuning.characterMassKg ?? 70);
    characterKind.onTuning?.(nextTuning, stepTools);
  }

  for (const declaration of world.bodies) addBody(declaration);
  for (const declaration of world.joints) addJoint(declaration);
  // Fixed bodies never move, and moving ones start where they're declared: a step settles what the engine knows of them.
  const savedTimestep = rapierWorld.timestep;
  rapierWorld.timestep = 0;
  rapierWorld.step(eventQueue);
  rapierWorld.timestep = savedTimestep;
  eventQueue.clear();

  const simulation = {
    world,
    bodies,
    characters,
    joints,
    bodyIndexById,
    characterIndexById,
    get tuning() {
      return currentTuning;
    },
    tickDurationSec,
    stepTools,
    addBody,
    removeBody,
    addCharacter,
    removeCharacter,
    addJoint,
    removeJoint,
    /** Whether a joint holds now. */
    isJointEnabled: (jointId) => Boolean(joints.get(jointId)?.isEnabled),
    setJointEnabled(jointId, isEnabled) {
      const joint = joints.get(jointId);
      if (joint) setJointEnabled(joint, isEnabled);
    },
    seat,
    unseat,
    step,
    readBody,
    writeBody,
    readCharacter,
    writeCharacter,
    setTuning,
    ...queries,
    /** Lays the ground near a place for the next step, though nothing moves there: a camera looking past, a query far off. */
    keepGroundNear(point) {
      keptPoints.push({ x: point.x, y: point.y, z: point.z });
      keepGroundAround(point, world.groundReachM, stepCount + GROUND_KEPT_STEP_COUNT);
    },
    /** How many tiles of ground are laid now. */
    laidGroundTileCount: () => grounds.reduce((total, ground) => total + ground.tiles.size, 0),
    /** Whether a body is at rest: asleep, so nothing about it changes until something touches it. A fixed one always is. */
    isBodyResting: (index) => bodies[index].motionIndex === 2 || (bodies[index].motionIndex === 0 && bodies[index].rigidBody.isSleeping()),
    isCharacterResting(index) {
      const character = characters[index];
      if (character.rideBodyIndex >= 0) return bodies[character.rideBodyIndex]?.rigidBody.isSleeping() ?? true;
      if (isKinematicKind) return character.isGrounded && character.velocity.x === 0 && character.velocity.y === 0 && character.velocity.z === 0 && characterKind.isResting?.(character, stepTools) !== false;
      return character.rigidBody.isSleeping();
    },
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
    /** Hits since the last call. */
    takeHits() {
      const taken = hits;
      hits = [];
      return taken;
    },
    /** Frees the engine's memory: the simulation is over. */
    dispose() {
      eventQueue.free();
      rapierWorld.free();
    },
  };
  return simulation;
}
