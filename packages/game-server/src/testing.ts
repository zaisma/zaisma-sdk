/**
 * @zaisma/game-server/testing: a room with players over a pretend network, for a game's own tests. It's the real room
 * (the same RoomCore Zaisma's rooms and the Node runner run) with the relay or the game's game server, and each
 * player's game holding a stand-in for the SDK's room (what Zaisma.joinRoom() answers, enough for @zaisma/net or a
 * game's own messages). Messages take a delay with jitter, in order per connection, on a clock the test moves; sends
 * are paced and combined as the SDK does. With datagramLossPct, latest-only sends travel as datagrams do on the fast
 * lane to a developer's own server: some are lost, and none waits for the one before it. A connection can stall,
 * drop and come back; the game server's calls can come late; and the game server can restart from its saved state.
 *
 * @example
 * import { createTestRoom } from "@zaisma/game-server/testing";
 * const testRoom = createTestRoom({ gameServer, delayMs: 75, jitterMs: 20, datagramLossPct: 1 });
 * const room = testRoom.join("ana");                 // give it to createNet(room, { authorityKind: "server" })
 * testRoom.run(2000);                                // two seconds on the room's clock
 */
import { RoomCore, defineGameServer, type GameServer, type Transport } from "./room.ts";
import { relay } from "./relay.ts";
import { applyStateChanges } from "./state-sync.ts";
import type { GameDatabase } from "./database.ts";

/** What a test room counts of a player's frames: frames and bytes each way. */
export interface TrafficCount {
  upFrameCount: number;
  upSizeBytes: number;
  downFrameCount: number;
  downSizeBytes: number;
}
export type TrafficKind = "net" | "state" | "messages" | "bytes";
export interface Traffic extends TrafficCount {
  byKind: Record<TrafficKind, TrafficCount>;
}
const blankCount = (): TrafficCount => ({ upFrameCount: 0, upSizeBytes: 0, downFrameCount: 0, downSizeBytes: 0 });
const blankTraffic = (): Traffic => ({ ...blankCount(), byKind: { net: blankCount(), state: blankCount(), messages: blankCount(), bytes: blankCount() } });
/** The first two bytes of the online core's own frames (@zaisma/net's wire.js: its marker, then FRAME_SYNC_CODE). */
const NET_MARKER_BYTE = 0xa6;
const NET_SYNC_CODE = 1;

/** A seeded random number from 0 up to 1: the same jitter every run. */
export function seededRandom(seedNumber: number) {
  let stateNumber = seedNumber >>> 0;
  return () => {
    stateNumber = (stateNumber + 0x6d2b79f5) >>> 0;
    let mixedNumber = stateNumber;
    mixedNumber = Math.imul(mixedNumber ^ (mixedNumber >>> 15), mixedNumber | 1);
    mixedNumber ^= mixedNumber + Math.imul(mixedNumber ^ (mixedNumber >>> 7), mixedNumber | 61);
    return ((mixedNumber ^ (mixedNumber >>> 14)) >>> 0) / 4294967296;
  };
}

type Listener = (...given: any[]) => void;

/** The SDK's pace for a player's sends: 30 a second with a burst of 60; past it they wait and go combined, up to 8 in a frame. */
const SENDS_PER_SEC = 30;
const SEND_BURST_COUNT = 60;
const COMBINED_MESSAGE_COUNT = 8;

export interface TestRoomOptions {
  /** A game server made with defineNetServer, or left out for the relay. */
  gameServer?: GameServer;
  /** One-way delay of every message, and the most jitter added to it. */
  delayMs?: number;
  jitterMs?: number;
  seedNumber?: number;
  /** How often each player's game draws a frame. */
  frameDurationMs?: number;
  /** Of every hundred latest-only sends, how many are lost on the way, in both directions; above 0, they also stop waiting for each other. */
  datagramLossPct?: number;
  /** How late the game server's tick calls may come, at most, as on a busy machine: each one late by up to this, at random. */
  tickLateMs?: number;
  /**
   * Of every hundred packets of an in-order send (a message, state, anything not latest-only), how many are lost and
   * sent again after retransmitDelayMs, holding everything behind them on that connection, as a WebSocket does.
   */
  streamLossPct?: number;
  /** How long a lost packet of an in-order send waits before it's sent again; default twice the delay, and at least 200 ms. */
  retransmitDelayMs?: number;
  /** The game server's data files, by their path from its folder, as room.readDataFile reads them (collision, nav meshes, maps). */
  findDataFile?(dataFilePath: string): ArrayBuffer | null;
  /** The game's database, as room.database: one from @zaisma/game-server's own SQLite database, or a stand-in. */
  database?: GameDatabase;
  /** The game's secrets, as room.secrets. */
  secrets?: Readonly<Record<string, string>>;
}

