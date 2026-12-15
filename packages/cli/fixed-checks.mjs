// Zaisma's fixed checks, the open half: the notes on what a game's frame stops (a link that opens another site, a form
// that sends elsewhere, script in an SVG and the like), and the links and addresses a game names. The other half, the
// checks that refuse a version (malware and crypto miners, code that runs text it decodes, password fields, asking for
// a wallet's seed phrase), runs only on Zaisma's server: `zaisma check` asks it for their findings, and runFixedChecks
// takes them as refusingChecks there. MIT licensed.
//
// The checks are a list that grows: a new check is one more entry, and changing one touches no other. A refusal
// ("reject") is something a game can't do and the sandbox can't stop while it runs; a note ("info") is something the
// sandbox already stops, so the game only bumps into it and is told how to fix it.

const HTML = /\.(html?|svg)$/i;

/** Hosts that appear in nearly every file and never load anything. */
export const IGNORED_HOSTS = new Set(["www.w3.org", "w3.org", "schemas.xmlsoap.org", "ns.adobe.com", "purl.org", "xmlns.com", "localhost", "127.0.0.1"]);
/** Hosts a game may connect to without listing them. */
const ROOMS_HOST = "rooms.zaisma.com";
const URL_PATTERN = /(?:https?:|wss?:)?\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?=[/"'`?#\s)]|$)/gi;
/** A link opened with window.open or a new-tab link; the registered way is Zaisma.links.open. */
const UNREGISTERED_LINK_PATTERN =
  /\bwindow\.open\(\s*["'`](?:https?:)?\/\/[a-z0-9]|<a\b[^>]*\btarget\s*=\s*["']?_blank[^>]*\bhref\s*=\s*["']?(?:https?:)?\/\/[a-z0-9]|<a\b[^>]*\bhref\s*=\s*["']?(?:https?:)?\/\/[a-z0-9][^>]*\btarget\s*=\s*["']?_blank/i;
/** A connection written out in full: fetch, WebSocket, EventSource, sendBeacon or XMLHttpRequest to an absolute address. */
const LITERAL_CONNECTION_PATTERN = /(?:\bfetch|new\s+WebSocket|new\s+EventSource|\bsendBeacon)\(\s*["'`](?:https?|wss?):\/\/([a-z0-9.-]+)|\.open\(\s*["'`][A-Za-z]{3,7}["'`]\s*,\s*["'`]https?:\/\/([a-z0-9.-]+)/gi;

/** The codes a fixed check can refuse a version for. Their checks run only on Zaisma's server. */
export const REFUSING_CHECK_CODES = ["crypto_miner", "disguised_code", "password_field", "wallet_request"];

// ---- The notes ---------------------------------------------------------------------------------------------------

/**
 * The open half's checks, one entry each. Each reads the files whose path matches `only` (every text file when it has
 * none) and answers where in the file it found what it looks for, or null. A finding's severity is the entry's.
 */
export const FIXED_CHECKS = [
  // The sandbox stops these while the game runs, so the game only bumps into them.
  {
    code: "top_navigation",
    severity: "info",
    message: "Tries to change the page outside the game (top or parent window location), which the game's frame stops.",
    find: (file) => /\b(window\.)?(top|parent)\.location(\.href)?\s*=(?!=)|\b(window\.)?(top|parent)\.location\.(replace|assign)\s*\(/.exec(file.text)?.index ?? null,
  },
  {
    code: "relay_bypass",
    severity: "info",
    message: "Makes a WebRTC connection from a frame of its own; Zaisma's relay still carries it, so players never see each other's internet address.",
    find: (file) =>
      /(\bcontentWindow|\bdefaultView|\b(window|self|top|parent|globalThis|frames)\s*\[\s*\d+\s*\])\s*(\.\s*|\[\s*["'`])(webkit)?RTCPeerConnection|\bsrcdoc\b[\s\S]{0,2000}RTCPeerConnection|RTCPeerConnection[\s\S]{0,2000}\bsrcdoc\b/.exec(file.text)?.index ?? null,
  },
  {
    code: "external_form",
    severity: "info",
    message: "Has a form that would send to another site, which the game's security policy stops.",
    only: HTML,
    find: (file) => /<form[^>]*action\s*=\s*["']?(https?:)?\/\//i.exec(file.text)?.index ?? null,
  },
  {
    code: "svg_script",
    severity: "info",
    message: "An SVG image contains script.",
    only: /\.svg$/i,
    find: (file) => /<script/i.exec(file.text)?.index ?? null,
  },
];

/**
 * Every fixed check on a game's text files ({ path, text }), plus the notes about links and addresses (once per
 * version, at the first file that has each). `ownServerHosts`: the game's own servers' hosts, lowercase. `refusingChecks`:
 * the server's half, in FIXED_CHECKS' shape (none here, so a refusal is only ever found on Zaisma's server). Answers
 * { findings: [{ stage: "static", severity, code, message, path, quote }], outsideHosts }.
 */
export function runFixedChecks(files, ownServerHosts = [], refusingChecks = []) {
  const findings = [];
  const hosts = new Set();
  const quoteAt = (text, index) => text.slice(Math.max(0, index - 60), index + 140).replace(/\s+/g, " ").trim();
  for (const file of files) {
    for (const check of [...refusingChecks, ...FIXED_CHECKS]) {
      if (check.only && !check.only.test(file.path)) continue;
      if (findings.some((finding) => finding.code === check.code && finding.path === file.path)) continue;
      const index = check.find(file);
      if (index !== null) findings.push({ stage: "static", severity: check.severity, code: check.code, message: check.message, path: file.path, quote: quoteAt(file.text, index) });
    }
    if (!findings.some((finding) => finding.code === "unregistered_link") && UNREGISTERED_LINK_PATTERN.test(file.text)) {
      findings.push({ stage: "static", severity: "info", code: "unregistered_link", message: "Opens a site with window.open or a new-tab link.", path: file.path });
    }
    const unlistedHost = findings.some((finding) => finding.code === "unlisted_address")
      ? undefined
      : [...file.text.matchAll(LITERAL_CONNECTION_PATTERN)].map((match) => (match[1] ?? match[2]).toLowerCase()).find((host) => host !== ROOMS_HOST && !IGNORED_HOSTS.has(host) && !ownServerHosts.includes(host));
    if (unlistedHost) findings.push({ stage: "static", severity: "info", code: "unlisted_address", message: `Connects to ${unlistedHost}, which isn't Zaisma rooms or one of the game's own servers.`, path: file.path });
    for (const match of file.text.matchAll(URL_PATTERN)) {
      const host = match[1].toLowerCase();
      // Skip version-like numbers and file names that look like hosts ("three.min.js").
      if (/^[\d.]+$/.test(host) && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) continue;
      if (/\.(js|mjs|css|png|jpg|json|html|wasm|map)$/i.test(host) || IGNORED_HOSTS.has(host)) continue;
      hosts.add(host);
    }
  }
  const outsideHosts = [...hosts].sort().slice(0, 100);
  if (outsideHosts.length > 0) {
    findings.push({
      stage: "static",
      severity: "info",
      code: "outside_hosts",
      message: `Names ${outsideHosts.length} outside site(s), in its code or comments. A game on Zaisma loads only its own files and connects only to Zaisma rooms and its own servers; zaisma check lists anything that won't work.`,
    });
  }
  return { findings, outsideHosts };
}
