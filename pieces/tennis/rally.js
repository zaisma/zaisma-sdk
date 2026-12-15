// One point at a time: the serve, the rally, and the call that ends it. Two sides, each a player's hand (hands.js) or
// a rival; the ball is court.js's, and a player's shots come off their racket (racket.js). It never draws: play.js
// reads where everyone is each frame.
//
// A player's racket is real: the ball is hit only when it meets the strings, and goes where they send it. What the game
// does for a player is their feet: it works out where the ball coming to them can be met after its bounce and runs
// them there, stooping for a low ball and stretching for a high one, so the ball comes through where their racket
// swings. Serving, they stand still: the toss goes up out to their racket's side. Their whole game is the swing:
// when, how hard, which way. Where the camera tracks the phone, the body comes to where they hold the racket, its
// height and how far out, and the swing's own path through the air counts.
//
// The rules are tennis's: a toss and a serve into the service box across, a second serve after a fault, a let when a
// serve clips the net and lands in, and a ball that bounces twice, lands out or goes into the net loses the point. The
// serve must bounce before it's returned; after that any ball may be met out of the air. Each side sees the court from
// its own end: its "right" is +x on the near side (0) and -x on the far side (1).
import { BALL, COURT, aimShot, createBall, isInCourt, isInServiceBox, predictBall, stepBall } from "./court.js";
import { createRacket, reachOf, reachOfHand, vector } from "./racket.js";
import { faceFacingForward, wayOf } from "./hands.js";

/** A player's body: the shoulder that swings, standing, how far it can stoop or stretch, and how far out from the middle. */
const STANDING_SHOULDER_HEIGHT_M = 1.36;
const LOWEST_SHOULDER_HEIGHT_M = 0.82;
const HIGHEST_SHOULDER_HEIGHT_M = 1.55;
/** How far past a ducking player's own height the rally bends or stretches them toward the ball, metres. */
const DUCK_HELP_M = 0.15;
const SHOULDER_SIDE_M = 0.24;
/** Where players wait, behind the baseline; and the furthest they get behind it, short of the wall round the court. */
const READY_BEHIND_BASELINE_M = 0.5;
const DEEPEST_STANDING_BEHIND_BASELINE_M = 4;
/** How fast players run and get going, and how long the hand's player takes to read a shot, seconds. */
const RUN_SPEED_M_PER_SEC = 5.4;
const RUN_SPEEDUP_M_PER_SEC_PER_SEC = 24;
const HAND_REACTION_SEC = 0.16;
/** A tracked hand's place is kept this long when a reading comes without it, seconds. */
const HAND_SHARE_HELD_SEC = 0.6;
/** How long after a shot a player heads back to where they wait, seconds. */
const RECOVERY_DELAY_SEC = 0.4;
/**
 * A bounced ball is met as it comes down through the height the racket is held at, standing, or at the top of its
 * bounce if lower: held high, it's taken high and early; held low, let drop. Between these heights, metres; and never
 * deeper than this behind the baseline.
 */
const LOWEST_CONTACT_HEIGHT_M = 0.7;
const HIGHEST_CONTACT_HEIGHT_M = 1.45;
const DEEPEST_BEHIND_BASELINE_M = 3.4;
/** How a rival's racket points when it meets the ball, from the shoulder: about level, as most players meet it. */
const CONTACT_PITCH_RAD = -0.15;
/** How quickly the game follows how a hand holds its racket (its pitch), a share a second: soon, but not each wobble. */
const PITCH_FOLLOW_PER_SEC = 12;
/** Where a racket points as it meets the ball, planned: out to the side, this far round toward forward, radians. */
const CONTACT_HEADING_RAD = 0.3;
/** The body's place is settled this long before the ball arrives, seconds: from then on the swing is the player's alone. */
const PLACE_SETTLED_BEFORE_SEC = 0.18;
/**
 * The toss: from the hand at this height, this far in front of the hitting shoulder and this much further out to the
 * racket's side, where the arm reaches up to meet it, up this fast, so it peaks about 1.3 m above.
 */
const TOSS_FROM_HEIGHT_M = 1.5;
const TOSS_FORWARD_M = 0.45;
const TOSS_OUT_M = 0.35;
const TOSS_UP_M_PER_SEC = 5.2;
/** A toss let fall below this height is caught and tossed again, metres. */
const TOSS_CAUGHT_HEIGHT_M = 0.9;
/** A serve is a swing: a tossed ball falling on a racket moving slower than this, metres a second, falls past it. */
const SERVE_FACE_SPEED_M_PER_SEC = 3.5;
/** A serve's strings count this much bigger all round, metres: the line of a swing over the head is hard to see. */
const SERVE_SLACK_M = 0.15;
/**
 * A hand's shot is helped over the net: this share of its flight is taken from the one that, at the same pace and in
 * the same direction, clears the net and lands deep. Where it goes across the court stays the player's.
 */
const LIFT_HELP_SHARE_NUMBER = 0.55;
const LIFT_HELP_CLEARANCE_M = 0.45;
/** The slowest the help takes a shot down to, so it comes down in, metres a second along the ground. */
const LIFT_HELP_SLOWEST_M_PER_SEC = 9;
/**
 * A serve is helped all the way over the net and down into the service box, at the pace and in the direction it was
 * hit: it's the first thing a new player tries, and missing it stops the game. Whether it's in across is the player's.
 */
const SERVE_LIFT_HELP_SHARE_NUMBER = 1;
const SERVE_LIFT_HELP_CLEARANCE_M = 0.15;
/**
 * A serve's wrist snap: the arm the racket's worked out from leaves out the wrist breaking through at the top, which is
 * most of a real serve's pace, so a serve leaves the strings this much faster, up to this fast, metres a second.
 */
