// A game's connections (docs/PIECES.md, "Pieces that work together"): how its pieces work together, one visible
// line each in pieces/connections.js. A piece states what it works with (works_with); the command writes the line
// that connects two the game has, and a developer deletes it to disconnect them. Pieces never find each other on
// their own, so an AI reading the game sees every connection. Nothing here touches a disk: pieces.mjs reads and
// writes the file, and this module reads and makes its text.

import { refuse, satisfies, worksWithOf } from "./piece-statement.mjs";

/** The game's connections, in its pieces folder beside the record. */
export const CONNECTIONS_PATH = "pieces/connections.js";

/**
 * Where a piece's works_with stands in a game. connected: its line is in the file. not_connected: both are there
 * and in range, and the line isn't (never written, or deleted). not_in_game: the other piece isn't in the game.
 * version_outside_range: the game has the other at a version the piece doesn't work with. connected_another_way:
 * the piece connects it without a line of the command's (when it's made, or in a world file: its README shows
 * how). not_stated: a line in the file that neither piece's statement holds any more.
 */
export const CONNECTION_STATUSES = ["connected", "not_connected", "not_in_game", "version_outside_range", "connected_another_way", "not_stated"];

const HEAD_TEXT = `// How this game's pieces work together, one line each. zaisma pieces add writes a line when it adds a piece that
// works with one the game has, and zaisma pieces connect <piece> <other> writes one again. Delete a line to
// disconnect two pieces: nothing writes it back by itself. Call connectPieces once, after the game has made the
// pieces its lines name, with each piece's object by the name in its lines: connectPieces({ parts, physics }).

export function connectPieces(made) {
  const piece = (name) => made?.[name] ?? missingPiece(name);
`;
const FOOT_TEXT = `}

function missingPiece(name) {
  throw new Error(\`connectPieces wasn't given \${name}: give each piece's object, like connectPieces({ \${name} }), or delete its line in pieces/connections.js.\`);
}
`;
const LINE_PATTERN = /^ {2}piece\("([A-Za-z][A-Za-z0-9]*)"\)\.([a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)?)\(piece\("([A-Za-z][A-Za-z0-9]*)"\)\); \/\/ (\S+) works with (\S+): (.+)$/;

/** A piece's name in connectPieces: its name's last part in camelCase, with its scope too when another piece in the game shares that part. */
export function connectionKeyOf(name, gameNames) {
  const camel = (text) => text.replace(/^@/, "").replace(/[-._/]+([a-zA-Z0-9])/g, (_, letter) => letter.toUpperCase()).replace(/[^A-Za-z0-9]/g, "");
  const lastPart = (pieceName) => pieceName.split("/").pop();
  const isShared = gameNames.some((other) => other !== name && lastPart(other) === lastPart(name));
  const key = camel(isShared ? name : lastPart(name));
  return /^[A-Za-z]/.test(key) ? key : `piece${key[0]?.toUpperCase() ?? ""}${key.slice(1)}`;
}

/** One connection's line, as the file holds it. */
export function connectionLineOf({ pieceKey, methodName, otherKey, pieceName, otherName, summary }) {
  return `  piece("${pieceKey}").${methodName}(piece("${otherKey}")); // ${pieceName} works with ${otherName}: ${summary}`;
}

/** The file's text for these connections, in the order given. */
export function connectionsText(connections) {
  return `${HEAD_TEXT}${connections.map((connection) => `${connectionLineOf(connection)}\n`).join("")}${FOOT_TEXT}`;
}

/**
 * The connections a file holds, each { pieceKey, methodName, otherKey, pieceName, otherName, summary }. null text
 * (no file) holds none. A file changed in any way but deleting lines is refused, so the command never writes over
 * the game's own code.
 */
export function readConnections(text) {
  if (text === null) return [];
  const connections = [];
  for (const line of text.split("\n")) {
    const match = LINE_PATTERN.exec(line);
    if (match) connections.push({ pieceKey: match[1], methodName: match[2], otherKey: match[3], pieceName: match[4], otherName: match[5], summary: match[6] });
  }
  if (connectionsText(connections) !== text) {
    refuse("connections_file_changed", { message: `${CONNECTIONS_PATH} was changed by hand in another way than deleting a line, so the command can't keep it.`, field: CONNECTIONS_PATH, fix: `Nothing was changed. Put the game's own code in a file of its own, and leave ${CONNECTIONS_PATH} to the command and to deleting its lines; or delete the file and run zaisma pieces connect for each connection you want.` });
  }
  return connections;
}

/**
 * Where every stated works_with stands in a game, and every line in its file. pieces is the game's pieces as
 * [{ name, version, statement }]; connections is what readConnections answered. Each answer is { piece_name,
 * works_with_name, summary, connect_method_name, connection_status, line }: line is the code that connects them,
 * written or to write, or null when the piece connects it another way or the other piece isn't there.
 */
