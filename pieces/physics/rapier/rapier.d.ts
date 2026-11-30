/**
 * Types for the engine this piece ships (Rapier 0.19.3, rapier.js beside this file), for a game that reaches it through
 * physicsEngine() or a character kind's stepContext.engine. They cover what a game asks of the engine most (the world,
 * bodies, colliders, rays and shape casts, joints, the character and vehicle controllers); anything else is there too,
 * typed loosely. Rapier is Apache-2.0 licensed (LICENSE.txt beside this file).
 */
export interface Vector {
  x: number;
  y: number;
  z: number;
}
export interface Rotation {
  x: number;
  y: number;
  z: number;
  w: number;
}

export declare const ENGINE_VERSION: string;

export declare enum RigidBodyType {
  Dynamic = 0,
  Fixed = 1,
  KinematicPositionBased = 2,
  KinematicVelocityBased = 3,
}

export declare enum QueryFilterFlags {
  EXCLUDE_FIXED = 1,
  EXCLUDE_KINEMATIC = 2,
  EXCLUDE_DYNAMIC = 4,
  EXCLUDE_SENSORS = 8,
  EXCLUDE_SOLIDS = 16,
  ONLY_DYNAMIC = 3,
  ONLY_KINEMATIC = 5,
  ONLY_FIXED = 6,
}

export declare class RigidBody {
  readonly handle: number;
  translation(): Vector;
  rotation(): Rotation;
  linvel(): Vector;
  angvel(): Vector;
  mass(): number;
  setTranslation(translation: Vector, wakeUp: boolean): void;
  setRotation(rotation: Rotation, wakeUp: boolean): void;
  setLinvel(velocity: Vector, wakeUp: boolean): void;
  setAngvel(velocity: Vector, wakeUp: boolean): void;
  setNextKinematicTranslation(translation: Vector): void;
  setNextKinematicRotation(rotation: Rotation): void;
  applyImpulse(impulse: Vector, wakeUp: boolean): void;
  applyImpulseAtPoint(impulse: Vector, point: Vector, wakeUp: boolean): void;
  addForce(force: Vector, wakeUp: boolean): void;
  resetForces(wakeUp: boolean): void;
  velocityAtPoint(point: Vector): Vector;
  setGravityScale(scale: number, wakeUp: boolean): void;
  setBodyType(type: RigidBodyType, wakeUp: boolean): void;
  isSleeping(): boolean;
  isDynamic(): boolean;
  isFixed(): boolean;
  isKinematic(): boolean;
  sleep(): void;
  wakeUp(): void;
  setEnabled(isEnabled: boolean): void;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  finalizeDeserialization(...args: any[]): any;
  isValid(...args: any[]): any;
  lockTranslations(...args: any[]): any;
  lockRotations(...args: any[]): any;
  setEnabledTranslations(...args: any[]): any;
  restrictTranslations(...args: any[]): any;
  setEnabledRotations(...args: any[]): any;
  restrictRotations(...args: any[]): any;
  dominanceGroup(...args: any[]): any;
  setDominanceGroup(...args: any[]): any;
  additionalSolverIterations(...args: any[]): any;
  setAdditionalSolverIterations(...args: any[]): any;
  enableCcd(...args: any[]): any;
  setSoftCcdPrediction(...args: any[]): any;
  softCcdPrediction(...args: any[]): any;
  nextTranslation(...args: any[]): any;
  nextRotation(...args: any[]): any;
  gravityScale(...args: any[]): any;
  effectiveInvMass(...args: any[]): any;
  invMass(...args: any[]): any;
  localCom(...args: any[]): any;
  worldCom(...args: any[]): any;
  invPrincipalInertia(...args: any[]): any;
  principalInertia(...args: any[]): any;
  principalInertiaLocalFrame(...args: any[]): any;
  effectiveWorldInvInertia(...args: any[]): any;
  effectiveAngularInertia(...args: any[]): any;
  isCcdEnabled(...args: any[]): any;
  numColliders(...args: any[]): any;
  collider(...args: any[]): any;
  isEnabled(...args: any[]): any;
  bodyType(...args: any[]): any;
  isMoving(...args: any[]): any;
  linearDamping(...args: any[]): any;
  angularDamping(...args: any[]): any;
  setLinearDamping(...args: any[]): any;
  recomputeMassPropertiesFromColliders(...args: any[]): any;
  setAdditionalMass(...args: any[]): any;
  setAdditionalMassProperties(...args: any[]): any;
  setAngularDamping(...args: any[]): any;
  resetTorques(...args: any[]): any;
  addTorque(...args: any[]): any;
  applyTorqueImpulse(...args: any[]): any;
  addForceAtPoint(...args: any[]): any;
  userForce(...args: any[]): any;
  userTorque(...args: any[]): any;
}

