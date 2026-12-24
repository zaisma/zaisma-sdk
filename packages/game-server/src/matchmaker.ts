import { isRoomCode, roomCode as generateDefaultRoomCode } from "./names.ts";
import { tidyRoomInfo } from "./room.ts";

/**
 * Shared server-side matchmaker: one single-threaded registry per game that assigns seats for
 * quickJoin on both Zaisma's rooms (apps/rooms/src/matchmaker-object.ts) and a developer's own Node
 * server (packages/game-server/bin/node.js).
 *
 * A crowd arriving in the same millisecond is serialized here: each caller receives a short-lived seat
 * hold (seatHoldId) that counts against the room's capacity immediately, so nobody races for the last
 * seat and overflow players fill the next room together instead of each opening an empty room of their
 * own. A party reserves all of its seats atomically under one hold and routes every member into the
 * same room. Rooms report live counts back alongside the seatHoldIds they consumed, swapping each hold
 * for real seated players (and room-held party seats) atomically with no double-counting.
 */

export const MATCHMAKER_LIMITS = {
  /** How long a solo quick-join seat hold lasts before expiring if the player never connects. */
  seatHoldDurationMs: 15_000,
  /** How long a party's held seats last while its other members arrive. */
  partySeatHoldDurationMs: 45_000,
  /** Most members a party may hold seats for together (matches PARTY_LIMITS.maximumMemberCount). */
  maximumPartyMemberCount: 16,
  /** How long a pending (not-yet-reported) room survives after its last hold disappears. */
  pendingRoomExpireMs: 15_000,
  /** Reported non-kept rooms older than this without an update are dropped (matches ROOM_STALE_MS). */
  roomStaleMs: 2 * 60 * 60_000,
  /** Rooms within this many ms of the fastest measured ping count as equally fast (matches SDK). */
  samePingDurationMs: 20,
  /** Rooms within this distance of the closest coordinate-estimated hint count as equally close (1,000 km). */
  sameDistanceM: 1_000_000,
  /** Server-held cap on rooms tracked per game in memory. */
  maximumTrackedRoomCount: 2000,
  /** Server-held cap on concurrent active seat holds per game. */
  maximumActiveHoldCount: 5000,
  /** Server-held cap on concurrent unconfirmed solo holds from one address, so one caller can't exhaust rooms while a school or crowd test still fits. */
  maximumUnconfirmedHoldCountPerAddress: 200,
  /** Most excluded room codes one quick-join call may list. */
  maximumExcludedRoomCodeCount: 20,
  /** Most measured location-hint pings one quick-join call may send. */
  maximumPingHintCount: 10,
  /** Upper bound on a measured ping duration accepted from a client. */
  maximumPingDurationMs: 60_000,
  /** Most game versions whose learned maximumPlayerCount is kept in storage. */
  maximumKnownVersionCount: 20,
} as const;

/** Continent codes accepted by quickJoin's region filter, matching @zaisma/core's CONTINENTS. */
export const MATCHMAKER_REGIONS = ["AF", "AN", "AS", "EU", "NA", "OC", "SA"] as const;
export type MatchmakerRegion = (typeof MATCHMAKER_REGIONS)[number];

/** Parts of Cloudflare's network that rooms report as locationHint, matching @zaisma/core's LOCATION_HINTS. */
export const MATCHMAKER_LOCATION_HINTS = ["wnam", "enam", "sam", "weur", "eeur", "apac-ne", "apac-se", "oc", "afr", "me"] as const;
export type MatchmakerLocationHint = (typeof MATCHMAKER_LOCATION_HINTS)[number];

/** Approximate centre of each location hint in degrees, used when a caller has no measured pings yet. */
const LOCATION_HINT_COORDINATES: Readonly<Record<MatchmakerLocationHint, readonly [number, number]>> = {
  wnam: [37.5, -121.0],
  enam: [39.0, -77.5],
  sam: [-23.5, -46.6],
  weur: [50.1, 8.7],
  eeur: [52.2, 21.0],
  "apac-ne": [35.7, 139.7],
  "apac-se": [1.35, 103.8],
  oc: [-33.9, 151.2],
  afr: [-26.2, 28.0],
  me: [25.2, 55.3],
};

/** Default location hint for each continent when no coordinates are available. */
const DEFAULT_HINT_BY_CONTINENT: Readonly<Record<string, MatchmakerLocationHint>> = {
  NA: "enam",
  SA: "sam",
  EU: "weur",
  AS: "apac-se",
  OC: "oc",
  AF: "afr",
  AN: "oc",
};

const EARTH_RADIUS_M = 6_371_000;
const RADIANS_PER_DEGREE_NUMBER = Math.PI / 180;

export const isMatchmakerRegion = (given: unknown): given is MatchmakerRegion => typeof given === "string" && (MATCHMAKER_REGIONS as readonly string[]).includes(given);
export const isMatchmakerLocationHint = (given: unknown): given is MatchmakerLocationHint => typeof given === "string" && (MATCHMAKER_LOCATION_HINTS as readonly string[]).includes(given);

/** A single measured ping from the caller to one Cloudflare location hint. */
export interface LocationHintPing {
  locationHint: MatchmakerLocationHint;
  pingDurationMs: number;
}

