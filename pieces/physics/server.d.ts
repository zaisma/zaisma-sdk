/**
 * @zaisma/physics on the game server: the same world the players' games step, run here as the word everyone
 * follows. Nobody's tab holds the world up, and nobody's game can cheat it. `zaisma pieces add` puts this file in
 * zaisma-server/pieces/@zaisma/physics/, with the engine beside it: importing it starts the engine, in Zaisma's
 * rooms and on the Node runner on a developer's own machine alike.
 *
 * What it costs is the game server's time, which Zaisma meters: the world steps only while something moves, a room
 * at rest takes none, and a furniture-moving room of four takes a small part of what each player-hour includes.
 *
 * @example
 * // zaisma-server/index.js. world.js is the game's own world file, copied here as it is.
 * import { defineNetServer } from "./pieces/@zaisma/net/server.js";
 * import { physicsKind } from "./pieces/@zaisma/physics/server.js";
 * import { livingRoom } from "./world.js";
 *
 * const physics = physicsKind(livingRoom, {
 *   hooks: { beforePutBack: (positionM, { id }) => (id === "ball" ? { x: 0, y: 2, z: 0 } : positionM) },
 * });
 *
 * export default defineNetServer({
 *   kinds: [physics],
 *   ticksPerSec: 30,
 *   onTick(state, tickDurationSec, room) {
 *     const world = physics.onServer(state, room);
 *     if (world.bodyState("sofa").positionM.x > 20) room.broadcast({ type: "sofa_delivered" });
 *   },
 * });
 *
 * // In the game: the same code as on the relay, with one word changed.
 * const net = createNet(room, { authorityKind: "server" });
 * const physics = net.use(physicsKind(livingRoom));
 */
export { PieceError, defineCharacterKind, definePhysicsWorld, levelCharactersKind, physicsEngine, physicsKind, stickVehicleControls, walkStep, walkingCharacters, wishOf } from "./index.js";
export type * from "./index.js";