export declare class Collider {
  readonly handle: number;
  parent(): RigidBody | null;
  translation(): Vector;
  rotation(): Rotation;
  setCollisionGroups(groups: number): void;
  collisionGroups(): number;
  setFriction(friction: number): void;
  setRestitution(restitution: number): void;
  setSensor(isSensor: boolean): void;
  setEnabled(isEnabled: boolean): void;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  finalizeDeserialization(...args: any[]): any;
  ensureShapeIsCached(...args: any[]): any;
  readonly shape: any;
  clearShapeCache(...args: any[]): any;
  isValid(...args: any[]): any;
  translationWrtParent(...args: any[]): any;
  rotationWrtParent(...args: any[]): any;
  isSensor(...args: any[]): any;
  setShape(...args: any[]): any;
  isEnabled(...args: any[]): any;
  frictionCombineRule(...args: any[]): any;
  setFrictionCombineRule(...args: any[]): any;
  restitutionCombineRule(...args: any[]): any;
  setRestitutionCombineRule(...args: any[]): any;
  setSolverGroups(...args: any[]): any;
  contactSkin(...args: any[]): any;
  setContactSkin(...args: any[]): any;
  activeHooks(...args: any[]): any;
  setActiveHooks(...args: any[]): any;
  activeEvents(...args: any[]): any;
  setActiveEvents(...args: any[]): any;
  activeCollisionTypes(...args: any[]): any;
  setContactForceEventThreshold(...args: any[]): any;
  contactForceEventThreshold(...args: any[]): any;
  setActiveCollisionTypes(...args: any[]): any;
  setDensity(...args: any[]): any;
  setMass(...args: any[]): any;
  setMassProperties(...args: any[]): any;
  setTranslation(...args: any[]): any;
  setTranslationWrtParent(...args: any[]): any;
  setRotation(...args: any[]): any;
  setRotationWrtParent(...args: any[]): any;
  shapeType(...args: any[]): any;
  halfExtents(...args: any[]): any;
  setHalfExtents(...args: any[]): any;
  radius(...args: any[]): any;
  setRadius(...args: any[]): any;
  roundRadius(...args: any[]): any;
  setRoundRadius(...args: any[]): any;
  halfHeight(...args: any[]): any;
  setHalfHeight(...args: any[]): any;
  setVoxel(...args: any[]): any;
  propagateVoxelChange(...args: any[]): any;
  combineVoxelStates(...args: any[]): any;
  vertices(...args: any[]): any;
  indices(...args: any[]): any;
  heightfieldHeights(...args: any[]): any;
  heightfieldScale(...args: any[]): any;
  heightfieldNRows(...args: any[]): any;
  heightfieldNCols(...args: any[]): any;
  friction(...args: any[]): any;
  restitution(...args: any[]): any;
  density(...args: any[]): any;
  mass(...args: any[]): any;
  volume(...args: any[]): any;
  solverGroups(...args: any[]): any;
  containsPoint(...args: any[]): any;
  projectPoint(...args: any[]): any;
  intersectsRay(...args: any[]): any;
  castShape(...args: any[]): any;
  castCollider(...args: any[]): any;
  intersectsShape(...args: any[]): any;
  contactShape(...args: any[]): any;
  contactCollider(...args: any[]): any;
  castRay(...args: any[]): any;
  castRayAndGetNormal(...args: any[]): any;
}