/** An active seat hold inside one room. Holds 1 seat for solo quick-join, or a party's seats together. */
export interface MatchmakerSeatHold {
  seatHoldId: string;
  seatCount: number;
  /** Optional caller key (playerId when known) so repeat solo calls from the same player replace their prior hold. */
  holderKey: string | null;
  /** Optional party tag ID for a group hold shared by every member of the party. */
  partyTagId: string | null;
  /** Optional address key (IP) for server-held unconfirmed-hold limiting; kept in memory only. */
  addressKey: string | null;
  /** Optional specific player IDs whose seats are held. */
  playerIds: string[] | null;
  createdAtMs: number;
  expiresAtMs: number;
}

/** Where a party was matched, kept while its hold is active or the room holds the remaining seats. */
interface PartyAssignment {
  roomCode: string;
  seatHoldId: string | null;
  seatCount: number;
  assignedHolderKeys: Set<string>;
  expiresAtMs: number;
}

/** A room tracked by the matchmaker. */
export interface MatchmakerRoom {
  roomCode: string;
  playerCount: number;
  /** Seats held by the room itself (away players, room.moveTo expected seats, reconnecting dropped players). */
  roomHeldSeatCount: number;
  maximumPlayerCount: number;
  isOpen: boolean;
  isListed: boolean;
  isKept: boolean;
  labels: Record<string, string>;
  country: string | null;
  continent: string | null;
  locationHint: MatchmakerLocationHint | null;
  versionId: string | null;
  createdAtMs: number;
  /** When the room itself last reported its real counts; null while freshly allocated by the matchmaker. */
  reportedAtMs: number | null;
  updatedAtMs: number;
  holds: Map<string, MatchmakerSeatHold>;
}

/** A live room snapshot reported by a Room Durable Object, live_rooms seed, or Node runner room. */
export interface MatchmakerRoomReport {
  roomCode: string;
  playerCount: number;
  roomHeldSeatCount: number;
  maximumPlayerCount: number;
  isOpen: boolean;
  isListed: boolean;
  isKept: boolean;
  labels: Record<string, string>;
  country: string | null;
  continent: string | null;
  locationHint: MatchmakerLocationHint | null;
  versionId: string | null;
  createdAtMs?: number;
  updatedAtMs?: number;
  /** True when the room emptied (and isn't kept) or ended, so it should be dropped from the pool. */
  isRemoved?: boolean;
  /** Seat hold IDs whose players just landed in this room and are now counted in playerCount. */
  consumedSeatHoldIds?: readonly string[];
  /** Seat hold IDs refused at this room so their held seats return to the pool immediately. */
  releasedSeatHoldIds?: readonly string[];
}

/** What one quick-join request brings to the matchmaker. */
export interface MatchmakerAsk {
  /** Optional continent filter ("EU", "NA", ...). */
  region?: MatchmakerRegion | null;
  /** Optional labels filter; new rooms allocated for this ask get these labels. */
  labels?: Record<string, string> | null;
  /** Whether a newly created room should be listed for other players to join (true by default). */
  isListed?: boolean;
  /** The game version the caller's tab runs (null for relay / Node server / unknown). */
  callerVersionId?: string | null;
  /** The game's live version for sandboxed games (null for relay / Node server). */
  liveVersionId?: string | null;
  /** Rooms this caller already tried and wants skipped (e.g. linked room, room_full, blocked_player_here). */
  excludedRoomCodes?: readonly string[];
  /** A prior seat hold ID to release atomically before picking the next room. */
  releaseSeatHoldId?: string | null;
  /** Caller's location from Cloudflare cf headers, when known. */
  country?: string | null;
  continent?: string | null;
  latitudeDeg?: number | null;
  longitudeDeg?: number | null;
  /** Caller's already-measured pings to location hints, if any. */
  locationHintPings?: readonly LocationHintPing[];
  /** When true, only match an existing room; if none fits, return no_existing_room instead of allocating a new one. */
  isExistingRoomOnly?: boolean;
  /** Optional caller identity (playerId) so repeat asks replace their prior hold. */
  holderKey?: string | null;
  /** Optional address key (IP) for the per-address unconfirmed hold cap. */
  addressKey?: string | null;
  /** Optional game-scoped party tag ID so a party reserves seats and joins one room together. */
  partyTagId?: string | null;
  /** Number of members in the party (clamped to maximumPartyMemberCount). */
  partyMemberCount?: number;
  /** Seats needed together (1 for solo quickJoin; overridden by partyMemberCount when partyTagId is set). */
  seatCount?: number;
  /** Optional specific player IDs for a group hold. */
  playerIds?: readonly string[] | null;
  /** Optional custom hold duration (capped by server). */
  seatHoldDurationMs?: number;
}

export type MatchmakerOutcome =
  | {
      status: "matched";
      roomCode: string;
      /** True when this call allocated a brand-new room code. */
      isNewRoom: boolean;
      /** True while the room was allocated by the matchmaker and hasn't confirmed open yet (so any matched player may open it without strict_join). */
      isOpeningRoom: boolean;
      seatHoldId: string | null;
      seatHoldDurationMs: number | null;
    }
  | { status: "no_existing_room" }
  | { status: "slow_down" };

