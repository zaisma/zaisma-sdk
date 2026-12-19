// One rally at a time: the serve, the shots, and the call that ends it. Two sides of one player each, or two each in
// doubles, each a player's hand (hands.js) or a computer player; the ball is court.js's, and a player's shots come from their swing (swing.js). It never draws: play.js
// reads where everyone is each frame.
//
// A player gives the swing: when, how hard, which way (swing.js). The game does the reaching: it works out where the ball
// coming to them can be met and runs them there, stooping for a low ball and stretching for a high one, and any
// swing made in time meets it, the paddle carried to the ball. Timing is what a shot's worth: swung as the ball arrives
// it goes hard and where it was aimed, a bit early or late it floats back softer and less true, and far too early or
// late it misses.
//
// The rules are pickleball's: a drop serve from behind the baseline, into the service court across, past the kitchen
// line; the serve and its return each bounce before they're hit (the two-bounce rule); and no ball is hit out of the
// air from inside the kitchen. Each side sees the court from its own end: its "right" is +x on the near side (0) and -x
// on the far side (1).
import { BALL, COURT, aimShot, createBall, isInCourt, isInKitchen, isInServiceCourt, predictBall, signOf, stepBall } from "./court.js";
import { PADDLE, createPaddle, reachOf, vector } from "./paddle.js";
import { LATEST_SWING_SEC, createStriker } from "./swing.js";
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
const HAND_RUN_SPEEDUP_M_PER_SEC_PER_SEC = 36;
const HAND_REACTION_SEC = 0.16;
/** A hand's player meets the ball no sooner than this after it's sent, seconds, stepping back for it if it's fast; running at this share of their speed. */
/** A tracked hand's place is kept this long when a reading comes without it, seconds. */
const HAND_SHARE_HELD_SEC = 0.6;
const HAND_SWING_TIME_SEC = 0.55;
const HAND_RUN_SHARE_NUMBER = 0.8;
/** To get to a ball in time a hand's player runs up to this fast, metres a second; having to sprint past this one costs the shot some of its quality. */
const SPRINT_SPEED_M_PER_SEC = 7.5;
const UNHURRIED_SPEED_M_PER_SEC = 4.2;
const SPRINT_COST_SHARE_NUMBER = 0.5;
/** A long rally wears on everyone's legs, so every point ends: past this many shots players run this much slower for each one more, down to this share. */
const FRESH_SHOT_COUNT = 8;
const TIRED_SHARE_NUMBER_PER_SHOT = 0.05;
const MOST_TIRED_SHARE_NUMBER = 0.3;
/** The body's placed for where the ball is this long after its moment, seconds: when a swing timed for it has landed. */
const STRIKE_AFTER_SEC = 0.04;
/** The ball's struck within this of the shoulder, metres: an arm, the paddle and a lunge; less far before its moment. */
const STRIKE_REACH_M = 2.0;
const EARLY_STRIKE_REACH_M = 1.25;
/** The widest a shot's aimed, as a share of half the court: past 1 it can be hit wide, by aiming for the line and past it. */
const WIDEST_AIM_SHARE_NUMBER = 1.07;
/** How far a badly timed shot strays across, metres. */
const STRAY_M = 1;
/** How long after a shot a player heads back to where they wait, seconds. */
const RECOVERY_DELAY_SEC = 0.35;
/** A ball that bounces is best met as it comes down through this height, or at the top of its bounce if lower. */
const BOUNCED_CONTACT_HEIGHT_M = 0.9;
const DEEPEST_BEHIND_BASELINE_M = 1.4;
/** A ball out of the air is met only between these heights, and never closer to the net than past the kitchen line by this. */
const LOWEST_VOLLEY_HEIGHT_M = 0.45;
const HIGHEST_VOLLEY_HEIGHT_M = 1.55;
const VOLLEY_PAST_KITCHEN_M = 0.45;
/** How a paddle points when it meets the ball, from the shoulder: down a little, as most players meet it. */
const CONTACT_PITCH_RAD = -0.3;
/** Where a paddle points as it meets the ball, planned: out to the side, this far round toward forward, radians. */
const CONTACT_HEADING_RAD = 0.3;
/**
 * A dropped serve: from this high, this far in front of the hitting shoulder and out to the paddle's side, metres, and
 * its first bounce this lively, so it comes back up to about the waist and waits there to be swung at, as a player drops
 * it in real play from an outstretched hand.
 */