export interface JoinOptions {
  isSpectator?: boolean;
  /** This player's own one-way delay and jitter, when they differ from the world's. */
  delayMs?: number;
  jitterMs?: number;
}

export type StandInRoom = ReturnType<TestRoom["join"]>;
export type TestRoom = ReturnType<typeof createTestRoom>;

export function createTestRoom(options: TestRoomOptions = {}) {
  const { delayMs = 40, jitterMs = 0, seedNumber = 7, frameDurationMs = 1000 / 60, datagramLossPct = 0, tickLateMs = 0, streamLossPct = 0 } = options;
  const random = seededRandom(seedNumber);
  let nowMs = 1_800_000_000_000;
  let deliveryIndex = 0;
  const deliveries: { atMs: number; deliveryIndex: number; run: () => void }[] = [];
  const linkFreeAtMs = new Map<string, number>();
  const refusals: { playerId: string; code: string }[] = [];
  /** Links that hold everything for now, as a stalled connection does, sent all at once when it moves again. */
  const stalledLinks = new Map<string, (() => void)[]>();
  const delays = new Map<string, { delayMs: number; jitterMs: number }>();
  const traffic = new Map<string, Traffic>();
  const trafficOf = (playerId: string) => {
    if (!traffic.has(playerId)) traffic.set(playerId, blankTraffic());
    return traffic.get(playerId)!;
  };
  /** Counts a frame to or from a player, in all and by what it carried. */
  const countTraffic = (playerId: string, direction: "up" | "down", trafficKind: TrafficKind, sizeBytes: number) => {
    const held = trafficOf(playerId);
    for (const part of [held, held.byKind[trafficKind]]) {
      part[`${direction}FrameCount`] += 1;
      part[`${direction}SizeBytes`] += sizeBytes;
    }
  };
  /** What a text carries: the room's state (state sync), or a message. */
  const textKindOf = (text: string): TrafficKind => (text.startsWith('{"type":"state"') ? "state" : "messages");
  /** What bytes carry: the online core's frames, or the game's own (a kind's bytes among them). */
  const bytesKindOf = (bytes: Uint8Array): TrafficKind => (bytes[0] === NET_MARKER_BYTE && bytes[1] === NET_SYNC_CODE ? "net" : "bytes");

  /** Players whose connection is gone: what they had on its way to the room is gone with it, and nothing reaches them. */
  const goneConnectionNumbers = new Map<string, number>();
  const connectionNumberOf = (playerId: string) => goneConnectionNumbers.get(playerId) ?? 0;
  const schedule = (link: string, run: () => void, isDatagram = false) => {
    if (stalledLinks.has(link)) {
      stalledLinks.get(link)!.push(() => schedule(link, run, isDatagram));
      return;
    }
    const playerId = link.slice(link.indexOf(":") + 1);
    const connectionNumber = connectionNumberOf(playerId);
    const sending = run;
    run = () => {
      if (connectionNumberOf(playerId) === connectionNumber && rooms.has(playerId)) sending();
    };
    const linkDelay = delays.get(playerId) ?? { delayMs, jitterMs };
    if (isDatagram && datagramLossPct > 0) {
      if (random() * 100 < datagramLossPct) return;
      deliveries.push({ atMs: nowMs + linkDelay.delayMs + random() * linkDelay.jitterMs, deliveryIndex: deliveryIndex++, run });
      return;
    }
    // A lost packet of an in-order stream is sent again, and everything behind it waits for it.
    const retransmitMs = streamLossPct > 0 && random() * 100 < streamLossPct ? (options.retransmitDelayMs ?? Math.max(200, linkDelay.delayMs * 2)) : 0;
    const atMs = Math.max(nowMs + linkDelay.delayMs + random() * linkDelay.jitterMs + retransmitMs, linkFreeAtMs.get(link) ?? 0);
    linkFreeAtMs.set(link, atMs);
    deliveries.push({ atMs, deliveryIndex: deliveryIndex++, run });
  };

  const rooms = new Map<string, ReturnType<typeof standIn>>();
  /** Every room of the game in this test, by its code: the first, and any it reserves. Each player is in one at a time. */
  const cores = new Map<string, RoomCore>();
  const roomCodeOf = new Map<string, string>();
  const FIRST_ROOM_CODE = "K7Q2MX";
  let reservedCount = 0;
  const coreOf = (playerId: string) => cores.get(roomCodeOf.get(playerId) ?? FIRST_ROOM_CODE)!;
  /** Tells a player's game to go to another room, as Zaisma does: their game follows it, as the SDK does by default. */
  const sendMove = (roomCode: string, playerId: string, toRoomCode: string) => {
    if (roomCodeOf.get(playerId) === roomCode || (!roomCodeOf.has(playerId) && roomCode === FIRST_ROOM_CODE)) transportOf(roomCode).send(playerId, JSON.stringify({ type: "move", roomCode: toRoomCode }));
  };
  const transportOf = (roomCode: string): Transport => ({
    roomCode,
    send: (playerId, text) => {
      countTraffic(playerId, "down", textKindOf(text), text.length);
      schedule(`down:${playerId}`, () => rooms.get(playerId)?.receiveText(text));
    },
    sendBytes: (playerId, frame, delivery) => {
      const fromLengthBytes = frame[0] ?? 0;
      countTraffic(playerId, "down", bytesKindOf(frame.subarray(1 + fromLengthBytes)), frame.length);
      schedule(`down:${playerId}`, () => rooms.get(playerId)?.receiveFrame(frame), delivery === "latest_only");
    },
    close: () => {},
    ...(options.findDataFile ? { findDataFile: options.findDataFile } : {}),
    ...(options.database ? { database: options.database } : {}),
    ...(options.secrets ? { secrets: options.secrets } : {}),
    // A reserved room starts here at once, with the game server's setup, and its players are sent there.
    reserve: (reservedRoomCode, start) => {
      cores.set(reservedRoomCode, new RoomCore(gameServer, transportOf(reservedRoomCode), { now: () => nowMs, start: { ...start, lobbyRoomCode: roomCode } }));
      for (const playerId of start.playerIds) sendMove(roomCode, playerId, reservedRoomCode);
    },
    moveTo: (toRoomCode, ask) => {
      const target = cores.get(toRoomCode);
      const answered = target ? target.expect({ ...ask, fromRoomCode: roomCode }) : Promise.resolve({ movedPlayerIds: [], refusals: ask.players.map((player) => ({ playerId: player.id, code: "room_not_found" as never, message: "There's no such room in this test." })) });
      void answered.then((answer) => {
        for (const playerId of answer.movedPlayerIds) sendMove(roomCode, playerId, toRoomCode);
        cores.get(roomCode)?.moved(toRoomCode, answer, ask.players);
      });
    },
  });
  const nextRoomCode = () => `R${String((reservedCount += 1)).padStart(5, "0")}`;
  const gameServer = options.gameServer ? defineGameServer(options.gameServer) : relay;
  const transport = transportOf(FIRST_ROOM_CODE);
  let core = new RoomCore(gameServer, transport, { now: () => nowMs });
  cores.set(FIRST_ROOM_CODE, core);
  const tickDurationMs = gameServer.ticksPerSec ? 1000 / gameServer.ticksPerSec : null;
  /** When the game server's next tick call is due by its rhythm, and when it actually comes (late, on a busy machine). */
  let tickDueAtMs = tickDurationMs === null ? Infinity : nowMs + tickDurationMs;
  let nextTickAtMs = tickDueAtMs;
  /** Until when the game server makes no tick calls at all (a machine that froze). */
  let ticksPausedUntilMs = -Infinity;
  let nextFrameAtMs = nowMs + frameDurationMs;
  /** Games that followed a move, waiting to be welcomed in their new room before they hear "moved". */
  const nextWelcomeChecks: (() => void)[] = [];
  const frameListeners = new Set<(nowMs: number) => void>();

  /** The SDK's room as a player's game sees it, enough for the online core. */
  function standIn(playerId: string, isSpectator: boolean) {
    const listeners = new Map<string, Set<Listener>>();
    const emit = (eventName: string, ...given: unknown[]) => {
      for (const listener of [...(listeners.get(eventName) ?? [])]) listener(...given);
    };
    let tokenCount = SEND_BURST_COUNT;
    let tokensAtMs = nowMs;
    const outbox: string[] = [];
    const sendFrame = (text: string) => {
      countTraffic(playerId, "up", "messages", text.length);
      schedule(`up:${playerId}`, () => {
        const code = coreOf(playerId).receive(playerId, text);
        if (code) refusals.push({ playerId, code });
      });
    };
    const refill = () => {
      tokenCount = Math.min(SEND_BURST_COUNT, tokenCount + ((nowMs - tokensAtMs) / 1000) * SENDS_PER_SEC);
      tokensAtMs = nowMs;
    };
    const flush = () => {
      refill();
      while (outbox.length && tokenCount >= 1) {
        const taken = outbox.splice(0, COMBINED_MESSAGE_COUNT);
        sendFrame(taken.length === 1 ? `{"type":"message","data":${taken[0]}}` : `{"type":"messages","data":[${taken.join(",")}]}`);
        tokenCount -= 1;
      }
    };
    /** Goes to another room on the same room object, as the SDK follows a move: leaves this one, joins that one, and says "moved". */
    const follow = (toRoomCode: string) => {
      const target = cores.get(toRoomCode);
      if (!target) return;
      const fromCore = coreOf(playerId);
      goneConnectionNumbers.set(playerId, connectionNumberOf(playerId) + 1);
      fromCore.leave(playerId);
      roomCodeOf.set(playerId, toRoomCode);
      room.isWelcomed = false;
      const answer = target.join({ id: playerId, name: playerId.toUpperCase(), kind: "guest" }, { isSpectator });
      if (!answer.isAllowed) {
        refusals.push({ playerId, code: answer.code ?? "move_refused" });
        return;
      }
      const waitWelcome = () => {
        if (room.isWelcomed) emit("moved", { roomCode: toRoomCode });
        else nextWelcomeChecks.push(waitWelcome);
      };
      nextWelcomeChecks.push(waitWelcome);
    };
    const room = {
      me: { id: playerId, name: playerId.toUpperCase(), kind: "guest" },
      players: [] as { id: string }[],
      hostPlayerId: null as string | null,
      isSpectator,
      isWelcomed: false,
      sentMessageCount: 0,
      /** This player's view of the room's state (state sync), as the SDK's room.state: null until the first update. */
      state: null as unknown,
      /** The state as it was a moment behind the room's clock, as the SDK's room.smoothedState: here, the newest (no blending). */
      smoothedState: () => (room.state === null ? null : JSON.parse(JSON.stringify(room.state))),
      get pingDurationMs() {
        return (delays.get(playerId)?.delayMs ?? delayMs) * 2;
      },
      serverTimeMs: () => nowMs,
      send(message: unknown) {
        if (isSpectator) throw new Error("spectator_cannot_send");
        room.sentMessageCount += 1;
        outbox.push(JSON.stringify(message));
        flush();
        return true;
      },
      sendBytes(bytes: ArrayBuffer | ArrayBufferView, sendOptions?: { delivery?: string; latestKey?: string }) {
        if (isSpectator) throw new Error("spectator_cannot_send");
        refill();
        const copy = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(ArrayBuffer.isView(bytes) ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
        // Bytes go on their own, in order after anything waiting.
        flush();
        tokenCount -= 1;
        countTraffic(playerId, "up", bytesKindOf(copy), copy.length);
        schedule(
          `up:${playerId}`,
          () => {
            const code = coreOf(playerId).receiveBytes(playerId, copy);
            if (code) refusals.push({ playerId, code });
          },
          sendOptions?.delivery === "latest_only",
        );
        return true;
      },
      on(eventName: string, listener: Listener) {
        if (!listeners.has(eventName)) listeners.set(eventName, new Set());
        listeners.get(eventName)!.add(listener);
        return room;
      },
      off(eventName: string, listener: Listener) {
        listeners.get(eventName)?.delete(listener);
        return room;
      },
      receiveText(text: string) {
        const message = JSON.parse(text);
        if (message.type === "welcome") {
          room.isWelcomed = true;
          room.players = message.players;
          room.hostPlayerId = message.hostPlayerId;
        } else if (message.type === "players") {
          room.players = message.players;
          room.hostPlayerId = message.hostPlayerId;
          emit("players", room.players);
        } else if (message.type === "message") emit("message", message.data, message.fromPlayerId ?? null);
        else if (message.type === "state") {
          // As the SDK takes it: a whole view, or what changed since; "state" is heard with the state and the changes.
          if (Object.prototype.hasOwnProperty.call(message, "full")) {
            room.state = message.full;
            emit("state", room.state, null);
          } else if (Array.isArray(message.changes) && room.state !== null) {
            room.state = applyStateChanges(room.state, message.changes);
            emit("state", room.state, message.changes);
          }
        }
        else if (message.type === "probe" && !isSpectator) sendFrame(JSON.stringify({ type: "probe_answer", probeNumber: message.probeNumber }));
        else if (message.type === "move") follow(message.roomCode);
      },
      /** The roomCode this game's room is in now. */
      get roomCode() {
        return roomCodeOf.get(playerId) ?? FIRST_ROOM_CODE;
      },
      receiveFrame(frame: Uint8Array) {
        const fromLengthBytes = frame[0]!;
        const fromPlayerId = fromLengthBytes ? new TextDecoder().decode(frame.subarray(1, 1 + fromLengthBytes)) : null;
        emit("bytes", frame.slice(1 + fromLengthBytes), fromPlayerId);
      },
      flush,
    };
    return room;
  }

  /** Runs everything due up to a time, in order: deliveries, the game server's ticks, and each player's frames; or until isDone. */
  function runUntil(untilMs: number, isDone: () => boolean = () => false) {
    for (;;) {
      if (isDone()) return;
      deliveries.sort((first, second) => first.atMs - second.atMs || first.deliveryIndex - second.deliveryIndex);
      const nextDeliveryAtMs = deliveries[0]?.atMs ?? Infinity;
      const nextAtMs = Math.min(nextDeliveryAtMs, nextTickAtMs, nextFrameAtMs);
      if (nextAtMs > untilMs) break;
      nowMs = nextAtMs;
      if (nextDeliveryAtMs === nextAtMs) deliveries.shift()!.run();
      else if (nextTickAtMs === nextAtMs) {
        if (nowMs >= ticksPausedUntilMs) for (const each of cores.values()) each.tick(tickDurationMs! / 1000);
        tickDueAtMs += tickDurationMs!;
        nextTickAtMs = Math.max(tickDueAtMs + random() * tickLateMs, nowMs + 0.001);
      } else {
        for (const room of rooms.values()) if (!room.isSpectator) room.flush();
        for (const check of nextWelcomeChecks.splice(0)) check();
        for (const listener of [...frameListeners]) listener(nowMs);
        nextFrameAtMs += frameDurationMs;
      }
    }
    nowMs = untilMs;
  }

  return {
    get core() {
      return core;
    },
    /** The room as the game server's handlers get it: for a test to call a kind's onServer as the game's server code would. */
    get serverRoom() {
      return (core as any).api;
    },
    /** The room's state, as the game server's handlers get it. */
    get serverState() {
      return (core as any).state;
    },
    refusals,
    get nowMs() {
      return nowMs;
    },
    /**
     * What went to and from a player's game so far: frames and bytes each way, in all and byKind (net: the online
     * core's frames; state: state sync; messages; bytes: the game's own). A copy: take one before and one after.
     */
    traffic: (playerId: string): Traffic => JSON.parse(JSON.stringify(trafficOf(playerId))),
    /** Moves the clock on, running everything due on the way. */
    run(durationMs: number) {
      runUntil(nowMs + durationMs);
    },
    /** Runs until something is true, at most a few seconds on the clock. */
    runUntilTrue(isDone: () => boolean, maximumDurationMs = 5000) {
      const untilMs = nowMs + maximumDurationMs;
      runUntil(untilMs, isDone);
      if (!isDone()) throw new Error("It never happened.");
    },
    /** A player joins (or comes to watch), and their game has its room once the room has welcomed them. */
    join(playerId: string, joinOptions: JoinOptions = {}) {
      const room = standIn(playerId, Boolean(joinOptions.isSpectator));
      if (joinOptions.delayMs !== undefined) delays.set(playerId, { delayMs: joinOptions.delayMs, jitterMs: joinOptions.jitterMs ?? 0 });
      rooms.set(playerId, room);
      const answer = coreOf(playerId).join({ id: playerId, name: playerId.toUpperCase(), kind: "guest" }, { isSpectator: joinOptions.isSpectator });
      if (!answer.isAllowed) throw new Error(`${playerId} couldn't join: ${answer.code}`);
      this.runUntilTrue(() => room.isWelcomed);
      return room;
    },
    /** A player leaves (their game stops hearing anything). */
    leave(playerId: string) {
      rooms.delete(playerId);
      goneConnectionNumbers.set(playerId, connectionNumberOf(playerId) + 1);
      coreOf(playerId).leave(playerId);
    },
    /** A player's connection is lost: nothing reaches them or comes from them until they're back, and the room holds their place. */
    drop(playerId: string) {
      goneConnectionNumbers.set(playerId, connectionNumberOf(playerId) + 1);
      coreOf(playerId).leave(playerId, "lost");
    },
    /** A dropped player is back, on the same room object as the SDK keeps it. */
    comeBack(playerId: string) {
      const room = rooms.get(playerId)!;
      room.isWelcomed = false;
      const answer = coreOf(playerId).join({ id: playerId, name: playerId.toUpperCase(), kind: "guest" });
      if (!answer.isAllowed) throw new Error(`${playerId} couldn't come back: ${answer.code}`);
      this.runUntilTrue(() => room.isWelcomed);
    },
    /** Every frame each game draws, on the world's clock. Answers a function that stops it. */
    onFrame(listener: (nowMs: number) => void) {
      frameListeners.add(listener);
      return () => frameListeners.delete(listener);
    },
    /** Holds (or lets go of) everything a player sends, or with "down" everything sent to them: the connection stalls, then passes on what waited all at once. */
    setStalled(playerId: string, isStalled: boolean, direction: "up" | "down" = "up") {
      const link = `${direction}:${playerId}`;
      if (isStalled) stalledLinks.set(link, stalledLinks.get(link) ?? []);
      else {
        const waiting = stalledLinks.get(link) ?? [];
        stalledLinks.delete(link);
        for (const send of waiting) send();
      }
    },
    /**
     * The game server starts again as Zaisma restarts it: everything in its memory is gone, and the room carries on
     * from its state as plain JSON, a few seconds old (staleDurationMs before now, when given a copy taken then).
     */
    restart(savedState: unknown = JSON.parse(JSON.stringify((core as any).state))) {
      const players = [...((core as any).players as Map<string, { id: string; name: string; kind: string }>).values()];
      core = new RoomCore(gameServer, transport, { now: () => nowMs, state: savedState as never, players: players as never, restoreInfo: { lostDurationSec: 1, savedAt: new Date(nowMs).toISOString() } as never });
      cores.set(FIRST_ROOM_CODE, core);
    },
    /** Every room's code in this test: the first, then the ones it reserved, in order. */
    roomCodes: () => [...cores.keys()],
    /** Another room of the game as the game server's handlers get it (a reserved one, or a test's own made with addRoom), and its state. */
    roomOf(roomCode: string) {
      const held = cores.get(roomCode) as any;
      return held ? { core: held, serverRoom: held.api, get serverState() { return held.state; } } : null;
    },
    /** Starts another room of the same game, empty, as a lobby's match room or the next map; answers its code. Players go there with the first room's moveTo, or join it with joinRoom. */
    addRoom() {
      const roomCode = nextRoomCode();
      cores.set(roomCode, new RoomCore(gameServer, transportOf(roomCode), { now: () => nowMs }));
      return roomCode;
    },
    /** A copy of the room's state as plain JSON, as Zaisma saves it. */
    saveState: () => JSON.parse(JSON.stringify((core as any).state)),
    /** The game server makes no tick calls for a while, as a machine that froze; then they come on as before. */
    pauseTicks(durationMs: number) {
      ticksPausedUntilMs = nowMs + durationMs;
    },
  };
}
