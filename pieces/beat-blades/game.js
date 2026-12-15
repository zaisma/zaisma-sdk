// The rules of a song, apart from how it looks: targets come on the song's beat (charts/<song>.json, made by
// map-song.mjs), each for one blade and one way of cutting. A blade cuts a target when its swing crosses it fast
// enough near the moment it's due: anywhere along a sword held in front of the camera, where the sword and the target
// overlap on the screen as they're drawn, or a phone's or the mouse's point where the eyes see the target; a cut the right way scores fully, more the closer to the beat and the cleaner the
// line, times the combo's multiplier; a cut the wrong way breaks the target but the combo too; a target let past is a
// miss. A stab target is met by driving the blade straight at the screen through it; a blade that can't stab (a phone,
// the mouse, a finger) cuts it any way. Health rises with cuts and falls with misses: at nothing, the song is lost.

/** Every number the rules use. */
export const RULES = {
  /** Where targets are cut: a plane this far in front of the player, metres; and how a chart's x and y (each -1 to 1) land on it. */
  cutPlaneDistanceM: 1.5,
  halfWidthM: 1.1,
  middleHeightM: 1.42,
  halfHeightM: 0.72,
  /** A target's reach on the plane: a swing within this of its middle cuts it. */
  targetRadiusM: 0.22,
  /** On easy a swing cuts this much farther from a target's middle. */
  easyRadiusShare: 1.35,
  /**
   * How early and late a cut still counts around the target's moment, seconds: a swing is judged against where the
   * target looks from the eyes at that moment (seenPlaceOf), so a target coming or a target going past is cut where it's
   * seen; one closer to the eyes than nearestSeenM is past cutting.
   */
  earlySec: 0.45,
  lateSec: 0.4,
  nearestSeenM: 0.4,
  /** A swing the wrong way breaks a target only this near its moment: earlier, it passes by (a far-off target crossed on the way to another). */
  wrongWayWithinSec: 0.15,
  /** The player's eyes, where the screen sees from: metres, x right, y up, z from the plane toward the player. */
  eyeM: { x: 0, y: 1.62, z: 0.15 },
  /**
   * How long after a move a hand in front of the camera reaches the game: the webcam's own delay, the tracker and the
   * steadying, until Zaisma says this device's own (main.js's cameraLagSec). Its swings are judged at the moment they
   * were made, so a player cuts on the beat, not ahead of it.
   */
  cameraLateSec: 0.12,
  /**
   * A sword held in front of the camera: its hilt this far in front of the eyes, where the hand shows, and this long.
   * It's judged at swordEdgePointCount places along it, close enough that no target slips between two.
   */
  swordHiltDepthM: 1,
  swordLengthM: 0.9,
  swordEdgePointCount: 10,
  /**
   * A sword being swung cuts with its whole length: what counts is that its fastest place (its tip, as it shows) moves
   * at least minimumSwingMPerSec. A target is cut where the sword's drawn line passes over its drawn shape, with
   * swordWidthM of the blade's own width; on easy the shape counts easyRadiusShare bigger.
   */
  swordWidthM: 0.04,
  /** How fast the part of a blade that crosses a target must move to cut it; at heavySwingMPerSec a cut hits as hard as it can. */
  minimumSwingMPerSec: 1.2,
  heavySwingMPerSec: 6,
  /**
   * A stab: a hand driven at least stabForwardM toward the screen within stabWindowSec, stabStraightShare times further
   * forward than sideways (a sweeping arm moves in depth too); its tip within stabRadiusM of the target. The camera's
   * players stab about 35 cm in a fifth of a second (motion/recording-kit's depth_stabs shots).
   */
  stabForwardM: 0.25,
  stabWindowSec: 0.25,
  stabStraightShare: 1.5,
  stabRadiusM: 0.32,
  /** A stab driven this fast, metres a second toward the screen, hits as hard as it can. */
  heavyStabMPerSec: 2.2,
  /** How far off the target's way a swing may be and still count as the right way. */
  rightWayDeg: 65,
  /** Points: a cut's most, before the multiplier. */
  cutPoints: 115,
  /** The combo's multiplier goes up a step every this many cuts: 1, 2, 4, 8. */
  comboStepCount: 8,
  maximumMultiplier: 8,
  /** Health, 0 to 100. */
  startHealth: 60,
  cutHealth: 2,
  missHealth: 9,
  wrongWayHealth: 6,
};

