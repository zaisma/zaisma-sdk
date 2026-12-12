// The rivals of the ladder and how each fights: a guard that covers one side and leaves another open, a wind-up
// that shows where a cut will come from, the cut, and what it does when its swing is parried. A rival is a made-up
// player (stance.js), so it goes through the same fit and the same rules as the one holding a phone.
//
// Each rival teaches one thing, in order. A game makes its own by adding to RIVALS: every number is here.
import { mixStances, smooth } from "./stance.js";

/**
 * Ways of standing, in the room's frame (x to the fighter's right, y up, toward the other fighter is -z). handM is
 * the sword hand from the chest, bladeWay where the blade points, leanM the chest's lean.
 */
export const STANCES = {
  guard_mid: { handM: [0.1, -0.2, -0.32], bladeWay: [-0.08, 0.8, -0.6], isTwoHanded: true },
  guard_high: { handM: [0.14, 0.24, -0.22], bladeWay: [-0.96, 0.24, -0.12], isTwoHanded: true },
  guard_right: { handM: [0.3, -0.12, -0.28], bladeWay: [0.08, 0.96, -0.24], isTwoHanded: true },
  guard_left: { handM: [-0.12, -0.12, -0.3], bladeWay: [-0.12, 0.96, -0.24], isTwoHanded: true },
  guard_low: { handM: [0.14, -0.36, -0.3], bladeWay: [-0.9, -0.3, -0.3], isTwoHanded: true },
  raised_right: { handM: [0.3, 0.28, 0.02], bladeWay: [0.35, 0.65, 0.67], isTwoHanded: true, leanM: [0.03, 0, 0.05] },
  raised_left: { handM: [-0.2, 0.28, 0.02], bladeWay: [-0.4, 0.65, 0.65], isTwoHanded: true, leanM: [-0.03, 0, 0.05] },
  raised_over: { handM: [0.05, 0.45, 0.02], bladeWay: [0.02, 0.45, 0.89], isTwoHanded: true, leanM: [0, 0, 0.07] },
  thrust_back: { handM: [0.22, -0.05, 0.12], bladeWay: [-0.05, 0.08, -1], isTwoHanded: false, leanM: [0, 0, 0.05] },
  passing_right: { handM: [0.34, 0.05, -0.38], bladeWay: [0.3, 0.02, -0.95], isTwoHanded: true, leanM: [0, 0, -0.08] },
  passing_left: { handM: [-0.24, 0.05, -0.38], bladeWay: [-0.3, 0.02, -0.95], isTwoHanded: true, leanM: [0, 0, -0.08] },
  passing_over: { handM: [0.05, 0.12, -0.45], bladeWay: [0, 0.2, -0.98], isTwoHanded: true, leanM: [0, 0, -0.08] },
  passing_thrust: { handM: [0.16, -0.04, -0.3], bladeWay: [-0.03, 0.06, -1], isTwoHanded: false, leanM: [0, 0, -0.06] },
  cut_right: { handM: [0.22, 0.02, -0.46], bladeWay: [-0.12, 0.02, -0.99], isTwoHanded: true, leanM: [-0.04, 0, -0.12] },
  cut_left: { handM: [-0.12, 0.02, -0.46], bladeWay: [0.12, 0.02, -0.99], isTwoHanded: true, leanM: [0.04, 0, -0.12] },
  cut_over: { handM: [0.06, -0.15, -0.5], bladeWay: [0, -0.5, -0.87], isTwoHanded: true, leanM: [0, 0, -0.14] },
  thrust: { handM: [0.12, -0.02, -0.56], bladeWay: [-0.02, 0.05, -1], isTwoHanded: false, leanM: [0, 0, -0.14] },
  staggered: { handM: [0.42, 0.15, 0.2], bladeWay: [0.65, 0.55, 0.52], isTwoHanded: false, leanM: [0.05, 0, 0.12] },
  flinch: { handM: [0.26, -0.25, -0.1], bladeWay: [0.5, 0.5, -0.4], isTwoHanded: false, leanM: [0, 0, 0.11] },
  recover: { handM: [0.3, -0.35, -0.15], bladeWay: [0.6, -0.2, -0.75], isTwoHanded: false },
  raised_win: { handM: [0.2, 0.55, -0.05], bladeWay: [0.1, 1, 0.05], isTwoHanded: false, leanM: [0, 0, 0.03] },
  lowered: { handM: [0.25, -0.4, -0.1], bladeWay: [0.3, -0.9, -0.2], isTwoHanded: false, leanM: [0, 0, -0.05] },
};

