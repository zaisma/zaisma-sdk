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
}

export declare class Ray {
  constructor(origin: Vector, direction: Vector);
  origin: Vector;
  dir: Vector;
}
export declare class Ball {
  constructor(radius: number);
}
export declare class Cuboid {
  constructor(halfX: number, halfY: number, halfZ: number);
}
export declare class Capsule {
  constructor(halfHeight: number, radius: number);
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
}
export declare class ImpulseJoint {
  setLimits(minimum: number, maximum: number): void;
  [member: string]: any;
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
}

export declare class EventQueue {
  constructor(isAutoDrained: boolean);
  drainCollisionEvents(listener: (firstHandle: number, secondHandle: number, isStarted: boolean) => void): void;
  clear(): void;
  free(): void;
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
}

/** Starts the engine from its compiled WebAssembly. The piece does it: loadPhysics() in a game, its server.js on a game server. */
export declare function startEngine(wasmModule: WebAssembly.Module): void;
export declare function startEngineLater(wasm: unknown): Promise<void>;