/** The way each cut goes on the plane, as a unit direction (x right, y up). */
export const CUT_DIRECTIONS = {
  up: { x: 0, y: 1 },
  down: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up_left: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  up_right: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  down_left: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  down_right: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
};

/** Whether a swing's hand was driven at the screen as a stab (see RULES.stabForwardM): its thrust is { forwardM, sideM } or null. */
export function isStabOf(swing) {
  const thrust = swing.thrust;
  return Boolean(thrust) && thrust.forwardM >= RULES.stabForwardM && thrust.forwardM > RULES.stabStraightShare * thrust.sideM;
}

/** Where a chart's target sits on the cut plane, metres: { x, y }. */
export function placeOnPlane(note) {
  return { x: note.x * RULES.halfWidthM, y: RULES.middleHeightM + note.y * RULES.halfHeightM };
}

/** How long a target is in sight before its moment, and how fast it comes, metres a second: slower the easier the song. */
export const APPROACH_BY_DIFFICULTY = { easy: { sec: 2.6, mPerSec: 8 }, normal: { sec: 2.3, mPerSec: 11 }, hard: { sec: 2, mPerSec: 15 } };
/** How far a far-off target is drawn in toward the tunnel's middle, as a share of its place, as it first comes. */
const FAR_SPREAD_SHARE_NUMBER = 0.4;

/**
 * Where a target is songSec into the song, metres ({ x, y, z, share }: z from the plane toward the player, share of its
 * approach still to come): it comes down the tunnel from its middle out to its place, at its difficulty's speed, and
 * is on the cut plane at its moment.
 */
export function targetPlaceAt(note, songSec, difficulty) {
  const approach = APPROACH_BY_DIFFICULTY[difficulty] ?? APPROACH_BY_DIFFICULTY.normal;
  const leftSec = note.time_sec - songSec;
  const approachShareNumber = Math.max(0, leftSec / approach.sec);
  const spreadShareNumber = 1 - approachShareNumber ** 2 * FAR_SPREAD_SHARE_NUMBER;
  // Past its moment it doesn't fly on at the player: it slows to hang just past the plane for HOLD_SEC (a camera's
  // sword shows a little after the hand moves, and still finds it there), then falls away past them.
  let pastM = 0;
  if (leftSec < 0) {
    const pastSec = -leftSec;
    const settleSec = HOLD_PAST_PLANE_M / approach.mPerSec;
    pastM = HOLD_PAST_PLANE_M * (1 - Math.exp(-pastSec / settleSec)) + 0.5 * LEAVE_M_PER_SEC_PER_SEC * Math.max(0, pastSec - HOLD_SEC) ** 2;
  }
  return { x: note.place.x * spreadShareNumber, y: RULES.middleHeightM + (note.place.y - RULES.middleHeightM) * spreadShareNumber, z: -RULES.cutPlaneDistanceM - Math.max(0, leftSec) * approach.mPerSec + pastM, share: approachShareNumber };
}
/** How long a target hangs past the plane after its moment, how far past it, and how fast it then falls away toward the player. */
const HOLD_SEC = 0.35;
const HOLD_PAST_PLANE_M = 0.3;
const LEAVE_M_PER_SEC_PER_SEC = 80;

/**
 * A sword held in front of the camera: hiltSeen is where its hilt shows (a point on the cut plane, as the eyes see it),
 * way a unit direction it points ({ x, y, z }, z toward the player, so a blade pointing at the screen has a negative z),
 * and pushM how far a stab drives the hilt in. Answers { hilt, tip, way, edge }: the hilt and tip in the room, metres,
 * and the edge, swordEdgePointCount places along it as the eyes see them on the plane, hilt first.
 */
export function swordOf(hiltSeen, way, pushM = 0) {
  // Answers points too: the edge's places in the room, hilt first, where the cut is judged.
  const eye = RULES.eyeM;
  const depthM = RULES.swordHiltDepthM + pushM;
  const depthShareNumber = depthM / (eye.z + RULES.cutPlaneDistanceM);
  const hilt = { x: eye.x + (hiltSeen.x - eye.x) * depthShareNumber, y: eye.y + (hiltSeen.y - eye.y) * depthShareNumber, z: eye.z - depthM };
  const tip = { x: hilt.x + way.x * RULES.swordLengthM, y: hilt.y + way.y * RULES.swordLengthM, z: hilt.z + way.z * RULES.swordLengthM };
  const edge = [];
  const points = [];
  for (let i = 0; i < RULES.swordEdgePointCount; i += 1) {
    const alongShareNumber = i / (RULES.swordEdgePointCount - 1);
    const point = { x: hilt.x + (tip.x - hilt.x) * alongShareNumber, y: hilt.y + (tip.y - hilt.y) * alongShareNumber, z: hilt.z + (tip.z - hilt.z) * alongShareNumber };
    points.push(point);
    edge.push(seenPlaceOf(point) ?? { x: point.x, y: point.y });
  }
  return { hilt, tip, way, edge, points };
}

