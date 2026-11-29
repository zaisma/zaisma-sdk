// Turns: whose turn it is, kept by whoever is in charge of the room (the game server, or the host's game on the
// relay, and the next host's when it leaves). A player moves in their turn; whoever is in charge checks the move
// (the hook beforeTurnMove), counts it, passes the turn and tells everyone. A turn that runs out or whose player
// leaves passes by itself.
import { isPlainObject, jsonSizeBytes, refuse, refuseUnknown } from "../wire.js";
import { defineKind } from "./define.js";

const MAXIMUM_MOVE_SIZE_BYTES = 2 * 1024;
const MAXIMUM_RECENT_MOVES_SIZE_BYTES = 8 * 1024;
const ASK_INTERVAL_MS = 2000;

/** The turns before anyone starts them. */
const newTurns = () => ({ is_started: false, is_ended: false, order: [], turn_player_id: null, turn_number: 0, deadline_ms: null, move_count: 0, recent_moves: [], end_result: null });

/** The turns as the game reads them. */
const shown = (turns, myPlayerId) => ({
  isStarted: turns.is_started,
  isEnded: turns.is_ended,
  order: [...turns.order],
  turnPlayerId: turns.turn_player_id,
  turnNumber: turns.turn_number,
  deadlineMs: turns.deadline_ms,
  isMyTurn: myPlayerId !== null && turns.turn_player_id === myPlayerId,
  moveCount: turns.move_count,
  recentMoves: turns.recent_moves.map((entry) => ({ turnNumber: entry.turn_number, playerId: entry.player_id, move: entry.move })),
  endResult: turns.end_result,
});

function checkOrder(playerIds, present) {
  if (!Array.isArray(playerIds) || !playerIds.length || new Set(playerIds).size !== playerIds.length || playerIds.some((playerId) => !present.includes(playerId))) {
    refuse("bad_order", "playerIds isn't a list of different players in the room.", "playerIds", "Give the ids of players in the room, each once, in the order they take turns; or leave it out for everyone in join order.");
  }
  return [...playerIds];
}

/** What whoever is in charge does to the turns: the same code on a game server and in the host's game. */
function keeper(turns, { nowMs, timeLimitSec }) {
  const giveTurn = (playerId) => {
    turns.turn_player_id = playerId;
    turns.turn_number += 1;
    turns.deadline_ms = timeLimitSec > 0 ? nowMs() + timeLimitSec * 1000 : null;
  };
  const nextAfter = (playerId) => {
    const index = turns.order.indexOf(playerId);
    return turns.order.length ? turns.order[(index + 1) % turns.order.length] : null;
  };
  const isRunning = () => turns.is_started && !turns.is_ended && turns.turn_player_id !== null;
  return {
    isRunning,
    start(order) {
      Object.assign(turns, newTurns(), { is_started: true, order });
      giveTurn(order[0]);
    },
    /** A move in the turn's player's turn; isTurnPassed says whether the turn then passes. */
    move(playerId, move, isTurnPassed) {
      turns.move_count += 1;
      turns.recent_moves.push({ turn_number: turns.turn_number, player_id: playerId, move });
      while (turns.recent_moves.length > 1 && jsonSizeBytes(turns.recent_moves) > MAXIMUM_RECENT_MOVES_SIZE_BYTES) turns.recent_moves.shift();
      if (isTurnPassed) giveTurn(nextAfter(playerId));
    },
    pass() {
      giveTurn(nextAfter(turns.turn_player_id));
    },
    setOrder(order) {
      const hadTurn = turns.turn_player_id;
      turns.order = order;
      if (isRunning() && !order.includes(hadTurn)) giveTurn(order[0]);
    },
    /** A player is gone: out of the order, and their turn passes. Answers whether anything changed. */
    leave(playerId) {
      if (!turns.order.includes(playerId)) return false;
      const next = nextAfter(playerId);
      const hadTurn = turns.turn_player_id === playerId;
      turns.order = turns.order.filter((each) => each !== playerId);
      if (hadTurn && isRunning()) {
        if (turns.order.length) giveTurn(next);
        else {
          turns.turn_player_id = null;
          turns.deadline_ms = null;
        }
      }
      return true;
    },
    end(endResult) {
      turns.is_ended = true;
      turns.turn_player_id = null;
      turns.deadline_ms = null;
      turns.end_result = endResult ?? null;
    },
    /** Passes a turn that ran out. Answers whether it did. */
    passIfTimedOut() {
      if (!isRunning() || turns.deadline_ms === null || nowMs() < turns.deadline_ms) return false;
      giveTurn(nextAfter(turns.turn_player_id));
      return true;
    },
  };
}

