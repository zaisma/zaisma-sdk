// One point at a time: the serve, the rally, and the call that ends it. Two sides, each a player's hand (swing.js) or
// a rival; the ball is court.js's. It never draws: play.js reads where everyone is each frame.
//
// Players run to the ball on their own: the rally works out where each shot will come down and sends the player
// there, so a player's whole game is the swing. A swing in time, when the player has got there, hits; when it's met
// says where it goes, and how hard and how it brushes the ball say how fast and how it spins. A ball let go that lands
// out wins the point, as it should.
//
// Each side sees the court from its own end: its "right" is +x on the near side (0) and -x on the far side (1).
import { BALL, COURT, aimShot, createBall, isInCourt, isInServiceBox, predictBall, stepBall } from "./court.js";

/** How early or late a swing may be, seconds from the moment the ball's best met, and still hit. */
const TIMING_WINDOW_SEC = 0.3;
/** How late a phone's word of a swing arrives after its peak, seconds: the reading's trip, taken off the swing's time. */
const PHONE_LATENCY_SEC = 0.04;
/** Where players stand and run: the ready spot behind the baseline, how fast and how quickly they get going. */
const READY_BEHIND_BASELINE_M = 0.5;
const RUN_SPEED_M_PER_SEC = 4.7;
/** How long a player takes to read a shot before running for it, seconds: the hand's player, and each rival's. */
const HAND_REACTION_SEC = 0.22;
/** How long after a shot a player starts back to the middle, seconds: the follow-through, and the look at the ball. */
const RECOVERY_DELAY_SEC = 0.4;
const RUN_SPEEDUP_M_PER_SEC_PER_SEC = 22;
/** How far from the body, sideways, the racket meets the ball, metres. */
const CONTACT_SIDE_M = 0.68;
/**
 * A ball's best met at the top of its bounce, or as it comes down through this height if the top is higher, metres;
 * and no deeper than this behind the baseline.
 */
const CONTACT_HEIGHT_M = 1.1;
const DEEPEST_BEHIND_BASELINE_M = 0.8;
/** A serve's toss: from the hand, up this fast, so it peaks about 1.3 m above; it may be struck above this height. */
const TOSS_FROM_HEIGHT_M = 1.5;
const TOSS_UP_M_PER_SEC = 5.2;
const SERVE_LOWEST_HEIGHT_M = 1.9;
/** How long the ball flies on after the call before the point is over, seconds. */
const AFTER_CALL_SEC = 1.1;
/**
 * A shot or a toss from another room is taken only if the ball it was hit from is where this rally has it then, give
 * or take this much, metres, and this much more for each metre a second it was flying; and never faster than this.
 */
const SHOT_REACH_M = 0.5;
const SHOT_REACH_PER_M_PER_SEC = 0.04;
const FASTEST_SHOT_M_PER_SEC = 45;
/** A toss is made within this far of the server, metres. */
const TOSS_REACH_M = 1.2;

/** The rivals: how hard and how well each hits, how fast it runs, and how often it misses. */
export const RIVAL_LEVELS = {
  easy: { title: "Easy", paceMPerSec: 15, paceSpreadMPerSec: 2, aimSpreadM: 1.4, depthM: 8.2, angleShare: 0.1, missShare: 0.14, reactionSec: 0.32, runSpeedMPerSec: 4.6, servePaceMPerSec: 19, faultShare: 0.18 },
  club: { title: "Club", paceMPerSec: 21, paceSpreadMPerSec: 3, aimSpreadM: 1, depthM: 9.3, angleShare: 0.25, missShare: 0.1, reactionSec: 0.24, runSpeedMPerSec: 5.3, servePaceMPerSec: 25, faultShare: 0.22 },
  pro: { title: "Pro", paceMPerSec: 26, paceSpreadMPerSec: 3, aimSpreadM: 0.6, depthM: 10.2, angleShare: 0.4, missShare: 0.06, reactionSec: 0.16, runSpeedMPerSec: 6.1, servePaceMPerSec: 30, faultShare: 0.25 },
};

/** +1 for the near side, -1 for the far: the near side's right is +x and its baseline at +z. */
const signOf = (side) => (side === 0 ? 1 : -1);