/** How much bigger than its own size a target is drawn far off, so its mark reads early, settling to its own size within a sword's reach. */
const FAR_GROW_SHARE_NUMBER = 1.6;
const OWN_SIZE_WITHIN_M = 1;
/** How big a target is drawn, songSec into the song, as a share of its own size (stage.js draws it so). */
export function targetSizeShareAt(note, songSec, difficulty) {
  const approach = APPROACH_BY_DIFFICULTY[difficulty] ?? APPROACH_BY_DIFFICULTY.normal;
  const outM = (note.time_sec - songSec) * approach.mPerSec;
  const farShareNumber = Math.max(0, (outM - OWN_SIZE_WITHIN_M) / (approach.sec * approach.mPerSec - OWN_SIZE_WITHIN_M));
  const nearShareNumber = Math.max(0, 1 - Math.abs(note.time_sec - songSec) / 0.5);
  return (1 + FAR_GROW_SHARE_NUMBER * Math.sqrt(farShareNumber)) * (1 + nearShareNumber * 0.08);
}

/** Where a place looks from the eyes, carried along their line onto the cut plane: { x, y }, or null for one too close to the eyes to cut. */
export function seenPlaceOf(place) {
  const eye = RULES.eyeM;
  if (place.z > eye.z - RULES.nearestSeenM) return null;
  const stretchNumber = (-RULES.cutPlaneDistanceM - eye.z) / (place.z - eye.z);
  return { x: eye.x + (place.x - eye.x) * stretchNumber, y: eye.y + (place.y - eye.y) * stretchNumber };
}

/**
 * The music at a moment of a chart: { beatIndex, beatShare (0 to 1 through the beat), energyLevel, isDrop, dropShare
 * (1 as a drop lands, to 0 two bars on), buildShare (0 to 1 over the four bars before a drop), beatSec }.
 */
export function musicAt(chart, songSec) {
  const beatSec = 60 / chart.beats_per_min;
  const elapsedBeatCount = (songSec - chart.first_beat_sec) / beatSec;
  const beatIndex = Math.floor(elapsedBeatCount);
  let section = chart.sections[0];
  for (const each of chart.sections) if (each.start_sec <= songSec) section = each;
  // A drop lights up for two bars after it lands.
  const sinceSectionSec = songSec - section.start_sec;
  const dropShareNumber = section.is_drop ? Math.max(0, 1 - sinceSectionSec / (beatSec * 8)) : 0;
  const nextDrop = chart.sections.find((each) => each.is_drop && each.start_sec > songSec);
  const buildSec = beatSec * 16;
  const buildShareNumber = nextDrop ? Math.max(0, 1 - (nextDrop.start_sec - songSec) / buildSec) : 0;
  return { beatIndex, beatShare: elapsedBeatCount - beatIndex, energyLevel: section.energy_level, isDrop: section.is_drop, dropShare: dropShareNumber, buildShare: buildShareNumber, beatSec };
}

/**
 * One song played: createRun({ chart, difficulty, isOneBlade }) answers { notes, step(songSec, swings), takeEvents(),
 * score, combo, multiplier, health, cutCount, missCount, bestCombo, isLost, isDone }. notes are the chart's, each with
 * index, status ("coming", "cut", "broken", "missed") and its place on the plane. A swing is one blade's move this
 * frame: { hand, fromEdge, toEdge, isSword, durationSec, thrust, lateSec }, the places along it as they show on the cut
 * plane from last frame to this (a sword's whole length, judged against the targets as drawn; a point's one tip), and for a
 * hand the camera sees, how far it was driven toward the screen and sideways over the last RULES.stabWindowSec
 * ({ forwardM, sideM }; null for a phone, the mouse or a finger, which can't stab), and how long ago it was made
 * (RULES.cameraLateSec for the camera, 0 or left out otherwise): it's judged at that moment. With isOneBlade (a mouse,
 * one finger) any blade cuts any target; run.judgeLateSec is the latest any blade's swings arrive, so a target waits for them.
 */