export interface KnownCapacities {
  maximumPlayerCountByVersion: Record<string, number>;
  lastMaximumPlayerCount: number | null;
}

export interface MatchmakerCoreOptions {
  defaultMaximumPlayerCount: number;
  generateRoomCode?: () => string;
  generateSeatHoldId?: () => string;
  knownCapacities?: KnownCapacities;
  onCapacityLearned?: (capacities: KnownCapacities) => void;
}

/** Generates a seat hold ID matching Zaisma's ID format (`seat_hold_<random>`). */
export function newSeatHoldId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `seat_hold_${Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 20)}`;
}

/** Normalizes a label key or value for case-insensitive comparison, matching packages/core/src/rooms.ts. */
const sameLabelText = (first: string, second: string): boolean => first.localeCompare(second, "en", { sensitivity: "base" }) === 0;

/** Canonical fingerprint of a room's labels for exact matching against pending (unopened) rooms. */
function normalizedLabelsKey(labels: Record<string, string>): string {
  return Object.entries(labels)
    .map(([labelName, labelValue]) => `${labelName.toLowerCase()}=${labelValue.toLowerCase()}`)
    .sort()
    .join("\n");
}

/** Whether a room's labels contain every requested label (case-insensitive, identical to listRooms). */
function roomMatchesLabels(roomLabels: Record<string, string>, wantedLabels: readonly [string, string][]): boolean {
  return wantedLabels.every(([wantedName, wantedValue]) =>
    Object.entries(roomLabels).some(([roomName, roomValue]) => sameLabelText(roomName, wantedName) && sameLabelText(roomValue, wantedValue)),
  );
}

/** Great-circle distance between two latitude/longitude pairs in metres. */
function distanceM(firstLatitudeDeg: number, firstLongitudeDeg: number, secondLatitudeDeg: number, secondLongitudeDeg: number): number {
  const deltaLatitudeRad = (secondLatitudeDeg - firstLatitudeDeg) * RADIANS_PER_DEGREE_NUMBER;
  const deltaLongitudeRad = (secondLongitudeDeg - firstLongitudeDeg) * RADIANS_PER_DEGREE_NUMBER;
  const sinHalfLatitudeNumber = Math.sin(deltaLatitudeRad / 2);
  const sinHalfLongitudeNumber = Math.sin(deltaLongitudeRad / 2);
  const haversineNumber = sinHalfLatitudeNumber * sinHalfLatitudeNumber + Math.cos(firstLatitudeDeg * RADIANS_PER_DEGREE_NUMBER) * Math.cos(secondLatitudeDeg * RADIANS_PER_DEGREE_NUMBER) * sinHalfLongitudeNumber * sinHalfLongitudeNumber;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(haversineNumber), Math.sqrt(Math.max(0, 1 - haversineNumber)));
}

/** Infers the nearest location hint from a caller's coordinates or continent, for tagging a newly allocated room before findLocationHint finishes. */
export function inferLocationHint(continent: string | null | undefined, latitudeDeg: number | null | undefined, longitudeDeg: number | null | undefined): MatchmakerLocationHint | null {
  if (typeof latitudeDeg === "number" && Number.isFinite(latitudeDeg) && typeof longitudeDeg === "number" && Number.isFinite(longitudeDeg)) {
    let bestLocationHint: MatchmakerLocationHint | null = null;
    let bestDistanceM = Infinity;
    for (const hint of MATCHMAKER_LOCATION_HINTS) {
      const [hintLatitudeDeg, hintLongitudeDeg] = LOCATION_HINT_COORDINATES[hint];
      const measuredDistanceM = distanceM(latitudeDeg, longitudeDeg, hintLatitudeDeg, hintLongitudeDeg);
      if (measuredDistanceM < bestDistanceM) {
        bestDistanceM = measuredDistanceM;
        bestLocationHint = hint;
      }
    }
    return bestLocationHint;
  }
  return continent && continent in DEFAULT_HINT_BY_CONTINENT ? DEFAULT_HINT_BY_CONTINENT[continent]! : null;
}

/** Cleans arbitrary client-provided labels using the same limits as RoomCore. */
export function cleanMatchmakerLabels(given: unknown): Record<string, string> {
  if (!given || typeof given !== "object" || Array.isArray(given)) return {};
  return tidyRoomInfo({ labels: given as Record<string, string> }).labels ?? {};
}

export class MatchmakerCore {
  private readonly rooms = new Map<string, MatchmakerRoom>();
  private readonly roomCodeByHoldId = new Map<string, string>();
  private readonly partyAssignments = new Map<string, PartyAssignment>();
  private readonly defaultMaximumPlayerCount: number;
  private readonly generateRoomCode: () => string;
  private readonly generateSeatHoldId: () => string;
  private readonly onCapacityLearned?: (capacities: KnownCapacities) => void;
  private maximumPlayerCountByVersion: Record<string, number>;
  private lastMaximumPlayerCount: number | null;

