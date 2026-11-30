// What a game's shared declarations import: the one file of this piece that's at the same place in a game
// (pieces/@zaisma/physics/world.js) and in its game server's folder (zaisma-server/pieces/@zaisma/physics/world.js),
// so the file a game declares its world (and its own character kind) in is the same file on both sides.
export { definePhysicsWorld } from "./declare.js";
export { defineCharacterKind, stickVehicleControls, walkStep, walkingCharacters, wishOf } from "./characters.js";
