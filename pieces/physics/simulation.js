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
import { MOTION_KINDS, RIDING_LAYER_NAME, refuse } from "./declare.js";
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

/** A moving body lighter than this is small and may be quick: it's watched for passing through things between steps. */
const SMALL_BODY_MASS_KG = 8;
/** How many substeps' travel a small body looks ahead for what it'll meet, and the least it looks. */
const SMALL_BODY_LOOK_AHEAD_NUMBER = 1.5;
const SMALL_BODY_LOOK_AHEAD_MARGIN_M = 0.02;
const MAXIMUM_LOOK_AHEAD_M = 2;
/** The engine's own cap on a wheel's spring, kept for a light vehicle; a heavy one gets this many times its weight on each wheel. */
const DEFAULT_MAXIMUM_SUSPENSION_FORCE_NEWTONS = 6000;
const SUSPENSION_FORCE_HEADROOM_NUMBER = 2.5;

/**
 * Makes a simulation of a world (definePhysicsWorld's answer) on the engine, stepped tickDurationSec at a time.
 * characterKind is how characters move (characters.js); tuning is the world's numbers (gravity, how surfaces grip and
 * bounce, how motion dies away); readDataFile reads a data file where the world opens on a game server. Bodies and
 * characters are known by an index from 0, which is what the wire carries; ids are for the game.
 */