const SERVE_SNAP_SHARE_NUMBER = 1.35;
const FASTEST_SERVE_M_PER_SEC = 42;
/** A helped serve comes off the strings with at least this much topspin (spinPct): the kick that brings a hard serve down into the box. */
const SERVE_KICK_SPIN_PCT = 75;
/** A swing that moves the strings this fast, metres a second, is a swing at the ball (for saying how a miss was missed). */
const SWING_FACE_SPEED_M_PER_SEC = 3.5;
/** How long the ball flies on after the call before the point is over, seconds. */
const AFTER_CALL_SEC = 1.1;
/**
 * A shot or a toss from another room is taken only if the ball it was hit from is where this rally has it then, give
 * or take this much, metres, and this much more for each metre a second it was flying; and never faster than this.
 */
const SHOT_REACH_M = 0.5;
const SHOT_REACH_PER_M_PER_SEC = 0.04;
const FASTEST_SHOT_M_PER_SEC = 45;
/** A toss is made within this far of the server's own shoulder, metres. */
const TOSS_REACH_M = 1.2;

/** The rivals: how hard and how well each hits, how fast it runs, and how often it misses. */
export const RIVAL_LEVELS = {
  easy: { title: "Easy", paceMPerSec: 15, paceSpreadMPerSec: 2, aimSpreadM: 1.4, depthM: 8.2, angleShare: 0.1, missShare: 0.14, reactionSec: 0.32, runSpeedMPerSec: 4.6, servePaceMPerSec: 19, faultShare: 0.18 },
  club: { title: "Club", paceMPerSec: 21, paceSpreadMPerSec: 3, aimSpreadM: 1, depthM: 9.3, angleShare: 0.25, missShare: 0.1, reactionSec: 0.24, runSpeedMPerSec: 5.3, servePaceMPerSec: 25, faultShare: 0.22 },
  pro: { title: "Pro", paceMPerSec: 26, paceSpreadMPerSec: 3, aimSpreadM: 0.6, depthM: 10.2, angleShare: 0.4, missShare: 0.06, reactionSec: 0.16, runSpeedMPerSec: 6.1, servePaceMPerSec: 30, faultShare: 0.25 },
};

/** +1 for the near side, -1 for the far: the near side's right is +x and its baseline at +z. */
const signOf = (side) => (side === 0 ? 1 : -1);

/** A way in a player's own frame (x their right, z toward them) put into the court's, at their end, turned by yawRad. */
function toCourt(way, side, yawRad = 0) {
  const signNumber = signOf(side);
  const x = way.x * signNumber;
  const z = way.z * signNumber;
  const cosineNumber = Math.cos(yawRad);
  const sineNumber = Math.sin(yawRad);
  return { x: x * cosineNumber + z * sineNumber, y: way.y, z: z * cosineNumber - x * sineNumber };
}

/**
 * A match's rally. sides is two { kind: "hand", read(deltaSec, serveStage) } (a hand's reading, hands.js; serveStage
 * "wait" while that player is to toss, "toss" while it's up, else null), { kind: "rival", level } where level is a
 * RIVAL_LEVELS key, or { kind: "remote", read(deltaSec) } for a player in another room (online.js): read answers where
 * they are and how they hold their racket, or null, and their shots come in through takeShot and takeToss.
 * onEvent(kind, details) hears "hit", "bounce", "net", "toss", "toss_dropped", "swing" and "call". isCalling false
 * leaves the calls to whoever judges the match online: the rally flies the ball and says where it bounces, and call()
 * ends the point. Answers { players, ball, stage, comingToSide, nowSec, playPoint(serve), update(deltaSec), takeShot,
 * takeToss, call }: playPoint plays one serve and what follows and settles with { winnerSide, call }, { isFault: true,
 * call } for a first serve's fault, or { isLet: true, call } to serve again.
 */