/** The cuts: where the blade waits, where it passes, where it ends. */
export const ATTACKS = {
  from_right: { windupStanceName: "raised_right", passingStanceName: "passing_right", endStanceName: "cut_right" },
  from_left: { windupStanceName: "raised_left", passingStanceName: "passing_left", endStanceName: "cut_left" },
  overhead: { windupStanceName: "raised_over", passingStanceName: "passing_over", endStanceName: "cut_over" },
  thrust: { windupStanceName: "thrust_back", passingStanceName: "passing_thrust", endStanceName: "thrust" },
};

/**
 * The ladder, in order. lookName picks the rival's outfit and sword (look/fighters.js). guardNames are the guards it
 * keeps; a rival with reactionSec moves its guard to where the player's blade threatens, that long after it does,
 * and one without changes guard every guardHoldSec. attackGapSec is how long it waits on guard before a cut; each cut
 * is held windupSec, swung in strikeSec, and followed by recoverSec with the guard down. comboPct is the chance a
 * cut is followed at once by another, ripostePct the chance it cuts back at once when it parries the player.
 * damagePct is how hard its cuts land, 100 as a player's do.
 *
 * Footwork: rangeM is the gap it keeps between the two on guard; each cut lunges in to LUNGE_GAP_M. aimLockShare is
 * how far into the wind-up it stops following where the player stands (0 at once: an early dodge works; near 1
 * late: only a late one does). dodgePct is the chance it hops back from a swing at it, heavyPct the chance a cut is
 * heavy: charged through the wind-up, it breaks a held guard, so it must be dodged or stepped away from.
 */
export const RIVALS = [
  {
    rivalName: "recruit",
    rangeM: 1.0,
    aimLockShare: 0,
    dodgePct: 0,
    heavyPct: 0,
    title: "The Recruit",
    lesson: "Hold your blade across a cut to parry it.",
    lookName: "recruit",
    guardNames: ["high", "high", "mid"],
    reactionSec: null,
    guardHoldSec: [3, 4.5],
    attackNames: ["from_right"],
    attackGapSec: [2.6, 3.6],
    windupSec: 1.1,
    strikeSec: 0.34,
    recoverSec: 0.9,
    comboPct: 0,
    ripostePct: 0,
    damagePct: 100,
  },
  {
    rivalName: "fencer",
    rangeM: 1.3,
    aimLockShare: 0.5,
    dodgePct: 45,
    heavyPct: 0,
    title: "The Fencer",
    lesson: "She keeps her distance. Step in after her lunge.",
    lookName: "fencer",
    guardNames: ["right", "left", "mid", "high"],
    reactionSec: null,
    guardHoldSec: [0.9, 1.5],
    attackNames: ["thrust", "thrust", "from_left", "from_right"],
    attackGapSec: [1.5, 2.3],
    windupSec: 0.55,
    strikeSec: 0.18,
    recoverSec: 0.5,
    comboPct: 15,
    ripostePct: 0,
    damagePct: 100,
  },
  {
    rivalName: "brute",
    rangeM: 0.86,
    aimLockShare: 0.3,
    dodgePct: 0,
    heavyPct: 100,
    title: "The Brute",
    lesson: "His heavy cuts break any guard. Step back, or lean away.",
    lookName: "brute",
    guardNames: ["low", "mid"],
    reactionSec: null,
    guardHoldSec: [2.5, 3.5],
    attackNames: ["overhead", "overhead", "from_right"],
    attackGapSec: [2.2, 3],
    windupSec: 1.0,
    strikeSec: 0.3,
    recoverSec: 1.1,
    comboPct: 0,
    ripostePct: 0,
    damagePct: 100,
  },
  {
    rivalName: "counter",
    rangeM: 1.05,
    aimLockShare: 0.85,
    dodgePct: 25,
    heavyPct: 0,
    title: "The Counter",
    lesson: "Her guard follows your blade. Feint, then cut.",
    lookName: "counter",
    guardNames: ["right", "left", "high", "low"],
    reactionSec: 0.24,
    guardHoldSec: [1, 1.5],
    attackNames: ["from_left", "from_right"],
    attackGapSec: [3, 4.2],
    windupSec: 0.55,
    strikeSec: 0.17,
    recoverSec: 0.6,
    comboPct: 0,
    ripostePct: 100,
    damagePct: 100,
  },
  {
    rivalName: "champion",
    rangeM: 1.1,
    aimLockShare: 0.85,
    dodgePct: 30,
    heavyPct: 30,
    title: "The Champion",
    lesson: "Everything you've learned.",
    lookName: "champion",
    guardNames: ["right", "left", "high", "low", "mid"],
    reactionSec: 0.32,
    guardHoldSec: [1, 1.6],
    attackNames: ["from_right", "from_left", "overhead", "thrust"],
    attackGapSec: [1.3, 2],
    windupSec: 0.5,
    strikeSec: 0.17,
    recoverSec: 0.55,
    comboPct: 40,
    ripostePct: 50,
    damagePct: 100,
  },
];