  constructor(options: MatchmakerCoreOptions) {
    this.defaultMaximumPlayerCount = Math.max(1, Math.floor(options.defaultMaximumPlayerCount));
    this.generateRoomCode = options.generateRoomCode ?? generateDefaultRoomCode;
    this.generateSeatHoldId = options.generateSeatHoldId ?? newSeatHoldId;
    this.onCapacityLearned = options.onCapacityLearned;
    this.maximumPlayerCountByVersion = { ...(options.knownCapacities?.maximumPlayerCountByVersion ?? {}) };
    this.lastMaximumPlayerCount = options.knownCapacities?.lastMaximumPlayerCount ?? null;
  }

  /** Current learned capacities for persistence across Durable Object restarts. */
  knownCapacities(): KnownCapacities {
    return {
      maximumPlayerCountByVersion: { ...this.maximumPlayerCountByVersion },
      lastMaximumPlayerCount: this.lastMaximumPlayerCount,
    };
  }

  /** Number of tracked rooms right now (for tests and diagnostics). */
  get trackedRoomCount(): number {
    return this.rooms.size;
  }

  /** Total active matchmaker seat holds across all rooms (for tests and diagnostics). */
  get activeHoldCount(): number {
    return this.roomCodeByHoldId.size;
  }

  /** Snapshot of a tracked room by code, or null. */
  roomSnapshot(roomCode: string, nowMs = Date.now()): { playerCount: number; roomHeldSeatCount: number; matchmakerHeldSeatCount: number; maximumPlayerCount: number; isOpen: boolean; isListed: boolean; reportedAtMs: number | null } | null {
    this.pruneExpired(nowMs);
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    return {
      playerCount: room.playerCount,
      roomHeldSeatCount: room.roomHeldSeatCount,
      matchmakerHeldSeatCount: this.heldSeatCountOf(room),
      maximumPlayerCount: room.maximumPlayerCount,
      isOpen: room.isOpen,
      isListed: room.isListed,
      reportedAtMs: room.reportedAtMs,
    };
  }

  /**
   * Seeds the matchmaker from D1 live_rooms rows on wake. Never overwrites a room that already has a
   * fresher in-memory report or drops active seat holds.
   */
  seedFromRows(rows: readonly MatchmakerRoomReport[], nowMs = Date.now()): void {
    for (const row of rows) {
      if (!isRoomCode(row.roomCode) || row.isRemoved) continue;
      const existing = this.rooms.get(row.roomCode);
      const rowUpdatedAtMs = row.updatedAtMs ?? nowMs;
      if (existing && existing.reportedAtMs !== null && existing.reportedAtMs >= rowUpdatedAtMs) continue;
      this.learnCapacity(row.versionId, row.maximumPlayerCount);
      const holds = existing ? existing.holds : new Map<string, MatchmakerSeatHold>();
      this.rooms.set(row.roomCode, {
        roomCode: row.roomCode,
        playerCount: Math.max(0, Math.floor(row.playerCount)),
        roomHeldSeatCount: Math.max(0, Math.floor(row.roomHeldSeatCount)),
        maximumPlayerCount: Math.max(1, Math.floor(row.maximumPlayerCount)),
        isOpen: row.isOpen,
        isListed: row.isListed,
        isKept: row.isKept,
        labels: { ...row.labels },
        country: row.country,
        continent: row.continent,
        locationHint: row.locationHint,
        versionId: row.versionId,
        createdAtMs: row.createdAtMs ?? existing?.createdAtMs ?? rowUpdatedAtMs,
        reportedAtMs: rowUpdatedAtMs,
        updatedAtMs: Math.max(rowUpdatedAtMs, existing?.updatedAtMs ?? 0),
        holds,
      });
    }
    this.pruneExpired(nowMs);
  }

  /**
   * Updates one room from its own authoritative report, consuming any seatHoldIds that just joined
   * and releasing any seatHoldIds that were turned away.
   */
  reportRoom(report: MatchmakerRoomReport, nowMs = Date.now()): void {
    if (!isRoomCode(report.roomCode)) return;
    if (report.consumedSeatHoldIds?.length) {
      // Consuming a party hold means the room itself now holds the remaining party seats in roomHeldSeatCount;
      // keep the party's room assignment pointer so other party members calling quickJoin still land there.
      for (const seatHoldId of report.consumedSeatHoldIds) this.deleteHoldById(seatHoldId, true);
    }
    if (report.releasedSeatHoldIds?.length) {
      for (const seatHoldId of report.releasedSeatHoldIds) this.deleteHoldById(seatHoldId, false);
    }
    if (report.isRemoved) {
      this.removeRoom(report.roomCode);
      return;
    }
    this.learnCapacity(report.versionId, report.maximumPlayerCount);
    const existing = this.rooms.get(report.roomCode);
    const holds = existing ? existing.holds : new Map<string, MatchmakerSeatHold>();
    // Unlisted rooms are never matched into; drop them once any lingering holds are gone.
    if (!report.isListed) {
      this.removeRoom(report.roomCode);
      return;
    }
    if (!report.isOpen) this.clearPartyAssignmentsForRoom(report.roomCode);
    const updatedAtMs = report.updatedAtMs ?? nowMs;
    this.rooms.set(report.roomCode, {
      roomCode: report.roomCode,
      playerCount: Math.max(0, Math.floor(report.playerCount)),
      roomHeldSeatCount: Math.max(0, Math.floor(report.roomHeldSeatCount)),
      maximumPlayerCount: Math.max(1, Math.floor(report.maximumPlayerCount)),
      isOpen: report.isOpen,
      isListed: report.isListed,
      isKept: report.isKept,
      labels: { ...report.labels },
      country: report.country ?? existing?.country ?? null,
      continent: report.continent ?? existing?.continent ?? null,
      locationHint: report.locationHint ?? existing?.locationHint ?? null,
      versionId: report.versionId,
      createdAtMs: report.createdAtMs ?? existing?.createdAtMs ?? updatedAtMs,
      reportedAtMs: updatedAtMs,
      updatedAtMs: Math.max(updatedAtMs, existing?.updatedAtMs ?? 0),
      holds,
    });
    this.enforceRoomCap(nowMs);
  }

