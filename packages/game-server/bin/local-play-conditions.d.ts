/** A player's conditions on the bench: a slow or lossy connection and a slow device. */
export interface Conditions {
  addedPingDurationMs: number;
  jitterDurationMs: number;
  maximumBytesPerSec: number | null;
  packetLossPct: number;
  deviceSpeedPct: number;
}
export const CONDITION_LIMITS: {
  maximumAddedPingDurationMs: number;
  maximumJitterDurationMs: number;
  minimumMaximumBytesPerSec: number;
  maximumPacketLossPct: number;
  minimumDeviceSpeedPct: number;
  minimumDropDurationSec: number;
  maximumDropDurationSec: number;
};
export function noConditions(): Conditions;
export function isConnectionUntouched(conditions: Conditions): boolean;
export function checkedConditions(body: unknown): Conditions;
export function checkedDropDurationSec(body: unknown): number;
/** When a message sent now arrives on one way of a connection; timing is that way's and moves on. */
export function deliveryAtMs(timing: { freeAtMs: number; lastDeliveryAtMs: number }, given: { sizeBytes: number; nowMs: number; conditions: Conditions; random: () => number }): number;
export class ConditionedLink {
  constructor(conditionsNow: () => Conditions, options?: { nowMs?: () => number; random?: () => number });
  send(sizeBytes: number, deliver: () => void): void;
  dropUntil(atMs: number): void;
  close(): void;
}
export function deviceScriptSource(benchOrigin: string): string;
export class BenchInputError extends Error {
  constructor(code: string, field: string, message: string, fix: string);
  code: string;
  field: string;
  fix: string;
}