export function createRun({ chart, difficulty = "normal", isOneBlade = false }) {
  const notes = chart.notes_by_difficulty[difficulty].map((note, index) => ({ ...note, index, status: "coming", place: placeOnPlane(note) }));
  const events = [];
  const run = {
    notes,
    /** One blade cuts every target; it changes mid-song as a phone joins or leaves. */
    isOneBlade,
    /** The latest any blade's swings arrive (RULES.cameraLateSec while the camera holds one): a target is let past only after it. */
    judgeLateSec: 0,
    /** Easy: any way through cuts; the targets show a round mark, not an arrow. */
    isAnyWay: difficulty === "easy",
    /** "easy", "normal" or "hard": the targets come slower the easier it is (stage.js). */
    difficulty,
    score: 0,
    combo: 0,
    bestCombo: 0,
    multiplier: 1,
    health: RULES.startHealth,
    cutCount: 0,
    /** Each blade's own share, for two players: cuts and points by hand. */
    cutCountByHand: { left: 0, right: 0 },
    scoreByHand: { left: 0, right: 0 },
    wrongWayCount: 0,
    missCount: 0,
    isLost: false,
    isDone: false,
    durationSec: chart.duration_sec,
    step,
    takeEvents: () => events.splice(0),
  };
  let firstComingIndex = 0;
  /** Where a target shows on the plane now and how big, as stage.js draws it (run.targetSizeM, set by the stage): { x, y, radiusM }, or null once it's past the eyes. */
  function drawnTargetAt(note, atSec) {
    const place = targetPlaceAt(note, atSec, difficulty);
    const seen = seenPlaceOf(place);
    if (!seen) return null;
    const sizeM = (run.targetSizeM ?? RULES.targetRadiusM) * targetSizeShareAt(note, atSec, difficulty);
    return { x: seen.x, y: seen.y, radiusM: (sizeM * (RULES.eyeM.z + RULES.cutPlaneDistanceM)) / (RULES.eyeM.z - place.z) };
  }
  const radiusM = RULES.targetRadiusM * (difficulty === "easy" ? RULES.easyRadiusShare : 1);

  function multiplierFor(combo) {
    let multiplierNumber = 1;
    let left = combo;
    while (multiplierNumber < RULES.maximumMultiplier && left >= RULES.comboStepCount * multiplierNumber) {
      left -= RULES.comboStepCount * multiplierNumber;
      multiplierNumber *= 2;
    }
    return multiplierNumber;
  }
  function changeHealth(amount) {
    run.health = Math.max(0, Math.min(100, run.health + amount));
    if (run.health === 0 && !run.isLost) {
      run.isLost = true;
      events.push({ kind: "lost" });
    }
  }
  function breakCombo() {
    if (run.combo >= 4) events.push({ kind: "combo_broken", combo: run.combo });
    run.combo = 0;
    run.multiplier = 1;
  }

  function scoreCut(note, index, hand, { timingShare, lineShare, centerShare, impactShare, swingDirection, sideSign, isStab }) {
    const pointCount = Math.round(RULES.cutPoints * (0.55 + 0.25 * timingShare + 0.2 * lineShare));
    run.combo += 1;
    run.bestCombo = Math.max(run.bestCombo, run.combo);
    const multiplierNumber = multiplierFor(run.combo);
    if (multiplierNumber > run.multiplier) events.push({ kind: "multiplier_up", multiplier: multiplierNumber });
    run.multiplier = multiplierNumber;
    run.score += pointCount * multiplierNumber;
    run.cutCount += 1;
    const scoringHand = run.isOneBlade ? note.hand : hand;
    run.cutCountByHand[scoringHand] += 1;
    run.scoreByHand[scoringHand] += pointCount * multiplierNumber;
    note.status = "cut";
    changeHealth(RULES.cutHealth);
    events.push({ kind: "cut", noteIndex: index, hand, points: pointCount * multiplierNumber, isPerfect: timingShare > 0.6 && lineShare > 0.55 && centerShare > 0.35, swingDirection, impactShare, centerShare, sideSign, multiplier: multiplierNumber, isStab });
  }
  /** Whether a note is due near songSec and this hand's blade may cut it. */
  const isOpenTo = (note, songSec, hand) => note.status === "coming" && note.time_sec >= songSec - RULES.lateSec && (run.isOneBlade || note.hand === hand);

  function step(songSec, swings) {
    if (run.isLost || run.isDone) return;
    // Targets let past.
    while (firstComingIndex < notes.length && notes[firstComingIndex].status !== "coming") firstComingIndex += 1;
    for (let index = firstComingIndex; index < notes.length && notes[index].time_sec < songSec - RULES.lateSec - run.judgeLateSec; index += 1) {
      const note = notes[index];
      if (note.status !== "coming") continue;
      note.status = "missed";
      run.missCount += 1;
      breakCombo();
      changeHealth(-RULES.missHealth);
      events.push({ kind: "miss", noteIndex: index });
    }
    // Stabs into stab targets: the tip where the hand was driven.
    for (const swing of swings) {
      if (!isStabOf(swing)) continue;
      const madeSec = songSec - (swing.lateSec ?? 0);
      for (let index = firstComingIndex; index < notes.length && notes[index].time_sec <= madeSec + RULES.earlySec; index += 1) {
        const note = notes[index];
        if (note.cut_direction !== "stab" || !isOpenTo(note, madeSec, swing.hand)) continue;
        // A sword where it shows over the target as it's drawn now; a point where the eyes saw the target as the hand moved.
        const isSword = Boolean(swing.isSword);
        const seen = isSword ? drawnTargetAt(note, songSec) : seenPlaceOf(targetPlaceAt(note, madeSec, difficulty));
        if (!seen) continue;
        const reachM = isSword ? seen.radiusM + RULES.swordWidthM : RULES.stabRadiusM;
        const distanceM = Math.min(...swing.toEdge.map((point) => Math.hypot(seen.x - point.x, seen.y - point.y)));
        if (distanceM > reachM) continue;
        const { forwardM, sideM } = swing.thrust;
        const slowestMPerSec = RULES.stabForwardM / RULES.stabWindowSec;
        scoreCut(note, index, swing.hand, {
          timingShare: 1 - Math.min(1, Math.abs(madeSec - note.time_sec) / RULES.earlySec),
          lineShare: 1 - Math.min(1, sideM / forwardM),
          centerShare: 1 - distanceM / reachM,
          impactShare: Math.max(0, Math.min(1, (forwardM / RULES.stabWindowSec - slowestMPerSec) / (RULES.heavyStabMPerSec - slowestMPerSec))),
          swingDirection: { x: 0, y: 1 },
          sideSign: 1,
          isStab: true,
        });
      }
    }
    // Swings across targets.
    for (const swing of swings) {
      if (!swing.durationSec) continue;
      const isSword = Boolean(swing.isSword);
      // A sword is judged against what's on the screen now, the sword and the targets both as drawn; a point at the
      // moment its hand moved.
      const madeSec = isSword ? songSec : songSec - (swing.lateSec ?? 0);
      // A sword swung fast enough at its fastest place cuts with its whole length.
      const swordSpeedMPerSec = isSword ? Math.max(...swing.toEdge.map((to, index) => Math.hypot(to.x - swing.fromEdge[index].x, to.y - swing.fromEdge[index].y))) / swing.durationSec : 0;
      if (isSword && swordSpeedMPerSec < RULES.minimumSwingMPerSec) continue;
      for (let index = firstComingIndex; index < notes.length && notes[index].time_sec <= madeSec + RULES.earlySec; index += 1) {
        const note = notes[index];
        if (!isOpenTo(note, madeSec, swing.hand)) continue;
        // A blade that can stab passes a stab target by; one that can't (or on easy) cuts it any way.
        const isStabTarget = note.cut_direction === "stab";
        if (isStabTarget && swing.thrust && !run.isAnyWay) continue;
        const target = isSword ? drawnTargetAt(note, songSec) : seenPlaceOf(targetPlaceAt(note, madeSec, difficulty));
        if (!target) continue;
        const reachM = isSword ? target.radiusM * (difficulty === "easy" ? RULES.easyRadiusShare : 1) + RULES.swordWidthM : radiusM;
        // The place along the blade whose path ran nearest the target, as they show on the screen; a point's own path.
        let nearest = null;
        for (const [pointIndex, from] of swing.fromEdge.entries()) {
          const to = swing.toEdge[pointIndex];
          const pointLengthM = Math.hypot(to.x - from.x, to.y - from.y);
          if (pointLengthM < 1e-4 || (!isSword && pointLengthM / swing.durationSec < RULES.minimumSwingMPerSec)) continue;
          const pointDistanceM = distanceToSegment(target, from, to);
          if (!nearest || pointDistanceM < nearest.distanceM) nearest = { from, to, distanceM: pointDistanceM, speedMPerSec: isSword ? swordSpeedMPerSec : pointLengthM / swing.durationSec };
        }
        // A sword's line now crossing the target counts too, however its places moved.
        if (isSword && (!nearest || nearest.distanceM > reachM)) {
          for (const [pointIndex, to] of swing.toEdge.slice(1).entries()) {
            const lineDistanceM = distanceToSegment(target, swing.toEdge[pointIndex], to);
            if (lineDistanceM <= reachM) {
              const from = swing.fromEdge[pointIndex + 1];
              if (Math.hypot(to.x - from.x, to.y - from.y) >= 1e-4) nearest = { from, to, distanceM: lineDistanceM, speedMPerSec: swordSpeedMPerSec };
              break;
            }
          }
        }
        if (!nearest || nearest.distanceM > reachM) continue;
        const { from, distanceM } = nearest;
        const gapX = nearest.to.x - from.x;
        const gapY = nearest.to.y - from.y;
        const lengthM = Math.hypot(gapX, gapY);
        const isAnyWay = run.isAnyWay || isStabTarget;
        const way = CUT_DIRECTIONS[note.cut_direction] ?? { x: gapX / lengthM, y: gapY / lengthM };
        const alignmentNumber = (gapX * way.x + gapY * way.y) / lengthM;
        const offDeg = (Math.acos(Math.max(-1, Math.min(1, alignmentNumber))) * 180) / Math.PI;
        if (!isAnyWay && offDeg > RULES.rightWayDeg) {
          if (Math.abs(madeSec - note.time_sec) > RULES.wrongWayWithinSec) continue;
          note.status = "broken";
          run.wrongWayCount += 1;
          breakCombo();
          changeHealth(-RULES.wrongWayHealth);
          events.push({ kind: "wrong_way", noteIndex: index, hand: swing.hand, swingDirection: { x: gapX / lengthM, y: gapY / lengthM }, impactShare: impactShareOf(nearest.speedMPerSec) });
          continue;
        }
        // How near the middle the line ran (1 dead centre), and which side of the middle it passed: the far side's half is the bigger.
        scoreCut(note, index, swing.hand, {
          timingShare: 1 - Math.min(1, Math.abs(madeSec - note.time_sec) / RULES.earlySec),
          lineShare: isAnyWay ? 1 : 1 - offDeg / RULES.rightWayDeg,
          centerShare: Math.max(0, 1 - distanceM / reachM),
          impactShare: impactShareOf(nearest.speedMPerSec),
          swingDirection: { x: gapX / lengthM, y: gapY / lengthM },
          sideSign: Math.sign((target.x - from.x) * gapY - (target.y - from.y) * gapX) || 1,
          isStab: false,
        });
      }
    }
    if (songSec >= chart.duration_sec - 0.5 && notes.every((note) => note.status !== "coming")) {
      run.isDone = true;
      events.push({ kind: "done" });
    }
  }
  return run;
}