  /** Releases one seat hold immediately (for example after a client retries or cancels). */
  releaseSeatHold(seatHoldId: string, nowMs = Date.now()): boolean {
    const isDeleted = this.deleteHoldById(seatHoldId, false);
    this.pruneExpired(nowMs);
    return isDeleted;
  }

  /** Removes a room from the matchmaker (e.g. emptied or ended). */
  removeRoom(roomCode: string): void {
    const existing = this.rooms.get(roomCode);
    if (!existing) return;
    for (const seatHoldId of existing.holds.keys()) this.roomCodeByHoldId.delete(seatHoldId);
    this.rooms.delete(roomCode);
    this.clearPartyAssignmentsForRoom(roomCode);
  }

  /**
   * Assigns a room and reserves a seat hold atomically.
   * Crowds arriving at once fill existing open rooms to capacity, then fill the next allocated room together.
   */
  match(ask: MatchmakerAsk, nowMs = Date.now()): MatchmakerOutcome {
    this.pruneExpired(nowMs);
    if (ask.releaseSeatHoldId) this.deleteHoldById(ask.releaseSeatHoldId, false);
    if (ask.holderKey) this.releaseHoldsForHolder(ask.holderKey);

    const partyTagId = typeof ask.partyTagId === "string" && ask.partyTagId ? ask.partyTagId : null;
    const rawPartyMemberCount = partyTagId ? Math.max(1, Math.min(MATCHMAKER_LIMITS.maximumPartyMemberCount, Math.floor(ask.partyMemberCount ?? ask.seatCount ?? 1))) : 1;
    const isPartyGroup = partyTagId !== null && rawPartyMemberCount >= 2;
    const neededSeatCount = isPartyGroup ? rawPartyMemberCount : Math.max(1, Math.min(MATCHMAKER_LIMITS.maximumPartyMemberCount, Math.floor(ask.seatCount ?? 1)));
    const defaultDurationMs = isPartyGroup ? MATCHMAKER_LIMITS.partySeatHoldDurationMs : MATCHMAKER_LIMITS.seatHoldDurationMs;
    const seatHoldDurationMs = Math.max(1000, Math.min(60_000, Math.floor(ask.seatHoldDurationMs ?? defaultDurationMs)));
    const addressKey = ask.addressKey ?? null;

    const region = ask.region && isMatchmakerRegion(ask.region) ? ask.region : null;
    const labels = cleanMatchmakerLabels(ask.labels);
    const wantedLabels = Object.entries(labels);
    const wantedLabelsKey = normalizedLabelsKey(labels);
    const excluded = new Set((ask.excludedRoomCodes ?? []).slice(0, MATCHMAKER_LIMITS.maximumExcludedRoomCodeCount).filter(isRoomCode));
    const liveVersionId = ask.liveVersionId ?? null;
    const callerVersionId = ask.callerVersionId ?? null;
    const country = ask.country ?? null;
    const continent = ask.continent ?? null;

    // If another member of this party already holds seats in an open, matching room, send this member straight
    // there without reserving a second set of seats.
    if (isPartyGroup) {
      const assignment = this.partyAssignments.get(partyTagId);
      if (assignment && assignment.expiresAtMs > nowMs && !excluded.has(assignment.roomCode)) {
        const assignedRoom = this.rooms.get(assignment.roomCode);
        if (assignedRoom && this.roomMatchesFilters(assignedRoom, region, wantedLabels, wantedLabelsKey, liveVersionId, callerVersionId) !== null) {
          const isAlreadyAssignedCaller = Boolean(ask.holderKey && assignment.assignedHolderKeys.has(ask.holderKey));
          const hasCapacityInAssignment =
            isAlreadyAssignedCaller ||
            (assignment.seatHoldId !== null
              ? assignment.assignedHolderKeys.size < assignment.seatCount
              : assignedRoom.roomHeldSeatCount > 0 || assignedRoom.playerCount < assignedRoom.maximumPlayerCount);
          if (hasCapacityInAssignment) {
            if (ask.holderKey) assignment.assignedHolderKeys.add(ask.holderKey);
            return {
              status: "matched",
              roomCode: assignedRoom.roomCode,
              isNewRoom: false,
              isOpeningRoom: assignedRoom.reportedAtMs === null,
              seatHoldId: assignment.seatHoldId,
              seatHoldDurationMs: Math.max(1000, assignment.expiresAtMs - nowMs),
            };
          }
        }
      }
    }

    if (this.roomCodeByHoldId.size >= MATCHMAKER_LIMITS.maximumActiveHoldCount) return { status: "slow_down" };
    if (addressKey && this.countHoldsForAddress(addressKey) >= MATCHMAKER_LIMITS.maximumUnconfirmedHoldCountPerAddress) return { status: "slow_down" };

    const pingByHint = new Map<MatchmakerLocationHint, number>();
    for (const entry of (ask.locationHintPings ?? []).slice(0, MATCHMAKER_LIMITS.maximumPingHintCount)) {
      if (isMatchmakerLocationHint(entry.locationHint) && typeof entry.pingDurationMs === "number" && Number.isFinite(entry.pingDurationMs) && entry.pingDurationMs >= 0 && entry.pingDurationMs <= MATCHMAKER_LIMITS.maximumPingDurationMs) {
        pingByHint.set(entry.locationHint, Math.round(entry.pingDurationMs));
      }
    }

    type Candidate = {
      room: MatchmakerRoom;
      occupiedSeatCount: number;
      versionLevel: number;
      waitingLevel: number;
      pingDurationMs: number | null;
      distanceM: number | null;
      isSameCountry: boolean;
      isSameContinent: boolean;
    };

    const candidates: Candidate[] = [];
    for (const room of this.rooms.values()) {
      if (excluded.has(room.roomCode)) continue;
      const versionLevel = this.roomMatchesFilters(room, region, wantedLabels, wantedLabelsKey, liveVersionId, callerVersionId);
      if (versionLevel === null) continue;

      const occupiedSeatCount = this.occupiedSeatCountOf(room);
      if (occupiedSeatCount + neededSeatCount > room.maximumPlayerCount) continue;

      const pingDurationMs = room.locationHint ? (pingByHint.get(room.locationHint) ?? null) : null;
      let estimatedDistanceM: number | null = null;
      if (room.locationHint && typeof ask.latitudeDeg === "number" && Number.isFinite(ask.latitudeDeg) && typeof ask.longitudeDeg === "number" && Number.isFinite(ask.longitudeDeg)) {
        const [hintLatitudeDeg, hintLongitudeDeg] = LOCATION_HINT_COORDINATES[room.locationHint];
        estimatedDistanceM = distanceM(ask.latitudeDeg, ask.longitudeDeg, hintLatitudeDeg, hintLongitudeDeg);
      }
      const waitingLevel = room.isKept && occupiedSeatCount === 0 ? 1 : 0;
      candidates.push({
        room,
        occupiedSeatCount,
        versionLevel,
        waitingLevel,
        pingDurationMs,
        distanceM: estimatedDistanceM,
        isSameCountry: Boolean(country && room.country === country),
        isSameContinent: Boolean(continent && room.continent === continent),
      });
    }

    if (candidates.length > 0) {
      const measuredPings = candidates.filter((candidate) => candidate.pingDurationMs !== null).map((candidate) => candidate.pingDurationMs!);
      const fastestPingMs = measuredPings.length ? Math.min(...measuredPings) : null;

      const pingLateness = (candidate: Candidate): number => {
        if (fastestPingMs === null) return 0;
        if (candidate.pingDurationMs === null) return candidate.isSameContinent ? 0 : Infinity;
        return candidate.pingDurationMs <= fastestPingMs + MATCHMAKER_LIMITS.samePingDurationMs ? 0 : candidate.pingDurationMs;
      };

      const distanceBucket = (candidate: Candidate): number => {
        if (candidate.distanceM === null) return Number.MAX_SAFE_INTEGER;
        return Math.floor(candidate.distanceM / MATCHMAKER_LIMITS.sameDistanceM);
      };

      candidates.sort((first, second) => {
        return (
          first.versionLevel - second.versionLevel ||
          first.waitingLevel - second.waitingLevel ||
          pingLateness(first) - pingLateness(second) ||
          Number(second.isSameCountry) - Number(first.isSameCountry) ||
          Number(second.isSameContinent) - Number(first.isSameContinent) ||
          (fastestPingMs === null ? distanceBucket(first) - distanceBucket(second) : 0) ||
          second.occupiedSeatCount - first.occupiedSeatCount ||
          second.room.createdAtMs - first.room.createdAtMs ||
          first.room.roomCode.localeCompare(second.room.roomCode)
        );
      });

      const chosen = candidates[0]!.room;
      const heldSeatCount = Math.min(neededSeatCount, chosen.maximumPlayerCount);
      const seatHoldId = this.addHold(chosen, {
        seatCount: heldSeatCount,
        holderKey: isPartyGroup ? null : (ask.holderKey ?? null),
        partyTagId: isPartyGroup ? partyTagId : null,
        addressKey,
        playerIds: ask.playerIds ? [...ask.playerIds] : null,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + seatHoldDurationMs,
      });
      if (isPartyGroup) {
        const assignedHolderKeys = new Set<string>();
        if (ask.holderKey) assignedHolderKeys.add(ask.holderKey);
        this.partyAssignments.set(partyTagId, {
          roomCode: chosen.roomCode,
          seatHoldId,
          seatCount: heldSeatCount,
          assignedHolderKeys,
          expiresAtMs: nowMs + seatHoldDurationMs,
        });
      }
      return {
        status: "matched",
        roomCode: chosen.roomCode,
        isNewRoom: false,
        isOpeningRoom: chosen.reportedAtMs === null,
        seatHoldId,
        seatHoldDurationMs,
      };
    }

    if (ask.isExistingRoomOnly) return { status: "no_existing_room" };

    const freshCode = this.allocateUniqueRoomCode(excluded);
    if (ask.isListed === false) {
      // Unlisted rooms are private to this caller and never enter the matchable pool.
      return {
        status: "matched",
        roomCode: freshCode,
        isNewRoom: true,
        isOpeningRoom: true,
        seatHoldId: null,
        seatHoldDurationMs: null,
      };
    }

    const versionId = liveVersionId;
    const maximumPlayerCount = this.expectedMaximumPlayerCount(versionId);
    const heldSeatCount = Math.min(neededSeatCount, maximumPlayerCount);
    const roomContinent = region ?? continent;
    const locationHint = inferLocationHint(roomContinent, region && region !== continent ? null : ask.latitudeDeg, region && region !== continent ? null : ask.longitudeDeg);
    const pendingRoom: MatchmakerRoom = {
      roomCode: freshCode,
      playerCount: 0,
      roomHeldSeatCount: 0,
      maximumPlayerCount,
      isOpen: true,
      isListed: true,
      isKept: false,
      labels,
      country: region && region !== continent ? null : country,
      continent: roomContinent,
      locationHint,
      versionId,
      createdAtMs: nowMs,
      reportedAtMs: null,
      updatedAtMs: nowMs,
      holds: new Map(),
    };
    this.rooms.set(freshCode, pendingRoom);
    const seatHoldId = this.addHold(pendingRoom, {
      seatCount: heldSeatCount,
      holderKey: isPartyGroup ? null : (ask.holderKey ?? null),
      partyTagId: isPartyGroup ? partyTagId : null,
      addressKey,
      playerIds: ask.playerIds ? [...ask.playerIds] : null,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + seatHoldDurationMs,
    });
    if (isPartyGroup) {
      const assignedHolderKeys = new Set<string>();
      if (ask.holderKey) assignedHolderKeys.add(ask.holderKey);
      this.partyAssignments.set(partyTagId, {
        roomCode: freshCode,
        seatHoldId,
        seatCount: heldSeatCount,
        assignedHolderKeys,
        expiresAtMs: nowMs + seatHoldDurationMs,
      });
    }
    this.enforceRoomCap(nowMs);
    return {
      status: "matched",
      roomCode: freshCode,
      isNewRoom: true,
      isOpeningRoom: true,
      seatHoldId,
      seatHoldDurationMs,
    };
  }

