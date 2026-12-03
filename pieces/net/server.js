// The online core, on the game server. defineNetServer wraps a game server so the kinds of sync its game uses
// run there too. Kinds that move every step (characters, worlds) run on one engine, kept in the server's memory
// for the room; what the room must carry on from after a restart is kept as plain JSON beside the game's own
// state (state.net), and everything else is made again from it. Kinds that only speak now and then keep their
// state there too. The game's own handlers get everything that isn't the core's, unchanged. It's plain game
// server code, so it runs the same in Zaisma's rooms and on the Node runner on a developer's own machine. The
// reference is server.d.ts. MIT licensed.
import statement from "./piece.json.js";
import { openPiece } from "../piece/index.js";
import { checkTicksPerSec } from "./core.js";
import { OPENED, OPENER, defineKind, serverContext } from "./kinds/define.js";
import { charactersKind } from "./kinds/characters.js";
import { eventsKind } from "./kinds/events.js";
import { objectsKind } from "./kinds/objects.js";
import { turnsKind } from "./kinds/turns.js";
import { worldKind } from "./kinds/world.js";
import { defineShape } from "./shape.js";
import { createSimulationRuntime } from "./simulation.js";
import { createSyncEngine } from "./sync.js";
import { clockTickIndex } from "./timing.js";
import { FRAME_KIND_BYTES_CODE, FRAME_SYNC_CODE, frameCodeOf, refuse, unwrapKindBytes, unwrapMessage } from "./wire.js";

export { charactersKind, defineKind, defineShape, eventsKind, objectsKind, turnsKind, worldKind };
export { PieceError } from "../piece/index.js";

/** Ticks a second a game server gets when one of its kinds needs ticks and the game gave none. */
const DEFAULT_TICKS_PER_SEC = 30;
/** Steps a room runs at once at most when it's fallen behind its clock: past this the rest are skipped. */
const MAXIMUM_CAUGHT_UP_TICK_COUNT = 8;
/** The clock's step count wraps here (timing.js clockTickIndex). */
const CLOCK_WRAP_TICK_COUNT = 2 ** 30;
const FRAME_LATEST_KEY = "net";
const GAME_TICK_MODES = ["every_step", "once_per_call"];

const isThenable = (given) => given !== null && typeof given === "object" && typeof given.then === "function";

/**
 * A game server with kinds of sync. Give it what defineGameServer takes, plus kinds (the same kinds the game uses
 * with createNet(room, { authorityKind: "server" })), and settings and hooks for the core. Answers the game server
 * to export or pass to defineGameServer. The room's state gains one field of the core's own, state.net: leave it be.
 */
