// Time, in fixed steps. Whoever is the word on something counts its steps (ticks); everyone else reads those
// numbers off what arrives and never needs a shared clock: a stream clock says which step to draw now, a moment
// behind the newest, as little as arrival allows; a tick line says which step a player's own game is at, far
// enough ahead that its inputs reach whoever is in charge just before they're needed. A state ring keeps the last
// few values of something by the step they were true at.

/** Fixed steps a second the rooms take at most (a game server's ticksPerSec). */
export const MAXIMUM_TICKS_PER_SEC = 60;

/**
 * The last capacityCount values of something that changes, each a run of slotCount whole numbers kept with the
 * step it became true at and a small flags number. Only changes are kept, so the value at a step is the newest
 * one at or before it.
 */
export function createStateRing(slotCount, capacityCount) {
  const tickIndexes = new Int32Array(capacityCount);
  const flagNumbers = new Uint8Array(capacityCount);
  const slots = new Int32Array(capacityCount * slotCount);
  /** Where the oldest entry is, and how many there are. */
  let firstEntryIndex = 0;
  let entryCount = 0;
  const placeOf = (orderIndex) => (firstEntryIndex + orderIndex) % capacityCount;
  const ring = {
    slots,
    slotCount,
    get entryCount() {
      return entryCount;
    },
    /** Adds the value true from tickIndex on (replacing one already there at that step); an older step than the newest is refused. */
    push(tickIndex, fromSlots, fromFirstIndex, flagsNumber = 0) {
      let placeIndex;
      if (entryCount && tickIndexes[placeOf(entryCount - 1)] === tickIndex) placeIndex = placeOf(entryCount - 1);
      else if (entryCount && tickIndexes[placeOf(entryCount - 1)] > tickIndex) return -1;
      else {
        if (entryCount === capacityCount) {
          firstEntryIndex = (firstEntryIndex + 1) % capacityCount;
          entryCount -= 1;
        }
        placeIndex = placeOf(entryCount);
        entryCount += 1;
      }
      tickIndexes[placeIndex] = tickIndex;
      flagNumbers[placeIndex] = flagsNumber;
      const firstSlotIndex = placeIndex * slotCount;
      for (let offsetIndex = 0; offsetIndex < slotCount; offsetIndex += 1) slots[firstSlotIndex + offsetIndex] = fromSlots[fromFirstIndex + offsetIndex];
      return placeIndex;
    },
    /** The entry at exactly this step: where its slots start in ring.slots, or -1. */
    firstIndexAt(tickIndex) {
      for (let orderIndex = entryCount - 1; orderIndex >= 0; orderIndex -= 1) {
        const placeIndex = placeOf(orderIndex);
        if (tickIndexes[placeIndex] === tickIndex) return placeIndex * slotCount;
        if (tickIndexes[placeIndex] < tickIndex) return -1;
      }
      return -1;
    },
    /** The entry true at this step (the newest at or before it): its order from the oldest (0), or -1 when the ring starts later. */
    orderIndexAtOrBefore(tickIndex) {
      for (let orderIndex = entryCount - 1; orderIndex >= 0; orderIndex -= 1) if (tickIndexes[placeOf(orderIndex)] <= tickIndex) return orderIndex;
      return -1;
    },
    /** An entry by its order from the oldest: where its slots start, its step and its flags. */
    firstIndexOf: (orderIndex) => placeOf(orderIndex) * slotCount,
    tickIndexOf: (orderIndex) => tickIndexes[placeOf(orderIndex)],
    flagsNumberOf: (orderIndex) => flagNumbers[placeOf(orderIndex)],
    /** Forgets every entry after a step: what was guessed past it is about to be run again. */
    dropAfter(tickIndex) {
      while (entryCount && tickIndexes[placeOf(entryCount - 1)] > tickIndex) entryCount -= 1;
    },
    clear() {
      firstEntryIndex = 0;
      entryCount = 0;
    },
  };
  return ring;
}

/** How long a stream clock remembers arrivals. */
const ARRIVAL_WINDOW_MS = 2000;
/** The longest gap between snapshots that counts as their rhythm; a longer silence is a quiet spell (nothing changed), not a rhythm. */
const MAXIMUM_GAP_DURATION_SEC = 0.25;
/** Further than this from where it should be, the drawn moment jumps instead of easing. */
const SNAP_DURATION_SEC = 1;
/** A sender whose steps arrive this far from where the last ones did has started counting from somewhere else. */
const DISCONTINUITY_DURATION_SEC = 0.5;
/** Snapshots this close together came in a burst: what a connection that held them back lets go at once. */
const BURST_GAP_MS = 6;
/** Of the arrivals remembered, how late the latest of these few in a hundred may be and still not set how far behind to draw. */
const LATENESS_PERCENTILE_NUMBER = 0.9;
const INTERPOLATION_DELAY_MODES = ["adaptive", "fixed"];

