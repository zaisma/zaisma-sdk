import { fieldsOf, integer, oneOfWords, orNothing, type DoorShape } from "./doors.ts";

/*
 * How well playing in rooms goes, counted where it happens: every join, failed join, drop, comeback, rewind and
 * restart, by the way in. The player's game says what only it can know (how long the join took from its side, how
 * long a drop was felt) in its hello, as a join report; the room counts the rest. The counts are plain data, so a
 * room keeps them with its usage through a sleep, and Zaisma's rooms and a developer's own server count the same.
 */

/** How a player came to a room: what they pressed, or what their game did. */
export const JOIN_SOURCES = ["friend_status", "invite", "room_link", "room_list", "quick_join", "new_room", "own_code", "room_move", "unknown"] as const;
export type JoinSource = (typeof JOIN_SOURCES)[number];

/** The kind of page the game was opened on. own_play is the developer's own play, whatever page it was on: only Zaisma's rooms know, and say so in their counts. */
export const PAGE_KINDS = ["public", "private", "tester_link", "preview", "own_play", "off_zaisma", "unknown"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

/** What told a player's game its connection had gone. */
/** walked_away: the player went idle or hid the game and the room let their connection go; coming back is no drop. */
export const DROP_CAUSES = ["socket_closed", "no_answer", "page_restored", "walked_away"] as const;
export type DropCause = (typeof DROP_CAUSES)[number];

/** A join that took longer than this from the player's side, or more than one try, wasn't a clean one. */
export const SLOW_JOIN_DURATION_MS = 3000;
/** A drop the player was out for longer than this was felt. */
export const FELT_DROP_DURATION_MS = 1000;
/** A match that went back less than this under its players wasn't felt. */
export const FELT_REWIND_DURATION_MS = 250;
/** How long a dropped player may still come back and count as a comeback; after it, the drop wasn't resumed. */
export const COMEBACK_WAIT_MS = 60_000;
/** The longest time a join report may claim, so one odd clock can't bend a game's average. */
const MAXIMUM_REPORTED_DURATION_MS = 10 * 60_000;
const MAXIMUM_REPORTED_TRY_COUNT = 100;

/** What a player's game says of its own join as it says hello. */
export interface JoinReport {
  joinSource: JoinSource;
  pageKind: PageKind;
  /** From the game's call to join (or, coming back, from the drop) to this hello; null when it didn't say. */
  joinDurationMs: number | null;
  /** Which try at this join the hello is: 1 for the first. */
  tryCount: number;
  /** Coming back: how long the player was out, from their side; null on a first join. */
  dropDurationMs: number | null;
  dropCause: DropCause | null;
  /**
   * The page's link named a room the game never tried, and the game joined this one, a code of its own, instead: how that link
   * came (the hello's unusedLinkJoinSource). null otherwise.
   */
  unusedLinkJoinSource: JoinSource | null;
}

/** The ways a link brings a player to a room: what an unused link can have been. */
const LINK_JOIN_SOURCES: readonly JoinSource[] = ["friend_status", "invite", "room_link", "room_list"];
/** A hello's unusedLinkJoinSource. Beside the join report, not in it: a room that doesn't know a hello's field leaves it alone. */
export const UNUSED_LINK_JOIN_SOURCE_SHAPE = orNothing(oneOfWords(...LINK_JOIN_SOURCES));
/** Counted with the joins that didn't land: the game joined a room of its own in place of the one the player's link named. */
export const LINK_NOT_USED_CODE = "link_not_used";

/** The join report's shape in a hello: closed, every field its own. */
export const JOIN_REPORT_SHAPE: DoorShape = fieldsOf({
  joinSource: oneOfWords(...JOIN_SOURCES),
  pageKind: oneOfWords(...PAGE_KINDS),
  joinDurationMs: orNothing(integer(0, Number.MAX_SAFE_INTEGER)),
  tryCount: integer(1, Number.MAX_SAFE_INTEGER),
  dropDurationMs: orNothing(integer(0, Number.MAX_SAFE_INTEGER)),
  dropCause: orNothing(oneOfWords(...DROP_CAUSES)),
});

const NO_JOIN_REPORT: JoinReport = { joinSource: "unknown", pageKind: "unknown", joinDurationMs: null, tryCount: 1, dropDurationMs: null, dropCause: null, unusedLinkJoinSource: null };

const durationOf = (sent: unknown): number | null => (typeof sent === "number" && Number.isFinite(sent) && sent >= 0 ? Math.min(MAXIMUM_REPORTED_DURATION_MS, Math.round(sent)) : null);

/** The join report a hello carried, tidied: a game that sent none (an older SDK) counts as unknown, never as a failure. */
export function readJoinReport(sent: unknown, sentUnusedLinkJoinSource: unknown = null): JoinReport {
  const unusedLinkJoinSource = LINK_JOIN_SOURCES.includes(sentUnusedLinkJoinSource as JoinSource) ? (sentUnusedLinkJoinSource as JoinSource) : null;
  if (!sent || typeof sent !== "object") return { ...NO_JOIN_REPORT, unusedLinkJoinSource };
  const said = sent as Record<string, unknown>;
  return {
    unusedLinkJoinSource,
    joinSource: JOIN_SOURCES.includes(said.joinSource as JoinSource) ? (said.joinSource as JoinSource) : "unknown",
    pageKind: PAGE_KINDS.includes(said.pageKind as PageKind) ? (said.pageKind as PageKind) : "unknown",
    joinDurationMs: durationOf(said.joinDurationMs),
    tryCount: typeof said.tryCount === "number" && said.tryCount >= 1 ? Math.min(MAXIMUM_REPORTED_TRY_COUNT, Math.floor(said.tryCount)) : 1,
    dropDurationMs: durationOf(said.dropDurationMs),
    dropCause: DROP_CAUSES.includes(said.dropCause as DropCause) ? (said.dropCause as DropCause) : null,
  };
}

/**
 * Join failures a rule made and said: the room was full or over, the game turned the player away, the account can't
 * play it. Every other code is a join that should have worked.
 */
export const JOIN_REFUSAL_CODES: readonly string[] = ["room_full", "room_closed", "ended", "kept_out", "refused", "room_not_running", "hosting_paused", "rented_share_used", "account_needed", "game_not_open_to_player", "blocked_player_here", "spectators_full", "already_playing", "game_unavailable"];

/** Players' stays in rooms, by one way in. */
export interface StayCounts {
  /** Joins that landed: each starts a stay. */
  stayCount: number;
  /** Stays with a slow or retried join, a felt drop or a rewind: each counted once. */
  troubledStayCount: number;
  slowJoinCount: number;
  /** The joins that said how long they took, and their time together. */
  timedJoinCount: number;
  joinDurationTotalMs: number;
  dropCount: number;
  /** Drops the player was back from within FELT_DROP_DURATION_MS, and the slower ones. */
  quickComebackCount: number;
  slowComebackCount: number;
  comebackDurationTotalMs: number;
  /** Drops nobody came back from within COMEBACK_WAIT_MS. */
  dropNotResumedCount: number;
  /** Players in a match as it rewound. */
  rewoundPlayerCount: number;
}

/** What happened to rooms themselves. */
export interface RoomEventCounts {
  /** The room's object started again under a running match. */
  roomRestartCount: number;
  /** Times a match went back in time, and by how much together. */
  rewindCount: number;
  rewoundDurationMs: number;
  /** The room lost its copy of the game server, and how long its ticks were held up together. */
  copyLossCount: number;
  copyLossPauseDurationMs: number;
  versionSwitchCount: number;
}

/** A room's counts since it last wrote them, with what it remembers of each player between writes. */
export interface ReliabilityCounts {
  /** By `${joinSource} ${pageKind}`. */
  stayCounts: Record<string, StayCounts>;
  /** How many joins failed, by `${joinSource} ${pageKind} ${errorCode}`. */
  joinFailureCounts: Record<string, number>;
  events: RoomEventCounts;
  /** Each player in the room: the way in their stay is counted under, whether it's troubled yet, and when their connection went. */
  playerStays: Record<string, { key: string; isTroubled: boolean; droppedAtMs: number | null }>;
}

const noStayCounts = (): StayCounts => ({ stayCount: 0, troubledStayCount: 0, slowJoinCount: 0, timedJoinCount: 0, joinDurationTotalMs: 0, dropCount: 0, quickComebackCount: 0, slowComebackCount: 0, comebackDurationTotalMs: 0, dropNotResumedCount: 0, rewoundPlayerCount: 0 });
const noRoomEventCounts = (): RoomEventCounts => ({ roomRestartCount: 0, rewindCount: 0, rewoundDurationMs: 0, copyLossCount: 0, copyLossPauseDurationMs: 0, versionSwitchCount: 0 });

export const noReliabilityCounts = (): ReliabilityCounts => ({ stayCounts: {}, joinFailureCounts: {}, events: noRoomEventCounts(), playerStays: {} });

const keyOf = (report: Pick<JoinReport, "joinSource" | "pageKind">) => `${report.joinSource} ${report.pageKind}`;
const stayCountsAt = (counts: ReliabilityCounts, key: string): StayCounts => (counts.stayCounts[key] ??= noStayCounts());

/** A stay is troubled once, however much goes wrong in it. */
function mar(counts: ReliabilityCounts, playerId: string): void {
  const stay = counts.playerStays[playerId];
  if (!stay || stay.isTroubled) return;
  stay.isTroubled = true;
  stayCountsAt(counts, stay.key).troubledStayCount++;
}

/** A player got in. isComeback: the match already had them, so this hello ends a drop and starts no new stay. */
export function noteJoin(counts: ReliabilityCounts, playerId: string, report: JoinReport, isComeback: boolean, nowMs: number): void {
  const known = counts.playerStays[playerId];
  if (isComeback) {
    // A room that slept or restarted forgot the stay: it carries on under the way in this hello names.
    const stay = known ?? (counts.playerStays[playerId] = { key: keyOf(report), isTroubled: false, droppedAtMs: null });
    const stayCounts = stayCountsAt(counts, stay.key);
    const isDropSaid = report.dropDurationMs !== null && report.dropCause !== "walked_away";
    // Still in the match with no drop on either side: a second tab, a reload, a player back from walking away. Nothing to count.
    if (stay.droppedAtMs === null && !isDropSaid) return;
    // A drop the room never heard (the old connection still looked open, or the room restarted) is counted as it ends.
    if (stay.droppedAtMs === null) stayCounts.dropCount++;
    const outDurationMs = isDropSaid ? report.dropDurationMs! : Math.max(0, nowMs - stay.droppedAtMs!);
    stay.droppedAtMs = null;
    stayCounts.comebackDurationTotalMs += outDurationMs;
    if (outDurationMs > FELT_DROP_DURATION_MS) {
      stayCounts.slowComebackCount++;
      mar(counts, playerId);
    } else stayCounts.quickComebackCount++;
    return;
  }
  // The player's link named another room, which the game never tried: that join didn't land, under the way the link came.
  if (report.unusedLinkJoinSource) noteJoinFailure(counts, { joinSource: report.unusedLinkJoinSource, pageKind: report.pageKind }, LINK_NOT_USED_CODE);
  const key = keyOf(report);
  counts.playerStays[playerId] = { key, isTroubled: false, droppedAtMs: null };
  const stayCounts = stayCountsAt(counts, key);
  stayCounts.stayCount++;
  if (report.joinDurationMs !== null) {
    stayCounts.timedJoinCount++;
    stayCounts.joinDurationTotalMs += report.joinDurationMs;
  }
  if (report.tryCount > 1 || (report.joinDurationMs ?? 0) > SLOW_JOIN_DURATION_MS) {
    stayCounts.slowJoinCount++;
    mar(counts, playerId);
  }
}

/** A hello the room turned away, by its error code. */
export function noteJoinFailure(counts: ReliabilityCounts, report: Pick<JoinReport, "joinSource" | "pageKind">, errorCode: string): void {
  const key = `${keyOf(report)} ${errorCode}`;
  counts.joinFailureCounts[key] = (counts.joinFailureCounts[key] ?? 0) + 1;
}

/** A player's connection went without their game closing it. */
export function noteDrop(counts: ReliabilityCounts, playerId: string, nowMs: number): void {
  const stay = counts.playerStays[playerId];
  if (!stay || stay.droppedAtMs !== null) return;
  stay.droppedAtMs = nowMs;
  stayCountsAt(counts, stay.key).dropCount++;
}

/** A player left for good (their game closed the connection, a kick, the match's end): the room remembers nothing more of them. */
export function noteLeft(counts: ReliabilityCounts, playerId: string): void {
  delete counts.playerStays[playerId];
}

/** Drops nobody came back from in time: counted as not resumed, and forgotten. */
export function settleDrops(counts: ReliabilityCounts, nowMs: number): void {
  for (const [playerId, stay] of Object.entries(counts.playerStays)) {
    if (stay.droppedAtMs === null || nowMs - stay.droppedAtMs < COMEBACK_WAIT_MS) continue;
    stayCountsAt(counts, stay.key).dropNotResumedCount++;
    delete counts.playerStays[playerId];
  }
}

/** The match went back rewoundDurationMs, under these players. */
export function noteRewind(counts: ReliabilityCounts, rewoundDurationMs: number, playerIds: readonly string[]): void {
  // A room nobody was playing in went back for nobody.
  if (!(rewoundDurationMs > 0) || !playerIds.length) return;
  counts.events.rewindCount++;
  counts.events.rewoundDurationMs += Math.round(rewoundDurationMs);
  for (const playerId of playerIds) {
    // A room that restarted may have forgotten how this player came: their stay goes on as unknown.
    const stay = (counts.playerStays[playerId] ??= { key: keyOf(NO_JOIN_REPORT), isTroubled: false, droppedAtMs: null });
    stayCountsAt(counts, stay.key).rewoundPlayerCount++;
    if (rewoundDurationMs > FELT_REWIND_DURATION_MS) mar(counts, playerId);
  }
}

export function noteRoomRestart(counts: ReliabilityCounts): void {
  counts.events.roomRestartCount++;
}

export function noteCopyLoss(counts: ReliabilityCounts, pauseDurationMs: number | null): void {
  counts.events.copyLossCount++;
  counts.events.copyLossPauseDurationMs += Math.max(0, Math.round(pauseDurationMs ?? 0));
}

export function noteVersionSwitch(counts: ReliabilityCounts): void {
  counts.events.versionSwitchCount++;
}

/** One way in's counts, as a row. */
export interface StayCountsRow extends StayCounts {
  joinSource: JoinSource;
  pageKind: PageKind;
}

/** What a room has to write: nothing in it means nothing happened. */
export interface ReliabilityRows {
  stays: StayCountsRow[];
  joinFailures: { joinSource: JoinSource; pageKind: PageKind; errorCode: string; failureCount: number }[];
  events: RoomEventCounts | null;
}

/** Takes what's counted, leaving the counts empty and each player's stay as it is. */
export function takeReliabilityRows(counts: ReliabilityCounts): ReliabilityRows {
  const stays = Object.entries(counts.stayCounts)
    .filter(([, row]) => Object.values(row).some(Boolean))
    .map(([key, row]) => {
      const [joinSource, pageKind] = key.split(" ") as [JoinSource, PageKind];
      return { joinSource, pageKind, ...row };
    });
  const joinFailures = Object.entries(counts.joinFailureCounts).map(([key, failureCount]) => {
    const [joinSource, pageKind, errorCode] = key.split(" ") as [JoinSource, PageKind, string];
    return { joinSource, pageKind, errorCode, failureCount };
  });
  const events = Object.values(counts.events).some(Boolean) ? counts.events : null;
  counts.stayCounts = {};
  counts.joinFailureCounts = {};
  counts.events = noRoomEventCounts();
  return { stays, joinFailures, events };
}

export const hasReliabilityRows = (counts: ReliabilityCounts): boolean => Object.keys(counts.joinFailureCounts).length > 0 || Object.values(counts.events).some(Boolean) || Object.values(counts.stayCounts).some((row) => Object.values(row).some(Boolean));

/** Every way in's counts together, for a server that keeps no table of them (the Node runner, the local bench). */
export interface ReliabilityTotals extends StayCounts {
  /** Joins that should have worked and didn't, and the ones a rule turned down (JOIN_REFUSAL_CODES). */
  failedJoinCount: number;
  refusedJoinCount: number;
}

export const noReliabilityTotals = (): ReliabilityTotals => ({ ...noStayCounts(), failedJoinCount: 0, refusedJoinCount: 0 });

/** Adds what a room took (takeReliabilityRows) to a server's totals. */
export function addReliabilityRows(totals: ReliabilityTotals, rows: ReliabilityRows): void {
  for (const row of rows.stays) {
    for (const name of Object.keys(noStayCounts()) as (keyof StayCounts)[]) totals[name] += row[name];
  }
  for (const failure of rows.joinFailures) {
    if (JOIN_REFUSAL_CODES.includes(failure.errorCode)) totals.refusedJoinCount += failure.failureCount;
    else totals.failedJoinCount += failure.failureCount;
  }
}

/** The share of tries to play in a room that went well, as Zaisma counts it (reliability_pct), to one decimal; null with nothing counted. */
export function reliabilityPctOf(totals: Pick<ReliabilityTotals, "stayCount" | "troubledStayCount" | "failedJoinCount">): number | null {
  const tryCount = totals.stayCount + totals.failedJoinCount;
  return tryCount ? Math.round(((totals.stayCount - totals.troubledStayCount) / tryCount) * 1000) / 10 : null;
}

/** One line for a server's log on what happened in its rooms since the totals it last logged; null when nothing did. */
export function reliabilityLogLine(totals: ReliabilityTotals, loggedTotals: ReliabilityTotals): string | null {
  const added = (name: keyof ReliabilityTotals) => totals[name] - loggedTotals[name];
  if (!(Object.keys(totals) as (keyof ReliabilityTotals)[]).some((name) => added(name) > 0)) return null;
  const parts = [`${added("stayCount")} joined (${added("slowJoinCount")} took over ${SLOW_JOIN_DURATION_MS / 1000} s)`, `${added("failedJoinCount")} joins failed`, `${added("refusedJoinCount")} turned down by a rule`];
  if (added("dropCount") || added("dropNotResumedCount")) parts.push(`${added("dropCount")} drops (${added("quickComebackCount")} back within a second, ${added("slowComebackCount")} later, ${added("dropNotResumedCount")} never)`);
  return `Rooms since the last line: ${parts.join(", ")}. Since the start: ${reliabilityPctOf(totals) ?? 100}% of ${totals.stayCount + totals.failedJoinCount} tries joined and played without trouble.`;
}