export declare class RigidBodyDesc {
  static dynamic(): RigidBodyDesc;
  static fixed(): RigidBodyDesc;
  static kinematicPositionBased(): RigidBodyDesc;
  static kinematicVelocityBased(): RigidBodyDesc;
  setTranslation(x: number, y: number, z: number): RigidBodyDesc;
  setRotation(rotation: Rotation): RigidBodyDesc;
  setLinearDamping(damping: number): RigidBodyDesc;
  setAngularDamping(damping: number): RigidBodyDesc;
  lockRotations(): RigidBodyDesc;
  setCcdEnabled(isEnabled: boolean): RigidBodyDesc;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  static newDynamic(...args: any[]): any;
  static newKinematicPositionBased(...args: any[]): any;
  static newKinematicVelocityBased(...args: any[]): any;
  static newStatic(...args: any[]): any;
  setDominanceGroup(...args: any[]): any;
  setAdditionalSolverIterations(...args: any[]): any;
  setEnabled(...args: any[]): any;
  setGravityScale(...args: any[]): any;
  setAdditionalMass(...args: any[]): any;
  setLinvel(...args: any[]): any;
  setAngvel(...args: any[]): any;
  setAdditionalMassProperties(...args: any[]): any;
  enabledTranslations(...args: any[]): any;
  restrictTranslations(...args: any[]): any;
  lockTranslations(...args: any[]): any;
  enabledRotations(...args: any[]): any;
  restrictRotations(...args: any[]): any;
  setCanSleep(...args: any[]): any;
  setSleeping(...args: any[]): any;
  setSoftCcdPrediction(...args: any[]): any;
  setUserData(...args: any[]): any;
}

export declare class ColliderDesc {
  static cuboid(halfX: number, halfY: number, halfZ: number): ColliderDesc;
  static ball(radius: number): ColliderDesc;
  static capsule(halfHeight: number, radius: number): ColliderDesc;
  static cylinder(halfHeight: number, radius: number): ColliderDesc;
  static convexHull(points: Float32Array): ColliderDesc | null;
  static trimesh(points: Float32Array, indices: Uint32Array): ColliderDesc;
  static heightfield(rowCount: number, columnCount: number, heights: Float32Array, scale: Vector): ColliderDesc;
  setTranslation(x: number, y: number, z: number): ColliderDesc;
  setRotation(rotation: Rotation): ColliderDesc;
  setDensity(density: number): ColliderDesc;
  setMass(mass: number): ColliderDesc;
  setFriction(friction: number): ColliderDesc;
  setRestitution(restitution: number): ColliderDesc;
  setSensor(isSensor: boolean): ColliderDesc;
  setCollisionGroups(groups: number): ColliderDesc;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  static segment(...args: any[]): any;
  static triangle(...args: any[]): any;
  static roundTriangle(...args: any[]): any;
  static polyline(...args: any[]): any;
  static voxels(...args: any[]): any;
  static roundCuboid(...args: any[]): any;
  static roundCylinder(...args: any[]): any;
  static cone(...args: any[]): any;
  static roundCone(...args: any[]): any;
  static convexMesh(...args: any[]): any;
  static roundConvexHull(...args: any[]): any;
  static roundConvexMesh(...args: any[]): any;
  setEnabled(...args: any[]): any;
  setContactSkin(...args: any[]): any;
  setMassProperties(...args: any[]): any;
  setFrictionCombineRule(...args: any[]): any;
  setRestitutionCombineRule(...args: any[]): any;
  setSolverGroups(...args: any[]): any;
  setActiveHooks(...args: any[]): any;
  setActiveEvents(...args: any[]): any;
  setActiveCollisionTypes(...args: any[]): any;
  setContactForceEventThreshold(...args: any[]): any;
}

export declare class Ray {
  constructor(origin: Vector, direction: Vector);
  origin: Vector;
  dir: Vector;
  // Typed loosely: the rest of the engine's own.
  pointAt(...args: any[]): any;
}
export declare class Ball {
  constructor(radius: number);
  // Typed loosely: the rest of the engine's own.
  intoRaw(...args: any[]): any;
}
export declare class Cuboid {
  constructor(halfX: number, halfY: number, halfZ: number);
  // Typed loosely: the rest of the engine's own.
  intoRaw(...args: any[]): any;
}
export declare class Capsule {
  constructor(halfHeight: number, radius: number);
  // Typed loosely: the rest of the engine's own.
  intoRaw(...args: any[]): any;
}

export interface RayColliderIntersection {
  collider: Collider;
  timeOfImpact: number;
  normal: Vector;
}
export interface ColliderShapeCastHit {
  collider: Collider;
  time_of_impact: number;
  /** In the cast shape's own space. */
  witness1: Vector;
  witness2: Vector;
  normal1: Vector;
  normal2: Vector;
}