/** A stream clock that follows the core's settings: minimumInterpolationDelayMs, maximumInterpolationDelayMs, interpolationDelayMode. */
export function createStreamClockFromSettings(ticksPerSec, settings) {
  const clock = createStreamClock({ ticksPerSec });
  clock.applySettings(settings);
  return clock;
}

/**
 * The clocks one place draws by, one per sender, shared by every kind: what a player sees of everyone a sender is the
 * word on is one moment, whichever kind each thing is. Answers clockFor(senderKey).
 */
export function createClockShelf(ticksPerSec, settings) {
  const clocks = new Map();
  settings.onChange(() => {
    for (const clock of clocks.values()) clock.applySettings(settings);
  });
  return (senderKey) => {
    if (!clocks.has(senderKey)) clocks.set(senderKey, createStreamClockFromSettings(ticksPerSec, settings));
    return clocks.get(senderKey);
  };
}

/**
 * When to draw what one sender sends: a moment behind their newest snapshot, as little as their snapshots allow. It
 * watches how unevenly snapshots arrive and how far apart they come when they come one after another (a sender says
 * nothing while nothing changes, so a long silence isn't its rhythm), and holds the step drawn just far enough back
 * that a snapshot is almost always there to blend toward. When the connection worsens it slips back, and when it
 * steadies it catches up, both by running a little slower or faster than time: what's drawn never stalls on a
 * good connection, never jumps, and never goes backwards.
 *
 * A stall isn't unevenness. Over a connection that keeps order, one lost packet holds everything behind it until
 * it's sent again, and then all of it arrives at once: the snapshots of a burst (and the one just before, which
 * waited longest) say how long the stall was, not how uneven arrival is, so they don't set how far behind to draw.
 * With interpolationDelayMode "fixed" it draws exactly minimumDelayMs behind, whatever arrives; maximumDelayMs
 * (above 0) caps how far behind it ever draws.
 */