  /** Drops expired seat holds, abandoned pending rooms, expired party assignments, and stale non-kept rooms. */
  pruneExpired(nowMs = Date.now()): void {
    for (const [roomCode, room] of this.rooms) {
      for (const [seatHoldId, hold] of room.holds) {
        if (hold.expiresAtMs <= nowMs) {
          room.holds.delete(seatHoldId);
          this.roomCodeByHoldId.delete(seatHoldId);
          if (hold.partyTagId) {
            const assignment = this.partyAssignments.get(hold.partyTagId);
            if (assignment && assignment.seatHoldId === seatHoldId) this.partyAssignments.delete(hold.partyTagId);
          }
        }
      }
      if (room.reportedAtMs === null) {
        if (room.holds.size === 0 && nowMs - room.updatedAtMs >= 0) {
          // An unopened room with zero active holds is abandoned immediately so nobody gets sent to a ghost room.
          this.rooms.delete(roomCode);
          this.clearPartyAssignmentsForRoom(roomCode);
        }
      } else if (!room.isKept && room.holds.size === 0 && nowMs - room.reportedAtMs > MATCHMAKER_LIMITS.roomStaleMs) {
        this.rooms.delete(roomCode);
        this.clearPartyAssignmentsForRoom(roomCode);
      }
    }
    for (const [partyTagId, assignment] of this.partyAssignments) {
      if (assignment.expiresAtMs <= nowMs || !this.rooms.has(assignment.roomCode)) {
        this.partyAssignments.delete(partyTagId);
      }
    }
  }

