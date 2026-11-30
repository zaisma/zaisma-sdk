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
  const { delayMs = 40, jitterMs = 0, seedNumber = 7, frameDurationMs = 1000 / 60, datagramLossPct = 0, tickLateMs = 0 } = options;
  const random = seededRandom(seedNumber);
  let nowMs = 1_800_000_000_000;
  let deliveryIndex = 0;
  const deliveries: { atMs: number; deliveryIndex: number; run: () => void }[] = [];
  const linkFreeAtMs = new Map<string, number>();
  const refusals: { playerId: string; code: string }[] = [];
  /** Links that hold everything for now, as a stalled connection does, sent all at once when it moves again. */
  const stalledLinks = new Map<string, (() => void)[]>();
  const delays = new Map<string, { delayMs: number; jitterMs: number }>();
  const traffic = new Map<string, { upFrameCount: number; upSizeBytes: number; downFrameCount: number; downSizeBytes: number }>();
  const trafficOf = (playerId: string) => {
    if (!traffic.has(playerId)) traffic.set(playerId, { upFrameCount: 0, upSizeBytes: 0, downFrameCount: 0, downSizeBytes: 0 });
    return traffic.get(playerId)!;
  };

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
    const atMs = Math.max(nowMs + linkDelay.delayMs + random() * linkDelay.jitterMs, linkFreeAtMs.get(link) ?? 0);
    linkFreeAtMs.set(link, atMs);
    deliveries.push({ atMs, deliveryIndex: deliveryIndex++, run });
  };

  const rooms = new Map<string, ReturnType<typeof standIn>>();
  const transport: Transport = {
    roomCode: "K7Q2MX",
    send: (playerId, text) => {
      trafficOf(playerId).downFrameCount += 1;
      trafficOf(playerId).downSizeBytes += text.length;
      schedule(`down:${playerId}`, () => rooms.get(playerId)?.receiveText(text));
    },
    sendBytes: (playerId, frame, delivery) => {
      trafficOf(playerId).downFrameCount += 1;
      trafficOf(playerId).downSizeBytes += frame.length;
      schedule(`down:${playerId}`, () => rooms.get(playerId)?.receiveFrame(frame), delivery === "latest_only");
    },
    close: () => {},
  };
  const gameServer = options.gameServer ? defineGameServer(options.gameServer) : relay;
  let core = new RoomCore(gameServer, transport, { now: () => nowMs });
  const tickDurationMs = gameServer.ticksPerSec ? 1000 / gameServer.ticksPerSec : null;
  /** When the game server's next tick call is due by its rhythm, and when it actually comes (late, on a busy machine). */
  let tickDueAtMs = tickDurationMs === null ? Infinity : nowMs + tickDurationMs;
  let nextTickAtMs = tickDueAtMs;
  /** Until when the game server makes no tick calls at all (a machine that froze). */
  let ticksPausedUntilMs = -Infinity;
  let nextFrameAtMs = nowMs + frameDurationMs;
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
      trafficOf(playerId).upFrameCount += 1;
      trafficOf(playerId).upSizeBytes += text.length;
      schedule(`up:${playerId}`, () => {
        const code = core.receive(playerId, text);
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
    const room = {
      me: { id: playerId, name: playerId.toUpperCase(), kind: "guest" },
      players: [] as { id: string }[],
      hostPlayerId: null as string | null,
      isSpectator,
      isWelcomed: false,
      sentMessageCount: 0,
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
        trafficOf(playerId).upFrameCount += 1;
        trafficOf(playerId).upSizeBytes += copy.length;
        schedule(
          `up:${playerId}`,
          () => {
            const code = core.receiveBytes(playerId, copy);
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
        else if (message.type === "probe" && !isSpectator) sendFrame(JSON.stringify({ type: "probe_answer", probeNumber: message.probeNumber }));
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
        if (nowMs >= ticksPausedUntilMs) core.tick(tickDurationMs! / 1000);
        tickDueAtMs += tickDurationMs!;
        nextTickAtMs = Math.max(tickDueAtMs + random() * tickLateMs, nowMs + 0.001);
      } else {
        for (const room of rooms.values()) if (!room.isSpectator) room.flush();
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
    /** What went to and from a player's game so far: frames and bytes each way. */
    traffic: trafficOf,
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
      const answer = core.join({ id: playerId, name: playerId.toUpperCase(), kind: "guest" }, { isSpectator: joinOptions.isSpectator });
      if (!answer.isAllowed) throw new Error(`${playerId} couldn't join: ${answer.code}`);
      this.runUntilTrue(() => room.isWelcomed);
      return room;
    },
    /** A player leaves (their game stops hearing anything). */
    leave(playerId: string) {
      rooms.delete(playerId);
      goneConnectionNumbers.set(playerId, connectionNumberOf(playerId) + 1);
      core.leave(playerId);
    },
    /** A player's connection is lost: nothing reaches them or comes from them until they're back, and the room holds their place. */
    drop(playerId: string) {
      goneConnectionNumbers.set(playerId, connectionNumberOf(playerId) + 1);
      core.leave(playerId, "lost");
    },
    /** A dropped player is back, on the same room object as the SDK keeps it. */
    comeBack(playerId: string) {
      const room = rooms.get(playerId)!;
      room.isWelcomed = false;
      const answer = core.join({ id: playerId, name: playerId.toUpperCase(), kind: "guest" });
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
    },
    /** A copy of the room's state as plain JSON, as Zaisma saves it. */
    saveState: () => JSON.parse(JSON.stringify((core as any).state)),
    /** The game server makes no tick calls for a while, as a machine that froze; then they come on as before. */
    pauseTicks(durationMs: number) {
      ticksPausedUntilMs = nowMs + durationMs;
    },
  };
}
