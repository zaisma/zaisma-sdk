// This player's side of a match between two rooms (online.js): the rally runs here with this player on the near side
// and the other player's racket and body as their game sends them, drawn a moment behind. A shot this player hits
// answers at once and goes to the judge; the other player's shots arrive through the judge and fly from where they
// were hit, on the room's clock. The calls and the score are the judge's. With no server code, the host's game is the
// judge too.
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { createRally } from "./rally.js";
import { BODY_EVENT_NAME, BODY_GAP_MS, TOSS_EVENT_NAME, EVENT_NAMES, MATCH_EVENT_NAME, READY_EVENT_NAME, SHOT_EVENT_NAME, TOLD_GAP_MS, createMatchJudge, readBody, readTakenToss, readTakenShot, readTold, turnRound, wire } from "./online.js";

/** The other player is drawn this far behind the room's clock, milliseconds: their newest word has always arrived. */
const OTHERS_BEHIND_MS = 90;
/** The other player's words kept, to draw between. */
const KEPT_BODY_COUNT = 12;
/**
 * The other player's shot arrives a trip after they hit it, while the ball here flew on toward them: it's drawn easing
 * from where it was onto its new path over this long, seconds, instead of jumping. The rally itself takes the new path
 * at once.
 */
const SHOT_EASE_SEC = 0.22;

/**
 * Opens this player's side of a game in room. hand is this player's controller as a rally takes it (main.js);
 * onRallyEvent(kind, details) hears the rally's events with sides as this game sees them (0 is this player);
 * onTold(told, mySeatIndex) hears where the game stands whenever the judge says. Answers { rally, update(deltaSec),
 * ready(), seatIndex(), otherId(), stop() }: play.js shows rally, and update runs it each frame in its place.
 */
