// The test bench's text filter, in place of Zaisma's own (scripts/bench.mjs swaps it in when the bench is bundled). Zaisma's filter runs
// only on Zaisma's servers and is never published, so on the bench every text passes, as Zaisma.filter does in the game server's bench.
// It tidies text as Zaisma does, so names and labels look the same on the bench.
export interface TextCheck {
  isAllowed: boolean;
  reason?: "contact" | "words";
}

export type ChatBlockReason = "contact_details";

export interface ChatTextCheck {
  verdict: "allowed" | "blocked";
  reason: ChatBlockReason | null;
  hasSwearing: boolean;
  hasSlur: boolean;
}

// Characters that hide text or flip its direction: dropped before text is shown.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

export function tidyText(text: unknown, maximumCharacterCount: number): string {
  return String(text ?? "").normalize("NFKC").replace(/[\t\n\v\f\r\u2028\u2029]/g, " ").replace(HIDDEN, "").replace(/\s+/g, " ").trim().slice(0, maximumCharacterCount).trim();
}

export function tidyChatText(text: unknown, maximumCharacterCount: number): string {
  const lines = String(text ?? "").replace(/\r\n?|\u2028|\u2029/g, "\n").split("\n").map((line) => tidyText(line, maximumCharacterCount));
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maximumCharacterCount).trim();
}

export const SLUR_WORDS: readonly string[] = [];
export const fakeRewardWords = (_text: string): string | null => null;
export const forumPostProblem = (_text: string): { kind: "contact" | "link"; found: string } | null => null;
export const untrustedLinkIn = (_text: string, _isTrustedHost: (host: string) => boolean): string | null => null;
export const checkText = (_text: string): TextCheck => ({ isAllowed: true });
export const checkChatText = (_text: string, _recentTexts: string[] = []): ChatTextCheck => ({ verdict: "allowed", reason: null, hasSwearing: false, hasSlur: false });