export function createStreamClock(given) {
  const { ticksPerSec } = given;
  const tickDurationMs = 1000 / ticksPerSec;
  let arrivals = [];
  let drawnTickNumber = null;
  let lastNowMs = null;
  const clock = {
    /** The least it draws behind, in milliseconds. Change it any time. */
    minimumDelayMs: given.minimumDelayMs ?? 50,
    /** The most it draws behind, in milliseconds; 0 for no limit. */
    maximumDelayMs: given.maximumDelayMs ?? 0,
    /** "adaptive" (as late as arrivals need) or "fixed" (minimumDelayMs, always). */
    delayMode: given.delayMode ?? "adaptive",
    /** Takes the core's settings as they are now. */
    applySettings(settings) {
      clock.minimumDelayMs = settings.get("minimumInterpolationDelayMs");
      clock.maximumDelayMs = settings.get("maximumInterpolationDelayMs");
      clock.delayMode = INTERPOLATION_DELAY_MODES.includes(settings.get("interpolationDelayMode")) ? settings.get("interpolationDelayMode") : "adaptive";
    },
    /** A snapshot of step tickIndex arrived at nowMs. The same arrival told twice (by two kinds of one frame) counts once. */
    noteArrival(tickIndex, nowMs) {
      const last = arrivals[arrivals.length - 1];
      if (last && last.tickIndex === tickIndex && last.nowMs === nowMs) return;
      const aheadTickNumber = tickIndex - nowMs / tickDurationMs;
      // A sender whose steps jumped (a room that started again, a new host) counts from somewhere else: what came before says nothing of it.
      if (last && Math.abs(aheadTickNumber - last.aheadTickNumber) > DISCONTINUITY_DURATION_SEC * ticksPerSec) {
        arrivals = [];
        drawnTickNumber = null;
      }
      const arrival = { tickIndex, aheadTickNumber, nowMs, isStalled: false };
      const previous = arrivals[arrivals.length - 1];
      if (previous && nowMs - previous.nowMs <= BURST_GAP_MS && tickIndex > previous.tickIndex) {
        // A burst: this one and the one before it were held back together.
        arrival.isStalled = true;
        previous.isStalled = true;
      }
      arrivals.push(arrival);
      while (arrivals.length > 2 && arrivals[0].nowMs < nowMs - ARRIVAL_WINDOW_MS) arrivals.shift();
    },
    /** Whether anything has arrived. */
    get hasArrivals() {
      return arrivals.length > 0;
    },
    /** The newest step that could have arrived by nowMs on the quickest trip seen lately. */
    headTickNumber(nowMs) {
      let mostAheadTickNumber = -Infinity;
      for (const arrival of arrivals) mostAheadTickNumber = Math.max(mostAheadTickNumber, arrival.aheadTickNumber);
      return nowMs / tickDurationMs + mostAheadTickNumber;
    },
    /** How many steps apart this sender's snapshots come when they come one after another: the smallest gap seen lately. */
    intervalTickCount() {
      let smallestGapTickCount = MAXIMUM_GAP_DURATION_SEC * ticksPerSec;
      for (let index = 1; index < arrivals.length; index += 1) {
        const gapTickCount = arrivals[index].tickIndex - arrivals[index - 1].tickIndex;
        if (gapTickCount > 0) smallestGapTickCount = Math.min(smallestGapTickCount, gapTickCount);
      }
      return smallestGapTickCount;
    },
    /**
     * How far behind the head it should draw now, in steps: how late a snapshot came lately (all but the latest few in
     * a hundred, and none a stall held back), plus the gap to the next.
     */
    targetDelayTickNumber() {
      const minimumTickNumber = clock.minimumDelayMs / tickDurationMs;
      if (!arrivals.length || clock.delayMode === "fixed") return minimumTickNumber;
      let mostAheadTickNumber = -Infinity;
      const lateness = [];
      for (const arrival of arrivals) mostAheadTickNumber = Math.max(mostAheadTickNumber, arrival.aheadTickNumber);
      for (const arrival of arrivals) if (!arrival.isStalled) lateness.push(mostAheadTickNumber - arrival.aheadTickNumber);
      lateness.sort((firstLatenessMs, secondLatenessMs) => firstLatenessMs - secondLatenessMs);
      const spreadTickNumber = lateness.length ? lateness[Math.min(lateness.length - 1, Math.floor(lateness.length * LATENESS_PERCENTILE_NUMBER))] : 0;
      const targetTickNumber = Math.max(minimumTickNumber, spreadTickNumber + clock.intervalTickCount() + 0.15);
      return clock.maximumDelayMs > 0 ? Math.min(targetTickNumber, Math.max(clock.maximumDelayMs / tickDurationMs, minimumTickNumber)) : targetTickNumber;
    },
    /**
     * The step last drawn, with its fraction, and when (the clock's ms): what's on screen, for judging what a player saw
     * when they acted. null before the first.
     */
    lastDrawn() {
      return drawnTickNumber === null || lastNowMs === null ? null : { tickNumber: drawnTickNumber, atMs: lastNowMs };
    },
    /** The step to draw now, with its fraction. Call it with the same clock every frame. */
    drawnTickNumber(nowMs) {
      if (!arrivals.length) return null;
      const targetTickNumber = clock.headTickNumber(nowMs) - clock.targetDelayTickNumber();
      if (drawnTickNumber === null || lastNowMs === null || Math.abs(targetTickNumber - drawnTickNumber) > SNAP_DURATION_SEC * ticksPerSec) drawnTickNumber = targetTickNumber;
      else if (nowMs !== lastNowMs) {
        const elapsedTickNumber = Math.max(nowMs - lastNowMs, 0) / tickDurationMs;
        // Slipping back runs the drawn moment at three quarters speed; catching up at a tenth faster.
        if (drawnTickNumber + elapsedTickNumber > targetTickNumber) drawnTickNumber = Math.max(Math.min(drawnTickNumber + elapsedTickNumber, targetTickNumber), drawnTickNumber + elapsedTickNumber * 0.75);
        else drawnTickNumber = Math.min(targetTickNumber, drawnTickNumber + elapsedTickNumber * 1.1);
      }
      lastNowMs = Math.max(nowMs, lastNowMs ?? nowMs);
      return drawnTickNumber;
    },
    clear() {
      arrivals = [];
      drawnTickNumber = null;
      lastNowMs = null;
    },
  };
  return clock;
}

/** Steps a game runs at once after a pause (a hidden tab), at most: the rest are skipped, never run by the thousand. */
const MAXIMUM_CATCH_UP_TICK_COUNT = 10;
/** The earliest an input should reach whoever is in charge before its step, in steps: below this the line moves ahead, above the next it eases back. */
const WANTED_INPUT_MARGIN_TICK_COUNT = 1;
const EASED_INPUT_MARGIN_TICK_COUNT = 3;
/** How much faster or slower than time the line runs while it finds its place. */
const LINE_SPEED_CHANGE_NUMBER = 0.08;
/** How long inputs must all have come early before the line eases back toward whoever is in charge. */
const EASING_BACK_DURATION_SEC = 2;
/** Further than this from its place, the line jumps. */
const LINE_SNAP_TICK_COUNT = 20;
/** The most the line moves ahead on one word from whoever is in charge. */
const MAXIMUM_LEAD_CHANGE_TICK_COUNT = 3;