/**
 * A match's rally. sides is two { kind: "hand", read(deltaSec) } (a hand's reading, swing.js), { kind: "rival",
 * level } where level is a RIVAL_LEVELS key, or { kind: "remote", read(deltaSec) } for a player in another room
 * (online.js): read answers where they are and where their racket points, or null, and their shots come in through
 * takeShot and takeToss. onEvent(kind, details) hears "hit", "bounce", "net", "toss" and "call". isCalling false leaves
 * the calls to whoever judges the match online: the rally flies the ball and says where it bounces, and call() ends
 * the point. Answers { players, ball, playPoint(serve), update(deltaSec), takeShot, takeToss, call }: playPoint plays
 * one serve and what follows and settles with { winnerSide, call } or, for a fault, { isFault: true, call }.
 */
export function createRally({ sides, onEvent = () => {}, random = Math.random, isCalling = true }) {
  const players = sides.map((controller, side) => ({
    side,
    controller,
    positionM: { x: 0, z: signOf(side) * (COURT.halfLengthM + READY_BEHIND_BASELINE_M) },
    velocityMPerSec: { x: 0, z: 0 },
    targetM: { x: 0, z: signOf(side) * (COURT.halfLengthM + READY_BEHIND_BASELINE_M) },
    pointing: { x: 0.35, y: -0.25, z: -0.9 },
    /** The ball coming to this player: when and where it's best met, and on which hand; null when none is. */
    plan: null,
    isServing: false,
    lastSwingSec: -9,
    recoverFromSec: null,
  }));
  /** The ball, once struck or tossed; null between points. */
  let ball = null;
  let point = null;
  let nowSec = 0;
  let lastOutcome = null;
  const isRival = (player) => player.controller.kind === "rival";
  const isRemote = (player) => player.controller.kind === "remote";

  /** Sends a player toward where the ball coming to them is best met, or back to the ready spot if none is. */
  function planFor(player) {
    const sign = signOf(player.side);
    const samples = predictBall(ball, { durationSec: 3.5 });
    const bounceIndex = samples.findIndex((sample) => sample.bounceCount >= 1);
    if (bounceIndex < 0) return null;
    const bounceAt = samples[bounceIndex].positionM;
    // A ball that lands out or on the wrong side isn't played: the point ends where it lands.
    if (Math.sign(bounceAt.z) !== sign || !(point.isServeFlight ? isInServiceBox(bounceAt.x, bounceAt.z, player.side, point.courtSide) : isInCourt(bounceAt.x, bounceAt.z, player.side))) return null;
    let contact = null;
    let peakIndex = bounceIndex;
    for (let index = bounceIndex; index < samples.length; index += 1) {
      const sample = samples[index];
      if (sample.bounceCount >= 2) break;
      if (sample.positionM.y > samples[peakIndex].positionM.y) peakIndex = index;
      const isDeep = Math.abs(sample.positionM.z) >= COURT.halfLengthM + DEEPEST_BEHIND_BASELINE_M;
      const isAtTop = sample.velocityMPerSec.y <= 0 && sample.positionM.y <= CONTACT_HEIGHT_M;
      const isComingDown = sample.velocityMPerSec.y < 0 && samples[peakIndex].positionM.y <= CONTACT_HEIGHT_M;
      if (isAtTop || isComingDown || isDeep) {
        contact = sample;
        break;
      }
    }
    contact ??= samples[peakIndex];
    const isForehand = (contact.positionM.x - player.positionM.x) * sign >= -0.25;
    const handSign = isForehand ? 1 : -1;
    const reactionSec = isRival(player) ? RIVAL_LEVELS[player.controller.level].reactionSec : HAND_REACTION_SEC;
    return {
      runFromSec: nowSec + reactionSec,
      contactSec: nowSec + contact.sec,
      contactM: { ...contact.positionM },
      isForehand,
      bodyM: { x: contact.positionM.x - sign * handSign * CONTACT_SIDE_M, z: contact.positionM.z + sign * 0.25 },
    };
  }

  function readyTarget(player) {
    const sign = signOf(player.side);
    return { x: player.positionM.x * 0.35, z: sign * (COURT.halfLengthM + READY_BEHIND_BASELINE_M) };
  }

  /** Whether a player has got to where the ball's met: near enough to reach it. */
  const isThere = (player) => player.plan && Math.hypot(player.positionM.x - player.plan.bodyM.x, player.positionM.z - player.plan.bodyM.z) < 0.6;

  /** Strikes the ball from where it is now toward target, at pace with spin, for side. */
  function strike(side, targetM, paceMPerSec, spinPct, { isServe = false, clearanceM = 0.3 } = {}) {
    const fromM = { x: ball.positionM.x, y: Math.max(0.35, ball.positionM.y), z: ball.positionM.z };
    const shot = aimShot(fromM, targetM, paceMPerSec, spinPct, clearanceM);
    launch(side, fromM, shot.velocityMPerSec, spinPct, isServe, paceMPerSec);
  }

  /** The ball leaves side's racket from fromM: who's next, where they run, and the sound of it. agoSec flies it on first. */
  function launch(side, fromM, velocityMPerSec, spinPct, isServe, paceMPerSec, agoSec = 0) {
    ball = createBall(fromM, velocityMPerSec, spinPct);
    if (agoSec > 0) stepBall(ball, Math.min(0.6, agoSec));
    point.lastHitterSide = side;
    point.isServeFlight = isServe;
    point.shotCount += 1;
    for (const player of players) player.plan = null;
    const receiver = players[1 - side];
    receiver.plan = planFor(receiver);
    players[side].recoverFromSec = nowSec + RECOVERY_DELAY_SEC;
    onEvent("hit", { side, paceMPerSec, isServe, spinPct, positionM: { ...fromM }, velocityMPerSec: { ...velocityMPerSec }, hitterPositionM: { ...players[side].positionM } });
  }

  /**
   * A hand's swing, met against the ball coming to it. Answers { isHit, timingShare } where timingShare runs from -1
   * (early) to 1 (late), or { isHit: false, reason } with reason "early", "late" or "far" when the ball was coming and
   * was missed, or null when there was nothing to swing at.
   */
  function swingOf(player, swing) {
    const sign = signOf(player.side);
    const swingSec = nowSec - swing.peakAgoSec - (player.controller.kind === "hand" && swing.isFromKey ? 0 : PHONE_LATENCY_SEC);
    if (point.stage === "serve_toss" && player.isServing) {
      if (!ball || ball.positionM.y < SERVE_LOWEST_HEIGHT_M) return { isHit: false, reason: ball ? "late" : null };
      // Best struck just after the top of the toss.
      const offsetShare = Math.max(-1.6, Math.min(1.6, (swingSec - point.tossPeakSec - 0.08) / 0.35));
      const paceMPerSec = Math.max(18, Math.min(36, 15 + swing.peakRadPerSec * 0.85));
      // The receiver's deuce box is on the receiver's right, which is the server's left: -x for a near server.
      const deuceBoxSign = -sign;
      const wantSign = point.courtSide === "deuce" ? deuceBoxSign : -deuceBoxSign;
      // In time: the middle of the box. Late goes wide, early down the T, and too far either way misses it.
      const acrossM = 2.05 + offsetShare * 1.6;
      const depthM = COURT.serviceLineM - 1.05 + ((paceMPerSec - 18) / 18) * 0.85 + Math.abs(offsetShare) * 0.25;
      point.stage = "rally";
      strike(player.side, { x: wantSign * acrossM, z: -sign * depthM }, paceMPerSec, 12 + swing.liftShare * 20, { isServe: true, clearanceM: 0.08 });
      return { isHit: true, timingShare: Math.max(-1, Math.min(1, offsetShare)) };
    }
    if (point.stage !== "rally" || point.lastHitterSide === player.side || !player.plan) return { isHit: false, reason: null };
    const offsetSec = swingSec - player.plan.contactSec;
    if (offsetSec < -TIMING_WINDOW_SEC || ball.bounceCount < 1) return { isHit: false, reason: "early" };
    if (offsetSec > TIMING_WINDOW_SEC) return { isHit: false, reason: "late" };
    if (!isThere(player)) return { isHit: false, reason: "far" };
    const offsetShare = Math.max(-1.5, Math.min(1.5, offsetSec / (TIMING_WINDOW_SEC * 0.67)));
    const paceMPerSec = Math.max(12, Math.min(31, 9 + swing.peakRadPerSec * 0.95));
    // Early pulls the ball across the body's way, late pushes it the other: in the hitter's own left and right.
    const localAcrossM = Math.max(-5.4, Math.min(5.4, -swing.sweepSign * offsetShare * 4 + (random() - 0.5) * 0.6));
    const depthM = 6.2 + ((paceMPerSec - 12) / 19) * 5.1 - swing.liftShare * 1.1 + (paceMPerSec > 27 && swing.liftShare < 0.25 ? 0.7 : 0);
    const spinPct = Math.max(-80, Math.min(90, swing.liftShare * 85));
    strike(player.side, { x: sign * localAcrossM, z: -sign * depthM }, paceMPerSec, spinPct);
    return { isHit: true, timingShare: Math.max(-1, Math.min(1, offsetShare)) };
  }

  /** The rival's shot, when its ball arrives: away from the other player, now and then out. */
  function rivalShot(player) {
    const level = RIVAL_LEVELS[player.controller.level];
    const sign = signOf(player.side);
    const other = players[1 - player.side];
    const isMiss = random() < level.missShare;
    // Away from the other player, and into the open court, deep in the corner, if they're pulled wide.
    const isOpen = Math.abs(other.positionM.x) > 1.3;
    const awayX = other.positionM.x > 0.4 ? -2.6 : other.positionM.x < -0.4 ? 2.6 : (random() < 0.5 ? -1 : 1) * 2.4;
    let xM = awayX + (random() - 0.5) * 2 * level.aimSpreadM;
    let depthM = level.depthM + (random() - 0.5) * 2.4;
    // Now and then an angle: short and wide, dipped in with topspin, to pull the other player off the court.
    // A short ball is put away: hard, into the corner away from the other player.
    const isShortBall = Math.abs(player.plan?.contactM.z ?? COURT.halfLengthM) < COURT.halfLengthM - 2.2;
    const isAngle = !isOpen && !isShortBall && random() < level.angleShare;
    if (isOpen) xM = Math.sign(awayX) * (3.1 + random() * 0.6);
    if (isAngle) {
      xM = Math.sign(awayX) * (3.3 + random() * 0.6);
      depthM = 5.6 + random() * 1.4;
    }
    if (isMiss) {
      if (random() < 0.5) xM = Math.sign(xM || 1) * (COURT.halfWidthM + 0.4 + random() * 0.8);
      else depthM = COURT.halfLengthM + 0.4 + random();
    }
    xM = Math.max(-COURT.halfWidthM - 1.4, Math.min(COURT.halfWidthM + 1.4, xM));
    if (isShortBall) {
      xM = Math.sign(awayX) * (2.9 + random() * 0.8);
      depthM = 9 + random() * 1.8;
    }
    const paceMPerSec = (level.paceMPerSec + (random() - 0.5) * 2 * level.paceSpreadMPerSec) * (isAngle ? 0.72 : isShortBall ? 1.3 : 1);
    player.controller.arm?.swingNow(player.plan?.isForehand === false ? -1 : 1);
    strike(player.side, { x: xM, z: -sign * Math.min(COURT.halfLengthM + 2, depthM) }, paceMPerSec, isAngle ? 85 : 25 + random() * 45);
  }

  function rivalServe(player) {
    const level = RIVAL_LEVELS[player.controller.level];
    const sign = signOf(player.side);
    const deuceBoxSign = -sign;
    const wantSign = point.courtSide === "deuce" ? deuceBoxSign : -deuceBoxSign;
    const isFault = random() < (point.isSecondServe ? level.faultShare * 0.35 : level.faultShare);
    const paceMPerSec = point.isSecondServe ? level.servePaceMPerSec * 0.78 : level.servePaceMPerSec;
    let acrossM = 0.6 + random() * 3;
    let depthM = COURT.serviceLineM - 0.6 - random() * 1.6;
    if (isFault) {
      if (random() < 0.5) acrossM = random() < 0.5 ? -0.5 : COURT.halfWidthM + 0.5;
      else depthM = COURT.serviceLineM + 0.4 + random() * 0.8;
    }
    player.controller.arm?.swingNow(1, true);
    point.stage = "rally";
    strike(player.side, { x: wantSign * acrossM, z: -sign * depthM }, paceMPerSec, 15, { isServe: true, clearanceM: 0.08 });
  }

  /** Calls the point for side, with the umpire's word; the ball flies on a moment before it's settled. */
  function callPoint(winnerSide, call, isFault = false) {
    if (point.stage === "called") return;
    point.stage = "called";
    point.calledSec = nowSec;
    point.outcome = isFault ? { isFault: true, call } : { winnerSide, call };
    for (const player of players) player.plan = null;
    onEvent("call", { call, winnerSide, isFault });
  }

  /** The ball's bounce, judged. */
  function judgeBounce(at) {
    const hitter = point.lastHitterSide;
    const receiver = 1 - hitter;
    const isOnReceiverSide = Math.sign(at.z) === signOf(receiver);
    if (ball.bounceCount === 1) {
      if (point.isServeFlight) {
        const isIn = isOnReceiverSide && isInServiceBox(at.x, at.z, receiver, point.courtSide);
        onEvent("bounce", { positionM: at, isIn });
        if (!isIn && isCalling) return callPoint(receiver, point.isSecondServe ? "Double fault" : "Fault", !point.isSecondServe);
        point.isServeFlight = false;
        point.wasServeIn = true;
        return;
      }
      const isIn = isOnReceiverSide && isInCourt(at.x, at.z, receiver);
      onEvent("bounce", { positionM: at, isIn });
      if (!isIn && isCalling) return callPoint(receiver, isOnReceiverSide ? "Out" : "Net");
      return;
    }
    onEvent("bounce", { positionM: at, isIn: true });
    if (ball.bounceCount === 2 && isCalling) callPoint(hitter, point.shotCount === 1 ? "Ace" : "Winner");
  }

  function update(deltaSec) {
    nowSec += deltaSec;
    // The hands first: where they point, and any swing.
    for (const player of players) {
      if (isRemote(player)) {
        // A player in another room: where their game had them a moment ago, and where their racket pointed.
        const heard = player.controller.read(deltaSec);
        if (heard) {
          player.positionM = { ...heard.positionM };
          player.velocityMPerSec = { ...heard.velocityMPerSec };
          player.pointing = heard.pointing;
        }
      } else if (player.controller.kind === "hand") {
        const reading = player.controller.read(deltaSec);
        player.pointing = reading.pointing;
        if (point && point.stage !== "called") {
          if (reading.isTossPressed && point.stage === "serve_wait" && player.isServing) toss(player);
          if (reading.swing && ball) onEvent("swing", { side: player.side, swing: reading.swing, ...swingOf(player, reading.swing) });
        }
      } else {
        player.pointing = player.controller.arm?.read(deltaSec).pointing ?? player.pointing;
      }
    }
    if (point && point.stage !== "called") {
      const server = players[point.serverSide];
      if (point.stage === "serve_wait" && isRival(server) && nowSec - point.startSec > 1.1) toss(server);
      if (point.stage === "serve_toss" && isRival(server) && ball && nowSec >= point.tossPeakSec + 0.06) rivalServe(server);
      // A toss let fall: toss again.
      if (point.stage === "serve_toss" && ball && ball.positionM.y < 0.9 && ball.velocityMPerSec.y < 0) {
        ball = null;
        point.stage = "serve_wait";
        point.startSec = nowSec;
        onEvent("toss_dropped", { side: point.serverSide });
      }
      // The rival meets its ball when it arrives.
      for (const player of players) {
        if (isRival(player) && point.stage === "rally" && player.plan && point.lastHitterSide !== player.side && ball.bounceCount >= 1 && nowSec >= player.plan.contactSec) {
          if (isThere(player)) rivalShot(player);
          else player.plan = null;
        }
      }
    }
    if (ball) {
      const isTossing = point?.stage === "serve_toss" || point?.stage === "serve_wait";
      const happened = stepBall(ball, deltaSec);
      if (point && point.stage === "rally" && !isTossing) {
        for (const event of happened) {
          if (point.stage !== "rally") break;
          if (event.kind === "net") {
            onEvent("net", { positionM: event.positionM, isClip: event.isClip });
            if (!event.isClip && isCalling) {
              if (point.isServeFlight) callPoint(1 - point.lastHitterSide, point.isSecondServe ? "Double fault" : "Fault", !point.isSecondServe);
              else callPoint(1 - point.lastHitterSide, "Net");
            } else if (point.isServeFlight) point.isLet = true;
          }
          if (event.kind === "bounce") {
            if (point.isLet && point.isServeFlight && ball.bounceCount === 1 && isCalling) {
              const receiver = 1 - point.lastHitterSide;
              if (isInServiceBox(event.positionM.x, event.positionM.z, receiver, point.courtSide)) {
                point.stage = "called";
                point.calledSec = nowSec;
                point.outcome = { isLet: true, call: "Let" };
                onEvent("call", { call: "Let", winnerSide: null, isFault: false });
                break;
              }
            }
            judgeBounce(event.positionM);
          }
        }
      }
      // A ball that's flown off well past everything is gone.
      if (Math.abs(ball.positionM.z) > COURT.halfLengthM + 14 || Math.abs(ball.positionM.x) > 16) ball.positionM.y = -50;
    }
    // Everyone runs to where they're going; a player in another room is where their own game ran them.
    for (const player of players) {
      if (isRemote(player)) continue;
      if (player.plan && nowSec >= player.plan.runFromSec) player.targetM = player.plan.bodyM;
      else if (!player.plan && player.recoverFromSec !== null && nowSec >= player.recoverFromSec) {
        player.targetM = readyTarget(player);
        player.recoverFromSec = null;
      }
      const speedLimit = isRival(player) ? RIVAL_LEVELS[player.controller.level].runSpeedMPerSec : RUN_SPEED_M_PER_SEC;
      const wayX = player.targetM.x - player.positionM.x;
      const wayZ = player.targetM.z - player.positionM.z;
      const distanceM = Math.hypot(wayX, wayZ);
      // Slow down to arrive: never faster than can stop in the distance left.
      const wantSpeed = Math.min(speedLimit, Math.sqrt(2 * RUN_SPEEDUP_M_PER_SEC_PER_SEC * 0.7 * distanceM));
      const wantX = distanceM > 0.01 ? (wayX / distanceM) * wantSpeed : 0;
      const wantZ = distanceM > 0.01 ? (wayZ / distanceM) * wantSpeed : 0;
      const stepLimit = RUN_SPEEDUP_M_PER_SEC_PER_SEC * deltaSec;
      const changeX = wantX - player.velocityMPerSec.x;
      const changeZ = wantZ - player.velocityMPerSec.z;
      const change = Math.hypot(changeX, changeZ);
      const share = change > stepLimit ? stepLimit / change : 1;
      player.velocityMPerSec.x += changeX * share;
      player.velocityMPerSec.z += changeZ * share;
      player.positionM.x += player.velocityMPerSec.x * deltaSec;
      player.positionM.z += player.velocityMPerSec.z * deltaSec;
      // Never onto the other side of the net.
      const sign = signOf(player.side);
      if (player.positionM.z * sign < 0.6) player.positionM.z = sign * 0.6;
    }
    if (point?.stage === "called" && nowSec - point.calledSec > AFTER_CALL_SEC) {
      const finished = point;
      point = null;
      ball = null;
      lastOutcome = finished.outcome;
      finished.resolve(finished.outcome);
    }
  }

  /** Whether a ball said to be at positionM is where this rally has it, near enough. */
  function isNearBall(positionM) {
    if (!ball) return false;
    const speed = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    return Math.hypot(positionM.x - ball.positionM.x, positionM.y - ball.positionM.y, positionM.z - ball.positionM.z) <= SHOT_REACH_M + speed * SHOT_REACH_PER_M_PER_SEC;
  }

  function toss(player) {
    const sign = signOf(player.side);
    ball = createBall({ x: player.positionM.x + sign * 0.25, y: TOSS_FROM_HEIGHT_M, z: player.positionM.z - sign * 0.3 }, { x: 0, y: TOSS_UP_M_PER_SEC, z: 0 }, 0);
    point.stage = "serve_toss";
    point.tossPeakSec = nowSec + TOSS_UP_M_PER_SEC / 9.81;
    onEvent("toss", { side: player.side, positionM: { ...ball.positionM } });
  }

  return {
    players,
    /** The ball in flight or tossed, or null. */
    ball: () => ball,
    /** What stage the point is at: "serve_wait", "serve_toss", "rally", "called", or null between points. */
    stage: () => point?.stage ?? null,
    /** The clock the rally keeps, seconds. */
    nowSec: () => nowSec,
    /**
     * Plays one serve and the rally after it: serve is { serverSide, courtSide, isSecondServe }. Settles with
     * { winnerSide, call }, { isFault: true, call } for a first serve's fault, or { isLet: true } to serve again.
     */
    playPoint({ serverSide, courtSide, isSecondServe }) {
      return new Promise((resolve) => {
        ball = null;
        point = { serverSide, courtSide, isSecondServe, stage: "serve_wait", startSec: nowSec, lastHitterSide: serverSide, isServeFlight: true, shotCount: 0, resolve, tossPeakSec: 0 };
        for (const player of players) {
          const sign = signOf(player.side);
          player.plan = null;
          player.isServing = player.side === serverSide;
          // Serving from the deuce court is from the server's right; the receiver stands across, on their right too.
          const rightSign = courtSide === "deuce" ? 1 : -1;
          const place = player.isServing ? { x: sign * rightSign * 0.75, z: sign * (COURT.halfLengthM + 0.25) } : { x: sign * rightSign * 2.4, z: sign * (COURT.halfLengthM + 0.4) };
          if (!isSecondServe || player.isServing) {
            player.positionM = { ...place };
            player.velocityMPerSec = { x: 0, z: 0 };
          }
          player.targetM = { ...place };
        }
      });
    },
    update,
    /**
     * A shot from another room: { side, positionM, velocityMPerSec, spinPct, isServe, hitterPositionM }, hit agoSec
     * ago. Calling (the judge), it's taken only when it could have been hit: a serve off its own toss, high enough, or
     * a ball coming to that side once it has bounced, near where it's said to be, and no faster than a racket sends
     * one. Answers whether it was taken.
     */
    takeShot({ side, positionM, velocityMPerSec, spinPct, isServe, hitterPositionM }, agoSec = 0) {
      if (!point || point.stage === "called" || !ball) return false;
      const player = players[side];
      if (isServe !== (point.stage === "serve_toss" && player.isServing)) return false;
      if (!isServe && (point.stage !== "rally" || point.lastHitterSide === side)) return false;
      if (Math.hypot(velocityMPerSec.x, velocityMPerSec.y, velocityMPerSec.z) > FASTEST_SHOT_M_PER_SEC) return false;
      if (isCalling && (!isNearBall(positionM) || (isServe ? ball.positionM.y < SERVE_LOWEST_HEIGHT_M - 0.3 : ball.bounceCount < 1))) return false;
      if (hitterPositionM) player.positionM = { x: hitterPositionM.x, z: hitterPositionM.z };
      if (isServe) point.stage = "rally";
      const speed = Math.hypot(velocityMPerSec.x, velocityMPerSec.y, velocityMPerSec.z);
      launch(side, positionM, velocityMPerSec, Math.max(-100, Math.min(100, spinPct)), isServe, speed, agoSec);
      return true;
    },
    /** A serve's toss from another room: the ball let go at positionM by side, agoSec ago. Answers whether it was taken. */
    takeToss({ side, positionM }, agoSec = 0) {
      const player = players[side];
      if (!point || point.stage !== "serve_wait" || !player.isServing) return false;
      if (isCalling && Math.hypot(positionM.x - player.positionM.x, positionM.z - player.positionM.z) > TOSS_REACH_M) return false;
      ball = createBall({ x: positionM.x, y: TOSS_FROM_HEIGHT_M, z: positionM.z }, { x: 0, y: TOSS_UP_M_PER_SEC, z: 0 }, 0);
      point.stage = "serve_toss";
      point.tossPeakSec = nowSec - agoSec + TOSS_UP_M_PER_SEC / 9.81;
      if (agoSec > 0) stepBall(ball, Math.min(0.6, agoSec));
      onEvent("toss", { side, positionM: { ...ball.positionM } });
      return true;
    },
    /** Ends the point with the judge's call: { winnerSide, call, isFault, isLet }. */
    call({ winnerSide, call, isFault = false, isLet = false }) {
      if (!point || point.stage === "called") return;
      if (!isLet) return callPoint(winnerSide, call, isFault);
      point.stage = "called";
      point.calledSec = nowSec;
      point.outcome = { isLet: true, call };
      for (const player of players) player.plan = null;
      onEvent("call", { call, winnerSide: null, isFault: false });
    },
    /** How the last point ended, as playPoint settles, or null before the first. */
    lastOutcome: () => lastOutcome,
    BALL,
  };
}
