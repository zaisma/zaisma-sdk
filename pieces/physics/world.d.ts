// The types of world.js: what a game's shared declarations import, the same file in a game and in its game server's
// folder. They're index.d.ts's own, without the engine.
export { definePhysicsWorld, defineCharacterKind, stickVehicleControls, walkStep, walkingCharacters, wishOf } from "./index.js";
export type { WorldDeclaration, PhysicsWorld, BodyDeclaration, BodyKindDeclaration, ShapeDeclaration, JointDeclaration, VehicleDeclaration, WheelDeclaration, CharacterKind, CharacterKindDeclaration, CharacterStepContext, SteppedCharacter, PhysicsTuning, Point, Rotation, TurnDeg } from "./index.js";
