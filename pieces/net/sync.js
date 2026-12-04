// The sync engine: what carries every simulated kind's bits through the room, the same in a player's game and on
// a game server. Everything a place has to say in one go travels in one frame: the snapshot of what it's the
// word on (each kind's records), the inputs of what it moves but isn't the word on, and what it got from the
// other side, so they know what it has. A frame starts with two bytes (wire.js), then, in bits:
//
//   16 the kinds' hash   8 steps a second   32 the sender's step
//   1 has a snapshot:    16 its number, 8 its round, 12 when it was sent (the room's clock, in ms, its low bits),
//                        4 how far into its next step the sender was (sixteenths),
//                        1 wants to be told it arrived, 1 everything owed is said,
//                        what the sender got of each player's inputs, then each kind's records with their length
//   1 has inputs:        what the sender got of the other side's snapshots, 1 asks them to start over,
//                        12 how far behind its own step it draws everyone else, then each kind's inputs with their length
//
// Over a lane that can drop a frame (latest-only, a datagram on a developer's own server), a snapshot's records
// count only once the other side says the snapshot arrived, and until then are said again; over a lane that
// can't (the relay, a spectator), they count as they're sent.
import { createBitReader, createBitWriter } from "./bits.js";
import { SENT_RECORD_NUMBER_COUNT } from "./simulation.js";
import { createTickLine } from "./timing.js";
import { BYTES_MARKER_CODE, FRAME_SYNC_CODE, hashNumberOf } from "./wire.js";

/** Snapshots a view remembers sending, waiting to hear they arrived. */
const PENDING_SNAPSHOT_COUNT = 32;
/** Snapshots before the newest that an acknowledgement also speaks for. */
const ACKNOWLEDGED_HISTORY_COUNT = 16;
/** The least time between two frames from a player's game: 25 a second, under the room's 30, leaving room for its messages. */
const MINIMUM_FRAME_INTERVAL_MS = 40;
/** How often a player's game says its input again while it holds something, and says what it got while it holds nothing. */
const KEEP_ALIVE_INTERVAL_MS = 200;
/** How often a view may be started over at most. */
const MINIMUM_RESET_INTERVAL_MS = 1000;
const NO_MARGIN_TICK_COUNT = 63;
/** Over a lane that can drop it, how many snapshots apart the word that nothing changed is said again until it's heard. */
const QUIET_WORD_EVERY_SNAPSHOT_COUNT = 4;
/** Inputs unanswered this long, or this many pings when that's longer, is a stalled connection. */
const MINIMUM_STALL_MS = 500;
const STALL_PING_COUNT = 3;

const VIEW_DELAY_STEP_COUNT_PER_TICK = 16;
const BROADCAST_VIEW_KEY = "*";
/** When a snapshot was sent travels as the low 12 bits of the room's clock in milliseconds: enough to tell a trip of up to two seconds. */
const SENT_CLOCK_MASK_NUMBER = 4095;
const MAXIMUM_TRIP_MS = 2000;
/** A viewer who can't answer (a spectator) is told everything again this often at first, in case their game wasn't listening yet, then this often. */
const SILENT_VIEWER_FIRST_RETELL_MS = 3000;
const SILENT_VIEWER_FIRST_DURATION_MS = 30_000;
const SILENT_VIEWER_RETELL_MS = 30_000;

const playerHashNumber = (playerId) => hashNumberOf(playerId) & 0xffff;
/** Which way of writing frames this is. */
const PROTOCOL_TEXT = "net-2.1";

/**
 * Makes the engine for one place. place is what the runtimes get (simulation.js) plus sendFrame(viewerPlayerId,
 * bytes, isReliable): to one player from a game server, or with null to the room from a player's game. runtimes
 * are the place's simulated kinds, in any order: both sides sort them by name.
 */