/** The step a clock's time falls in, counted so it fits in 30 bits: where every place starts counting, so they start near each other. */
export const clockTickIndex = (nowMs, ticksPerSec) => Math.floor(((nowMs * ticksPerSec) / 1000) % 2 ** 30);

/**
 * The steps a player's own game runs. Free, it follows time: every step on time, the same count a second as
 * everyone's. Following whoever is in charge (follow, then steer with what they say of this player's inputs), it
 * keeps itself just far enough ahead of them that each input arrives before its step is run there: further on a
 * slow or uneven connection, closer on a good one, by running a touch faster or slower than time, never jumping
 * unless it's far off.
 */
export function createTickLine(given) {
  const { ticksPerSec } = given;
  const tickDurationMs = 1000 / ticksPerSec;
  /** Where the line is, with its fraction; its whole part is the newest step run. */
  let lineTickNumber = null;
  let lastNowMs = null;
  let lastTickIndex = null;
  /** How far ahead of the followed head the line aims to be. */
  let leadTickNumber = null;
  let headTickNumberAt = null;
  let isNewlyFollowing = false;
  let firstLeadTickNumber = 4;
  /** What's said of inputs made before this step is from before the lead last changed: it says nothing of the lead now. */
  let steeredTickIndex = -Infinity;
  /** The least early an input came since the lead last changed, and the step that was first noted at. */
  let leastMarginTickCount = Infinity;
  let marginSinceTickIndex = null;
  /** The newest step at which whoever is in charge said how this player's inputs arrive. */
  let lastSteeredTickIndex = null;
  const line = {
    ticksPerSec,
    tickDurationSec: 1 / ticksPerSec,
    /** The newest step run, or null before the first. */
    get tickIndex() {
      return lastTickIndex;
    },
    /** How far into the step after the newest the line is, from 0 up to 1: for blending what's drawn between two steps. */
    get fractionNumber() {
      return lineTickNumber === null ? 0 : Math.min(Math.max(lineTickNumber - Math.floor(lineTickNumber), 0), 1);
    },
    /** Where the line is at a moment, with its fraction: its newest step and how far into the next it is by then. */
    positionAt(nowMs) {
      if (lineTickNumber === null || lastNowMs === null) return lastTickIndex ?? 0;
      return lineTickNumber + Math.max(nowMs - lastNowMs, 0) / tickDurationMs;
    },
    /** How far ahead of whoever is in charge it aims, in steps, or null while free. */
    get leadTickNumber() {
      return leadTickNumber;
    },
    /** Follows a head: headTickNumber(nowMs) answers the newest step of whoever is in charge that could be here by now. pingDurationMs, when known, sets the first lead. */
    follow(headTickNumber, pingDurationMs) {
      headTickNumberAt = headTickNumber;
      isNewlyFollowing = true;
      firstLeadTickNumber = (pingDurationMs ?? 100) / tickDurationMs + 2.5;
      if (leadTickNumber === null) leadTickNumber = firstLeadTickNumber;
    },
    /** Follows nobody: steps on time from where it is. */
    free() {
      headTickNumberAt = null;
      leadTickNumber = null;
    },
    get isFollowing() {
      return headTickNumberAt !== null;
    },
    /**
     * A lead to start from, worked out from how long the word takes to arrive (twice that, there and back, and a little):
     * taken until whoever is in charge has said how this player's inputs really arrive, and again whenever they haven't
     * for a while (a player who hasn't touched anything has nothing to go by).
     */
    suggestLead(suggestedTickNumber, nowTickIndex) {
      if (leadTickNumber === null || (lastSteeredTickIndex !== null && nowTickIndex - lastSteeredTickIndex < ticksPerSec * 3)) return;
      leadTickNumber = Math.min(Math.max(suggestedTickNumber, 1), ticksPerSec);
    },
    /**
     * What whoever is in charge says of this player's inputs: the least early one came since they last said (in
     * steps; below 0: late), and the newest step they've got an input for. Late or only just in time, and the line
     * moves further ahead at once; early by more than it needs for a couple of seconds, and it eases back.
     */
    steer(marginTickCount, newestTickIndex) {
      if (leadTickNumber === null || lastTickIndex === null) return;
      lastSteeredTickIndex = lastTickIndex;
      if (newestTickIndex <= steeredTickIndex) return;
      const changeLead = (byTickNumber) => {
        leadTickNumber = Math.min(Math.max(leadTickNumber + byTickNumber, 1), ticksPerSec);
        // The line takes a while to get there: what's said of inputs made meanwhile doesn't count.
        steeredTickIndex = lastTickIndex + Math.ceil(Math.abs(byTickNumber) / LINE_SPEED_CHANGE_NUMBER) + 2;
        leastMarginTickCount = Infinity;
        marginSinceTickIndex = null;
      };
      // Late by more than the line would ever be: the steps were counted from somewhere else (a room that started again), not a slow connection.
      if (marginTickCount < -LINE_SNAP_TICK_COUNT) return;
      if (marginTickCount < WANTED_INPUT_MARGIN_TICK_COUNT) return changeLead(Math.min(WANTED_INPUT_MARGIN_TICK_COUNT - marginTickCount + 0.25, MAXIMUM_LEAD_CHANGE_TICK_COUNT));
      leastMarginTickCount = Math.min(leastMarginTickCount, marginTickCount);
      marginSinceTickIndex ??= lastTickIndex;
      if (leastMarginTickCount > EASED_INPUT_MARGIN_TICK_COUNT && lastTickIndex - marginSinceTickIndex > EASING_BACK_DURATION_SEC * ticksPerSec) changeLead(-Math.min(Math.max((leastMarginTickCount - EASED_INPUT_MARGIN_TICK_COUNT) * 0.5, 0.5), MAXIMUM_LEAD_CHANGE_TICK_COUNT));
    },
    /** Puts the line at a step at once: after a stall, or when whoever is in charge turned out to be ahead of it. */
    jumpTo(tickIndex) {
      lineTickNumber = tickIndex + 0.5;
      lastTickIndex = tickIndex;
    },
    /**
     * The steps to run now, oldest first: none while it's still the same step, and after a long pause only the
     * newest few. isSkipped on the answer says steps were left out; isRebased, that the line jumped to another count
     * altogether (whoever it follows counts from somewhere else), so step numbers from before mean nothing now.
     */
    advance(nowMs) {
      const due = [];
      due.isSkipped = false;
      due.isRebased = false;
      if (lineTickNumber === null) {
        // The first step: where the followed head says, or a number from the clock that fits in 30 bits.
        lineTickNumber = headTickNumberAt ? headTickNumberAt(nowMs) + leadTickNumber : (nowMs / tickDurationMs) % 2 ** 30;
        due.isRebased = true;
        lastTickIndex = Math.floor(lineTickNumber) - 1;
      } else {
        const elapsedTickNumber = Math.max(nowMs - lastNowMs, 0) / tickDurationMs;
        if (headTickNumberAt) {
          const wantedTickNumber = headTickNumberAt(nowMs) + leadTickNumber;
          const aheadTickNumber = lineTickNumber + elapsedTickNumber - wantedTickNumber;
          if (isNewlyFollowing && Math.abs(aheadTickNumber) <= LINE_SNAP_TICK_COUNT) {
            // Just started following: the line takes its place at once (a few steps ahead are run now; behind, it waits).
            lineTickNumber = wantedTickNumber;
          } else if (Math.abs(aheadTickNumber) > LINE_SNAP_TICK_COUNT) {
            // Whoever it follows counts from somewhere else now: the line starts over there, with the lead it first had.
            leadTickNumber = firstLeadTickNumber;
            steeredTickIndex = -Infinity;
            leastMarginTickCount = Infinity;
            marginSinceTickIndex = null;
            lineTickNumber = headTickNumberAt(nowMs) + leadTickNumber;
            lastTickIndex = Math.floor(lineTickNumber) - 1;
            due.isSkipped = true;
            due.isRebased = true;
          } else lineTickNumber += elapsedTickNumber * (1 - Math.min(Math.max(aheadTickNumber * 0.1, -LINE_SPEED_CHANGE_NUMBER), LINE_SPEED_CHANGE_NUMBER));
        } else lineTickNumber += elapsedTickNumber;
      }
      lastNowMs = nowMs;
      if (headTickNumberAt) isNewlyFollowing = false;
      const currentIndex = Math.floor(lineTickNumber);
      if (currentIndex - lastTickIndex > MAXIMUM_CATCH_UP_TICK_COUNT) {
        due.isSkipped = true;
        lastTickIndex = currentIndex - MAXIMUM_CATCH_UP_TICK_COUNT;
      }
      for (let tickIndex = lastTickIndex + 1; tickIndex <= currentIndex; tickIndex += 1) due.push(tickIndex);
      lastTickIndex = Math.max(lastTickIndex, currentIndex);
      return due;
    },
  };
  return line;
}