export declare class JointData {
  static fixed(anchor1: Vector, frame1: Rotation, anchor2: Vector, frame2: Rotation): JointData;
  static spherical(anchor1: Vector, anchor2: Vector): JointData;
  static revolute(anchor1: Vector, anchor2: Vector, axis: Vector): JointData;
  static prismatic(anchor1: Vector, anchor2: Vector, axis: Vector): JointData;
  static spring(restLength: number, stiffness: number, damping: number, anchor1: Vector, anchor2: Vector): JointData;
  static rope(length: number, anchor1: Vector, anchor2: Vector): JointData;
  // Typed loosely: the rest of the engine's own.
  static generic(...args: any[]): any;
  intoRaw(...args: any[]): any;
}
export declare class ImpulseJoint {
  setLimits(minimum: number, maximum: number): void;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  static newTyped(...args: any[]): any;
  finalizeDeserialization(...args: any[]): any;
  isValid(...args: any[]): any;
  body1(...args: any[]): any;
  body2(...args: any[]): any;
  type(...args: any[]): any;
  frameX1(...args: any[]): any;
  frameX2(...args: any[]): any;
  anchor1(...args: any[]): any;
  anchor2(...args: any[]): any;
  setAnchor1(...args: any[]): any;
  setAnchor2(...args: any[]): any;
  setContactsEnabled(...args: any[]): any;
  contactsEnabled(...args: any[]): any;
}

export declare class KinematicCharacterController {
  setUp(up: Vector): void;
  setSlideEnabled(isEnabled: boolean): void;
  enableAutostep(maximumHeight: number, minimumWidth: number, includesDynamicBodies: boolean): void;
  setMaxSlopeClimbAngle(angleRad: number): void;
  enableSnapToGround(distance: number): void;
  computeColliderMovement(collider: Collider, desiredTranslation: Vector, filterFlags?: QueryFilterFlags, filterGroups?: number, filterPredicate?: (collider: Collider) => boolean): void;
  computedMovement(): Vector;
  computedGrounded(): boolean;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  free(...args: any[]): any;
  up(...args: any[]): any;
  applyImpulsesToDynamicBodies(...args: any[]): any;
  setApplyImpulsesToDynamicBodies(...args: any[]): any;
  characterMass(...args: any[]): any;
  setCharacterMass(...args: any[]): any;
  offset(...args: any[]): any;
  setOffset(...args: any[]): any;
  normalNudgeFactor(...args: any[]): any;
  setNormalNudgeFactor(...args: any[]): any;
  slideEnabled(...args: any[]): any;
  autostepMaxHeight(...args: any[]): any;
  autostepMinWidth(...args: any[]): any;
  autostepIncludesDynamicBodies(...args: any[]): any;
  autostepEnabled(...args: any[]): any;
  disableAutostep(...args: any[]): any;
  maxSlopeClimbAngle(...args: any[]): any;
  minSlopeSlideAngle(...args: any[]): any;
  setMinSlopeSlideAngle(...args: any[]): any;
  snapToGroundDistance(...args: any[]): any;
  disableSnapToGround(...args: any[]): any;
  snapToGroundEnabled(...args: any[]): any;
  numComputedCollisions(...args: any[]): any;
  computedCollision(...args: any[]): any;
}