export function createSimulation(engine, world, { tickDurationSec, characterKind, tuning, readDataFile = null, tracksTouches = false, isEachCharacterAlone = false }) {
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
    isSceneOwed = true;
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
    pruneGround();
  }

  /** Every so often, the ground nothing has kept lately is taken up. */
  function pruneGround() {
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
      .setLinearDamping(declaration.linearDampingNumber ?? currentTuning.linearDampingNumber)
      .setAngularDamping(declaration.angularDampingNumber ?? currentTuning.angularDampingNumber);
    const rigidBody = rapierWorld.createRigidBody(description);
    const layerIndex = layerIndexByName.get(declaration.collisionLayerName);
    const body = { index, declaration, rigidBody, colliders: [], motionIndex, declaredMotionIndex: motionIndex, layerIndex, velocityBefore: { x: 0, y: 0, z: 0 }, vehicle: null };
    bodies[index] = body;
    for (const shape of declaration.shapes) {
      if (shape.shapeKind === "heightfield") {
        addGround(body, shape);
        continue;
      }
      if (shape.shapeKind === "mesh" && shape.triangleGroupNumbers) {
        addGroupedMesh(body, shape);
        continue;
      }
      const collider = rapierWorld.createCollider(colliderDescriptionOf(shape).setDensity(1).setFriction(gripNumberOf(declaration)).setRestitution(bounceNumberOf(declaration)).setCollisionGroups(groupsOf(layerIndex)).setActiveEvents(motionIndex === 0 ? engine.ActiveEvents.COLLISION_EVENTS : engine.ActiveEvents.NONE), rigidBody);
      ownerByColliderHandle.set(collider.handle, { isCharacter: false, index });
      body.colliders.push(collider);
    }
    if (motionIndex === 0) {
      // The shapes share the body's mass by how much room each takes.
      body.massAtUnitDensityKg = rigidBody.mass();
      setBodyMass(body, declaration.massKg);
      // A small thing thrown hard would pass through a wall between two steps.
      body.isSmall = declaration.massKg < SMALL_BODY_MASS_KG;
      rigidBody.enableCcd(body.isSmall);
      movingBodyByHandle.set(rigidBody.handle, index);
    }
    if (declaration.wheels.length) body.vehicle = addVehicle(body);
    bodyIndexById.set(declaration.id, index);
    return index;
  }

  /** Triangle groups by number: the colliders of each, switched on and off together. */
  const groupColliders = new Map();
  let offTriangleGroupMaskNumber = 0;
  /** A mesh whose triangles come in groups: a collider for each group, so a door or a bridge can come and go. */
  function addGroupedMesh(body, shape) {
    const { pointsM, triangleIndices } = dataOf(shape, readDataFile);
    const groupNumbers = shape.triangleGroupNumbers;
    if (groupNumbers.length !== triangleIndices.length / 3) refuse("bad_body", `${body.declaration.id}'s mesh has ${triangleIndices.length / 3} triangles and ${groupNumbers.length} triangleGroupNumbers.`, "triangleGroupNumbers", "Give one group number for each of the mesh's triangles.");
    const countByGroup = new Map();
    for (const groupNumber of groupNumbers) countByGroup.set(groupNumber, (countByGroup.get(groupNumber) ?? 0) + 1);
    for (const [groupNumber, triangleCount] of countByGroup) {
      const groupIndices = new Uint32Array(triangleCount * 3);
      let writtenCount = 0;
      for (let triangleIndex = 0; triangleIndex < groupNumbers.length; triangleIndex += 1) {
        if (groupNumbers[triangleIndex] !== groupNumber) continue;
        groupIndices.set(triangleIndices.subarray(triangleIndex * 3, triangleIndex * 3 + 3), writtenCount);
        writtenCount += 3;
      }
      const description = engine.ColliderDesc.trimesh(pointsM, groupIndices).setTranslation(shape.positionM.x, shape.positionM.y, shape.positionM.z).setRotation(shape.rotation);
      const collider = rapierWorld.createCollider(description.setFriction(gripNumberOf(body.declaration)).setRestitution(bounceNumberOf(body.declaration)).setCollisionGroups(groupsOf(body.layerIndex)), body.rigidBody);
      ownerByColliderHandle.set(collider.handle, { isCharacter: false, index: body.index });
      body.colliders.push(collider);
      if (groupNumber === 0) continue;
      if (!groupColliders.has(groupNumber)) groupColliders.set(groupNumber, []);
      groupColliders.get(groupNumber).push(collider);
      collider.setEnabled(!(offTriangleGroupMaskNumber & (1 << (groupNumber - 1))));
    }
  }
  /** Which triangle groups are off: a bit for each, group 1 the lowest. */
  function setOffTriangleGroups(maskNumber) {
    if (maskNumber === offTriangleGroupMaskNumber) return;
    offTriangleGroupMaskNumber = maskNumber;
    for (const [groupNumber, colliders] of groupColliders) for (const collider of colliders) collider.setEnabled(!(maskNumber & (1 << (groupNumber - 1))));
    isSceneOwed = true;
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

  /** Makes a moving body this heavy, its shapes sharing it by how much room each takes: what rides in a cart weighs on it. */
  function setBodyMass(body, massKg) {
    if (body.massKg === massKg || !(body.massAtUnitDensityKg > 0)) return;
    body.massKg = massKg;
    const densityNumber = massKg / body.massAtUnitDensityKg;
    for (const collider of body.colliders) collider.setDensity(densityNumber);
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
      // The engine scales a spring's force by the body's mass: a heavy truck needs more than its 6,000 N cap, or it sits on its stops.
      controller.setWheelMaxSuspensionForce(wheelIndex, vehicle.maximumSuspensionForceNewtons ?? Math.max(DEFAULT_MAXIMUM_SUSPENSION_FORCE_NEWTONS, (SUSPENSION_FORCE_HEADROOM_NUMBER * body.declaration.massKg * currentTuning.gravityMPerSecPerSec) / body.declaration.wheels.length));
    });
    // What the wheels stand on: the layers named, or every layer the vehicle touches but characters'. Never a character, never itself.
    const wheelLayerNames = vehicle.wheelCollisionLayerNames ?? world.collisionLayers.filter((layer) => layer.name !== "character" && layer.name !== RIDING_LAYER_NAME && world.collisionLayers[body.layerIndex].touchedNames.includes(layer.name)).map((layer) => layer.name);
    let wheelLayerMaskNumber = 0;
    for (const name of wheelLayerNames) {
      if (!layerIndexByName.has(name)) refuse("bad_body", `${body.declaration.id}'s vehicle.wheelCollisionLayerNames names "${name}", which isn't one of the world's collisionLayers.`, "vehicle.wheelCollisionLayerNames", `Use the world's collisionLayers: ${world.collisionLayers.map((layer) => layer.name).join(", ")}.`);
      wheelLayerMaskNumber |= 1 << layerIndexByName.get(name);
    }
    return { controller, engineNumber: 0, steerNumber: 0, brakeNumber: 0, wheelGroupsNumber: (((0xffff << 16) | wheelLayerMaskNumber) >>> 0) };
  }

  /** Sets each vehicle's controls from its driver's input, or lets it roll with none. */
  function driveVehicles(worldStepContext) {
    const { inputOf } = worldStepContext;
    for (const body of bodies) {
      if (!body?.vehicle) continue;
      const driver = characters.find((character) => character && character.rideBodyIndex === body.index && character.seatIndex === 0);
      const controls = driver ? characterKind.vehicleControls(inputOf(driver.id) ?? characterKind.idleInput, { bodyId: body.declaration.id, ...stepTools.bodyState(body.declaration.id) }, worldStepContext) : { engineNumber: 0, steerNumber: 0, brakeNumber: 0 };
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
      body.vehicle.controller.updateVehicle(substepDurationSec, engine.QueryFilterFlags.EXCLUDE_SENSORS, body.vehicle.wheelGroupsNumber, (collider) => {
        const owner = ownerByColliderHandle.get(collider.handle);
        return !owner?.isCharacter && owner?.index !== body.index;
      });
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
    controller.setApplyImpulsesToDynamicBodies(characterKind.canPushBodies !== false);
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

  /**
   * A hit as a query answers it, written into the caller's own object when it gives one (a game casting thousands of
   * rays a second keeps one), else a new one.
   */
  function hitInto(into, collider, pointX, pointY, pointZ, normalX, normalY, normalZ, distanceM) {
    const hit = into ?? { bodyId: null, characterId: null, pointM: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distanceM: 0 };
    const who = whoOf(collider);
    hit.bodyId = who?.bodyId ?? null;
    hit.characterId = who?.characterId ?? null;
    hit.pointM ??= { x: 0, y: 0, z: 0 };
    hit.normal ??= { x: 0, y: 0, z: 0 };
    hit.pointM.x = pointX;
    hit.pointM.y = pointY;
    hit.pointM.z = pointZ;
    hit.normal.x = normalX;
    hit.normal.y = normalY;
    hit.normal.z = normalZ;
    hit.distanceM = distanceM;
    return hit;
  }
  /** A shape moved along a direction: the first thing it meets, or null. Its own space is turned by rotation. */
  function castShapeQuery(shape, rotation, { fromM, directionM, maximumDistanceM, collisionLayerNames = null, excludedId = null, isStoppedAtPenetration = true }, into) {
    const lengthNumber = Math.hypot(directionM.x, directionM.y, directionM.z) || 1;
    const direction = { x: directionM.x / lengthNumber, y: directionM.y / lengthNumber, z: directionM.z / lengthNumber };
    const hit = rapierWorld.castShape(fromM, rotation, direction, shape, 0, maximumDistanceM, isStoppedAtPenetration, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined, queryPredicate);
    if (!hit) return null;
    const distanceM = hit.time_of_impact;
    // The point and the normal are the hit collider's own (its surface there, facing out toward the shape): put into the world by its place and turn.
    const colliderAtM = hit.collider.translation();
    const colliderRotation = hit.collider.rotation();
    const witness = turned(hit.witness1, colliderRotation);
    const normal = turned(hit.normal1, colliderRotation);
    return hitInto(into, hit.collider, colliderAtM.x + witness.x, colliderAtM.y + witness.y, colliderAtM.z + witness.z, normal.x, normal.y, normal.z, distanceM);
  }
  /** A capsule standing up (or turned by rotation), as the engine takes it: its height is the whole, round ends included. */
  const capsuleOf = (radiusM, heightM) => new engine.Capsule(Math.max(heightM / 2 - radiusM, 0), radiusM);

  // Over a level, where each character moves alone, the level's searches see the level: a character's place there is no one's to find.
  const queryPredicate = isEachCharacterAlone ? (collider) => !ownerByColliderHandle.get(collider.handle)?.isCharacter : undefined;
  const queries = {
    /** The first thing a ray meets: { bodyId, characterId, pointM, normal, distanceM }, or null. With into, written there. */
    castRay({ fromM, directionM, maximumDistanceM, collisionLayerNames = null, excludedId = null }, into = null) {
      const lengthNumber = Math.hypot(directionM.x, directionM.y, directionM.z) || 1;
      const direction = { x: directionM.x / lengthNumber, y: directionM.y / lengthNumber, z: directionM.z / lengthNumber };
      const hit = rapierWorld.castRayAndGetNormal(new engine.Ray(fromM, direction), maximumDistanceM, true, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined, queryPredicate);
      if (!hit) return null;
      const distanceM = hit.timeOfImpact;
      return hitInto(into, hit.collider, fromM.x + direction.x * distanceM, fromM.y + direction.y * distanceM, fromM.z + direction.z * distanceM, hit.normal.x, hit.normal.y, hit.normal.z, distanceM);
    },
    /** The first thing a ball meets moving along a direction: { bodyId, characterId, pointM, normal, distanceM }, or null. With into, written there. */
    castBall(query, into = null) {
      return castShapeQuery(new engine.Ball(query.radiusM), NO_TURN, query, into);
    },
    /** The first thing a capsule (standing up, or turned by rotation) meets moving along a direction, or null. With into, written there. */
    castCapsule(query, into = null) {
      return castShapeQuery(capsuleOf(query.radiusM, query.heightM), query.rotation ?? NO_TURN, query, into);
    },
    /**
     * Where a capsule (standing up, or turned by rotation) touches the world: each contact's body or character, its
     * point, the surface's normal there (pointing out of it, toward the capsule) and how deep the capsule is in it
     * (depthM, above 0 when it overlaps). The way a game's own movement pushes out of walls and stands on slopes.
     */
    overlapCapsule({ centerM, radiusM, heightM, rotation = NO_TURN, collisionLayerNames = null, excludedId = null, marginM = 0 }) {
      const shape = capsuleOf(radiusM, heightM);
      const contacts = [];
      rapierWorld.intersectionsWithShape(centerM, rotation, marginM > 0 ? capsuleOf(radiusM + marginM, heightM + marginM * 2) : shape, (collider) => {
        const contact = collider.contactShape(shape, centerM, rotation, marginM);
        if (!contact) return true;
        const who = whoOf(collider);
        contacts.push({ bodyId: who?.bodyId ?? null, characterId: who?.characterId ?? null, pointM: { x: contact.point1.x, y: contact.point1.y, z: contact.point1.z }, normal: { x: contact.normal1.x, y: contact.normal1.y, z: contact.normal1.z }, depthM: -contact.distance });
        return true;
      }, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined, queryPredicate);
      return contacts;
    },
    /** Everything a ball overlaps: [{ bodyId, characterId }]. */
    overlapBall({ centerM, radiusM, collisionLayerNames = null, excludedId = null }) {
      const found = [];
      rapierWorld.intersectionsWithShape(centerM, NO_TURN, new engine.Ball(radiusM), (collider) => {
        const who = whoOf(collider);
        if (who && !found.some((each) => each.bodyId === who.bodyId && each.characterId === who.characterId)) found.push(who);
        return true;
      }, engine.QueryFilterFlags.EXCLUDE_SENSORS, queryGroupsOf(collisionLayerNames), undefined, excludedOf(excludedId) ?? undefined, queryPredicate);
      return found;
    },
  };

  /**
   * Moves a kinematic character by as much of desiredM as the world lets it: sliding along walls, up steps and
   * slopes it can climb, snapped down to the ground under it. Answers { movedM, isGrounded }.
   */
  function moveAndSlide(character, desiredM) {
    if (!controller) return { movedM: { x: 0, y: 0, z: 0 }, isGrounded: false };
    // Characters that each move alone (each player predicts only their own) walk through each other: where another is stands differently in every game.
    controller.computeColliderMovement(character.collider, desiredM, engine.QueryFilterFlags.EXCLUDE_SENSORS, groupsOf(character.layerIndex), isEachCharacterAlone ? (collider) => !ownerByColliderHandle.get(collider.handle)?.isCharacter : (collider) => collider.handle !== character.collider.handle);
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
    /** A body as the world has it now, read only: { positionM, rotation, velocityMPerSec, spinRadPerSec, massKg, motionKind, collisionLayerName, isResting }, or null. */
    bodyState(bodyId) {
      const body = bodies[bodyIndexById.get(bodyId)];
      if (!body) return null;
      const fields = readBody(body.index);
      return { positionM: { x: fields.x, y: fields.y, z: fields.z }, rotation: fields.rotation, velocityMPerSec: { x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ }, spinRadPerSec: { x: fields.spinX, y: fields.spinY, z: fields.spinZ }, massKg: body.massKg ?? null, motionKind: MOTION_KINDS[body.motionIndex], collisionLayerName: world.collisionLayers[body.layerIndex].name, isResting: simulation.isBodyResting(body.index) };
    },
    /** A character as the world has it now, read only: { positionM (its feet), velocityMPerSec, facingYawRad, isGrounded, rideBodyId, collisionLayerName, own }, or null. */
    characterState(characterId) {
      const character = characters[characterIndexById.get(characterId)];
      if (!character) return null;
      const centerM = character.rigidBody.translation();
      const velocity = isKinematicKind ? character.velocity : character.rigidBody.linvel();
      return { positionM: { x: centerM.x, y: centerM.y - world.character.heightM / 2, z: centerM.z }, velocityMPerSec: { x: velocity.x, y: velocity.y, z: velocity.z }, facingYawRad: character.facingYawRad, isGrounded: character.isGrounded, rideBodyId: bodies[character.rideBodyIndex]?.declaration.id ?? null, collisionLayerName: world.collisionLayers[character.ownLayerIndex].name, own: character.own };
    },
    /**
     * Ties or lets go a joint from a step (a press that takes a cart's handles), so it's run again exactly on a
     * replay. Answers false for a joint that isn't here.
     */
    setJoint(jointId, changes) {
      if (!joints.has(jointId) || typeof changes?.isEnabled !== "boolean") return false;
      setJointEnabled(joints.get(jointId), changes.isEnabled);
      return true;
    },
    /** Puts a character on one of the world's collision layers from its step (walking through his own cart while he holds it). */
    setLayer(character, collisionLayerName) {
      const layerIndex = layerIndexByName.get(collisionLayerName);
      if (layerIndex === undefined || collisionLayerName === RIDING_LAYER_NAME) refuse("bad_argument", `setLayer was given ${JSON.stringify(collisionLayerName)}.`, "collisionLayerName", `Use one of the world's collisionLayers: ${world.collisionLayers.filter((layer) => layer.name !== RIDING_LAYER_NAME).map((layer) => layer.name).join(", ")}.`);
      character.ownLayerIndex = layerIndex;
      if (character.rideBodyIndex < 0) setCharacterLayer(character, layerIndex);
    },
  };
  stepTools.kindState = characterKind.startKindState?.(stepTools) ?? {};

  // The kind's own fields that go on the wire: a step that changes any of them leaves its character awake, so they're sent.
  const sharedOwnNames = characterKind.stateFields.filter((field) => field.isShared !== false && typeof field.name === "string").map((field) => field.name);
  const sharedOwnOf = (character) => {
    if (!sharedOwnNames.length) return null;
    const own = characterKind.readOwn(character, stepTools) ?? {};
    return sharedOwnNames.map((name) => (own[name] !== null && typeof own[name] === "object" ? JSON.stringify(own[name]) : own[name]));
  };
  const isSameOwn = (before, after) => before === null || after.every((fieldValue, fieldIndex) => fieldValue === before[fieldIndex]);

  function stepCharacters(stepContext) {
    for (const character of characters) {
      if (!character || character.isWaiting) continue;
      const input = stepContext.inputOf(character.id) ?? characterKind.idleInput;
      const ownBefore = sharedOwnOf(character);
      // A rider goes where its seat goes: its kind may keep its own fields going there (stamina back on a drive).
      if (character.rideBodyIndex >= 0) characterKind.stepRiding?.(character, input, stepContext);
      else {
        const startM = isKinematicKind && world.substepCount > 1 && !characterKind.isSteppedBeforeWorld ? character.rigidBody.translation() : null;
        characterKind.step(character, input, stepContext);
        if (startM) noteKinematicMove(character, startM);
      }
      character.isOwnChanged = ownBefore !== null && !isSameOwn(ownBefore, sharedOwnOf(character));
    }
  }

  /**
   * A kinematic character is put where it goes at once, so the characters after it see it there; but the engine then
   * sees it standing still, and what it pushes or pulls on a joint is shoved, not carried. So it goes back to where
   * the step's first substep would have it, and moves the rest of the way through the substeps left, at its speed.
   */
  const movedCharacters = [];
  function noteKinematicMove(character, startM) {
    const endM = character.rigidBody.translation();
    if (startM.x === endM.x && startM.y === endM.y && startM.z === endM.z) return;
    character.moveStartM = { x: startM.x, y: startM.y, z: startM.z };
    character.moveEndM = { x: endM.x, y: endM.y, z: endM.z };
    movedCharacters.push(character);
  }
  function placeMovedCharacters(substepIndex) {
    if (!movedCharacters.length) return;
    const isFirst = substepIndex === 1;
    for (const character of movedCharacters) {
      const { moveStartM: startM, moveEndM: endM } = character;
      const along = (fractionNumber) => ({ x: startM.x + (endM.x - startM.x) * fractionNumber, y: startM.y + (endM.y - startM.y) * fractionNumber, z: startM.z + (endM.z - startM.z) * fractionNumber });
      if (isFirst) character.rigidBody.setTranslation(along(substepIndex / world.substepCount), false);
      character.rigidBody.setNextKinematicTranslation(along((substepIndex + 1) / world.substepCount));
    }
    if (isFirst) rapierWorld.propagateModifiedBodyPositionsToColliders();
    if (substepIndex === world.substepCount - 1) movedCharacters.length = 0;
  }

  /**
   * One step of one character on its own, against the world as it stands (nothing else moves): for characters each
   * player predicts alone over a level, a shooter's soldiers. The world's own count moves on once a step.
   */
  let lastAloneTickIndex = -Infinity;
  /**
   * Where nothing is stepped (characters over a level), the engine's searches see a change to what's there (ground
   * laid, a group switched) only after a step: one of no time at all, run when something changed.
   */
  let isSceneOwed = true;
  function refreshScene() {
    if (!isSceneOwed) return;
    isSceneOwed = false;
    const savedTimestep = rapierWorld.timestep;
    rapierWorld.timestep = 0;
    rapierWorld.step(eventQueue);
    rapierWorld.timestep = savedTimestep;
    eventQueue.clear();
  }
  function stepCharacterAlone(index, input, stepContext) {
    const character = characters[index];
    if (!character) return;
    if (stepContext.tickIndex > lastAloneTickIndex) {
      lastAloneTickIndex = stepContext.tickIndex;
      stepCount += 1;
      pruneGround();
    }
    propagateIfOwed();
    if (grounds.length) keepGroundAround(character.rigidBody.translation(), world.groundReachM, stepCount + GROUND_KEPT_STEP_COUNT);
    refreshScene();
    characterKind.step(character, input, stepContext);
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
    driveVehicles(worldStepContext);
    for (let substepIndex = 0; substepIndex < world.substepCount; substepIndex += 1) {
      if (substepIndex > 0 && !characterKind.isSteppedBeforeWorld) placeMovedCharacters(substepIndex);
      rapierWorld.forEachActiveRigidBody((rigidBody) => {
        const bodyIndex = movingBodyByHandle.get(rigidBody.handle);
        if (bodyIndex === undefined) return;
        const velocity = rigidBody.linvel();
        const before = bodies[bodyIndex].velocityBefore;
        before.x = velocity.x;
        before.y = velocity.y;
        before.z = velocity.z;
        // A small quick thing looks ahead as far as it goes in a substep, and a little more: the engine's own
        // continuous collision misses heightfield ground, so a 7 cm apple at 4 m/s would fall through it.
        if (bodies[bodyIndex].isSmall) rigidBody.setSoftCcdPrediction(Math.min(Math.hypot(velocity.x, velocity.y, velocity.z) * substepDurationSec * SMALL_BODY_LOOK_AHEAD_NUMBER + SMALL_BODY_LOOK_AHEAD_MARGIN_M, MAXIMUM_LOOK_AHEAD_M));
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
      massKg: body.massKg ?? 0,
    };
  }

  /** Puts a body where readBody's fields say, moving so; at rest when isResting. Its colliders go with it at once. */
  function writeBody(index, fields, isResting = false) {
    const body = bodies[index];
    if (!body || body.declaredMotionIndex === 2) return;
    if (fields.layerNumber !== undefined && fields.layerNumber < world.collisionLayers.length) setBodyLayer(body, fields.layerNumber);
    if (fields.motionNumber !== undefined && fields.motionNumber >= 0 && fields.motionNumber <= 2) setBodyMotion(body, fields.motionNumber);
    // Only a real change: the wire's grain (a hundredth of a kilogram) on a declared mass is the same body.
    if (fields.massKg > 0 && body.massKg && Math.abs(fields.massKg - body.massKg) > 0.006) setBodyMass(body, fields.massKg);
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
      body.rigidBody.setLinearDamping(body.declaration.linearDampingNumber ?? nextTuning.linearDampingNumber);
      body.rigidBody.setAngularDamping(body.declaration.angularDampingNumber ?? nextTuning.angularDampingNumber);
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
    stepCharacterAlone,
    refreshScene,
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
    /** A vehicle's wheels as they hang now: [{ suspensionM, spinRad, steerRad, isOnGround }], each how far its spring reaches, how far round it's turned, its steering, and whether it touches anything. Empty for a body without wheels. */
    wheelStates(bodyId) {
      const body = bodies[bodyIndexById.get(bodyId)];
      if (!body?.vehicle) return [];
      const { controller } = body.vehicle;
      return body.declaration.wheels.map((wheel, wheelIndex) => ({ suspensionM: controller.wheelSuspensionLength(wheelIndex) ?? wheel.suspensionRestM, spinRad: controller.wheelRotation(wheelIndex) ?? 0, steerRad: controller.wheelSteering(wheelIndex) ?? 0, isOnGround: Boolean(controller.wheelIsInContact(wheelIndex)) }));
    },
    setOffTriangleGroups,
    /** Which triangle groups are off now: a bit for each, group 1 the lowest. */
    offTriangleGroupMaskNumber: () => offTriangleGroupMaskNumber,
    /** How many tiles of ground are laid now. */
    laidGroundTileCount: () => grounds.reduce((total, ground) => total + ground.tiles.size, 0),
    /** Whether a body is at rest: asleep, so nothing about it changes until something touches it. A fixed one always is. */
    isBodyResting: (index) => bodies[index].motionIndex === 2 || (bodies[index].motionIndex === 0 && bodies[index].rigidBody.isSleeping()),
    isCharacterResting(index) {
      const character = characters[index];
      // A step that changed the kind's own fields (taking a cart's handles, breath coming back) wakes it, so they're sent.
      if (character.isOwnChanged) return false;
      // A rider rests with its vehicle.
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