export function connectionStatuses(pieces, connections) {
  const byName = new Map(pieces.map((piece) => [piece.name, piece]));
  const gameNames = pieces.map((piece) => piece.name);
  const answers = [];
  for (const piece of pieces) {
    for (const entry of worksWithOf(piece.statement)) {
      const other = byName.get(entry.name);
      const written = connections.find((connection) => connection.pieceName === piece.name && connection.otherName === entry.name);
      const status = !other ? (written ? "not_stated" : "not_in_game") : !satisfies(other.version, entry.version_range) ? "version_outside_range" : written ? "connected" : entry.connect_method_name === null ? "connected_another_way" : "not_connected";
      const line = written ? connectionLineOf(written).trim() : other && entry.connect_method_name !== null ? connectionLineOf({ pieceKey: connectionKeyOf(piece.name, gameNames), methodName: entry.connect_method_name, otherKey: connectionKeyOf(entry.name, gameNames), pieceName: piece.name, otherName: entry.name, summary: entry.summary }).trim() : null;
      answers.push({ piece_name: piece.name, works_with_name: entry.name, version_range: entry.version_range, summary: entry.summary, connect_method_name: entry.connect_method_name, connection_status: status, line });
    }
  }
  for (const connection of connections) {
    const isStated = answers.some((answer) => answer.piece_name === connection.pieceName && answer.works_with_name === connection.otherName);
    if (!isStated) answers.push({ piece_name: connection.pieceName, works_with_name: connection.otherName, version_range: null, summary: connection.summary, connect_method_name: connection.methodName, connection_status: "not_stated", line: connectionLineOf(connection).trim() });
  }
  return answers;
}

/**
 * The connections after writing every line that can be written between the pieces named and the rest of the game:
 * in range, with a connect method, and not in the file. Answers { connections, writtenConnections }. A line
 * deleted earlier is written again only when its piece is the one being added or named by pieces connect.
 */
export function withNewConnections(pieces, connections, names) {
  const byName = new Map(pieces.map((piece) => [piece.name, piece]));
  const gameNames = pieces.map((piece) => piece.name);
  const next = [...connections];
  const writtenConnections = [];
  for (const piece of pieces) {
    for (const entry of worksWithOf(piece.statement)) {
      if (!names.includes(piece.name) && !names.includes(entry.name)) continue;
      const other = byName.get(entry.name);
      if (!other || entry.connect_method_name === null || !satisfies(other.version, entry.version_range)) continue;
      if (next.some((connection) => connection.pieceName === piece.name && connection.otherName === entry.name)) continue;
      const connection = { pieceKey: connectionKeyOf(piece.name, gameNames), methodName: entry.connect_method_name, otherKey: connectionKeyOf(entry.name, gameNames), pieceName: piece.name, otherName: entry.name, summary: entry.summary };
      next.push(connection);
      writtenConnections.push(connection);
    }
  }
  return { connections: next, writtenConnections };
}

/** The connections left once a piece is gone: every line that names it goes with it. */
export const withoutPiece = (connections, name) => connections.filter((connection) => connection.pieceName !== name && connection.otherName !== name);

/** connectPieces' call for these connections: connectPieces({ parts, physics }). */
export function connectCallOf(connections) {
  const keys = [...new Set(connections.flatMap((connection) => [connection.pieceKey, connection.otherKey]))];
  return keys.length ? `connectPieces({ ${keys.join(", ")} })` : null;
}

/** pieces connect: refuses two pieces that can't be connected by a line, saying why. */
export function refuseUnconnectable(pieces, pieceName, otherName) {
  const byName = new Map(pieces.map((piece) => [piece.name, piece]));
  for (const name of [pieceName, otherName]) if (!byName.has(name)) refuse("piece_not_added", { message: `The game has no piece ${name}.`, field: name === pieceName ? "name" : "other_name", fix: "zaisma pieces lists the game's pieces." });
  const stated = [[pieceName, otherName], [otherName, pieceName]].map(([from, to]) => ({ from, to, entry: worksWithOf(byName.get(from).statement).find((entry) => entry.name === to) })).filter((found) => found.entry);
  if (!stated.length) refuse("pieces_not_connectable", { message: `Neither ${pieceName} nor ${otherName} says it works with the other.`, field: "other_name", fix: "zaisma pieces shows what each piece works with; connect two of those, or use the pieces together in the game's own code." });
  const connectable = stated.filter(({ to, entry }) => entry.connect_method_name !== null && satisfies(byName.get(to).version, entry.version_range));
  if (!connectable.length) {
    const { from, to, entry } = stated[0];
    if (entry.connect_method_name === null) refuse("pieces_not_connectable", { message: `${from} works with ${to} without a line of the command's: ${entry.summary}.`, field: "other_name", fix: `${from}'s README shows how they connect.` });
    refuse("pieces_not_connectable", { message: `${from} works with ${to} ${entry.version_range}, and the game has ${to} ${byName.get(to).version}.`, field: "other_name", fix: `Move one of them: zaisma pieces update ${to}, or a version of ${from} that works with ${byName.get(to).version}.` });
  }
  return connectable.map(({ from }) => from);
}