export declare class DynamicRayCastVehicleController {
  addWheel(chassisConnection: Vector, direction: Vector, axle: Vector, suspensionRestLength: number, radius: number): void;
  setWheelEngineForce(wheelIndex: number, force: number): void;
  setWheelBrake(wheelIndex: number, brake: number): void;
  setWheelSteering(wheelIndex: number, angleRad: number): void;
  wheelRotation(wheelIndex: number): number;
  wheelSuspensionLength(wheelIndex: number): number | null;
  wheelIsInContact(wheelIndex: number): boolean;
  currentVehicleSpeed(): number;
  updateVehicle(durationSec: number, filterFlags?: QueryFilterFlags, filterGroups?: number, filterPredicate?: (collider: Collider) => boolean): void;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  free(...args: any[]): any;
  chassis(...args: any[]): any;
  indexUpAxis: any;
  readonly indexForwardAxis: any;
  setIndexForwardAxis(...args: any[]): any;
  numWheels(...args: any[]): any;
  wheelChassisConnectionPointCs(...args: any[]): any;
  setWheelChassisConnectionPointCs(...args: any[]): any;
  wheelSuspensionRestLength(...args: any[]): any;
  setWheelSuspensionRestLength(...args: any[]): any;
  wheelMaxSuspensionTravel(...args: any[]): any;
  setWheelMaxSuspensionTravel(...args: any[]): any;
  wheelRadius(...args: any[]): any;
  setWheelRadius(...args: any[]): any;
  wheelSuspensionStiffness(...args: any[]): any;
  setWheelSuspensionStiffness(...args: any[]): any;
  wheelSuspensionCompression(...args: any[]): any;
  setWheelSuspensionCompression(...args: any[]): any;
  wheelSuspensionRelaxation(...args: any[]): any;
  setWheelSuspensionRelaxation(...args: any[]): any;
  wheelMaxSuspensionForce(...args: any[]): any;
  setWheelMaxSuspensionForce(...args: any[]): any;
  wheelBrake(...args: any[]): any;
  wheelSteering(...args: any[]): any;
  wheelEngineForce(...args: any[]): any;
  wheelDirectionCs(...args: any[]): any;
  setWheelDirectionCs(...args: any[]): any;
  wheelAxleCs(...args: any[]): any;
  setWheelAxleCs(...args: any[]): any;
  wheelFrictionSlip(...args: any[]): any;
  setWheelFrictionSlip(...args: any[]): any;
  wheelSideFrictionStiffness(...args: any[]): any;
  setWheelSideFrictionStiffness(...args: any[]): any;
  wheelForwardImpulse(...args: any[]): any;
  wheelSideImpulse(...args: any[]): any;
  wheelSuspensionForce(...args: any[]): any;
  wheelContactNormal(...args: any[]): any;
  wheelContactPoint(...args: any[]): any;
  wheelHardPoint(...args: any[]): any;
  wheelGroundObject(...args: any[]): any;
}

export declare class EventQueue {
  constructor(isAutoDrained: boolean);
  drainCollisionEvents(listener: (firstHandle: number, secondHandle: number, isStarted: boolean) => void): void;
  clear(): void;
  free(): void;
  // Typed loosely: the rest of the engine's own.
  drainContactForceEvents(...args: any[]): any;
}