const DROP_FORWARD_M = 0.5;
const DROP_OUT_M = 0.4;
const DROP_SERVE_HEIGHT_M = 1.3;
const DROP_BOUNCE_UP_SHARE_NUMBER = 0.84;
/**
 * A hand's shot, by how hard the swing was (0 to 1): from this pace to this, metres a second, landing this far past the
 * kitchen line at the gentlest, up to this far inside the baseline at the hardest.
 */
const SLOWEST_SHOT_M_PER_SEC = 6.5;
const HARDEST_SHOT_M_PER_SEC = 17;
const SHORTEST_PAST_KITCHEN_M = 1.4;
const DEEPEST_INSIDE_BASELINE_M = 0.8;
/** Swung softer than this it's a dink, dropped over the net into the rival's kitchen, this far from the net. */
const DINK_STRENGTH_NUMBER = 0.2;
const DINK_NEAREST_M = 0.8;
const DINK_FURTHEST_M = 1.8;
const DINK_PACE_M_PER_SEC = 4.6;
/** A ball met this high, this near the net, is there to be put away: a full swing at it goes this many times as hard, down at the court. */
const PUT_AWAY_HEIGHT_M = 0.95;
const PUT_AWAY_DEPTH_M = 4.6;
const PUT_AWAY_TIMES_NUMBER = 1.45;
/** No shot's sent slower than this for each metre it has to go: from the back of the court a slower one would fall short of the net. */
const SLOWEST_PACE_PER_M = 0.85;
/** How high shots pass over the net, metres: hit clean, and floated by one badly timed, which sits up to be punished. */
const CLEAN_CLEARANCE_M = 0.15;
/** A shot timed worse than this floats: a computer player steps in and puts it away. */
const FLOATED_CLEAN_SHARE_NUMBER = 0.6;
const FLOATED_CLEARANCE_M = 0.95;
const SERVE_CLEARANCE_M = 0.25;
/** A serve's pace, metres a second, from the gentlest swing to the hardest. */
const SLOWEST_SERVE_M_PER_SEC = 7.5;
const HARDEST_SERVE_M_PER_SEC = 15;
/** A dropped ball let lie this long is dropped again, seconds. */
const DROP_WAIT_SEC = 2.6;
/** A dropped ball is struck no lower than this, metres: a swing as it's on the court waits for it to come up. */
const LOWEST_SERVE_STRIKE_M = 0.28;
const HIGHEST_SERVE_STRIKE_M = 1.12;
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
/** A rival answering a dink dinks back this many times as often as it otherwise would, up to this share. */
const DINK_BACK_TIMES_NUMBER = 1.8;
const DINK_BACK_MOST_SHARE_NUMBER = 0.85;

/**
 * A hard ball is harder to send back: a computer player's chance of a miss is this many times its own off a ball sent
 * at the slowest, up to this many off one at the hardest; so a hard, well-timed shot wins points a soft one doesn't.
 */
const EASY_BALL_MISS_TIMES_NUMBER = 0.35;
const HARD_BALL_MISS_TIMES_NUMBER = 1.8;

