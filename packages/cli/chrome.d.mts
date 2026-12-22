// Types for chrome.mjs, so the tests find a Chrome the way `zaisma check` does.

export interface ChromeConnection {
  send(method: string, parameters?: Record<string, unknown>, sessionId?: string): Promise<any>;
  listen(sessionId: string, onEvent: (method: string, parameters: any) => void): () => void;
  close(): Promise<void>;
}

export function findChrome(downloadFolders?: string[]): string | null;
export function chromeFlags(options?: { isDrawingOnCpu?: boolean; fakeCameraVideoPath?: string }): string[];
export function openChrome(path: string, profilePrefix: string, options?: { isDrawingOnCpu?: boolean; startLimitMs?: number; fakeCameraVideoPath?: string }): Promise<ChromeConnection>;

export const CHROME_START_LIMIT_MS: number;
export class ChromeStartStalled extends Error {}
export function startWithinTries<Started>(startOnce: () => Promise<Started> | Started, say?: (line: string) => void): Promise<Started>;

/** Puts the pretend pointer lock into every page and frame of the Chrome at a DevTools address; waitForTab settles once it's in a tab just opened. */
export function pretendPointerLock(address: string): Promise<{ waitForTab(targetId: string): Promise<unknown>; denyRealLock(browserContextId?: string): Promise<unknown> }>;
/** The pretend pointer lock as a script for a page, for a browser another tool drives. */
export const PRETEND_POINTER_LOCK_SOURCE: string;
