// @zaisma/physics on the game server: the same world the players' games step, run here as the word everyone follows.
// Importing the engine's WebAssembly gives it compiled, in Zaisma's rooms and on the Node runner on a developer's
// own machine alike, so it's started as this file loads. The reference is server.d.ts. MIT licensed.
import engineModule from "./rapier/rapier.wasm";
import { charactersKind, worldKind } from "../net/server.js";
import { levelCharactersKindFrom } from "./level-characters.js";
import { startPhysicsEngine } from "./engine.js";
import { physicsKindFrom } from "./sync.js";

startPhysicsEngine(engineModule);

export const physicsKind = physicsKindFrom(worldKind);
export const levelCharactersKind = levelCharactersKindFrom(charactersKind);
export { definePhysicsWorld } from "./declare.js";
export { defineCharacterKind, stickVehicleControls, walkStep, walkingCharacters, wishOf } from "./characters.js";
export { physicsEngine } from "./engine.js";
export { PieceError } from "../piece/index.js";
