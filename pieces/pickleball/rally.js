// One rally at a time: the serve, the shots, and the call that ends it. Two sides of one player each, or two each in
// doubles, each a player's hand (hands.js) or a computer player; the ball is court.js's, and a player's shots come off their paddle (paddle.js). It never draws: play.js
// reads where everyone is each frame.
//
// A player's paddle is real: the ball is hit only when it meets the face, and goes where the face sends it. What the
// game does for a player is their feet: it works out where the ball coming to them can be met and moves them there,
// stooping for a low ball and stretching for a high one, so the ball comes through where their paddle swings. Their
// whole game is the swing: when, how hard, which way. Where the camera tracks the phone, the body comes to where they
// hold the paddle, its height and how far out (a paddle at the chest is met close, one at arm's length far), and the
// swing's own path through the air counts.
//
// The rules are pickleball's: a drop serve from behind the baseline, into the service court across, past the kitchen
// line; the serve and its return each bounce before they're hit (the two-bounce rule); and no ball is hit out of the
// air from inside the kitchen. Each side sees the court from its own end: its "right" is +x on the near side (0) and -x
// on the far side (1).
import { BALL, COURT, aimShot, createBall, isInCourt, isInKitchen, isInServiceCourt, predictBall, signOf, stepBall } from "./court.js";
import { createPaddle, reachOf, reachOfHand, vector } from "./paddle.js";
import { faceFacingForward, wayOf } from "./hands.js";

/** A player's body: the shoulder that swings, standing, how far it can stoop or stretch, and how far out from the middle. */
const STANDING_SHOULDER_HEIGHT_M = 1.36;
const LOWEST_SHOULDER_HEIGHT_M = 0.78;
const HIGHEST_SHOULDER_HEIGHT_M = 1.55;
/** How far past a ducking player's own height the rally bends or stretches them toward the ball, metres. */
const DUCK_HELP_M = 0.15;
const SHOULDER_SIDE_M = 0.24;
/** Where players wait: behind the baseline, and up at the kitchen line once the two bounces are played. */
/** The furthest a player gets behind their baseline, metres: short of the wall round the court. */
const DEEPEST_STANDING_BEHIND_BASELINE_M = 3;
const BASELINE_READY_BEHIND_M = 0.4;
const KITCHEN_READY_BACK_M = 0.4;
/** How fast players run and get going, and how long the hand's player takes to read a shot, seconds. */
const RUN_SPEED_M_PER_SEC = 5;
/** Metres added to a partner in another room's run when the pair decides who takes a ball (planReceivers). */
const REMOTE_PARTNER_RUN_HANDICAP_M = 0.3;
const RUN_SPEEDUP_M_PER_SEC_PER_SEC = 24;
const HAND_REACTION_SEC = 0.16;
/** A hand's player meets the ball no sooner than this after it's sent, seconds, stepping back for it if it's fast; running at this share of their speed. */
/** A tracked hand's place is kept this long when a reading comes without it, seconds. */
const HAND_SHARE_HELD_SEC = 0.6;
const HAND_SWING_TIME_SEC = 0.55;
const HAND_RUN_SHARE_NUMBER = 0.8;
/** How long after a shot a player heads back to where they wait, seconds. */
const RECOVERY_DELAY_SEC = 0.35;
/** A ball that bounces is best met as it comes down through this height, or at the top of its bounce if lower. */
const BOUNCED_CONTACT_HEIGHT_M = 0.9;
const DEEPEST_BEHIND_BASELINE_M = 1.4;
/** A ball out of the air is met only between these heights, and never closer to the net than past the kitchen line by this. */
const LOWEST_VOLLEY_HEIGHT_M = 0.45;
const HIGHEST_VOLLEY_HEIGHT_M = 1.55;
const VOLLEY_PAST_KITCHEN_M = 0.45;
/** How a rival's paddle points when it meets the ball, from the shoulder: down a little, as most players meet it. */
const CONTACT_PITCH_RAD = -0.3;
/** How quickly the game follows how a hand holds its paddle (its pitch), a share a second: soon, but not each wobble. */
const PITCH_FOLLOW_PER_SEC = 12;
/** Where a paddle points as it meets the ball, planned: out to the side, this far round toward forward, radians. */
const CONTACT_HEADING_RAD = 0.3;
/**
 * A dropped serve: from this high, this far in front of the paddle's face (off the side looking down the court), metres,
 * well clear of it, and its first bounce this lively, so it comes back up to about the waist and waits there to be
 * swung at, as a player drops it in real play from an outstretched hand.
 */
const DROP_AHEAD_OF_PADDLE_M = 0.42;
const DROP_SERVE_HEIGHT_M = 1.3;
const DROP_BOUNCE_UP_SHARE_NUMBER = 0.84;
/**
 * A hand's shot is helped over the net: this share of its flight is taken from the one that, at the same pace and in
 * the same direction, clears the net and lands deep. Where it goes across the court stays the player's.
 */
const LIFT_HELP_SHARE_NUMBER = 0.55;
/** A serve is helped more: it's the first thing a new player tries, and missing it stops the game. */
const SERVE_LIFT_HELP_SHARE_NUMBER = 0.8;
const LIFT_HELP_CLEARANCE_M = 0.3;
/**
 * A dink: a hand's shot off the paddle slower than this, metres a second, is helped to drop into the rival's kitchen, at
 * least this far past the net, further by this much for each metre a second, never slower than this, clearing the net
 * by this much; the help this share of the way, so the paddle's tilt still steers it.
 */
const DINK_MAXIMUM_PACE_M_PER_SEC = 8;
const DINK_NEAREST_M = 0.6;
const DINK_DEPTH_PER_M_PER_SEC = 0.13;
const DINK_SLOWEST_PACE_M_PER_SEC = 4.5;
const DINK_CLEARANCE_M = 0.15;
const DINK_HELP_SHARE_NUMBER = 0.7;
/** A rival answering a dink dinks back this many times as often as it otherwise would, up to this share. */
const DINK_BACK_TIMES_NUMBER = 1.8;
const DINK_BACK_MOST_SHARE_NUMBER = 0.85;
/** The body's place is settled this long before the ball arrives, seconds: from then on the swing is the player's alone. */
const PLACE_SETTLED_BEFORE_SEC = 0.18;
/** The serve: the ball's dropped from this height, this far in front of the shoulder; let fall this long, it's dropped again. */
const DROP_HEIGHT_M = 1.05;
const DROP_FORWARD_M = 0.5;
const DROP_WAIT_SEC = 2.6;
/** A serve is a swing: a dropped ball falling on a paddle moving slower than this, metres a second, falls past it. */
const SERVE_FACE_SPEED_M_PER_SEC = 2.5;
/** How long the ball flies on after the call before the rally is over, seconds. */
const AFTER_CALL_SEC = 1.2;
/**
 * A shot or a drop from another room is taken only if the ball it was hit from is where this rally has it then, give
 * or take this much, metres, and this much more for each metre a second it was flying; and never faster than this.
 */