/** How long a riposte's wind-up shows, seconds: short, but still there to see. */
const RIPOSTE_WINDUP_SEC = 0.26;
/** The gap a cut lunges to, metres between the two: within reach of any blade. */
const LUNGE_GAP_M = 0.84;
/** How far a rival hops back from a swing, metres, and for how long. */
const HOP_BACK_M = 0.42;
const HOP_BACK_DURATION_SEC = 0.55;
/** How fast a guard moves to a new one: a share of the way each second. */
const GUARD_MOVE_RATE_PER_SEC = 9;

/**
 * The practice partner of the warm-up yard: it holds its guard and never cuts, and never falls (healthPct), so a
 * player tries the sword and the sidestep on it before the first fight.
 */
export const PRACTICE_PARTNER = {
  ...RIVALS[0],
  rivalName: "practice_partner",
  title: "Practice partner",
  lesson: "Swing at it, then step aside.",
  guardNames: ["high", "mid", "low"],
  guardHoldSec: [2.5, 3.5],
  attackGapSec: [1e6, 1e6],
  healthPct: 1e6,
};

/**
 * A rival's mind. Each frame, update(deltaSec, sight) answers the stance it stands in, and wantedPlaceM and
 * isCharging say what it wants of the rules (fight.setIntent). sight is what it can see: { phaseName, isWinner,
 * isLoser, threatName, playerPlaceM, aimM, isPlayerSwinging } where threatName is where the player's blade is now
 * ("high", "low", "left", "right" or "mid", from the rival's side), playerPlaceM where the player stands, and aimM
 * [right, down] how far the player's chest is from straight ahead of the rival and from standing tall, in the
 * stances' metres. consumeWhiff() answers true once after a cut that met nothing: dodged, or out of reach. heard(event, myFighterIndex) tells it what
 * the fight said. random is a function answering 0 to 1, for a fight a test can repeat.
 */
