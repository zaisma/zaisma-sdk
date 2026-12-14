// The rules of a song, apart from how it looks: targets come on the song's beat (charts/<song>.json, made by
// map-song.mjs), each for one blade and one way of cutting. A blade cuts a target when its swing crosses it fast
// enough, near the moment it's due; a cut the right way scores fully, more the closer to the beat and the cleaner the
// line, times the combo's multiplier; a cut the wrong way breaks the target but the combo too; a target let past is a
// miss. Health rises with cuts and falls with misses: at nothing, the song is lost.

/** Every number the rules use. */
export const RULES = {
  /** Where targets are cut: a plane this far in front of the player, metres; and how a chart's x and y (each -1 to 1) land on it. */
  cutPlaneDistanceM: 1.5,
  halfWidthM: 0.85,
  middleHeightM: 1.42,
  halfHeightM: 0.55,
  /** A target's reach on the plane: a swing within this of its middle cuts it. */
  targetRadiusM: 0.26,
  /** How early and late a cut still counts around the target's moment, seconds: wide, since a phone's swing reaches the screen a little late. */
  earlySec: 0.24,
  lateSec: 0.2,
  /** How fast a blade's tip must cross a target to cut it; at heavySwingMPerSec a cut hits as hard as it can. */
  minimumSwingMPerSec: 1.8,
  heavySwingMPerSec: 9,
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

/** Where a chart's target sits on the cut plane, metres: { x, y }. */
export function placeOnPlane(note) {
  return { x: note.x * RULES.halfWidthM, y: RULES.middleHeightM + note.y * RULES.halfHeightM };
}

/**
 * The music at a moment of a chart: { beatIndex, beatShare (0 to 1 through the beat), energyLevel, isDrop, dropShare
 * (1 as a drop lands, to 0 two bars on), buildShare (0 to 1 over the four bars before a drop), beatSec }.
 */
export function musicAt(chart, songSec) {
  const beatSec = 60 / chart.beats_per_min;
  const beats = (songSec - chart.first_beat_sec) / beatSec;
  const beatIndex = Math.floor(beats);
  let section = chart.sections[0];
  for (const each of chart.sections) if (each.start_sec <= songSec) section = each;
  // A drop lights up for two bars after it lands.
  const sinceSectionSec = songSec - section.start_sec;
  const dropShare = section.is_drop ? Math.max(0, 1 - sinceSectionSec / (beatSec * 8)) : 0;
  const nextDrop = chart.sections.find((each) => each.is_drop && each.start_sec > songSec);
  const buildSec = beatSec * 16;
  const buildShare = nextDrop ? Math.max(0, 1 - (nextDrop.start_sec - songSec) / buildSec) : 0;
  return { beatIndex, beatShare: beats - beatIndex, energyLevel: section.energy_level, isDrop: section.is_drop, dropShare, buildShare, beatSec };
}

/**
 * One song played: createRun({ chart, difficulty, isOneBlade }) answers { notes, step(songSec, swings), takeEvents(),
 * score, combo, multiplier, health, cutCount, missCount, bestCombo, isLost, isDone }. notes are the chart's, each with
 * index, status ("coming", "cut", "broken", "missed") and its place on the plane. A swing is one blade's move this
 * frame: { hand, from: { x, y }, to: { x, y }, durationSec }, its tip's path across the cut plane. With isOneBlade (a
 * mouse, one finger) any blade cuts any target.
 */
export function createRun({ chart, difficulty = "normal", isOneBlade = false }) {
  const notes = chart.notes_by_difficulty[difficulty].map((note, index) => ({ ...note, index, status: "coming", place: placeOnPlane(note) }));
  const events = [];
  const run = {
    notes,
    /** One blade cuts every target; it changes mid-song as a phone joins or leaves. */
    isOneBlade,
    /** Easy: any way through cuts; the targets show a round mark, not an arrow. */
    isAnyWay: difficulty === "easy",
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

  function multiplierFor(combo) {
    let multiplier = 1;
    let left = combo;
    while (multiplier < RULES.maximumMultiplier && left >= RULES.comboStepCount * multiplier) {
      left -= RULES.comboStepCount * multiplier;
      multiplier *= 2;
    }
    return multiplier;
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

  function step(songSec, swings) {
    if (run.isLost || run.isDone) return;
    // Targets let past.
    while (firstComingIndex < notes.length && notes[firstComingIndex].status !== "coming") firstComingIndex += 1;
    for (let index = firstComingIndex; index < notes.length && notes[index].time_sec < songSec - RULES.lateSec; index += 1) {
      const note = notes[index];
      if (note.status !== "coming") continue;
      note.status = "missed";
      run.missCount += 1;
      breakCombo();
      changeHealth(-RULES.missHealth);
      events.push({ kind: "miss", noteIndex: index });
    }
    // Swings across targets.
    for (const swing of swings) {
      const dx = swing.to.x - swing.from.x;
      const dy = swing.to.y - swing.from.y;
      const lengthM = Math.hypot(dx, dy);
      if (!swing.durationSec || lengthM / swing.durationSec < RULES.minimumSwingMPerSec) continue;
      for (let index = firstComingIndex; index < notes.length && notes[index].time_sec <= songSec + RULES.earlySec; index += 1) {
        const note = notes[index];
        if (note.status !== "coming" || note.time_sec < songSec - RULES.lateSec) continue;
        if (!run.isOneBlade && note.hand !== swing.hand) continue;
        const distanceM = distanceToSegment(note.place, swing.from, swing.to);
        if (distanceM > RULES.targetRadiusM) continue;
        const way = CUT_DIRECTIONS[note.cut_direction];
        const alignment = (dx * way.x + dy * way.y) / lengthM;
        const offDeg = (Math.acos(Math.max(-1, Math.min(1, alignment))) * 180) / Math.PI;
        if (!run.isAnyWay && offDeg > RULES.rightWayDeg) {
          note.status = "broken";
          run.wrongWayCount += 1;
          breakCombo();
          changeHealth(-RULES.wrongWayHealth);
          events.push({ kind: "wrong_way", noteIndex: index, hand: swing.hand, swingDirection: { x: dx / lengthM, y: dy / lengthM }, impactShare: impactShareOf(lengthM / swing.durationSec) });
          continue;
        }
        const timingShare = 1 - Math.min(1, Math.abs(songSec - note.time_sec) / RULES.earlySec);
        const lineShare = run.isAnyWay ? 1 : 1 - offDeg / RULES.rightWayDeg;
        const points = Math.round(RULES.cutPoints * (0.55 + 0.25 * timingShare + 0.2 * lineShare));
        run.combo += 1;
        run.bestCombo = Math.max(run.bestCombo, run.combo);
        const multiplier = multiplierFor(run.combo);
        if (multiplier > run.multiplier) events.push({ kind: "multiplier_up", multiplier });
        run.multiplier = multiplier;
        run.score += points * multiplier;
        run.cutCount += 1;
        const scoringHand = run.isOneBlade ? note.hand : swing.hand;
        run.cutCountByHand[scoringHand] += 1;
        run.scoreByHand[scoringHand] += points * multiplier;
        // How near the middle the line ran (1 dead centre), and which side of the middle it passed: the far side's half is the bigger.
        const centerShare = 1 - distanceM / RULES.targetRadiusM;
        const sideSign = Math.sign((note.place.x - swing.from.x) * dy - (note.place.y - swing.from.y) * dx) || 1;
        note.status = "cut";
        changeHealth(RULES.cutHealth);
        events.push({ kind: "cut", noteIndex: index, hand: swing.hand, points: points * multiplier, isPerfect: timingShare > 0.6 && lineShare > 0.55 && centerShare > 0.35, swingDirection: { x: dx / lengthM, y: dy / lengthM }, impactShare: impactShareOf(lengthM / swing.durationSec), centerShare, sideSign, multiplier });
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
  const share = run.notes.length ? run.cutCount / run.notes.length : 0;
  return share >= 0.95 ? "S" : share >= 0.85 ? "A" : share >= 0.7 ? "B" : share >= 0.5 ? "C" : "D";
}

/** How hard a swing hits, 0 (just fast enough) to 1 (as hard as counts), from its speed. */
export function impactShareOf(speedMPerSec) {
  return Math.max(0, Math.min(1, (speedMPerSec - RULES.minimumSwingMPerSec) / (RULES.heavySwingMPerSec - RULES.minimumSwingMPerSec)));
}

/** How far a point is from a swing's path, metres. */
export function distanceToSegment(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const share = lengthSquared ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(point.x - (from.x + share * dx), point.y - (from.y + share * dy));
}
