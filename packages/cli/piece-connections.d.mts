import type { PieceStatement } from "./piece-statement.mjs";

/** A line of the game's pieces/connections.js, read. */
export interface Connection {
  pieceKey: string;
  methodName: string;
  otherKey: string;
  pieceName: string;
  otherName: string;
  summary: string;
}
export type ConnectionStatus = "connected" | "not_connected" | "not_in_game" | "version_outside_range" | "connected_another_way" | "not_stated";
/** Where one stated works_with, or one line of the file, stands in a game. */
export interface ShownConnection {
  piece_name: string;
  works_with_name: string;
  version_range: string | null;
  summary: string;
  connect_method_name: string | null;
  connection_status: ConnectionStatus;
  /** The code that connects them, written or to write; null when they connect another way or the other piece isn't there. */
  line: string | null;
}
export interface GamePiece {
  name: string;
  version: string;
  statement: PieceStatement;
}
export declare const CONNECTIONS_PATH: string;
export declare const CONNECTION_STATUSES: ConnectionStatus[];
export declare function connectionKeyOf(name: string, gameNames: string[]): string;
export declare function connectionLineOf(connection: Connection): string;
export declare function connectionsText(connections: Connection[]): string;
export declare function readConnections(text: string | null): Connection[];
export declare function connectionStatuses(pieces: GamePiece[], connections: Connection[]): ShownConnection[];
export declare function withNewConnections(pieces: GamePiece[], connections: Connection[], names: string[]): { connections: Connection[]; writtenConnections: Connection[] };
export declare function withoutPiece(connections: Connection[], name: string): Connection[];
export declare function connectCallOf(connections: Connection[]): string | null;
export declare function refuseUnconnectable(pieces: GamePiece[], pieceName: string, otherName: string): string[];