const isTurnsShape = (said) =>
  isPlainObject(said) && typeof said.is_started === "boolean" && typeof said.is_ended === "boolean" && Array.isArray(said.order) && said.order.every((playerId) => typeof playerId === "string") && (said.turn_player_id === null || typeof said.turn_player_id === "string") && Number.isInteger(said.turn_number) && (said.deadline_ms === null || Number.isFinite(said.deadline_ms)) && Number.isInteger(said.move_count) && Array.isArray(said.recent_moves) && jsonSizeBytes(said) <= 4 * MAXIMUM_RECENT_MOVES_SIZE_BYTES;

/** Turns. The setting turnTimeLimitSec passes a turn that runs out; a leaver's turn passes at once. */
export function turnsKind(given = {}) {
  refuseUnknown(given, [], "turnsKind");
  return defineKind({
    name: "turns",
    client(kindContext) {
      const isOnHost = kindContext.authorityKind === "host";
      let turns = newTurns();
      // The room's first player keeps the turns from the start; anyone else waits to be told them.
      let hasTurns = isOnHost && kindContext.isAuthority();
      let lastAskedAtMs = -Infinity;
      const listeners = { changed: new Set(), moved: new Set() };
      const keep = () => keeper(turns, { nowMs: () => kindContext.serverTimeMs(), timeLimitSec: kindContext.settings.get("turnTimeLimitSec") });
      const isKeeper = () => isOnHost && kindContext.isAuthority() && !kindContext.isSpectator;
      const current = () => shown(turns, kindContext.isSpectator ? null : kindContext.myPlayerId);
      const told = (reason, moved) => {
        if (moved) for (const listener of [...listeners.moved]) listener({ turnNumber: moved.turn_number, playerId: moved.player_id, move: moved.move }, current());
        for (const listener of [...listeners.changed]) listener(current(), reason);
      };
      /** The host's game changed the turns: everyone is told, with why. */
      const publish = (reason, moved) => {
        kindContext.send({ type: "turns", turns, reason, moved: moved ?? null });
        told(reason, moved);
      };
      const requireKeeper = (what) => {
        if (!isOnHost) refuse("not_in_charge", `With a game server, ${what} is the server's to do.`, null, "Call it in the game server's code: turns.onServer(state, room).");
        if (!isKeeper()) refuse("not_in_charge", `Only the room's host may ${what}.`, null, "Check turns.isInCharge first, or let the host's game do it.");
      };
      /** A player's move, where this game keeps the turns. */
      const takeMove = (playerId, said) => {
        if (!keep().isRunning() || turns.turn_player_id !== playerId || said.turn_number !== turns.turn_number) return;
        if (said.is_pass) {
          keep().pass();
          return publish("skipped", null);
        }
        if (jsonSizeBytes(said.move) > MAXIMUM_MOVE_SIZE_BYTES) return;
        if (kindContext.ask("beforeTurnMove", true, { playerId, turnNumber: turns.turn_number, move: said.move, roomState: null }) === false) return;
        const moved = { turn_number: turns.turn_number, player_id: playerId, move: said.move };
        keep().move(playerId, said.move, said.is_turn_passed !== false);
        publish("moved", moved);
      };

      kindContext.onMessage((kindMessage, fromPlayerId) => {
        if (!isPlainObject(kindMessage)) return;
        if (kindMessage.type === "turns") {
          // Only whoever is in charge says the turns.
          if (isOnHost ? fromPlayerId !== kindContext.authorityPlayerId() : fromPlayerId !== null) return;
          if (!isTurnsShape(kindMessage.turns)) return;
          turns = structuredClone(kindMessage.turns);
          hasTurns = true;
          const moved = isPlainObject(kindMessage.moved) ? kindMessage.moved : null;
          told(typeof kindMessage.reason === "string" ? kindMessage.reason : "moved", moved);
        } else if (kindMessage.type === "move" && isKeeper() && fromPlayerId !== null) takeMove(fromPlayerId, kindMessage);
        else if (kindMessage.type === "ask" && isKeeper() && hasTurns) kindContext.send({ type: "turns", turns, reason: "order_changed", moved: null });
      });
      kindContext.onPlayersChanged((playerIds) => {
        if (!isKeeper()) return;
        hasTurns = true;
        let hasChanged = false;
        for (const playerId of [...turns.order]) if (!playerIds.includes(playerId) && keep().leave(playerId)) hasChanged = true;
        if (hasChanged) publish("left", null);
      });
      kindContext.onReset(() => {
        turns = newTurns();
        hasTurns = isOnHost && kindContext.isAuthority();
        lastAskedAtMs = -Infinity;
      });
      kindContext.onFrame((frameDurationSec, nowMs) => {
        if (isKeeper() && keep().passIfTimedOut()) publish("timed_out", null);
        // On the relay a late joiner asks the host for the turns, and again if the answer is lost with a leaving host.
        if (isOnHost && !hasTurns && !kindContext.isSpectator && nowMs - lastAskedAtMs >= ASK_INTERVAL_MS) {
          lastAskedAtMs = nowMs;
          if (kindContext.isAuthority()) hasTurns = true;
          else kindContext.send({ type: "ask" });
        }
      });

      return {
        get current() {
          return current();
        },
        /** Whether this game keeps the turns: the host's on the relay. */
        get isInCharge() {
          return isKeeper();
        },
        /** On the relay, by the host: starts turns, in the order given or everyone in join order. */
        start(startOptions) {
          refuseUnknown(startOptions, ["playerIds"], "startOptions");
          requireKeeper("start the turns");
          keep().start(checkOrder(startOptions?.playerIds ?? kindContext.playerIds(), kindContext.playerIds()));
          publish("started", null);
        },
        /** On the relay, by the host: changes the order. Whose turn it is stays, if they're still in it. */
        setOrder(playerIds) {
          requireKeeper("change the order");
          keep().setOrder(checkOrder(playerIds, kindContext.playerIds()));
          publish("order_changed", null);
        },
        /** On the relay, by the host: ends the turns with an end result (plain JSON up to 2 KB), or null. */
        end(endResult) {
          requireKeeper("end the turns");
          if (endResult !== undefined && jsonSizeBytes(endResult) > MAXIMUM_MOVE_SIZE_BYTES) refuse("move_too_big", "endResult is over 2 KB as JSON.", "endResult", "Send less: who won and the score.");
          keep().end(endResult);
          publish("ended", null);
        },
        /**
         * A move in this player's turn: plain JSON up to 2 KB. The turn then passes, unless { isTurnPassed: false }.
         * Whoever is in charge checks it and everyone hears it. Answers false when it isn't this player's turn.
         */
        move(move, moveOptions) {
          refuseUnknown(moveOptions, ["isTurnPassed"], "moveOptions");
          if (jsonSizeBytes(move) > MAXIMUM_MOVE_SIZE_BYTES) refuse("move_too_big", "The move is over 2 KB as JSON.", "move", "Send less: what was played, not the whole board.");
          if (kindContext.isSpectator || turns.turn_player_id !== kindContext.myPlayerId || !keep().isRunning()) return false;
          const said = { type: "move", turn_number: turns.turn_number, move, is_turn_passed: moveOptions?.isTurnPassed !== false };
          if (isKeeper()) takeMove(kindContext.myPlayerId, said);
          else kindContext.send(said);
          return true;
        },
        /** Passes this player's turn without a move. Answers false when it isn't their turn. */
        pass() {
          if (kindContext.isSpectator || turns.turn_player_id !== kindContext.myPlayerId || !keep().isRunning()) return false;
          const said = { type: "move", turn_number: turns.turn_number, is_pass: true };
          if (isKeeper()) takeMove(kindContext.myPlayerId, said);
          else kindContext.send(said);
          return true;
        },
        /** "changed": every change, with why; "moved": each move as it's made. Answers a function that stops listening. */
        on(eventName, listener) {
          if (!(eventName in listeners)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", "Listen for: changed, moved.");
          if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (turns, reason) => { ... } for changed, (move, turns) => { ... } for moved.");
          listeners[eventName].add(listener);
          return () => listeners[eventName].delete(listener);
        },
      };
    },
    server: {
      setup: () => newTurns(),
      onJoin(kindState, player, kindContext) {
        kindContext.send(player.id, { type: "turns", turns: kindState, reason: "order_changed", moved: null });
      },
      onBack(kindState, player, kindContext) {
        kindContext.send(player.id, { type: "turns", turns: kindState, reason: "order_changed", moved: null });
      },
      onLeave(kindState, player, kindContext) {
        if (keeper(kindState, { nowMs: () => kindContext.serverTimeMs(), timeLimitSec: kindContext.settings.get("turnTimeLimitSec") }).leave(player.id)) kindContext.broadcast({ type: "turns", turns: kindState, reason: "left", moved: null });
      },
      onMessage(kindState, player, kindMessage, kindContext) {
        const keep = keeper(kindState, { nowMs: () => kindContext.serverTimeMs(), timeLimitSec: kindContext.settings.get("turnTimeLimitSec") });
        // A game server that doesn't tick notices a turn that ran out the next time anyone says anything.
        if (keep.passIfTimedOut()) kindContext.broadcast({ type: "turns", turns: kindState, reason: "timed_out", moved: null });
        if (!isPlainObject(kindMessage) || kindMessage.type !== "move" || !keep.isRunning() || kindState.turn_player_id !== player.id || kindMessage.turn_number !== kindState.turn_number) return;
        if (kindMessage.is_pass) {
          keep.pass();
          return kindContext.broadcast({ type: "turns", turns: kindState, reason: "skipped", moved: null });
        }
        if (jsonSizeBytes(kindMessage.move) > MAXIMUM_MOVE_SIZE_BYTES) return;
        if (kindContext.ask("beforeTurnMove", true, { playerId: player.id, turnNumber: kindState.turn_number, move: kindMessage.move, roomState: kindContext.roomState }) === false) return;
        const moved = { turn_number: kindState.turn_number, player_id: player.id, move: kindMessage.move };
        keep.move(player.id, kindMessage.move, kindMessage.is_turn_passed !== false);
        kindContext.broadcast({ type: "turns", turns: kindState, reason: "moved", moved });
      },
      onTick(kindState, tickDurationSec, kindContext) {
        if (keeper(kindState, { nowMs: () => kindContext.serverTimeMs(), timeLimitSec: kindContext.settings.get("turnTimeLimitSec") }).passIfTimedOut()) kindContext.broadcast({ type: "turns", turns: kindState, reason: "timed_out", moved: null });
      },
      api(kindState, kindContext) {
        const keep = keeper(kindState, { nowMs: () => kindContext.serverTimeMs(), timeLimitSec: kindContext.settings.get("turnTimeLimitSec") });
        const publish = (reason) => kindContext.broadcast({ type: "turns", turns: kindState, reason, moved: null });
        return {
          get current() {
            return shown(kindState, null);
          },
          /** Starts turns, in the order given or everyone in join order. */
          start(startOptions) {
            refuseUnknown(startOptions, ["playerIds"], "startOptions");
            keep.start(checkOrder(startOptions?.playerIds ?? kindContext.playerIds(), kindContext.playerIds()));
            publish("started");
          },
          setOrder(playerIds) {
            keep.setOrder(checkOrder(playerIds, kindContext.playerIds()));
            publish("order_changed");
          },
          /** Passes the turn on, as if its player passed. Answers false when turns aren't running. */
          skip() {
            if (!keep.isRunning()) return false;
            keep.pass();
            publish("skipped");
            return true;
          },
          end(endResult) {
            if (endResult !== undefined && jsonSizeBytes(endResult) > MAXIMUM_MOVE_SIZE_BYTES) refuse("move_too_big", "endResult is over 2 KB as JSON.", "endResult", "Send less: who won and the score.");
            keep.end(endResult);
            publish("ended");
          },
        };
      },
    },
  });
}