/** The rank a finished song earns by how many of its targets were cut: S, A, B, C or D. */
export function rankOf(run) {
  const cutShareNumber = run.notes.length ? run.cutCount / run.notes.length : 0;
  return cutShareNumber >= 0.95 ? "S" : cutShareNumber >= 0.85 ? "A" : cutShareNumber >= 0.7 ? "B" : cutShareNumber >= 0.5 ? "C" : "D";
}

/** How hard a swing hits, 0 (just fast enough) to 1 (as hard as counts), from its speed. */
export function impactShareOf(speedMPerSec) {
  return Math.max(0, Math.min(1, (speedMPerSec - RULES.minimumSwingMPerSec) / (RULES.heavySwingMPerSec - RULES.minimumSwingMPerSec)));
}

/** How far a point is from a swing's path, metres: on the plane, or in the room where all three have a z. */
export function distanceToSegment(point, from, to) {
  const gapZ = (to.z ?? 0) - (from.z ?? 0);
  const pointGapZ = (point.z ?? 0) - (from.z ?? 0);
  const gapX = to.x - from.x;
  const gapY = to.y - from.y;
  const lengthSquaredNumber = gapX * gapX + gapY * gapY + gapZ * gapZ;
  const alongShareNumber = lengthSquaredNumber ? Math.max(0, Math.min(1, ((point.x - from.x) * gapX + (point.y - from.y) * gapY + pointGapZ * gapZ) / lengthSquaredNumber)) : 0;
  return Math.hypot(point.x - (from.x + alongShareNumber * gapX), point.y - (from.y + alongShareNumber * gapY), pointGapZ - alongShareNumber * gapZ);
}