const SHOT_REACH_M = 0.45;
const SHOT_REACH_PER_M_PER_SEC = 0.04;
const FASTEST_SHOT_M_PER_SEC = 32;
/** A drop is made within this far of the server's own shoulder, metres. */
const DROP_REACH_M = 1.6;
/** A swing that moves the face this fast, metres a second, is a swing at the ball (for saying how a miss was missed). */
const SWING_FACE_SPEED_M_PER_SEC = 3.5;

/** The rivals: how hard and how well each hits, how often it dinks, how fast it reads and runs, and how often it misses. */
/** Dinks in a row before a computer player grows impatient, and how much likelier a speed-up gets with each one after. */
const DINK_PATIENCE_COUNT = 4;
const DINK_PATIENCE_FALL_SHARE_NUMBER = 0.15;
/** Past this many shots a rally wears on a computer player: each shot after adds this to their chance of a miss. */
const LONG_RALLY_SHOT_COUNT = 16;
const LONG_RALLY_MISS_SHARE_NUMBER_PER_SHOT = 0.012;

export const RIVAL_LEVELS = {
  easy: { title: "Easy", drivePaceMPerSec: 10, aimSpreadM: 0.8, dinkShare: 0.35, missShare: 0.16, reactionSec: 0.3, runSpeedMPerSec: 4.2, servePaceMPerSec: 9, faultShare: 0.08 },
  club: { title: "Club", drivePaceMPerSec: 13, aimSpreadM: 0.55, dinkShare: 0.55, missShare: 0.09, reactionSec: 0.22, runSpeedMPerSec: 4.7, servePaceMPerSec: 11, faultShare: 0.06 },
  pro: { title: "Pro", drivePaceMPerSec: 16, aimSpreadM: 0.35, dinkShare: 0.7, missShare: 0.05, reactionSec: 0.16, runSpeedMPerSec: 5.3, servePaceMPerSec: 13, faultShare: 0.05 },
};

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
 * A game's rally. sides is two { kind: "hand", read(deltaSec, isServing) } (a hand's reading, hands.js),
 * { kind: "rival", level } where level is a RIVAL_LEVELS key, or { kind: "remote", read(deltaSec) } for a player in
 * another room (online.js): read answers where they are and how they hold their paddle, or null, and their shots come
 * in through takeShot and takeDrop. onEvent(kind, details) hears "hit", "bounce", "net", "drop", "swing" and "call".
 * isCalling false leaves the calls to whoever judges the game online: the rally flies the ball and says where it
 * bounces, and call() ends the point. Answers { players, ball, stage, nowSec, playPoint(serve), update(deltaSec),
 * takeShot, takeDrop, call }.
 */