export function createRally({ sides, onEvent = () => {}, random = Math.random, isCalling = true }) {
  const players = sides.map((controller, side) => {
    const readyM = { x: 0, z: signOf(side) * (COURT.halfLengthM + READY_BEHIND_BASELINE_M) };
    return {
      side,
      controller,
      positionM: { ...readyM },
      velocityMPerSec: { x: 0, z: 0 },
      targetM: { ...readyM },
      shoulderHeightM: STANDING_SHOULDER_HEIGHT_M,
      handSide: "right",
      racket: createRacket(),
      /** The racket's way last frame, in the court's frame, for drawing. */
      way: wayOf(0.95, -0.35),
      /** The ball coming to this player: when and where it can be met, and how; null when none is. */
      plan: null,
      isServing: false,
      recoverFromSec: null,
      /** How the racket's held (its pitch), followed: the game stoops the player so the ball comes through it. */
      heldPitchRad: CONTACT_PITCH_RAD,
      handShare: null,
      handShareAtSec: -Infinity,
      /** How far a hand's player has ducked, as a share of their standing height (hands.js), or null without a camera body. */
      duckShare: null,
      /** Where a tracked hand is held lately, in the player's frame (hands.js's handShare), or null without one. */
      heldHandShare: null,
      /** The fastest the strings moved near the ball's arrival, and when: for saying how a miss was missed. */
      swingPeak: null,
      /** A rival's last swing, for drawing its follow-through. */
      lastSwing: null,
      lastOwnWay: null,
      lastOwnFace: null,
    };
  });
  /** The ball, once struck or tossed; null between points. */
  let ball = null;
  let point = null;
  let nowSec = 0;
  let lastOutcome = null;

  const handSignOf = (player) => (player.handSide === "left" ? -1 : 1);
  const isHand = (player) => player.controller.kind === "hand";
  const isRival = (player) => player.controller.kind === "rival";
  const isRemote = (player) => player.controller.kind === "remote";
  const levelOf = (player) => RIVAL_LEVELS[player.controller.level];

  function readyTarget(player) {
    const signNumber = signOf(player.side);
    return { x: player.positionM.x * 0.35, z: signNumber * (COURT.halfLengthM + READY_BEHIND_BASELINE_M) };
  }

  /** The serve's turn: a server faces the service box they serve to, not straight down the court. */
  function serveYawOf(player) {
    if (!point || !player.isServing || (point.stage !== "serve_wait" && point.stage !== "serve_toss")) return 0;
    const signNumber = signOf(player.side);
    // The receiver's deuce box is on the receiver's right, the server's left: -x for a near server.
    const boxSignNumber = point.courtSide === "deuce" ? -signNumber : signNumber;
    const target = { x: boxSignNumber * COURT.halfWidthM * 0.5, z: -signNumber * COURT.serviceLineM * 0.6 };
    const turnRad = Math.atan2(target.x - player.positionM.x, target.z - player.positionM.z) - Math.atan2(0, -signNumber);
    return Math.atan2(Math.sin(turnRad), Math.cos(turnRad));
  }

  /** The shoulder that swings, in the court. */
  function shoulderOf(player, yawRad = 0) {
    const offset = toCourt({ x: handSignOf(player) * SHOULDER_SIDE_M, y: 0, z: 0 }, player.side, yawRad);
    return { x: player.positionM.x + offset.x, y: player.shoulderHeightM, z: player.positionM.z + offset.z };
  }

  /**
   * Plans where the player meets the ball coming to them, after its bounce: at the top of the bounce or coming down
   * through a comfortable height; and where their body goes so it comes through their racket's swing. Null when the ball
   * lands out, or on the wrong side, and should be let go.
   */
  function planFor(player) {
    const signNumber = signOf(player.side);
    const samples = predictBall(ball, { durationSec: 3.5 });
    const bounceIndex = samples.findIndex((sample) => sample.bounceCount >= 1);
    if (bounceIndex < 0) return null;
    const bounceAt = samples[bounceIndex].positionM;
    const isServe = point.isServeFlight;
    const landsIn = Math.sign(bounceAt.z) === signNumber && (isServe ? isInServiceBox(bounceAt.x, bounceAt.z, player.side, point.courtSide) : isInCourt(bounceAt.x, bounceAt.z, player.side));
    if (!landsIn) return null;
    const contactHeightM = Math.max(LOWEST_CONTACT_HEIGHT_M, Math.min(HIGHEST_CONTACT_HEIGHT_M, STANDING_SHOULDER_HEIGHT_M + reachFor(player, true).centerM.y));
    let contact = null;
    let risingIndex = null;
    let peakIndex = bounceIndex;
    for (let index = bounceIndex; index < samples.length; index += 1) {
      const sample = samples[index];
      if (sample.bounceCount >= 2) break;
      if (sample.positionM.y > samples[peakIndex].positionM.y) peakIndex = index;
      if (risingIndex === null && sample.velocityMPerSec.y > 0 && sample.positionM.y >= contactHeightM) risingIndex = index;
      const isDeep = Math.abs(sample.positionM.z) >= COURT.halfLengthM + DEEPEST_BEHIND_BASELINE_M;
      const isAtTop = sample.velocityMPerSec.y <= 0 && samples[peakIndex].positionM.y <= contactHeightM;
      const isComingDown = sample.velocityMPerSec.y < 0 && sample.positionM.y <= contactHeightM;
      if (isAtTop || isComingDown) {
        contact = sample;
        break;
      }
      // A high ball that would carry them past the back of the court is taken on the rise, as it comes up through the racket's height.
      if (isDeep) {
        contact = risingIndex === null ? sample : samples[risingIndex];
        break;
      }
    }
    contact ??= samples[peakIndex];
    // Forehand or backhand: which side of the body the ball comes on, in the player's own frame.
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const ownAcrossM = (contact.positionM.x - player.positionM.x) * signNumber;
    const reactionSec = isRival(player) ? levelOf(player).reactionSec : HAND_REACTION_SEC;
    const plan = { runFromSec: nowSec + reactionSec, contactSec: nowSec + contact.sec, contactM: { ...contact.positionM }, isForehand: ownAcrossM * handSignNumber >= -0.3, shoulderHeightM: STANDING_SHOULDER_HEIGHT_M, bodyM: null };
    placeFor(player, plan);
    return plan;
  }

  /**
   * Where the strings' middle is from the swinging shoulder as the ball is met, in the player's own frame: the racket
   * pointing out to the side the ball comes on, at the pitch it's held at now; or, for a tracked hand, where it's held,
   * how high and how far out, on that side.
   */
  function reachFor(player, isForehand) {
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const pitchRad = isHand(player) ? Math.max(-1.0, Math.min(0.6, player.heldPitchRad)) : CONTACT_PITCH_RAD;
    const ownHeadingRad = (isForehand ? handSignNumber > 0 : handSignNumber < 0) ? CONTACT_HEADING_RAD : Math.PI - CONTACT_HEADING_RAD;
    const contactWay = wayOf(ownHeadingRad, pitchRad);
    const reach = reachOf(contactWay, { x: 0, y: 0, z: -1 });
    if (!isHand(player) || !player.heldHandShare) return reach;
    const held = player.heldHandShare;
    return reachOfHand({ x: Math.sign(reach.handM.x || 1) * Math.abs(held.x), y: held.y, z: held.z }, contactWay);
  }

  /**
   * Where the body goes, and how low, for the ball to come through the racket's swing: the racket meets it pointing out
   * to that side, at the pitch it's held at now, so the shoulder is that far back across and that far above it. Kept up
   * to date as the hand changes how it holds the racket, until the ball arrives.
   */
  function placeFor(player, plan) {
    const signNumber = signOf(player.side);
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const reach = reachFor(player, plan.isForehand);
    plan.shoulderHeightM = Math.max(LOWEST_SHOULDER_HEIGHT_M, Math.min(HIGHEST_SHOULDER_HEIGHT_M, plan.contactM.y - reach.centerM.y));
    // The body, so the strings' middle comes to the ball: the reach back from it, and the shoulder's own place on the body.
    const ownBodyAcrossM = -reach.centerM.x - handSignNumber * SHOULDER_SIDE_M;
    plan.bodyM = { x: plan.contactM.x + ownBodyAcrossM * signNumber, z: plan.contactM.z - reach.centerM.z * signNumber };
  }

  /** Whether a player has got to where the ball's met: near enough to reach it. */
  const isThere = (player) => player.plan && Math.hypot(player.positionM.x - player.plan.bodyM.x, player.positionM.z - player.plan.bodyM.z) < 0.6;

  /** A shot's bookkeeping, whoever hit it: who's next, where they go, and the sound of it. */
  function afterShot(side, isServe, sweetShareNumber = 1) {
    point.lastHitterSide = side;
    point.isServeFlight = isServe;
    point.shotCount += 1;
    point.stage = "rally";
    const hitter = players[side];
    hitter.plan = null;
    hitter.recoverFromSec = nowSec + RECOVERY_DELAY_SEC;
    hitter.swingPeak = null;
    const receiver = players[1 - side];
    receiver.plan = planFor(receiver);
    receiver.swingPeak = null;
    const speedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    onEvent("hit", { side, paceMPerSec: speedMPerSec, isServe, sweetShare: sweetShareNumber, shotCount: point.shotCount, spinPct: ball.spinPct, positionM: { ...ball.positionM }, velocityMPerSec: { ...ball.velocityMPerSec }, hitterPositionM: { ...hitter.positionM } });
  }

  /** A rival's shot from where the ball is now toward target, at pace with spin. */
  function rivalStrike(player, targetM, paceMPerSec, spinPct, { isServe = false, clearanceM = 0.3 } = {}) {
    const fromM = { x: ball.positionM.x, y: Math.max(0.35, ball.positionM.y), z: ball.positionM.z };
    const shot = aimShot(fromM, targetM, paceMPerSec, spinPct, clearanceM);
    ball = createBall(fromM, shot.velocityMPerSec, spinPct);
    afterShot(player.side, isServe);
  }

  /** The rival's shot, when its ball arrives: away from the other player, now and then out. */
  function rivalShot(player) {
    const level = levelOf(player);
    const signNumber = signOf(player.side);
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
    player.lastSwing = { atSec: nowSec, isForehand: player.plan?.isForehand !== false };
    rivalStrike(player, { x: xM, z: -signNumber * Math.min(COURT.halfLengthM + 2, depthM) }, paceMPerSec, isAngle ? 85 : 25 + random() * 45);
  }

  function rivalServe(player) {
    const level = levelOf(player);
    const signNumber = signOf(player.side);
    const deuceBoxSignNumber = -signNumber;
    const wantSignNumber = point.courtSide === "deuce" ? deuceBoxSignNumber : -deuceBoxSignNumber;
    const isFault = random() < (point.isSecondServe ? level.faultShare * 0.35 : level.faultShare);
    const paceMPerSec = point.isSecondServe ? level.servePaceMPerSec * 0.78 : level.servePaceMPerSec;
    let acrossM = 0.6 + random() * 3;
    let depthM = COURT.serviceLineM - 0.6 - random() * 1.6;
    if (isFault) {
      if (random() < 0.5) acrossM = random() < 0.5 ? -0.5 : COURT.halfWidthM + 0.5;
      else depthM = COURT.serviceLineM + 0.4 + random() * 0.8;
    }
    player.lastSwing = { atSec: nowSec, isServe: true };
    rivalStrike(player, { x: wantSignNumber * acrossM, z: -signNumber * depthM }, paceMPerSec, 15, { isServe: true, clearanceM: 0.08 });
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

  function callLet() {
    point.stage = "called";
    point.calledSec = nowSec;
    point.outcome = { isLet: true, call: "Let" };
    for (const player of players) player.plan = null;
    onEvent("call", { call: "Let", winnerSide: null, isFault: false });
  }

  /** The ball's bounce, judged. */
  function judgeBounce(bounceAtM) {
    const hitter = point.lastHitterSide;
    const receiverSideIndex = 1 - hitter;
    const isOnReceiverSide = Math.sign(bounceAtM.z) === signOf(receiverSideIndex);
    if (ball.bounceCount === 1) {
      if (point.isServeFlight) {
        const isIn = isOnReceiverSide && isInServiceBox(bounceAtM.x, bounceAtM.z, receiverSideIndex, point.courtSide);
        onEvent("bounce", { positionM: bounceAtM, isIn });
        if (!isIn && isCalling) return callPoint(receiverSideIndex, point.isSecondServe ? "Double fault" : "Fault", !point.isSecondServe);
        if (isIn && point.isLet && isCalling) return callLet();
        point.isServeFlight = false;
        return;
      }
      const isIn = isOnReceiverSide && isInCourt(bounceAtM.x, bounceAtM.z, receiverSideIndex);
      onEvent("bounce", { positionM: bounceAtM, isIn });
      if (!isIn && isCalling) return callPoint(receiverSideIndex, isOnReceiverSide ? "Out" : "Net");
      return;
    }
    onEvent("bounce", { positionM: bounceAtM, isIn: true });
    if (ball.bounceCount === 2 && isCalling) callPoint(hitter, point.shotCount === 1 ? "Ace" : "Winner");
  }

  /** The toss: up from the hand in front of the hitting shoulder, out to the racket's side. */
  function toss(player) {
    const yawRad = serveYawOf(player);
    const shoulder = shoulderOf(player, yawRad);
    const forward = toCourt({ x: 0, y: 0, z: -1 }, player.side, yawRad);
    const out = toCourt({ x: handSignOf(player), y: 0, z: 0 }, player.side, yawRad);
    ball = createBall({ x: shoulder.x + forward.x * TOSS_FORWARD_M + out.x * TOSS_OUT_M, y: TOSS_FROM_HEIGHT_M, z: shoulder.z + forward.z * TOSS_FORWARD_M + out.z * TOSS_OUT_M }, { x: 0, y: TOSS_UP_M_PER_SEC, z: 0 }, 0);
    point.stage = "serve_toss";
    point.tossPeakSec = nowSec + TOSS_UP_M_PER_SEC / 9.81;
    point.tossFromM = { x: player.positionM.x, z: player.positionM.z };
    onEvent("toss", { side: player.side, positionM: { ...ball.positionM } });
  }

  /** A hand's shot, helped over the net: its flight drawn toward one that clears it and lands deep, in the direction it was sent. */
  function helpLift(player, isServe) {
    const signNumber = signOf(player.side);
    const struck = ball.velocityMPerSec;
    const struckPaceMPerSec = Math.hypot(struck.x, struck.y, struck.z);
    // Only a shot heading for the other side, with some pace on it.
    if (Math.hypot(struck.x, struck.z) < 0.5 || struck.z * signNumber >= 0 || struckPaceMPerSec < 3) return;
    // A serve gets its wrist snap, and the kick that brings it down.
    const snapShareNumber = isServe ? Math.max(1, Math.min(FASTEST_SERVE_M_PER_SEC, struckPaceMPerSec * SERVE_SNAP_SHARE_NUMBER) / struckPaceMPerSec) : 1;
    if (isServe) ball.spinPct = Math.max(ball.spinPct, SERVE_KICK_SPIN_PCT);
    const velocity = vector.times(struck, snapShareNumber);
    const flatSpeedMPerSec = Math.hypot(velocity.x, velocity.z);
    const paceMPerSec = struckPaceMPerSec * snapShareNumber;
    // A serve comes down in the box, deeper the harder; a shot past the service line, deeper the harder.
    const depthM = isServe ? Math.max(COURT.serviceLineM - 2.6, Math.min(COURT.serviceLineM - 0.5, 2.6 + paceMPerSec * 0.1)) : Math.max(COURT.serviceLineM + 0.5, Math.min(COURT.halfLengthM - 0.6, 5.2 + paceMPerSec * 0.24));
    const alongSec = (-signNumber * depthM - ball.positionM.z) / (velocity.z / flatSpeedMPerSec);
    const targetM = { x: ball.positionM.x + (velocity.x / flatSpeedMPerSec) * alongSec, y: 0, z: -signNumber * depthM };
    // Too hard to come down there over the net from this high, it's taken off a little at a time until it does.
    const deepestM = isServe ? COURT.serviceLineM - 0.2 : COURT.halfLengthM - 0.3;
    let aimedPaceMPerSec = flatSpeedMPerSec;
    let aimed = null;
    for (let roundIndex = 0; roundIndex < 10; roundIndex += 1) {
      const shot = aimShot(ball.positionM, targetM, aimedPaceMPerSec, ball.spinPct, isServe ? SERVE_LIFT_HELP_CLEARANCE_M : LIFT_HELP_CLEARANCE_M);
      aimed = shot.velocityMPerSec;
      if (!shot.landsAtM || Math.abs(shot.landsAtM.z) <= deepestM || aimedPaceMPerSec <= LIFT_HELP_SLOWEST_M_PER_SEC) break;
      aimedPaceMPerSec = Math.max(LIFT_HELP_SLOWEST_M_PER_SEC, aimedPaceMPerSec * 0.88);
    }
    ball.velocityMPerSec = vector.mix(velocity, aimed, isServe ? SERVE_LIFT_HELP_SHARE_NUMBER : LIFT_HELP_SHARE_NUMBER);
  }

  /** A rival's racket this frame: ready, winding up, swinging through, or serving over the top. Answers its way in its own frame. */
  function rivalOwnWay(player) {
    const plan = player.plan;
    const serving = point && player.isServing && (point.stage === "serve_wait" || point.stage === "serve_toss");
    if (serving) {
      if (point.stage === "serve_wait") return wayOf(1.2, -0.9);
      // Up behind the head as the toss rises, then over the top.
      const riseShareNumber = Math.max(0, Math.min(1, 1 - (point.tossPeakSec - nowSec) / 0.5));
      return wayOf(Math.PI / 2 - 0.15, -0.9 + riseShareNumber * 3.1);
    }
    if (player.lastSwing && nowSec - player.lastSwing.atSec < 0.35) {
      const swingShareNumber = Math.min(1, (nowSec - player.lastSwing.atSec) / 0.25);
      if (player.lastSwing.isServe) return wayOf(Math.PI / 2 - 0.15, 2.2 - swingShareNumber * 3.1);
      return player.lastSwing.isForehand ? wayOf(-0.1 + swingShareNumber * 2.6, -0.2 + swingShareNumber * 0.5) : wayOf(Math.PI + 0.1 - swingShareNumber * 2.6, -0.2 + swingShareNumber * 0.5);
    }
    if (plan && nowSec >= plan.contactSec - 0.7) {
      const windShareNumber = Math.min(1, (nowSec - (plan.contactSec - 0.7)) / 0.45);
      return plan.isForehand ? wayOf(0.95 - windShareNumber * 1.5, -0.15) : wayOf(Math.PI - 0.95 + windShareNumber * 1.5, -0.15);
    }
    return wayOf(1.1, -0.2);
  }

  function update(deltaSec) {
    nowSec += deltaSec;
    // Every racket, where it is this frame.
    for (const player of players) {
      const yawRad = serveYawOf(player);
      const serveStage = point && player.isServing ? (point.stage === "serve_wait" ? "wait" : point.stage === "serve_toss" ? "toss" : null) : null;
      let ownWay;
      let ownFace;
      if (isHand(player)) {
        const reading = player.controller.read(deltaSec, serveStage);
        player.handSide = reading.handSide;
        ownWay = reading.way;
        ownFace = reading.face;
        // How the racket's held, followed: the body stoops or stretches with it up to the ball's arrival.
        player.heldPitchRad += (Math.asin(Math.max(-1, Math.min(1, ownWay.y))) - player.heldPitchRad) * Math.min(1, deltaSec * PITCH_FOLLOW_PER_SEC);
        // A tracked hand missing for a moment (a picture the camera lost) keeps where it was: never a straight arm for a frame.
        if (reading.handShare) {
          player.handShare = reading.handShare;
          player.handShareAtSec = nowSec;
        } else if (nowSec - player.handShareAtSec > HAND_SHARE_HELD_SEC) player.handShare = null;
        if (!player.handShare) player.heldHandShare = null;
        else player.heldHandShare = player.heldHandShare ? vector.mix(player.heldHandShare, player.handShare, Math.min(1, deltaSec * PITCH_FOLLOW_PER_SEC)) : { ...player.handShare };
        // Settled a moment before the ball arrives, so the swing's own rise isn't taken back.
        if (player.plan && nowSec < player.plan.contactSec - PLACE_SETTLED_BEFORE_SEC) placeFor(player, player.plan);
        player.isTossAsked = reading.isTossPressed && serveStage === "wait";
        player.duckShare = Number.isFinite(reading.duckShare) ? reading.duckShare : null;
      } else if (isRemote(player)) {
        // A player in another room: where their game had them a moment ago, and their racket as they held it.
        const heard = player.controller.read(deltaSec);
        if (heard) {
          player.handSide = heard.handSide;
          player.positionM = { ...heard.positionM };
          player.velocityMPerSec = { ...heard.velocityMPerSec };
          player.shoulderHeightM = heard.shoulderHeightM;
          player.handShare = heard.handShare;
        }
        ownWay = heard?.way ?? player.lastOwnWay ?? wayOf(1.1, -0.2);
        ownFace = heard?.face ?? player.lastOwnFace ?? faceFacingForward(ownWay);
      } else {
        ownWay = rivalOwnWay(player);
        ownFace = faceFacingForward(ownWay);
      }
      player.lastOwnWay = ownWay;
      player.lastOwnFace = ownFace;
      // The shoulder stoops or stretches to where the ball will be met, and stands again after. A hand the camera sees
      // stands as tall as its player: they duck, it ducks; the rally's own reach helps only a little past that.
      const plannedHeightM = player.plan ? player.plan.shoulderHeightM : STANDING_SHOULDER_HEIGHT_M;
      const ownHeightM = isHand(player) && player.duckShare !== null ? Math.max(LOWEST_SHOULDER_HEIGHT_M, STANDING_SHOULDER_HEIGHT_M * (1 - player.duckShare)) : null;
      const wantHeightM = ownHeightM === null ? plannedHeightM : ownHeightM + Math.max(-DUCK_HELP_M, Math.min(DUCK_HELP_M, plannedHeightM - STANDING_SHOULDER_HEIGHT_M));
      if (!isRemote(player)) player.shoulderHeightM += (wantHeightM - player.shoulderHeightM) * Math.min(1, deltaSec * 14);
      player.way = toCourt(ownWay, player.side, yawRad);
      const forwardWay = toCourt({ x: 0, y: 0, z: -1 }, player.side, yawRad);
      const handShare = !isRival(player) && player.handShare ? toCourt(player.handShare, player.side, yawRad) : null;
      player.racket.set(shoulderOf(player, yawRad), player.way, toCourt(ownFace, player.side, yawRad), { x: player.velocityMPerSec.x, y: 0, z: player.velocityMPerSec.z }, { x: forwardWay.x, y: 0, z: forwardWay.z }, deltaSec, handShare);
      if (player.isTossAsked) {
        player.isTossAsked = false;
        toss(player);
      }
      // The fastest the strings have moved near the ball's arrival, for saying how a miss was missed.
      if (isHand(player) && player.plan && Math.abs(nowSec - player.plan.contactSec) < 0.45) {
        const speed = player.racket.speedMPerSec();
        if (speed > SWING_FACE_SPEED_M_PER_SEC && (!player.swingPeak || speed > player.swingPeak.speedMPerSec)) player.swingPeak = { speedMPerSec: speed, atSec: nowSec };
      }
    }
    if (point && point.stage !== "called") {
      const server = players[point.serverSide];
      if (point.stage === "serve_wait" && isRival(server) && nowSec - point.startSec > 1.1) toss(server);
      if (point.stage === "serve_toss" && isRival(server) && ball && nowSec >= point.tossPeakSec + 0.06) rivalServe(server);
      // A toss let fall: caught, and tossed again.
      if (point.stage === "serve_toss" && ball && ball.positionM.y < TOSS_CAUGHT_HEIGHT_M && ball.velocityMPerSec.y < 0) {
        ball = null;
        point.stage = "serve_wait";
        point.startSec = nowSec;
        onEvent("toss_dropped", { side: point.serverSide });
      }
      // A rival meets its ball when it arrives.
      for (const player of players) {
        if (!isRival(player) || point.stage !== "rally" || !player.plan || point.lastHitterSide === player.side || !ball || ball.bounceCount < 1 || nowSec < player.plan.contactSec) continue;
        if (isThere(player)) rivalShot(player);
        else player.plan = null;
      }
    }
    if (ball) {
      const stepCount = Math.max(1, Math.ceil(deltaSec / (1 / 240)));
      for (let stepIndex = 0; stepIndex < stepCount && ball; stepIndex += 1) {
        const fromM = { ...ball.positionM };
        const happened = stepBall(ball, deltaSec / stepCount);
        // A hand's racket meets the ball coming to it, or its own toss; a serve only once it has bounced.
        if (point && point.stage !== "called") {
          for (const player of players) {
            if (!isHand(player)) continue;
            const isServing = point.stage === "serve_toss" && player.isServing;
            const isComing = point.stage === "rally" && point.lastHitterSide !== player.side && !(point.isServeFlight && ball.bounceCount === 0);
            if (!isServing && !isComing) continue;
            if (isServing && player.racket.speedMPerSec() < SERVE_FACE_SPEED_M_PER_SEC) continue;
            const met = player.racket.meet(ball, fromM, stepIndex / stepCount, (stepIndex + 1) / stepCount, isServing ? SERVE_SLACK_M : 0);
            if (met) {
              helpLift(player, isServing);
              onEvent("swing", { side: player.side, isHit: true, faceSpeedMPerSec: met.faceSpeedMPerSec, reason: null });
              afterShot(player.side, isServing, met.sweetShare);
              break;
            }
          }
        }
        if (point && point.stage === "rally") {
          for (const event of happened) {
            if (point.stage !== "rally") break;
            if (event.kind === "net") {
              onEvent("net", { positionM: event.positionM, isClip: event.isClip });
              if (!event.isClip && isCalling) {
                if (point.isServeFlight) callPoint(1 - point.lastHitterSide, point.isSecondServe ? "Double fault" : "Fault", !point.isSecondServe);
                else callPoint(1 - point.lastHitterSide, "Net");
              } else {
                if (point.isServeFlight) point.isLet = true;
                for (const player of players) if (player.side !== point.lastHitterSide) player.plan = planFor(player);
              }
            }
            if (event.kind === "bounce") judgeBounce(event.positionM);
          }
        }
      }
      // A ball the hand let go past them: say how it was missed.
      for (const player of players) {
        if (!isHand(player) || !player.plan || point?.stage !== "rally" || point.lastHitterSide === player.side || nowSec < player.plan.contactSec + 0.2) continue;
        const peak = player.swingPeak;
        const reason = !peak ? "no_swing" : peak.atSec < player.plan.contactSec - 0.08 ? "early" : peak.atSec > player.plan.contactSec + 0.1 ? "late" : "off_face";
        onEvent("swing", { side: player.side, isHit: false, reason });
        player.plan = null;
      }
      // A ball that's flown off well past everything is gone.
      if (ball && (Math.abs(ball.positionM.z) > COURT.halfLengthM + 14 || Math.abs(ball.positionM.x) > 16)) ball.positionM.y = -50;
    }
    // Everyone runs to where they're going; a player in another room is where their own game ran them.
    for (const player of players) {
      if (isRemote(player)) continue;
      if (player.isServing && point && (point.stage === "serve_wait" || point.stage === "serve_toss")) {
        player.velocityMPerSec = { x: 0, z: 0 };
        continue;
      }
      if (player.plan && nowSec >= player.plan.runFromSec) player.targetM = player.plan.bodyM;
      else if (!player.plan && player.recoverFromSec !== null && nowSec >= player.recoverFromSec) {
        player.targetM = readyTarget(player);
        player.recoverFromSec = null;
      }
      const speedLimit = isRival(player) ? levelOf(player).runSpeedMPerSec : RUN_SPEED_M_PER_SEC;
      const wayX = player.targetM.x - player.positionM.x;
      const wayZ = player.targetM.z - player.positionM.z;
      const distanceM = Math.hypot(wayX, wayZ);
      // Slow down to arrive: never faster than can stop in the distance left.
      const wantSpeedMPerSec = Math.min(speedLimit, Math.sqrt(2 * RUN_SPEEDUP_M_PER_SEC_PER_SEC * 0.7 * distanceM));
      const wantX = distanceM > 0.01 ? (wayX / distanceM) * wantSpeedMPerSec : 0;
      const wantZ = distanceM > 0.01 ? (wayZ / distanceM) * wantSpeedMPerSec : 0;
      const stepLimitMPerSec = RUN_SPEEDUP_M_PER_SEC_PER_SEC * deltaSec;
      const changeX = wantX - player.velocityMPerSec.x;
      const changeZ = wantZ - player.velocityMPerSec.z;
      const changeMPerSec = Math.hypot(changeX, changeZ);
      const stepShareNumber = changeMPerSec > stepLimitMPerSec ? stepLimitMPerSec / changeMPerSec : 1;
      player.velocityMPerSec.x += changeX * stepShareNumber;
      player.velocityMPerSec.z += changeZ * stepShareNumber;
      player.positionM.x += player.velocityMPerSec.x * deltaSec;
      player.positionM.z += player.velocityMPerSec.z * deltaSec;
      // Never onto the other side of the net, and never past the run-off behind the baseline: the wall's there.
      const signNumber = signOf(player.side);
      if (player.positionM.z * signNumber < 0.6) player.positionM.z = signNumber * 0.6;
      if (player.positionM.z * signNumber > COURT.halfLengthM + DEEPEST_STANDING_BEHIND_BASELINE_M) player.positionM.z = signNumber * (COURT.halfLengthM + DEEPEST_STANDING_BEHIND_BASELINE_M);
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
    const speedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    return Math.hypot(positionM.x - ball.positionM.x, positionM.y - ball.positionM.y, positionM.z - ball.positionM.z) <= SHOT_REACH_M + speedMPerSec * SHOT_REACH_PER_M_PER_SEC;
  }

  return {
    players,
    /** The ball in flight or tossed, or null. */
    ball: () => ball,
    /** What stage the point is at: "serve_wait", "serve_toss", "rally", "called", or null between points. */
    stage: () => point?.stage ?? null,
    /** The side the ball in play is heading to (0 near, 1 far), or null between shots and points. */
    comingToSide: () => (point?.stage === "rally" ? 1 - point.lastHitterSide : null),
    /** The clock the rally keeps, seconds. */
    nowSec: () => nowSec,
    /**
     * Plays one serve and the rally after it: serve is { serverSide, courtSide, isSecondServe }. Settles with
     * { winnerSide, call }, { isFault: true, call } for a first serve's fault, or { isLet: true } to serve again.
     */
    playPoint({ serverSide, courtSide, isSecondServe }) {
      return new Promise((resolve) => {
        ball = null;
        point = { serverSide, courtSide, isSecondServe, stage: "serve_wait", startSec: nowSec, lastHitterSide: serverSide, isServeFlight: true, isLet: false, shotCount: 0, resolve, tossPeakSec: 0, tossFromM: null };
        for (const player of players) {
          const signNumber = signOf(player.side);
          player.plan = null;
          player.swingPeak = null;
          player.lastSwing = null;
          player.recoverFromSec = null;
          player.isServing = player.side === serverSide;
          // Serving from the deuce court is from the server's right; the receiver stands across, on their right too.
          const rightSignNumber = courtSide === "deuce" ? 1 : -1;
          const place = player.isServing ? { x: signNumber * rightSignNumber * 0.75, z: signNumber * (COURT.halfLengthM + 0.25) } : { x: signNumber * rightSignNumber * 2.4, z: signNumber * (COURT.halfLengthM + 0.4) };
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
     * ago. Calling (the judge), it's taken only when it could have been hit: a serve off its own toss, or a ball coming
     * to that side (a serve only once it has bounced), near where it's said to be, and no faster than a racket sends
     * one. Answers whether it was taken.
     */
    takeShot({ side, positionM, velocityMPerSec, spinPct, isServe, hitterPositionM }, agoSec = 0) {
      if (!point || point.stage === "called" || !ball) return false;
      const player = players[side];
      if (isServe !== (point.stage === "serve_toss" && player.isServing)) return false;
      if (!isServe && (point.stage !== "rally" || point.lastHitterSide === side)) return false;
      if (Math.hypot(velocityMPerSec.x, velocityMPerSec.y, velocityMPerSec.z) > FASTEST_SHOT_M_PER_SEC) return false;
      if (isCalling && (!isNearBall(positionM) || (!isServe && point.isServeFlight && ball.bounceCount < 1))) return false;
      if (hitterPositionM) player.positionM = { x: hitterPositionM.x, z: hitterPositionM.z };
      ball = createBall(positionM, velocityMPerSec, Math.max(-100, Math.min(100, spinPct)));
      // Flown on to now first, so the player it's coming to plans from where it is now.
      if (agoSec > 0) stepBall(ball, Math.min(0.6, agoSec));
      afterShot(side, isServe);
      return true;
    },
    /** A serve's toss from another room: the ball let go at positionM by side, agoSec ago. Answers whether it was taken. */
    takeToss({ side, positionM }, agoSec = 0) {
      const player = players[side];
      if (!point || point.stage !== "serve_wait" || !player.isServing) return false;
      const shoulder = shoulderOf(player);
      if (isCalling && Math.hypot(positionM.x - shoulder.x, positionM.z - shoulder.z) > TOSS_REACH_M) return false;
      ball = createBall({ x: positionM.x, y: TOSS_FROM_HEIGHT_M, z: positionM.z }, { x: 0, y: TOSS_UP_M_PER_SEC, z: 0 }, 0);
      point.stage = "serve_toss";
      point.tossPeakSec = nowSec - agoSec + TOSS_UP_M_PER_SEC / 9.81;
      point.tossFromM = { x: player.positionM.x, z: player.positionM.z };
      if (agoSec > 0) stepBall(ball, Math.min(0.6, agoSec));
      onEvent("toss", { side, positionM: { ...ball.positionM } });
      return true;
    },
    /** Ends the point with the judge's call: { winnerSide, call, isFault, isLet }. */
    call({ winnerSide, call, isFault = false, isLet = false }) {
      if (!point || point.stage === "called") return;
      if (!isLet) return callPoint(winnerSide, call, isFault);
      callLet();
    },
    /** How the last point ended, as playPoint settles, or null before the first. */
    lastOutcome: () => lastOutcome,
    BALL,
  };
}
