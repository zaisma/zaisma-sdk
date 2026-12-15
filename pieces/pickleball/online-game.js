// This player's part of a game across rooms (online.js), singles or doubles: the rally runs here with this player
// first on the near side and everyone else's paddle and body as their games send them, drawn a moment behind. A shot
// this player hits answers at once and goes to the judge; the others' shots arrive through the judge and fly from
// where they were hit, on the room's clock. The calls and the score are the judge's. With no server code, the host's
// game is the judge too.
//
// Here the rally's players are in this player's own order: [this player, across, partner, across's partner]. The
// judge's seats map onto it by team and place in the team (localIndexOf), so every game puts its own player first.
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { createRally } from "./rally.js";
import { BODY_EVENT_NAME, BODY_GAP_MS, DOUBLES_SEAT_COUNT, DROP_EVENT_NAME, EVENT_NAMES, MATCH_EVENT_NAME, READY_EVENT_NAME, SHOT_EVENT_NAME, SINGLES_SEAT_COUNT, TOLD_GAP_MS, createMatchJudge, readBody, readTakenDrop, readTakenShot, readTold, turnRound, wire } from "./online.js";

/** The other players are drawn this far behind the room's clock, milliseconds: their newest word has always arrived. */
const OTHERS_BEHIND_MS = 90;
/** Each other player's words kept, to draw between. */
const KEPT_BODY_COUNT = 12;
/** Until the judge first says where the game stands, the room is listened to this often, milliseconds. */
const FIRST_WORD_LISTEN_GAP_MS = 50;
/** A room whose judge says nothing for this long didn't take this player, milliseconds. */
const FIRST_WORD_TIMEOUT_MS = 15000;
/**
 * The other player's shot arrives a trip after they hit it, while the ball here flew on toward them: it's drawn easing
 * from where it was onto its new path over this long, seconds, instead of jumping. The rally itself takes the new path
 * at once.
 */
const SHOT_EASE_SEC = 0.22;

/**
 * Opens this player's part of a game in room, once the judge has said where it stands. hand is this player's
 * controller as a rally takes it (main.js); seatCount is the room's size when this player made it (the host's judge
 * needs it), or null to take the room as it is; onRallyEvent(kind, details) hears the rally's events with sides and
 * players as this game sees them (0 is this player); onTold(told, mySeatIndex) hears where the game stands whenever
 * the judge says. Answers { rally, isDoubles, ready(), seatIndex(), seatIds(), localIndexOf(seatIndex), told(), stop() }:
 * play.js shows rally, and its update runs the game each frame in its place.
 */