export function createSyncEngine(place, givenRuntimes) {
  const runtimes = [...givenRuntimes].sort((first, second) => (first.name < second.name ? -1 : 1));
  // The way frames are written is part of what both sides must share: a game and its game server on different
  // versions of the core say so (mismatch) instead of misreading each other.
  const schemaHashNumber = hashNumberOf(`${PROTOCOL_TEXT}|${runtimes.map((runtime) => runtime.hashText).join("|")}`) & 0xffff;
  const tickLine = place.isServer ? null : createTickLine({ ticksPerSec: place.ticksPerSec });
  const writer = createBitWriter(2048);
  const partWriter = createBitWriter(2048);
  const sectionWriter = createBitWriter(2048);
  /** Whoever this place speaks to, each with what they're known to have. */
  const views = new Map();
  /** Whoever speaks to this place, each with what arrived from them. */
  const streams = new Map();
  /** What this place got of each player's inputs, where it's in charge of them. */
  const inputStats = new Map();
  let tickIndex = null;
  let lastSnapshotTickIndex = null;
  let lastFrameAtMs = -Infinity;
  let lastInputFrameAtMs = -Infinity;
  let isMismatchTold = false;
  let hasUrgentNews = false;
  let needsHello = !place.isServer && place.authorityKind === "host" && !place.isSpectator;

  const snapshotEveryTickCount = () => Math.max(1, Math.round(place.ticksPerSec / Math.min(place.settings.get("snapshotsPerSec"), place.ticksPerSec)));
  const budgetBitCount = () => place.settings.get("maximumSnapshotSizeBytes") * 8;

  // ---- Views ----

  function addView(viewKey, viewerPlayerId, isReliable) {
    if (views.has(viewKey)) return views.get(viewKey);
    const view = {
      viewKey,
      viewerPlayerId,
      isReliable,
      // Both start anywhere: a room that starts again after a restart is never mistaken for the one before it.
      sequenceNumber: Math.floor(Math.random() * 0x10000),
      roundNumber: Math.floor(Math.random() * 256),
      isSettledSaid: false,
      isQuietWordOwed: false,
      quietWordTickIndex: -Infinity,
      addedAtMs: place.nowMs(),
      retoldAtMs: place.nowMs(),
      lastResetAtMs: -Infinity,
      kindViews: runtimes.map((runtime) => runtime.createView()),
      pending: [],
    };
    views.set(viewKey, view);
    return view;
  }

  function dropView(viewKey) {
    const view = views.get(viewKey);
    if (!view) return;
    view.kindViews.forEach((kindView, index) => runtimes[index].dropView(kindView));
    views.delete(viewKey);
  }

  /** Starts a view over: a new round, in which everything it must have is said again. */
  function resetView(view, nowMs, isForced = false) {
    if (!isForced && nowMs - view.lastResetAtMs < MINIMUM_RESET_INTERVAL_MS) return;
    view.lastResetAtMs = nowMs;
    view.roundNumber = (view.roundNumber + 1) & 255;
    view.isSettledSaid = false;
    view.pending.length = 0;
    view.kindViews.forEach((kindView, index) => {
      kindView.isBroken = false;
      runtimes[index].resetView(kindView);
    });
  }

  /** The other side says which snapshots arrived: their records are now what it's known to have. */
  function acknowledge(view, sequenceNumber, historyNumber, roundNumber) {
    if (roundNumber !== view.roundNumber) return;
    for (const entry of view.pending) {
      if (entry.isAcknowledged) continue;
      const behindCount = (sequenceNumber - entry.sequenceNumber) & 0xffff;
      const isGot = behindCount === 0 || (behindCount <= ACKNOWLEDGED_HISTORY_COUNT && (historyNumber >> (behindCount - 1)) & 1);
      if (!isGot) continue;
      entry.isAcknowledged = true;
      if (entry.isSettled) view.isSettledSaid = true;
      // The newest snapshot said nothing and arrived: the other side knows things are as it has them.
      if (entry.isQuietWord && entry.sequenceNumber === view.sequenceNumber) view.isQuietWordOwed = false;
      entry.recordsByRuntime.forEach((records, runtimeIndex) => {
        for (let index = 0; index < records.length; index += SENT_RECORD_NUMBER_COUNT) runtimes[runtimeIndex].acknowledgeRecord(view.kindViews[runtimeIndex], records[index], records[index + 1], records[index + 2], records[index + 3], records[index + 4], entry.tickIndex);
      });
    }
  }

  const statsOf = (playerId) => {
    if (!inputStats.has(playerId)) inputStats.set(playerId, { newestTickIndex: -1, marginTickCount: NO_MARGIN_TICK_COUNT, isFeedbackDue: false });
    return inputStats.get(playerId);
  };

  function writeFeedback(stats) {
    // The least early an input of theirs came since they were last told.
    partWriter.signed(Math.min(Math.max(stats.marginTickCount, -64), NO_MARGIN_TICK_COUNT), 7);
    stats.marginTickCount = NO_MARGIN_TICK_COUNT;
    partWriter.signed(Math.min(Math.max(stats.newestTickIndex - tickIndex, -128), 127), 8);
    stats.isFeedbackDue = false;
  }

  const startFrame = () => {
    writer.reset();
    writer.bits(BYTES_MARKER_CODE, 8);
    writer.bits(FRAME_SYNC_CODE, 8);
    writer.bits(schemaHashNumber, 16);
    writer.bits(place.ticksPerSec, 8);
    writer.bits(tickIndex, 32);
  };

  /** Writes the snapshot part of a frame for one view into partWriter. Answers whether it holds anything worth sending. */
  function writeSnapshot(view) {
    for (const kindView of view.kindViews) if (kindView.isBroken) resetView(view, place.nowMs(), true);
    const isFeedbackDue = view.viewerPlayerId !== null ? Boolean(inputStats.get(view.viewerPlayerId)?.isFeedbackDue) : [...inputStats.values()].some((stats) => stats.isFeedbackDue);
    const sequenceNumber = (view.sequenceNumber + 1) & 0xffff;
    partWriter.reset();
    partWriter.bits(sequenceNumber, 16);
    partWriter.bits(view.roundNumber, 8);
    partWriter.bits(Math.floor(place.nowMs()) & SENT_CLOCK_MASK_NUMBER, 12);
    partWriter.bits(Math.min(Math.floor((tickLine?.fractionNumber ?? 0) * 16), 15), 4);
    // Two flags set once the records are in: whether the other side should say this arrived, and whether everything owed is said.
    const flagsBitCount = partWriter.bitCount;
    partWriter.flag(false);
    partWriter.flag(false);
    if (view.viewerPlayerId !== null) {
      const stats = inputStats.get(view.viewerPlayerId);
      partWriter.flag(Boolean(stats));
      if (stats) writeFeedback(stats);
    } else {
      const told = [...inputStats].filter(([, stats]) => stats.isFeedbackDue);
      partWriter.smallCount(told.length);
      for (const [playerId, stats] of told) {
        partWriter.bits(playerHashNumber(playerId), 16);
        writeFeedback(stats);
      }
    }
    const entry = { sequenceNumber, tickIndex, recordsByRuntime: runtimes.map(() => []), isAcknowledged: false, isSettled: false };
    let recordCount = 0;
    let leftBitCount = budgetBitCount();
    runtimes.forEach((runtime, runtimeIndex) => {
      if (!runtime.hasOwn()) return partWriter.flag(false);
      sectionWriter.reset();
      const writtenCount = runtime.writeRecords(view.kindViews[runtimeIndex], view.viewerPlayerId, view.isReliable, sectionWriter, tickIndex, Math.max(leftBitCount, 0), entry.recordsByRuntime[runtimeIndex]);
      if (!writtenCount) return partWriter.flag(false);
      recordCount += writtenCount;
      leftBitCount -= sectionWriter.bitCount;
      partWriter.flag(true);
      partWriter.smallCount(sectionWriter.bitCount);
      partWriter.append(sectionWriter);
    });
    // Settled: this view has been told (and, over a lane that can drop, has said it got) everything it was owed.
    const isSettled = view.kindViews.every((kindView) => kindView.owedCount === 0);
    const isSettledNews = isSettled && !view.isSettledSaid;
    const setFlag = (bitCount) => {
      partWriter.peek()[bitCount >>> 3] |= 1 << (bitCount & 7);
    };
    // Only a snapshot that carries something asks to be told it arrived: one that only says how inputs came needs no answer.
    if (!view.isReliable && (recordCount || isSettledNews)) setFlag(flagsBitCount);
    if (isSettled) setFlag(flagsBitCount + 1);
    // After a snapshot that said something, one that says nothing still goes: it tells the other side that what it has
    // is as things are, so nothing there keeps guessing ahead. Over a lane that can drop it, it's said again every so
    // often until the other side says it arrived.
    if (recordCount) view.isQuietWordOwed = true;
    const isQuietWordDue = view.isQuietWordOwed && !recordCount && tickIndex - view.quietWordTickIndex >= (view.isReliable ? 0 : snapshotEveryTickCount() * QUIET_WORD_EVERY_SNAPSHOT_COUNT);
    if (!recordCount && !isFeedbackDue && !isSettledNews && !isQuietWordDue) return false;
    view.sequenceNumber = sequenceNumber;
    entry.isSettled = isSettled;
    entry.isQuietWord = !recordCount;
    if (isQuietWordDue) view.quietWordTickIndex = tickIndex;
    if (view.isReliable) {
      view.isSettledSaid = view.isSettledSaid || isSettled;
      if (!recordCount) view.isQuietWordOwed = false;
    } else if (recordCount || isSettledNews || isQuietWordDue) {
      setFlag(flagsBitCount);
      view.pending.push(entry);
      if (view.pending.length > PENDING_SNAPSHOT_COUNT) view.pending.shift();
    }
    return true;
  }

  /** A snapshot for every view, where this place is the word on something and a snapshot is due. */
  function sendSnapshots() {
    lastSnapshotTickIndex = tickIndex;
    const nowMs = place.nowMs();
    for (const view of views.values()) {
      // A viewer who can't say what arrived (a spectator) may not have been listening when it was first said.
      if (view.isReliable && view.viewerPlayerId !== null && nowMs - view.retoldAtMs >= (nowMs - view.addedAtMs < SILENT_VIEWER_FIRST_DURATION_MS ? SILENT_VIEWER_FIRST_RETELL_MS : SILENT_VIEWER_RETELL_MS)) {
        view.retoldAtMs = nowMs;
        resetView(view, nowMs, true);
      }
      if (!writeSnapshot(view)) continue;
      startFrame();
      writer.flag(true);
      writer.append(partWriter);
      writer.flag(false);
      place.sendFrame(view.viewerPlayerId, writer.done(), view.isReliable);
    }
  }

  // ---- Receiving ----

  const streamOf = (senderKey) => {
    if (!streams.has(senderKey)) streams.set(senderKey, { newestSequenceNumber: null, newestTickIndex: -1, historyNumber: 0, roundNumber: null, hasNewToAcknowledge: false, trips: [] });
    return streams.get(senderKey);
  };

  function readSnapshot(reader, senderPlayerId, senderTickIndex, nowMs) {
    const sequenceNumber = reader.bits(16);
    const roundNumber = reader.bits(8);
    // How long the snapshot was on its way, so whoever is in charge is that many steps past it by now.
    const tripMs = (Math.floor(nowMs) - reader.bits(12)) & SENT_CLOCK_MASK_NUMBER;
    const senderLineTickNumber = senderTickIndex + reader.bits(4) / 16;
    const wantsAcknowledgement = reader.flag();
    const isSettled = reader.flag();
    const stream = streamOf(senderPlayerId ?? "");
    // What the sender got of this player's inputs.
    let feedback = null;
    if (place.authorityKind === "server") {
      if (reader.flag()) feedback = { marginTickCount: reader.signed(7), newestTickIndex: senderTickIndex + reader.signed(8) };
    } else {
      const toldCount = reader.smallCount();
      if (toldCount > 256) return false;
      for (let index = 0; index < toldCount; index += 1) {
        const hashNumber = reader.bits(16);
        const told = { marginTickCount: reader.signed(7), newestTickIndex: senderTickIndex + reader.signed(8) };
        if (place.myPlayerId !== null && hashNumber === playerHashNumber(place.myPlayerId)) feedback = told;
      }
    }
    if (!reader.isWhole) return false;
    // A snapshot of a step this place already has from this sender came late or twice: nothing in it is news.
    const isStale = roundNumber === stream.roundNumber && senderTickIndex <= stream.newestTickIndex;
    if (!reader.isWhole) return false;
    const tableKeys = runtimes.map((runtime) => runtime.tableKeyFor(senderPlayerId));
    if (!isStale) {
      if (stream.roundNumber !== roundNumber) {
        // The sender started over: what this place holds from them waits to be said again.
        stream.roundNumber = roundNumber;
        stream.newestSequenceNumber = null;
        stream.newestTickIndex = -1;
        stream.historyNumber = 0;
        runtimes.forEach((runtime, index) => tableKeys[index] !== null && runtime.beginConfirming(tableKeys[index]));
      }
      if (stream.newestSequenceNumber !== null) {
        const aheadCount = (sequenceNumber - stream.newestSequenceNumber) & 0xffff;
        stream.historyNumber = aheadCount > ACKNOWLEDGED_HISTORY_COUNT ? 0 : ((stream.historyNumber << aheadCount) | (1 << (aheadCount - 1))) & 0xffff;
      }
      stream.newestSequenceNumber = sequenceNumber;
      stream.newestTickIndex = senderTickIndex;
      if (wantsAcknowledgement) stream.hasNewToAcknowledge = true;
      if (feedback && feedback.newestTickIndex >= 0) {
        // Inputs newer than any it said it got before: the game server hears this game.
        if (feedback.newestTickIndex > stall.acknowledgedTickIndex) {
          stall.acknowledgedTickIndex = feedback.newestTickIndex;
          noteHeard(nowMs);
        }
        for (const runtime of runtimes) runtime.noteInputAcknowledged(feedback.newestTickIndex);
        if (feedback.marginTickCount !== NO_MARGIN_TICK_COUNT) {
          if (feedback.marginTickCount < 0 && place.hasHandlers("inputsLate")) place.tell("inputsLate", { lateTickCount: -feedback.marginTickCount });
          tickLine?.steer(feedback.marginTickCount, feedback.newestTickIndex);
        }
      }
      runtimes.forEach((runtime, index) => tableKeys[index] !== null && runtime.noteArrival(tableKeys[index], senderTickIndex, nowMs));
    }
    // A kind with no records here has nothing this place lacks: everything of it is as this place has it.
    const isComplete = runtimes.map(() => true);
    for (let runtimeIndex = 0; runtimeIndex < runtimes.length; runtimeIndex += 1) {
      if (!reader.flag()) continue;
      const sectionBitCount = reader.smallCount();
      const endBitCount = reader.readBitCount + sectionBitCount;
      if (!reader.isWhole) return false;
      if (!isStale && tableKeys[runtimeIndex] !== null) {
        if (!runtimes[runtimeIndex].readRecords(tableKeys[runtimeIndex], reader, senderTickIndex)) return false;
        isComplete[runtimeIndex] = runtimes[runtimeIndex].wasComplete(tableKeys[runtimeIndex]);
      }
      reader.skipTo(endBitCount);
    }
    if (!reader.isWhole) return false;
    if (isStale) return true;
    let behindTickIndex = null;
    // Where whoever is in charge is right now, as steps past this place's clock: where the sender was, plus the trip
    // here. It doesn't move when this game's own steps speed up or slow down to find their place.
    const wordAheadTickNumber = tripMs <= MAXIMUM_TRIP_MS ? senderLineTickNumber + ((tripMs - nowMs) * place.ticksPerSec) / 1000 : null;
    // The quickest the word has come lately says how far ahead to start: there and back, and a little.
    if (tripMs <= MAXIMUM_TRIP_MS && tickLine?.isFollowing && tickIndex !== null) {
      stream.trips.push({ tripMs, nowMs });
      while (stream.trips.length > 1 && stream.trips[0].nowMs < nowMs - 2000) stream.trips.shift();
      let quickestTripMs = Infinity;
      for (const trip of stream.trips) quickestTripMs = Math.min(quickestTripMs, trip.tripMs);
      tickLine.suggestLead((2 * quickestTripMs * place.ticksPerSec) / 1000 + 2.5, tickIndex);
    }
    runtimes.forEach((runtime, index) => {
      if (tableKeys[index] === null) return;
      if (isSettled) runtime.endConfirming(tableKeys[index], senderTickIndex);
      const behind = runtime.reconcile(tableKeys[index], senderTickIndex, isComplete[index], wordAheadTickNumber);
      if (behind !== null) behindTickIndex = behind;
    });
    // Whoever is in charge turned out to be at or past this player's own step: the line moves ahead of them at once.
    if (behindTickIndex !== null && tickLine?.isFollowing && tickLine.tickIndex !== null && behindTickIndex >= tickLine.tickIndex) tickLine.jumpTo(behindTickIndex + Math.ceil(tickLine.leadTickNumber ?? 2));
    return true;
  }

  function readInputs(reader, senderPlayerId, senderTickIndex, nowMs) {
    const view = views.get(senderPlayerId) ?? null;
    if (reader.flag()) {
      const sequenceNumber = reader.bits(16);
      const historyNumber = reader.bits(16);
      const roundNumber = reader.bits(8);
      if (view && reader.isWhole) acknowledge(view, sequenceNumber, historyNumber, roundNumber);
    }
    if (reader.flag()) {
      // The sender couldn't place something it got: whoever it follows starts over for it.
      const asked = view ?? views.get(BROADCAST_VIEW_KEY) ?? null;
      if (asked) resetView(asked, nowMs);
    }
    const viewDelayTickNumber = reader.bits(12) / VIEW_DELAY_STEP_COUNT_PER_TICK;
    const mayTakeInputs = senderPlayerId !== null && (place.isServer || runtimes.some((runtime) => runtime.isRoomAuthority()));
    let hasInputs = false;
    for (let runtimeIndex = 0; runtimeIndex < runtimes.length; runtimeIndex += 1) {
      if (!reader.flag()) continue;
      const sectionBitCount = reader.smallCount();
      const endBitCount = reader.readBitCount + sectionBitCount;
      if (!reader.isWhole) return false;
      const runtime = runtimes[runtimeIndex];
      if (mayTakeInputs && runtime.inputShape && runtime.isRoomAuthority()) {
        if (!runtime.readInputs(senderPlayerId, reader, senderTickIndex, viewDelayTickNumber)) return false;
        hasInputs = true;
      }
      reader.skipTo(endBitCount);
    }
    if (hasInputs && reader.isWhole) {
      const stats = statsOf(senderPlayerId);
      stats.newestTickIndex = Math.max(stats.newestTickIndex, senderTickIndex);
      stats.marginTickCount = Math.min(stats.marginTickCount, senderTickIndex - ((tickIndex ?? 0) + 1));
      stats.isFeedbackDue = true;
    }
    return reader.isWhole;
  }

  /** A frame from the room: senderPlayerId is whose it is, null from the game server. Bits that aren't whole or aren't these kinds' are dropped. */
  function receive(senderPlayerId, bytes, nowMs) {
    const reader = createBitReader(bytes, 2);
    const hashNumber = reader.bits(16);
    const senderTicksPerSec = reader.bits(8);
    const senderTickIndex = reader.bits(32);
    if (!reader.isWhole) return;
    if (hashNumber !== schemaHashNumber || senderTicksPerSec !== place.ticksPerSec) {
      if (!isMismatchTold) {
        isMismatchTold = true;
        const fix = senderTicksPerSec !== place.ticksPerSec ? `Give createNet and defineNetServer the same ticksPerSec: this side has ${place.ticksPerSec}, the other ${senderTicksPerSec}.` : "Give the game and its game server the same kinds, declared the same way: share each declaration in one file both import. If the game was just updated, players on the old version need to reload.";
        console.error(`@zaisma/net: the other side shares something else than this one, so nothing it sends can be read. ${fix}`);
        place.tell("mismatch", { fromPlayerId: senderPlayerId, fix });
      }
      return;
    }
    if (reader.flag() && !readSnapshot(reader, senderPlayerId, senderTickIndex, nowMs)) return;
    if (reader.isWhole && reader.flag()) readInputs(reader, senderPlayerId, senderTickIndex, nowMs);
  }

  // ---- A player's game: its steps and its one frame ----

  /** Chooses what the player's own steps follow: whoever is in charge when someone else is and this player sends them inputs, time otherwise. */
  function chooseFollowed() {
    if (place.isSpectator) return;
    const followed = place.authorityKind === "server" ? runtimes[0] : runtimes.find((runtime) => runtime.inputShape && !runtime.isRoomAuthority() && runtime.tableKeyFor(place.authorityPlayerId()) === "room");
    const clock = followed?.clockOf("room") ?? null;
    if (!followed) tickLine.free();
    else if (clock?.hasArrivals && !tickLine.isFollowing) tickLine.follow((atMs) => clock.headTickNumber(atMs), place.pingDurationMs());
  }

  /** Writes and sends this game's frame, when it has something to say and the pace allows. */
  function flush(nowMs) {
    if (place.isSpectator || nowMs - lastFrameAtMs < MINIMUM_FRAME_INTERVAL_MS || tickIndex === null) return;
    for (const runtime of runtimes) if (runtime.takeUrgentNews()) hasUrgentNews = true;
    const isSnapshotDue = hasUrgentNews || lastSnapshotTickIndex === null || tickIndex - lastSnapshotTickIndex >= snapshotEveryTickCount();
    const hasOwn = runtimes.some((runtime) => runtime.hasOwn());
    const inputRuntimes = runtimes.map((runtime) => runtime.sendsInputs());
    const sendsInputs = inputRuntimes.some(Boolean);
    const isKeepAliveDue = nowMs - lastInputFrameAtMs >= KEEP_ALIVE_INTERVAL_MS;
    const serverStream = streams.get("") ?? null;
    const hasAcknowledgement = Boolean(serverStream?.hasNewToAcknowledge);
    // On the relay a game that's just started listening asks everyone to say what they're the word on again: what was said before it listened never reached it.
    const needsResync = needsHello || runtimes.some((runtime) => runtime.needsResync);
    const hasUnsentInput = runtimes.some((runtime, index) => inputRuntimes[index] && runtime.hasUnsentInput());
    const isInputDue = hasUnsentInput || needsResync || (isKeepAliveDue && (hasAcknowledgement || runtimes.some((runtime, index) => inputRuntimes[index] && runtime.isInputHeld())));
    let hasSnapshot = false;
    if (hasOwn && isSnapshotDue) {
      lastSnapshotTickIndex = tickIndex;
      hasUrgentNews = false;
      hasSnapshot = writeSnapshot(addView(BROADCAST_VIEW_KEY, null, true));
    }
    if (!hasSnapshot && !isInputDue) return;
    startFrame();
    writer.flag(hasSnapshot);
    if (hasSnapshot) writer.append(partWriter);
    writer.flag(isInputDue);
    if (isInputDue) {
      writer.flag(hasAcknowledgement);
      if (hasAcknowledgement) {
        writer.bits(serverStream.newestSequenceNumber, 16);
        writer.bits(serverStream.historyNumber, 16);
        writer.bits(serverStream.roundNumber, 8);
        serverStream.hasNewToAcknowledge = false;
      }
      writer.flag(needsResync);
      needsHello = false;
      for (const runtime of runtimes) if (runtime.needsResync) runtime.clearResync();
      let viewDelayTickNumber = 0;
      for (const runtime of runtimes) viewDelayTickNumber = Math.max(viewDelayTickNumber, runtime.viewDelayTickNumber());
      writer.bits(Math.min(Math.round(viewDelayTickNumber * VIEW_DELAY_STEP_COUNT_PER_TICK), 4095), 12);
      runtimes.forEach((runtime, index) => {
        if (!inputRuntimes[index]) return writer.flag(false);
        sectionWriter.reset();
        runtime.writeInputs(sectionWriter, tickIndex);
        writer.flag(true);
        writer.smallCount(sectionWriter.bitCount);
        writer.append(sectionWriter);
      });
      lastInputFrameAtMs = nowMs;
    }
    lastFrameAtMs = nowMs;
    if (isInputDue && place.authorityKind === "server") stall.unansweredSinceMs ??= nowMs;
    // On the relay a frame may carry changes that count as got the moment they're sent, so it must arrive; to a game server it carries only the newest inputs, which replace each other.
    place.sendFrame(null, writer.done(), place.authorityKind === "host");
  }

  /**
   * A game server answers every frame of inputs with the newest it got of them, within a trip there and back: this
   * game's inputs going unanswered well past that (either way: what it sends held up, or what comes back) is a stalled connection, said at once ("stalled"), long before the room
   * itself gives up on it; the first word back says it's over ("resumed").
   */
  const stall = { unansweredSinceMs: null, stalledAtMs: null, acknowledgedTickIndex: -1 };
  function noteStall(nowMs) {
    if (stall.unansweredSinceMs === null || stall.stalledAtMs !== null) return;
    const quietMs = nowMs - stall.unansweredSinceMs;
    if (quietMs < Math.max(MINIMUM_STALL_MS, (place.pingDurationMs?.() ?? 0) * STALL_PING_COUNT)) return;
    stall.stalledAtMs = nowMs;
    if (place.hasHandlers("stalled")) place.tell("stalled", { quietMs });
  }
  function noteHeard(nowMs) {
    stall.unansweredSinceMs = null;
    if (stall.stalledAtMs === null) return;
    const stalledMs = nowMs - stall.stalledAtMs;
    stall.stalledAtMs = null;
    if (place.hasHandlers("resumed")) place.tell("resumed", { stalledMs });
  }

  const engine = {
    runtimes,
    tickLine,
    schemaHashNumber,
    get tickIndex() {
      return tickIndex;
    },
    /** On a game server that comes back after a restart: its steps carry on past any it could have said before. */
    setTickIndex(nextTickIndex) {
      tickIndex = nextTickIndex;
    },
    receive,
    addView,
    dropView,
    hasView: (viewKey) => views.has(viewKey),
    /** Starts a view over at once: for a player who is back after a drop. */
    restartView(viewKey) {
      const view = views.get(viewKey);
      if (view) resetView(view, place.nowMs(), true);
    },
    /** A player left: nothing of theirs is waited on. */
    forgetPlayer(playerId) {
      inputStats.delete(playerId);
      streams.delete(playerId);
      for (const runtime of runtimes) runtime.playerLeft(playerId);
    },
    /**
     * On a game server: one fixed step. Every kind steps, and when a snapshot is due each view gets one, if there's
     * anything to say.
     */
    serverTick() {
      engine.serverStep();
      engine.serverSend();
    },
    /** On a game server: every kind steps once. What the game's own tick changes after this goes out in this step's snapshot (serverSend). */
    serverStep() {
      tickIndex = tickIndex === null ? 0 : tickIndex + 1;
      for (const runtime of runtimes) runtime.localTick(tickIndex);
    },
    /** On a game server, after serverStep and the game's own tick: when a snapshot is due each view gets one, if there's anything to say. */
    serverSend() {
      let hasUrgentNews = false;
      for (const runtime of runtimes) if (runtime.takeUrgentNews()) hasUrgentNews = true;
      if (hasUrgentNews || lastSnapshotTickIndex === null || tickIndex - lastSnapshotTickIndex >= snapshotEveryTickCount()) sendSnapshots();
      for (const runtime of runtimes) runtime.noteSnapshotSent();
    },
    /**
     * In a player's game, every frame: runs the fixed steps that are due and sends this game's frame. onTick is
     * called after each step with its number. Answers how far into the next step the game is, from 0 up to 1. isSending
     * false runs the steps alone: nothing goes out, and nothing unanswered counts as a stall.
     */
    update(nowMs, onTick, isSending = true) {
      chooseFollowed();
      const due = tickLine.advance(nowMs);
      if (due.isRebased && due.length) {
        // The steps are counted from somewhere else now: nothing numbered before means anything, here or to whoever hears this game.
        for (const runtime of runtimes) runtime.rebase(due[0] - 1);
        for (const view of views.values()) resetView(view, nowMs, true);
        lastSnapshotTickIndex = null;
        stall.acknowledgedTickIndex = -1;
      }
      for (const dueTickIndex of due) {
        tickIndex = dueTickIndex;
        for (const runtime of runtimes) runtime.localTick(dueTickIndex);
        onTick?.(dueTickIndex);
      }
      if (isSending) {
        flush(nowMs);
        noteStall(nowMs);
      }
      return tickLine.fractionNumber;
    },
    /** Whether this game's inputs have gone unanswered by the game server past a few trips there and back. */
    get isStalled() {
      return stall.stalledAtMs !== null;
    },
    /** The players, or who's in charge, changed. A game that is the word on something says everything again, so whoever just joined has it. */
    playersChanged(isJoin) {
      let hasTakenOver = false;
      for (const runtime of runtimes) if (runtime.refreshModes()) hasTakenOver = true;
      // Someone joined, or this game became the word on things another game was: everything is said again, in a new
      // round, so whoever hears it drops what the old word said that the new one doesn't.
      const broadcast = views.get(BROADCAST_VIEW_KEY);
      if (broadcast && (isJoin || hasTakenOver)) resetView(broadcast, place.nowMs(), true);
    },
    /** This player was moved to another room. */
    reset() {
      for (const runtime of runtimes) runtime.reset();
      for (const view of views.values()) resetView(view, place.nowMs(), true);
      streams.clear();
      inputStats.clear();
      Object.assign(stall, { unansweredSinceMs: null, stalledAtMs: null, acknowledgedTickIndex: -1 });
    },
  };
  return engine;
}