  /** Checks whether a room satisfies region, labels, open/listed and version filters; returns its versionLevel or null. */
  private roomMatchesFilters(
    room: MatchmakerRoom,
    region: MatchmakerRegion | null,
    wantedLabels: readonly [string, string][],
    wantedLabelsKey: string,
    liveVersionId: string | null,
    callerVersionId: string | null,
  ): number | null {
    if (!room.isListed || !room.isOpen) return null;
    if (region && room.continent !== region) return null;
    if (room.reportedAtMs === null) {
      if (normalizedLabelsKey(room.labels) !== wantedLabelsKey) return null;
    } else if (wantedLabels.length && !roomMatchesLabels(room.labels, wantedLabels)) {
      return null;
    }
    if (liveVersionId !== null) {
      if (callerVersionId === null || callerVersionId === liveVersionId) {
        if (room.versionId !== null && room.versionId !== liveVersionId) return null;
      } else {
        if (room.versionId === callerVersionId) return 0;
        if (room.versionId === liveVersionId || room.versionId === null) return 1;
        return null;
      }
    }
    return 0;
  }

  private heldSeatCountOf(room: MatchmakerRoom): number {
    let heldSeatCount = 0;
    for (const hold of room.holds.values()) heldSeatCount += hold.seatCount;
    return heldSeatCount;
  }