export function createRally({ sides, partners = null, onEvent = () => {}, random = Math.random, isCalling = true }) {
  // Doubles: partners is each side's second controller, and the four play as [near, far, near's partner, far's partner],
  // so players[0] and players[1] are each side's first in singles and doubles alike.
  const controllers = partners ? [...sides, ...partners] : sides;
  const isDoubles = Boolean(partners);
  const players = controllers.map((controller, index) => {
    const sideIndex = index % 2;
    const readyM = { x: 0, z: signOf(sideIndex) * (COURT.halfLengthM + BASELINE_READY_BEHIND_M) };
    return {
      index,
      side: sideIndex,
      memberIndex: Math.floor(index / 2),
      /** In doubles, the court this player covers, in their own frame: "right" or "left"; null in singles. */
      courtSide: null,
      controller,
      positionM: { ...readyM },
      velocityMPerSec: { x: 0, z: 0 },
      targetM: { ...readyM },
      shoulderHeightM: STANDING_SHOULDER_HEIGHT_M,
      handSide: "right",
      paddle: createPaddle(),
      /** The paddle's way and turn last frame, in the court's frame, for drawing and for a rival's own turn. */
      way: wayOf(0.95, -0.35),
      /** The ball coming to this player: when and where it can be met, and how; null when none is. */
      plan: null,
      isServing: false,
      waitsAt: "baseline",
      recoverFromSec: null,
      /** How the paddle's held (its pitch), followed: the game stoops the player so the ball comes through it. */
      heldPitchRad: CONTACT_PITCH_RAD,
      handShare: null,
      handShareAtSec: -Infinity,
      /** How far a hand's player has ducked, as a share of their standing height (hands.js), or null without a camera body. */
      duckShare: null,
      /** Where a tracked hand is held lately, in the player's frame (hands.js's handShare), or null without one. */
      heldHandShare: null,
      /** The fastest the face moved near the ball's arrival, and when: for saying how a miss was missed. */
      swingPeak: null,
    };
  });
  let ball = null;
  let point = null;
  let nowSec = 0;
  let lastOutcome = null;

  const handSignOf = (player) => (player.handSide === "left" ? -1 : 1);
  const isHand = (player) => player.controller.kind === "hand";
  const isRival = (player) => player.controller.kind === "rival";
  const isRemote = (player) => player.controller.kind === "remote";
  const levelOf = (player) => RIVAL_LEVELS[player.controller.level];

  const teamOf = (side) => players.filter((player) => player.side === side);
  const ownRightSignOf = (courtSide) => (courtSide === "right" ? 1 : -1);

  /**
   * Where a player waits: behind the baseline, or at the kitchen line; in singles a little toward the side the ball is
   * on, in doubles in the middle of their own half.
   */
  function readyTarget(player) {
    const signNumber = signOf(player.side);
    const depthM = player.waitsAt === "kitchen" ? COURT.kitchenM + KITCHEN_READY_BACK_M : COURT.halfLengthM + BASELINE_READY_BEHIND_M;
    if (player.courtSide) return { x: signNumber * ownRightSignOf(player.courtSide) * COURT.halfWidthM * 0.5, z: signNumber * depthM };
    return { x: player.positionM.x * 0.3, z: signNumber * depthM };
  }

  /**
   * Who on side takes the ball coming: in singles its one player; in doubles the serve's receiver is the one in the
   * court it's served to, and in a rally whoever gets there soonest. They get the plan, their partner covers their own half.
   */
  function planReceivers(side) {
    const team = teamOf(side);
    if (team.length === 1) {
      team[0].plan = planFor(team[0]);
      return;
    }
    let chosen = null;
    let chosenPlan = null;
    if (point.isServeFlight) {
      chosen = team.find((player) => player.courtSide === point.courtSide) ?? team[0];
      chosenPlan = planFor(chosen);
    } else {
      let soonestM = Infinity;
      for (const player of team) {
        const plan = planFor(player);
        if (!plan) continue;
        // A partner in another room is seen a moment late, and their own game decides for them: a close call goes to
        // the player here, so both may go for it but it's never left for each other.
        const runM = Math.hypot(plan.bodyM.x - player.positionM.x, plan.bodyM.z - player.positionM.z) + (isRemote(player) ? REMOTE_PARTNER_RUN_HANDICAP_M : 0);
        if (runM < soonestM) {
          soonestM = runM;
          chosen = player;
          chosenPlan = plan;
        }
      }
    }
    for (const player of team) {
      if (player === chosen) {
        player.plan = chosenPlan;
        continue;
      }
      player.plan = null;
      player.targetM = readyTarget(player);
    }
  }

  /** The serve's turn: a server faces the service court they serve to, not straight down the court. */
  function serveYawOf(player) {
    if (!point || !player.isServing || (point.stage !== "serve_wait" && point.stage !== "serve_drop")) return 0;
    const signNumber = signOf(player.side);
    const rightSignNumber = point.courtSide === "right" ? 1 : -1;
    // The receiver's same-named court is across: for a near server serving from the right (+x), it's the far side's right, -x.
    const target = { x: -signNumber * rightSignNumber * COURT.halfWidthM * 0.5, z: -signNumber * (COURT.kitchenM + (COURT.halfLengthM - COURT.kitchenM) * 0.6) };
    // From straight ahead (its heading) round to the target's, as headings are measured: atan2 of x over z.
    const turnRad = Math.atan2(target.x - player.positionM.x, target.z - player.positionM.z) - Math.atan2(0, -signNumber);
    return Math.atan2(Math.sin(turnRad), Math.cos(turnRad));
  }

  /** The shoulder that swings, in the court. */
  function shoulderOf(player, yawRad = 0) {
    const offset = toCourt({ x: handSignOf(player) * SHOULDER_SIDE_M, y: 0, z: 0 }, player.side, yawRad);
    return { x: player.positionM.x + offset.x, y: player.shoulderHeightM, z: player.positionM.z + offset.z };
  }

  /**
   * Plans where the player meets the ball coming to them: out of the air if the rules allow and it comes through at a
   * height to volley, else after its bounce; and where their body goes so it comes through their paddle's swing. Null
   * when the ball lands out, or on the wrong side, and should be let go.
   */
  function planFor(player) {
    const signNumber = signOf(player.side);
    const samples = predictBall(ball, { durationSec: 3.5 });
    const bounceIndex = samples.findIndex((sample) => sample.bounceCount >= 1);
    if (bounceIndex < 0) return null;
    const bounceAt = samples[bounceIndex].positionM;
    const isServe = point.isServeFlight;
    const landsIn = Math.sign(bounceAt.z) === signNumber && (isServe ? isInServiceCourt(bounceAt.x, bounceAt.z, player.side, point.courtSide) : isInCourt(bounceAt.x, bounceAt.z, player.side));
    if (!landsIn) return null;
    // Out of the air only from the fourth shot on (the serve and its return bounce), and from outside the kitchen.
    const mayVolley = point.shotCount >= 3;
    let contact = null;
    let isVolley = false;
    if (mayVolley && isHand(player)) {
      // A hand's player is given time to swing: they step back to meet a fast ball where it's reached after at least
      // HAND_SWING_TIME_SEC, out of the air at a height to hit if they can get there, or else let it bounce.
      for (let index = 0; index < bounceIndex; index += 1) {
        const sampleM = samples[index].positionM;
        const depthM = sampleM.z * signNumber;
        if (samples[index].sec < HAND_SWING_TIME_SEC || depthM < COURT.kitchenM + VOLLEY_PAST_KITCHEN_M) continue;
        if (sampleM.y < LOWEST_VOLLEY_HEIGHT_M || sampleM.y > HIGHEST_VOLLEY_HEIGHT_M) continue;
        const runM = Math.hypot(sampleM.x - player.positionM.x, sampleM.z - player.positionM.z);
        if (runM > RUN_SPEED_M_PER_SEC * HAND_RUN_SHARE_NUMBER * Math.max(0, samples[index].sec - HAND_REACTION_SEC)) continue;
        contact = samples[index];
        isVolley = true;
        break;
      }
    } else if (mayVolley) {
      const volleyDepthM = Math.max(COURT.kitchenM + VOLLEY_PAST_KITCHEN_M, Math.min(Math.abs(player.positionM.z), COURT.halfLengthM - 1.2));
      for (let index = 0; index < bounceIndex; index += 1) {
        const sampleM = samples[index].positionM;
        if (sampleM.z * signNumber <= 0 || sampleM.z * signNumber < volleyDepthM - 0.05) continue;
        if (sampleM.z * signNumber <= volleyDepthM + 0.05 && sampleM.y >= LOWEST_VOLLEY_HEIGHT_M && sampleM.y <= HIGHEST_VOLLEY_HEIGHT_M) {
          contact = samples[index];
          isVolley = true;
          break;
        }
      }
    }
    if (!contact) {
      let peakIndex = bounceIndex;
      for (let index = bounceIndex; index < samples.length; index += 1) {
        const sample = samples[index];
        if (sample.bounceCount >= 2) break;
        if (sample.positionM.y > samples[peakIndex].positionM.y) peakIndex = index;
        const isDeep = Math.abs(sample.positionM.z) >= COURT.halfLengthM + DEEPEST_BEHIND_BASELINE_M;
        const isAtTop = sample.velocityMPerSec.y <= 0 && samples[peakIndex].positionM.y <= BOUNCED_CONTACT_HEIGHT_M;
        const isComingDown = sample.velocityMPerSec.y < 0 && sample.positionM.y <= BOUNCED_CONTACT_HEIGHT_M;
        if (isAtTop || isComingDown || isDeep) {
          contact = sample;
          break;
        }
      }
      contact ??= samples[peakIndex];
    }
    // Forehand or backhand: which side of the body the ball comes on, in the player's own frame.
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const ownAcrossM = (contact.positionM.x - player.positionM.x) * signNumber;
    const reactionSec = isRival(player) ? levelOf(player).reactionSec : HAND_REACTION_SEC;
    const plan = { runFromSec: nowSec + reactionSec, contactSec: nowSec + contact.sec, contactM: { ...contact.positionM }, isForehand: ownAcrossM * handSignNumber >= -0.3, isVolley, shoulderHeightM: STANDING_SHOULDER_HEIGHT_M, bodyM: null };
    placeFor(player, plan);
    return plan;
  }

  /**
   * Where the body goes, and how low, for the ball to come through the paddle's swing: the paddle meets it pointing out
   * to that side, at the pitch it's held at now, so the shoulder is that far back across and that far above it. Kept up
   * to date as the hand changes how it holds the paddle, until the ball arrives.
   */
  function placeFor(player, plan) {
    const signNumber = signOf(player.side);
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const pitchRad = isHand(player) ? Math.max(-1.0, Math.min(0.6, player.heldPitchRad)) : CONTACT_PITCH_RAD;
    // At contact the paddle points out to the side the ball comes on, a little forward, at the pitch it's held at now.
    const ownHeadingRad = (plan.isForehand ? handSignNumber > 0 : handSignNumber < 0) ? CONTACT_HEADING_RAD : Math.PI - CONTACT_HEADING_RAD;
    const contactWay = wayOf(ownHeadingRad, pitchRad);
    let reach = reachOf(contactWay, { x: 0, y: 0, z: -1 });
    // A tracked hand: met where it's held, how high and how far out, on the side the ball comes.
    if (isHand(player) && player.heldHandShare) {
      const held = player.heldHandShare;
      reach = reachOfHand({ x: Math.sign(reach.handM.x || 1) * Math.abs(held.x), y: held.y, z: held.z }, contactWay);
    }
    plan.shoulderHeightM = Math.max(LOWEST_SHOULDER_HEIGHT_M, Math.min(HIGHEST_SHOULDER_HEIGHT_M, plan.contactM.y - reach.centerM.y));
    // The body, so the face's middle comes to the ball: the reach back from it, and the shoulder's own place on the body.
    const ownBodyAcrossM = -reach.centerM.x - handSignNumber * SHOULDER_SIDE_M;
    plan.bodyM = { x: plan.contactM.x + ownBodyAcrossM * signNumber, z: plan.contactM.z - reach.centerM.z * signNumber };
  }

  /** Whether a player has got to where the ball's met: near enough to reach it. */
  const isThere = (player) => player.plan && Math.hypot(player.positionM.x - player.plan.bodyM.x, player.positionM.z - player.plan.bodyM.z) < 0.5;

  /** A shot's bookkeeping, whoever hit it: who's next, where they go, and the sound of it. */
  function afterShot(hitter, isServe) {
    const side = hitter.side;
    point.lastHitterSide = side;
    point.isServeFlight = isServe;
    point.shotCount += 1;
    point.stage = "rally";
    // Once a side has hit the serve's return or the shot after it, the two bounces are played: they move up.
    for (const player of teamOf(side)) {
      if (point.shotCount >= 2) player.waitsAt = "kitchen";
      player.plan = null;
      player.swingPeak = null;
      player.recoverFromSec = nowSec + RECOVERY_DELAY_SEC;
    }
    for (const player of teamOf(1 - side)) player.swingPeak = null;
    planReceivers(1 - side);
    const speedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    onEvent("hit", { side, playerIndex: hitter.index, paceMPerSec: speedMPerSec, isServe, spinPct: ball.spinPct, positionM: { ...ball.positionM }, velocityMPerSec: { ...ball.velocityMPerSec }, hitterPositionM: { ...hitter.positionM } });
  }

  /** A rival's shot from where the ball is now toward target, at pace with spin. */
  function rivalStrike(player, targetM, paceMPerSec, spinPct, clearanceM, isServe = false) {
    const fromM = { x: ball.positionM.x, y: Math.max(0.3, ball.positionM.y), z: ball.positionM.z };
    const shot = aimShot(fromM, targetM, paceMPerSec, spinPct, clearanceM);
    ball = createBall(fromM, shot.velocityMPerSec, spinPct);
    afterShot(player, isServe);
  }

  /** The rival's shot, when its ball arrives: deep while the bounces are played, then dinks, drives and put-aways. */
  function rivalShot(player) {
    const level = levelOf(player);
    const signNumber = signOf(player.side);
    const others = teamOf(1 - player.side);
    // The shallowest of them decides whether a dink or a drive: a ball's played to whoever's up.
    const otherDepthM = Math.min(...others.map((other) => Math.abs(other.positionM.z)));
    const ownDepthM = Math.abs(player.positionM.z);
    const contactHeightM = player.plan?.contactM.y ?? 0.8;
    // Away from a single player; against two, down the middle between them as often as wide.
    const other = others[0];
    const awaySignNumber = other.positionM.x * -signNumber > 0.3 ? 1 : other.positionM.x * -signNumber < -0.3 ? -1 : random() < 0.5 ? -1 : 1;
    const isDownTheMiddle = others.length > 1 && random() < 0.45;
    const across = (shareOfHalf) => (isDownTheMiddle ? (random() - 0.5) * 0.8 : others.length > 1 ? (random() < 0.5 ? -1 : 1) * COURT.halfWidthM * shareOfHalf : -signNumber * awaySignNumber * COURT.halfWidthM * shareOfHalf);
    const spread = () => (random() - 0.5) * 2 * level.aimSpreadM;
    let targetM;
    let paceMPerSec;
    let spinPct = 20;
    let clearanceM = 0.2;
    let isDink = false;
    if (point.shotCount < 2 || (point.shotCount === 2 && player.side === point.serverSide)) {
      // The return, or the server's third: deep, to bounce, giving time to come up.
      targetM = { x: across(0.35 + random() * 0.4) + spread(), z: -signNumber * (COURT.halfLengthM - 1.2 - random() * 1.4) };
      paceMPerSec = level.drivePaceMPerSec * 0.8;
    } else if (contactHeightM > 1.15 && ownDepthM < 4.4) {
      // A ball sitting up near the net: put away, at the feet or into the open side.
      targetM = { x: across(0.6 + random() * 0.3), z: -signNumber * (otherDepthM < 3.6 ? otherDepthM - 0.3 : COURT.halfLengthM - 1.5) };
      paceMPerSec = level.drivePaceMPerSec * 1.3;
      clearanceM = 0.08;
      spinPct = 40;
    } else if (otherDepthM < 3.6 && random() < (point.isDinkComing ? Math.min(DINK_BACK_MOST_SHARE_NUMBER, level.dinkShare * DINK_BACK_TIMES_NUMBER) : level.dinkShare) * Math.max(0, 1 - Math.max(0, point.dinkCount - DINK_PATIENCE_COUNT) * DINK_PATIENCE_FALL_SHARE_NUMBER)) {
      // Both up: a dink, soft into the kitchen; most often to answer one.
      isDink = true;
      targetM = { x: across(0.2 + random() * 0.6) + spread() * 0.6, z: -signNumber * (0.7 + random() * 1.2) };
      paceMPerSec = 3.6 + random() * 1.4;
      clearanceM = 0.12;
      spinPct = -10;
    } else if (otherDepthM >= 3.6 && ownDepthM > 4.4 && random() < level.dinkShare * 0.6) {
      // From the back to a player at the back: a drop into the kitchen.
      targetM = { x: across(0.3 + random() * 0.5), z: -signNumber * (1 + random() * 1) };
      paceMPerSec = 5 + random() * 1.5;
      clearanceM = 0.25;
      spinPct = -15;
    } else {
      // A drive: at the feet of a player up, deep at a player back.
      targetM = { x: across(0.4 + random() * 0.4) + spread(), z: -signNumber * (otherDepthM < 3.6 ? otherDepthM + 0.2 : COURT.halfLengthM - 1.4 - random()) };
      paceMPerSec = level.drivePaceMPerSec * (0.9 + random() * 0.2);
    }
    point.isDinkComing = isDink;
    point.dinkCount = isDink ? point.dinkCount + 1 : 0;
    if (random() < level.missShare + Math.max(0, point.shotCount - LONG_RALLY_SHOT_COUNT) * LONG_RALLY_MISS_SHARE_NUMBER_PER_SHOT) {
      // A miss: wide, long, or into the net.
      const missRollNumber = random();
      if (missRollNumber < 0.4) targetM.x = Math.sign(targetM.x || 1) * (COURT.halfWidthM + 0.3 + random() * 0.6);
      else if (missRollNumber < 0.7) targetM.z = -signNumber * (COURT.halfLengthM + 0.3 + random() * 0.8);
      else clearanceM = -0.25;
    }
    rivalStrike(player, targetM, paceMPerSec, spinPct, clearanceM);
  }

  function rivalServe(player) {
    const level = levelOf(player);
    const signNumber = signOf(player.side);
    const rightSignNumber = point.courtSide === "right" ? 1 : -1;
    const acrossM = -signNumber * rightSignNumber * (0.4 + random() * 2.2);
    let depthM = COURT.kitchenM + 1.6 + random() * 2.4;
    if (random() < level.faultShare) {
      if (random() < 0.5) depthM = COURT.halfLengthM + 0.3 + random() * 0.6;
      else depthM = COURT.kitchenM - 0.4 - random() * 0.6;
    }
    rivalStrike(player, { x: acrossM, z: -signNumber * depthM }, level.servePaceMPerSec, 10, 0.25, true);
  }

  /** Calls the rally for side; the ball flies on a moment before it's settled. */
  function callPoint(winnerSide, call) {
    if (point.stage === "called") return;
    point.stage = "called";
    point.calledSec = nowSec;
    point.outcome = { winnerSide, call };
    for (const player of players) player.plan = null;
    onEvent("call", { call, winnerSide });
  }

  /** The ball's bounce, judged. */
  function judgeBounce(bounceM) {
    const hitter = point.lastHitterSide;
    const receiverSideIndex = 1 - hitter;
    const isOnReceiverSide = Math.sign(bounceM.z) === signOf(receiverSideIndex);
    if (ball.bounceCount === 1) {
      const isIn = isOnReceiverSide && (point.isServeFlight ? isInServiceCourt(bounceM.x, bounceM.z, receiverSideIndex, point.courtSide) : isInCourt(bounceM.x, bounceM.z, receiverSideIndex));
      onEvent("bounce", { positionM: bounceM, isIn });
      if (!isIn && isCalling) return callPoint(receiverSideIndex, point.isServeFlight ? "Fault" : isOnReceiverSide ? "Out" : "Net");
      return;
    }
    onEvent("bounce", { positionM: bounceM, isIn: true });
    if (ball.bounceCount === 2 && isCalling) callPoint(hitter, point.shotCount === 1 ? "Ace" : "Winner");
  }

  /** A hand's paddle met the ball: the rules on when it may be hit, then the shot. */
  function onHandHit(player, bouncesBefore, met) {
    const isServe = point.stage === "serve_drop";
    if (!isServe && isCalling) {
      const shotNumber = point.shotCount + 1;
      // The two-bounce rule: the serve's return and the shot after it are hit only after they bounce.
      if (bouncesBefore === 0 && shotNumber <= 3) return callPoint(1 - player.side, "Two-bounce rule");
      // No volley from the kitchen.
      if (bouncesBefore === 0 && isInKitchen(player.positionM.z, player.side)) return callPoint(1 - player.side, "Kitchen fault");
    }
    onEvent("swing", { side: player.side, playerIndex: player.index, isHit: true, faceSpeedMPerSec: met.faceSpeedMPerSec, reason: null });
    afterShot(player, isServe);
  }

  function drop(player) {
    const pose = player.paddle.pose();
    const forwardWay = toCourt({ x: 0, y: 0, z: -1 }, player.side, serveYawOf(player));
    // Out in front of the paddle's face: where a player drops the ball to swing the face through it once it's bounced.
    const fromM = pose ? pose.centerM : shoulderOf(player);
    let aheadWay = forwardWay;
    if (pose) {
      const facing = pose.normal.x * forwardWay.x + pose.normal.z * forwardWay.z >= 0 ? pose.normal : vector.times(pose.normal, -1);
      const flatLengthNumber = Math.hypot(facing.x, facing.z);
      if (flatLengthNumber > 0.3) aheadWay = { x: facing.x / flatLengthNumber, y: 0, z: facing.z / flatLengthNumber };
    }
    ball = createBall({ x: fromM.x + aheadWay.x * DROP_AHEAD_OF_PADDLE_M, y: DROP_SERVE_HEIGHT_M, z: fromM.z + aheadWay.z * DROP_AHEAD_OF_PADDLE_M }, { x: 0, y: 0, z: 0 }, 0);
    ball.firstBounceUpShare = DROP_BOUNCE_UP_SHARE_NUMBER;
    point.stage = "serve_drop";
    point.droppedSec = nowSec;
    onEvent("drop", { side: player.side, positionM: { ...ball.positionM } });
  }

  /** A hand's shot, helped over the net: its flight drawn toward one that clears it and lands deep, in the direction it was sent. */
  function helpLift(player, isServe) {
    const signNumber = signOf(player.side);
    const velocity = ball.velocityMPerSec;
    const flatSpeedMPerSec = Math.hypot(velocity.x, velocity.z);
    const paceMPerSec = Math.hypot(velocity.x, velocity.y, velocity.z);
    // Only a shot heading for the other side.
    if (flatSpeedMPerSec < 0.5 || velocity.z * signNumber >= 0) return;
    // A soft one is a dink: dropped just over the net into the kitchen, shorter the softer. Anything harder goes past the
    // kitchen, deeper the harder.
    const isDink = !isServe && paceMPerSec < DINK_MAXIMUM_PACE_M_PER_SEC;
    point.isDinkComing = isDink;
    point.dinkCount = isDink ? point.dinkCount + 1 : 0;
    if (!isDink && paceMPerSec < 3) return;
    const depthM = isDink
      ? Math.min(COURT.kitchenM - 0.25, DINK_NEAREST_M + paceMPerSec * DINK_DEPTH_PER_M_PER_SEC)
      : Math.max(COURT.kitchenM + 0.6, Math.min(COURT.halfLengthM - 0.5, 2.2 + paceMPerSec * 0.28));
    const alongSec = (-signNumber * depthM - ball.positionM.z) / (velocity.z / flatSpeedMPerSec);
    const targetM = { x: ball.positionM.x + (velocity.x / flatSpeedMPerSec) * alongSec, y: 0, z: -signNumber * depthM };
    const aimedPaceMPerSec = isDink ? Math.max(DINK_SLOWEST_PACE_M_PER_SEC, paceMPerSec) : paceMPerSec;
    const aimed = aimShot(ball.positionM, targetM, aimedPaceMPerSec, ball.spinPct, isDink ? DINK_CLEARANCE_M : LIFT_HELP_CLEARANCE_M).velocityMPerSec;
    ball.velocityMPerSec = vector.mix(velocity, aimed, isServe ? SERVE_LIFT_HELP_SHARE_NUMBER : isDink ? DINK_HELP_SHARE_NUMBER : LIFT_HELP_SHARE_NUMBER);
  }

  /** A rival's paddle this frame: ready, or swinging through the ball as it meets it. Answers its way in its own frame. */
  function rivalOwnWay(player) {
    const plan = player.plan;
    const serving = point && player.isServing && (point.stage === "serve_wait" || point.stage === "serve_drop");
    if (serving) {
      const sinceSec = point.stage === "serve_drop" ? nowSec - point.droppedSec : -1;
      if (sinceSec < 0) return wayOf(1.2, -1.2);
      return wayOf(1.35, -1.25 + Math.min(1, sinceSec / 0.45) * 1.7);
    }
    if (player.lastSwing && nowSec - player.lastSwing.atSec < 0.3) {
      const shareNumber = Math.min(1, (nowSec - player.lastSwing.atSec) / 0.22);
      return player.lastSwing.isForehand ? wayOf(-0.1 + shareNumber * 2.3, -0.3 + shareNumber * 0.3) : wayOf(Math.PI + 0.1 - shareNumber * 2.3, -0.3 + shareNumber * 0.3);
    }
    if (plan && nowSec >= plan.contactSec - 0.6) {
      const windShareNumber = Math.min(1, (nowSec - (plan.contactSec - 0.6)) / 0.4);
      return plan.isForehand ? wayOf(0.95 - windShareNumber * 1.35, -0.3) : wayOf(Math.PI - 0.95 + windShareNumber * 1.35, -0.3);
    }
    return wayOf(0.95, -0.35);
  }

  function update(deltaSec) {
    nowSec += deltaSec;
    // Every paddle, where it is this frame.
    for (const player of players) {
      const yawRad = serveYawOf(player);
      const isServingNow = Boolean(point && player.isServing && (point.stage === "serve_wait" || point.stage === "serve_drop"));
      let ownWay;
      let ownFace;
      if (isHand(player)) {
        const reading = player.controller.read(deltaSec, isServingNow);
        player.handSide = reading.handSide;
        ownWay = reading.way;
        ownFace = reading.face;
        // How the paddle's held, followed: the body stoops or stretches with it up to the ball's arrival.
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
        player.isDropAsked = reading.isDropPressed && point?.stage === "serve_wait" && player.isServing;
        player.duckShare = Number.isFinite(reading.duckShare) ? reading.duckShare : null;
      } else if (isRemote(player)) {
        // A player in another room: where their game had them a moment ago, and their paddle as they held it.
        const heard = player.controller.read(deltaSec);
        if (heard) {
          player.handSide = heard.handSide;
          player.positionM = { ...heard.positionM };
          player.velocityMPerSec = { ...heard.velocityMPerSec };
          player.shoulderHeightM = heard.shoulderHeightM;
          player.handShare = heard.handShare;
        }
        ownWay = heard?.way ?? player.lastOwnWay ?? wayOf(0.95, -0.35);
        ownFace = heard?.face ?? player.lastOwnFace ?? faceFacingForward(ownWay);
      } else {
        ownWay = rivalOwnWay(player);
        ownFace = faceFacingForward(ownWay);
      }
      player.lastOwnWay = ownWay;
      player.lastOwnFace = ownFace;
      // The shoulder stoops or stretches to where the ball will be met, and stands again after.
      // A hand the camera sees stands as tall as its player: they duck, it ducks. The rally's own reach for the ball
      // helps only a little past that, so a ball just out of reach is still met.
      const plannedHeightM = player.plan ? player.plan.shoulderHeightM : STANDING_SHOULDER_HEIGHT_M;
      const ownHeightM = isHand(player) && player.duckShare !== null ? Math.max(LOWEST_SHOULDER_HEIGHT_M, STANDING_SHOULDER_HEIGHT_M * (1 - player.duckShare)) : null;
      const wantHeightM = ownHeightM === null ? plannedHeightM : ownHeightM + Math.max(-DUCK_HELP_M, Math.min(DUCK_HELP_M, plannedHeightM - STANDING_SHOULDER_HEIGHT_M));
      if (!isRemote(player)) player.shoulderHeightM += (wantHeightM - player.shoulderHeightM) * Math.min(1, deltaSec * 14);
      player.way = toCourt(ownWay, player.side, yawRad);
      const forwardWay = toCourt({ x: 0, y: 0, z: -1 }, player.side, yawRad);
      const handShare = !isRival(player) && player.handShare ? toCourt(player.handShare, player.side, yawRad) : null;
      player.paddle.set(shoulderOf(player, yawRad), player.way, toCourt(ownFace, player.side, yawRad), { x: player.velocityMPerSec.x, y: 0, z: player.velocityMPerSec.z }, { x: forwardWay.x, y: 0, z: forwardWay.z }, deltaSec, handShare, !isRival(player));
      // Dropped where the paddle is now.
      if (player.isDropAsked) {
        player.isDropAsked = false;
        drop(player);
      }
      // The fastest the face has moved near the ball's arrival, for saying how a miss was missed.
      if (isHand(player) && player.plan && Math.abs(nowSec - player.plan.contactSec) < 0.45) {
        const speed = player.paddle.speedMPerSec();
        if (speed > SWING_FACE_SPEED_M_PER_SEC && (!player.swingPeak || speed > player.swingPeak.speedMPerSec)) player.swingPeak = { speedMPerSec: speed, atSec: nowSec };
      }
    }
    if (point && point.stage !== "called") {
      const server = point.server;
      if (point.stage === "serve_wait" && isRival(server) && nowSec - point.startSec > 1.2) drop(server);
      if (point.stage === "serve_drop" && isRival(server) && nowSec - point.droppedSec > 0.42) rivalServe(server);
      // A dropped ball let lie: drop it again.
      if (point.stage === "serve_drop" && ball && (nowSec - point.droppedSec > DROP_WAIT_SEC || ball.bounceCount >= 3)) {
        ball = null;
        point.stage = "serve_wait";
        point.startSec = nowSec;
      }
      // A rival meets its ball when it arrives.
      for (const player of players) {
        if (!isRival(player) || point.stage !== "rally" || !player.plan || point.lastHitterSide === player.side || nowSec < player.plan.contactSec) continue;
        if (isThere(player)) {
          player.lastSwing = { atSec: nowSec, isForehand: player.plan.isForehand };
          rivalShot(player);
        } else player.plan = null;
      }
    }
    if (ball) {
      const stepCount = Math.max(1, Math.ceil(deltaSec / (1 / 240)));
      for (let stepIndex = 0; stepIndex < stepCount && ball; stepIndex += 1) {
        const fromM = { ...ball.positionM };
        const bouncesBefore = ball.bounceCount;
        const happened = stepBall(ball, deltaSec / stepCount);
        // A hand's paddle meets the ball coming to it, or the ball it dropped to serve.
        if (point && point.stage !== "called") {
          for (const player of players) {
            if (!isHand(player)) continue;
            const isServing = point.stage === "serve_drop" && player.isServing;
            const isComing = point.stage === "rally" && point.lastHitterSide !== player.side;
            if (!isServing && !isComing) continue;
            if (isServing && player.paddle.speedMPerSec() < SERVE_FACE_SPEED_M_PER_SEC) continue;
            const met = player.paddle.meet(ball, fromM, stepIndex / stepCount, (stepIndex + 1) / stepCount);
            if (met) {
              // Only the drop's own bounce is lively: once hit, the court's bounce.
              ball.firstBounceUpShare = null;
              helpLift(player, isServing);
              onHandHit(player, bouncesBefore, met);
              break;
            }
          }
        }
        if (point && point.stage === "rally") {
          for (const event of happened) {
            if (point.stage !== "rally") break;
            if (event.kind === "net") {
              onEvent("net", { positionM: event.positionM, isClip: event.isClip });
              if (!event.isClip && isCalling) callPoint(1 - point.lastHitterSide, point.isServeFlight ? "Fault" : "Net");
              else planReceivers(1 - point.lastHitterSide);
            }
            if (event.kind === "bounce") judgeBounce(event.positionM);
          }
        }
      }
      // A ball the hand let go past them: say how it was missed.
      for (const player of players) {
        if (!isHand(player) || !player.plan || point?.stage !== "rally" || point.lastHitterSide === player.side || nowSec < player.plan.contactSec + 0.2) continue;
        const peak = player.swingPeak;
        const reason = !peak ? "no_swing" : peak.atSec < player.plan.contactSec - 0.07 ? "early" : peak.atSec > player.plan.contactSec + 0.09 ? "late" : "off_face";
        onEvent("swing", { side: player.side, playerIndex: player.index, isHit: false, reason });
        player.plan = null;
      }
      // A ball that's flown off well past everything is gone.
      if (ball && (Math.abs(ball.positionM.z) > COURT.halfLengthM + 14 || Math.abs(ball.positionM.x) > 14)) ball.positionM.y = -50;
    }
    // Everyone runs to where they're going; a player in another room is where their own game ran them.
    for (const player of players) {
      if (isRemote(player)) continue;
      if (player.plan && nowSec >= player.plan.runFromSec) player.targetM = player.plan.bodyM;
      else if (!player.plan && player.recoverFromSec !== null && nowSec >= player.recoverFromSec) {
        player.targetM = readyTarget(player);
        player.recoverFromSec = null;
      }
      const speedLimit = isRival(player) ? levelOf(player).runSpeedMPerSec : RUN_SPEED_M_PER_SEC;
      const wayX = player.targetM.x - player.positionM.x;
      const wayZ = player.targetM.z - player.positionM.z;
      const distanceM = Math.hypot(wayX, wayZ);
      const wantSpeedMPerSec = Math.min(speedLimit, Math.sqrt(2 * RUN_SPEEDUP_M_PER_SEC_PER_SEC * 0.7 * distanceM));
      const wantX = distanceM > 0.01 ? (wayX / distanceM) * wantSpeedMPerSec : 0;
      const wantZ = distanceM > 0.01 ? (wayZ / distanceM) * wantSpeedMPerSec : 0;
      const stepLimitMPerSec = RUN_SPEEDUP_M_PER_SEC_PER_SEC * deltaSec;
      const changeX = wantX - player.velocityMPerSec.x;
      const changeZ = wantZ - player.velocityMPerSec.z;
      const changeMPerSec = Math.hypot(changeX, changeZ);
      const shareNumber = changeMPerSec > stepLimitMPerSec ? stepLimitMPerSec / changeMPerSec : 1;
      player.velocityMPerSec.x += changeX * shareNumber;
      player.velocityMPerSec.z += changeZ * shareNumber;
      player.positionM.x += player.velocityMPerSec.x * deltaSec;
      player.positionM.z += player.velocityMPerSec.z * deltaSec;
      const signNumber = signOf(player.side);
      if (player.positionM.z * signNumber < 0.5) player.positionM.z = signNumber * 0.5;
      // Never past the run-off behind the baseline: the wall's there.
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

  /** Flies the ball on by agoSec, quietly: the part of a shot from another room that happened before it arrived. */
  function catchUp(agoSec) {
    if (ball && agoSec > 0) stepBall(ball, Math.min(0.6, agoSec));
  }

  /** Whether a ball said to be at positionM is where this rally has it, near enough. */
  function isNearBall(positionM) {
    if (!ball) return false;
    const speedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    const offM = Math.hypot(positionM.x - ball.positionM.x, positionM.y - ball.positionM.y, positionM.z - ball.positionM.z);
    return offM <= SHOT_REACH_M + speedMPerSec * SHOT_REACH_PER_M_PER_SEC;
  }

  return {
    players,
    /** The ball in flight or dropped, or null. */
    ball: () => ball,
    /** What stage the rally is at: "serve_wait", "serve_drop", "rally", "called", or null between rallies. */
    stage: () => point?.stage ?? null,
    /** The side the ball in play is heading to (0 near, 1 far), or null between shots and rallies. */
    comingToSide: () => (point?.stage === "rally" ? 1 - point.lastHitterSide : null),
    nowSec: () => nowSec,
    /**
     * Plays one serve and the rally after it: serve is { serverSide, courtSide } where courtSide is "right" or "left",
     * the server's. Settles with { winnerSide, call }.
     */
    playPoint({ serverSide, courtSide, serverMemberIndex = 0, courts = null }) {
      return new Promise((resolve) => {
        ball = null;
        const server = players.find((player) => player.side === serverSide && player.memberIndex === serverMemberIndex) ?? players[serverSide];
        point = { serverSide, server, courtSide, stage: "serve_wait", startSec: nowSec, lastHitterSide: serverSide, isServeFlight: true, shotCount: 0, resolve, droppedSec: 0, isDinkComing: false, dinkCount: 0 };
        for (const player of players) {
          const signNumber = signOf(player.side);
          player.plan = null;
          player.swingPeak = null;
          player.lastSwing = null;
          player.isServing = player === server;
          player.waitsAt = "baseline";
          player.recoverFromSec = null;
          player.courtSide = isDoubles && courts ? courts[player.side][player.memberIndex] : null;
          // The server stands behind the baseline on their own courtSide; the receiver across, on their same side. In
          // doubles the server's partner waits back on the other half, and the receiver's partner up at the kitchen.
          const ownRightSignNumber = ownRightSignOf(player.courtSide ?? courtSide);
          const isReceiversPartner = isDoubles && player.side !== serverSide && player.courtSide !== courtSide;
          if (isReceiversPartner) player.waitsAt = "kitchen";
          const place = player.isServing
            ? { x: signNumber * ownRightSignNumber * 0.9, z: signNumber * (COURT.halfLengthM + 0.3) }
            : isReceiversPartner
              ? { x: signNumber * ownRightSignNumber * 1.5, z: signNumber * (COURT.kitchenM + KITCHEN_READY_BACK_M) }
              : { x: signNumber * ownRightSignNumber * 1.5, z: signNumber * (COURT.halfLengthM + 0.5) };
          player.positionM = { ...place };
          player.velocityMPerSec = { x: 0, z: 0 };
          player.targetM = { ...place };
        }
      });
    },
    update,
    /**
     * A shot from another room: { side, playerIndex, positionM, velocityMPerSec, spinPct, isServe, hitterPositionM },
     * hit agoSec ago by players[playerIndex] (side's first player when not given). isReplacing takes it in place of a
     * shot by the same side that it came before: a partner who got there first, online. Calling (the judge), it's taken only when it could have been hit: the ball was coming to that side, or
     * dropped for that side's serve, near where it's said to be, and no faster than a paddle sends one; the rules on
     * when a ball may be hit are called on it. Answers whether it was taken.
     */
    takeShot({ side, playerIndex = side, positionM, velocityMPerSec, spinPct, isServe, hitterPositionM }, agoSec = 0, isReplacing = false) {
      if (!point || point.stage === "called" || !ball) return false;
      const player = players[playerIndex];
      if (!player || player.side !== side) return false;
      const isServeNow = point.stage === "serve_drop" && player.isServing;
      if (isServe !== isServeNow && !isReplacing) return false;
      if (!isServe && (point.stage !== "rally" || (point.lastHitterSide === side && !isReplacing))) return false;
      if (Math.hypot(velocityMPerSec.x, velocityMPerSec.y, velocityMPerSec.z) > FASTEST_SHOT_M_PER_SEC) return false;
      if (isCalling && !isNearBall(positionM)) return false;
      if (hitterPositionM) player.positionM = { x: hitterPositionM.x, z: hitterPositionM.z };
      const bouncesBefore = ball.bounceCount;
      if (isCalling && !isServe) {
        if (bouncesBefore === 0 && point.shotCount + 1 <= 3) {
          callPoint(1 - side, "Two-bounce rule");
          return true;
        }
        if (bouncesBefore === 0 && isInKitchen(player.positionM.z, side)) {
          callPoint(1 - side, "Kitchen fault");
          return true;
        }
      }
      ball = createBall(positionM, velocityMPerSec, Math.max(-100, Math.min(100, spinPct)));
      // Flown on to now first, so the player it's coming to plans from where it is now.
      catchUp(agoSec);
      afterShot(player, isServe);
      return true;
    },
    /**
     * A serve's drop from another room: the ball let go at positionM for side, agoSec ago, by players[playerIndex] when
     * given, who must be the server. Answers whether it was taken.
     */
    takeDrop({ side, playerIndex = null, positionM }, agoSec = 0) {
      const player = point?.server ?? players[side];
      if (!point || point.stage !== "serve_wait" || player.side !== side || (playerIndex !== null && player.index !== playerIndex)) return false;
      const shoulder = shoulderOf(player);
      if (isCalling && Math.hypot(positionM.x - shoulder.x, positionM.z - shoulder.z) > DROP_REACH_M) return false;
      ball = createBall({ x: positionM.x, y: DROP_SERVE_HEIGHT_M, z: positionM.z }, { x: 0, y: 0, z: 0 }, 0);
      ball.firstBounceUpShare = DROP_BOUNCE_UP_SHARE_NUMBER;
      point.stage = "serve_drop";
      point.droppedSec = nowSec - agoSec;
      catchUp(agoSec);
      onEvent("drop", { side, positionM: { ...ball.positionM } });
      return true;
    },
    /** Ends the point with the judge's call: winnerSide wins it, call is what's said. */
    call(winnerSide, call) {
      if (point) callPoint(winnerSide, call);
    },
    /** How the last point ended, { winnerSide, call }, or null before the first. */
    lastOutcome: () => lastOutcome,
    BALL,
  };
}