export function openOnlineGame({ room, authorityKind = "server", hand, onRallyEvent = () => {}, onTold = () => {} }) {
  const net = createNet(room, { authorityKind });
  const words = net.use(eventsKind({ eventNames: EVENT_NAMES }));
  const judge = net.authorityKind === "host" ? createMatchJudge() : null;
  /** The judge's word as this game took it last, and the seat it gives this player. */
  let told = null;
  let mySeatIndex = -1;
  let shownPointNumber = 0;
  let calledPointNumber = 0;
  let bodySentMs = -Infinity;
  let toldMs = -Infinity;
  const heardBodies = [];

  /** A place or speed between this game's court and the judge's (seat 0's): turned round for seat 1. */
  const between = (vector) => (mySeatIndex === 1 ? turnRound(vector) : vector);

  /** The other player, as their game said a moment ago: eased between their two words either side of then. */
  const other = {
    kind: "remote",
    read() {
      if (heardBodies.length === 0) return null;
      const atMs = room.serverTimeMs() - OTHERS_BEHIND_MS;
      let afterIndex = heardBodies.findIndex((body) => body.atMs >= atMs);
      if (afterIndex === -1) afterIndex = heardBodies.length - 1;
      const later = heardBodies[afterIndex];
      const earlier = heardBodies[Math.max(0, afterIndex - 1)];
      const mixShareNumber = later.atMs > earlier.atMs ? Math.max(0, Math.min(1, (atMs - earlier.atMs) / (later.atMs - earlier.atMs))) : 1;
      const mix = (from, to) => (from.y === undefined ? { x: from.x + (to.x - from.x) * mixShareNumber, z: from.z + (to.z - from.z) * mixShareNumber } : { x: from.x + (to.x - from.x) * mixShareNumber, y: from.y + (to.y - from.y) * mixShareNumber, z: from.z + (to.z - from.z) * mixShareNumber });
      const unit = (vector) => {
        const lengthNumber = Math.hypot(vector.x, vector.y, vector.z) || 1;
        return { x: vector.x / lengthNumber, y: vector.y / lengthNumber, z: vector.z / lengthNumber };
      };
      return {
        positionM: between(mix(earlier.positionM, later.positionM)),
        velocityMPerSec: between(mix(earlier.velocityMPerSec, later.velocityMPerSec)),
        shoulderHeightM: earlier.shoulderHeightM + (later.shoulderHeightM - earlier.shoulderHeightM) * mixShareNumber,
        handSide: later.handSide,
        way: unit(mix(earlier.way, later.way)),
        face: unit(mix(earlier.face, later.face)),
        handShare: later.handShare && earlier.handShare ? mix(earlier.handShare, later.handShare) : later.handShare,
      };
    },
  };

  const rally = createRally({
    sides: [hand, other],
    isCalling: false,
    onEvent(kind, details) {
      // This player's own shot and toss go to the judge.
      if (kind === "hit" && details.side === 0 && mySeatIndex !== -1) {
        tell(SHOT_EVENT_NAME, wire.shot({ atMs: room.serverTimeMs(), positionM: between(details.positionM), velocityMPerSec: between(details.velocityMPerSec), spinPct: details.spinPct, isServe: details.isServe, hitterPositionM: between(details.hitterPositionM) }));
      }
      if (kind === "toss" && details.side === 0 && mySeatIndex !== -1) tell(TOSS_EVENT_NAME, wire.toss({ atMs: room.serverTimeMs(), positionM: between(details.positionM) }));
      onRallyEvent(kind, details);
    },
  });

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

  /** A shot or a toss the judge passed on: the other player's flies from where they hit it, on the room's clock. */
  function takePassed(eventName, payload) {
    const taken = eventName === SHOT_EVENT_NAME ? readTakenShot(payload) : readTakenToss(payload);
    if (!taken || taken.seatIndex === mySeatIndex || mySeatIndex === -1) return;
    const agoSec = Math.max(0, (room.serverTimeMs() - taken.atMs) / 1000);
    const drawnBefore = drawnBall();
    if (eventName === TOSS_EVENT_NAME) rally.takeToss({ side: 1, positionM: between(taken.positionM) }, agoSec);
    else rally.takeShot({ side: 1, positionM: between(taken.positionM), velocityMPerSec: between(taken.velocityMPerSec), spinPct: taken.spinPct, isServe: taken.isServe, hitterPositionM: between(taken.hitterPositionM) }, agoSec);
    const ball = rally.ball();
    if (eventName === SHOT_EVENT_NAME && drawnBefore && ball) shotEase = { offsetM: { x: drawnBefore.positionM.x - ball.positionM.x, y: drawnBefore.positionM.y - ball.positionM.y, z: drawnBefore.positionM.z - ball.positionM.z }, leftSec: SHOT_EASE_SEC };
  }

  /** How the ball is drawn: where it is, eased from where it was drawn when the other player's shot came. */
  let shotEase = null;
  function drawnBall() {
    const ball = rally.ball();
    if (!ball || !shotEase) return ball;
    const easeShareNumber = (shotEase.leftSec / SHOT_EASE_SEC) ** 2;
    return { ...ball, positionM: { x: ball.positionM.x + shotEase.offsetM.x * easeShareNumber, y: Math.max(rally.BALL.radiusM, ball.positionM.y + shotEase.offsetM.y * easeShareNumber), z: ball.positionM.z + shotEase.offsetM.z * easeShareNumber } };
  }

  /** The judge's word on where the game stands: a new point is served here, a call ends one. */
  function takeTold(given) {
    told = given;
    mySeatIndex = told.seatIds.indexOf(net.myPlayerId);
    const localSide = (seatIndex) => (mySeatIndex === 1 ? 1 - seatIndex : seatIndex);
    if (told.isPointOn && told.pointNumber !== shownPointNumber) {
      shownPointNumber = told.pointNumber;
      heardBodies.length = Math.min(heardBodies.length, KEPT_BODY_COUNT);
      rally.playPoint({ serverSide: localSide(told.serverSeatIndex), courtSide: told.courtSide, isSecondServe: told.isSecondServe });
    }
    if (told.call && told.call.pointNumber === shownPointNumber && calledPointNumber !== shownPointNumber) {
      calledPointNumber = shownPointNumber;
      const { winnerSeatIndex, call, isFault, isLet } = told.call;
      rally.call({ winnerSide: winnerSeatIndex === null ? null : localSide(winnerSeatIndex), call, isFault, isLet });
    }
    onTold(told, mySeatIndex);
  }

  for (const eventName of [SHOT_EVENT_NAME, TOSS_EVENT_NAME]) {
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
    if (!body || (heardBodies.length && body.atMs <= heardBodies[heardBodies.length - 1].atMs)) return;
    heardBodies.push(body);
    if (heardBodies.length > KEPT_BODY_COUNT) heardBodies.shift();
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

  /** Where this player is and how they hold their racket, for the other's game. */
  function sendBody() {
    const nowMs = room.serverTimeMs();
    if (mySeatIndex === -1 || nowMs - bodySentMs < BODY_GAP_MS) return;
    bodySentMs = nowMs;
    const me = rally.players[0];
    if (!me.lastOwnWay || !me.lastOwnFace) return;
    const unit = (vector) => {
      const lengthNumber = Math.hypot(vector.x, vector.y, vector.z) || 1;
      return { x: vector.x / lengthNumber, y: vector.y / lengthNumber, z: vector.z / lengthNumber };
    };
    const flat = (vector) => ({ x: vector.x, z: vector.z });
    words.send(BODY_EVENT_NAME, wire.body({ atMs: nowMs, positionM: between(flat(me.positionM)), velocityMPerSec: between(flat(me.velocityMPerSec)), shoulderHeightM: me.shoulderHeightM, handSide: me.handSide, way: unit(me.lastOwnWay), face: unit(me.lastOwnFace), handShare: me.handShare }), { delivery: "latest_only" });
  }

  return {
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
    /** This player is on the court and ready: the match starts once both are. Again after a match, the same. */
    ready() {
      tell(READY_EVENT_NAME, { isReady: true });
    },
    /** The seat the judge gives this player (0 the room's maker, 1 the friend), or -1 before it says. */
    seatIndex: () => mySeatIndex,
    /** The other player's id, or null while the seat across is empty. */
    otherId: () => told?.seatIds.find((playerId) => playerId !== null && playerId !== net.myPlayerId) ?? null,
    told: () => told,
    stop() {
      net.dispose();
    },
  };
}