  private occupiedSeatCountOf(room: MatchmakerRoom): number {
    return room.playerCount + room.roomHeldSeatCount + this.heldSeatCountOf(room);
  }

  private addHold(room: MatchmakerRoom, hold: Omit<MatchmakerSeatHold, "seatHoldId">): string {
    const seatHoldId = this.generateSeatHoldId();
    room.holds.set(seatHoldId, { seatHoldId, ...hold });
    room.updatedAtMs = Math.max(room.updatedAtMs, hold.createdAtMs);
    this.roomCodeByHoldId.set(seatHoldId, room.roomCode);
    return seatHoldId;
  }

  private deleteHoldById(seatHoldId: string, keepPartyAssignment = false): boolean {
    const roomCode = this.roomCodeByHoldId.get(seatHoldId);
    if (!roomCode) return false;
    this.roomCodeByHoldId.delete(seatHoldId);
    const room = this.rooms.get(roomCode);
    if (!room) return true;
    const hold = room.holds.get(seatHoldId);
    room.holds.delete(seatHoldId);
    if (hold?.partyTagId) {
      const assignment = this.partyAssignments.get(hold.partyTagId);
      if (assignment && assignment.seatHoldId === seatHoldId) {
        if (keepPartyAssignment) assignment.seatHoldId = null;
        else this.partyAssignments.delete(hold.partyTagId);
      }
    }
    if (!keepPartyAssignment && room.reportedAtMs === null && room.holds.size === 0) {
      this.rooms.delete(roomCode);
      this.clearPartyAssignmentsForRoom(roomCode);
    }
    return true;
  }

  private clearPartyAssignmentsForRoom(roomCode: string): void {
    for (const [partyTagId, assignment] of this.partyAssignments) {
      if (assignment.roomCode === roomCode) this.partyAssignments.delete(partyTagId);
    }
  }

  private releaseHoldsForHolder(holderKey: string): void {
    const matchingIds: string[] = [];
    for (const room of this.rooms.values()) {
      for (const hold of room.holds.values()) {
        if (hold.holderKey === holderKey && hold.partyTagId === null) matchingIds.push(hold.seatHoldId);
      }
    }
    for (const seatHoldId of matchingIds) this.deleteHoldById(seatHoldId, false);
  }

  private countHoldsForAddress(addressKey: string): number {
    let holdCount = 0;
    for (const room of this.rooms.values()) {
      for (const hold of room.holds.values()) {
        if (hold.addressKey === addressKey) holdCount++;
      }
    }
    return holdCount;
  }

  private expectedMaximumPlayerCount(versionId: string | null): number {
    if (versionId && this.maximumPlayerCountByVersion[versionId] !== undefined) return this.maximumPlayerCountByVersion[versionId]!;
    if (this.lastMaximumPlayerCount !== null) return this.lastMaximumPlayerCount;
    return this.defaultMaximumPlayerCount;
  }

  private learnCapacity(versionId: string | null, maximumPlayerCount: number): void {
    if (!Number.isInteger(maximumPlayerCount) || maximumPlayerCount < 1) return;
    let isChanged = false;
    if (versionId && this.maximumPlayerCountByVersion[versionId] !== maximumPlayerCount) {
      const entries = Object.entries({ ...this.maximumPlayerCountByVersion, [versionId]: maximumPlayerCount });
      this.maximumPlayerCountByVersion = Object.fromEntries(entries.slice(Math.max(0, entries.length - MATCHMAKER_LIMITS.maximumKnownVersionCount)));
      isChanged = true;
    }
    if (this.lastMaximumPlayerCount !== maximumPlayerCount) {
      this.lastMaximumPlayerCount = maximumPlayerCount;
      isChanged = true;
    }
    if (isChanged) this.onCapacityLearned?.(this.knownCapacities());
  }

  private allocateUniqueRoomCode(excluded: ReadonlySet<string>): string {
    for (let attemptIndex = 0; attemptIndex < 32; attemptIndex++) {
      const code = this.generateRoomCode();
      if (!this.rooms.has(code) && !excluded.has(code)) return code;
    }
    return this.generateRoomCode();
  }

  private enforceRoomCap(nowMs: number): void {
    if (this.rooms.size <= MATCHMAKER_LIMITS.maximumTrackedRoomCount) return;
    this.pruneExpired(nowMs);
    if (this.rooms.size <= MATCHMAKER_LIMITS.maximumTrackedRoomCount) return;
    const oldest = [...this.rooms.values()].sort((first, second) => first.updatedAtMs - second.updatedAtMs);
    const dropCount = this.rooms.size - MATCHMAKER_LIMITS.maximumTrackedRoomCount;
    for (const room of oldest.slice(0, dropCount)) this.removeRoom(room.roomCode);
  }
}
