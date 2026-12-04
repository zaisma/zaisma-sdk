// The online core, in a player's game: one room carries every kind of sync the game uses. Kinds that move every
// step (characters, a world of bodies) share one engine and one frame of bits; kinds that only speak now and then
// (objects, events, turns, a game's own) send plain messages; the game's own messages and bytes pass by untouched.
import statement from "./piece.json.js";
import { openPiece } from "../piece/index.js";
import { createSimulationRuntime } from "./simulation.js";
import { createSyncEngine } from "./sync.js";
import { MAXIMUM_TICKS_PER_SEC, createClockShelf } from "./timing.js";
import { FRAME_KIND_BYTES_CODE, FRAME_SYNC_CODE, frameCodeOf, refuse, refuseUnknown, unwrapKindBytes, unwrapMessage, wrapKindBytes, wrapMessage } from "./wire.js";

const AUTHORITY_KINDS = ["host", "server"];
/** What a player's frames replace each other under, to a game server: only the newest waits while a connection is backed up. */
const FRAME_LATEST_KEY = "net";
/** How recent the game's last drawing of others must be to be what's drawn now. */
const FRESH_DRAWN_MS = 100;

export function checkTicksPerSec(ticksPerSec, field) {
  if (!(Number.isInteger(ticksPerSec) && ticksPerSec >= 1 && ticksPerSec <= MAXIMUM_TICKS_PER_SEC)) {
    refuse("bad_ticks_per_sec", `${field} is ${JSON.stringify(ticksPerSec)}.`, field, `Give a whole number from 1 to ${MAXIMUM_TICKS_PER_SEC}, the same in the game and its game server: 30 suits most action games, 60 only when the game truly needs it.`);
  }
}

/**
 * Starts sync on a room the game has joined (Zaisma.joinRoom(), on Zaisma or on a developer's own server).
 * authorityKind says who is in charge: "host" on the relay, where the game has no server code and the room's
 * host decides; "server" when the game has a game server made with defineNetServer. Add every kind with
 * net.use(...) right away, then call net.update() every frame.
 */
