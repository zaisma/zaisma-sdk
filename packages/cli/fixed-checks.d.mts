// Types for fixed-checks.mjs, so the site and the tests import the fixed checks type-checked.

export type FixedCheckSeverity = "reject" | "hold" | "info";

export interface FixedCheckFile {
  path: string;
  text: string;
}

export interface FixedCheck {
  code: string;
  severity: FixedCheckSeverity;
  message: string;
  only?: RegExp;
  /** Where in the file the check found what it looks for, or null. */
  find(file: FixedCheckFile): number | null;
}

export interface FixedCheckFinding {
  stage: "static";
  severity: FixedCheckSeverity;
  code: string;
  message: string;
  path?: string;
  quote?: string;
}

export const IGNORED_HOSTS: Set<string>;
export const FIXED_CHECKS: FixedCheck[];
export const REFUSING_CHECK_CODES: string[];
export function runFixedChecks(files: FixedCheckFile[], ownServerHosts?: readonly string[], refusingChecks?: readonly FixedCheck[]): { findings: FixedCheckFinding[]; outsideHosts: string[] };