export declare class World {
  constructor(gravity: Vector);
  gravity: Vector;
  timestep: number;
  step(eventQueue?: EventQueue): void;
  createRigidBody(description: RigidBodyDesc): RigidBody;
  createCollider(description: ColliderDesc, parent?: RigidBody): Collider;
  removeRigidBody(rigidBody: RigidBody): void;
  removeCollider(collider: Collider, wakeUp: boolean): void;
  createImpulseJoint(data: JointData, first: RigidBody, second: RigidBody, wakeUp: boolean): ImpulseJoint;
  removeImpulseJoint(joint: ImpulseJoint, wakeUp: boolean): void;
  createCharacterController(offset: number): KinematicCharacterController;
  createVehicleController(chassis: RigidBody): DynamicRayCastVehicleController;
  propagateModifiedBodyPositionsToColliders(): void;
  castRay(ray: Ray, maximumDistance: number, isSolid: boolean, filterFlags?: QueryFilterFlags, filterGroups?: number, excludedCollider?: Collider, excludedRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): { collider: Collider; timeOfImpact: number } | null;
  castRayAndGetNormal(ray: Ray, maximumDistance: number, isSolid: boolean, filterFlags?: QueryFilterFlags, filterGroups?: number, excludedCollider?: Collider, excludedRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): RayColliderIntersection | null;
  castShape(position: Vector, rotation: Rotation, velocity: Vector, shape: Ball | Cuboid | Capsule, targetDistance: number, maximumTimeOfImpact: number, stopsAtPenetration: boolean, filterFlags?: QueryFilterFlags, filterGroups?: number, excludedCollider?: Collider, excludedRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): ColliderShapeCastHit | null;
  intersectionsWithShape(position: Vector, rotation: Rotation, shape: Ball | Cuboid | Capsule, listener: (collider: Collider) => boolean, filterFlags?: QueryFilterFlags, filterGroups?: number, excludedCollider?: Collider, excludedRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): void;
  forEachActiveRigidBody(listener: (rigidBody: RigidBody) => void): void;
  free(): void;
  [member: string]: any;
  // Typed loosely: the rest of the engine's own.
  static fromRaw(...args: any[]): any;
  takeSnapshot(...args: any[]): any;
  static restoreSnapshot(...args: any[]): any;
  debugRender(...args: any[]): any;
  lengthUnit: any;
  numSolverIterations: any;
  numInternalPgsIterations: any;
  maxCcdSubsteps: any;
  removeCharacterController(...args: any[]): any;
  createPidController(...args: any[]): any;
  removePidController(...args: any[]): any;
  removeVehicleController(...args: any[]): any;
  createMultibodyJoint(...args: any[]): any;
  getRigidBody(...args: any[]): any;
  getCollider(...args: any[]): any;
  getImpulseJoint(...args: any[]): any;
  getMultibodyJoint(...args: any[]): any;
  removeMultibodyJoint(...args: any[]): any;
  forEachCollider(...args: any[]): any;
  forEachRigidBody(...args: any[]): any;
  intersectionsWithRay(...args: any[]): any;
  intersectionWithShape(...args: any[]): any;
  projectPoint(...args: any[]): any;
  projectPointAndGetFeature(...args: any[]): any;
  intersectionsWithPoint(...args: any[]): any;
  collidersWithAabbIntersectingAabb(...args: any[]): any;
  contactPairsWith(...args: any[]): any;
  intersectionPairsWith(...args: any[]): any;
  contactPair(...args: any[]): any;
  intersectionPair(...args: any[]): any;
  profilerEnabled: any;
  timingStep(...args: any[]): any;
  timingCollisionDetection(...args: any[]): any;
  timingBroadPhase(...args: any[]): any;
  timingNarrowPhase(...args: any[]): any;
  timingSolver(...args: any[]): any;
  timingVelocityAssembly(...args: any[]): any;
  timingVelocityResolution(...args: any[]): any;
  timingVelocityUpdate(...args: any[]): any;
  timingVelocityWriteback(...args: any[]): any;
  timingCcd(...args: any[]): any;
  timingCcdToiComputation(...args: any[]): any;
  timingCcdBroadPhase(...args: any[]): any;
  timingCcdNarrowPhase(...args: any[]): any;
  timingCcdSolver(...args: any[]): any;
  timingIslandConstruction(...args: any[]): any;
  timingUserChanges(...args: any[]): any;
}

/** Starts the engine from its compiled WebAssembly. The piece does it: loadPhysics() in a game, its server.js on a game server. */
export declare function startEngine(wasmModule: WebAssembly.Module): void;
export declare function startEngineLater(wasm: unknown): Promise<void>;

// ---- The rest of the engine, typed loosely: every class and call rapier.js exports, for a game's own use ----

export declare class BroadPhase {
  free(...args: any[]): any;
  castRay(...args: any[]): any;
  castRayAndGetNormal(...args: any[]): any;
  intersectionsWithRay(...args: any[]): any;
  intersectionWithShape(...args: any[]): any;
  projectPoint(...args: any[]): any;
  projectPointAndGetFeature(...args: any[]): any;
  intersectionsWithPoint(...args: any[]): any;
  castShape(...args: any[]): any;
  intersectionsWithShape(...args: any[]): any;
  collidersWithAabbIntersectingAabb(...args: any[]): any;
}

export declare class CCDSolver {
  free(...args: any[]): any;
}

export declare class CharacterCollision {
}

export declare class ColliderSet {
  free(...args: any[]): any;
  castClosure(...args: any[]): any;
  finalizeDeserialization(...args: any[]): any;
  createCollider(...args: any[]): any;
  remove(...args: any[]): any;
  unmap(...args: any[]): any;
  get(...args: any[]): any;
  len(...args: any[]): any;
  contains(...args: any[]): any;
  forEach(...args: any[]): any;
  getAll(...args: any[]): any;
}

export declare class ColliderShapeCastHit extends ShapeCastHit {
  static fromRaw(...args: any[]): any;
}

export declare class Cone extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class ConvexPolyhedron extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class Cylinder extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class DebugRenderBuffers {
}

export declare class DebugRenderPipeline {
  free(...args: any[]): any;
  render(...args: any[]): any;
}

export declare class FixedImpulseJoint extends ImpulseJoint {
}

export declare class FixedMultibodyJoint extends MultibodyJoint {
}

export declare class GenericImpulseJoint extends ImpulseJoint {
}

