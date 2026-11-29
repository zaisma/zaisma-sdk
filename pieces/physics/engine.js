// The engine under the physics piece: Rapier, as the one version this piece ships (rapier/), started once. A
// player's game fetches its WebAssembly and starts it before the first world is made (loadPhysics); a game server
// has it as it loads (server.js), since importing the file gives it there. Both run the same engine, which is what
// lets a player's game step ahead of the game server and agree with it.
import * as rapier from "./rapier/rapier.js";
import { refuse } from "./declare.js";

let isStarted = false;
let starting = null;

/** Starts the engine at once from its compiled WebAssembly (a WebAssembly.Module). For a game server. */
export function startPhysicsEngine(wasmModule) {
  if (!isStarted) {
    rapier.startEngine(wasmModule);
    isStarted = true;
  }
  return rapier;
}

/**
 * Loads and starts the engine, once: later calls answer the same promise. In a browser it fetches rapier/rapier.wasm
 * from beside this file; give { wasm } (bytes, a WebAssembly.Module, or a fetch's response) to bring it another way.
 */
export function loadPhysics(given = {}) {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => key !== "wasm")) refuse("unknown_argument", "loadPhysics takes { wasm }, or nothing.", "given", "Call loadPhysics() to fetch the engine from beside the piece, or loadPhysics({ wasm }) with its bytes.");
  if (isStarted) return Promise.resolve();
  if (!starting) {
    starting = rapier
      .startEngineLater(given.wasm ?? fetch(new URL("./rapier/rapier.wasm", import.meta.url)))
      .then(() => {
        isStarted = true;
      })
      .catch((error) => {
        starting = null;
        refuse("engine_unreachable", `The physics engine didn't load: ${error?.message ?? error}`, "wasm", "Check that pieces/@zaisma/physics/rapier/rapier.wasm is served beside the piece's other files, then call loadPhysics() again.");
      });
  }
  return starting;
}

/** The engine, started. Throws PieceError "engine_not_loaded" before loadPhysics has finished. */
export function physicsEngine() {
  if (!isStarted) refuse("engine_not_loaded", "The physics engine isn't loaded yet.", null, "Call await loadPhysics() once, before the first createPhysics or net.use(physicsKind(...)).");
  return rapier;
}

/** The engine's version, part of what two sides must share to step alike. */
export const ENGINE_VERSION = rapier.ENGINE_VERSION;