export function defineNetServer(definition) {
  const { kinds, settings: givenSettings, hooks: givenHooks, gameTickMode = "every_step", ...gameServer } = definition ?? {};
  if (!GAME_TICK_MODES.includes(gameTickMode)) refuse("bad_argument", `gameTickMode is ${JSON.stringify(gameTickMode)}.`, "gameTickMode", `Use "every_step" (the game's onTick after each of the room's steps, the default) or "once_per_call" (once after the steps a late call catches up on).`);
  if (!Array.isArray(kinds) || !kinds.length) refuse("kinds_missing", "defineNetServer needs kinds: the kinds of sync this game uses.", "kinds", "Give a list like [walker, eventsKind({ eventNames: [...] }), objectsKind()]: the same kinds the game uses.");
  for (const kind of kinds) {
    if (!kind || typeof kind.name !== "string" || (!kind.simulation && (typeof kind.client !== "function" || !kind.server))) refuse("not_a_kind", "kinds holds something that isn't a kind of sync.", "kinds", "Give kinds made by charactersKind, worldKind, objectsKind, eventsKind, turnsKind or defineKind.");
  }
  const kindNames = kinds.map((kind) => kind.name);
  if (new Set(kindNames).size !== kindNames.length) refuse("kind_already_used", "A kind is listed twice.", "kinds", "List each kind once. Two worlds in one room each need their own name.");
  if (gameServer.ticksPerSec !== undefined) checkTicksPerSec(gameServer.ticksPerSec, "ticksPerSec");
  const { settings, hooks, ask, tell, hasHandlers } = openPiece(statement, { settings: givenSettings, hooks: givenHooks });
  const simulatedKinds = kinds.filter((kind) => kind.simulation);
  const messageKinds = kinds.filter((kind) => !kind.simulation);
  const isTickNeeded = kinds.some((kind) => kind.isTickNeeded) || typeof gameServer.onTick === "function";
  const ticksPerSec = gameServer.ticksPerSec ?? (isTickNeeded ? DEFAULT_TICKS_PER_SEC : undefined);
  const hasSpectators = (gameServer.maximumSpectatorCount ?? 0) > 0;

  /**
   * What the core holds for one room, in the server's memory: made the first time a handler sees the room's state,
   * and again whenever that memory was lost (a restart of the game server's copy, or of the room): then from what
   * state.net kept.
   */
  function open(state, room) {
    const isRestored = state.net !== undefined && state.net !== null && typeof state.net.tick_index === "number";
    if (state.net === undefined || state.net === null) state.net = {};
    for (const kind of messageKinds) if (!(kind.name in state.net)) state.net[kind.name] = kind.server.setup ? kind.server.setup() : {};
    for (const kind of simulatedKinds) if (!(kind.name in state.net)) state.net[kind.name] = {};
    const opened = { settings, hooks, ask, tell, ticksPerSec: ticksPerSec ?? DEFAULT_TICKS_PER_SEC, room, state, engine: null, runtimeOf: null, clockOffsetTickCount: 0 };
    const runtimesByName = new Map();
    for (const kind of simulatedKinds) {
      const place = {
        isServer: true,
        myPlayerId: null,
        isSpectator: false,
        authorityKind: "server",
        authorityPlayerId: () => null,
        playerIds: () => opened.room.players.map((player) => player.id),
        ticksPerSec: opened.ticksPerSec,
        settings,
        ask,
        tell,
        hasHandlers,
        roomState: () => opened.state,
        get room() {
          return opened.room;
        },
        nowMs: () => opened.room.serverTimeMs(),
        durable: state.net[kind.name],
        sendFrame: (viewerPlayerId, bytes, isReliable) => opened.room.sendBytes(viewerPlayerId, bytes, isReliable ? undefined : { delivery: "latest_only", latestKey: FRAME_LATEST_KEY }),
      };
      opened.place ??= place;
      const runtime = createSimulationRuntime(kind.simulation, place);
      // Whoever reads or copies the state (the room saving it, a switch to another version) gets this kind as it is right then.
      Object.defineProperty(state.net, kind.name, { enumerable: true, configurable: true, get: () => runtime.durableNow() });
      runtimesByName.set(kind.name, runtime);
    }
    opened.runtimeOf = (kindName) => runtimesByName.get(kindName);
    if (simulatedKinds.length) {
      opened.engine = createSyncEngine(opened.place, [...runtimesByName.values()]);
      // Steps are counted from the room's clock, as every player's game starts counting too, so they start near each
      // other. A room that comes back counts on from the clock again: past any step it could have said before.
      const firstTickIndex = Math.max(clockTickIndex(room.serverTimeMs(), opened.ticksPerSec), isRestored ? state.net.tick_index + opened.ticksPerSec : 0);
      opened.engine.setTickIndex(firstTickIndex);
      // The room's steps are held to its clock from here: whatever the calls of onTick do, it never falls behind or runs ahead.
      opened.clockOffsetTickCount = firstTickIndex - (room.serverTimeMs() * opened.ticksPerSec) / 1000;
      for (const runtime of runtimesByName.values()) runtime.start(firstTickIndex);
      for (const player of room.players) opened.engine.addView(player.id, player.id, false);
      for (const spectator of room.spectators ?? []) opened.engine.addView(spectator.id, spectator.id, true);
      if (isRestored) for (const kind of simulatedKinds) givePlayersTheirs(kind, runtimesByName.get(kind.name), room.players);
    }
    state.net[OPENED] = opened;
    return opened;
  }

  /** Gives each player the thing a kind gives everyone who joins, when they don't have it. */
  function givePlayersTheirs(kind, runtime, players) {
    const { playerEntityKindName, startState } = kind.simulation;
    if (!playerEntityKindName) return;
    const shape = runtime.kindByName.get(playerEntityKindName).shape;
    for (const player of players) if (!runtime.entitiesById.has(player.id)) runtime.addOwn(player.id, playerEntityKindName, { ...shape.defaults(), ...(startState?.(player.id, playerEntityKindName) ?? {}) }, player.id);
  }

  /** The state with the core's own in state.net, opened for this call's room. */
  const withNet = (state, room) => {
    const opened = state.net?.[OPENED] ?? open(state, room);
    opened.room = room;
    opened.state = state;
    return opened;
  };
  for (const kind of kinds) Object.defineProperty(kind, OPENER, { value: withNet, configurable: true });
  // A handler may change the state in place or answer a new one; either way the core's stays with it.
  const kept = (earlier, answered) => {
    const next = answered === undefined || answered === null ? earlier : answered;
    if (next !== earlier && typeof next === "object" && next.net === undefined) next.net = earlier.net;
    return next;
  };
  const afterGame = (state, answered, then) => {
    if (isThenable(answered)) return answered.then((resolved) => then(kept(state, resolved)));
    return then(kept(state, answered));
  };
  const eachMessageKind = (state, room, opened, handlerName, ...given) => {
    for (const kind of messageKinds) kind.server[handlerName]?.(state.net[kind.name], ...given, serverContext(kind.name, room, opened, state));
  };

  const wrapped = {
    ...gameServer,
    setup(...given) {
      const state = (gameServer.setup ? gameServer.setup(...given) : null) ?? {};
      if (state.net === undefined || state.net === null) state.net = {};
      for (const kind of messageKinds) if (!(kind.name in state.net)) state.net[kind.name] = kind.server.setup ? kind.server.setup() : {};
      return state;
    },
    onJoin(state, player, room, ...rest) {
      const opened = withNet(state, room);
      if (opened.engine) {
        opened.engine.addView(player.id, player.id, false);
        for (const kind of simulatedKinds) givePlayersTheirs(kind, opened.runtimeOf(kind.name), [player]);
      }
      eachMessageKind(state, room, opened, "onJoin", player);
      return afterGame(state, gameServer.onJoin?.(state, player, room, ...rest), (next) => next);
    },
    onLeave(state, player, room, ...rest) {
      withNet(state, room);
      // The game's onLeave first, so it can still read the leaver's character and objects.
      return afterGame(state, gameServer.onLeave?.(state, player, room, ...rest), (next) => {
        const opened = withNet(next, room);
        if (opened.engine) {
          opened.engine.forgetPlayer(player.id);
          opened.engine.dropView(player.id);
        }
        eachMessageKind(next, room, opened, "onLeave", player);
        return next;
      });
    },
    onBack(state, player, room, ...rest) {
      const opened = withNet(state, room);
      // Back after a drop: what they missed is said again, and inputs from before the drop are forgotten.
      if (opened.engine) {
        opened.engine.addView(player.id, player.id, false);
        opened.engine.restartView(player.id);
        for (const kind of simulatedKinds) opened.runtimeOf(kind.name).forgetInputs(player.id);
      }
      eachMessageKind(state, room, opened, "onBack", player);
      return afterGame(state, gameServer.onBack?.(state, player, room, ...rest), (next) => next);
    },
    onMessage(state, player, room, message, ...rest) {
      const opened = withNet(state, room);
      const unwrapped = unwrapMessage(message);
      if (unwrapped) {
        const kind = messageKinds.find((entry) => entry.name === unwrapped.kindName);
        kind?.server.onMessage?.(state.net[kind.name], player, unwrapped.kindMessage, serverContext(kind.name, room, opened, state));
        return state;
      }
      return afterGame(state, gameServer.onMessage?.(state, player, room, message, ...rest), (next) => next);
    },
    onBytes(state, player, room, bytes, ...rest) {
      const opened = withNet(state, room);
      const frameCode = frameCodeOf(bytes);
      if (frameCode === FRAME_SYNC_CODE) {
        opened.engine?.receive(player.id, bytes, room.serverTimeMs());
        return state;
      }
      if (frameCode === FRAME_KIND_BYTES_CODE) {
        const unwrapped = unwrapKindBytes(bytes);
        const kind = unwrapped && messageKinds.find((entry) => entry.name === unwrapped.kindName);
        kind?.server.onBytes?.(state.net[kind.name], player, unwrapped.kindBytes, serverContext(kind.name, room, opened, state));
        return state;
      }
      return afterGame(state, gameServer.onBytes?.(state, player, room, bytes, ...rest), (next) => next);
    },
  };
  if (gameServer.onRestored) {
    // The room came back after a restart: the core is opened from what it kept before the game's own onRestored looks.
    wrapped.onRestored = (state, restoreInfo, room, ...rest) => {
      withNet(state, room);
      return afterGame(state, gameServer.onRestored(state, restoreInfo, room, ...rest), (next) => next);
    };
  }
  if (ticksPerSec !== undefined) {
    wrapped.ticksPerSec = ticksPerSec;
    // One step of the room: the kinds step first, so the game's own tick sees where everything is now; what the game's
    // tick changes goes out in this step's snapshot.
    // tickInfo tells the game's own tick which step this is: { tickIndex, isCatchingUp, stepCount } (isCatchingUp on
    // every step of a late call but its last, which is now; stepCount how many steps this call of onTick covers).
    const runStep = (state, tickDurationSec, room, rest, tickInfo, isGameTicked = true) => {
      const opened = withNet(state, room);
      if (opened.engine) {
        opened.engine.serverStep();
        state.net.tick_index = opened.engine.tickIndex;
      }
      eachMessageKind(state, room, opened, "onTick", tickDurationSec);
      const answered = isGameTicked ? gameServer.onTick?.(state, gameTickMode === "once_per_call" ? tickDurationSec * tickInfo.stepCount : tickDurationSec, room, { ...tickInfo, tickIndex: opened.engine?.tickIndex ?? null }, ...rest) : undefined;
      return afterGame(state, answered, (next) => {
        withNet(next, room).engine?.serverSend();
        return next;
      });
    };
    // A room steps by its clock, not by the calls: one step a call while it's within a step of its clock; a call that
    // finds it a whole step or more behind (a busy machine, a save still writing) runs the steps owed, up to a few, and
    // skips the rest; one that finds it a whole step ahead runs none. So it never drifts from the clock players' games
    // count by, and their inputs land on their steps.
    wrapped.onTick = (state, tickDurationSec, room, ...rest) => {
      const opened = withNet(state, room);
      if (!opened.engine) return runStep(state, tickDurationSec, room, rest, { isCatchingUp: false, stepCount: 1 });
      let behindTickNumber = (room.serverTimeMs() * opened.ticksPerSec) / 1000 + opened.clockOffsetTickCount - opened.engine.tickIndex;
      if (behindTickNumber < -CLOCK_WRAP_TICK_COUNT / 2) behindTickNumber += CLOCK_WRAP_TICK_COUNT;
      let owedTickCount = behindTickNumber >= 2 ? Math.floor(behindTickNumber) : behindTickNumber <= -1 ? 0 : 1;
      let skippedTickCount = 0;
      if (owedTickCount > MAXIMUM_CAUGHT_UP_TICK_COUNT) {
        skippedTickCount = owedTickCount - MAXIMUM_CAUGHT_UP_TICK_COUNT;
        opened.engine.setTickIndex(opened.engine.tickIndex + skippedTickCount);
        owedTickCount = MAXIMUM_CAUGHT_UP_TICK_COUNT;
      }
      if (owedTickCount > 1 || skippedTickCount) tell("ticksCaughtUp", { caughtUpTickCount: Math.max(owedTickCount - 1, 0), skippedTickCount });
      const stepCount = owedTickCount;
      const runOwed = (current, leftCount) => {
        if (leftCount <= 0) return current;
        const isCatchingUp = leftCount > 1;
        // A game whose own tick does more than keep up (spawns, bots, saves) may ask to run it once, after the steps a late call owes.
        const answered = runStep(current, tickDurationSec, room, rest, { isCatchingUp, stepCount: gameTickMode === "once_per_call" ? stepCount : 1 }, gameTickMode === "every_step" || !isCatchingUp);
        return isThenable(answered) ? answered.then((next) => runOwed(next, leftCount - 1)) : runOwed(answered, leftCount - 1);
      };
      return runOwed(state, owedTickCount);
    };
  }
  if (hasSpectators && simulatedKinds.length) {
    // A spectator sends nothing, so can't say what arrived: everything goes to them on the lane that can't drop.
    wrapped.onSpectatorJoin = (state, spectator, room, ...rest) => {
      withNet(state, room).engine.addView(spectator.id, spectator.id, true);
      return afterGame(state, gameServer.onSpectatorJoin?.(state, spectator, room, ...rest), (next) => next);
    };
    wrapped.onSpectatorLeave = (state, spectator, room, ...rest) => {
      withNet(state, room).engine.dropView(spectator.id);
      return afterGame(state, gameServer.onSpectatorLeave?.(state, spectator, room, ...rest), (next) => next);
    };
  }
  if (gameServer.stateSyncEnabled) {
    // What players see of the state never holds the core's own.
    wrapped.stateView = (state, viewer, room) => {
      const { net, ...rest } = state;
      return gameServer.stateView ? gameServer.stateView(rest, viewer, room) : rest;
    };
  }
  return wrapped;
}