export declare class HalfSpace extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class Heightfield extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class ImpulseJointSet {
  free(...args: any[]): any;
  finalizeDeserialization(...args: any[]): any;
  createJoint(...args: any[]): any;
  remove(...args: any[]): any;
  forEachJointHandleAttachedToRigidBody(...args: any[]): any;
  unmap(...args: any[]): any;
  len(...args: any[]): any;
  contains(...args: any[]): any;
  get(...args: any[]): any;
  forEach(...args: any[]): any;
  getAll(...args: any[]): any;
}

export declare class IntegrationParameters {
  free(...args: any[]): any;
  dt: any;
  readonly contact_erp: any;
  lengthUnit: any;
  normalizedAllowedLinearError: any;
  normalizedPredictionDistance: any;
  numSolverIterations: any;
  numInternalPgsIterations: any;
  minIslandSize: any;
  maxCcdSubsteps: any;
  contact_natural_frequency(...args: any[]): any;
}

export declare class IslandManager {
  free(...args: any[]): any;
  forEachActiveRigidBodyHandle(...args: any[]): any;
}

export declare class MultibodyJoint {
  static newTyped(...args: any[]): any;
  isValid(...args: any[]): any;
  setContactsEnabled(...args: any[]): any;
  contactsEnabled(...args: any[]): any;
}

export declare class MultibodyJointSet {
  free(...args: any[]): any;
  createJoint(...args: any[]): any;
  remove(...args: any[]): any;
  unmap(...args: any[]): any;
  len(...args: any[]): any;
  contains(...args: any[]): any;
  get(...args: any[]): any;
  forEach(...args: any[]): any;
  forEachJointHandleAttachedToRigidBody(...args: any[]): any;
  getAll(...args: any[]): any;
}

export declare class NarrowPhase {
  free(...args: any[]): any;
  contactPairsWith(...args: any[]): any;
  intersectionPairsWith(...args: any[]): any;
  contactPair(...args: any[]): any;
  intersectionPair(...args: any[]): any;
}

export declare class PhysicsPipeline {
  free(...args: any[]): any;
  step(...args: any[]): any;
}

export declare class PidController {
  free(...args: any[]): any;
  setKp(...args: any[]): any;
  setKi(...args: any[]): any;
  setKd(...args: any[]): any;
  setAxes(...args: any[]): any;
  resetIntegrals(...args: any[]): any;
  applyLinearCorrection(...args: any[]): any;
  applyAngularCorrection(...args: any[]): any;
  linearCorrection(...args: any[]): any;
  angularCorrection(...args: any[]): any;
}

export declare class PointColliderProjection {
  static fromRaw(...args: any[]): any;
}

export declare class PointProjection {
  static fromRaw(...args: any[]): any;
}

export declare class Polyline extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class PrismaticImpulseJoint extends UnitImpulseJoint {
  rawAxis(...args: any[]): any;
}

export declare class PrismaticMultibodyJoint extends UnitMultibodyJoint {
  rawAxis(...args: any[]): any;
}

export declare class Quaternion {
}

export declare class RayColliderHit {
  static fromRaw(...args: any[]): any;
}

export declare class RayColliderIntersection {
  static fromRaw(...args: any[]): any;
}

export declare class RayIntersection {
  static fromRaw(...args: any[]): any;
}

export declare class RevoluteImpulseJoint extends UnitImpulseJoint {
  rawAxis(...args: any[]): any;
}

export declare class RevoluteMultibodyJoint extends UnitMultibodyJoint {
  rawAxis(...args: any[]): any;
}

export declare class RigidBodySet {
  free(...args: any[]): any;
  finalizeDeserialization(...args: any[]): any;
  createRigidBody(...args: any[]): any;
  remove(...args: any[]): any;
  len(...args: any[]): any;
  contains(...args: any[]): any;
  get(...args: any[]): any;
  forEach(...args: any[]): any;
  forEachActiveRigidBody(...args: any[]): any;
  getAll(...args: any[]): any;
}

export declare class RopeImpulseJoint extends ImpulseJoint {
}

export declare class RotationOps {
  static identity(...args: any[]): any;
  static fromRaw(...args: any[]): any;
  static intoRaw(...args: any[]): any;
  static copy(...args: any[]): any;
}

