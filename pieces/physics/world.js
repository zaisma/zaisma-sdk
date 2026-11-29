// What a game's world declaration imports: the one file of this piece that's at the same place in a game
// (pieces/@zaisma/physics/world.js) and in its game server's folder (zaisma-server/pieces/@zaisma/physics/world.js),
// so the file a game declares its world in is the same file on both sides.
export { definePhysicsWorld } from "./declare.js";