export function createRival(rival, { random = Math.random } = {}) {
  const between = ([lowest, highest]) => lowest + random() * (highest - lowest);
  const pick = (names) => names[Math.floor(random() * names.length)];
  let stance = STANCES.guard_mid;
  let guardName = rival.guardNames[0];
  let guardForSec = between(rival.guardHoldSec);
  let waitForSec = between(rival.attackGapSec) + 1;
  /** "guard", "windup", "strike", "recover", "staggered" or "flinch". */
  let actName = "guard";
  let actSec = 0;
  let actDurationSec = 0;
  let attack = null;
  let isRiposteDue = false;
  /** Where the player's blade threatened, kept for as long as the rival takes to react. */
  const threats = [];
  let timeSec = 0;
  /** The gap it wants, where it aims, whether this cut is heavy, and what the last cut met. */
  let wantedPlaceM = rival.rangeM / 2;
  let aimM = [0, 0];
  /** Where a cut lunges to: chosen with the aim, then kept, so a player who steps back makes it fall short. */
  let lungePlaceM = 0;
  let isHeavy = false;
  let hasMet = false;
  let isWhiffed = false;
  let hopForSec = 0;
  let isSwingSeen = false;

  function start(nextActName, durationSec) {
    actName = nextActName;
    actSec = 0;
    actDurationSec = durationSec;
  }
  function startAttack(windupSec) {
    attack = ATTACKS[pick(rival.attackNames)];
    isHeavy = random() * 100 < rival.heavyPct && windupSec >= 0.45;
    hasMet = false;
    start("windup", windupSec);
  }
  /** A cut's stance moved to where it aims. */
  const aimed = (cutStance) => ({ ...cutStance, handM: [cutStance.handM[0] + aimM[0], cutStance.handM[1] - aimM[1], cutStance.handM[2]] });

  return {
    rival,
    get actName() {
      return actName;
    },
    /** How far the wind-up has gone, 0 to 1, while it winds up; else null. For a glint on the blade. */
    get windupShare() {
      return actName === "windup" ? actSec / actDurationSec : null;
    },
    /** The cut it winds up or swings now (a name of ATTACKS), or null. */
    get attackName() {
      return actName === "windup" || actName === "strike" ? Object.keys(ATTACKS).find((name) => ATTACKS[name] === attack) : null;
    },
    get wantedPlaceM() {
      return wantedPlaceM;
    },
    get isCharging() {
      return isHeavy && actName === "windup";
    },
    consumeWhiff() {
      const was = isWhiffed;
      isWhiffed = false;
      return was;
    },
    heard(event, myFighterIndex) {
      if (event.eventKind === "clash" || (event.eventKind === "hit" && event.byFighterIndex === myFighterIndex)) hasMet = true;
      if (event.eventKind === "clash" && event.parriedFighterIndex === myFighterIndex) start("staggered", event.isDisarm ? 1.6 : event.isPerfect ? 1.5 : event.isGuardBroken ? 0.6 : 0.85);
      if (event.eventKind === "clash" && event.parriedFighterIndex === 1 - myFighterIndex && random() * 100 < rival.ripostePct) isRiposteDue = true;
      if (event.eventKind === "hit" && event.fighterIndex === myFighterIndex) start("flinch", 0.45);
      if (event.eventKind === "round_started") {
        start("guard", 0);
        waitForSec = between(rival.attackGapSec) + 0.8;
      }
    },
    update(deltaSec, sight) {
      timeSec += deltaSec;
      actSec += deltaSec;
      threats.push({ atSec: timeSec, threatName: sight.threatName });
      // Footwork: keep its range, lunge in with a cut, hop back from a swing it chose to dodge.
      hopForSec = Math.max(0, hopForSec - deltaSec);
      if (sight.isPlayerSwinging && !isSwingSeen && actName === "guard" && random() * 100 < rival.dodgePct) hopForSec = HOP_BACK_DURATION_SEC;
      isSwingSeen = sight.isPlayerSwinging;
      // It aims where the player is until aimLockShare of the wind-up, then the cut goes there.
      const playerPlaceM = sight.playerPlaceM ?? rival.rangeM / 2;
      if (actName !== "strike" && (actName !== "windup" || actSec / actDurationSec < rival.aimLockShare)) {
        aimM = sight.aimM ?? [0, 0];
        lungePlaceM = LUNGE_GAP_M - playerPlaceM;
      }
      if (actName === "windup" || actName === "strike") wantedPlaceM = lungePlaceM;
      else wantedPlaceM = rival.rangeM + Math.sin(timeSec * 0.9) * 0.05 + (hopForSec > 0 ? HOP_BACK_M : 0) - playerPlaceM;
      while (threats.length > 1 && timeSec - threats[1].atSec >= (rival.reactionSec ?? 0)) threats.shift();

      if (sight.isWinner) return (stance = mixStances(stance, STANCES.raised_win, 1 - Math.exp(-4 * deltaSec)));
      if (sight.isLoser) return (stance = mixStances(stance, STANCES.lowered, 1 - Math.exp(-4 * deltaSec)));

      if (actName === "staggered" || actName === "flinch") {
        const shareNumber = actSec / (actName === "staggered" ? 0.85 : 0.45);
        const away = STANCES[actName];
        if (shareNumber < 0.25) stance = mixStances(stance, away, smooth(shareNumber / 0.25));
        else stance = mixStances(away, STANCES.guard_mid, smooth((shareNumber - 0.25) / 0.75));
        if (shareNumber >= 1) {
          start("guard", 0);
          waitForSec = Math.max(waitForSec, 0.7);
        }
        return stance;
      }
      if (actName === "windup") {
        const windup = aimed(STANCES[attack.windupStanceName]);
        stance = mixStances(stance, windup, 1 - Math.exp(-10 * deltaSec));
        // The blade waits at the top, trembling a little, then goes.
        if (actSec >= actDurationSec) start("strike", rival.strikeSec);
        return stance;
      }
      if (actName === "strike") {
        const shareNumber = actSec / actDurationSec;
        const passing = aimed(STANCES[attack.passingStanceName]);
        stance = shareNumber < 0.5 ? mixStances(aimed(STANCES[attack.windupStanceName]), passing, smooth(shareNumber / 0.5)) : mixStances(passing, aimed(STANCES[attack.endStanceName]), smooth((shareNumber - 0.5) / 0.5));
        if (shareNumber >= 1) {
          if (!hasMet) isWhiffed = true;
          isHeavy = false;
          if (random() * 100 < rival.comboPct) startAttack(rival.windupSec * 0.6);
          else start("recover", rival.recoverSec);
        }
        return stance;
      }
      if (actName === "recover") {
        const shareNumber = actSec / actDurationSec;
        stance = shareNumber < 0.4 ? mixStances(stance, STANCES.recover, smooth(shareNumber / 0.4)) : mixStances(STANCES.recover, STANCES[`guard_${guardName}`], smooth((shareNumber - 0.4) / 0.6));
        if (shareNumber >= 1) {
          start("guard", 0);
          waitForSec = between(rival.attackGapSec);
        }
        return stance;
      }

      // On guard. A reacting rival covers where the blade threatens (as it was reactionSec ago); any other changes now and then.
      if (sight.phaseName !== "fighting") {
        waitForSec = Math.max(waitForSec, between(rival.attackGapSec) * 0.6);
      } else if (isRiposteDue) {
        isRiposteDue = false;
        startAttack(RIPOSTE_WINDUP_SEC);
        return stance;
      } else {
        waitForSec -= deltaSec;
        if (waitForSec <= 0) {
          startAttack(rival.windupSec);
          return stance;
        }
      }
      if (rival.reactionSec !== null) {
        const seen = threats[0]?.threatName ?? "mid";
        if (rival.guardNames.includes(seen)) guardName = seen;
      } else {
        guardForSec -= deltaSec;
        if (guardForSec <= 0) {
          guardName = pick(rival.guardNames);
          guardForSec = between(rival.guardHoldSec);
        }
      }
      const guard = STANCES[`guard_${guardName}`];
      // Breathing: the guard drifts a little, so a rival standing still still looks alive.
      const drift = { ...guard, handM: [guard.handM[0] + Math.sin(timeSec * 1.7) * 0.015, guard.handM[1] + Math.sin(timeSec * 2.3) * 0.02, guard.handM[2]] };
      stance = mixStances(stance, drift, 1 - Math.exp(-GUARD_MOVE_RATE_PER_SEC * deltaSec));
      return stance;
    },
  };
}