export declare class RoundCone extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class RoundConvexPolyhedron extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class RoundCuboid extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class RoundCylinder extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class RoundTriangle extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class SdpMatrix3 {
  readonly m11: any;
  readonly m12: any;
  readonly m21: any;
  readonly m13: any;
  readonly m31: any;
  readonly m22: any;
  readonly m23: any;
  readonly m32: any;
  readonly m33: any;
}

export declare class SdpMatrix3Ops {
  static fromRaw(...args: any[]): any;
}

export declare class Segment extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class SerializationPipeline {
  free(...args: any[]): any;
  serializeAll(...args: any[]): any;
  deserializeAll(...args: any[]): any;
}

export declare class Shape {
  static fromRaw(...args: any[]): any;
  castShape(...args: any[]): any;
  intersectsShape(...args: any[]): any;
  contactShape(...args: any[]): any;
  containsPoint(...args: any[]): any;
  projectPoint(...args: any[]): any;
  intersectsRay(...args: any[]): any;
  castRay(...args: any[]): any;
  castRayAndGetNormal(...args: any[]): any;
}

export declare class ShapeCastHit {
  static fromRaw(...args: any[]): any;
}

export declare class ShapeContact {
  static fromRaw(...args: any[]): any;
}

export declare class SphericalImpulseJoint extends ImpulseJoint {
}

export declare class SphericalMultibodyJoint extends MultibodyJoint {
}

export declare class SpringImpulseJoint extends ImpulseJoint {
}

export declare class TempContactForceEvent {
  free(...args: any[]): any;
  collider1(...args: any[]): any;
  collider2(...args: any[]): any;
  totalForce(...args: any[]): any;
  totalForceMagnitude(...args: any[]): any;
  maxForceDirection(...args: any[]): any;
  maxForceMagnitude(...args: any[]): any;
}

export declare class TempContactManifold {
  free(...args: any[]): any;
  normal(...args: any[]): any;
  localNormal1(...args: any[]): any;
  localNormal2(...args: any[]): any;
  subshape1(...args: any[]): any;
  subshape2(...args: any[]): any;
  numContacts(...args: any[]): any;
  localContactPoint1(...args: any[]): any;
  localContactPoint2(...args: any[]): any;
  contactDist(...args: any[]): any;
  contactFid1(...args: any[]): any;
  contactFid2(...args: any[]): any;
  contactImpulse(...args: any[]): any;
  contactTangentImpulseX(...args: any[]): any;
  contactTangentImpulseY(...args: any[]): any;
  numSolverContacts(...args: any[]): any;
  solverContactPoint(...args: any[]): any;
  solverContactDist(...args: any[]): any;
  solverContactFriction(...args: any[]): any;
  solverContactRestitution(...args: any[]): any;
  solverContactTangentVelocity(...args: any[]): any;
}

export declare class TriMesh extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class Triangle extends Shape {
  intoRaw(...args: any[]): any;
}

export declare class UnitImpulseJoint extends ImpulseJoint {
  limitsEnabled(...args: any[]): any;
  limitsMin(...args: any[]): any;
  limitsMax(...args: any[]): any;
  setLimits(...args: any[]): any;
  configureMotorModel(...args: any[]): any;
  configureMotorVelocity(...args: any[]): any;
  configureMotorPosition(...args: any[]): any;
  configureMotor(...args: any[]): any;
}

export declare class UnitMultibodyJoint extends MultibodyJoint {
}

export declare class Vector3 {
}

export declare class VectorOps {
  static new(...args: any[]): any;
  static intoRaw(...args: any[]): any;
  static zeros(...args: any[]): any;
  static fromRaw(...args: any[]): any;
  static copy(...args: any[]): any;
}

export declare class Voxels extends Shape {
  intoRaw(...args: any[]): any;
}

export declare const ActiveCollisionTypes: any;
export declare const ActiveEvents: any;
export declare const ActiveHooks: any;
export declare const CoefficientCombineRule: any;
export declare const FeatureType: any;
export declare const HeightFieldFlags: any;
export declare const JointAxesMask: any;
export declare const JointType: any;
export declare const MassPropsMode: any;
export declare const MotorModel: any;
export declare const PidAxesMask: any;
export declare const ShapeType: any;
export declare const SolverFlags: any;
export declare const TriMeshFlags: any;
export declare const reserveMemory: any;
export declare const version: any;