/** The rivals: how hard and how well each hits, how often it dinks, how fast it reads and runs, how far it stretches, and how often it misses. */
/** Dinks in a row before a computer player grows impatient, and how much likelier a speed-up gets with each one after. */
const DINK_PATIENCE_COUNT = 4;
const DINK_PATIENCE_FALL_SHARE_NUMBER = 0.15;
/** Past this many shots a rally wears on a computer player: each shot after adds this to their chance of a miss. */
const LONG_RALLY_SHOT_COUNT = 16;
const LONG_RALLY_MISS_SHARE_NUMBER_PER_SHOT = 0.012;

export const RIVAL_LEVELS = {
  easy: { title: "Easy", drivePaceMPerSec: 10, aimSpreadM: 0.8, dinkShare: 0.35, missShare: 0.16, reactionSec: 0.3, runSpeedMPerSec: 4.2, reachM: 0.6, servePaceMPerSec: 9, faultShare: 0.08 },
  club: { title: "Club", drivePaceMPerSec: 13, aimSpreadM: 0.55, dinkShare: 0.55, missShare: 0.09, reactionSec: 0.22, runSpeedMPerSec: 4.7, reachM: 1.0, servePaceMPerSec: 11, faultShare: 0.06 },
  pro: { title: "Pro", drivePaceMPerSec: 16, aimSpreadM: 0.35, dinkShare: 0.7, missShare: 0.035, reactionSec: 0.16, runSpeedMPerSec: 5.8, reachM: 1.5, servePaceMPerSec: 13, faultShare: 0.05 },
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

/** A way in the court's frame put into a player's own: toCourt's other way round. */
function toOwn(way, side, yawRad = 0) {
  const signNumber = signOf(side);
  const cosineNumber = Math.cos(yawRad);
  const sineNumber = Math.sin(yawRad);
  return { x: (way.x * cosineNumber - way.z * sineNumber) * signNumber, y: way.y, z: (way.z * cosineNumber + way.x * sineNumber) * signNumber };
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
      handShare: null,
      handShareAtSec: -Infinity,
      /** How far a hand's player has ducked, as a share of their standing height (hands.js), or null without a camera body. */
      duckShare: null,
      /** A hand's swings, put to the balls that come to them. */
      striker: createStriker(),
      /** How fast they'd have to run for the ball coming, as a share of a sprint past unhurried: what it costs the shot. */
      hurryShare: 0,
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
  function planFor(player, isBounceOnly = false) {
    const signNumber = signOf(player.side);
    const samples = predictBall(ball, { durationSec: 3.5 });
    const bounceIndex = samples.findIndex((sample) => sample.bounceCount >= 1);
    if (bounceIndex < 0) return null;
    const bounceAt = samples[bounceIndex].positionM;
    const isServe = point.isServeFlight;
    const landsIn = Math.sign(bounceAt.z) === signNumber && (isServe ? isInServiceCourt(bounceAt.x, bounceAt.z, player.side, point.courtSide) : isInCourt(bounceAt.x, bounceAt.z, player.side));
    if (!landsIn) return null;
    // Out of the air only from the fourth shot on (the serve and its return bounce), and from outside the kitchen.
    const mayVolley = point.shotCount >= 3 && !isBounceOnly;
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
    // Where the ball is as a swing timed for that moment lands; a computer player's lands on it.
    const strikeSample = isHand(player) ? samples[Math.min(samples.length - 1, samples.indexOf(contact) + Math.round(STRIKE_AFTER_SEC * 120))] : contact;
    // Forehand or backhand: which side of the body the ball comes on, in the player's own frame.
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    const ownAcrossM = (contact.positionM.x - player.positionM.x) * signNumber;
    const reactionSec = isRival(player) ? levelOf(player).reactionSec : HAND_REACTION_SEC;
    const plan = { runFromSec: nowSec + reactionSec, contactSec: nowSec + contact.sec, contactM: { ...strikeSample.positionM }, sentAtSec: nowSec, isForehand: ownAcrossM * handSignNumber >= -0.3, isVolley, shoulderHeightM: STANDING_SHOULDER_HEIGHT_M, bodyM: null };
    placeFor(player, plan);
    const runM = Math.hypot(plan.bodyM.x - player.positionM.x, plan.bodyM.z - player.positionM.z);
    const neededMPerSec = runM / Math.max(0.15, contact.sec - reactionSec);
    player.hurryShare = Math.max(0, Math.min(1, (neededMPerSec / legsShareNow() - UNHURRIED_SPEED_M_PER_SEC) / (SPRINT_SPEED_M_PER_SEC - UNHURRIED_SPEED_M_PER_SEC)));
    return plan;
  }

  /**
   * Where the body goes, and how low, for the ball to come through the paddle's swing: the paddle meets it pointing out
   * to that side, so the shoulder is that far back across and that far above it.
   */
  function placeFor(player, plan) {
    const signNumber = signOf(player.side);
    const handSignNumber = isHand(player) ? handSignOf(player) : 1;
    // At contact the paddle points out to the side the ball comes on, a little forward.
    const ownHeadingRad = (plan.isForehand ? handSignNumber > 0 : handSignNumber < 0) ? CONTACT_HEADING_RAD : Math.PI - CONTACT_HEADING_RAD;
    const reach = reachOf(wayOf(ownHeadingRad, CONTACT_PITCH_RAD), { x: 0, y: 0, z: -1 });
    plan.shoulderHeightM = Math.max(LOWEST_SHOULDER_HEIGHT_M, Math.min(HIGHEST_SHOULDER_HEIGHT_M, plan.contactM.y - reach.centerM.y));
    // The body, so the face's middle comes to the ball: the reach back from it, and the shoulder's own place on the body.
    const ownBodyAcrossM = -reach.centerM.x - handSignNumber * SHOULDER_SIDE_M;
    plan.bodyM = { x: plan.contactM.x + ownBodyAcrossM * signNumber, z: plan.contactM.z - reach.centerM.z * signNumber };
  }

  /** Whether a computer player has got to where the ball's met: near enough to reach it. */
  const isThere = (player) => player.plan && Math.hypot(player.positionM.x - player.plan.bodyM.x, player.positionM.z - player.plan.bodyM.z) < levelOf(player).reachM;

  /** A shot's bookkeeping, whoever hit it: who's next, where they go, and the sound of it. */
  function afterShot(hitter, isServe) {
    const side = hitter.side;
    point.lastHitterSide = side;
    point.isServeFlight = isServe;
    if (!isHand(hitter)) point.isFloated = false;
    point.shotCount += 1;
    point.stage = "rally";
    // Once a side has hit the serve's return or the shot after it, the two bounces are played: they move up.
    for (const player of teamOf(side)) {
      if (point.shotCount >= 2) player.waitsAt = "kitchen";
      player.plan = null;
      player.recoverFromSec = nowSec + RECOVERY_DELAY_SEC;
    }
    planReceivers(1 - side);
    const speedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.y, ball.velocityMPerSec.z);
    point.sentMPerSec = speedMPerSec;
    onEvent("hit", { side, playerIndex: hitter.index, paceMPerSec: speedMPerSec, isServe, spinPct: ball.spinPct, positionM: { ...ball.positionM }, velocityMPerSec: { ...ball.velocityMPerSec }, hitterPositionM: { ...hitter.positionM } });
  }

  /** A computer player's chance of missing the ball coming, by how hard it was sent. */
  function missShareOf(player) {
    const hardShareNumber = Math.max(0, Math.min(1, (point.sentMPerSec - SLOWEST_SHOT_M_PER_SEC) / (HARDEST_SHOT_M_PER_SEC - SLOWEST_SHOT_M_PER_SEC)));
    return levelOf(player).missShare * (EASY_BALL_MISS_TIMES_NUMBER + (HARD_BALL_MISS_TIMES_NUMBER - EASY_BALL_MISS_TIMES_NUMBER) * hardShareNumber);
  }

  /** A rival's shot from where the ball is now toward target, at pace with spin. */
  function rivalStrike(player, targetM, paceMPerSec, spinPct, clearanceM, isServe = false) {
    const fromM = { x: ball.positionM.x, y: Math.max(0.3, ball.positionM.y), z: ball.positionM.z };
    const shot = aimShot(fromM, targetM, paceMPerSec, spinPct, clearanceM);
    ball = createBall(fromM, shot.velocityMPerSec, spinPct);
    player.striker.struck(fromM, vector.times(shot.velocityMPerSec, 1 / Math.hypot(shot.velocityMPerSec.x, shot.velocityMPerSec.y, shot.velocityMPerSec.z)), nowSec);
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
    } else if ((contactHeightM > 1.15 && ownDepthM < 4.4) || point.isFloated) {
      // A ball sitting up near the net: put away, at the feet or into the open side.
      targetM = { x: across(0.65 + random() * 0.25), z: -signNumber * (otherDepthM < 3.6 && random() < 0.4 ? otherDepthM - 0.3 : COURT.halfLengthM - 0.8 - random() * 1.2) };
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
    if (random() < missShareOf(player) + Math.max(0, point.shotCount - LONG_RALLY_SHOT_COUNT) * LONG_RALLY_MISS_SHARE_NUMBER_PER_SHOT) {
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

  function drop(player) {
    // Out in front, to the paddle's side: where a player drops the ball to swing at it.
    const yawRad = serveYawOf(player);
    const shoulder = shoulderOf(player, yawRad);
    const ahead = toCourt({ x: handSignOf(player) * DROP_OUT_M, y: 0, z: -DROP_FORWARD_M }, player.side, yawRad);
    ball = createBall({ x: shoulder.x + ahead.x, y: DROP_SERVE_HEIGHT_M, z: shoulder.z + ahead.z }, { x: 0, y: 0, z: 0 }, 0);
    ball.firstBounceUpShare = DROP_BOUNCE_UP_SHARE_NUMBER;
    point.stage = "serve_drop";
    point.droppedSec = nowSec;
    onEvent("drop", { side: player.side, positionM: { ...ball.positionM } });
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

  /** The ball a hand's player can swing at now, as the striker asks for it (swing.js), or null: their own serve, or the ball coming. */
  function swungAtBy(player) {
    if (!point || !ball) return null;
    const handSignNumber = handSignOf(player);
    if (point.stage === "serve_drop" && player.isServing) return { readySec: null, sentAtSec: point.droppedSec, acrossSignNumber: -handSignNumber, isOverhead: false };
    if (point.stage !== "rally" || point.lastHitterSide === player.side || !player.plan) return null;
    return { readySec: player.plan.contactSec, sentAtSec: player.plan.sentAtSec, acrossSignNumber: player.plan.isForehand ? -handSignNumber : handSignNumber, isOverhead: false };
  }

  /** Where a player's paddle is carried this frame, so it's seen meeting the ball: { ballM, share, outWay } or null. */
  function carryFor(player, deltaSec) {
    if (isRemote(player)) return null;
    const coming = isHand(player) ? swungAtBy(player) : null;
    // Toward where it'll be met, then the ball itself once it's there.
    const meetM = coming ? (coming.readySec === null || nowSec >= coming.readySec ? ball.positionM : player.plan.contactM) : null;
    return player.striker.carry(coming, meetM, nowSec, deltaSec);
  }

  /** How a player's seen holding their paddle, in their own frame: what another room is sent (online-game.js). */
  function shownFor(player, yawRad) {
    const pose = player.paddle.pose();
    if (!pose) return;
    const reach = vector.times({ x: pose.handM.x - pose.shoulderM.x, y: pose.handM.y - pose.shoulderM.y, z: pose.handM.z - pose.shoulderM.z }, 1 / PADDLE.straightArmM);
    const reachNumber = Math.hypot(reach.x, reach.y, reach.z);
    player.shown = { way: toOwn(pose.along, player.side, yawRad), face: toOwn(pose.normal, player.side, yawRad), handShare: toOwn(vector.times(reach, Math.min(1, 1.9 / reachNumber)), player.side, yawRad) };
  }

  /** A hand's player past the ball's moment without a swing yet steps back with it, so one a little late still meets it. */
  function stepBackWith(player) {
    const { bodyM, contactM, contactSec } = player.plan;
    if (!ball || nowSec < contactSec) return bodyM;
    return { x: bodyM.x + (ball.positionM.x - contactM.x), z: bodyM.z + (ball.positionM.z - contactM.z) };
  }

  /** Whether the rules let a player hit the ball coming now: it has bounced, or it's a volley from outside the kitchen. */
  const mayStrike = (player) => ball.bounceCount > 0 || (point.shotCount >= 3 && player.plan.isVolley && !isInKitchen(player.positionM.z, player.side));

  /** A hand's player strikes the ball, if their swing has met it, or is said to have missed it. */
  function strike(player) {
    const coming = swungAtBy(player);
    if (!coming) return;
    const isServe = coming.readySec === null;
    const shoulder = shoulderOf(player, serveYawOf(player));
    const ballM = ball.positionM;
    const offM = Math.hypot(ballM.x - shoulder.x, ballM.y - shoulder.y, ballM.z - shoulder.z);
    const isStrikeable = isServe ? ballM.y >= LOWEST_SERVE_STRIKE_M && ballM.y <= HIGHEST_SERVE_STRIKE_M : offM <= STRIKE_REACH_M && mayStrike(player);
    if (isStrikeable) {
      const struck = player.striker.strikeAt(coming, nowSec, offM <= EARLY_STRIKE_REACH_M);
      if (struck) return isServe ? serveShot(player, struck) : returnShot(player, struck);
    }
    if (isServe || nowSec < coming.readySec + LATEST_SWING_SEC + 0.08) return;
    // A volley let by is still theirs once it has bounced.
    if (player.plan.isVolley && ball.bounceCount === 0) {
      player.plan = planFor(player, true);
      if (player.plan) return;
    }
    onEvent("swing", { side: player.side, playerIndex: player.index, isHit: false, reason: player.striker.missReasonFor(coming), timingKind: null, cleanShareNumber: 0 });
    player.plan = null;
  }

  /** Sends the ball off a hand's swing to targetM, and tells who listens how it was struck. */
  function sendFrom(player, struck, { targetM, paceMPerSec, spinPct, clearanceM, cleanShareNumber, isServe }) {
    const fromM = { ...ball.positionM };
    ball = createBall(fromM, aimShot(fromM, targetM, paceMPerSec, spinPct, clearanceM).velocityMPerSec, spinPct);
    const { x, y, z } = ball.velocityMPerSec;
    player.striker.struck(fromM, vector.times({ x, y, z }, 1 / Math.hypot(x, y, z)), nowSec);
    player.paddle.carry(fromM, 1, { x, y, z });
    shownFor(player, serveYawOf(player));
    onEvent("swing", { side: player.side, playerIndex: player.index, isHit: true, reason: null, timingKind: struck.timingKind, cleanShareNumber, strengthNumber: struck.strengthNumber });
    afterShot(player, isServe);
  }

  /** A serve, from the swing: into the service court across, deeper and harder the sharper it was, and across it where it was aimed. */
  function serveShot(player, struck) {
    const signNumber = signOf(player.side);
    const courtSignNumber = -signNumber * ownRightSignOf(point.courtSide);
    const halfCourtM = COURT.halfWidthM / 2;
    sendFrom(player, struck, {
      targetM: { x: courtSignNumber * halfCourtM + signNumber * struck.aimNumber * halfCourtM * WIDEST_AIM_SHARE_NUMBER, z: -signNumber * (COURT.kitchenM + 1.6 + struck.strengthNumber * (COURT.halfLengthM - COURT.kitchenM - 2.3)) },
      paceMPerSec: SLOWEST_SERVE_M_PER_SEC + struck.strengthNumber * (HARDEST_SERVE_M_PER_SEC - SLOWEST_SERVE_M_PER_SEC),
      spinPct: 10 + Math.max(0, struck.travelWay.y) * 50,
      clearanceM: SERVE_CLEARANCE_M,
      cleanShareNumber: 1,
      isServe: true,
    });
  }

  /** How much of their speed everyone's legs still have, this far into the rally. */
  function legsShareNow() {
    return point ? Math.max(MOST_TIRED_SHARE_NUMBER, 1 - Math.max(0, point.shotCount - FRESH_SHOT_COUNT) * TIRED_SHARE_NUMBER_PER_SHOT) : 1;
  }

  /** A shot back over the net, from the swing: how hard it was is its pace and depth, where it was aimed is across, and how well it was timed is how much of that comes off. */
  function returnShot(player, struck) {
    const signNumber = signOf(player.side);
    const { strengthNumber, aimNumber, travelWay } = struck;
    const cleanShareNumber = struck.cleanShareNumber * (1 - SPRINT_COST_SHARE_NUMBER * player.hurryShare);
    const isDink = strengthNumber < DINK_STRENGTH_NUMBER;
    point.isDinkComing = isDink;
    point.dinkCount = isDink ? point.dinkCount + 1 : 0;
    const isPutAway = !isDink && ball.positionM.y > PUT_AWAY_HEIGHT_M && Math.abs(ball.positionM.z) < PUT_AWAY_DEPTH_M;
    const cleanDepthM = isDink
      ? DINK_NEAREST_M + (strengthNumber / DINK_STRENGTH_NUMBER) * (DINK_FURTHEST_M - DINK_NEAREST_M)
      : COURT.kitchenM + SHORTEST_PAST_KITCHEN_M + Math.sqrt(strengthNumber) * (COURT.halfLengthM - COURT.kitchenM - SHORTEST_PAST_KITCHEN_M - DEEPEST_INSIDE_BASELINE_M);
    // Badly timed it lands short, in the middle of the court, wherever it was meant.
    const depthM = cleanDepthM + (COURT.kitchenM + 1.2 - cleanDepthM) * (1 - cleanShareNumber) * 0.8;
    const aimedAcrossM = aimNumber * COURT.halfWidthM * WIDEST_AIM_SHARE_NUMBER;
    const mostAcrossM = Math.max(Math.abs(aimedAcrossM), COURT.halfWidthM * 0.8);
    const strayedAcrossM = Math.max(-mostAcrossM, Math.min(mostAcrossM, aimedAcrossM * (0.4 + 0.6 * cleanShareNumber) + (random() - 0.5) * 2 * STRAY_M * (1 - cleanShareNumber)));
    const paceMPerSec = isDink ? DINK_PACE_M_PER_SEC : (SLOWEST_SHOT_M_PER_SEC + strengthNumber * (HARDEST_SHOT_M_PER_SEC - SLOWEST_SHOT_M_PER_SEC)) * (isPutAway ? PUT_AWAY_TIMES_NUMBER : 1);
    point.isFloated = cleanShareNumber < FLOATED_CLEAN_SHARE_NUMBER;
    sendFrom(player, struck, {
      targetM: { x: signNumber * strayedAcrossM, z: -signNumber * depthM },
      paceMPerSec: Math.max(DINK_PACE_M_PER_SEC, (Math.abs(ball.positionM.z) + depthM) * SLOWEST_PACE_PER_M, paceMPerSec * (0.5 + 0.5 * cleanShareNumber)),
      spinPct: Math.max(-50, Math.min(60, 15 + travelWay.y * 70)),
      clearanceM: (isPutAway ? CLEAN_CLEARANCE_M / 2 : CLEAN_CLEARANCE_M) + (FLOATED_CLEARANCE_M - CLEAN_CLEARANCE_M) * (1 - cleanShareNumber),
      cleanShareNumber,
      isServe: false,
    });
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
        // A tracked hand missing for a moment (a picture the camera lost) keeps where it was: never a straight arm for a frame.
        if (reading.handShare) {
          player.handShare = reading.handShare;
          player.handShareAtSec = nowSec;
        } else if (nowSec - player.handShareAtSec > HAND_SHARE_HELD_SEC) player.handShare = null;
        player.striker.read({ way: ownWay, face: ownFace, handM: player.handShare ? vector.times(player.handShare, PADDLE.straightArmM) : null, isPlaced: reading.isPlaced === true, deltaSec, nowSec });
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
      // Dropped beside the paddle.
      if (player.isDropAsked) {
        player.isDropAsked = false;
        drop(player);
      }
      const carried = carryFor(player, deltaSec);
      if (carried) player.paddle.carry(carried.ballM, carried.share, carried.outWay);
      shownFor(player, yawRad);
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
        const happened = stepBall(ball, deltaSec / stepCount);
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
      for (const player of players) if (isHand(player)) strike(player);
      // A ball that's flown off well past everything is gone.
      if (ball && (Math.abs(ball.positionM.z) > COURT.halfLengthM + 14 || Math.abs(ball.positionM.x) > 14)) ball.positionM.y = -50;
    }
    // Everyone runs to where they're going; a player in another room is where their own game ran them.
    for (const player of players) {
      if (isRemote(player)) continue;
      if (player.plan && nowSec >= player.plan.runFromSec) player.targetM = isHand(player) ? stepBackWith(player) : player.plan.bodyM;
      // Reading the shot they stop, so a ball sent behind them doesn't catch them running the other way.
      else if (player.plan && isHand(player)) player.targetM = { ...player.positionM };
      else if (!player.plan && player.recoverFromSec !== null && nowSec >= player.recoverFromSec) {
        player.targetM = readyTarget(player);
        player.recoverFromSec = null;
      }
            const wayX = player.targetM.x - player.positionM.x;
      const wayZ = player.targetM.z - player.positionM.z;
      const distanceM = Math.hypot(wayX, wayZ);
      // A hand's player runs as fast as it takes to be there in time, up to a sprint.
      const inTimeMPerSec = player.plan ? (distanceM / Math.max(0.1, player.plan.contactSec - nowSec)) * 1.4 : 0;
      const speedLimitMPerSec = (isRival(player) ? levelOf(player).runSpeedMPerSec : Math.max(RUN_SPEED_M_PER_SEC, Math.min(SPRINT_SPEED_M_PER_SEC, inTimeMPerSec))) * legsShareNow();
      const speedupMPerSecPerSec = isRival(player) ? RUN_SPEEDUP_M_PER_SEC_PER_SEC : HAND_RUN_SPEEDUP_M_PER_SEC_PER_SEC;
      const wantSpeedMPerSec = Math.min(speedLimitMPerSec, Math.sqrt(2 * speedupMPerSecPerSec * 0.7 * distanceM));
      const wantX = distanceM > 0.01 ? (wayX / distanceM) * wantSpeedMPerSec : 0;
      const wantZ = distanceM > 0.01 ? (wayZ / distanceM) * wantSpeedMPerSec : 0;
      const stepLimitMPerSec = speedupMPerSecPerSec * deltaSec;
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
        point = { serverSide, server, courtSide, stage: "serve_wait", startSec: nowSec, lastHitterSide: serverSide, isServeFlight: true, shotCount: 0, sentMPerSec: 0, isFloated: false, resolve, droppedSec: 0, isDinkComing: false, dinkCount: 0 };
        for (const player of players) {
          const signNumber = signOf(player.side);
          player.plan = null;
          player.lastSwing = null;
          player.striker.rest();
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