export async function openOnlineGame({ room, authorityKind = "server", seatCount = null, hand, onRallyEvent = () => {}, onTold = () => {} }) {
  const net = createNet(room, { authorityKind });
  const words = net.use(eventsKind({ eventNames: EVENT_NAMES }));
  const judge = net.authorityKind === "host" ? createMatchJudge({ seatCount: seatCount ?? SINGLES_SEAT_COUNT }) : null;
  /** The judge's word as this game took it last, and the seat it gives this player. */
  let told = null;
  let mySeatIndex = -1;
  let shownPointNumber = 0;
  let calledPointNumber = 0;
  let bodySentMs = -Infinity;
  let toldMs = -Infinity;
  /** When this player last hit, on the room's clock: a partner's shot from before it is the one that counts. */
  let ownShotAtMs = -Infinity;
  /** Each other player's words, by their id. */
  const heardBodies = new Map();
  let rally = null;

  const myTeam = () => Math.max(0, mySeatIndex) % 2;
  const myMember = () => Math.floor(Math.max(0, mySeatIndex) / 2);
  /** Where the judge's seat is in this game's rally, and back. */
  const localIndexOf = (seatIndex) => ((seatIndex % 2) - myTeam() + 2) % 2 + 2 * ((Math.floor(seatIndex / 2) - myMember() + 2) % 2);
  const seatIndexOf = (localIndex) => ((localIndex % 2) + myTeam()) % 2 + 2 * ((Math.floor(localIndex / 2) + myMember()) % 2);
  /** A team as this game sees it: 0 is this player's. */
  const localSide = (side) => (side - myTeam() + 2) % 2;
  /** A place or speed between this game's court and the judge's (seat 0's): turned round for team 1. */
  const between = (vector) => (myTeam() === 1 ? turnRound(vector) : vector);

  /** Another player, as their game said a moment ago: eased between their two words either side of then. */
  const remoteAt = (localIndex) => ({
    kind: "remote",
    read() {
      const heard = heardFrom(told?.seatIds[seatIndexOf(localIndex)] ?? null);
      if (heard.length === 0) return null;
      const atMs = room.serverTimeMs() - OTHERS_BEHIND_MS;
      let afterIndex = heard.findIndex((body) => body.atMs >= atMs);
      if (afterIndex === -1) afterIndex = heard.length - 1;
      const later = heard[afterIndex];
      const earlier = heard[Math.max(0, afterIndex - 1)];
      const shareNumber = later.atMs > earlier.atMs ? Math.max(0, Math.min(1, (atMs - earlier.atMs) / (later.atMs - earlier.atMs))) : 1;
      const mix = (from, to) => (from.y === undefined ? { x: from.x + (to.x - from.x) * shareNumber, z: from.z + (to.z - from.z) * shareNumber } : { x: from.x + (to.x - from.x) * shareNumber, y: from.y + (to.y - from.y) * shareNumber, z: from.z + (to.z - from.z) * shareNumber });
      const unit = (vector) => {
        const lengthNumber = Math.hypot(vector.x, vector.y, vector.z) || 1;
        return { x: vector.x / lengthNumber, y: vector.y / lengthNumber, z: vector.z / lengthNumber };
      };
      return {
        positionM: between(mix(earlier.positionM, later.positionM)),
        velocityMPerSec: between(mix(earlier.velocityMPerSec, later.velocityMPerSec)),
        shoulderHeightM: earlier.shoulderHeightM + (later.shoulderHeightM - earlier.shoulderHeightM) * shareNumber,
        handSide: later.handSide,
        way: unit(mix(earlier.way, later.way)),
        face: unit(mix(earlier.face, later.face)),
        handShare: later.handShare && earlier.handShare ? mix(earlier.handShare, later.handShare) : later.handShare,
      };
    },
  });
  /** What's been heard from one player, oldest first; empty for none. */
  function heardFrom(playerId) {
    return (playerId !== null && heardBodies.get(playerId)) || [];
  }

  /** The rally, once the judge says how many play. */
  function makeRally(seatCount) {
    const isDoubles = seatCount === DOUBLES_SEAT_COUNT;
    return createRally({
      sides: [hand, remoteAt(1)],
      partners: isDoubles ? [remoteAt(2), remoteAt(3)] : null,
      isCalling: false,
      onEvent(kind, details) {
        // This player's own shot and drop go to the judge.
        if (kind === "hit" && details.playerIndex === 0 && mySeatIndex !== -1) {
          ownShotAtMs = room.serverTimeMs();
          tell(SHOT_EVENT_NAME, wire.shot({ atMs: ownShotAtMs, positionM: between(details.positionM), velocityMPerSec: between(details.velocityMPerSec), spinPct: details.spinPct, isServe: details.isServe, hitterPositionM: between(details.hitterPositionM) }));
        }
        if (kind === "drop" && details.side === 0 && rally.players[0].isServing && mySeatIndex !== -1) tell(DROP_EVENT_NAME, wire.drop({ atMs: room.serverTimeMs(), positionM: between(details.positionM) }));
        onRallyEvent(kind, details);
      },
    });
  }

  /** The host's judge hears a word, with everyone in the room seated first. */
  function hearAsJudge(playerId, eventName, payload) {
    judge.seat(room.players.map((player) => player.id));
    return judge.hear(playerId, eventName, payload, room.serverTimeMs());
  }

  /** A word for the judge: sent to the game server, or on the relay heard by the host's judge, this game's own included. */
  function tell(eventName, payload) {
    if (judge && net.isAuthority) {
      const passed = hearAsJudge(net.myPlayerId, eventName, payload);
      if (passed) words.send(passed.eventName, passed.payload);
      return;
    }
    words.send(eventName, payload);
  }

  /**
   * A shot or a drop the judge passed on: another player's flies from where they hit it, on the room's clock. A
   * partner's shot from before this player's own takes its place: the judge counts the first.
   */
  function takePassed(eventName, payload) {
    const taken = eventName === SHOT_EVENT_NAME ? readTakenShot(payload) : readTakenDrop(payload);
    if (!rally || !taken || taken.seatIndex === mySeatIndex || mySeatIndex === -1 || taken.seatIndex >= rally.players.length) return;
    const agoSec = Math.max(0, (room.serverTimeMs() - taken.atMs) / 1000);
    const drawnBefore = drawnBall();
    const playerIndex = localIndexOf(taken.seatIndex);
    const sideIndex = playerIndex % 2;
    if (eventName === DROP_EVENT_NAME) rally.takeDrop({ side: sideIndex, playerIndex, positionM: between(taken.positionM) }, agoSec);
    else {
      const isReplacing = sideIndex === 0 && rally.comingToSide() === 1 && taken.atMs < ownShotAtMs;
      rally.takeShot({ side: sideIndex, playerIndex, positionM: between(taken.positionM), velocityMPerSec: between(taken.velocityMPerSec), spinPct: taken.spinPct, isServe: taken.isServe, hitterPositionM: between(taken.hitterPositionM) }, agoSec, isReplacing);
    }
    const ball = rally.ball();
    if (eventName === SHOT_EVENT_NAME && drawnBefore && ball) shotEase = { offsetM: { x: drawnBefore.positionM.x - ball.positionM.x, y: drawnBefore.positionM.y - ball.positionM.y, z: drawnBefore.positionM.z - ball.positionM.z }, leftSec: SHOT_EASE_SEC };
  }

  /** How the ball is drawn: where it is, eased from where it was drawn when another player's shot came. */
  let shotEase = null;
  function drawnBall() {
    const ball = rally?.ball() ?? null;
    if (!ball || !shotEase) return ball;
    const shareNumber = (shotEase.leftSec / SHOT_EASE_SEC) ** 2;
    return { ...ball, positionM: { x: ball.positionM.x + shotEase.offsetM.x * shareNumber, y: Math.max(rally.BALL.radiusM, ball.positionM.y + shotEase.offsetM.y * shareNumber), z: ball.positionM.z + shotEase.offsetM.z * shareNumber } };
  }

  /** The judge's word on where the game stands: a new point is served here, a call ends one. */
  function takeTold(given) {
    if (rally && given.seatIds.length !== rally.players.length) return;
    told = given;
    mySeatIndex = told.seatIds.indexOf(net.myPlayerId);
    rally ??= makeRally(told.seatIds.length);
    if (told.isPointOn && told.pointNumber !== shownPointNumber) {
      shownPointNumber = told.pointNumber;
      ownShotAtMs = -Infinity;
      const serverIndex = localIndexOf(told.serverSeatIndex);
      // Doubles: the court each player starts in, by team and place in it, as this game orders them.
      let courts = null;
      if (told.seatCourtSides) {
        courts = [[null, null], [null, null]];
        told.seatCourtSides.forEach((courtSide, seatIndex) => {
          const localIndex = localIndexOf(seatIndex);
          courts[localIndex % 2][Math.floor(localIndex / 2)] = courtSide;
        });
      }
      rally.playPoint({ serverSide: serverIndex % 2, serverMemberIndex: Math.floor(serverIndex / 2), courtSide: told.courtSide, courts });
    }
    if (told.call && told.call.pointNumber === shownPointNumber && calledPointNumber !== shownPointNumber) {
      calledPointNumber = shownPointNumber;
      rally.call(localSide(told.call.winnerSide), told.call.call);
    }
    onTold(told, mySeatIndex);
  }

  for (const eventName of [SHOT_EVENT_NAME, DROP_EVENT_NAME]) {
    words.on(eventName, (payload, fromPlayerId) => {
      // From the judge: a word it passed on. On the relay, the host's judge hears the other player's own word first.
      if (fromPlayerId === net.authorityPlayerId) return takePassed(eventName, payload);
      if (judge && net.isAuthority && fromPlayerId !== null) {
        const passed = hearAsJudge(fromPlayerId, eventName, payload);
        if (!passed) return;
        words.send(passed.eventName, passed.payload);
        takePassed(passed.eventName, passed.payload);
      }
    });
  }
  words.on(READY_EVENT_NAME, (payload, fromPlayerId) => {
    if (judge && net.isAuthority && fromPlayerId !== null) hearAsJudge(fromPlayerId, READY_EVENT_NAME, payload);
  });
  words.on(MATCH_EVENT_NAME, (payload, fromPlayerId) => {
    if (fromPlayerId !== net.authorityPlayerId) return;
    const given = readTold(payload);
    if (given) takeTold(given);
  });
  words.on(BODY_EVENT_NAME, (payload, fromPlayerId) => {
    if (!told || fromPlayerId === net.myPlayerId || !told.seatIds.includes(fromPlayerId)) return;
    const body = readBody(payload);
    const heard = heardFrom(fromPlayerId);
    if (!body || (heard.length && body.atMs <= heard[heard.length - 1].atMs)) return;
    heardBodies.set(fromPlayerId, [...heard, body].slice(-KEPT_BODY_COUNT));
    // Only the players seated now are kept.
    for (const playerId of heardBodies.keys()) if (!told.seatIds.includes(playerId)) heardBodies.delete(playerId);
  });

  /** On the relay, the host's game is the judge: it seats, runs and tells. */
  function runJudge() {
    const isSeatChanged = judge.seat(room.players.map((player) => player.id));
    const nowMs = room.serverTimeMs();
    const isChanged = judge.run(nowMs);
    if (!isSeatChanged && !isChanged && nowMs - toldMs < TOLD_GAP_MS) return;
    toldMs = nowMs;
    const given = judge.told();
    words.send(MATCH_EVENT_NAME, given);
    takeTold(given);
  }

  /** Where this player is and how they hold the paddle, for the others' games. */
  function sendBody() {
    const nowMs = room.serverTimeMs();
    if (!rally || mySeatIndex === -1 || nowMs - bodySentMs < BODY_GAP_MS) return;
    bodySentMs = nowMs;
    const me = rally.players[0];
    if (!me.lastOwnWay || !me.lastOwnFace) return;
    const unit = (vector) => {
      const lengthNumber = Math.hypot(vector.x, vector.y, vector.z) || 1;
      return { x: vector.x / lengthNumber, y: vector.y / lengthNumber, z: vector.z / lengthNumber };
    };
    words.send(BODY_EVENT_NAME, wire.body({ atMs: nowMs, positionM: between(me.positionM), velocityMPerSec: between(me.velocityMPerSec), shoulderHeightM: me.shoulderHeightM, handSide: me.handSide, way: unit(me.lastOwnWay), face: unit(me.lastOwnFace), handShare: me.handShare }), { delivery: "latest_only" });
  }

  // Listens until the judge first says where the game stands: then this player's seat, and how many play, are known.
  await new Promise((resolve, reject) => {
    const startedMs = Date.now();
    const timer = setInterval(() => {
      net.update();
      if (judge && net.isAuthority) runJudge();
      if (rally) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedMs > FIRST_WORD_TIMEOUT_MS) {
        clearInterval(timer);
        net.dispose();
        reject(new Error("The game didn't answer. Try again in a moment."));
      }
    }, FIRST_WORD_LISTEN_GAP_MS);
  });

  return {
    isDoubles: rally.players.length === DOUBLES_SEAT_COUNT,
    rally: {
      ...rally,
      update(deltaSec) {
        net.update();
        if (judge && net.isAuthority) runJudge();
        rally.update(deltaSec);
        if (shotEase) shotEase = shotEase.leftSec > deltaSec ? { ...shotEase, leftSec: shotEase.leftSec - deltaSec } : null;
        sendBody();
      },
      drawnBall,
    },
    /** This player is on the court and ready: the game starts once both are. Again after a game, the same. */
    ready() {
      tell(READY_EVENT_NAME, { isReady: true });
    },
    /** The seat the judge gives this player (0 the room's maker, 1 across the net), or -1 while there's none. */
    seatIndex: () => mySeatIndex,
    /** Who sits in each seat, null for an empty one. */
    seatIds: () => told.seatIds,
    localIndexOf,
    told: () => told,
    stop() {
      net.dispose();
    },
  };
}