export function createNet(room, given = {}) {
  refuseUnknown(given, ["authorityKind", "ticksPerSec", "settings", "hooks"], "createNet");
  const { authorityKind = "host", ticksPerSec = 30 } = given;
  if (!AUTHORITY_KINDS.includes(authorityKind)) refuse("bad_authority_kind", `authorityKind is ${JSON.stringify(authorityKind)}.`, "authorityKind", 'Use "host" for a game with no server code (the relay), "server" for one whose game server is made with defineNetServer.');
  checkTicksPerSec(ticksPerSec, "ticksPerSec");
  if (!room || typeof room.send !== "function" || typeof room.sendBytes !== "function" || typeof room.on !== "function" || typeof room.serverTimeMs !== "function" || !room.me) {
    refuse("room_missing", "createNet needs the room the game joined.", "room", "Give what Zaisma.joinRoom() answered, once it has joined.");
  }
  const { settings, hooks, ask, tell, hasHandlers } = openPiece(statement, { settings: given.settings, hooks: given.hooks });
  const isSpectator = Boolean(room.isSpectator);
  const kinds = new Map();
  const runtimes = [];
  const tickListeners = new Set();
  const frameListeners = new Set();
  const authorityPlayerId = () => (authorityKind === "host" ? (room.hostPlayerId ?? null) : null);
  const playerIds = () => room.players.map((player) => player.id);
  let engine = null;
  let isDisposed = false;
  let fractionNumber = 0;

  /** What every simulated kind's runtime is told of this place. */
  const place = {
    isServer: false,
    get myPlayerId() {
      return room.me.id;
    },
    isSpectator,
    authorityKind,
    authorityPlayerId,
    playerIds,
    ticksPerSec,
    settings,
    ask,
    tell,
    hasHandlers,
    roomState: () => null,
    nowMs: () => room.serverTimeMs(),
    pingDurationMs: () => (typeof room.pingDurationMs === "number" ? room.pingDurationMs : null),
    durable: null,
    room,
    clockFor: createClockShelf(ticksPerSec, settings),
    sendFrame(viewerPlayerId, bytes, isReliable) {
      if (isSpectator) return;
      room.sendBytes(bytes, isReliable ? undefined : { delivery: "latest_only", latestKey: FRAME_LATEST_KEY });
    },
  };
  /** The engine is made when it's first needed, once every kind is in: both sides must count the same kinds. */
  const engineNow = () => {
    engine ??= createSyncEngine(place, runtimes);
    return engine;
  };

  const onMessage = (message, fromPlayerId) => {
    const unwrapped = unwrapMessage(message);
    const kind = unwrapped && kinds.get(unwrapped.kindName);
    if (kind) for (const listener of [...kind.messageListeners]) listener(unwrapped.kindMessage, fromPlayerId ?? null);
  };
  const onBytes = (bytes, fromPlayerId) => {
    const frameCode = frameCodeOf(bytes);
    if (frameCode === FRAME_SYNC_CODE) engineNow().receive(fromPlayerId ?? null, bytes, room.serverTimeMs());
    else if (frameCode === FRAME_KIND_BYTES_CODE) {
      const unwrapped = unwrapKindBytes(bytes);
      const kind = unwrapped && kinds.get(unwrapped.kindName);
      if (kind) for (const listener of [...kind.bytesListeners]) listener(unwrapped.kindBytes, fromPlayerId ?? null);
    }
  };
  let lastAuthorityPlayerId = authorityPlayerId();
  let lastPlayerIds = playerIds();
  const onPlayers = () => {
    const nextPlayerIds = playerIds();
    const hasJoiner = nextPlayerIds.some((playerId) => !lastPlayerIds.includes(playerId));
    const leftPlayerIds = lastPlayerIds.filter((playerId) => !nextPlayerIds.includes(playerId));
    lastAuthorityPlayerId = authorityPlayerId();
    lastPlayerIds = nextPlayerIds;
    if (runtimes.length) {
      // Who's in charge first: a game that just became the host is the one that takes a leaver's things away.
      engineNow().playersChanged(hasJoiner);
      for (const playerId of leftPlayerIds) engineNow().forgetPlayer(playerId);
    }
    for (const kind of kinds.values()) for (const listener of [...kind.playersListeners]) listener(nextPlayerIds, lastAuthorityPlayerId);
  };
  // The game server moved this player to another room: what each kind held was the old room's.
  const onMoved = () => {
    engine?.reset();
    for (const kind of kinds.values()) for (const listener of [...kind.resetListeners]) listener();
    onPlayers();
  };
  room.on("message", onMessage);
  room.on("bytes", onBytes);
  room.on("players", onPlayers);
  room.on("moved", onMoved);
  settings.onChange(({ name, newValue }) => {
    for (const runtime of runtimes) runtime.settingChanged(name, newValue);
  });

  /** The clock a sender's things are drawn on: the room's with a game server or the host's world, a player's own characters' on the relay. */
  const clockOf = (fromPlayerId) => (runtimes.length ? place.clockFor(fromPlayerId === undefined || fromPlayerId === null ? "room" : fromPlayerId) : null);
  /** Half the way there and back, in steps. */
  const tripTickNumber = () => ((place.pingDurationMs() ?? 0) / 2) * (ticksPerSec / 1000);
  let lastFrameAtMs = null;
  const net = {
    room,
    authorityKind,
    ticksPerSec,
    tickDurationSec: 1 / ticksPerSec,
    settings,
    hooks,
    /** This player's id. */
    get myPlayerId() {
      return room.me.id;
    },
    /** The player in charge of the room on the relay (its host), or null when a game server is. */
    get authorityPlayerId() {
      return authorityPlayerId();
    },
    /** Whether this player's game is the one in charge: the host's, on the relay. Never with a game server. */
    get isAuthority() {
      return authorityKind === "host" && !isSpectator && authorityPlayerId() === room.me.id;
    },
    /** Whether the game server hasn't answered this game's inputs for well past a trip there and back: hooks "stalled" and "resumed" say when it starts and ends. */
    get isStalled() {
      return engine?.isStalled ?? false;
    },
    /** The newest fixed step this game has run, or null before the first. */
    get tickIndex() {
      return engine?.tickIndex ?? null;
    },
    /**
     * The step whoever is in charge is at now, with its fraction: the newest that could have arrived, plus the trip
     * here. null before anything arrived. fromPlayerId: on the relay, a player whose own characters to ask about.
     */
    serverTickNumber(fromPlayerId) {
      const clock = clockOf(fromPlayerId);
      return clock?.hasArrivals ? clock.headTickNumber(room.serverTimeMs()) + tripTickNumber() : null;
    },
    /** The step, with its fraction, everyone else is drawn at now (what the game drew last, when it drew this frame). null before anything arrived. */
    othersDrawnTickNumber(fromPlayerId) {
      const clock = clockOf(fromPlayerId);
      if (!clock?.hasArrivals) return null;
      const nowMs = room.serverTimeMs();
      const lastDrawn = clock.lastDrawn();
      return lastDrawn && nowMs - lastDrawn.atMs <= FRESH_DRAWN_MS ? lastDrawn.tickNumber : clock.drawnTickNumber(nowMs);
    },
    /**
     * How far behind the room's clock everyone else is drawn, in milliseconds: give it to room.smoothedState({ delayMs })
     * so what state sync carries is drawn at the same moment as the online core's characters. null before anything arrived.
     */
    othersDelayMs(fromPlayerId) {
      const drawnTickNumber = net.othersDrawnTickNumber(fromPlayerId);
      return drawnTickNumber === null ? null : Math.max(((net.serverTickNumber(fromPlayerId) - drawnTickNumber) * 1000) / ticksPerSec, 0);
    },
    /**
     * Adds a kind of sync to this room and answers what the game calls on it. Each kind is added once, before the
     * first net.update(). useOptions.simulation: for a world opened with open, a simulation the game already opened
     * (to look around before it joined) for the kind to take instead of opening its own.
     */
    use(kind, useOptions) {
      refuseUnknown(useOptions, ["simulation"], "useOptions");
      if (isDisposed) refuse("net_disposed", "This net was disposed.", null, "Make a new one with createNet for the room.");
      if (!kind || typeof kind.name !== "string" || (typeof kind.client !== "function" && !kind.simulation)) refuse("not_a_kind", "use takes a kind of sync.", "kind", "Give one made by charactersKind, worldKind, objectsKind, eventsKind, turnsKind or defineKind.");
      if (kinds.has(kind.name)) refuse("kind_already_used", `The kind "${kind.name}" is already in use on this room.`, "kind", "Call use once for each kind and keep what it answers. Two worlds in one room each need their own name.");
      if (engine && kind.simulation) refuse("kind_added_late", `The kind "${kind.name}" was added after the room's sync started.`, "kind", "Call net.use for every kind right after createNet, before the first net.update().");
      const entry = { messageListeners: new Set(), bytesListeners: new Set(), playersListeners: new Set(), resetListeners: new Set(), api: null };
      kinds.set(kind.name, entry);
      const listen = (listeners) => (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      };
      const kindContext = {
        authorityKind,
        isSpectator,
        ticksPerSec,
        settings,
        ask,
        tell,
        get myPlayerId() {
          return room.me.id;
        },
        isAuthority: () => net.isAuthority,
        authorityPlayerId,
        playerIds,
        serverTimeMs: () => room.serverTimeMs(),
        tickIndex: () => engine?.tickIndex ?? null,
        /** How far into the next step the game is, from 0 up to 1. */
        fractionNumber: () => fractionNumber,
        send: (kindMessage, sendOptions) => !isSpectator && room.send(wrapMessage(kind.name, kindMessage), sendOptions),
        sendBytes: (bytes, sendOptions) => !isSpectator && room.sendBytes(wrapKindBytes(kind.name, bytes), sendOptions),
        onMessage: listen(entry.messageListeners),
        onBytes: listen(entry.bytesListeners),
        onPlayersChanged: listen(entry.playersListeners),
        onReset: listen(entry.resetListeners),
        onTick: listen(tickListeners),
        onFrame: listen(frameListeners),
      };
      if (useOptions?.simulation !== undefined && (!kind.simulation || !kind.simulation.isOpenedByGame || !useOptions.simulation || typeof useOptions.simulation.step !== "function")) refuse("bad_argument", "useOptions.simulation is for a world given through open, and takes what its open answers.", "simulation", "Give the simulation your world's open answers (with add, remove, read, write and step), or leave it out.");
      if (kind.simulation) {
        const runtime = createSimulationRuntime(kind.simulation, place);
        if (useOptions?.simulation) runtime.offerSimulation(useOptions.simulation);
        runtimes.push(runtime);
        runtime.start(0);
        entry.api = kind.clientApi(runtime, kindContext);
      } else entry.api = kind.client(kindContext);
      return entry.api;
    },
    /** Runs a function after every fixed step this game runs, with the step's number. Answers a function that stops it. */
    onTick(listener) {
      tickListeners.add(listener);
      return () => tickListeners.delete(listener);
    },
    /** Every frame: runs the fixed steps that are due, sends what's due, eases what's drawn, and notices a change of host. */
    update() {
      if (isDisposed) return;
      // A match switching versions has stopped: a game that ran on would show what the match never kept. When the page
      // reloads the game for it, nothing here is kept anyway: the player's own steps run on, and nothing is sent.
      const isRunningOn = room.isSwitchingVersion === true && room.isReloadingForVersion === true && !isSpectator;
      if (room.isSwitchingVersion === true && !isRunningOn) return;
      const nowPlayerIds = playerIds();
      if (authorityPlayerId() !== lastAuthorityPlayerId || nowPlayerIds.length !== lastPlayerIds.length || nowPlayerIds.some((playerId, index) => playerId !== lastPlayerIds[index])) onPlayers();
      const nowMs = room.serverTimeMs();
      fractionNumber = engineNow().update(nowMs, (tickIndex) => {
        for (const listener of [...tickListeners]) listener(tickIndex, net.tickDurationSec);
      }, !isRunningOn);
      const frameDurationSec = lastFrameAtMs === null ? 0 : Math.min(Math.max((nowMs - lastFrameAtMs) / 1000, 0), 1);
      lastFrameAtMs = nowMs;
      for (const runtime of runtimes) runtime.frame(frameDurationSec, nowMs, fractionNumber);
      for (const listener of [...frameListeners]) listener(frameDurationSec, nowMs);
    },
    /** Stops listening to the room. The room itself stays joined. */
    dispose() {
      isDisposed = true;
      room.off("message", onMessage);
      room.off("bytes", onBytes);
      room.off("players", onPlayers);
      room.off("moved", onMoved);
      for (const runtime of runtimes) runtime.close();
      kinds.clear();
      tickListeners.clear();
      frameListeners.clear();
    },
  };
  return net;
}
